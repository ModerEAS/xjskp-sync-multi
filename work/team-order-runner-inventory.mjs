export function createTeamOrderInventory({ S, result, getBag, mergeSync, responseHasInventoryEvidence }) {
  function inventoryCount(flowerId) {
    if (flowerId == null) return null;
    const bag = getBag(S.currentSync);
    const value = Number(bag?.[flowerId] ?? bag?.[String(flowerId)]);
    return Number.isFinite(value) ? value : null;
  }

  function applyInventoryDelta(flowerId, delta) {
    if (flowerId == null || !Number.isFinite(delta) || delta === 0) {
      return false;
    }
    S.currentSync = mergeSync(S.currentSync, {
      $usrTot: {
        itemAddChg: {
          itemMap: { [flowerId]: delta },
        },
      },
    });
    result.syncValue = S.currentSync;
    return true;
  }

  function applyConfirmedSubmitInventoryFallback(before, responseValue) {
    const need = Number(before?.need);
    const priorCount = Number(before?.have);
    if (
      before?.flowerId == null
      || !Number.isFinite(need)
      || need <= 0
      || !Number.isFinite(priorCount)
      || responseHasInventoryEvidence(responseValue, before.flowerId)
    ) {
      return false;
    }
    const currentCount = inventoryCount(before.flowerId);
    if (currentCount !== priorCount) return false;
    return applyInventoryDelta(before.flowerId, -need);
  }

  function applyRejectedSubmitInventoryCeiling(before) {
    const need = Number(before?.need);
    const currentCount = inventoryCount(before?.flowerId);
    if (
      !Number.isFinite(need)
      || need <= 0
      || !Number.isFinite(currentCount)
    ) {
      return false;
    }
    const targetCount = Math.min(currentCount, Math.max(0, need - 1));
    return applyInventoryDelta(before.flowerId, targetCount - currentCount);
  }

  function isSubmitInventoryRejection(action, before, response) {
    if (action !== "submit" || Number(response?.errMsg?.code) !== 301) {
      return false;
    }
    const rejectedItemId = Number(response?.errMsg?.param?.iid);
    return !Number.isFinite(rejectedItemId)
      || rejectedItemId === Number(before?.flowerId);
  }

  return { inventoryCount, applyInventoryDelta, applyConfirmedSubmitInventoryFallback, applyRejectedSubmitInventoryCeiling, isSubmitInventoryRejection };
}
