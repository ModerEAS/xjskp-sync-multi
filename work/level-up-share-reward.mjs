import fs from "node:fs";
import path from "node:path";

/**
 * 升级弹窗里的「等级提升分享」奖励（c_share[4]）——协议化领取的**唯一**实现。
 *
 * ── 事实（配置 + 客户端 + 9905 实机 2026-12-08） ─────────────────────────────
 * 1) c_share[4] = { name:"等级提升分享", limit:50, limitType:1, hasShare:1,
 *    shareVideoConv:1, award:[[7,5],[1,5],[11,1000]] } → 水滴5 + 元宝5 + 金币1000；
 *    limitType=1 = 按天重置；行内**没有 lvl 字段**，即配置层不按等级限制。
 * 2) 客户端唯一入口：PUsrLvlUpDlg._tap_btn_share/_tap_btn_ad
 *    → UT.share(4, { opType:2, id:当前等级 })；PC 无分享 SDK 时 shareVideoConv
 *    把 opType 2→1（看视频分支），净发请求 = gs.usr.share { shareId:4, ext:{opType:1,id:等级} }。
 * 3) 9905 实机探测（2026-12-08 23:01，距真实升级已 26 小时）：
 *    首次 {opType:1,id:8} → ok:true，返回键 [$usrTot,taskTot,shareTot,statisticsTot]，
 *    元宝 472→477、金币 34452→35452（与 c_share[4] 精确吻合）→ **服务端真实发奖**。
 *    同一请求再发一次（id=8）→ ok:true 但返回键只有 [taskTot,shareTot]，**不再发奖**。
 *    改发历史等级（id=7）→ ok:true 但返回键只有 [taskTot,shareTot]，**同样不发奖**。
 *    ⇒ 服务端按「当前等级」一次性发放；历史等级错过就**补不回来**（静默忽略、不报错）。
 * 4) 协议层不校验「是否刚升级」：26 小时后仍可领当前等级那一份。
 *
 * ── 风险（必须保留） ────────────────────────────────────────────────────────
 * 本实现绕过平台广告/分享链路直接发 RPC，等于让广告主白付曝光费，违反平台规则与
 * 用户协议，存在被风控/封禁的风险。默认关闭（账号设置 claimLevelUpShareReward=false）。
 *
 * ── 硬约束（用户/lead 明确要求，不许放宽） ───────────────────────────────────
 * A. 只在「观察到等级真的从 N 涨到 M」时发请求；跳级（5→7）也只领当前等级 **1 次**，
 *    **绝不遍历历史等级**、绝不批量补发。
 * B. 每升 1 级最多 1 次；同一等级重复同步不再发；每天最多 3 次（本地持久化去重，重启不重发）。
 * C. 即使探测证明「服务端不校验是否刚升级」，也**不允许**把它做成按天刷额度。
 * D. 两阶段落盘（用户硬要求「发过了就不要再发一次」）：发请求前先把「打算领哪一级」
 *    写进状态文件的 pending，请求结束后才转成 claims 记录并清空 pending。
 *    请求中崩溃或 pending 落盘失败 → 下次启动只把该等级记成「已尝试、结果未知」，
 *    **绝不重发**（宁可漏一次）。
 */

export const LEVEL_UP_SHARE_IFACE = "gs.usr.share";
export const LEVEL_UP_SHARE_ID = 4;
export const LEVEL_UP_SHARE_SETTING_KEY = "claimLevelUpShareReward";
export const LEVEL_UP_SHARE_DAILY_LIMIT = 3;
export const LEVEL_UP_SHARE_STATE_VERSION = 1;
const MAX_KEPT_CLAIMS = 50;
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

/** 升级弹窗分享奖励的中文人话提醒（阶段三：控制台/日志提示） */
export const LEVEL_UP_SHARE_REMINDER_TEMPLATE = (level) =>
  `刚升到 ${level} 级：游戏里升级弹窗有「分享/看视频领 元宝5 + 水滴5 + 金币1000」，`
  + "弹窗关掉就没了（协议层也不能补领），想拿请手动点一下。";

export function buildLevelUpShareRewardReminder(level) {
  return Number.isFinite(Number(level)) ? LEVEL_UP_SHARE_REMINDER_TEMPLATE(Number(level)) : null;
}

