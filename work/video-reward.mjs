/**
 * 视频/分享奖励（gs.usr.share）—— 对应客户端 G.UT.share(shareId, opts) → shareMgr.netShare。
 *
 * 证据（线上包 391.0.25, game.js）：
 *   netShare = function(t,e){ request2("gs.usr.share", {shareId:t, ext:e}, ...) }
 *   playVideo 成功回调：c && c.token && (o.token = c.token)
 *   支付宝渠道 playVideo 回调为 r(null) —— 不产生 token
 *   持「免视频月卡」(isAdCard) 时：直接 s(i,o,...) 调同一 RPC，不播广告、不带 token
 *
 * 因此本模块按「广告卡用户」的方式发请求：{ shareId, ext: { opType: 1 } }。
 */
import { parseTimeMs } from "./share-quota.mjs";

export const SHARE_IFACE = "gs.usr.share";

/** 客户端 18 个视频/分享入口中，PC 端值得试的 id（逆向 A-video-flow.md） */
export const VIDEO_SHARE_IDS = {
  waterwheel: 9,      // 水车视频桶
  doubleCoin: 11,     // 双倍金币
  orderResident: 5,   // 居民订单 1-6
  orderResident7: 19, // 第 7 单
  orderResident8: 34, // 第 8 单
  freeWater: 13,      // 免费水补领
  cultivateSpeed: 2,  // 培育加速
  decorateSpeed: 32,  // 装饰加速
  islandFlower: 3,    // 岛屿花一键收
  pearlFree: 10,      // 珍珠免费
  welfareBox: 12,     // 福利箱抽奖
  familyBuild: 14,    // 家族建造
  activityGift: 17,   // 活动礼包
  familyMatch: 18,    // 家族赛
  activityTask: 24,   // 活动任务
};

export function buildShareArgs(shareId, ext) {
  const id = Number(shareId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error("shareId must be a positive integer");
  }
  const base = { opType: 1 };
  const merged = { ...base, ...(ext && typeof ext === "object" ? ext : {}) };
  return { shareId: id, ext: merged };
}

/**
 * 部分 shareId 的 ext 必须带参数，否则服务端直接回 $argErr（客户端请求的参数有误）。
 *
 * 客户端依据（线上包 game.js, 522.0.8）：
 *   - shareId 13「中午晚上水滴补领」：
 *       PFreeWaterComp._initComps: receiveIdx = n（n 取 0/1，对应 c_gameCfg.$freeWaterTime 两个时段档）
 *       PFreeWaterComp._receiveWater: UT.share(13, { opType: 1, id: this.d.receiveIdx })
 *     => ext 必须带 id（0 或 1），基线 { opType: 1 } 会 $argErr。
 *   - shareId 14「公会视频建设」：
 *       P_xxx._tap_btn_ad: UT.share(14, { opType: 1, id: 1 })
 *     => ext 必须带 id = 1。
 *   - shareId 8「商城礼包免费领元宝」：
 *       PShopGiftBagCell_Ad._tap_btn_ad: UT.share(c_shop_giftbag[shopId].shareId, { opType:1, id: shopId })
 *     => 走 claimFreeGiftbag，ext.id = shopId（不在本表重复声明）。
 *   - shareId 9 / 10 / 11：客户端调用均为 { opType: 1 }，无 id。
 */
export const SHARE_EXT_REQUIREMENTS = {
  13: { requiresId: true, idCandidates: [0, 1], note: "免费水滴补领：id = receiveIdx(0/1)" },
  14: { requiresId: true, idCandidates: [1], note: "公会视频建设：id = 1" },
};

/**
 * 为某些 shareId 计算客户端真实发送的 ext。
 * 已知需要 id 的入口见 SHARE_EXT_REQUIREMENTS；其余入口客户端只发 { opType: 1 }。
 * @param {number} shareId
 * @param {{id?: number}} options 调用方显式指定的 id（优先）
 * @returns {{ext: object, idSource: string}}
 */
