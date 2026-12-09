import {
  stableChallengeIdentityKey,
  TEAM_ORDER_LIMITS,
} from "./team-order-runner-support.mjs";

export function createTeamOrderSessionBase({ S, O, api, config, profileId, uid, monotonicMs, nowMs }) {
  function adoptChallengeSafety(candidateSync, candidateStoredOrder = null) {
    const identityKey = stableChallengeIdentityKey(
      candidateSync,
      candidateStoredOrder,
      { profileId, uid },
    );
    if (O.oneShotArchiveSession && O.challengeSafety) {
      S.safety = O.challengeSafety;
      return S.safety;
    }
    if (!identityKey) {
      if (O.challengeSafety) {
        S.safety = O.challengeSafety;
      } else {
        O.challengeSafety = S.safety;
      }
      return S.safety;
    }
    if (O.challengeSafety?.identityKey === identityKey) {
      S.safety = O.challengeSafety;
      return S.safety;
    }

    const nextSafety = S.safety.identityKey == null
      ? {
          ...S.safety,
          identityKey,
        }
      : api.createChallengeSafety(identityKey);
    O.challengeSafety = nextSafety;
    S.safety = nextSafety;
    return S.safety;
  }

  function deadlineState() {
    return {
      reason: null,
      remainingMs: Number.POSITIVE_INFINITY,
    };
  }

  function activeMutationDeadlineState() {
    if (S.safety.serverDeadlineMonotonicMs == null) {
      return deadlineState();
    }
    const remainingMs =
      S.safety.serverDeadlineMonotonicMs - monotonicMs();
    return {
      reason: remainingMs <= 0 ? "server-window-ended" : null,
      remainingMs: Math.max(0, remainingMs),
    };
  }

  function observeServerDeadline(summary) {
    if (summary?.startTimeMs == null) return;
    const durationMs = Math.max(0, Number(config?.durationSeconds) * 1_000);
    if (!Number.isFinite(durationMs) || durationMs <= 0) return;
    const remainingEpochMs =
      summary.startTimeMs
      + durationMs
      - TEAM_ORDER_LIMITS.safetyMarginMs
      - nowMs();
    const candidate =
      monotonicMs() + remainingEpochMs;
    S.safety.serverDeadlineMonotonicMs =
      S.safety.serverDeadlineMonotonicMs == null
        ? candidate
        : Math.min(S.safety.serverDeadlineMonotonicMs, candidate);
  }

  function applyServerDeadline(summary) {
    observeServerDeadline(summary);
    if (
      summary?.effectiveStatus === 2
      && S.safety.serverDeadlineMonotonicMs != null
      && monotonicMs() >= S.safety.serverDeadlineMonotonicMs
    ) {
      summary.effectiveStatus = 3;
      summary.expiredByServerTime = true;
      summary.remainingMs = 0;
    }
    return summary;
  }

  return { adoptChallengeSafety, deadlineState, activeMutationDeadlineState, observeServerDeadline, applyServerDeadline };
}
