// 培育成功分享奖励（c_share[7] / 培育成功弹窗分享）—— 协议化领取的**唯一**实现。
//
// ── 事实（配置 + 540.0.6 客户端 + 12-09 同步包探测）──────────────────────────────
// 1) c_share[7] = {name:"培育成功", tag:"sharingCulSuccess", limitType:1, limit:999,
//    hasShare:1, shareVideoConv:1, openId:"share_CulSuccess", shareBg:"7"}；**没有 award 字段**。
//    奖励在 c_flower[flowerId].shareRwd：全表 730 种花均 = [[flowerId-1000,1],[1,5],[11,1000]]
//    = 该花精华×1 + 元宝×5 + 金币×1000。
// 2) 客户端：PCultivateRewardPanel._tap_btn_get → 培育领取接口（cultivate.recv）{flowerId} → 弹出
//    sys/cultivate/CultivateRewardDlg（PCultivateRewardDlg）；弹窗里 `_tap_btn_share` 与
//    `_tap_btn_ad` 都调 UT.share(7, {opType:2, id: flowerId})。PC 无分享 SDK（isCanShare(7)=false）
//    且 shareVideoConv=1 ⇒ UT.share 把 opType 2→1，线上请求为
//    gs.usr.share {shareId:7, ext:{opType:1, id:flowerId}}（与 share 4/6 现有实现同口径）。
// 3) 服务端每花一次账本：cultivateTot.cultivateMap[flowerId].isRecvShareRwd（0 未领 / 1 已领）。
//    12-09 16:02 探测：23001=0（已培育未领）、23002~23006=1（已领）、23007=0（status=1 成熟待 recv）、
//    23008=0（status=0 未培育）；shareTot.map["7"].totCnt=5 正好等于已领 5 朵。
// 4) 仅“弹窗里刚 recv”能触发是客户端 UI 行为；2026-12-21 实机确认历史已培育的 23001 可直接补领成功。
//    候选包含历史上已培育但未分享的花（status=2 且 isRecvShareRwd=0）。
//
// ── 风险 ────────────────────────────────────────────────────────────────────────
// 绕过平台分享/广告 SDK 直接发 RPC，等于让广告主白付曝光费，违反平台规则与用户协议，
// 存在被风控/封禁风险。2026-12-21 测试号实机验证通过后**默认开启**（只有账号设置显式 false 才不发），
// 仅限自有账号、低频；settings 仍保留关闭开关。
//
// ── 硬约束（用户/lead 明确要求）────────────────────────────────────────────────
// A. 实机验证后缺省开启；只有显式 false 才不发；账本/状态不确定时 fail-closed。
// B. 账本未知（同步包缺 cultivateMap、某花缺 isRecvShareRwd）一律不发。
// C. 只领 status=2 且 isRecvShareRwd=0 的花；status=1（成熟待 recv）不由本模块处理。
// D. 单轮最多 1 次；每日上限 3 次（本地状态按自然日）；失败/结果未知冷却 30 分钟。
// E. 两阶段落盘：请求前先写 pending，回包后转 attempts 并清 pending；崩溃恢复把 pending 记为
//    「已尝试、结果未知」且**绝不重发**；同一朵花只要尝试过（无论成败）永不再发。
// F. 响应只有带 $usrTot 才判为发奖成功；无 $usrTot（只有 taskTot/shareTot）视作受理但未发奖，
//    记录 awarded=false 并进入冷却，不当作成功。

import fs from "node:fs";
import {
  CULTIVATION_SHARE_DAILY_LIMIT,
  CULTIVATION_SHARE_DEFAULT_ENABLED,
  CULTIVATION_SHARE_FAILURE_COOLDOWN_MS,
  CULTIVATION_SHARE_IFACE,
  CULTIVATION_SHARE_ID,
  CULTIVATION_SHARE_MAX_KEPT_ATTEMPTS,
  CULTIVATION_SHARE_MAX_PER_ROUND,
  CULTIVATION_SHARE_REAL_MACHINE_VERIFIED,
  CULTIVATION_SHARE_SETTING_KEY,
  CULTIVATION_SHARE_STATE_VERSION,
  createEmptyCultivationShareState,
  localDayKey,
  loadCultivationShareState,
  normalizeCultivationShareState,
  resolveCultivationShareStatePath,
  saveCultivationShareState,
  trySaveCultivationShareState,
} from "./cultivation-share-state.mjs";

