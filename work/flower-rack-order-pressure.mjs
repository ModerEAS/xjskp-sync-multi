import fs from "node:fs";
import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";
import { toNumber, getBagFromSync, normalizeFlowerRackInventory } from "./flower-rack-target-art-inventory.mjs";
import { getFlowerRackTargetArtCycle, pickDefaultTargetArtId } from "./flower-rack-target-art-cycle.mjs";

export function normalizeRequirementPair(entry) {
  if (Array.isArray(entry)) {
    return { itemId: toNumber(entry[0], null), need: toNumber(entry[1], 0) };
  }
  if (entry && typeof entry === "object") {
    return {
      itemId: toNumber(entry.itemId ?? entry.iid ?? entry.id ?? entry.flowerId, null),
      need: toNumber(entry.num ?? entry.need ?? entry.count, 0),
    };
  }
  return { itemId: null, need: 0 };
}

// 订单压力 = 该花材未来还要被订单消耗多少件。
// 注意这里累积的是**全额需求**而不是「缺口」：库存够订单时缺口为 0，但把花材拿去做花艺
// 就会把库存压到需求线以下 —— 这正是「饿死订单」的情形，所以必须用全额需求比较。
export function addOrderPressure(out, flowerId, need) {
  if (!flowerId || !need) return;
  out[flowerId] = (out[flowerId] || 0) + need;
}

export function collectPalacePressure(sync, out) {
  const roots = [
    sync?.orderPalaceTot?.orderPalace,
    sync?.orderPalace,
  ].filter(Boolean);
  const seen = new Set();
  const visit = (node) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    const flowerId = toNumber(node.flowerId ?? node.flwId ?? node.itemId ?? node.id, null);
    const need = toNumber(node.num ?? node.need ?? node.total, 0);
    const finished = node.isFinish === true || node.isFinish === 1
      || node.finished === true || node.finish === true;
    if (flowerId && need && !finished) {
      addOrderPressure(out, flowerId, need);
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === "flowers" || key === "flowerIds") continue;
      if (value && typeof value === "object") visit(value);
    }
  };
  for (const root of roots) visit(root);
}

/**
 * 采集「未完成订单还差多少花材」⇒ { flowerId: 缺口件数 }。
 * 用于 pickDefaultTargetArtId 的订单冲突判定（见文件头）。
 *
 * 覆盖三张会直接消耗 bag 里花材的表：
 *   1) 普通居民订单：orderFlowerTot.orderFlower.orderMap[*].flowers = [[flowerId, need], ...]；
 *   2) 顾客订单：orderCustomerTot.orderCustomer.orderMap[*] = { artId, num }，按 c_flowerArt[artId].flowerIds 折算；
 *   3) 宫廷订单：orderPalace(orderTot).orderPalace[*] = { flowerId, num }（跳过已完成）。
 * 缺口 = max(0, need − 当前库存)；视频单没有 flowers，天然不产生压力。
 */
export function collectFlowerRackOrderPressure(sync, options = {}) {
  const bag = normalizeFlowerRackInventory(options.bag ?? getBagFromSync(sync));
  const flowerArtConfig = options.flowerArtConfig || {};
  const out = {};

  const residentMap = sync?.orderFlowerTot?.orderFlower?.orderMap
    || sync?.orderFlower?.orderMap
    || {};
  for (const order of Object.values(residentMap || {})) {
    for (const entry of order?.flowers || []) {
      const { itemId, need } = normalizeRequirementPair(entry);
      addOrderPressure(out, itemId, need);
    }
  }

  const customerMap = sync?.orderCustomerTot?.orderCustomer?.orderMap
    || sync?.orderCustomer?.orderMap
    || {};
  for (const order of Object.values(customerMap || {})) {
    const artId = toNumber(order?.artId, null);
    const needArt = toNumber(order?.num, 0);
    if (!artId || !needArt) continue;
    const art = flowerArtConfig.arts?.[artId] || flowerArtConfig.arts?.[String(artId)] || null;
    const haveArt = Math.max(0, toNumber(bag[artId] ?? bag[String(artId)], 0));
    const missingArt = Math.max(0, needArt - haveArt);
    if (!missingArt) continue;
    for (const flowerId of art?.flowerIds || []) {
      addOrderPressure(out, toNumber(flowerId, null), missingArt);
    }
  }

  collectPalacePressure(sync, out);
  return out;
}

export let cachedRackConfigPath = null;

export let cachedRackConfig = null;

/**
 * 读取静态配置里的花架周期参数（c_flowerRack 全局行 id = -1）。
 * 官方值：$sellNum=12（每格单次最多 12 件）、$sellTime=240（每件 240s）⇒ 一批 48 分钟。
 * 读不到就返回空对象，由 getFlowerRackTargetArtCycle 回落到模块默认值。
 */
export function loadFlowerRackCycleConfig(configPath) {
  const resolvedPath = configPath || getDefaultStaticConfigPath();
  if (cachedRackConfig && cachedRackConfigPath === resolvedPath) return cachedRackConfig;
  cachedRackConfigPath = resolvedPath;
  const config = JSON.parse(fs.readFileSync(resolvedPath, "utf8"));
  const rows = decodeConfigRows(findConfigTable(config, "c_flowerRack"), "c_flowerRack");
  const globals = rows.find((row) => toNumber(row.id, null) === -1) || {};
  // 花材直售倍率在 c_flower 全局行（不是 c_flowerRack）：$sellGld/1e4 即客户端 _chgPrice 的 ratio。
  const flowerRows = decodeConfigRows(findConfigTable(config, "c_flower"), "c_flower");
  const flowerGlobals = flowerRows.find((row) => toNumber(row.id, null) === -1) || {};
  const sellGld = toNumber(globals.$sellGld, null) ?? toNumber(flowerGlobals.$sellGld, null);
  cachedRackConfig = {
    sellNum: toNumber(globals.$sellNum, null),
    sellTime: toNumber(globals.$sellTime, null),
    lockTime: toNumber(globals.$lockTime, null),
    sellGld,
    sellGldRate: sellGld == null ? null : sellGld / 10000,
  };
  return cachedRackConfig;
}