function finitePositiveLevel(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function localDayKey(value) {
  // value 可能是毫秒时间戳（number）、ISO 字符串（状态文件里的 at）或 Date。
  const date = value instanceof Date ? value : new Date(value);
  if (!date || Number.isNaN(date.getTime())) return null;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * 状态文件路径：默认 runtime/system/level-up-share-rewards/<profileId>.json
 * （与 experience-guards 同构：优先显式 statePath，其次由 PROFILE_SETTINGS_PATH 推导 runtimeDir）。
 */
export function resolveLevelUpShareRewardStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid level-up share reward profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(runtimeDir, "system", "level-up-share-rewards", `${normalizedProfileId}.json`);
}

export function createEmptyLevelUpShareRewardState(profileId = null) {
  return {
    version: LEVEL_UP_SHARE_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    lastObservedLevel: null,
    lastObservedAt: null,
    lastLevelUp: null,
    // 两阶段落盘：发请求前写入，请求结束后清空。非 null 表示「这一次请求结果未知」。
    pending: null,
    claims: [],
    updatedAt: null,
  };
}

function normalizeClaimEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const level = finitePositiveLevel(entry.level);
  if (level == null) return null;
  const at = typeof entry.at === "string" && entry.at ? entry.at : null;
  return {
    level,
    at,
    awarded: entry.awarded === true,
    error: typeof entry.error === "string" && entry.error ? entry.error : null,
  };
}

function normalizePending(entry) {
  if (!entry || typeof entry !== "object") return null;
  const level = finitePositiveLevel(entry.level);
  if (level == null) return null;
  return {
    level,
    fromLevel: finitePositiveLevel(entry.fromLevel),
    at: typeof entry.at === "string" && entry.at ? entry.at : null,
  };
}

export function normalizeLevelUpShareRewardState(raw, { profileId = null } = {}) {
  const state = createEmptyLevelUpShareRewardState(profileId);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return state;
  const lastObservedLevel = finitePositiveLevel(raw.lastObservedLevel);
  state.lastObservedLevel = lastObservedLevel;
  state.lastObservedAt = typeof raw.lastObservedAt === "string" ? raw.lastObservedAt : null;
  if (raw.lastLevelUp && typeof raw.lastLevelUp === "object") {
    const fromLevel = finitePositiveLevel(raw.lastLevelUp.fromLevel);
    const toLevel = finitePositiveLevel(raw.lastLevelUp.toLevel);
    if (toLevel != null) {
      state.lastLevelUp = {
        fromLevel,
        toLevel,
        at: typeof raw.lastLevelUp.at === "string" ? raw.lastLevelUp.at : null,
        shared: raw.lastLevelUp.shared === true,
      };
    }
  }
  state.pending = normalizePending(raw.pending);
  if (Array.isArray(raw.claims)) {
    state.claims = raw.claims.map(normalizeClaimEntry).filter(Boolean).slice(-MAX_KEPT_CLAIMS);
  }
  state.updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : null;
  return state;
}

export function loadLevelUpShareRewardState({ fileSystem = fs, statePath, profileId = null } = {}) {
  const empty = createEmptyLevelUpShareRewardState(profileId);
  if (!statePath) return { state: empty, corrupted: false };
  try {
    const raw = fileSystem.readFileSync(statePath, "utf8");
    return { state: normalizeLevelUpShareRewardState(JSON.parse(raw), { profileId }), corrupted: false };
  } catch (error) {
    if (error?.code === "ENOENT") return { state: empty, corrupted: false };
    return { state: empty, corrupted: true };
  }
}

function atomicWriteJsonSync(fileSystem, filePath, value) {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  fileSystem.mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    fileSystem.writeFileSync(temporaryPath, text, "utf8");
    fileSystem.renameSync(temporaryPath, filePath);
  } finally {
    try {
      fileSystem.rmSync(temporaryPath, { force: true });
    } catch {
      // 临时文件清理失败不影响主流程
    }
  }
}

export function saveLevelUpShareRewardState({ fileSystem = fs, statePath, state } = {}) {
  if (!statePath) return false;
  atomicWriteJsonSync(fileSystem, statePath, state);
  return true;
}

/** 客户端 PC 端真实发送形态：shareId=4，ext={opType:1, id:当前等级}。 */
export function buildLevelUpShareArgs(level) {
  if (typeof level !== "number" || !Number.isSafeInteger(level) || level <= 0) {
    throw new TypeError("level must be a positive integer");
  }
  return {
    shareId: LEVEL_UP_SHARE_ID,
    ext: { opType: 1, id: level },
  };
}

