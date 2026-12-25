// AUTO_ONLY=month-flower-scan / month-flower-buy：月度 VIP 专属花只读扫描与单次购买隔离门。
//
// 依据：docs/specs/2026-12-23-resource-maximization/vip-shop-recon.md §3/§4/§7；
// 客户端 541.0.21 的 MonthFlowerCtrl：_onSyncData 读 syncValue.monthFlower；
// getFlowerInfo() 以当前 flowerId 读 openMap.shop_item_5.ext[flowerId]（[0] 成本串、[1] 开始秒、[2] 结束秒）；
// 购买按钮先校验 UT.isNoble() 与余额，再调用 request2("gs.monthFlower.buy", {})（无参数）。
// 约束：
//   - 只有 AUTO_ONLY=month-flower-scan 或 month-flower-buy 且 once(auto-loop + MAX_CYCLES=1)
//     才由主入口路由到这里；默认（不设 AUTO_ONLY）行为不变。
//   - 只用登录回包（gs.index.login 的全量 G.ISyncData）读取 monthFlower 与 openMap；
//     登录包缺失/字段非法一律 blocked，零额外只读请求（不调用月花 enter 刷新接口）。
//   - scan 不发送任何业务请求，只输出白名单汇总并写独立状态文件的 lastObservation。
//   - buy 满足全部白名单条件才至多发送一次 gs.monthFlower.buy {}；状态文件独立
//     runtime/system/month-flower-gate/<profileId>.json，请求前 pending → in-flight，
//     回包 buyCount 或背包种子增量明确确认才 confirmed；失败/未知永不复用、绝不重发。
//     已 confirmed 的 flowerId 永不再买；跨档换成新的 flowerId 后，下一次 once 可再买 1 颗；
//     任何非 confirmed 残留都阻塞后续全部购买（对应 12-25 旧花 + 12-26 新花两次计划）。
//   - 不能买返场/其它商品/多颗：只调用月度花专用接口、无参数、buyCount 必须为 0、一次上限。
//   - 买到的只是种子，后续打开/培育/种植不在本门，只报告；本模块没有模块级可变状态。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { extractVipLedger } from "./vip-timing-state.mjs";

export const MONTH_FLOWER_BUY_IFACE = "gs.monthFlower.buy";
export const MONTH_FLOWER_YUANBAO_ITEM_ID = 1;
export const MONTH_FLOWER_DEFAULT_MAX_PRICE = 168;
export const MONTH_FLOWER_MAX_PURCHASES = 1;
export const MONTH_FLOWER_STATE_VERSION = 1;
export const MONTH_FLOWER_STATE_DIR_NAME = "month-flower-gate";
export const MONTH_FLOWER_STATE_FILE_SUFFIX = ".json";
export const MONTH_FLOWER_ENV_EXPECTED_ID = "MONTH_FLOWER_EXPECTED_ID";
export const MONTH_FLOWER_ENV_MAX_PRICE = "MONTH_FLOWER_MAX_PRICE";
export const MONTH_FLOWER_MAX_OFFERS_REPORTED = 20;

export const MONTH_FLOWER_PHASES = Object.freeze({
  PENDING: "pending",
  IN_FLIGHT: "in-flight",
  CONFIRMED: "confirmed",
  REJECTED: "rejected",
  DELIVERY_UNKNOWN: "delivery-unknown",
});

const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isPositiveSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isNonNegativeSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function toIso(ms) {
  const value = Number(ms);
  return Number.isFinite(value) ? new Date(value).toISOString() : null;
}

/** 独立状态文件：runtime/system/month-flower-gate/<profileId>.json。 */
export function resolveMonthFlowerStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid month flower gate profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(
    runtimeDir,
    "system",
    MONTH_FLOWER_STATE_DIR_NAME,
    normalizedProfileId + MONTH_FLOWER_STATE_FILE_SUFFIX,
  );
}

