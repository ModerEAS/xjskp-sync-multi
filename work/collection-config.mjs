import fs from "node:fs";
import { decodeConfigRows, findConfigTable } from "./flower-level-config.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

// 花艺三线「达档即领」奖励（纯到达型：经验随正常玩法自动累积，玩家只需要点领取）。
// 取证：docs/specs/2026-12-09-gameplay-handbook/growth-and-social.md §3.1~§3.3 / §7.2，
//       docs/specs/2026-12-08-interface-line-inventory/spec.md §2.2 #25、§3.2；
//       共享文件改动清单见 runtime/tmp/shared-patch/collection-impl.md。
//   配置表：c_flowerCollect，type 11 花农线 / 12 收藏线 / 13 花艺创作线，各 53 行（lvl 0..52）。
//     lvl 0 是占位档无奖励，真正可领的是后面 52 档；奖励道具集合（三线实解）=
//     {1 元宝, 1001 加速卡, 7 水滴, 11 金币, 7002..7055 / 7021..7058 / 7041..7147 称号}，
//     **不含经验道具 2**，所以到达型奖励不需要过经验布防。
//   接口：gs.collectRwd.recv，IArg = {type}（不是 {id}）。客户端证据：G.CollectRwdMgr.recv(type)
//     -> request2("gs.collectRwd.recv",{type:t})；IArg：G.GS.collectRwdIface.IArg_recv {type:0}。
//   服务端账本：sync.collectRwdTot.rwdMap[type] = ICollectRwd
//     { uid, type, lvl, exp, recvIds, uTime, cTime, artCreateRwdList }（G.ICollectRwd）。
//   可领判定复刻客户端红点 G.Red_album.checkRwd：exp >= 本档 exp && 本档 exp > 0 && 本档 id 不在 recvIds。
//     客户端 isCanRecv 用的是 exp > 下一档门槛（严格大于），红点用 >=；本模块按红点口径，偏保守。
//
// 失败关闭（fail-closed）：账本里没有该 type 或 recvIds 不是数组 => known=false => 整轮 0 动作。
// 请求纪律：每个 type 每轮最多 DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND 个动作；失败 10 分钟冷却；
// 领取成功后立刻用返回的同步包核对账本——核对不出结果就不再重试该 type（宁可漏一轮也不重发）。
export const COLLECTION_RWD_IFACES = Object.freeze({
  recv: "gs.collectRwd.recv",
});

export const COLLECTION_RWD_TABLE = "c_flowerCollect";

export const DEFAULT_COLLECTION_TYPES = Object.freeze([11, 12, 13]);

export const DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND = 5;

export const COLLECTION_CLAIM_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

// 同步包里账本可能出现的位置（^ 前缀是 dollar 兜底，与 benefit-box-state.mjs 的 STATE_PATHS 写法一致）。
export const STATE_PATHS = Object.freeze([
  ["collectRwdTot", "rwdMap"],
  ["$collectRwdTot", "rwdMap"],
  ["rwdMap"],
]);

// 仅用于日志/状态展示；奖励组成始终来自配置表，不参与任何发放判断。
export const ITEM_LABELS = Object.freeze({
  1: "元宝", 2: "经验", 7: "水滴", 11: "金币", 957: "随机培育材料", 1001: "加速卡", 1002: "花坊币",
});

export const configCache = new Map();

export function toNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function isPlainObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export function mapValue(map, key) {
  if (!isPlainObject(map)) return null;
  if (Object.hasOwn(map, key)) return map[key];
  return Object.hasOwn(map, String(key)) ? map[String(key)] : null;
}

/** 把配置里的道具数组统一成 [[itemId, count], ...]，非法项直接丢弃。 */
export function normalizeItems(value) {
  const rows = Array.isArray(value) ? value : [];
  const items = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const itemId = toNumber(row[0], null);
    const count = toNumber(row[1], null);
    if (itemId == null || count == null || itemId <= 0 || count <= 0) continue;
    items.push([itemId, count]);
  }
  return items;
}

export function describeCollectionItems(items) {
  return (Array.isArray(items) ? items : [])
    .map(([itemId, count]) => {
      const label = ITEM_LABELS[itemId];
      if (label) return `${label}×${count}`;
      if (itemId >= 7000 && itemId < 8000) return `称号${itemId}×${count}`;
      return `道具${itemId}×${count}`;
    })
    .join("+");
}

/** 汇总一组档位的道具总量：{itemId: count}。用于收益核对（三线元宝合计 7110）。 */
export function sumCollectionItems(tiers) {
  const totals = {};
  for (const tier of Array.isArray(tiers) ? tiers : []) {
    for (const [itemId, count] of tier?.items || []) {
      totals[itemId] = (totals[itemId] || 0) + count;
    }
  }
  return totals;
}

/**
 * 用「已解码的行」构造配置（测试可直接构造行，不必落地 g-data 文件）。
 * 保留 lvl 0 行（无奖励）以便跟配置表行数对齐：真实表每型 53 行、其中 52 行有奖。
 */
export function createCollectionConfig({ rows = [], sourcePath = null } = {}) {
  const byType = new Map();
  for (const row of rows) {
    if (!isPlainObject(row)) continue;
    const type = toNumber(row.type, null);
    const lvl = toNumber(row.lvl, null);
    const id = toNumber(row.id, null);
    if (type == null || type <= 0 || lvl == null || id == null) continue;
    const tier = { id, type, lvl, exp: toNumber(row.exp, 0), items: normalizeItems(row.rewards), name: row.name ?? null };
    if (!byType.has(type)) byType.set(type, []);
    byType.get(type).push(tier);
  }
  const types = [];
  const tierDefsByType = new Map();
  for (const type of [...byType.keys()].sort((left, right) => left - right)) {
    const tierDefs = byType.get(type).sort((left, right) => left.lvl - right.lvl || left.id - right.id);
    tierDefsByType.set(type, tierDefs);
    types.push({ type, tierDefs, claimableTierCount: tierDefs.filter((tier) => tier.exp > 0).length });
  }
  return {
    available: types.length > 0,
    sourcePath,
    types,
    tierDefsByType,
    reasons: types.length ? [] : ["flower-collect-tiers-missing"],
  };
}

export function loadCollectionConfig(configPath = getDefaultStaticConfigPath()) {
  const key = configPath || getDefaultStaticConfigPath();
  if (configCache.has(key)) return configCache.get(key);
  const empty = createCollectionConfig({ sourcePath: null });
  if (!fs.existsSync(key)) {
    configCache.set(key, empty);
    return empty;
  }
  let config = empty;
  try {
    const raw = JSON.parse(fs.readFileSync(key, "utf8"));
    const table = findConfigTable(raw, COLLECTION_RWD_TABLE);
    config = createCollectionConfig({
      rows: table ? decodeConfigRows(table, COLLECTION_RWD_TABLE) : [],
      sourcePath: `${key}: ${COLLECTION_RWD_TABLE}`,
    });
  } catch {
    config = empty;
  }
  configCache.set(key, config);
  return config;
}