export function buildShareExt(shareId, { id } = {}) {
  const sid = Number(shareId);
  const rule = SHARE_EXT_REQUIREMENTS[sid];
  const explicitId = Number.isInteger(Number(id)) ? Number(id) : null;
  if (rule) {
    const candidates = Array.isArray(rule.idCandidates) ? rule.idCandidates : [];
    const resolvedId = explicitId != null ? explicitId : candidates[0];
    if (!Number.isInteger(resolvedId)) {
      return { ext: { opType: 1 }, idSource: "missing-required-id" };
    }
    return {
      ext: { opType: 1, id: resolvedId },
      idSource: explicitId != null ? "explicit" : "default-candidate",
    };
  }
  if (explicitId != null) return { ext: { opType: 1, id: explicitId }, idSource: "explicit" };
  return { ext: { opType: 1 }, idSource: "none" };
}

/**
 * 生成一次领取可能需要的全部 ext 变体。
 *
 * 大部分入口只有一种 ext；13（水滴补领）必须把 receiveIdx 的 0/1 两个档位都试一遍
 * （客户端 PFreeWaterComp 为每个档位各建一个按钮），所以这里返回多个变体。
 * 依据见 SHARE_EXT_REQUIREMENTS 注释。
 */
export function buildShareExtVariants(shareId, { id } = {}) {
  const rule = SHARE_EXT_REQUIREMENTS[Number(shareId)];
  if (
    rule
    && Array.isArray(rule.idCandidates)
    && rule.idCandidates.length > 0
    && !Number.isInteger(Number(id))
  ) {
    // 展开客户端真实候选时标记 default-candidate；只有调用方显式指定 id 才记 explicit。
    return rule.idCandidates.map((candidate) => ({
      ext: { opType: 1, id: candidate },
      idSource: "default-candidate",
    }));
  }
  return [buildShareExt(shareId, { id })];
}

export function parseShareIdList(value) {
  return String(value ?? "")
    .split(/[,;\s]+/)
    .map((item) => Number(item))
    .filter((n) => Number.isInteger(n) && n > 0);
}

export function isVideoShareEnabled(env = process.env) {
  return String(env.AUTO_CLAIM_VIDEO_SHARE ?? "") === "1";
}

// ───────────────────── 账号设置驱动的入口开关（默认全部开启） ─────────────────────
// 每个入口 = 一个账号设置布尔项（WebUI 可配） + 可选 env 兜底。
// 判定顺序（「账号设置优先、env 兜底、最后默认开启」）：
//   1) 账号设置里该键是布尔值 => 以它为准（true 开、false 关）；
//   2) 账号设置缺省（undefined）=> 才看 env 兜底变量；
//   3) 都没有 => **开启**（2026-12-08 用户决定；旧版本这里是关闭）。
// 注意：这些入口会绕过看广告直接领奖，存在账号被风控的风险，用户可在控制台逐项关闭。
//
// shareId 与 ext 依据 docs/specs/2026-12-08-video-reward-audit/spec.md §3.1：
//   8/15 商城礼包（元宝/水滴）—— ext.id = shopId，走 claimFreeGiftbag，不在此表发 share；
//   9 水车视频奖励（水滴×30，日 6）—— ext {opType:1}；
//   10 观看视频领珍珠（珍珠×500，日 2）—— ext {opType:1}；
//   11 双倍金币 buff（日 999，无道具奖励）—— ext {opType:1}；
//   13 中午/晚上水滴补领（日 3）—— ext 必须带 id = receiveIdx(0/1)；
//   14 公会视频建设（日 1，元宝×10）—— ext 必须带 id = 1。
export const VIDEO_REWARD_SETTING_ENTRIES = Object.freeze({
  claimShopGiftbagYuanbaoVideo: Object.freeze({
    kind: "giftbag",
    label: "商城礼包看视频免费领元宝",
    shareId: 8,
    envKey: "AUTO_CLAIM_GIFTBAG_YUANBAO",
  }),
  claimShopGiftbagWaterVideo: Object.freeze({
    kind: "giftbag",
    label: "商城礼包看视频免费领水滴",
    shareId: 15,
    envKey: "AUTO_CLAIM_GIFTBAG_WATER",
  }),
  claimWaterwheelVideoReward: Object.freeze({
    kind: "share",
    label: "水车领取水桶看视频奖励（水滴×30）",
    shareId: 9,
    envKey: "AUTO_CLAIM_SHARE_WATERWHEEL",
  }),
  claimPearlVideoReward: Object.freeze({
    kind: "share",
    label: "观看视频领珍珠（珍珠×500）",
    shareId: 10,
    envKey: "AUTO_CLAIM_SHARE_PEARL",
  }),
  claimDoubleGoldVideo: Object.freeze({
    kind: "share",
    label: "看视频双倍金币（仅 buff，无道具奖励）",
    shareId: 11,
    envKey: "AUTO_CLAIM_SHARE_DOUBLE_GOLD",
  }),
  claimWaterSupplementVideo: Object.freeze({
    kind: "share",
    label: "中午/晚上水滴补领",
    shareId: 13,
    envKey: "AUTO_CLAIM_SHARE_WATER_SUPPLEMENT",
  }),
  claimGuildVideoReward: Object.freeze({
    kind: "share",
    label: "公会视频建设",
    shareId: 14,
    envKey: "AUTO_CLAIM_SHARE_GUILD",
  }),
});

