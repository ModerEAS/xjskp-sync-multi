import { parseTimeMs } from "./share-quota.mjs";
import { SHARE_IFACE } from "./video-reward-interfaces.mjs";

/** c_shop_giftbag.type === 1 的行是「免费/广告」礼包 */
export function isFreeGiftbag(row) {
  return Number(row?.type) === 1 && Number(row?.shareId) > 0;
}

// ───────────────────── 免费礼包：静态配置优先 ─────────────────────
// 事实（线上包 game.js, 522.0.8）：
//   gs.shopGiftbag.enter 的返回体是 G.IShopGiftbag 单条数据，只有
//     { uid, dRecord, wRecord, mRecord, tRecord, buyTimeRecord, rTime, uTime, cTime }
//   —— **没有 contentList / shopTmp**。原实现读 contentList，永远拿到空列表，
//   所以路径 C 从未真正发出过领取请求。
//   礼包清单的真实来源是静态表 c_shop_giftbag（客户端 getContentList 用
//   mo.D.each("c_shop_giftbag", ...) 现算），领取入口是
//   UT.share(row.shareId, {opType:1, id:row.id})。
// 限次/冷却（客户端 Red_shopGiftItem.logic_shopGiftItemGet + PShopGiftBagCell 的 cd 判定）：
//   - 次数：按行的 dLimit/wLimit/mLimit/tLimit 选记录表，读 dRecord/wRecord/mRecord/tRecord[shopId]；
//   - rTime 与今天不是同一天时，客户端把「今日已领次数」按 0 处理（服务端会重置当天记录）；
//   - 冷却：buyTimeRecord[shopId] + cd 秒，未到点不可领。

// G.IShopGiftbag 迷你键位（未解码时的原始响应形状）：
//   uid:0, dRecord:"1:{[id:number]:number}", wRecord:"2:…", mRecord:"3:…",
//   tRecord:"4:…", buyTimeRecord:"5:{[id:number]:Date}", rTime:"6:Date",
//   uTime:"7:Date", cTime:"8:Date"
export const MINI_KEYS = {
  dRecord: "1",
  wRecord: "2",
  mRecord: "3",
  tRecord: "4",
  buyTimeRecord: "5",
  rTime: "6",
};

/** 取字段：先按解码后的名字，再退回 G.IShopGiftbag 的迷你键位 */
export function pickStateField(state, field) {
  if (!state || typeof state !== "object") return undefined;
  if (state[field] !== undefined) return state[field];
  const mini = MINI_KEYS[field];
  return mini === undefined ? undefined : state[mini];
}

/**
 * 解析 "1:{[id:number]:number}" 这类记录表。
 * 服务端返回可能是已解码对象、JSON 字符串，或解码失败时的原样文本。
 * 无法解析时返回 null（调用方按「未知」处理）。
 */