/** 服务端「真的发奖」的判据：响应里带 $usrTot（背包/货币增量）；只有 taskTot/shareTot 表示被静默忽略。 */
export function isLevelUpShareRewardAwarded(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && Object.hasOwn(value, "$usrTot");
}

export function countClaimsForDay(state, nowMs = Date.now()) {
  const todayKey = localDayKey(nowMs);
  if (!todayKey) return 0;
  return (state?.claims || []).filter((entry) => localDayKey(entry.at) === todayKey).length;
}

/**
 * 判定本轮是否需要发送升级分享领取请求（纯函数，**绝不遍历历史等级**）。
 * @returns {{action:"skip"|"claim", reason:string, level:number|null, fromLevel:number|null, nextState:object}}
 */
export function planLevelUpShareReward({
  state,
  observedLevel,
  enabled,
  nowMs = Date.now(),
  dailyLimit = LEVEL_UP_SHARE_DAILY_LIMIT,
} = {}) {
  const current = normalizeLevelUpShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  const nextState = { ...current, claims: [...current.claims] };
  const level = finitePositiveLevel(observedLevel);
  const observedAt = new Date(Number(nowMs)).toISOString();
  const skip = (reason) => ({ action: "skip", reason, level: null, fromLevel: null, nextState });

  if (level == null) return skip("invalid-level");

  const previousLevel = finitePositiveLevel(current.lastObservedLevel);
  if (previousLevel == null) {
    // 首次观察：只记录基线，不领取。避免「刚打开开关就把当前等级当升级补发」。
    nextState.lastObservedLevel = level;
    nextState.lastObservedAt = observedAt;
    nextState.updatedAt = observedAt;
    return skip("baseline-recorded");
  }
  if (level === previousLevel) {
    nextState.updatedAt = current.updatedAt;
    return skip("level-unchanged");
  }
  if (level < previousLevel) {
    // 等级回退（换号/重置等异常）：重置基线，不发请求。
    nextState.lastObservedLevel = level;
    nextState.lastObservedAt = observedAt;
    nextState.updatedAt = observedAt;
    return skip("level-decreased");
  }

  // 等级真的上涨：只处理「当前等级」这一份，跳级时也不补中间等级。
  nextState.lastObservedLevel = level;
  nextState.lastObservedAt = observedAt;
  nextState.lastLevelUp = {
    fromLevel: previousLevel,
    toLevel: level,
    at: observedAt,
    shared: current.lastLevelUp?.toLevel === level ? current.lastLevelUp.shared === true : false,
  };
  nextState.updatedAt = observedAt;
  const claim = { action: "claim", level, fromLevel: previousLevel, nextState };

  if (enabled !== true) return { ...claim, action: "skip", reason: "disabled" };
  // 防御：即使调用方没先做崩溃恢复，残留 pending 的等级也一律视为已尝试（绝不重发）。
  const pendingLevel = finitePositiveLevel(current.pending?.level);
  if (current.claims.some((entry) => entry.level === level) || pendingLevel === level) {
    return { ...claim, action: "skip", reason: "already-claimed-level" };
  }
  const claimsToday = countClaimsForDay(current, nowMs);
  if (claimsToday >= dailyLimit) return { ...claim, action: "skip", reason: "daily-limit-reached" };
  return claim;
}

/** 记录一次领取结果（成功/静默未发奖/业务失败都算一次「尝试」，占用当日次数上限）。 */
export function applyLevelUpShareClaimResult(state, {
  level,
  at = new Date().toISOString(),
  awarded = false,
  error = null,
} = {}) {
  const current = normalizeLevelUpShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  const normalizedLevel = finitePositiveLevel(level);
  if (normalizedLevel == null) return current;
  const claims = [
    ...current.claims,
    {
      level: normalizedLevel,
      at: String(at),
      awarded: awarded === true,
      error: error ? String(error).slice(0, 300) : null,
    },
  ].slice(-MAX_KEPT_CLAIMS);
  const lastLevelUp = current.lastLevelUp && current.lastLevelUp.toLevel === normalizedLevel
    ? { ...current.lastLevelUp, shared: true }
    : current.lastLevelUp;
  return {
    ...current,
    pending: null,
    claims,
    lastLevelUp,
    updatedAt: String(at),
  };
}