export function createEmptyMonthFlowerState(profileId = null) {
  return {
    version: MONTH_FLOWER_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    budgetPerFlower: MONTH_FLOWER_MAX_PURCHASES,
    // 每次购买尝试一条记录（pending → in-flight → confirmed / rejected / delivery-unknown）。
    // 任何非 confirmed 的残留都阻断后续运行；confirmed 的 flowerId 永不再选。
    claims: [],
    lastObservation: null,
    updatedAt: null,
  };
}

/** 读取独立月花状态：不存在 → ok + exists=false；损坏/版本不对 → ok=false（调用方零请求）。 */
export function readMonthFlowerState(statePath) {
  if (!statePath) return { ok: false, exists: false, state: null, error: "state-path-unavailable" };
  let text;
  try {
    text = fs.readFileSync(statePath, "utf8");
  } catch (err) {
    if (err?.code === "ENOENT") return { ok: true, exists: false, state: null, error: null };
    return { ok: false, exists: true, state: null, error: "state-read-failed" };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, exists: true, state: null, error: "state-json-invalid" };
  }
  if (!isPlainObject(parsed) || parsed.version !== MONTH_FLOWER_STATE_VERSION) {
    return { ok: false, exists: true, state: null, error: "state-version-unsupported" };
  }
  if (!Array.isArray(parsed.claims)) {
    return { ok: false, exists: true, state: null, error: "state-claims-invalid" };
  }
  if (parsed.claims.some((claim) => !isPlainObject(claim) || typeof claim.phase !== "string")) {
    return { ok: false, exists: true, state: null, error: "state-claim-invalid" };
  }
  return { ok: true, exists: true, state: parsed, error: null };
}

// 原子写：先写临时文件并 fsync，再 rename。写失败直接抛出，由调用方阻止发送。
function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = filePath + "." + process.pid + "." + Date.now() + "." + crypto.randomBytes(6).toString("hex") + ".tmp";
  let fd = null;
  try {
    fd = fs.openSync(temporaryPath, "w");
    fs.writeFileSync(fd, JSON.stringify(value, null, 2) + "\n", "utf8");
    try { fs.fsyncSync(fd); } catch {}
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(temporaryPath, filePath);
  } finally {
    if (fd != null) {
      try { fs.closeSync(fd); } catch {}
    }
    try { fs.rmSync(temporaryPath, { force: true }); } catch {}
  }
}

/** 只更新 lastObservation（不改已有 claims）：scan 与 buy 的 blocked 观察共用。 */
export function writeMonthFlowerObservation(statePath, profileId, observation, log) {
  if (!statePath) return false;
  try {
    const loaded = readMonthFlowerState(statePath);
    if (!loaded.ok) return false;
    const state = loaded.exists ? loaded.state : createEmptyMonthFlowerState(profileId);
    state.lastObservation = observation;
    state.updatedAt = observation?.at || new Date().toISOString();
    atomicWriteJson(statePath, state);
    return true;
  } catch {
    log?.({ step: "monthFlowerStateWarn", warn: "observation-write-failed" });
    return false;
  }
}

/** 解析 env 上限/期望 ID：非法值不阻断 scan，但在 buy 里会变成 blocked reason（零请求）。 */
export function resolveMonthFlowerLimits(env = process.env) {
  const errors = [];
  let expectedId = null;
  const rawExpected = env?.[MONTH_FLOWER_ENV_EXPECTED_ID];
  if (rawExpected != null && String(rawExpected).trim() !== "") {
    const value = Number(rawExpected);
    if (isPositiveSafeInteger(value)) expectedId = value;
    else errors.push("expected-id-invalid");
  }
  let maxPrice = MONTH_FLOWER_DEFAULT_MAX_PRICE;
  const rawMaxPrice = env?.[MONTH_FLOWER_ENV_MAX_PRICE];
  if (rawMaxPrice != null && String(rawMaxPrice).trim() !== "") {
    const value = Number(rawMaxPrice);
    if (isPositiveSafeInteger(value)) maxPrice = value;
    else errors.push("max-price-invalid");
  }
  return { expectedId, maxPrice, errors };
}

