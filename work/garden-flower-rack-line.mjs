// 花架线：收成熟金币、自动选目标花艺、制作、上架。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 6 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import { readProfileAutomationSettings } from "./automation-settings-normalize.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import {
  applyLocalItemDeltasForUnchanged,
  parseItemShortageError,
  setLocalItemCount,
} from "./garden-item-utils.mjs";
import { summarizeFlowerRackStatus } from "./flower-rack-state.mjs";
import { buildDoubleGoldSkipLog } from "./double-gold-gate-log.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export function flowerRackActionLocalDeltas(action) {
  if (action.type === "makeFlowerArt") {
    const num = Number(action.num || action.args?.num || 0);
    if (!num) return [];
    return (action.args?.flowersIds || []).map((itemId) => ({ itemId, delta: -num }));
  }

  if (action.type === "sell") {
    const num = Number(action.num || action.args?.num || 0);
    const itemId = action.artId || action.args?.iid;
    return itemId && num ? [{ itemId, delta: -num }] : [];
  }

  return [];
}

export async function autoHandleFlowerRack(ws, gsToken, syncValue, cycle, options = {}) {
  if (process.env.AUTO_HANDLE_FLOWER_RACK === "0") {
    console.log(JSON.stringify({ step: "flowerRackHandleSkip", reason: "disabled" }));
    return { syncValue, actionCount: 0, actions: [], receivedCount: 0, makeActionCount: 0, madeCount: 0, shelvedCount: 0, failedCount: 0 };
  }

  // 显式传入本轮设置：花架模块自己会读原始 JSON，这里透传只是让状态文档与日志
  // 反映「这一轮用的是哪份设置」，不改变判定（关闭时行为与旧版本一致）。
  const status = summarizeFlowerRackStatus(syncValue, {
    settings: readProfileAutomationSettings(),
  });
  console.log(JSON.stringify({
    step: "flowerRackActionPlan",
    cycle,
    rule: "recvSellMoney only while double gold is active with remaining > one minute; while waiting still craft up to the target shortfall and shelf into really empty racks; double gold or ad-free card only changes the amount settled at recv time",
    doubleGoldGate: status.doubleGoldGate,
    targetArt: status.targetArt,
    collectableCount: status.collectableCount,
    emptyCount: status.emptyCount,
    sellingCount: status.sellingCount,
    sellPlanCount: status.sellPlanCount,
    actionCount: status.actionCount,
    reasonText: status.reasonText,
    actions: status.actions.map((action) => ({
      type: action.type,
      iface: action.iface,
      args: action.args,
      outcomeText: action.outcomeText,
    })),
  }, null, 2));

  const doubleGoldSkip = buildDoubleGoldSkipLog("flowerRack", {
    cycle,
    gate: status.doubleGoldGate,
    skippedCount: status.blockedCollectableCount || 0,
  });
  if (doubleGoldSkip) console.log(JSON.stringify(doubleGoldSkip));

  const plannedActions = status.actions;
  if (!plannedActions.length) {
    return { syncValue, actionCount: 0, actions: [], receivedCount: 0, makeActionCount: 0, madeCount: 0, shelvedCount: 0, failedCount: 0, status };
  }

  let next = syncValue;
  const actions = [];
  const failedCollectRackIds = new Set();
  const shortageItemIds = new Set();
  let makeFlowerArtFailed = false;
  let makeFlowerArtPendingSync = false;
  let receivedCount = 0;
  let makeActionCount = 0;
  let madeCount = 0;
  let shelvedCount = 0;
  let failedCount = 0;

  for (const action of plannedActions) {
    const actionArtId = Number(action.artId || action.args?.iid || 0);
    if (action.type === "sell" && makeFlowerArtPendingSync) {
      const skipped = {
        ...action,
        outcome: "skipped",
        outcomeText: "等待花艺库存同步，跳过本轮上架",
      };
      actions.push(skipped);
      console.log(JSON.stringify({
        step: "flowerRackActionStepSkipped",
        cycle,
        rackId: action.rackId,
        type: action.type,
        iface: action.iface,
        itemId: actionArtId || null,
        reason: "waiting-flower-rack-art-sync",
        reasonText: skipped.outcomeText,
      }));
      continue;
    }

    if (action.type === "sell" && actionArtId && shortageItemIds.has(actionArtId)) {
      const skipped = {
        ...action,
        outcome: "skipped",
        outcomeText: "服务端判定花艺库存不足，跳过本轮上架",
      };
      actions.push(skipped);
      console.log(JSON.stringify({
        step: "flowerRackActionStepSkipped",
        cycle,
        rackId: action.rackId,
        type: action.type,
        iface: action.iface,
        itemId: actionArtId,
        reason: "item-shortage",
        reasonText: skipped.outcomeText,
      }));
      continue;
    }

    if (action.type === "sell" && makeFlowerArtFailed) {
      const skipped = {
        ...action,
        outcome: "skipped",
        outcomeText: "制作花艺失败，跳过上架",
      };
      actions.push(skipped);
      console.log(JSON.stringify({
        step: "flowerRackActionStepSkipped",
        cycle,
        rackId: action.rackId,
        type: action.type,
        iface: action.iface,
        reason: skipped.outcomeText,
      }));
      continue;
    }

    if (action.type === "sell" && failedCollectRackIds.has(action.rackId)) {
      const skipped = {
        ...action,
        outcome: "skipped",
        outcomeText: "收金币失败，跳过该花架上架",
      };
      actions.push(skipped);
      console.log(JSON.stringify({
        step: "flowerRackActionStepSkipped",
        cycle,
        rackId: action.rackId,
        type: action.type,
        iface: action.iface,
        reason: skipped.outcomeText,
      }));
      continue;
    }

    try {
      const beforeActionSync = next;
      const rsp = await requestSync(ws, gsToken, action.iface, action.args, "Flower rack action failed");
      next = rsp.value ? mergeLandSync(next, rsp.value) : next;
      next = applyLocalItemDeltasForUnchanged(beforeActionSync, next, flowerRackActionLocalDeltas(action));
      const recorded = {
        ...action,
        outcome: "done",
        dsName: rsp.dsName,
        err: null,
      };
      actions.push(recorded);
      if (action.type === "recvSellMoney") receivedCount += 1;
      if (action.type === "makeFlowerArt") {
        makeActionCount += 1;
        madeCount += Number(action.num || action.args?.num || 0);
        makeFlowerArtPendingSync = true;
        console.log(JSON.stringify({
          step: "flowerRackArtSyncPending",
          cycle,
          artId: action.artId || action.args?.iid || null,
          expectedCount: Number(action.num || action.args?.num || 0),
          reason: "make-flower-art-await-server-sync",
        }));
      }
      if (action.type === "sell") {
        shelvedCount += action.args?.sellMap
          ? Object.keys(action.args.sellMap).length
          : 1;
      }
      console.log(JSON.stringify({
        step: "flowerRackActionStepDone",
        cycle,
        rackId: action.rackId,
        type: action.type,
        iface: action.iface,
        args: action.args,
        outcomeText: action.outcomeText,
        dsName: rsp.dsName,
        err: null,
      }));
    } catch (err) {
      failedCount += 1;
      const shortage = parseItemShortageError(err);
      if (shortage) {
        next = setLocalItemCount(next, shortage.itemId, 0);
        shortageItemIds.add(shortage.itemId);
      }
      if (action.type === "recvSellMoney") failedCollectRackIds.add(action.rackId);
      if (action.type === "makeFlowerArt") makeFlowerArtFailed = true;
      const failed = {
        ...action,
        outcome: "failed",
        outcomeText: "处理失败",
        error: err.message,
        ...(shortage ? { code: shortage.code, itemId: shortage.itemId } : {}),
      };
      actions.push(failed);
      console.log(JSON.stringify({
        step: "flowerRackActionStepFailed",
        cycle,
        rackId: action.rackId,
        type: action.type,
        iface: action.iface,
        args: action.args,
        message: err.message,
        code: shortage?.code ?? null,
        itemId: shortage?.itemId ?? null,
        shortageRecovered: Boolean(shortage),
        err: shortage?.payload ?? null,
      }));
    }
  }

  const nextStatus = summarizeFlowerRackStatus(next);
  return {
    syncValue: next,
    actionCount: receivedCount + makeActionCount + shelvedCount,
    actions,
    receivedCount,
    makeActionCount,
    madeCount,
    shelvedCount,
    failedCount,
    status: nextStatus,
  };
}