/** 阶段一（发请求前落盘）：登记 pending。只写「打算领哪一级」，不记 claims、不占当日次数。 */
export function beginLevelUpShareAttempt(state, {
  level,
  fromLevel = null,
  at = new Date().toISOString(),
} = {}) {
  const current = normalizeLevelUpShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  const normalizedLevel = finitePositiveLevel(level);
  if (normalizedLevel == null) return current;
  return {
    ...current,
    pending: {
      level: normalizedLevel,
      fromLevel: finitePositiveLevel(fromLevel),
      at: String(at),
    },
    updatedAt: String(at),
  };
}

/**
 * 崩溃恢复：pending 非 null 表示「发请求前已经落盘、但结果没来得及记录」。
 * 按用户硬要求（发过了就不要再发），一律当作已尝试：不重发、不计成功。
 * 若该等级已经记过 claims（重复恢复）只清 pending，不重复占当日次数。
 */
export function recoverLevelUpSharePending(state, { at = new Date().toISOString() } = {}) {
  const current = normalizeLevelUpShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  if (!current.pending) return { state: current, recovered: null };
  const recovered = { ...current.pending };
  const alreadyRecorded = current.claims.some((entry) => entry.level === recovered.level);
  const next = alreadyRecorded
    ? { ...current, pending: null, updatedAt: String(at) }
    : applyLevelUpShareClaimResult(current, {
      level: recovered.level,
      at,
      awarded: false,
      error: "pending-unresolved",
    });
  return { state: next, recovered };
}

/** 落盘 + 失败只告警（不抛）：调用方需要自己判断「是否允许继续发请求」。 */
function trySaveState({ fileSystem, statePath, state, warn = () => {} }) {
  if (!statePath) return true;
  try {
    saveLevelUpShareRewardState({ fileSystem, statePath, state });
    return true;
  } catch (error) {
    warn({
      step: "levelUpShareRewardStateWriteFailed",
      statePath,
      message: String(error?.message || error),
    });
    return false;
  }
}

export function summarizeLevelUpShareRewardState(state, {
  nowMs = Date.now(),
  dailyLimit = LEVEL_UP_SHARE_DAILY_LIMIT,
} = {}) {
  const current = normalizeLevelUpShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  const claimsToday = countClaimsForDay(current, nowMs);
  return {
    lastObservedLevel: current.lastObservedLevel,
    lastObservedAt: current.lastObservedAt,
    lastLevelUp: current.lastLevelUp,
    claimsToday,
    remainingToday: Math.max(0, dailyLimit - claimsToday),
    dailyLimit,
    lastClaim: current.claims[current.claims.length - 1] || null,
    pending: current.pending,
  };
}

/**
 * 事件驱动入口（dryrun 每轮同步后调用一次）：
 *   1) 读取持久化状态；2) 先做崩溃恢复（残留 pending 一律当已尝试）；3) 纯函数判定；
 *   4) 需要时**最多发 1 个** gs.usr.share；5) 请求前落盘 pending、请求后落盘结果（两阶段）。
 * 任何异常都被吞掉并只记日志，不阻塞自动化主循环（与本仓库 video-reward 接线一致）。
 *
 * @returns {Promise<{action:string, reason:string, level:number|null, awarded:boolean|null,
 *   reminder:string|null, responseKeys:string[]|null, statePath:string|null}>}
 */
