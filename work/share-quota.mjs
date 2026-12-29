/**
 * 每日额度门控（c_share.limit + 同步包 shareTot）—— 纯计算，不发任何请求。
 *
 * 2026-12-09 从 work/video-reward.mjs 原样搬出：该文件 950 行，超过项目 500 行上限。
 * 搬迁方式是逐字节纯搬迁，函数体一个字符都没改；对外 4 个名字仍由 work/video-reward.mjs
 * 重导出，所以 work/video-reward.test.mjs 与 work/inspect-garden-dryrun.mjs 无需改动。
 *
 * parseTimeMs 也被 work/video-reward.mjs 用于礼包冷却与 isSameDay，故本文件导出它、
 * 由 work/video-reward.mjs import 回去：不复制实现，避免两处走偏。
 */

// ═════════════════ 每日额度门控（c_share.limit + 同步包 shareTot） ═════════════════
// 动机（用户原话）：「发过了就不要再发一次，不然就要被服务器当做异常处理了」。
// 现状问题：水车视频桶每天只能领 6 次、珍珠 2 次，用完之后每小时还在发大量无效请求，
// 服务端持续回业务错误 —— 这正是「被当异常」的来源。本段只做「发之前先读账本」的纯计算。
//
// 客户端依据（全部反查线上包 game.js，与 c_share 实解对齐）：
//   1) 次数上限 = c_share[shareId].limit；已领次数记在 shareMgr.getMb(shareId).recvCnt。
//      shareOverRwd: var a=n.limit, c=(getMb(r)||{}).recvCnt||0; return a&&c>=a
//      ⇒ 已领 >= limit 即「超次」，limit 为 0 时返回 falsy = 不限次。
//   2) 计数来源 = 同步包 shareTot。mo.BaseMgr.updateTot 只认 {list, map, data} 三种形状，
//      G.IShare = {uid:0, tmpId:1, shareCnt:2, recvCnt:3, recvTime:"4:Date", totCnt:5, uTime:"6:Date", cTime:"7:Date"}
//      ⇒ 记录可能以具名键或迷你数字键出现，两种都要认。
//      getMb 拿不到记录时客户端按 0 计 ⇒ 「容器可读但没有该 shareId 的记录」= 今天领了 0 次。
//   3) 跨天清零：refreshFuncMap[1] =
//        o<mo.DATE.today().getTime() && (n.shareCnt=n.recvCnt=0, n.recvTime=null)
//      ⇒ limitType===1 且记录 uTime 早于本地今天 0 点 ⇒ 当日已领次数按 0 计。
//   4) 部分入口的 UI 用 shareCnt 判（9 水车、10 珍珠：limit<=getMb(id).shareCnt），
//      服务端 shareOverRwd 用 recvCnt 判 ⇒ 取两者最大值，任一达上限即停发（不会漏判）。
//
// 配置数字必须实解，不许估算：2026-12-09 实解 runtime/game-data/versions/35eb7/g-data.35eb7.text
// 的 c_share 全表 88 行（limitType 全部 = 1）：4→50、8→20、9→6、10→2、11→999、13→3、14→1、15→10。
//
// 未知数据的保守方向（**定死：fail-open，放行**）：
//   上限读不到（配置缺失/行缺失/limit 脏值）或已领次数读不到（同步包没 shareTot / 记录脏）时，
//   本门控**不拦**，只打 videoShareQuotaUnknown 日志。理由：
//     ① 本门控要消掉的是「额度明确用尽还每 60 秒重发」这种确定性浪费（占绝大多数）；
//     ② 对「读不到」也拦会造成两种**静默漏领**：部署缺 g-data 时整条视频奖励链永久不发；
//        同步包不含 shareTot 时同理。而用户明确要求「送的氪金道具一点都不能少领」；
//     ③ 放行的最坏代价只是维持改动前的现状（每 shareId 每 60 秒最多 1 次，已有节流），
//        且日志会立刻暴露异常状态，便于排查。
//   换句话说：**只有在有正向证据（上限与已用次数都可读，且已用 >= 上限）时才拦**。

