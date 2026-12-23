// 培育成果自动领取（gs.cultivate.recv）—— 「已成熟待领取成果」的**唯一**实现。
//
// ── 事实（配置 + 540.0.6 客户端 + 12-09/12-21 同步包快照）──────────────────────
// 1) 客户端 ICultivate.recv → request2("gs.cultivate.recv", {flowerId: this.d.flowerId})；
//    G.GS.cultivateIface.IArg_recv = {flowerId:0}。
// 2) PCultivateRewardPanel._tap_btn_get → recv(cb) → 成功后弹 PCultivateRewardDlg。
//    该弹窗只展示 c_flower[flowerId].shareRwd（分享/看广告的奖励，不是 recv 必给）；
//    没有 recv 专属奖励表。recv 的确定效果是把该花标记为已领成果（status 1→2），
//    推动主线「累计培育N种花」计数（42 → 7/7，可领 [22007,1]）并为 share7 解锁该花。
// 3) 账本 cultivatTot.cultivateMap[flowerId].status：0 未培育 / 1 已成熟待领 / 2 已领成果。
//    12-21 18:01 快照：23007 status=1、isRecvShareRwd=0；23001 可分享；23002–23006 已分享；23008 起 status=0。
// 4) 未发现历史 recv 真实回包结构：同网关实机 share7 回包含 $usrTot/taskTot/shareTot/cultivateTot/statisticsTot。
//    本模块不要求 $usrTot（recv 可能没有奖励字段），「请求不抛错」记 claimed；responseKeys 供实机核对。
//
// ── 硬约束（lead / 用户要求）────────────────────────────────────────────────────
// A. 只领已成熟成果：仅 status===1；账本缺失/未知一律不发。**不调培育开种接口（cultivate.cultivate；不自动种新花）、不买材料**。
// B. 单轮最多 1 次；同一朵花只要尝试过（无论成败、含 pending 恢复）永不再发；失败/结果未知冷却 30 分钟。
// C. 两阶段落盘：请求前写 pending；落盘失败放弃请求；回包后转 attempts 并清 pending；崩溃恢复 pending=已尝试未知，不重发。
// D. 默认开启（用户明确要求自动补领的到达型领取）；只有 env AUTO_CULTIVATION_RECV=0 关闭；未新增账号设置键。
// E. 同轮不造假投影：recv 成功后只合并服务端真实回包；若回包没把 status 变 2，本轮 share7 不针对它发，
//    等下一轮真实同步后再领（避免 share7 被拒后「每花试过就不再发」永久损失该花分享奖励）。

import fs from "node:fs";
import { mergeGameSync } from "./garden-state.mjs";
import {
  CULTIVATION_RECV_DEFAULT_ENABLED,
  CULTIVATION_RECV_ENV_KEY,
  CULTIVATION_RECV_FAILURE_COOLDOWN_MS,
  CULTIVATION_RECV_IFACE,
  CULTIVATION_RECV_MAX_PER_ROUND,
  CULTIVATION_RECV_REAL_MACHINE_VERIFIED,
  CULTIVATION_RECV_STATE_VERSION,
  createEmptyCultivationRecvState,
  loadCultivationRecvState,
  normalizeCultivationRecvState,
  resolveCultivationRecvStatePath,
  saveCultivationRecvState,
  trySaveCultivationRecvState,
} from "./cultivation-recv-state.mjs";

export {
  CULTIVATION_RECV_DEFAULT_ENABLED,
  CULTIVATION_RECV_ENV_KEY,
  CULTIVATION_RECV_FAILURE_COOLDOWN_MS,
  CULTIVATION_RECV_IFACE,
  CULTIVATION_RECV_MAX_PER_ROUND,
  CULTIVATION_RECV_REAL_MACHINE_VERIFIED,
  CULTIVATION_RECV_STATE_VERSION,
  createEmptyCultivationRecvState,
  loadCultivationRecvState,
  normalizeCultivationRecvState,
  resolveCultivationRecvStatePath,
  saveCultivationRecvState,
  trySaveCultivationRecvState,
};

/** 开关（只 env，不新增账号设置键）：默认开启，AUTO_CULTIVATION_RECV=0 才关闭。 */
export function isCultivationRecvEnabled(env = process.env) {
  return String(env?.[CULTIVATION_RECV_ENV_KEY] ?? "") !== "0";
}

