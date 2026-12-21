// 订单驱动的新花培育（gs.cultivate.cultivate）—— 按顾客订单缺花需求，在材料足够时安全开种。
//
// ── 事实（540.0.6 客户端 + 配置 + 12-21 快照）──────────────────────────────────
//   - ICultivate.cultivate → request2("gs.cultivate.cultivate", {flowerId})；IArg_cultivate={flowerId:0}；
//   - c_flower[flowerId].culCost = [[itemId,count]×4]；culTime = 成熟秒数；
//   - cultivateTot.cultivateMap[flowerId].status：0 未培育 / 1 已开种（culTime 到期后才可 recv）/ 2 已领成果；
//   - 顾客订单缺的新花 = summarizeOrderCustomerStatus(sync).orders[].uncultivatedFlowers（lvl1 且库存 0）。
//
// ── 硬约束 ─────────────────────────────────────────────────────────────────────
//   A. 默认关闭，未实机验证；显式 env AUTO_ORDER_CULTIVATION=1/true/on/yes 才开启；不新增账号设置键。
//   B. 只开 status===0 且订单明确需要、材料全部足够（不买、不借、不花金币/元宝）的花；账本/材料/culTime 未知一律不发。
//   C. 单轮最多 1 次；滚动 24h 最多 3 次；每花只要尝试过（无论成败/恢复）永不再发；失败/未知冷却 30 分钟。
//   D. 两阶段落盘：请求前写 pending，落盘失败放弃请求；崩溃恢复 pending=已尝试未知，不重发。
//   E. 开种成功后记录 matureAtMs（now + culTime + 2 分钟）；现有 recv 模块只对过了这个时间的花发 recv，
//      避免「开种后立刻被 recv 抢跑 → 失败记已尝试 → 永远领不到成果」。

import fs from "node:fs";
import { getBag, mergeGameSync } from "./garden-state.mjs";
import { summarizeOrderCustomerStatus } from "./customer-order.mjs";
import { loadFlowerSourceConfig } from "./flower-source-state.mjs";
import {
  CULTIVATION_START_DEFAULT_ENABLED,
  CULTIVATION_START_ENV_KEY,
  CULTIVATION_START_FAILURE_COOLDOWN_MS,
  CULTIVATION_START_IFACE,
  CULTIVATION_START_MATURITY_SAFETY_MARGIN_MS,
  CULTIVATION_START_MAX_PER_DAY,
  CULTIVATION_START_MAX_PER_ROUND,
  CULTIVATION_START_REAL_MACHINE_VERIFIED,
  CULTIVATION_START_STATE_VERSION,
  beginCultivationStartAttempt,
  buildCultivationStartRecvNotBefore,
  countCultivationStartAttemptsInWindow,
  createEmptyCultivationStartState,
  finishCultivationStartAttempt,
  loadCultivationStartRecvNotBefore,
  loadCultivationStartState,
  normalizeCultivationStartState,
  recoverCultivationStartPending,
  resolveCultivationStartStatePath,
  summarizeCultivationStartState,
  trySaveCultivationStartState,
} from "./cultivation-start-state.mjs";

export {
  CULTIVATION_START_DEFAULT_ENABLED,
  CULTIVATION_START_ENV_KEY,
  CULTIVATION_START_FAILURE_COOLDOWN_MS,
  CULTIVATION_START_IFACE,
  CULTIVATION_START_MATURITY_SAFETY_MARGIN_MS,
  CULTIVATION_START_MAX_PER_DAY,
  CULTIVATION_START_MAX_PER_ROUND,
  CULTIVATION_START_REAL_MACHINE_VERIFIED,
  CULTIVATION_START_STATE_VERSION,
  beginCultivationStartAttempt,
  buildCultivationStartRecvNotBefore,
  createEmptyCultivationStartState,
  finishCultivationStartAttempt,
  loadCultivationStartRecvNotBefore,
  loadCultivationStartState,
  normalizeCultivationStartState,
  recoverCultivationStartPending,
  resolveCultivationStartStatePath,
  summarizeCultivationStartState,
  trySaveCultivationStartState,
};

/** 开关（只 env，不新增账号设置键）：默认关闭，只有显式真值才开启（fail-closed）。 */
export function isCultivationStartEnabled(env = process.env) {
  const raw = env?.[CULTIVATION_START_ENV_KEY];
  return ["1", "true", "on", "yes"].includes(String(raw ?? "").trim().toLowerCase());
}

