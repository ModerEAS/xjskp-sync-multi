import { FLOWER_ART_FIRST_SHARE_ID, FLOWER_ART_FIRST_SHARE_DAILY_LIMIT, MAX_KEPT_ATTEMPTS, LEDGER_HOLDER_PATHS, finiteArtId, localDayKey, normalizeFlowerArtFirstShareRewardState } from "./flower-art-first-share-state.mjs";

/**
 * 从同步包提取花艺品账本。
 * - madeArtIds：flowerArtTot.flowerArt.makeList（已制作过的 artId）
 * - receivedArtIds：flowerArtTot.flowerArt.sRecvList（服务端「首次分享奖励已领」账本）
 * - known=false 表示同步包里没有 makeList ⇒ 无法判定候选 ⇒ 调用方必须不发请求。
 */
export function extractFlowerArtShareLedger(sync) {
  const empty = {
    known: false,
    receivedKnown: false,
    sourcePath: null,
    madeArtIds: new Set(),
    receivedArtIds: new Set(),
  };
  if (!sync || typeof sync !== "object") return empty;

  let holder = null;
  let sourcePath = null;
  for (const segments of LEDGER_HOLDER_PATHS) {
    let cursor = sync;
    let found = true;
    for (const segment of segments) {
      if (!cursor || typeof cursor !== "object" || !Object.hasOwn(cursor, segment)) {
        found = false;
        break;
      }
      cursor = cursor[segment];
    }
    if (found && cursor && typeof cursor === "object") {
      holder = cursor;
      sourcePath = segments.join(".") + ".makeList";
      break;
    }
  }
  if (!holder) return empty;
  if (!Object.hasOwn(holder, "makeList")) return empty;
  if (!Array.isArray(holder.makeList)) return empty;

  const madeArtIds = new Set();
  for (const entry of holder.makeList) {
    const artId = finiteArtId(entry);
    if (artId != null) madeArtIds.add(artId);
  }
  const receivedArtIds = new Set();
  // 客户端同口径：(e.flowerArtCtrl.d.sRecvList||[]) —— 缺失即空数组。
  const receivedKnown = Object.hasOwn(holder, "sRecvList") && Array.isArray(holder.sRecvList);
  if (receivedKnown) {
    for (const entry of holder.sRecvList) {
      const artId = finiteArtId(entry);
      if (artId != null) receivedArtIds.add(artId);
    }
  }
  return { known: true, receivedKnown, sourcePath, madeArtIds, receivedArtIds };
}

/** 已尝试过的 artId 集合（attempts + 崩溃残留 pending 都算）。 */
export function collectAttemptedArtIds(state) {
  const out = new Set();
  for (const entry of state?.attempts || []) {
    const artId = finiteArtId(entry?.artId);
    if (artId != null) out.add(artId);
  }
  const pendingArtId = finiteArtId(state?.pending?.artId);
  if (pendingArtId != null) out.add(pendingArtId);
  return out;
}

/**
 * 候选 = 已制作 − 服务端已领 − 本地已尝试。
 * 升序返回（artId 小的先领，行为稳定、便于测试与复盘）。
 */
export function collectFlowerArtFirstShareCandidates({ ledger, state } = {}) {
  if (!ledger?.known) return [];
  const attempted = collectAttemptedArtIds(state);
  const out = [];
  for (const rawArtId of ledger.madeArtIds) {
    // 防御：账本理论上已归一化，但调用方可能传入未经 extract 的集合。
    const artId = finiteArtId(rawArtId);
    if (artId == null) continue;
    if (ledger.receivedArtIds.has(artId)) continue;
    if (attempted.has(artId)) continue;
    out.push(artId);
  }
  return out.sort((a, b) => a - b);
}

/** 客户端 PC 端真实发送形态：shareId=6，ext={opType:1, id:artId}。 */
export function buildFlowerArtFirstShareArgs(artId) {
  if (typeof artId !== "number" || !Number.isSafeInteger(artId) || artId <= 0) {
    throw new TypeError("artId must be a positive integer");
  }
  return { shareId: FLOWER_ART_FIRST_SHARE_ID, ext: { opType: 1, id: artId } };
}

/** 服务端「真的发奖」判据：响应里带 $usrTot；只有 taskTot/shareTot 表示受理但不发。 */
export function isFlowerArtFirstShareRewardAwarded(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && Object.hasOwn(value, "$usrTot");
}