export {
  CULTIVATION_SHARE_DAILY_LIMIT,
  CULTIVATION_SHARE_DEFAULT_ENABLED,
  CULTIVATION_SHARE_FAILURE_COOLDOWN_MS,
  CULTIVATION_SHARE_IFACE,
  CULTIVATION_SHARE_ID,
  CULTIVATION_SHARE_MAX_PER_ROUND,
  CULTIVATION_SHARE_REAL_MACHINE_VERIFIED,
  CULTIVATION_SHARE_SETTING_KEY,
  CULTIVATION_SHARE_STATE_VERSION,
  createEmptyCultivationShareState,
  localDayKey,
  loadCultivationShareState,
  normalizeCultivationShareState,
  resolveCultivationShareStatePath,
  saveCultivationShareState,
  trySaveCultivationShareState,
};

function finiteFlowerId(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function finiteFlag(value) {
  if (value === 0 || value === "0" || value === false) return 0;
  if (value === 1 || value === "1" || value === true) return 1;
  return null;
}

/** 客户端 PC 端真实发送形态：shareId=7，ext={opType:1, id:flowerId}（与 share 4/6 一致）。 */
export function buildCultivationShareArgs(flowerId) {
  if (typeof flowerId !== "number" || !Number.isSafeInteger(flowerId) || flowerId <= 0) {
    throw new TypeError("flowerId must be a positive integer");
  }
  return { shareId: CULTIVATION_SHARE_ID, ext: { opType: 1, id: flowerId } };
}

/** 服务端「真的发奖」判据：响应里带 $usrTot；只有 taskTot/shareTot 表示受理但不发。 */
export function isCultivationShareRewardAwarded(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && Object.hasOwn(value, "$usrTot");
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
 * 可领 = status===2（已培育完成）且 isRecvShareRwd===0（未领）；缺字段一律不可领（fail-closed）。
 * @returns {{known:boolean, sourcePath:string|null, flowers:Array<object>, eligibleFlowerIds:number[],
 *   claimedFlowerIds:number[], pendingRecvFlowerIds:number[], notCultivatedFlowerIds:number[], unknownFlowerIds:number[]}}
 */
export function extractCultivationShareLedger(sync) {
  const empty = {
    known: false,
    sourcePath: null,
    flowers: [],
    eligibleFlowerIds: [],
    claimedFlowerIds: [],
    pendingRecvFlowerIds: [],
    notCultivatedFlowerIds: [],
    unknownFlowerIds: [],
  };
  const found = findCultivateMap(sync);
  if (!found) return empty;
  const flowers = [];
  for (const [key, entry] of Object.entries(found.map)) {
    if (!entry || typeof entry !== "object") continue;
    const flowerId = finiteFlowerId(entry.flowerId ?? key);
    if (flowerId == null) continue;
    const statusNumber = Number(entry.status);
    const status = Number.isFinite(statusNumber) ? statusNumber : null;
    const isRecvShareRwd = finiteFlag(entry.isRecvShareRwd);
    let verdict = "unknown";
    if (isRecvShareRwd === 1) verdict = "claimed";
    else if (status === 2 && isRecvShareRwd === 0) verdict = "eligible";
    else if (status === 1) verdict = "pending-recv";
    else if (status === 0) verdict = "not-cultivated";
    flowers.push({
      flowerId,
      status,
      isRecvShareRwd,
      verdict,
      eligible: verdict === "eligible",
      claimed: verdict === "claimed",
      pendingRecv: verdict === "pending-recv",
      notCultivated: verdict === "not-cultivated",
    });
  }
  flowers.sort((a, b) => a.flowerId - b.flowerId);
  const idsOf = (predicate) => flowers.filter(predicate).map((f) => f.flowerId);
  return {
    known: true,
    sourcePath: found.sourcePath,
    flowers,
    eligibleFlowerIds: idsOf((f) => f.eligible),
    claimedFlowerIds: idsOf((f) => f.claimed),
    pendingRecvFlowerIds: idsOf((f) => f.pendingRecv),
    notCultivatedFlowerIds: idsOf((f) => f.notCultivated),
    unknownFlowerIds: idsOf((f) => f.verdict === "unknown"),
  };
}

/** 只读展示：服务端 shareTot.map["7"]（IShare 字段：uid,tmpId,shareCnt,recvCnt,recvTime,totCnt,uTime,cTime）。 */
export function extractCultivationShareServerTot(sync) {
  const map = sync?.shareTot?.map;
  if (!map || typeof map !== "object") return { known: false, present: false };
  let entry = null;
  for (const [key, value] of Object.entries(map)) {
    if (!value || typeof value !== "object") continue;
    const id = Number(value.shareId ?? value.tmpId ?? value[1] ?? key);
    if (id === CULTIVATION_SHARE_ID) { entry = value; break; }
  }
  if (!entry) return { known: true, present: false };
  const num = (named, index) => {
    const value = entry[named] ?? entry[index];
    return value != null && Number.isFinite(Number(value)) ? Number(value) : null;
  };
  return {
    known: true,
    present: true,
    shareId: CULTIVATION_SHARE_ID,
    shareCnt: num("shareCnt", 2),
    recvCnt: num("recvCnt", 3),
    recvTimeMs: num("recvTime", 4),
    totCnt: num("totCnt", 5),
    uTimeMs: num("uTime", 6),
    cTimeMs: num("cTime", 7),
  };
}

/** 本地已尝试过的花（含 pending）：无论成败都永不再发。 */
export function collectAttemptedFlowerIds(state) {
  const ids = new Set();
  for (const attempt of state?.attempts || []) {
    const id = finiteFlowerId(attempt?.flowerId);
    if (id != null) ids.add(id);
  }
  if (state?.pending) {
    const id = finiteFlowerId(state.pending.flowerId);
    if (id != null) ids.add(id);
  }
  return ids;
}

export function collectCultivationShareCandidates({ ledger, state } = {}) {
  if (!ledger?.known) return [];
  const attempted = collectAttemptedFlowerIds(state);
  return ledger.eligibleFlowerIds.filter((id) => !attempted.has(id));
}

export function countCultivationShareAttemptsForDay(state, nowMs = Date.now()) {
  const todayKey = localDayKey(nowMs);
  if (!todayKey) return 0;
  return (state?.attempts || []).filter((entry) => localDayKey(entry.at) === todayKey).length;
}

/**
 * 判定本轮是否需要发送（纯函数）。顺序：账本未知 → 开关未显式 true → pending → 冷却 → 无候选 → 当日上限。
 * @returns {{action:"skip"|"claim", reason:string, flowerId:number|null, candidates:number[]}}
 */
export function planCultivationShareReward({
  state,
  ledger,
  enabled,
  nowMs = Date.now(),
  dailyLimit = CULTIVATION_SHARE_DAILY_LIMIT,
  failureCooldownMs = CULTIVATION_SHARE_FAILURE_COOLDOWN_MS,
} = {}) {
  const current = normalizeCultivationShareState(state, { profileId: state?.profileId ?? null });
  const skip = (reason, candidates = []) => ({ action: "skip", reason, flowerId: null, candidates });
  if (!ledger?.known) return skip("ledger-unknown");
  const candidates = collectCultivationShareCandidates({ ledger, state: current });
  if (enabled !== true) return skip("disabled", candidates);
  if (current.pending) return skip("pending-unknown", candidates);
  const cooldownUntil = Number(current.cooldownUntil || 0);
  if (Number.isFinite(cooldownUntil) && cooldownUntil > 0 && nowMs < cooldownUntil) {
    return skip("failure-cooldown", candidates);
  }
  if (candidates.length === 0) return skip("no-candidates", candidates);
  const limit = Number.isFinite(Number(dailyLimit)) && Number(dailyLimit) > 0
    ? Math.floor(Number(dailyLimit))
    : CULTIVATION_SHARE_DAILY_LIMIT;
  if (countCultivationShareAttemptsForDay(current, nowMs) >= limit) return skip("daily-limit", candidates);
  return { action: "claim", reason: "eligible", flowerId: candidates[0], candidates };
}

/** 阶段一（请求前落盘）：登记 pending，保证崩溃后不再重发。 */
export function beginCultivationShareAttempt(state, { flowerId, at = new Date().toISOString() } = {}) {
  const current = normalizeCultivationShareState(state, { profileId: state?.profileId ?? null });
  const normalized = finiteFlowerId(flowerId);
  if (normalized == null) return current;
  return { ...current, pending: { flowerId: normalized, at: String(at) }, updatedAt: String(at) };
}

/** 阶段二（请求后落盘）：记录结果并清空 pending；非成功结果同时进入冷却。 */
export function applyCultivationShareClaimResult(state, {
  flowerId,
  at = new Date().toISOString(),
  awarded = false,
  error = null,
  cooldownMs = CULTIVATION_SHARE_FAILURE_COOLDOWN_MS,
} = {}) {
  const current = normalizeCultivationShareState(state, { profileId: state?.profileId ?? null });
  const normalized = finiteFlowerId(flowerId);
  if (normalized == null) return current;
  const attempts = [
    ...current.attempts,
    { flowerId: normalized, at: String(at), awarded: awarded === true, error: error ? String(error).slice(0, 300) : null },
  ].slice(-CULTIVATION_SHARE_MAX_KEPT_ATTEMPTS);
  let cooldownUntil = current.cooldownUntil;
  if (awarded === true) cooldownUntil = null;
  else {
    const atMs = Date.parse(String(at));
    const until = Number.isFinite(atMs)
      ? atMs + Math.max(0, Number(cooldownMs) || 0)
      : Date.now() + CULTIVATION_SHARE_FAILURE_COOLDOWN_MS;
    cooldownUntil = Math.max(Number(cooldownUntil || 0), until);
  }
  return { ...current, pending: null, attempts, cooldownUntil, updatedAt: String(at) };
}

/**
 * 崩溃恢复：pending 非 null = 已发过请求但结果未知。按用户硬要求（发过了就不要再发一次），
 * 一律当作已尝试、未发奖，并进入冷却。
 */
export function recoverCultivationSharePending(state, {
  at = new Date().toISOString(),
  cooldownMs = CULTIVATION_SHARE_FAILURE_COOLDOWN_MS,
} = {}) {
  const current = normalizeCultivationShareState(state, { profileId: state?.profileId ?? null });
  if (!current.pending) return { state: current, recovered: null };
  const recovered = { ...current.pending };
  const atMs = Date.parse(String(at));
  const until = Number.isFinite(atMs) ? atMs + Math.max(0, Number(cooldownMs) || 0) : Date.now() + CULTIVATION_SHARE_FAILURE_COOLDOWN_MS;
  const attempts = [
    ...current.attempts,
    { flowerId: recovered.flowerId, at: recovered.at || String(at), awarded: false, error: null },
  ].slice(-CULTIVATION_SHARE_MAX_KEPT_ATTEMPTS);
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

export function summarizeCultivationShareRewardState(state, {
  nowMs = Date.now(),
  dailyLimit = CULTIVATION_SHARE_DAILY_LIMIT,
} = {}) {
  const current = normalizeCultivationShareState(state, { profileId: state?.profileId ?? null });
  const cooldownUntil = Number(current.cooldownUntil || 0) || null;
  return {
    attemptsToday: countCultivationShareAttemptsForDay(current, nowMs),
    attemptsTotal: current.attempts.length,
    dailyLimit,
    pending: current.pending,
    cooldownUntil,
    cooldownActive: Boolean(cooldownUntil && nowMs < cooldownUntil),
    lastAttempt: current.attempts.length ? current.attempts[current.attempts.length - 1] : null,
  };
}

/**
 * 一轮入口（dryrun 每轮同步后调用一次）：
 *   1) 读持久化状态；2) 崩溃恢复 pending；3) 纯函数判定；4) 需要时最多发 1 次 gs.usr.share；5) 两阶段落盘。
 * 任何异常都被吞掉并只记日志，不阻塞自动化主循环。
 */
export async function maybeClaimCultivationShareReward({
  request,
  settings,
  sync,
  profileId = null,
  statePath,
  settingsPath,
  nowMs = Date.now(),
  dailyLimit = CULTIVATION_SHARE_DAILY_LIMIT,
  failureCooldownMs = CULTIVATION_SHARE_FAILURE_COOLDOWN_MS,
  fileSystem = fs,
  log = () => {},
  warn = () => {},
} = {}) {
  // 只有显式 true 才发（默认关，fail-closed）。
  const enabled = settings?.[CULTIVATION_SHARE_SETTING_KEY] === true;
  const resolvedStatePath = resolveCultivationShareStatePath({ statePath, settingsPath, profileId });
  const { state: loaded, corrupted } = loadCultivationShareState({ fileSystem, statePath: resolvedStatePath, profileId });
  if (corrupted) warn({ step: "cultivationShareRewardStateInvalid", statePath: resolvedStatePath });
  const nowIso = new Date(Number(nowMs)).toISOString();

  // 缓存损坏时无法判断哪些花已尝试/pending：fail-closed，绝不按空状态重发。
  if (corrupted) {
    log({
      step: "cultivationShareRewardSkip",
      iface: CULTIVATION_SHARE_IFACE,
      reason: "state-invalid",
      enabled,
      ledgerKnown: null,
      candidates: 0,
    });
    return {
      action: "skip",
      reason: "state-invalid",
      flowerId: null,
      awarded: null,
      candidates: [],
      responseKeys: null,
      error: null,
      statePath: resolvedStatePath,
    };
  }

  // 崩溃恢复优先于一切判定：pending 存在说明上次已经发出去过，绝不重发。
  const recoveredResult = recoverCultivationSharePending(loaded, { at: nowIso, cooldownMs: failureCooldownMs });
  if (recoveredResult.recovered) {
    const saved = trySaveCultivationShareState({ fileSystem, statePath: resolvedStatePath, state: recoveredResult.state, warn });
    warn({
      step: "cultivationShareRewardPendingRecovered",
      flowerId: recoveredResult.recovered.flowerId,
      at: recoveredResult.recovered.at,
      saved,
      statePath: resolvedStatePath,
    });
    return {
      action: "recover",
      reason: "pending-recovered",
      flowerId: recoveredResult.recovered.flowerId,
      awarded: null,
      candidates: [],
      responseKeys: null,
      error: null,
      statePath: resolvedStatePath,
    };
  }

  let nextState = recoveredResult.state;
  const ledger = extractCultivationShareLedger(sync);
  const plan = planCultivationShareReward({
    state: nextState, ledger, enabled, nowMs, dailyLimit, failureCooldownMs,
  });
  if (plan.action !== "claim") {
    log({
      step: "cultivationShareRewardSkip",
      iface: CULTIVATION_SHARE_IFACE,
      reason: plan.reason,
      enabled,
      ledgerKnown: ledger.known,
      candidates: plan.candidates.length,
    });
    return {
      action: "skip",
      reason: plan.reason,
      flowerId: null,
      awarded: null,
      candidates: plan.candidates,
      responseKeys: null,
      error: null,
      statePath: resolvedStatePath,
    };
  }

  const flowerId = plan.flowerId;
  const args = buildCultivationShareArgs(flowerId);
  // 阶段一：请求前先把 flowerId 写进 pending（请求中崩溃 → 下次只记未知结果，不重发）
  nextState = beginCultivationShareAttempt(nextState, { flowerId, at: nowIso });
  // 落盘失败必须放弃本次请求：否则崩溃后无法保证不重发。
  if (!trySaveCultivationShareState({ fileSystem, statePath: resolvedStatePath, state: nextState, warn })) {
    return {
      action: "skip",
      reason: "state-write-failed",
      flowerId,
      awarded: null,
      candidates: plan.candidates,
      responseKeys: null,
      error: null,
      statePath: resolvedStatePath,
    };
  }
  log({
    step: "cultivationShareRewardClaimPlan",
    iface: CULTIVATION_SHARE_IFACE,
    args,
    flowerId,
    candidates: plan.candidates.length,
    reason: plan.reason,
  });
  let awarded = false;
  let error = null;
  let responseKeys = null;
  let reason = "request-failed";
  try {
    const result = await request(CULTIVATION_SHARE_IFACE, args, "cultivation share reward claim failed");
    const value = result?.value;
    responseKeys = value && typeof value === "object" && !Array.isArray(value)
      ? Object.keys(value).slice(0, 24)
      : null;
    awarded = isCultivationShareRewardAwarded(value);
    reason = awarded ? "awarded" : "accepted-without-award";
  } catch (requestError) {
    error = String(requestError?.message || requestError).slice(0, 300);
    reason = "request-failed";
  }
  nextState = applyCultivationShareClaimResult(nextState, {
    flowerId, at: nowIso, awarded, error, cooldownMs: failureCooldownMs,
  });
  const savedResult = trySaveCultivationShareState({ fileSystem, statePath: resolvedStatePath, state: nextState, warn });
  log({
    step: "cultivationShareRewardClaimResult",
    iface: CULTIVATION_SHARE_IFACE,
    flowerId,
    awarded,
    error,
    responseKeys,
    reason,
    saved: savedResult,
  });
  return {
    action: "claim",
    reason,
    flowerId,
    awarded,
    candidates: plan.candidates,
    responseKeys,
    error,
    statePath: resolvedStatePath,
  };
}

const VERDICT_TEXT = Object.freeze({
  eligible: "可领",
  claimed: "已领",
  "pending-recv": "待 recv（成熟未领取成果）",
  "not-cultivated": "未培育",
  unknown: "未知（不领）",
});

const REASON_TEXT = Object.freeze({
  disabled: "开关未开（账号设置已关闭或默认未开），不发",
  "ledger-unknown": "同步包缺 cultivateTot.cultivateMap，无法判断是否已领（不发）",
  "pending-unknown": "状态文件里有未完成 pending，需先恢复（不发）",
  "failure-cooldown": "失败/结果未知冷却中（不发）",
  "no-candidates": "没有可领的花（已领/已尝试/待 recv 的都不发）",
  "daily-limit": "今日已达本地上限（不发）",
  eligible: "有可领候选且开关已开（会发 1 次）",
});

/**
 * 只读状态摘要（写进 garden-status.json 的 cultivationShareReward 段）：
 * 默认开关、是否实机验证、每花 isRecvShareRwd、可领/已领/待 recv/未培育数量、本轮计划与最近一次结果。
 */
export function buildCultivationShareRewardStatus({
  sync,
  settings,
  state = null,
  lastRound = null,
  nameMap = null,
  nowMs = Date.now(),
  dailyLimit = CULTIVATION_SHARE_DAILY_LIMIT,
  maxPerRound = CULTIVATION_SHARE_MAX_PER_ROUND,
  failureCooldownMs = CULTIVATION_SHARE_FAILURE_COOLDOWN_MS,
  defaultEnabled = CULTIVATION_SHARE_DEFAULT_ENABLED,
  realMachineVerified = CULTIVATION_SHARE_REAL_MACHINE_VERIFIED,
} = {}) {
  const current = normalizeCultivationShareState(state, { profileId: state?.profileId ?? null });
  // 与默认开关口径一致：缺省跟随 defaultEnabled，只有显式 false 才关闭（调用方传归一化或原始设置都能正确显示）。
  const configuredEnabled = settings?.[CULTIVATION_SHARE_SETTING_KEY] === undefined
    ? defaultEnabled
    : settings[CULTIVATION_SHARE_SETTING_KEY] !== false;
  const ledger = extractCultivationShareLedger(sync);
  const plan = planCultivationShareReward({
    state: current,
    ledger,
    enabled: configuredEnabled,
    nowMs,
    dailyLimit,
    failureCooldownMs,
  });
  const summary = summarizeCultivationShareRewardState(current, { nowMs, dailyLimit });
  const flowerNameOf = (flowerId) => {
    if (!nameMap) return null;
    return nameMap[flowerId] ?? nameMap[String(flowerId)] ?? null;
  };
  const flowers = ledger.flowers.map((f) => ({
    flowerId: f.flowerId,
    name: flowerNameOf(f.flowerId),
    status: f.status,
    isRecvShareRwd: f.isRecvShareRwd,
    eligible: f.eligible,
    claimed: f.claimed,
    pendingRecv: f.pendingRecv,
    verdict: f.verdict,
    verdictText: VERDICT_TEXT[f.verdict] || VERDICT_TEXT.unknown,
  }));
  const counts = {
    total: flowers.length,
    eligible: ledger.eligibleFlowerIds.length,
    claimed: ledger.claimedFlowerIds.length,
    pendingRecv: ledger.pendingRecvFlowerIds.length,
    notCultivated: ledger.notCultivatedFlowerIds.length,
    unknown: ledger.unknownFlowerIds.length,
  };
  return {
    settingKey: CULTIVATION_SHARE_SETTING_KEY,
    shareId: CULTIVATION_SHARE_ID,
    iface: CULTIVATION_SHARE_IFACE,
    defaultEnabled,
    realMachineVerified,
    realMachineVerifiedText: realMachineVerified
      ? "已实机验证"
      : "未实机验证（默认关，只有账号设置显式 true 才发）",
    configuredEnabled,
    effectiveEnabled: configuredEnabled,
    maxPerRound,
    dailyLimit,
    failureCooldownMs,
    plan: {
      action: plan.action,
      reason: plan.reason,
      flowerId: plan.flowerId,
      candidateCount: plan.candidates.length,
      candidates: plan.candidates,
      reasonText: REASON_TEXT[plan.reason] || plan.reason,
    },
    ledger: {
      known: ledger.known,
      sourcePath: ledger.sourcePath,
      counts,
      eligibleFlowerIds: ledger.eligibleFlowerIds,
      claimedFlowerIds: ledger.claimedFlowerIds,
      pendingRecvFlowerIds: ledger.pendingRecvFlowerIds,
      flowers,
    },
    serverShareTot: extractCultivationShareServerTot(sync),
    summary: {
      attemptsToday: summary.attemptsToday,
      attemptsTotal: summary.attemptsTotal,
      cooldownUntil: summary.cooldownUntil,
      cooldownActive: summary.cooldownActive,
      pending: summary.pending,
      lastAttempt: summary.lastAttempt,
    },
    lastRound: lastRound
      ? {
        at: lastRound.at ?? null,
        cycle: lastRound.cycle ?? null,
        action: lastRound.action ?? null,
        reason: lastRound.reason ?? null,
        flowerId: lastRound.flowerId ?? null,
        awarded: lastRound.awarded ?? null,
        responseKeys: lastRound.responseKeys ?? null,
        error: lastRound.error ?? null,
      }
      : null,
  };
}