function finiteFlowerId(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function finiteNumber(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** 客户端真实发送形态：{flowerId}（G.GS.cultivateIface.IArg_cultivate = {flowerId:0}）。 */
export function buildCultivationStartArgs(flowerId) {
  if (typeof flowerId !== "number" || !Number.isSafeInteger(flowerId) || flowerId <= 0) {
    throw new TypeError("flowerId must be a positive integer");
  }
  return { flowerId };
}

function findCultivateMap(sync) {
  if (!sync || typeof sync !== "object") return null;
  const candidates = [
    ["cultivateTot.cultivateMap", sync?.cultivateTot?.cultivateMap],
    ["cultivateMap", sync?.cultivateMap],
  ];
  for (const [sourcePath, candidate] of candidates) {
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
      return { map: candidate, sourcePath };
    }
  }
  return null;
}

export function hasCultivationStartBagSnapshot(sync) {
  const usrTot = sync?.$usrTot;
  const roots = [usrTot?.data, usrTot?.usr, usrTot];
  return roots.some((root) => (
    root
    && typeof root === "object"
    && (Object.hasOwn(root, "bag") || Object.hasOwn(root, "itemMap"))
  ));
}

/**
 * 从同步包读培育账本：只把 status===0 当「未培育可开种」；缺 status/非数值/缺条目 = 未知，不碰。
 * @returns {{known:boolean, sourcePath:string|null, flowers:Array<object>, uncultivatedFlowerIds:number[],
 *   growingFlowerIds:number[], claimedFlowerIds:number[], unknownStatusFlowerIds:number[]}}
 */
export function extractCultivationStartLedger(sync) {
  const empty = {
    known: false,
    sourcePath: null,
    flowers: [],
    uncultivatedFlowerIds: [],
    growingFlowerIds: [],
    claimedFlowerIds: [],
    unknownStatusFlowerIds: [],
  };
  const found = findCultivateMap(sync);
  if (!found) return empty;
  const flowers = [];
  for (const [key, entry] of Object.entries(found.map)) {
    if (!entry || typeof entry !== "object") continue;
    const flowerId = finiteFlowerId(entry.flowerId ?? key);
    if (flowerId == null) continue;
    const status = finiteNumber(entry.status);
    const lvl = finiteNumber(entry.lvl ?? entry.level ?? entry.lv);
    const verdict = status === 0 ? "not-cultivated"
      : status === 1 ? "growing"
        : status === 2 ? "claimed"
          : "unknown";
    flowers.push({ flowerId, status, lvl, verdict });
  }
  flowers.sort((a, b) => a.flowerId - b.flowerId);
  const idsOf = (predicate) => flowers.filter(predicate).map((f) => f.flowerId);
  return {
    known: true,
    sourcePath: found.sourcePath,
    flowers,
    uncultivatedFlowerIds: idsOf((f) => f.verdict === "not-cultivated"),
    growingFlowerIds: idsOf((f) => f.verdict === "growing"),
    claimedFlowerIds: idsOf((f) => f.verdict === "claimed"),
    unknownStatusFlowerIds: idsOf((f) => f.verdict === "unknown"),
  };
}

/**
 * 从归一化顾客订单里汇总「未培育新花」需求：同一花被多单需要 → 需求缺口总量、订单数降序，再按 flowerId 升序。
 * 只用订单的 uncultivatedFlowers（本题：lvl1 且库存 0），不修改订单状态，不要求订单一定是 temporarily-out-of-stock。
 */
export function extractOrderNewFlowerDemand(orders) {
  const map = new Map();
  for (const order of Array.isArray(orders) ? orders : []) {
    const flowers = Array.isArray(order?.uncultivatedFlowers) ? order.uncultivatedFlowers : [];
    if (flowers.length === 0) continue;
    const missingArt = finiteNumber(order?.missingArt);
    const quantity = missingArt != null && missingArt > 0 ? missingArt : 1;
    const seen = new Set();
    for (const item of flowers) {
      const flowerId = finiteFlowerId(item?.flowerId);
      if (flowerId == null || seen.has(flowerId)) continue;
      seen.add(flowerId);
      let row = map.get(flowerId);
      if (!row) {
        row = { flowerId, orderCount: 0, missingQuantity: 0 };
        map.set(flowerId, row);
      }
      row.orderCount += 1;
      row.missingQuantity += quantity;
    }
  }
  return [...map.values()].sort((a, b) => (
    b.missingQuantity - a.missingQuantity
    || b.orderCount - a.orderCount
    || a.flowerId - b.flowerId
  ));
}

/** 从 c_flower 读开种成本与成熟秒数；缺配置/缺字段返回 null（调用方 fail-closed，不猜）。 */
export function getCultivationStartMeta(flowerId, config = loadFlowerSourceConfig()) {
  const id = finiteFlowerId(flowerId);
  if (id == null || !config || !(config.flowerById instanceof Map)) {
    return { costs: [], culTimeSeconds: null };
  }
  const flower = config.flowerById.get(String(id)) || null;
  if (!flower) return { costs: [], culTimeSeconds: null };
  const costs = [];
  for (const raw of Array.isArray(flower.culCost) ? flower.culCost : []) {
    if (Array.isArray(raw)) {
      const itemId = finiteFlowerId(raw[0]);
      const count = finiteNumber(raw[1]);
      if (itemId != null && count != null && count > 0) costs.push({ itemId, count });
    } else if (raw && typeof raw === "object") {
      const itemId = finiteFlowerId(raw.itemId ?? raw.id);
      const count = finiteNumber(raw.count ?? raw.qty ?? raw.num);
      if (itemId != null && count != null && count > 0) costs.push({ itemId, count });
    }
  }
  const culTimeRaw = finiteNumber(flower.culTime);
  const culTimeSeconds = culTimeRaw != null && culTimeRaw > 0 ? culTimeRaw : null;
  return { costs, culTimeSeconds };
}

const VERDICT_TEXT = Object.freeze({
  "not-cultivated": "未培育（可开种）",
  growing: "已开种（培育中）",
  claimed: "已领取成果",
  unknown: "未知（不碰）",
});

/**
 * 纯函数判定：本轮要不要开种、开哪一朵。
 * @returns {{action:"start"|"skip", reason:string, flowerId:number|null, candidates:Array<object>, eligibleFlowerIds:number[]}}
 */
export function planCultivationStart({
  state,
  ledger,
  demand,
  bag = {},
  bagKnown = true,
  metaOf = null,
  nowMs = Date.now(),
  enabled = CULTIVATION_START_DEFAULT_ENABLED,
  cooldownMs = CULTIVATION_START_FAILURE_COOLDOWN_MS,
  maxPerDay = CULTIVATION_START_MAX_PER_DAY,
} = {}) {
  const current = normalizeCultivationStartState(state, { profileId: state?.profileId ?? null });
  const attempted = new Set(current.attempts.map((a) => a.flowerId));
  if (current.pending) attempted.add(current.pending.flowerId);
  const ledgerById = new Map((ledger?.flowers || []).map((f) => [f.flowerId, f]));
  const resolveMeta = typeof metaOf === "function"
    ? metaOf
    : (flowerId) => {
      try { return getCultivationStartMeta(flowerId); } catch { return { costs: [], culTimeSeconds: null }; }
    };
  const rows = Array.isArray(demand) ? demand : [];
  const candidates = rows.map((row) => {
    const rowLedger = ledgerById.get(row.flowerId) || null;
    const status = rowLedger ? rowLedger.status : null;
    const verdict = rowLedger?.verdict || "unknown";
    let meta = null;
    try { meta = resolveMeta(row.flowerId); } catch { meta = null; }
    const costs = Array.isArray(meta?.costs) ? meta.costs : [];
    const culTimeSeconds = finiteNumber(meta?.culTimeSeconds);
    let materialsEnough = null;
    const missingMaterials = [];
    if (bagKnown === true && costs.length > 0) {
      for (const cost of costs) {
        const haveRaw = finiteNumber(Number(bag?.[cost.itemId] ?? bag?.[String(cost.itemId)] ?? 0));
        const have = haveRaw != null && haveRaw > 0 ? haveRaw : 0;
        if (have < cost.count) {
          missingMaterials.push({ itemId: cost.itemId, need: cost.count, have, missing: cost.count - have });
        }
      }
      materialsEnough = missingMaterials.length === 0;
    }
    const wasAttempted = attempted.has(row.flowerId);
    const eligible = !wasAttempted && verdict === "not-cultivated" && materialsEnough === true
      && culTimeSeconds != null && culTimeSeconds > 0;
    let skipReason = null;
    if (wasAttempted) skipReason = "attempted";
    else if (verdict !== "not-cultivated") skipReason = verdict === "unknown" ? "ledger-unknown-flower" : verdict;
    else if (materialsEnough !== true) skipReason = materialsEnough === false ? "materials-insufficient" : "materials-unknown";
    else if (culTimeSeconds == null || culTimeSeconds <= 0) skipReason = "cultime-unknown";
    return {
      flowerId: row.flowerId,
      orderCount: row.orderCount,
      missingQuantity: row.missingQuantity,
      ledgerStatus: status,
      ledgerVerdict: verdict,
      ledgerVerdictText: VERDICT_TEXT[verdict] || VERDICT_TEXT.unknown,
      attempted: wasAttempted,
      materialsEnough,
      missingMaterials,
      culTimeSeconds,
      eligible,
      skipReason,
    };
  });
  const eligibleFlowerIds = candidates.filter((c) => c.eligible).map((c) => c.flowerId);
  const skip = (reason) => ({ action: "skip", reason, flowerId: null, candidates, eligibleFlowerIds });
  if (enabled !== true) return skip("disabled");
  if (current.pending) return skip("pending-unknown");
  const cooldownUntil = Number(current.cooldownUntil || 0);
  if (Number.isFinite(cooldownUntil) && cooldownUntil > 0 && nowMs < cooldownUntil) return skip("failure-cooldown");
  if (!ledger?.known) return skip("ledger-unknown");
  if (rows.length === 0) return skip("no-order-demand");
  if (countCultivationStartAttemptsInWindow(current, { nowMs }) >= Math.max(1, Number(maxPerDay) || 1)) {
    return skip("daily-limit");
  }
  if (eligibleFlowerIds.length === 0) return skip("no-eligible-candidate");
  return { action: "start", reason: "eligible", flowerId: eligibleFlowerIds[0], candidates, eligibleFlowerIds };
}

/**
 * 一轮入口：读状态 → 崩溃恢复 pending → 纯函数判定 → 需要时最多发 1 次 gs.cultivate.cultivate → 两阶段落盘。
 * 任何异常都被吞掉并只记日志，不阻塞自动化主循环。
 */
export async function maybeStartOrderCultivation({
  request,
  sync,
  orders = null,
  enabled = CULTIVATION_START_DEFAULT_ENABLED,
  profileId = null,
  statePath,
  settingsPath,
  nowMs = Date.now(),
  failureCooldownMs = CULTIVATION_START_FAILURE_COOLDOWN_MS,
  maxPerDay = CULTIVATION_START_MAX_PER_DAY,
  fileSystem = fs,
  log = () => {},
  warn = () => {},
  flowerSourceConfig = undefined,
  nameMap = null,
} = {}) {
  // 开关关闭：不读/不写状态、不看账本、零请求（最严格的零副作用）。
  if (enabled !== true) {
    return {
      action: "skip", reason: "disabled", flowerId: null, accepted: null, candidates: [],
      eligibleFlowerIds: [], error: null, ledgerKnown: null, demandCount: 0,
      statePath: null, responseValue: null, responseKeys: null,
    };
  }

  const resolvedStatePath = resolveCultivationStartStatePath({ statePath, settingsPath, profileId });
  const { state: loaded, corrupted } = loadCultivationStartState({ fileSystem, statePath: resolvedStatePath, profileId });
  if (corrupted) warn({ step: "cultivationStartStateInvalid", statePath: resolvedStatePath });
  const nowIso = new Date(Number(nowMs)).toISOString();

  // 崩溃恢复优先于一切判定：pending 存在说明上次可能已发出，绝不重发。
  const recovered = recoverCultivationStartPending(loaded, { at: nowIso, atMs: nowMs, cooldownMs: failureCooldownMs });
  if (recovered.recovered) {
    const saved = trySaveCultivationStartState({ fileSystem, statePath: resolvedStatePath, state: recovered.state, warn });
    warn({
      step: "cultivationStartPendingRecovered",
      flowerId: recovered.recovered.flowerId,
      at: recovered.recovered.at,
      saved,
      statePath: resolvedStatePath,
    });
    return {
      action: "recover", reason: "pending-recovered", flowerId: recovered.recovered.flowerId,
      accepted: null, candidates: [], eligibleFlowerIds: [], error: null, ledgerKnown: null,
      demandCount: 0, statePath: resolvedStatePath, responseValue: null, responseKeys: null,
    };
  }

  let nextState = recovered.state;
  const ledger = extractCultivationStartLedger(sync);
  let orderList = orders;
  if (!Array.isArray(orderList)) {
    try {
      orderList = summarizeOrderCustomerStatus(sync, nameMap ? { nameMap } : {})?.orders || [];
    } catch {
      orderList = [];
    }
  }
  const demand = extractOrderNewFlowerDemand(orderList);
  const bag = getBag(sync) || {};
  const bagKnown = hasCultivationStartBagSnapshot(sync);
  let config = flowerSourceConfig;
  if (config === undefined) {
    try { config = loadFlowerSourceConfig(); } catch { config = null; }
  }
  const metaOf = (flowerId) => getCultivationStartMeta(flowerId, config);
  const plan = planCultivationStart({
    state: nextState, ledger, demand, bag, bagKnown, metaOf,
    nowMs, enabled, cooldownMs: failureCooldownMs, maxPerDay,
  });
  const baseResult = {
    candidates: plan.candidates,
    eligibleFlowerIds: plan.eligibleFlowerIds,
    ledgerKnown: ledger.known,
    demandCount: demand.length,
    statePath: resolvedStatePath,
  };
  if (plan.action !== "start") {
    log({
      step: "cultivationStartSkip",
      iface: CULTIVATION_START_IFACE,
      reason: plan.reason,
      ledgerKnown: ledger.known,
      demand: demand.length,
      candidates: plan.eligibleFlowerIds.length,
    });
    return { ...baseResult, action: "skip", reason: plan.reason, flowerId: null, accepted: null, error: null, responseValue: null, responseKeys: null };
  }

  const flowerId = plan.flowerId;
  const meta = metaOf(flowerId);
  const args = buildCultivationStartArgs(flowerId);
  const culTimeMs = Math.round(Number(meta?.culTimeSeconds) * 1000);
  const matureAtMs = Number(nowMs) + culTimeMs + CULTIVATION_START_MATURITY_SAFETY_MARGIN_MS;
  // 阶段一：请求前先把 flowerId 写进 pending（请求中崩溃 → 下次只记未知结果，不重发）
  nextState = beginCultivationStartAttempt(nextState, { flowerId, at: nowIso, atMs: Number(nowMs), matureAtMs });
  if (!trySaveCultivationStartState({ fileSystem, statePath: resolvedStatePath, state: nextState, warn })) {
    return { ...baseResult, action: "skip", reason: "state-write-failed", flowerId, accepted: null, error: null, responseValue: null, responseKeys: null };
  }
  log({
    step: "cultivationStartPlan",
    iface: CULTIVATION_START_IFACE,
    args,
    flowerId,
    matureAtMs,
    candidates: plan.eligibleFlowerIds.length,
  });
  let accepted = false;
  let error = null;
  let responseKeys = null;
  let responseValue = null;
  try {
    const result = await request(CULTIVATION_START_IFACE, args, "cultivation start failed");
    responseValue = result?.value ?? null;
    const value = responseValue && typeof responseValue === "object" && !Array.isArray(responseValue) ? responseValue : null;
    responseKeys = value ? Object.keys(value).slice(0, 24) : null;
    accepted = true;
  } catch (requestError) {
    error = String(requestError?.message || requestError).slice(0, 300);
  }
  nextState = finishCultivationStartAttempt(nextState, {
    flowerId, at: nowIso, atMs: Number(nowMs), accepted, error,
    cooldownMs: failureCooldownMs,
  });
  const saved = trySaveCultivationStartState({ fileSystem, statePath: resolvedStatePath, state: nextState, warn });
  log({
    step: "cultivationStartResult",
    iface: CULTIVATION_START_IFACE,
    flowerId,
    accepted,
    error,
    responseKeys,
    saved,
  });
  return {
    ...baseResult,
    action: "start",
    reason: accepted ? "accepted" : "request-failed",
    flowerId,
    accepted,
    error,
    responseValue,
    responseKeys,
  };
}

/** 开种成功后把服务端真实回包并回本地 sync（与 recv / flower-upgrade-line 同口径）；不做本地状态投影。 */
export function mergeCultivationStartResponseSync(syncValue, responseValue) {
  if (!responseValue || typeof responseValue !== "object" || Array.isArray(responseValue)) return syncValue;
  try {
    return mergeGameSync(syncValue, responseValue);
  } catch {
    return syncValue;
  }
}

const START_REASON_TEXT = Object.freeze({
  eligible: "有订单缺花且材料足够，选第一候选开种",
  accepted: "请求受理（具体是否开始/成熟时间以下一轮服务端账本为准）",
  "request-failed": "请求失败，已进入冷却",
  disabled: "开关关闭（默认关；仅 AUTO_ORDER_CULTIVATION=1/true/on/yes 开启），不发",
  "pending-unknown": "上次请求结果未知（pending），不重发",
  "failure-cooldown": "失败冷却中，不发",
  "ledger-unknown": "服务端培育账本缺失/未知，不发",
  "no-order-demand": "当前顾客订单没有缺未培育新花",
  "daily-limit": "滚动 24 小时开种次数已达上限，不发",
  "no-eligible-candidate": "有订单缺花，但没有同时满足未培育/未尝试/材料足够的新花",
  "state-write-failed": "请求前状态落盘失败，未发请求",
  "pending-recovered": "恢复遗留 pending：记为已尝试、结果未知，不重发",
});

/** 只读状态摘要（写进 garden-status.json 的 orderCultivation 段；脱敏：只给 flowerId/名称/计数）。 */
export function buildOrderCultivationStatus({
  sync,
  orders = null,
  state = null,
  lastRound = null,
  nameMap = null,
  nowMs = Date.now(),
  enabled,
  envDisabled = false,
  failureCooldownMs = CULTIVATION_START_FAILURE_COOLDOWN_MS,
  maxPerDay = CULTIVATION_START_MAX_PER_DAY,
  defaultEnabled = CULTIVATION_START_DEFAULT_ENABLED,
  realMachineVerified = CULTIVATION_START_REAL_MACHINE_VERIFIED,
  metaOf = null,
} = {}) {
  const current = normalizeCultivationStartState(state, { profileId: state?.profileId ?? null });
  const effectiveEnabled = enabled === undefined ? defaultEnabled === true : enabled === true;
  const ledger = extractCultivationStartLedger(sync);
  let orderList = orders;
  if (!Array.isArray(orderList)) {
    try { orderList = summarizeOrderCustomerStatus(sync, nameMap ? { nameMap } : {})?.orders || []; } catch { orderList = []; }
  }
  const demand = extractOrderNewFlowerDemand(orderList);
  const bag = getBag(sync) || {};
  const bagKnown = hasCultivationStartBagSnapshot(sync);
  const resolveMeta = typeof metaOf === "function" ? metaOf : (flowerId) => {
    try { return getCultivationStartMeta(flowerId); } catch { return { costs: [], culTimeSeconds: null }; }
  };
  const plan = planCultivationStart({
    state: current, ledger, demand, bag, bagKnown, metaOf: resolveMeta,
    nowMs, enabled: effectiveEnabled, cooldownMs: failureCooldownMs, maxPerDay,
  });
  const summary = summarizeCultivationStartState(current, { nowMs });
  const nameOf = (flowerId) => (nameMap ? nameMap[flowerId] ?? nameMap[String(flowerId)] ?? null : null);
  return {
    envKey: CULTIVATION_START_ENV_KEY,
    defaultEnabled,
    envDisabled,
    enabled: effectiveEnabled,
    realMachineVerified,
    realMachineVerifiedText: realMachineVerified ? "已实机验证" : "未实机验证（默认关闭）",
    iface: CULTIVATION_START_IFACE,
    maxPerRound: CULTIVATION_START_MAX_PER_ROUND,
    maxPerDay,
    failureCooldownMs,
    ledgerKnown: ledger.known,
    ledgerSourcePath: ledger.sourcePath,
    ledgerCounts: {
      total: ledger.flowers.length,
      uncultivated: ledger.uncultivatedFlowerIds.length,
      growing: ledger.growingFlowerIds.length,
      claimed: ledger.claimedFlowerIds.length,
      unknown: ledger.unknownStatusFlowerIds.length,
    },
    demand: demand.map((row) => ({ ...row, name: nameOf(row.flowerId) })),
    demandCount: demand.length,
    candidates: plan.candidates.slice(0, 30).map((row) => ({ ...row, name: nameOf(row.flowerId) })),
    candidatesTotal: plan.candidates.length,
    eligibleFlowerIds: plan.eligibleFlowerIds,
    attemptedFlowerIds: summary.attemptedFlowerIds,
    attemptsTotal: summary.attemptsTotal,
    attemptsInWindow: summary.attemptsInWindow,
    pending: summary.pending,
    cooldownUntil: summary.cooldownUntil,
    cooldownActive: summary.cooldownActive,
    lastAttempt: summary.lastAttempt,
    lastError: summary.lastError,
    updatedAt: summary.updatedAt,
    reason: plan.action === "start" ? "eligible" : plan.reason,
    reasonText: START_REASON_TEXT[plan.action === "start" ? "eligible" : plan.reason] || "",
    lastRound,
  };
}