export async function maybeClaimLevelUpShareReward({
  request,
  settings,
  observedLevel,
  profileId = null,
  statePath,
  settingsPath,
  nowMs = Date.now(),
  dailyLimit = LEVEL_UP_SHARE_DAILY_LIMIT,
  fileSystem = fs,
  log = () => {},
  warn = () => {},
} = {}) {
  const enabled = settings?.[LEVEL_UP_SHARE_SETTING_KEY] === true;
  const resolvedStatePath = resolveLevelUpShareRewardStatePath({ statePath, settingsPath, profileId });
  const { state: loadedState, corrupted } = loadLevelUpShareRewardState({
    fileSystem,
    statePath: resolvedStatePath,
    profileId,
  });
  if (corrupted) {
    warn({ step: "levelUpShareRewardStateInvalid", statePath: resolvedStatePath });
  }
  // 崩溃恢复优先于一切判定：pending 存在说明上次请求已经发出去过，绝不重发。
  const recoveredResult = recoverLevelUpSharePending(loadedState, {
    at: new Date(Number(nowMs)).toISOString(),
  });
  const state = recoveredResult.state;
  if (recoveredResult.recovered) {
    warn({
      step: "levelUpShareRewardPendingRecovered",
      level: recoveredResult.recovered.level,
      at: recoveredResult.recovered.at,
      action: "treated-as-claimed",
    });
    trySaveState({ fileSystem, statePath: resolvedStatePath, state, warn });
  }
  const plan = planLevelUpShareReward({ state, observedLevel, enabled, nowMs, dailyLimit });
  const stateChanged = plan.nextState.updatedAt !== state.updatedAt
    || plan.nextState.lastObservedLevel !== state.lastObservedLevel
    || plan.nextState.lastLevelUp !== state.lastLevelUp;
  let nextState = plan.nextState;
  const reminder = plan.nextState.lastLevelUp
    && plan.nextState.lastLevelUp.at === plan.nextState.updatedAt
    ? buildLevelUpShareRewardReminder(plan.nextState.lastLevelUp.toLevel)
    : null;

  if (plan.action !== "claim") {
    if (stateChanged && resolvedStatePath) {
      trySaveState({ fileSystem, statePath: resolvedStatePath, state: nextState, warn });
    }
    log({ step: "levelUpShareRewardSkip", reason: plan.reason, level: plan.level, observedLevel: plan.nextState.lastObservedLevel, enabled });
    return {
      action: "skip",
      reason: plan.reason,
      level: plan.level,
      awarded: null,
      reminder,
      responseKeys: null,
      statePath: resolvedStatePath,
    };
  }

  const args = buildLevelUpShareArgs(plan.level);
  // ── 阶段一：发请求前先把「打算领哪一级」写进 pending。
  // 请求中崩溃 → 下次启动只会把该等级记成「结果未知」，绝不重发。
  const attemptedAt = new Date(Number(nowMs)).toISOString();
  nextState = beginLevelUpShareAttempt(nextState, {
    level: plan.level,
    fromLevel: plan.fromLevel,
    at: attemptedAt,
  });
  // 落盘失败必须放弃本次请求：否则崩溃后无法保证不重发（宁可不领）。
  if (!trySaveState({ fileSystem, statePath: resolvedStatePath, state: nextState, warn })) {
    return {
      action: "skip",
      reason: "state-write-failed",
      level: plan.level,
      awarded: null,
      reminder,
      responseKeys: null,
      statePath: resolvedStatePath,
    };
  }
  log({
    step: "levelUpShareRewardClaimPlan",
    iface: LEVEL_UP_SHARE_IFACE,
    args,
    fromLevel: plan.fromLevel,
    toLevel: plan.level,
    reason: "level-increased",
  });
  let awarded = false;
  let error = null;
  let responseKeys = null;
  let awardResponseValue = null;
  try {
    const result = await request(LEVEL_UP_SHARE_IFACE, args, "level up share reward claim failed");
    const value = result?.value;
    responseKeys = value && typeof value === "object" && !Array.isArray(value)
      ? Object.keys(value).slice(0, 24)
      : null;
    awarded = isLevelUpShareRewardAwarded(value);
    if (awarded) awardResponseValue = value;
  } catch (requestError) {
    error = String(requestError?.message || requestError);
  }
  // ── 阶段二：记录结果并清空 pending。
  // 这里写盘失败也安全：磁盘上仍留着 pending，下次启动只会记「结果未知」，不会重发。
  nextState = applyLevelUpShareClaimResult(nextState, {
    level: plan.level,
    at: attemptedAt,
    awarded,
    error,
  });
  trySaveState({ fileSystem, statePath: resolvedStatePath, state: nextState, warn });
  if (error) {
    warn({ step: "levelUpShareRewardClaimFailed", shareId: args.shareId, ext: args.ext, level: plan.level, message: error });
  } else {
    log({
      step: "levelUpShareRewardClaim",
      shareId: args.shareId,
      ext: args.ext,
      level: plan.level,
      fromLevel: plan.fromLevel,
      ok: true,
      awarded,
      awardedText: awarded ? "真实发奖（响应含 $usrTot）" : "服务端已受理但未发奖（响应无 $usrTot，该等级可能已领过）",
      responseKeys,
    });
  }
  log({
    step: "levelUpShareRewardSummary",
    ...summarizeLevelUpShareRewardState(nextState, { nowMs, dailyLimit }),
  });
  return {
    action: "claim",
    reason: error ? "claim-failed" : awarded ? "claimed" : "accepted-without-award",
    level: plan.level,
    awarded,
    reminder,
    responseKeys,
    statePath: resolvedStatePath,
    ...(awarded === true ? { responseValue: awardResponseValue } : {}),
  };
}