/** 优先用登录包里的服务端毫秒；没有时才用本机 nowMs 并标明来源。 */
function resolveEffectiveNowMs(syncValue, nowMs) {
  const serverMs = Number(syncValue?.$other?.ms);
  if (Number.isFinite(serverMs) && serverMs > 0) return { ms: serverMs, source: "server" };
  const localMs = Number(nowMs);
  if (Number.isFinite(localMs) && localMs > 0) return { ms: localMs, source: "local" };
  return { ms: null, source: null };
}

/** "1,168" → {currencyId:1, amount:168}；只接受恰好一组（多组/带分号一律无效）。 */
export function parseMonthFlowerCost(text) {
  if (typeof text !== "string") return { ok: false };
  const match = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(text);
  if (!match) return { ok: false };
  const currencyId = Number(match[1]);
  const amount = Number(match[2]);
  if (!isPositiveSafeInteger(currencyId) || !isPositiveSafeInteger(amount)) return { ok: false };
  return { ok: true, currencyId, amount };
}

function readMonthFlowerExt(syncValue) {
  const usrTot = syncValue?.$usrTot;
  if (!isPlainObject(usrTot)) return { known: false, ext: null, reason: "usr-tot-missing" };
  if (!isPlainObject(usrTot.openMap)) return { known: false, ext: null, reason: "open-map-missing" };
  const shop = usrTot.openMap.shop_item_5 ?? usrTot.openMap["shop_item_5"];
  if (!isPlainObject(shop)) return { known: false, ext: null, reason: "shop-item-5-missing" };
  if (!isPlainObject(shop.ext)) return { known: false, ext: null, reason: "shop-ext-missing" };
  return { known: true, ext: shop.ext, reason: null };
}

function parseMonthFlowerOffer(entry, flowerId) {
  if (!Array.isArray(entry) || entry.length < 3) return { ok: false, reason: "offer-ext-invalid" };
  const cost = parseMonthFlowerCost(entry[0]);
  if (!cost.ok) return { ok: false, reason: "offer-price-invalid" };
  const startSec = Number(entry[1]);
  const endSec = Number(entry[2]);
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec <= 0 || endSec <= startSec) {
    return { ok: false, reason: "offer-window-invalid" };
  }
  const startAtMs = startSec * 1000;
  const endAtMs = endSec * 1000;
  return {
    ok: true,
    offer: {
      flowerId,
      price: { currencyId: cost.currencyId, amount: cost.amount },
      startAtMs,
      endAtMs,
      startAt: toIso(startAtMs),
      endAt: toIso(endAtMs),
    },
  };
}

/** 月花专用种子在背包里的数量；未知返回 null。 */
export function readMonthFlowerBagCount(syncValue, itemId = null) {
  if (!isPlainObject(syncValue) || !isPositiveSafeInteger(itemId)) {
    return { known: false, count: null };
  }
  const usrTot = syncValue.$usrTot;
  if (!isPlainObject(usrTot)) return { known: false, count: null };
  const roots = [];
  if (isPlainObject(usrTot.data)) roots.push(usrTot.data);
  if (isPlainObject(usrTot.usr)) roots.push(usrTot.usr);
  roots.push(usrTot);
  for (const root of roots) {
    for (const prop of ["bag", "itemMap"]) {
      if (!Object.hasOwn(root, prop)) continue;
      const bag = root[prop];
      if (!isPlainObject(bag)) return { known: false, count: null };
      const raw = bag[String(itemId)] ?? bag[itemId];
      if (raw == null || raw === "") return { known: true, count: 0 };
      const count = Number(raw);
      if (!isNonNegativeSafeInteger(count)) return { known: false, count: null };
      return { known: true, count };
    }
  }
  return { known: false, count: null };
}

/** 元宝（c_item#1）余额：读 $usrTot.data.dmd，必要时回退 $usrTot.usr.dmd。 */
export function readMonthFlowerYuanbao(syncValue) {
  const usrTot = syncValue?.$usrTot;
  if (!isPlainObject(usrTot)) return null;
  const roots = [usrTot.data, usrTot.usr, usrTot];
  for (const root of roots) {
    if (!isPlainObject(root) || !Object.hasOwn(root, "dmd")) continue;
    const raw = root.dmd;
    const value = typeof raw === "number" ? raw : (typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN);
    if (Number.isFinite(value) && value >= 0) return value;
    return null;
  }
  return null;
}