/**
 * 解析某个入口是否开启：账号设置优先、env 兜底。
 * @param {string} settingKey VIDEO_REWARD_SETTING_ENTRIES 的键
 * @param {{settings?: object, env?: object}} options
 * @returns {{enabled: boolean, source: "profile-setting"|"env"|"default"}}
 */
export function resolveVideoRewardEntryEnabled(settingKey, { settings, env = process.env } = {}) {
  const entry = VIDEO_REWARD_SETTING_ENTRIES[settingKey];
  const value = settings?.[settingKey];
  if (typeof value === "boolean") return { enabled: value, source: "profile-setting" };
  if (entry && String(env?.[entry.envKey] ?? "") === "1") {
    return { enabled: true, source: "env" };
  }
  // 2026-12-08 用户决定：这些入口默认开启，控制台逐项关闭。
  // 账号设置里缺省（老配置文件 / 没有 PROFILE_SETTINGS_PATH）也按开启处理，
  // 否则"改了默认值但运行时仍关着"。
  return { enabled: true, source: "default" };
}

/** 一次性解析全部入口（默认全开；供 worker 每轮读取账号设置后使用） */
export function resolveVideoRewardSettings({ settings, env = process.env } = {}) {
  const out = {};
  for (const settingKey of Object.keys(VIDEO_REWARD_SETTING_ENTRIES)) {
    out[settingKey] = resolveVideoRewardEntryEnabled(settingKey, { settings, env });
  }
  return out;
}

/**
 * 发一次 share 领奖。
 * @param {{request: Function, shareId: number, ext?: object, log?: Function}} options
 * request(iface, args, message) 由调用方注入，返回 { value, dsName }。
 */
export async function claimShareReward(options) {
  const { request, shareId, ext, id, log } = options;
  if (typeof request !== "function") throw new Error("request function is required");
  // 未显式给 ext 时，按客户端真实签名补齐（见 SHARE_EXT_REQUIREMENTS）。
  const resolvedExt = ext && typeof ext === "object"
    ? ext
    : buildShareExt(shareId, { id }).ext;
  const args = buildShareArgs(shareId, resolvedExt);
  try {
    const result = await request(SHARE_IFACE, args, "share reward claim failed");
    log?.({
      step: "videoShareClaim",
      shareId: args.shareId,
      ext: args.ext,
      ok: true,
      dsName: result?.dsName ?? null,
      responseKeys: summarizeResponseKeys(result?.value),
    });
    return { ok: true, args, result };
  } catch (error) {
    log?.({
      step: "videoShareClaimFailed",
      shareId: args.shareId,
      ext: args.ext,
      ok: false,
      message: String(error?.message || error),
    });
    return { ok: false, args, error };
  }
}

/** 诊断用：只暴露顶层 key 列表，避免把整包同步数据写进日志 */
function summarizeResponseKeys(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  return keys.slice(0, 24);
}