export function countAttemptsForDay(state, nowMs = Date.now()) {
  const todayKey = localDayKey(nowMs);
  if (!todayKey) return 0;
  return (state?.attempts || []).filter((entry) => localDayKey(entry.at) === todayKey).length;
}

/**
 * 判定本轮是否需要发送领取请求（纯函数）。
 * 顺序很重要：账本未知 > 设置关闭 > 无候选 > 当日上限。
 * @returns {{action:"skip"|"claim", reason:string, artId:number|null, candidates:number[], nextState:object}}
 */
export function planFlowerArtFirstShareReward({
  state,
  ledger,
  enabled,
  nowMs = Date.now(),
  dailyLimit = FLOWER_ART_FIRST_SHARE_DAILY_LIMIT,
} = {}) {
  const current = normalizeFlowerArtFirstShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  const nextState = { ...current, attempts: [...current.attempts] };
  const skip = (reason, candidates = []) => ({
    action: "skip",
    reason,
    artId: null,
    candidates,
    nextState,
  });

  if (!ledger?.known) return skip("ledger-unknown");
  const candidates = collectFlowerArtFirstShareCandidates({ ledger, state: current });
  if (enabled !== true) return skip("disabled", candidates);
  if (candidates.length === 0) return skip("no-candidate", candidates);
  const attemptsToday = countAttemptsForDay(current, nowMs);
  if (attemptsToday >= dailyLimit) return skip("daily-limit-reached", candidates);
  return { action: "claim", reason: "first-made-art", artId: candidates[0], candidates, nextState };
}

/** 阶段一（请求前落盘）：登记 pending，保证崩溃后不再重发。 */
export function beginFlowerArtFirstShareAttempt(state, { artId, at = new Date().toISOString() } = {}) {
  const current = normalizeFlowerArtFirstShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  const normalizedArtId = finiteArtId(artId);
  if (normalizedArtId == null) return current;
  return {
    ...current,
    pending: { artId: normalizedArtId, at: String(at) },
    updatedAt: String(at),
  };
}

/** 阶段二（请求后落盘）：记录结果并清空 pending。成功/静默未发奖/失败都算一次「尝试」。 */
export function applyFlowerArtFirstShareClaimResult(state, {
  artId,
  at = new Date().toISOString(),
  awarded = false,
  error = null,
} = {}) {
  const current = normalizeFlowerArtFirstShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  const normalizedArtId = finiteArtId(artId);
  if (normalizedArtId == null) return current;
  const attempts = [
    ...current.attempts,
    {
      artId: normalizedArtId,
      at: String(at),
      awarded: awarded === true,
      error: error ? String(error).slice(0, 300) : null,
    },
  ].slice(-MAX_KEPT_ATTEMPTS);
  return { ...current, pending: null, attempts, updatedAt: String(at) };
}

/**
 * 崩溃恢复：pending 非 null 表示「已发过请求但结果未知」。
 * 按用户硬要求（发过了就不要再发），一律当作已尝试：不重发、不计成功。
 */
export function recoverFlowerArtFirstSharePending(state, { at = new Date().toISOString() } = {}) {
  const current = normalizeFlowerArtFirstShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  if (!current.pending) return { state: current, recovered: null };
  const recovered = { ...current.pending };
  const next = applyFlowerArtFirstShareClaimResult(current, {
    artId: recovered.artId,
    at,
    awarded: false,
    error: "pending-unresolved",
  });
  return { state: next, recovered };
}

export function summarizeFlowerArtFirstShareRewardState(state, {
  nowMs = Date.now(),
  dailyLimit = FLOWER_ART_FIRST_SHARE_DAILY_LIMIT,
} = {}) {
  const current = normalizeFlowerArtFirstShareRewardState(state, {
    profileId: state?.profileId ?? null,
  });
  const attemptsToday = countAttemptsForDay(current, nowMs);
  return {
    attemptsToday,
    remainingToday: Math.max(0, dailyLimit - attemptsToday),
    dailyLimit,
    totalAttempts: current.attempts.length,
    awardedCount: current.attempts.filter((entry) => entry.awarded === true).length,
    pending: current.pending,
    lastAttempt: current.attempts[current.attempts.length - 1] || null,
  };
}