function summarizeOffers(ext, nowMs) {
  const offersOnSale = [];
  let invalidOfferCount = 0;
  for (const key of Object.keys(ext)) {
    const id = Number(key);
    if (!isPositiveSafeInteger(id)) { invalidOfferCount += 1; continue; }
    const parsed = parseMonthFlowerOffer(ext[key], id);
    if (!parsed.ok) { invalidOfferCount += 1; continue; }
    if (nowMs != null && nowMs >= parsed.offer.startAtMs && nowMs < parsed.offer.endAtMs) {
      offersOnSale.push(parsed.offer);
    }
  }
  offersOnSale.sort((left, right) => left.flowerId - right.flowerId);
  return {
    offersOnSale: offersOnSale.slice(0, MONTH_FLOWER_MAX_OFFERS_REPORTED),
    offersOnSaleCount: offersOnSale.length,
    offersOnSaleTruncated: offersOnSale.length > MONTH_FLOWER_MAX_OFFERS_REPORTED,
    invalidOfferCount,
  };
}

/**
 * 只读规划（scan 的全部逻辑）：只用登录回包里的 monthFlower 与 openMap ext，
 * 输出白名单汇总。不发起任何请求。observed 只表示核心字段可读；是否在售看 onSale。
 */
export function planMonthFlowerScan(syncValue, { nowMs = Date.now() } = {}) {
  const reasons = [];
  const nowInfo = resolveEffectiveNowMs(syncValue, nowMs);
  if (!isPlainObject(syncValue)) reasons.push("sync-invalid");
  if (nowInfo.ms == null) reasons.push("clock-unknown");

  let monthFlowerKnown = false;
  let flowerId = null;
  let buyCount = null;
  if (isPlainObject(syncValue)) {
    const monthFlower = syncValue.monthFlower;
    if (!isPlainObject(monthFlower)) {
      reasons.push("month-flower-missing");
    } else {
      if (isPositiveSafeInteger(monthFlower.flowerId)) flowerId = monthFlower.flowerId;
      else reasons.push("flower-id-invalid");
      if (isNonNegativeSafeInteger(monthFlower.buyCount)) buyCount = monthFlower.buyCount;
      else reasons.push("buy-count-invalid");
      monthFlowerKnown = flowerId != null && buyCount != null;
    }
  }

  const extInfo = readMonthFlowerExt(syncValue);
  if (!extInfo.known) reasons.push(extInfo.reason);
  let offers = { offersOnSale: [], offersOnSaleCount: 0, offersOnSaleTruncated: false, invalidOfferCount: 0 };
  let currentOffer = null;
  let onSale = null;
  if (extInfo.known) {
    offers = summarizeOffers(extInfo.ext, nowInfo.ms);
    if (flowerId != null) {
      const rawEntry = extInfo.ext[String(flowerId)] ?? extInfo.ext[flowerId];
      if (rawEntry === undefined || rawEntry === null) {
        reasons.push("current-offer-missing");
      } else {
        const parsed = parseMonthFlowerOffer(rawEntry, flowerId);
        if (!parsed.ok) {
          reasons.push(parsed.reason);
        } else {
          currentOffer = parsed.offer;
          onSale = nowInfo.ms != null
            && nowInfo.ms >= currentOffer.startAtMs
            && nowInfo.ms < currentOffer.endAtMs;
          if (onSale === false) reasons.push("offer-not-on-sale");
        }
      }
    }
  }

  const ledger = extractVipLedger(syncValue, {
    nowMs: nowInfo.ms != null ? nowInfo.ms : nowMs,
  });
  const bag = readMonthFlowerBagCount(syncValue, flowerId);
  return {
    phase: monthFlowerKnown && currentOffer != null ? "observed" : "blocked",
    reasons: [...new Set(reasons)],
    nowMs: nowInfo.ms,
    nowSource: nowInfo.source,
    observedAt: toIso(nowInfo.ms),
    monthFlowerKnown,
    flowerId,
    buyCount,
    extKnown: extInfo.known,
    extOfferCount: extInfo.known ? Object.keys(extInfo.ext).length : null,
    invalidOfferCount: offers.invalidOfferCount,
    offersOnSale: offers.offersOnSale,
    offersOnSaleCount: offers.offersOnSaleCount,
    offersOnSaleTruncated: offers.offersOnSaleTruncated,
    currentOffer,
    onSale: onSale === null ? null : Boolean(onSale),
    vipKnown: ledger.vipKnown === true,
    vipActive: ledger.vipActive === null || ledger.vipActive === undefined ? null : ledger.vipActive === true,
    yuanbao: readMonthFlowerYuanbao(syncValue),
    bagCount: bag.known ? bag.count : null,
  };
}