export function parseRecordMap(raw) {
  if (raw == null || raw === "") return {};
  if (typeof raw === "string") {
    try {
      return parseRecordMap(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  if (typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    const n = Number(value);
    if (!Number.isFinite(n)) continue;
    out[String(key)] = n;
  }
  return out;
}

/**
 * 按客户端 getBuyRecord 的顺序选限次规则。
 * 返回 { recordField, limit }：limit 为 >0 的正常上限；0 表示「售罄」（配了上限但上限是 0）；
 * limit 为 null 表示该行没有任何限次配置（客户端此时用 tRecord 且不限次）。
 */
export function pickLimitRule(row) {
  const pairs = [
    ["dRecord", row?.dLimit],
    ["wRecord", row?.wLimit],
    ["mRecord", row?.mLimit],
    ["tRecord", row?.tLimit],
  ];
  for (const [recordField, limitRaw] of pairs) {
    if (limitRaw == null || limitRaw === "") continue;
    const limit = Number(Array.isArray(limitRaw) ? limitRaw[0] : limitRaw);
    if (Number.isFinite(limit)) return { recordField, limit };
  }
  return { recordField: null, limit: null };
}

/** rTime 是否与「现在」同一天；无法判定时返回 null（未知） */
export function isSameDay(value, nowMs) {
  const ms = parseTimeMs(value);
  if (ms == null) return null;
  const a = new Date(ms);
  const b = new Date(nowMs);
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

export function toItems(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry) => Array.isArray(entry) && entry.length >= 2)
    .map(([id, qty]) => [Number(id), Number(qty)]);
}

export function sumYuanbao(items) {
  return items
    .filter(([id]) => Number(id) === 1)
    .reduce((sum, [, qty]) => sum + (Number.isFinite(Number(qty)) ? Number(qty) : 0), 0);
}

/**
 * 从静态配置行（c_shop_giftbag，已解码）构建免费礼包候选。
 *
 * 候选过滤：type === 1 且 shareId > 0（isFreeGiftbag）。
 * 限次判定用 enter 返回的 dRecord（今日已领次数）+ rTime（跨天视为 0）。
 * 冷却判定用 buyTimeRecord[shopId] + cd 秒。
 * 关键字段**无法解析时按「未知」处理**：remaining=null、recordUnknown=true、
 * claimable=false（默认保守跳过，由调用方决定是否放宽）。
 *
 * @param {object} state gs.shopGiftbag.enter 的返回体（G.IShopGiftbag）
 * @param {{configRows?: object[], nowMs?: number}} options
 * @returns {Array<{shopId:number, shareId:number, items:number[][], yuanbao:number,
 *   dailyLimit:number|null, cdSeconds:number, claimedToday:number|null,
 *   remaining:number|null, remainingKnown:boolean, recordUnknown:boolean,
 *   cdRemainingSeconds:number|null, claimable:boolean}>}
 */
export function collectFreeGiftbags(state, { configRows, nowMs } = {}) {
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const dRecordRaw = pickStateField(state, "dRecord");
  const dailyRecord = parseRecordMap(dRecordRaw);
  const buyTimeRecordRaw = pickStateField(state, "buyTimeRecord");
  const sameDay = isSameDay(pickStateField(state, "rTime"), now);
  // 记录来源：present=读到了 dRecord；absent=响应里没有该字段（客户端按 0 计）；
  // unparsable=字段存在但解析失败（真正未知，按未知保守处理）。
  const recordSource = dRecordRaw === undefined || dRecordRaw === null || dRecordRaw === ""
    ? "absent"
    : (dailyRecord ? "present" : "unparsable");
  const out = [];

  if (Array.isArray(configRows)) {
    for (const row of configRows) {
      if (!isFreeGiftbag(row)) continue;
      const shopId = Number(row?.id);
      if (!Number.isInteger(shopId) || shopId <= 0) continue;
      const items = toItems(row.items);
      const { recordField, limit } = pickLimitRule(row);
      let claimedToday = null;
      if (recordField !== null) {
        const record = recordField === "dRecord" ? dailyRecord : null;
        if (record) {
          // 客户端逻辑：(dRecord||{})[shopId] || 0
          claimedToday = Number(record[String(shopId)] || 0);
          // rTime 不是今天则今日已领次数按 0 计（服务端已跨天重置）
          if (sameDay === false) claimedToday = 0;
        }
      }
      // 客户端 getBuyRecord：limitType != 0 且 count >= limit 时该行 status=3（售罄）。
      // 限次配置存在但记录读不出来 => 未知，按保守处理（不可领）。
      const recordUnknown = limit != null && limit > 0 && claimedToday == null;
      const remaining = recordUnknown || limit == null
        ? null
        : Math.max(0, limit - (claimedToday ?? 0));
      const cdSeconds = Number(row?.cd) > 0 ? Number(row.cd) : 0;
      const boughtAtMs = parseTimeMs(
        buyTimeRecordRaw && typeof buyTimeRecordRaw === "object"
          ? buyTimeRecordRaw[String(shopId)]
          : null,
      );
      const cdRemainingSeconds = boughtAtMs == null || !cdSeconds
        ? null
        : Math.max(0, Math.ceil((boughtAtMs + cdSeconds * 1000 - now) / 1000));
      const cdBlocked = cdRemainingSeconds != null && cdRemainingSeconds > 0;
      const claimable = !recordUnknown && !cdBlocked && (remaining == null || remaining > 0);
      out.push({
        shopId,
        shareId: Number(row.shareId),
        items,
        yuanbao: sumYuanbao(items),
        dailyLimit: limit,
        cdSeconds,
        claimedToday,
        remaining,
        remainingKnown: remaining != null,
        recordUnknown,
        recordSource,
        cdRemainingSeconds,
        claimable,
      });
    }
    return out;
  }

  // 兼容旧行为：理论上 enter 返回体可能带 contentList（当前线上包没有）。
  // 仅在调用方未提供 configRows 时回退，主流程不再依赖。
  const legacyList = state?.shopGiftBag?.contentList || state?.contentList || [];
  for (const cell of Array.isArray(legacyList) ? legacyList : []) {
    const tmp = cell?.shopTmp;
    const shopId = Number(cell?.shopId ?? tmp?.id);
    if (!Number.isInteger(shopId) || shopId <= 0) continue;
    if (Number(cell?.status) === 3) continue;
    if (!isFreeGiftbag(tmp)) continue;
    const items = toItems(tmp.items);
    const limit = Number(Array.isArray(tmp.dLimit) ? tmp.dLimit[0] : tmp.dLimit) || null;
    out.push({
      shopId,
      shareId: Number(tmp.shareId),
      items,
      yuanbao: sumYuanbao(items),
      dailyLimit: limit,
      cdSeconds: Number(tmp.cd) || 0,
      claimedToday: null,
      remaining: null,
      remainingKnown: false,
      recordUnknown: false,
      recordSource: "legacy-content-list",
      cdRemainingSeconds: null,
      claimable: true,
    });
  }
  return out;
}

/** 领一次免费礼包：本质是 gs.usr.share，ext 里必须带 id = shopId */
export async function claimFreeGiftbag(options) {
  const { request, shopId, shareId, log } = options;
  if (typeof request !== "function") throw new Error("request function is required");
  const sid = Number(shareId);
  const gid = Number(shopId);
  if (!Number.isInteger(sid) || sid <= 0) throw new Error("shareId must be a positive integer");
  if (!Number.isInteger(gid) || gid <= 0) throw new Error("shopId must be a positive integer");
  try {
    const result = await request(SHARE_IFACE, { shareId: sid, ext: { opType: 1, id: gid } }, "free giftbag claim failed");
    log?.({ step: "freeGiftbagClaim", shareId: sid, shopId: gid, ok: true, dsName: result?.dsName ?? null });
    return { ok: true, shareId: sid, shopId: gid, result };
  } catch (error) {
    log?.({ step: "freeGiftbagClaimFailed", shareId: sid, shopId: gid, ok: false, message: String(error?.message || error) });
    return { ok: false, shareId: sid, shopId: gid, error };
  }
}