// ───────────────────────── 订单侧视频奖励 ─────────────────────────
// 客户端：orderFlowerCtrl.recvOrderRwd(id) → gs.orderFlower.recvOrderRwd {target:id}
// 官方 DS：IArg_recvOrderRwd = {target:0}，无 token 字段；另有 ressuieOrderRwd {}（原始拼写）
export const ORDER_VIDEO_IFACES = {
  recvOrderRwd: "gs.orderFlower.recvOrderRwd",
  ressuieOrderRwd: "gs.orderFlower.ressuieOrderRwd",
};

export function isVideoOrderRewardEnabled(env = process.env) {
  return String(env.AUTO_CLAIM_VIDEO_ORDER ?? "") === "1";
}

/** 从 summarizeOrderFlowerStatus() 的结果里挑出「视频订单」候选 */
export function collectVideoOrderCandidates(orderStatus) {
  const lists = [
    orderStatus?.ordinary?.orders,
    orderStatus?.satin?.orders,
    orderStatus?.decorate?.orders,
  ];
  const out = [];
  const seen = new Set();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const order of list) {
      if (!order || !order.isVideo) continue;
      const target = Number(order.boxId);
      if (!Number.isInteger(target) || target < 0 || seen.has(target)) continue;
      seen.add(target);
      out.push({
        target,
        orderId: order.id ?? order.orderId ?? null,
        videoRwd: order.videoRwd ?? null,
        status: order.status ?? null,
      });
    }
  }
  return out;
}

export async function claimOrderVideoReward(options) {
  const { request, target, iface, log } = options;
  if (typeof request !== "function") throw new Error("request function is required");
  const normalized = Number(target);
  if (!Number.isInteger(normalized) || normalized < 0) {
    throw new Error("target must be a non-negative integer");
  }
  const useIface = iface || ORDER_VIDEO_IFACES.recvOrderRwd;
  try {
    const result = await request(useIface, { target: normalized }, "order video reward claim failed");
    log?.({ step: "videoOrderClaim", iface: useIface, target: normalized, ok: true, dsName: result?.dsName ?? null });
    return { ok: true, target: normalized, iface: useIface, result };
  } catch (error) {
    log?.({ step: "videoOrderClaimFailed", iface: useIface, target: normalized, ok: false, message: String(error?.message || error) });
    return { ok: false, target: normalized, iface: useIface, error };
  }
}
/**
 * gs.shopGiftbag —— 商城礼包（含「免费元宝礼包」这类看视频免费领的）
 * 客户端：shopGiftbagCtrl.enter {} → buy {shopId, num}
 * 广告路径不走 buy，而是 UT.share(c_shop_giftbag[shopId].shareId, {opType:1, id:shopId})
 */
export const SHOP_GIFTBAG_IFACES = {
  enter: "gs.shopGiftbag.enter",
  buy: "gs.shopGiftbag.buy",
};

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
const MINI_KEYS = {
  dRecord: "1",
  wRecord: "2",
  mRecord: "3",
  tRecord: "4",
  buyTimeRecord: "5",
  rTime: "6",
};

/** 取字段：先按解码后的名字，再退回 G.IShopGiftbag 的迷你键位 */
function pickStateField(state, field) {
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
function pickLimitRule(row) {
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
function isSameDay(value, nowMs) {
  const ms = parseTimeMs(value);
  if (ms == null) return null;
  const a = new Date(ms);
  const b = new Date(nowMs);
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

function toItems(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry) => Array.isArray(entry) && entry.length >= 2)
    .map(([id, qty]) => [Number(id), Number(qty)]);
}

function sumYuanbao(items) {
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

// ── 每日额度门控（当日上限 + 已领次数）已拆到 work/share-quota.mjs，本次为纯搬迁 ──
// 重导出保留对外接口不变：work/video-reward.test.mjs、work/inspect-garden-dryrun.mjs 仍从本文件 import。
export {
  parseShareTot,
  readShareDailyLimit,
  isShareQuotaExhausted,
  buildShareQuotaPlan,
} from "./share-quota.mjs";