/**
 * buy 规划：全部条件成立才 action="buy"；否则 action="blocked" 且 reasons 列出原因。
 * 纯函数，不读写文件、不发请求。
 */
export function planMonthFlowerBuy(syncValue, { nowMs = Date.now(), env = process.env } = {}) {
  const scan = planMonthFlowerScan(syncValue, { nowMs });
  const limits = resolveMonthFlowerLimits(env);
  const reasons = [...scan.reasons, ...limits.errors];
  const offer = scan.currentOffer;

  if (offer && offer.price.currencyId !== MONTH_FLOWER_YUANBAO_ITEM_ID) {
    reasons.push("price-currency-not-yuanbao");
  }
  if (offer && limits.errors.length === 0 && offer.price.amount > limits.maxPrice) {
    reasons.push("price-exceeds-max");
  }
  if (offer && limits.expectedId != null && scan.flowerId !== limits.expectedId) {
    reasons.push("expected-id-mismatch");
  }
  if (scan.buyCount != null && scan.buyCount !== 0) reasons.push("buy-count-not-zero");
  if (scan.onSale === false) reasons.push("offer-not-on-sale");
  if (scan.vipKnown !== true) reasons.push("vip-unknown");
  else if (scan.vipActive !== true) reasons.push("vip-inactive");
  if (scan.yuanbao == null) reasons.push("yuanbao-unknown");
  else if (offer && scan.yuanbao < offer.price.amount) reasons.push("yuanbao-insufficient");

  const uniqueReasons = [...new Set(reasons)];
  const eligible = uniqueReasons.length === 0 && offer != null && scan.buyCount === 0;
  return {
    ...scan,
    phase: eligible ? "eligible" : "blocked",
    action: eligible ? "buy" : "blocked",
    reasons: uniqueReasons,
    expectedId: limits.expectedId,
    maxPrice: limits.maxPrice,
    singleAttemptBudget: MONTH_FLOWER_MAX_PURCHASES,
    requestAttempted: false,
  };
}

/** 只为状态文件/日志准备的白名单观察对象（绝不带原始回包/同步包）。 */
export function buildMonthFlowerObservation(summary, atIso) {
  return {
    at: atIso,
    phase: summary.phase,
    reasons: [...summary.reasons],
    observedAt: summary.observedAt ?? null,
    flowerId: summary.flowerId ?? null,
    buyCount: summary.buyCount ?? null,
    onSale: summary.onSale ?? null,
    currentOffer: summary.currentOffer ?? null,
    offersOnSale: summary.offersOnSale ?? [],
    offersOnSaleCount: summary.offersOnSaleCount ?? 0,
    invalidOfferCount: summary.invalidOfferCount ?? 0,
    vipKnown: summary.vipKnown === true,
    vipActive: summary.vipActive ?? null,
    yuanbao: summary.yuanbao ?? null,
    bagCount: summary.bagCount ?? null,
  };
}

