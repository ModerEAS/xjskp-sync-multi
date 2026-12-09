export function createTeamOrderUiWaiter({ S, O, sleep, monotonicMs, uiTimings, externalStopReason, config, getOrder }) {
  async function waitForUi(milliseconds) {
    const waitMs = Math.max(0, Number(milliseconds) || 0);
    if (waitMs <= 0) return null;
    const stop = await externalStopReason();
    if (stop) return stop;
    await sleep(waitMs);
    return externalStopReason();
  }

  async function ensureDialogReady() {
    if (S.safety.dialogReadyWaited) return null;
    if (S.safety.refreshWindowStartedMs == null) {
      S.safety.refreshWindowStartedMs = monotonicMs();
      S.safety.refreshSuccessCount = 0;
    }
    const stop = await waitForUi(uiTimings.dialogReadyMs);
    if (!stop) {
      S.safety.dialogReadyWaited = true;
    }
    return stop;
  }

  async function waitForNextAction(after = null, action = null) {
    const isMaxCompletion = after?.effectiveStatus === 3
      && after?.orderNum === config.maxOrderNum;
    const waitMs = isMaxCompletion
      ? uiTimings.maxCompleteMs
      : O.officialActionLockHandled
        && ["submit", "refresh"].includes(action)
        ? 0
        : uiTimings.nextActionMs;
    return waitForUi(waitMs);
  }

  async function ensureRewardReady() {
    const rawOrderNum = getOrder(S.currentSync)?.orderNum;
    const numericOrderNum = Number(rawOrderNum);
    const rewardOrderNum = Number.isFinite(numericOrderNum)
      ? numericOrderNum
      : rawOrderNum ?? null;
    if (
      S.safety.rewardReadyWaited
      && S.safety.rewardReadyOrderNum === rewardOrderNum
    ) {
      return null;
    }
    const stop = await waitForUi(uiTimings.rewardReadyMs);
    if (!stop) {
      S.safety.rewardReadyWaited = true;
      S.safety.rewardReadyOrderNum = rewardOrderNum;
    }
    return stop;
  }

  return { waitForUi, ensureDialogReady, waitForNextAction, ensureRewardReady };
}