/** G.IShare 的迷你键位（未解码时的原始形状），与 mo.DS.setSingle 注册表逐字对应 */
const SHARE_RECORD_MINI_KEYS = Object.freeze({
  tmpId: "1",
  shareCnt: "2",
  recvCnt: "3",
  recvTime: "4",
  totCnt: "5",
  uTime: "6",
  cTime: "7",
});

/** 计数类字段：非有限非负数字一律返回 null（未知），不编造 0 */
function toShareCount(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** 本地时区的「今天 0 点」（客户端 mo.DATE.today() 的等价物） */
export function startOfLocalDay(ms) {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

// 同进程已确认成功用量：只认服务端成功应答后的内存累计；不读余额、不写持久账本，重启即空。
// key 用本地零点毫秒与 shareId，故跨本地日自然从0起算；旧日key留着也不会被下一日命中。
export function confirmedShareUsageKey(shareId, nowMs) {
  return `${startOfLocalDay(nowMs)}:${shareId}`;
}

/** 读某 shareId 在 nowMs 所在本地日已确认成功次数；无表/无记录/脏值都按0，不改fail-open。 */
export function getConfirmedShareUsage(confirmedUsage, shareId, nowMs = Date.now()) {
  const id = Number(shareId);
  const now = Number(nowMs);
  if (!(confirmedUsage instanceof Map) || !Number.isInteger(id) || id <= 0 || !Number.isFinite(now)) return 0;
  const raw = confirmedUsage.get(confirmedShareUsageKey(id, now));
  const count = Number(raw);
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

/** 仅在服务端对某次领奖给出成功应答后调用：同进程、本地日+shareId加1，返回新确认数。 */
export function recordConfirmedShareUsage(confirmedUsage, shareId, nowMs = Date.now()) {
  if (!(confirmedUsage instanceof Map)) throw new TypeError("confirmedUsage Map is required");
  const id = Number(shareId);
  const now = Number(nowMs);
  if (!Number.isInteger(id) || id <= 0) throw new RangeError("confirmedUsage shareId must be a positive integer");
  if (!Number.isFinite(now)) throw new RangeError("confirmedUsage nowMs must be finite");
  const key = confirmedShareUsageKey(id, now);
  const next = getConfirmedShareUsage(confirmedUsage, id, now) + 1;
  confirmedUsage.set(key, next);
  return next;
}

/** 把一条 G.IShare 记录规整成统一形状；无法识别返回 null（脏数据不抛） */
function normalizeShareRecord(value, fallbackShareId) {
  let raw = value;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const hasOwn = Object.prototype.hasOwnProperty;
  const miniKeyed = !hasOwn.call(raw, "tmpId")
    && !hasOwn.call(raw, "shareCnt")
    && !hasOwn.call(raw, "recvCnt")
    && !hasOwn.call(raw, "uTime");
  const pick = (field) => (hasOwn.call(raw, field) ? raw[field] : raw[SHARE_RECORD_MINI_KEYS[field]]);
  const tmpId = Number(pick("tmpId"));
  const shareId = Number.isInteger(tmpId) && tmpId > 0 ? tmpId : fallbackShareId;
  if (!Number.isInteger(shareId) || shareId <= 0) return null;
  return {
    shareId,
    tmpId: Number.isInteger(tmpId) && tmpId > 0 ? tmpId : null,
    shareCnt: toShareCount(pick("shareCnt")),
    recvCnt: toShareCount(pick("recvCnt")),
    totCnt: toShareCount(pick("totCnt")),
    recvTimeMs: parseTimeMs(pick("recvTime")),
    uTimeMs: parseTimeMs(pick("uTime")),
    miniKeyed,
  };
}

/** 判断同步包里 shareTot 的来源：整包 syncValue 或 shareTot 本身都接受 */
function pickShareTotPayload(input) {
  if (!input || typeof input !== "object") return { present: false, payload: null };
  if (Object.prototype.hasOwnProperty.call(input, "shareTot")) {
    return { present: input.shareTot != null, payload: input.shareTot };
  }
  // 直接把 shareTot 容器传进来（{map}/{list}/{shareId:record}）时也接受
  if (input.map !== undefined || input.list !== undefined) return { present: true, payload: input };
  const keys = Object.keys(input);
  if (keys.length > 0 && keys.every((key) => /^\d+$/.test(key))) return { present: true, payload: input };
  return { present: false, payload: null };
}

function collectShareRecordsInto(map, base) {
  const byShareId = new Map();
  let dirtyCount = 0;
  for (const [key, value] of Object.entries(map)) {
    const fallbackId = /^\d+$/.test(key) ? Number(key) : null;
    const record = normalizeShareRecord(value, fallbackId);
    if (!record) { dirtyCount += 1; continue; }
    byShareId.set(record.shareId, record);
  }
  return { ...base, parsable: true, byShareId, dirtyCount };
}

function collectShareRecordList(list, base) {
  const byShareId = new Map();
  let dirtyCount = 0;
  for (const entry of Array.isArray(list) ? list : []) {
    const record = normalizeShareRecord(entry, null);
    if (!record) { dirtyCount += 1; continue; }
    byShareId.set(record.shareId, record);
  }
  return { ...base, parsable: true, source: "list", byShareId, dirtyCount };
}

/**
 * 解析同步包里的 shareTot（G.IShare 记录表）。
 * @param {object} input 同步包 syncValue（含 shareTot），或 shareTot 容器本身
 * @returns {{present:boolean, parsable:boolean, source:string, dirtyCount:number,
 *   byShareId: Map<number, {shareId:number, tmpId:number|null, shareCnt:number|null,
 *   recvCnt:number|null, totCnt:number|null, recvTimeMs:number|null, uTimeMs:number|null,
 *   miniKeyed:boolean}>}}
 *   present=同步包有没有 shareTot 字段；parsable=结构可解析（脏数据 false，永不抛）
 */
export function parseShareTot(input) {
  const { present, payload } = pickShareTotPayload(input);
  const base = { present, parsable: false, source: "none", dirtyCount: 0, byShareId: new Map() };
  if (!present) return base;
  let raw = payload;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { return base; }
  }
  if (Array.isArray(raw)) return collectShareRecordList(raw, base);
  if (!raw || typeof raw !== "object") return base;
  // mo.BaseMgr.updateTot 的两种标准形状
  if (raw.map && typeof raw.map === "object" && !Array.isArray(raw.map)) {
    return collectShareRecordsInto(raw.map, { ...base, source: "map" });
  }
  if (Array.isArray(raw.list)) return collectShareRecordList(raw.list, base);
  // 扁平形状：{shareId: record}；空对象也算可解析（= 一次都没分享过）
  const entries = Object.entries(raw).filter(([key]) => /^\d+$/.test(key));
  if (entries.length > 0 || Object.keys(raw).length === 0) {
    return collectShareRecordsInto(Object.fromEntries(entries), { ...base, source: "flat" });
  }
  return base;
}

/**
 * 从解码后的 c_share 行读某个 shareId 的「当日上限」。
 * 配置加载（findLatestStaticConfigPath + findConfigTable + decodeConfigRows）由调用方负责，
 * 本函数只做纯判定，与 collectFreeGiftbags(state, {configRows}) 的注入风格一致。
 * @param {number} shareId
 * @param {{configRows?: object[]}} options
 * @returns {{shareId:number|null, found:boolean, limit:number|null, limitType:number|null,
 *   dailyReset:boolean, unlimited:boolean, cdSeconds:number, unknownLimit:boolean, reason:string}}
 *   reason: ok | share-id-invalid | config-missing | row-missing | limit-invalid
 */
export function readShareDailyLimit(shareId, { configRows } = {}) {
  const id = Number(shareId);
  const base = {
    shareId: Number.isInteger(id) && id > 0 ? id : null,
    found: false,
    limit: null,
    limitType: null,
    dailyReset: false,
    unlimited: false,
    cdSeconds: 0,
    unknownLimit: true,
    reason: "share-id-invalid",
  };
  if (!Number.isInteger(id) || id <= 0) return base;
  if (!Array.isArray(configRows) || configRows.length === 0) {
    return { ...base, reason: "config-missing" };
  }
  const row = configRows.find((item) => Number(item?.id) === id);
  if (!row) return { ...base, reason: "row-missing" };
  const limitTypeRaw = Number(row.limitType);
  const limitType = Number.isFinite(limitTypeRaw) ? limitTypeRaw : null;
  const cdSeconds = Number(row.cd) > 0 ? Number(row.cd) : 0;
  const out = { ...base, found: true, limitType, dailyReset: limitTypeRaw === 1, cdSeconds };
  const rawLimit = row.limit;
  const limit = rawLimit == null || rawLimit === ""
    ? NaN
    : Number(Array.isArray(rawLimit) ? rawLimit[0] : rawLimit);
  if (!Number.isFinite(limit) || limit < 0) return { ...out, reason: "limit-invalid" };
  // limit=0：客户端 shareOverRwd 返回 falsy => 不限次
  if (limit === 0) return { ...out, limit: 0, unlimited: true, unknownLimit: false, reason: "ok" };
  return { ...out, limit, unknownLimit: false, reason: "ok" };
}

/** 归一化上限信息：接受 readShareDailyLimit 的结果，也接受直接给数字 */
function resolveQuotaLimit(limitInfo) {
  if (typeof limitInfo === "number") {
    const limit = Number(limitInfo);
    if (!Number.isFinite(limit) || limit < 0) return null;
    return { limit, limitType: 1, dailyReset: true, unlimited: limit === 0 };
  }
  if (!limitInfo || typeof limitInfo !== "object") return null;
  if (limitInfo.unknownLimit === true) return null;
  const limit = Number(limitInfo.limit);
  if (!Number.isFinite(limit) || limit < 0) return null;
  const limitType = Number(limitInfo.limitType);
  return {
    limit,
    limitType: Number.isFinite(limitType) ? limitType : null,
    dailyReset: limitInfo.dailyReset === true || limitType === 1,
    unlimited: limitInfo.unlimited === true || limit === 0,
  };
}

/**
 * 判定「这一轮还要不要为这个 shareId 发请求」。
 * @param {number} shareId
 * @param {{shareTot?: object, record?: object, limitInfo?: object|number, nowMs?: number}} options
 *   shareTot 传 parseShareTot(...) 的结果；record 可显式覆盖单条记录
 *   confirmedUsage（可选 Map）为同进程、本地日+shareId的成功确认数；与同步用量取较大值，同步未知时用它补足。
 * @returns {{shareId:number|null, exhausted:boolean, reason:string, limit:number|null,
 *   limitKnown:boolean, unlimited:boolean, recvCnt:number|null, shareCnt:number|null,
 *   usedCount:number|null, usedSource:string, remaining:number|null, crossDayReset:boolean,
 *   usageKnown:boolean, sameDay:boolean|null, confirmedUsedCount:number}}
 *   reason: ok | quota-exhausted | unknown-limit | unknown-usage | unlimited | invalid-share-id
 *   exhausted=true 表示「本轮停发」（不是「额度一定用尽」，见文件头 fail-open 说明）
 */
export function isShareQuotaExhausted(shareId, { shareTot, record, limitInfo, nowMs, confirmedUsage } = {}) {
  const id = Number(shareId);
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const confirmedUsedCount = getConfirmedShareUsage(confirmedUsage, id, now);
  const base = {
    shareId: Number.isInteger(id) && id > 0 ? id : null,
    exhausted: false,
    reason: "ok",
    limit: null,
    limitKnown: false,
    unlimited: false,
    recvCnt: null,
    shareCnt: null,
    usedCount: null,
    usedSource: "none",
    remaining: null,
    crossDayReset: false,
    usageKnown: false,
    sameDay: null,
    confirmedUsedCount,
  };
  if (!Number.isInteger(id) || id <= 0) return { ...base, exhausted: true, reason: "invalid-share-id" };
  const parsedTot = shareTot && typeof shareTot === "object" ? shareTot : null;
  const containerUsable = parsedTot
    ? parsedTot.present === true && parsedTot.parsable === true
    : null;
  const fromTot = containerUsable === true && parsedTot.byShareId instanceof Map
    ? parsedTot.byShareId.get(id) || null
    : null;
  const rec = record && typeof record === "object" ? record : fromTot;
  const recvCnt = rec ? toShareCount(rec.recvCnt) : null;
  const shareCnt = rec ? toShareCount(rec.shareCnt) : null;
  const uTimeMs = rec ? parseTimeMs(rec.uTimeMs ?? rec.uTime) : null;
  const limit = resolveQuotaLimit(limitInfo);
  const crossDayReset = limit?.dailyReset === true
    && uTimeMs != null
    && uTimeMs < startOfLocalDay(now);
  let usageKnown = false;
  let usedCount = null;
  let usedSource = "none";
  if (crossDayReset) {
    usageKnown = true;
    usedCount = 0;
    usedSource = "daily-reset";
  } else if (recvCnt != null || shareCnt != null) {
    const recvValue = recvCnt ?? 0;
    const shareValue = shareCnt ?? 0;
    usageKnown = true;
    usedCount = Math.max(recvValue, shareValue);
    usedSource = recvCnt == null
      ? "shareCnt"
      : (shareCnt == null ? "recvCnt" : (shareValue > recvValue ? "shareCnt" : "recvCnt"));
  } else if (rec == null && containerUsable === true) {
    // 容器可读但没有该 shareId 的记录：客户端 getMb 返回 undefined，按已领 0 次
    usageKnown = true;
    usedCount = 0;
    usedSource = "absent-record";
  }
  // 同步快照可能滞后：本进程已收到成功应答的用量与同步值取较大值；确认数>0时还可补足未知用量。
  if (confirmedUsedCount > 0 && (!usageKnown || confirmedUsedCount > usedCount)) {
    usageKnown = true;
    usedCount = confirmedUsedCount;
    usedSource = "confirmed-success";
  }
  const sameDay = uTimeMs == null ? null : uTimeMs >= startOfLocalDay(now);
  const out = {
    ...base,
    limit: limit ? limit.limit : null,
    limitKnown: Boolean(limit),
    unlimited: limit?.unlimited === true,
    recvCnt,
    shareCnt,
    usedCount,
    usedSource,
    crossDayReset,
    usageKnown,
    sameDay,
  };
  if (!limit) return { ...out, reason: "unknown-limit" };
  if (limit.unlimited) return { ...out, reason: "unlimited" };
  if (!usageKnown) return { ...out, reason: "unknown-usage" };
  const remaining = Math.max(0, limit.limit - usedCount);
  if (usedCount >= limit.limit) {
    return { ...out, exhausted: true, reason: "quota-exhausted", remaining: 0 };
  }
  return { ...out, reason: "ok", remaining };
}

function buildQuotaLogEntry(step, target, quota, nowMs) {
  return {
    step,
    shareId: quota.shareId,
    settingKey: target?.settingKey ?? null,
    settingSource: target?.source ?? null,
    reason: quota.reason,
    limit: quota.limit,
    limitKnown: quota.limitKnown,
    unlimited: quota.unlimited,
    usageKnown: quota.usageKnown,
    usedCount: quota.usedCount,
    usedSource: quota.usedSource,
    recvCnt: quota.recvCnt,
    shareCnt: quota.shareCnt,
    confirmedUsedCount: quota.confirmedUsedCount,
    remaining: quota.remaining,
    crossDayReset: quota.crossDayReset,
    sameDay: quota.sameDay,
    nowMs,
  };
}

/**
 * 把「本轮准备领取的 shareId 列表」筛成「额度还够的」+「停发的」，并给出可落日志的清单。
 * 调用方（dryrun）只需 for..of plan.allowed，把 plan.logs 逐条 console.log 即可。
 * @param {Array<{shareId:number, settingKey?:string|null, source?:string}>} targets
 * @param {{syncValue?:object, shareTot?:object, configRows?:object[], nowMs?:number, confirmedUsage?:Map<string, number>}} options
 * @returns {{allowed:object[], blocked:object[], logs:object[], unknownCount:number, summary:object}}
 */
export function buildShareQuotaPlan(targets, options = {}) {
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const parsedTot = options.shareTot && typeof options.shareTot === "object"
    ? options.shareTot
    : parseShareTot(options.syncValue);
  const configRows = Array.isArray(options.configRows) ? options.configRows : [];
  const allowed = [];
  const blocked = [];
  const logs = [];
  let unknownCount = 0;
  for (const target of Array.isArray(targets) ? targets : []) {
    const shareId = Number(target?.shareId);
    const limitInfo = readShareDailyLimit(shareId, { configRows });
    const quota = isShareQuotaExhausted(shareId, { shareTot: parsedTot, limitInfo, nowMs, confirmedUsage: options.confirmedUsage });
    if (quota.exhausted) {
      blocked.push({ ...target, quota, reason: quota.reason });
      logs.push(buildQuotaLogEntry("videoShareQuotaExhausted", target, quota, nowMs));
      continue;
    }
    allowed.push({ ...target, quota });
    if (!quota.limitKnown || !quota.usageKnown) {
      unknownCount += 1;
      logs.push(buildQuotaLogEntry("videoShareQuotaUnknown", target, quota, nowMs));
    }
  }
  return {
    allowed,
    blocked,
    logs,
    unknownCount,
    summary: {
      checkedCount: allowed.length + blocked.length,
      blockedCount: blocked.length,
      unknownCount,
      configRowCount: configRows.length,
      shareTotPresent: parsedTot?.present === true,
      shareTotParsable: parsedTot?.parsable === true,
      shareTotSource: parsedTot?.source || "none",
      shareTotDirtyCount: Number(parsedTot?.dirtyCount) || 0,
      nowMs,
    },
  };
}

// parseTimeMs 亦被 work/video-reward.mjs 的礼包冷却 / isSameDay 使用，导出让其 import，不复制实现。
function parseTimeMs(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export { parseTimeMs };

// ── shareTot 专并：同步回包里的 shareTot 是「部分/稀疏快照」时，不能整段盖掉旧表 ──
// 背景（2026-12-30 重启后额度回归）：mergeGameSync 以前的 {...base, ...update} 会用回包里只含一个
// shareId 或空对象的 shareTot 整段替换旧 shareTot，导致 share10 的 recvCnt 被抹掉/变小；进程重启后
// 内存确认表为空，额度门便把可预见的第 3 次请求放出去撞 code12。这里只做纯合并，不发请求。
const SHARE_TOT_RECORD_FIELDS = ["tmpId", "shareCnt", "recvCnt", "recvTime", "totCnt", "uTime", "cTime"];
const SHARE_TOT_COUNT_FIELDS = ["shareCnt", "recvCnt", "totCnt"];

function isPlainShareTotObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

/** 把一条原始 share 记录（具名键或 1..7 迷你键）规整为具名键副本；不认识返回 null。 */
function canonicalShareRecord(value) {
  let raw = value;
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { return null; } }
  if (!isPlainShareTotObject(raw)) return null;
  const out = {};
  for (const [key, fieldValue] of Object.entries(raw)) {
    if (!/^\d+$/.test(key)) out[key] = fieldValue;
  }
  let sawField = false;
  for (const field of SHARE_TOT_RECORD_FIELDS) {
    const rawValue = Object.prototype.hasOwnProperty.call(raw, field)
      ? raw[field]
      : raw[SHARE_RECORD_MINI_KEYS[field]];
    if (rawValue !== undefined) { out[field] = rawValue; sawField = true; }
  }
  return sawField ? out : null;
}

function extractShareTotRecords(shareTot) {
  let raw = shareTot;
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { return null; } }
  if (!isPlainShareTotObject(raw)) return null;
  let kind = null;
  let entries = [];
  if (isPlainShareTotObject(raw.map)) {
    kind = "map";
    entries = Object.entries(raw.map);
  } else if (Array.isArray(raw.list)) {
    kind = "list";
    entries = raw.list.map((record) => [null, record]);
  } else {
    const keys = Object.keys(raw);
    if (keys.every((key) => /^\d+$/.test(key))) { kind = "flat"; entries = Object.entries(raw); }
    if (!kind) return null;
  }
  const records = new Map();
  for (const [key, value] of entries) {
    const record = canonicalShareRecord(value);
    if (!record) continue;
    const tmpId = Number(record.tmpId);
    const fallbackId = key != null && /^\d+$/.test(key) ? Number(key) : null;
    const shareId = Number.isInteger(tmpId) && tmpId > 0 ? tmpId : fallbackId;
    if (!Number.isInteger(shareId) || shareId <= 0) continue;
    records.set(shareId, record);
  }
  return { kind, records };
}

function mergeShareRecord(baseRecord, updateRecord) {
  const baseUTime = parseTimeMs(baseRecord.uTime);
  const updateUTime = parseTimeMs(updateRecord.uTime);
  const baseDay = baseUTime == null ? null : startOfLocalDay(baseUTime);
  const updateDay = updateUTime == null ? null : startOfLocalDay(updateUTime);
  if (baseDay != null && updateDay != null && updateDay > baseDay) {
    // 明确进入新本地日：新回包的 recvCnt/shareCnt 即使更小也是合法的日重置，不能拿昨天的数取 max。
    const out = { ...baseRecord, ...updateRecord };
    for (const field of ["shareCnt", "recvCnt"]) {
      const value = toShareCount(updateRecord[field]);
      if (value == null) delete out[field]; else out[field] = value;
    }
    const baseTotal = toShareCount(baseRecord.totCnt);
    const updateTotal = toShareCount(updateRecord.totCnt);
    if (baseTotal != null || updateTotal != null) out.totCnt = Math.max(baseTotal ?? 0, updateTotal ?? 0);
    return out;
  }
  if (baseDay != null && updateDay != null && updateDay < baseDay) {
    // 迟到的旧日回包不能把今天已经更新的计数改回去。
    return { ...baseRecord };
  }
  const out = { ...baseRecord, ...updateRecord };
  for (const field of SHARE_TOT_COUNT_FIELDS) {
    const baseValue = toShareCount(baseRecord[field]);
    const updateValue = toShareCount(updateRecord[field]);
    if (baseValue != null || updateValue != null) out[field] = Math.max(baseValue ?? 0, updateValue ?? 0);
    else delete out[field];
  }
  if (baseUTime != null || updateUTime != null) {
    out.uTime = baseUTime != null && (updateUTime == null || baseUTime >= updateUTime)
      ? baseRecord.uTime : updateRecord.uTime;
  }
  return out;
}

/**
 * 专并两份 shareTot：保留 base 中未被 update 提到的 shareId 与缺失字段；
 * 同一本地日内 recvCnt/shareCnt/totCnt 取较大值，明确跨日的较新记录按新日计数，旧日迟到回包忽略；
 * 时间未知时只做取 max（保守防倒退）。返回新对象，不原地改 base/update。
 * @param {unknown} baseShareTot 旧同步快照的 shareTot
 * @param {unknown} updateShareTot 新回包的 shareTot（可为部分 map/list/扁平对象）
 * @returns {unknown}
 */
export function mergeShareTot(baseShareTot, updateShareTot) {
  const baseInfo = extractShareTotRecords(baseShareTot);
  const updateInfo = extractShareTotRecords(updateShareTot);
  if (!updateInfo || updateInfo.records.size === 0) return baseShareTot ?? updateShareTot;
  if (!baseInfo) return updateShareTot;
  const records = new Map();
  for (const [shareId, record] of baseInfo.records) records.set(shareId, { ...record });
  for (const [shareId, record] of updateInfo.records) {
    const previous = records.get(shareId);
    records.set(shareId, previous ? mergeShareRecord(previous, record) : { ...record });
  }
  const kind = baseInfo.kind === "map" || updateInfo.kind === "map" ? "map" : baseInfo.kind;
  if (kind === "map") {
    const map = {};
    for (const [shareId, record] of records) map[String(shareId)] = record;
    return { ...baseShareTot, map };
  }
  if (kind === "list") return { ...baseShareTot, list: [...records.values()] };
  const flat = {};
  for (const [shareId, record] of records) flat[String(shareId)] = record;
  return flat;
}