function finiteFlowerId(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function finiteStatus(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function finiteFlag(value) {
  if (value === 0 || value === "0" || value === false) return 0;
  if (value === 1 || value === "1" || value === true) return 1;
  return null;
}

/** 客户端真实发送形态：{flowerId}（G.GS.cultivateIface.IArg_recv = {flowerId:0}）。 */
export function buildCultivationRecvArgs(flowerId) {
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

/**
 * 从同步包读每花账本：cultivateTot.cultivateMap。
 * 可领 = status===1（已成熟待领成果）。缺 status/非数值 = 未知，不领（fail-closed）。
 * @returns {{known:boolean, sourcePath:string|null, flowers:Array<object>, maturedFlowerIds:number[],
 *   claimedFlowerIds:number[], notCultivatedFlowerIds:number[], unknownStatusFlowerIds:number[]}}
 */
export function extractCultivationRecvLedger(sync) {
  const empty = {
    known: false,
    sourcePath: null,
    flowers: [],
    maturedFlowerIds: [],
    claimedFlowerIds: [],
    notCultivatedFlowerIds: [],
    unknownStatusFlowerIds: [],
  };
  const found = findCultivateMap(sync);
  if (!found) return empty;
  const flowers = [];
  for (const [key, entry] of Object.entries(found.map)) {
    if (!entry || typeof entry !== "object") continue;
    const flowerId = finiteFlowerId(entry.flowerId ?? key);
    if (flowerId == null) continue;
    const status = finiteStatus(entry.status);
    const isRecvShareRwd = finiteFlag(entry.isRecvShareRwd);
    let verdict = "unknown";
    if (status === 1) verdict = "matured";
    else if (status === 2) verdict = "claimed";
    else if (status === 0) verdict = "not-cultivated";
    flowers.push({
      flowerId,
      status,
      isRecvShareRwd,
      verdict,
      matured: verdict === "matured",
      alreadyClaimed: verdict === "claimed",
      notCultivated: verdict === "not-cultivated",
    });
  }
  flowers.sort((a, b) => a.flowerId - b.flowerId);
  const idsOf = (predicate) => flowers.filter(predicate).map((f) => f.flowerId);
  return {
    known: true,
    sourcePath: found.sourcePath,
    flowers,
    maturedFlowerIds: idsOf((f) => f.matured),
    claimedFlowerIds: idsOf((f) => f.alreadyClaimed),
    notCultivatedFlowerIds: idsOf((f) => f.notCultivated),
    unknownStatusFlowerIds: idsOf((f) => f.verdict === "unknown"),
  };
}

/**
 * 纯函数判定：本轮要不要发、发给哪朵花。
 * @returns {{action:"claim"|"skip", reason:string, flowerId:number|null, candidates:number[]}}
 */
function lookupNotBeforeMs(notBeforeByFlowerId, flowerId) {
  if (!notBeforeByFlowerId || typeof notBeforeByFlowerId !== "object") return null;
  const raw = notBeforeByFlowerId instanceof Map
    ? (notBeforeByFlowerId.get(flowerId) ?? notBeforeByFlowerId.get(String(flowerId)))
    : (notBeforeByFlowerId[flowerId] ?? notBeforeByFlowerId[String(flowerId)]);
  const number = Number(raw);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function planCultivationRecv({
  state,
  ledger,
  enabled = CULTIVATION_RECV_DEFAULT_ENABLED,
  nowMs = Date.now(),
  cooldownMs = CULTIVATION_RECV_FAILURE_COOLDOWN_MS,
  // 可选：订单驱动开种刚成功时，预计成熟时间前不让 recv 抢跑（避免失败后按「每花只试一次」永久跳过）。
  // 不传时保持原有行为不变。
  notBeforeByFlowerId = null,
} = {}) {
  const current = normalizeCultivationRecvState(state, { profileId: state?.profileId ?? null });
  const attemptedFlowerIds = new Set(current.attempts.map((a) => a.flowerId));
  const maturedFlowerIds = ledger?.known ? ledger.maturedFlowerIds : [];
  const allCandidates = maturedFlowerIds.filter((id) => !attemptedFlowerIds.has(id));
  const growingFlowerIds = [];
  const candidates = allCandidates.filter((id) => {
    const notBeforeMs = lookupNotBeforeMs(notBeforeByFlowerId, id);
    if (notBeforeMs != null && nowMs < notBeforeMs) {
      growingFlowerIds.push(id);
      return false;
    }
    return true;
  });
  const skip = (reason) => ({ action: "skip", reason, flowerId: null, candidates, growingFlowerIds });
  if (enabled !== true) return skip("disabled");
  if (current.pending) return skip("pending-unknown");
  const cooldownUntil = Number(current.cooldownUntil || 0);
  if (Number.isFinite(cooldownUntil) && cooldownUntil > 0 && nowMs < cooldownUntil) {
    return skip("failure-cooldown");
  }
  if (!ledger?.known) return skip("ledger-unknown");
  if (candidates.length === 0) {
    if (growingFlowerIds.length > 0) return skip("not-matured-yet");
    return skip(maturedFlowerIds.length > 0 ? "all-attempted" : "no-candidates");
  }
  return { action: "claim", reason: "eligible", flowerId: candidates[0], candidates, growingFlowerIds };
}

/** 阶段一（请求前落盘）：登记 pending，保证崩溃后不再重发。 */
export function beginCultivationRecvAttempt(state, { flowerId, at = new Date().toISOString() } = {}) {
  const current = normalizeCultivationRecvState(state, { profileId: state?.profileId ?? null });
  const normalized = finiteFlowerId(flowerId);
  if (normalized == null) return current;
  return { ...current, pending: { flowerId: normalized, at: String(at) }, updatedAt: String(at) };
}

/** 阶段二（请求后落盘）：记录结果并清空 pending；非成功结果同时进入冷却。 */
export function applyCultivationRecvResult(state, {
  flowerId,
  at = new Date().toISOString(),
  claimed = false,
  error = null,
  cooldownMs = CULTIVATION_RECV_FAILURE_COOLDOWN_MS,
} = {}) {
  const current = normalizeCultivationRecvState(state, { profileId: state?.profileId ?? null });
  const normalized = finiteFlowerId(flowerId);
  if (normalized == null) return current;
  const attempts = [
    ...current.attempts,
    { flowerId: normalized, at: String(at), claimed: claimed === true, error: error ? String(error).slice(0, 300) : null },
  ].slice(-300);
  let cooldownUntil = current.cooldownUntil;
  if (claimed === true) cooldownUntil = null;
  else {
    const atMs = Date.parse(String(at));
    const until = Number.isFinite(atMs)
      ? atMs + Math.max(0, Number(cooldownMs) || 0)
      : Date.now() + CULTIVATION_RECV_FAILURE_COOLDOWN_MS;
    cooldownUntil = Math.max(Number(current.cooldownUntil || 0), until);
  }
  return { ...current, pending: null, attempts, cooldownUntil, updatedAt: String(at) };
}

/**
 * 崩溃恢复：pending 非 null = 已发过请求但结果未知。按用户硬要求（发过了就不要再发一次），
 * 一律当作已尝试、未成功，并进入冷却。
 */
export function recoverCultivationRecvPending(state, {
  at = new Date().toISOString(),
  cooldownMs = CULTIVATION_RECV_FAILURE_COOLDOWN_MS,
} = {}) {
  const current = normalizeCultivationRecvState(state, { profileId: state?.profileId ?? null });
  if (!current.pending) return { state: current, recovered: null };
  const recovered = { ...current.pending };
  const atMs = Date.parse(String(at));
  const until = Number.isFinite(atMs) ? atMs + Math.max(0, Number(cooldownMs) || 0) : Date.now() + CULTIVATION_RECV_FAILURE_COOLDOWN_MS;
  const attempts = [
    ...current.attempts,
    { flowerId: recovered.flowerId, at: recovered.at || String(at), claimed: false, error: null },
  ].slice(-300);
  return {
    state: {
      ...current,
      pending: null,
      attempts,
      cooldownUntil: Math.max(Number(current.cooldownUntil || 0), until),
      updatedAt: String(at),
    },
    recovered,
  };
}

export function summarizeCultivationRecvState(state, { nowMs = Date.now() } = {}) {
  const current = normalizeCultivationRecvState(state, { profileId: state?.profileId ?? null });
  const cooldownUntil = Number(current.cooldownUntil || 0) || null;
  return {
    attemptsTotal: current.attempts.length,
    pending: current.pending,
    cooldownUntil,
    cooldownActive: Boolean(cooldownUntil && nowMs < cooldownUntil),
    lastAttempt: current.attempts.length ? current.attempts[current.attempts.length - 1] : null,
  };
}

/**
 * 一轮入口（dryrun 每轮同步后调用一次，在 share7 步骤之前）：
 *   1) 读持久化状态；2) 崩溃恢复 pending；3) 纯函数判定；4) 需要时最多发 1 次 gs.cultivate.recv；5) 两阶段落盘。
 * 任何异常都被吞掉并只记日志，不阻塞自动化主循环。
 */
export async function maybeClaimCultivationRecvReward({
  request,
  sync,
  enabled = CULTIVATION_RECV_DEFAULT_ENABLED,
  profileId = null,
  statePath,
  settingsPath,
  nowMs = Date.now(),
  failureCooldownMs = CULTIVATION_RECV_FAILURE_COOLDOWN_MS,
  notBeforeByFlowerId = null,
  fileSystem = fs,
  log = () => {},
  warn = () => {},
} = {}) {
  const resolvedStatePath = resolveCultivationRecvStatePath({ statePath, settingsPath, profileId });
  const { state: loaded, corrupted } = loadCultivationRecvState({ fileSystem, statePath: resolvedStatePath, profileId });
  if (corrupted) warn({ step: "cultivationRecvStateInvalid", statePath: resolvedStatePath });
  const nowIso = new Date(Number(nowMs)).toISOString();

  // 缓存损坏时无法判断哪些花已尝试/pending：fail-closed，绝不按空状态重发。
  if (corrupted) {
    log({
      step: "cultivationRecvSkip",
      iface: CULTIVATION_RECV_IFACE,
      reason: "state-invalid",
      enabled,
      ledgerKnown: null,
      matured: 0,
      candidates: 0,
    });
    return {
      action: "skip",
      reason: "state-invalid",
      flowerId: null,
      claimed: null,
      candidates: [],
      responseKeys: null,
      responseHasUsrTot: null,
      error: null,
      ledgerKnown: null,
      maturedFlowerIds: [],
      statePath: resolvedStatePath,
      responseValue: null,
    };
  }

  // 崩溃恢复优先于一切判定：pending 存在说明上次已经发出去过，绝不重发。
  const recoveredResult = recoverCultivationRecvPending(loaded, { at: nowIso, cooldownMs: failureCooldownMs });
  if (recoveredResult.recovered) {
    const saved = trySaveCultivationRecvState({ fileSystem, statePath: resolvedStatePath, state: recoveredResult.state, warn });
    warn({
      step: "cultivationRecvPendingRecovered",
      flowerId: recoveredResult.recovered.flowerId,
      at: recoveredResult.recovered.at,
      saved,
      statePath: resolvedStatePath,
    });
    return {
      action: "recover",
      reason: "pending-recovered",
      flowerId: recoveredResult.recovered.flowerId,
      claimed: null,
      candidates: [],
      responseKeys: null,
      responseHasUsrTot: null,
      error: null,
      ledgerKnown: null,
      maturedFlowerIds: [],
      statePath: resolvedStatePath,
      responseValue: null,
    };
  }

  let nextState = recoveredResult.state;
  const ledger = extractCultivationRecvLedger(sync);
  const plan = planCultivationRecv({
    state: nextState, ledger, enabled, nowMs, cooldownMs: failureCooldownMs, notBeforeByFlowerId,
  });
  if (plan.action !== "claim") {
    log({
      step: "cultivationRecvSkip",
      iface: CULTIVATION_RECV_IFACE,
      reason: plan.reason,
      enabled,
      ledgerKnown: ledger.known,
      matured: ledger.maturedFlowerIds.length,
      candidates: plan.candidates.length,
    });
    return {
      action: "skip",
      reason: plan.reason,
      flowerId: null,
      claimed: null,
      candidates: plan.candidates,
      responseKeys: null,
      responseHasUsrTot: null,
      error: null,
      ledgerKnown: ledger.known,
      maturedFlowerIds: ledger.maturedFlowerIds,
      statePath: resolvedStatePath,
      responseValue: null,
    };
  }

  const flowerId = plan.flowerId;
  const args = buildCultivationRecvArgs(flowerId);
  // 阶段一：请求前先把 flowerId 写进 pending（请求中崩溃 → 下次只记未知结果，不重发）
  nextState = beginCultivationRecvAttempt(nextState, { flowerId, at: nowIso });
  // 落盘失败必须放弃本次请求：否则崩溃后无法保证不重发。
  if (!trySaveCultivationRecvState({ fileSystem, statePath: resolvedStatePath, state: nextState, warn })) {
    return {
      action: "skip",
      reason: "state-write-failed",
      flowerId,
      claimed: null,
      candidates: plan.candidates,
      responseKeys: null,
      responseHasUsrTot: null,
      error: null,
      ledgerKnown: ledger.known,
      maturedFlowerIds: ledger.maturedFlowerIds,
      statePath: resolvedStatePath,
      responseValue: null,
    };
  }
  log({
    step: "cultivationRecvClaimPlan",
    iface: CULTIVATION_RECV_IFACE,
    args,
    flowerId,
    candidates: plan.candidates.length,
    reason: plan.reason,
  });
  let claimed = false;
  let error = null;
  let responseKeys = null;
  let responseHasUsrTot = null;
  let responseValue = null;
  let reason = "request-failed";
  try {
    const result = await request(CULTIVATION_RECV_IFACE, args, "cultivation recv failed");
    responseValue = result?.value ?? null;
    const value = responseValue && typeof responseValue === "object" && !Array.isArray(responseValue) ? responseValue : null;
    responseKeys = value ? Object.keys(value).slice(0, 24) : null;
    responseHasUsrTot = Boolean(value && Object.hasOwn(value, "$usrTot"));
    // 不要求 $usrTot：recv 可能没有奖励字段（配置无 recv 专属奖励表）。请求不抛错 = 已受理。
    claimed = true;
    reason = "accepted";
  } catch (requestError) {
    error = String(requestError?.message || requestError).slice(0, 300);
    reason = "request-failed";
  }
  nextState = applyCultivationRecvResult(nextState, {
    flowerId, at: nowIso, claimed, error, cooldownMs: failureCooldownMs,
  });
  const savedResult = trySaveCultivationRecvState({ fileSystem, statePath: resolvedStatePath, state: nextState, warn });
  log({
    step: "cultivationRecvClaimResult",
    iface: CULTIVATION_RECV_IFACE,
    flowerId,
    claimed,
    error,
    responseKeys,
    responseHasUsrTot,
    reason,
    saved: savedResult,
  });
  return {
    action: "claim",
    reason,
    flowerId,
    claimed,
    candidates: plan.candidates,
    responseKeys,
    responseHasUsrTot,
    error,
    ledgerKnown: ledger.known,
    maturedFlowerIds: ledger.maturedFlowerIds,
    statePath: resolvedStatePath,
    responseValue,
  };
}

/**
 * recv 成功后把服务端真实回包并回本地 sync（与 flower-upgrade-line 同口径）。
 * **绝不**把本地 status 改成 2 来抢跑 share7：回包里没有新账本时，本轮 share7 照旧看不到候选，
 * 下一轮真实同步确认 status=2 后再领。
 */
export function mergeCultivationRecvResponseSync(syncValue, responseValue) {
  if (!responseValue || typeof responseValue !== "object" || Array.isArray(responseValue)) return syncValue;
  try {
    return mergeGameSync(syncValue, responseValue);
  } catch {
    return syncValue;
  }
}

const VERDICT_TEXT = Object.freeze({
  matured: "已成熟待领取成果",
  claimed: "已领取成果",
  "not-cultivated": "未培育",
  unknown: "未知（不领）",
});

const RECV_REASON_TEXT = Object.freeze({
  disabled: "开关关闭（AUTO_CULTIVATION_RECV=0），不发",
  "pending-unknown": "上次请求结果未知（pending），不重发",
  "failure-cooldown": "失败冷却中，不发",
  "ledger-unknown": "服务端账本缺失/未知，不发",
  "no-candidates": "没有已成熟待领取成果的花",
  "all-attempted": "已成熟的候选都尝试过，不重发",
  eligible: "有已成熟待领取成果的花，可领",
  accepted: "请求受理（claimed=true，以下一轮账本 status=2 为最终证据）",
  "request-failed": "请求失败，已进入冷却",
  "pending-recovered": "恢复遗留 pending：记为已尝试、结果未知，不重发",
  "state-write-failed": "请求前状态落盘失败，未发请求",
  "not-matured-yet": "刚开种：预计成熟时间未到（开种守卫），本轮不领",
  "not-matured-guard": "刚开种：预计成熟时间未到（开种守卫），本轮不领",
});

/**
 * 只读状态摘要（写进 garden-status.json 的 cultivationRecv 段）：
 * 默认值/开关、账本与候选、attempts、pending、冷却、最近错误、本轮结果。
 */
export function buildCultivationRecvStatus({
  sync,
  state = null,
  lastRound = null,
  nameMap = null,
  nowMs = Date.now(),
  enabled,
  envDisabled = false,
  failureCooldownMs = CULTIVATION_RECV_FAILURE_COOLDOWN_MS,
  defaultEnabled = CULTIVATION_RECV_DEFAULT_ENABLED,
  realMachineVerified = CULTIVATION_RECV_REAL_MACHINE_VERIFIED,
  notBeforeByFlowerId = null,
} = {}) {
  const current = normalizeCultivationRecvState(state, { profileId: state?.profileId ?? null });
  const effectiveEnabled = enabled === undefined ? defaultEnabled === true : enabled === true;
  const ledger = extractCultivationRecvLedger(sync);
  const plan = planCultivationRecv({
    state: current, ledger, enabled: effectiveEnabled, nowMs, cooldownMs: failureCooldownMs, notBeforeByFlowerId,
  });
  const summary = summarizeCultivationRecvState(current, { nowMs });
  const flowerNameOf = (flowerId) => {
    if (!nameMap) return null;
    return nameMap[flowerId] ?? nameMap[String(flowerId)] ?? null;
  };
  const candidates = ledger.flowers.map((f) => ({
    flowerId: f.flowerId,
    name: flowerNameOf(f.flowerId),
    status: f.status,
    isRecvShareRwd: f.isRecvShareRwd,
    verdict: f.verdict,
    verdictText: VERDICT_TEXT[f.verdict] || VERDICT_TEXT.unknown,
  }));
  const attemptedFlowerIds = [...new Set(current.attempts.map((a) => a.flowerId))];
  const claimedFlowerIds = [...new Set(current.attempts.filter((a) => a.claimed).map((a) => a.flowerId))];
  let lastError = null;
  for (let i = current.attempts.length - 1; i >= 0; i -= 1) {
    if (current.attempts[i].error) { lastError = current.attempts[i].error; break; }
  }
  return {
    defaultEnabled: defaultEnabled === true,
    envDisabled: envDisabled === true,
    enabled: effectiveEnabled,
    realMachineVerified: realMachineVerified === true,
    iface: CULTIVATION_RECV_IFACE,
    maxPerRound: CULTIVATION_RECV_MAX_PER_ROUND,
    ledgerKnown: ledger.known,
    ledgerSourcePath: ledger.sourcePath,
    maturedFlowerIds: ledger.maturedFlowerIds,
    claimedOnServerFlowerIds: ledger.claimedFlowerIds,
    notCultivatedFlowerIds: ledger.notCultivatedFlowerIds,
    unknownStatusFlowerIds: ledger.unknownStatusFlowerIds,
    candidateFlowerIds: plan.candidates,
    attemptedFlowerIds,
    claimedFlowerIds,
    pending: current.pending,
    attemptsTotal: summary.attemptsTotal,
    cooldownUntil: summary.cooldownUntil,
    cooldownActive: summary.cooldownActive,
    lastAttempt: summary.lastAttempt,
    lastError,
    lastRound: lastRound || null,
    candidates,
    plan: {
      action: plan.action,
      reason: plan.reason,
      reasonText: RECV_REASON_TEXT[plan.reason] || plan.reason,
      flowerId: plan.flowerId ?? null,
    },
    counts: {
      total: ledger.flowers.length,
      matured: ledger.maturedFlowerIds.length,
      claimedOnServer: ledger.claimedFlowerIds.length,
      notCultivated: ledger.notCultivatedFlowerIds.length,
      unknownStatus: ledger.unknownStatusFlowerIds.length,
    },
  };
}