/** 回包确认：只看 monthFlower.buyCount 增长，或背包目标种子数量相对购买前增加。 */
export function confirmMonthFlowerPurchase(response, {
  flowerId = null,
  buyCountBefore = 0,
  bagCountBefore = null,
} = {}) {
  const value = isPlainObject(response) && isPlainObject(response.value)
    ? response.value
    : isPlainObject(response) && isPlainObject(response.v)
      ? response.v
      : response;
  const result = {
    confirmed: false,
    via: null,
    buyCountAfter: null,
    bagCountAfter: null,
    reason: null,
  };
  if (!isPlainObject(value) || !isPositiveSafeInteger(flowerId)) {
    return { ...result, reason: "response-invalid" };
  }

  const monthFlower = value.monthFlower;
  if (isPlainObject(monthFlower)) {
    const after = monthFlower.buyCount;
    const idMatches = monthFlower.flowerId == null || Number(monthFlower.flowerId) === flowerId;
    if (isNonNegativeSafeInteger(after)) result.buyCountAfter = after;
    if (idMatches && isNonNegativeSafeInteger(after) && after > buyCountBefore && after >= 1) {
      return { ...result, confirmed: true, via: "buyCount" };
    }
  }

  const bag = readMonthFlowerBagCount(value, flowerId);
  if (bag.known) {
    result.bagCountAfter = bag.count;
    if (isNonNegativeSafeInteger(bagCountBefore) && bag.count > bagCountBefore) {
      return { ...result, confirmed: true, via: "bag-count" };
    }
  }
  return { ...result, reason: "response-unconfirmed" };
}

function summarizeMonthFlowerError(err) {
  const category = err?.automationClassification?.category;
  const payload = err?.errMsg && typeof err.errMsg === "object" ? err.errMsg : null;
  const rawCode = payload?.code ?? err?.code ?? null;
  const code = rawCode == null ? null : String(rawCode).replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 40) || null;
  return {
    category: typeof category === "string" && category
      ? category
      : (err?.errMsg ? "business-rejected" : "transport-or-unknown"),
    code,
    rejected: category === "business-rejected",
  };
}

/**
 * scan 入口：仅用登录回包生成白名单汇总，写 lastObservation，不发任何请求。
 */
export function runMonthFlowerOnlyScan({
  syncValue,
  statePath = null,
  profileId = null,
  nowMs = Date.now(),
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const summary = planMonthFlowerScan(syncValue, { nowMs });
  const at = toIso(nowMs) || new Date().toISOString();
  const observation = buildMonthFlowerObservation(summary, at);
  const observationWritten = writeMonthFlowerObservation(statePath, profileId, observation, log);
  const entry = {
    step: "monthFlowerOnlyScan",
    autoOnly: "month-flower-scan",
    ...summary,
    at,
    requestAttempted: false,
    observationWritten,
  };
  log(entry);
  return entry;
}

/**
 * buy 入口：先规划全部实时条件，全过才读独立状态、pending → in-flight → 至多一次 gs.monthFlower.buy {}。
 * request(iface, args, message) 应返回 requestSync 的清洗回包（{ value }）；失败/未知绝不重试。
 */
async function runMonthFlowerOnlyBuyUnlocked({
  syncValue,
  request,
  statePath = null,
  profileId = null,
  nowMs = Date.now(),
  env = process.env,
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const decision = planMonthFlowerBuy(syncValue, { nowMs, env });
  const at = toIso(nowMs) || new Date().toISOString();
  const observation = buildMonthFlowerObservation(decision, at);
  const base = {
    step: "monthFlowerOnlyBuy",
    autoOnly: "month-flower-buy",
    ...decision,
    at,
    requestAttempted: false,
    attemptPhase: null,
  };

  if (decision.action !== "buy") {
    writeMonthFlowerObservation(statePath, profileId, observation, log);
    log(base);
    return base;
  }
  if (!statePath) {
    const entry = {
      ...base,
      phase: "preflight-blocked",
      reasons: [...decision.reasons, "state-path-unavailable"],
    };
    log(entry);
    return entry;
  }

  const loaded = readMonthFlowerState(statePath);
  if (!loaded.ok) {
    const entry = {
      ...base,
      phase: "state-blocked",
      reasons: [...decision.reasons, loaded.error || "state-invalid"],
    };
    log(entry);
    return entry;
  }
  const state = loaded.exists ? loaded.state : createEmptyMonthFlowerState(profileId);
  if (!Array.isArray(state.claims)) state.claims = [];
  const blocking = state.claims.find((claim) => claim.phase !== MONTH_FLOWER_PHASES.CONFIRMED);
  if (blocking) {
    const entry = {
      ...base,
      phase: "state-blocked",
      reasons: [...decision.reasons, "prior-non-confirmed-attempt"],
      attemptPhase: blocking.phase,
    };
    log(entry);
    return entry;
  }
  const confirmedSameFlower = state.claims.find((claim) =>
    claim.phase === MONTH_FLOWER_PHASES.CONFIRMED
    && Number(claim.flowerId ?? claim.target?.flowerId) === decision.flowerId);
  if (confirmedSameFlower) {
    const entry = {
      ...base,
      phase: "state-blocked",
      reasons: [...decision.reasons, "flower-already-confirmed"],
      attemptPhase: MONTH_FLOWER_PHASES.CONFIRMED,
    };
    log(entry);
    return entry;
  }

  const attemptId = "month-flower-buy-" + nowMs + "-" + crypto.randomBytes(6).toString("hex");
  const offer = decision.currentOffer;
  const pendingClaim = {
    attemptId,
    phase: MONTH_FLOWER_PHASES.PENDING,
    iface: MONTH_FLOWER_BUY_IFACE,
    args: {},
    budget: MONTH_FLOWER_MAX_PURCHASES,
    flowerId: decision.flowerId,
    target: {
      flowerId: decision.flowerId,
      price: { currencyId: offer.price.currencyId, amount: offer.price.amount },
      startAtMs: offer.startAtMs,
      endAtMs: offer.endAtMs,
      buyCountBefore: decision.buyCount,
      bagCountBefore: decision.bagCount,
    },
    createdAt: at,
    updatedAt: at,
    sentAt: null,
    completedAt: null,
  };
  state.claims.push(pendingClaim);
  state.lastObservation = observation;
  state.updatedAt = at;
  try {
    atomicWriteJson(statePath, state);
  } catch {
    const entry = {
      ...base,
      phase: "state-write-failed",
      reasons: [...decision.reasons, "pending-write-failed"],
    };
    log(entry);
    return entry;
  }

  pendingClaim.phase = MONTH_FLOWER_PHASES.IN_FLIGHT;
  pendingClaim.sentAt = at;
  pendingClaim.updatedAt = at;
  try {
    atomicWriteJson(statePath, state);
  } catch {
    const entry = {
      ...base,
      phase: "state-write-failed",
      reasons: [...decision.reasons, "in-flight-write-failed"],
      attemptPhase: MONTH_FLOWER_PHASES.PENDING,
    };
    log(entry);
    return entry;
  }
  log({ ...base, phase: "in-flight", attemptPhase: MONTH_FLOWER_PHASES.IN_FLIGHT, attemptId });

  let response = null;
  let errorInfo = null;
  try {
    response = await request(MONTH_FLOWER_BUY_IFACE, {}, "monthFlowerBuy");
  } catch (err) {
    errorInfo = summarizeMonthFlowerError(err);
  }
  const confirmation = errorInfo
    ? { confirmed: false, via: null, buyCountAfter: null, bagCountAfter: null, reason: null }
    : confirmMonthFlowerPurchase(response, {
      flowerId: decision.flowerId,
      buyCountBefore: decision.buyCount,
      bagCountBefore: decision.bagCount,
    });
  const finalPhase = errorInfo
    ? (errorInfo.rejected ? MONTH_FLOWER_PHASES.REJECTED : MONTH_FLOWER_PHASES.DELIVERY_UNKNOWN)
    : (confirmation.confirmed ? MONTH_FLOWER_PHASES.CONFIRMED : MONTH_FLOWER_PHASES.DELIVERY_UNKNOWN);

  Object.assign(pendingClaim, {
    phase: finalPhase,
    updatedAt: at,
    completedAt: at,
    confirmation: confirmation.via ?? null,
    buyCountAfter: confirmation.buyCountAfter ?? null,
    bagCountAfter: confirmation.bagCountAfter ?? null,
    error: errorInfo ? { category: errorInfo.category, code: errorInfo.code } : null,
  });
  state.updatedAt = at;
  let stateWriteFailed = false;
  try {
    atomicWriteJson(statePath, state);
  } catch {
    stateWriteFailed = true;
    log({ step: "monthFlowerStateWarn", warn: "final-state-write-failed", phase: finalPhase });
  }
  const entry = {
    ...base,
    phase: finalPhase,
    attemptPhase: finalPhase,
    requestAttempted: true,
    attemptId,
    confirmation: confirmation.via ?? null,
    buyCountAfter: confirmation.buyCountAfter ?? null,
    bagCountAfter: confirmation.bagCountAfter ?? null,
    error: errorInfo ? { category: errorInfo.category, code: errorInfo.code } : null,
    responseUnconfirmed: !errorInfo && !confirmation.confirmed,
    stateWriteFailed,
  };
  log(entry);
  return entry;
}

const MONTH_FLOWER_LOCK_STALE_MS = 10 * 60 * 1000;

/**
 * 共享月花购买锁：manual AUTO_ONLY=month-flower-buy 与自动循环都经由 runMonthFlowerOnlyBuy 进入，
 * 同一 statePath 只允许一个未完成流程；已有锁/锁文件不可写时一律 fail-closed 零请求。
 */
export function acquireMonthFlowerGateLock(statePath) {
  if (!statePath) return { ok: false, reason: "state-path-unavailable", lockPath: null, release() {} };
  const lockPath = String(statePath) + ".lock";
  const tryOpen = () => {
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
    const fd = fs.openSync(lockPath, "wx");
    try {
      fs.writeFileSync(fd, "month-flower-gate-lock\n", "utf8");
    } finally {
      fs.closeSync(fd);
    }
  };
  try {
    tryOpen();
    return {
      ok: true,
      reason: null,
      lockPath,
      release() {
        try { fs.rmSync(lockPath, { force: true }); } catch {}
      },
    };
  } catch (err) {
    if (err?.code === "EEXIST") {
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > MONTH_FLOWER_LOCK_STALE_MS) {
          fs.rmSync(lockPath, { force: true });
          tryOpen();
          return {
            ok: true,
            reason: null,
            lockPath,
            release() {
              try { fs.rmSync(lockPath, { force: true }); } catch {}
            },
          };
        }
      } catch {}
      return { ok: false, reason: "gate-busy", lockPath, release() {} };
    }
    return { ok: false, reason: "lock-unavailable", lockPath, release() {} };
  }
}

/** 带共享锁的购买入口：先 pending → in-flight 再请求；锁忙/失败零请求且不写 claim。 */
export async function runMonthFlowerOnlyBuy(args = {}) {
  const lock = acquireMonthFlowerGateLock(args.statePath || null);
  if (!lock.ok) {
    if (!args.statePath && lock.reason === "state-path-unavailable") {
      return runMonthFlowerOnlyBuyUnlocked(args);
    }
    const at = toIso(args.nowMs) || new Date().toISOString();
    const decision = planMonthFlowerBuy(args.syncValue, {
      nowMs: args.nowMs ?? Date.now(),
      env: args.env ?? process.env,
    });
    const entry = {
      step: "monthFlowerOnlyBuy",
      autoOnly: "month-flower-buy",
      ...decision,
      at,
      phase: "state-blocked",
      reasons: [...new Set([...decision.reasons, lock.reason])],
      requestAttempted: false,
      attemptPhase: null,
    };
    (args.log || ((value) => console.log(JSON.stringify(value))))(entry);
    return entry;
  }
  try {
    return await runMonthFlowerOnlyBuyUnlocked(args);
  } finally {
    lock.release();
  }
}
