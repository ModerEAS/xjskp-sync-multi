// 订单动作的**权威刷新与提交校验**：把「请求前后同步包指纹」比对做完再决定要不要落账。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 4 批），逻辑零改动。
// 为什么和「经验保护」同批：`createAutomationAccountCommandGateway` 依赖
//   `validateResidentOrderAfterAuthorityRefresh`；不一起搬就得反过来 import dryrun，循环依赖。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import { requestSync } from "./game-protocol-gateway.mjs";
import { getAutoSubmitOrderActions, summarizeOrderFlowerStatus } from "./order-state.mjs";

export async function requestResidentOrderAction(
  ws,
  gsToken,
  action,
  errorPrefix = `${action?.iface || "resident order"} failed`,
) {
  return requestSync(
    ws,
    gsToken,
    action.iface,
    action.args || {},
    errorPrefix,
    {
      requestContext: {
        teamTriggerDecision: action.teamTriggerDecision || null,
        residentBoardTotalBefore: action.residentBoardTotalBefore ?? null,
        residentBoardTotalAfter: action.residentBoardTotalAfter ?? null,
        specialOrderExpectation: action.specialOrderExpectation || null,
        ordinaryOrderExpectation: action.ordinaryOrderExpectation || null,
        videoOrderExpectation: action.videoOrderExpectation || null,
      },
    },
  );
}

export function specialOrderAuthorityIdentity(order) {
  if (!order?.exists || order.stateKnown !== true || order.canFinish !== true
    || order.isVideo || !Array.isArray(order.requirements) || !order.requirements.length) {
    return null;
  }
  const finishCnt = Number(order.finishCnt);
  const cTimeMs = parseTimeMs(order.cTime);
  const cdTimeMs = parseTimeMs(order.cdTime);
  if (!Number.isSafeInteger(finishCnt) || finishCnt < 0 || cTimeMs <= 0 || cdTimeMs <= 0) {
    return null;
  }
  return JSON.stringify({
    requirements: order.requirements
      .map((item) => [item.itemId, item.need])
      .sort((left, right) => Number(left[0]) - Number(right[0]) || Number(left[1]) - Number(right[1])),
    npcId: order.npcId ?? null,
    dialogId: order.dialogId ?? null,
    finishCnt,
    isVideo: order.isVideo === true ? 1 : 0,
    cTime: order.cTime,
    cdTime: order.cdTime,
  });
}

export function ordinaryResidentOrderAuthorityIdentity(order) {
  if (!order?.exists || order.stateKnown !== true || order.canFinish !== true
    || order.isVideo || !Number.isSafeInteger(Number(order.boxId))) return null;
  const finishCnt = Number(order.finishCnt ?? 0);
  const cTimeMs = parseTimeMs(order.cTime);
  const cdTimeMs = parseTimeMs(order.cdTime);
  if (!Number.isSafeInteger(finishCnt) || finishCnt < 0 || cTimeMs <= 0 || cdTimeMs <= 0) {
    return null;
  }
  return JSON.stringify({
    boxId: Number(order.boxId),
    requirements: (order.requirements || [])
      .map((item) => [item.itemId, item.need])
      .sort((left, right) => Number(left[0]) - Number(right[0]) || Number(left[1]) - Number(right[1])),
    finishCnt,
    isVideo: order.isVideo === true ? 1 : 0,
    cTime: order.cTime,
    cdTime: order.cdTime,
  });
}

export function resolveResidentOrderValidationCapability(requestContext = {}) {
  // requestResidentOrderAction carries the plan-time release evidence on the
  // request context: teamTriggerDecision is populated for every authorized
  // 49/99 crossing by getAutoSubmitOrderActions and re-validated by the
  // preflight plan before the send. The final authority re-summarize must use
  // that same released protection state; without it a still-unchanged order is
  // re-reported as stopped (resident-board-stop) and the send is rejected.
  const decision = requestContext?.teamTriggerDecision;
  if (decision && decision.blocked === false) {
    return {
      ready: true,
      teamOrderTriggerProtectionEnabled: false,
      requiresExperienceTriggerDecision: true,
      source: "authorized-crossing-decision",
      reason: decision.reason ?? null,
      reservationId: decision.teamOrderReservationId ?? null,
    };
  }
  return null;
}

export function validateResidentOrderAfterAuthorityRefresh({
  iface,
  arg,
  syncValue,
  requestContext,
} = {}) {
  const expected = requestContext?.specialOrderExpectation;
  const ordinaryExpected = requestContext?.ordinaryOrderExpectation;
  const videoExpected = requestContext?.videoOrderExpectation;
  if (!expected && !ordinaryExpected && !videoExpected) return { ok: true };
  if (videoExpected) {
    // 视频单在权威快照里必须仍然是同一张 isVideo 订单，且 shareId 对应，
    // 防止把已经完成/已刷新的订单再领一次。
    if (iface !== "gs.usr.share") {
      return { ok: false, reason: "video-order-expectation-invalid" };
    }
    const status = summarizeOrderFlowerStatus(syncValue, {
      nowMs: videoExpected.nowMs ?? Date.now(),
    });
    const actual = videoExpected.kind === "ordinary"
      ? status?.ordinary?.orders?.find(
        (order) => Number(order.boxId) === Number(videoExpected.boxId),
      )
      : status?.[videoExpected.kind];
    if (
      !actual
      || actual.isVideo !== true
      || actual.videoClaimable !== true
      || Number(actual.videoShareId) !== Number(videoExpected.shareId)
    ) {
      return {
        ok: false,
        reason: "video-order-final-authority-unproven",
        kind: videoExpected.kind,
        status: actual?.status ?? "missing",
      };
    }
    return { ok: true };
  }
  if (ordinaryExpected) {
    if (iface !== "gs.orderFlower.finishOrder" || Number(arg?.boxId) !== ordinaryExpected.boxId) {
      return { ok: false, reason: "ordinary-resident-order-expectation-invalid" };
    }
    const status = summarizeOrderFlowerStatus(syncValue, {
      nowMs: ordinaryExpected.nowMs ?? Date.now(),
    });
    const actual = status?.ordinary?.orders?.find((order) => Number(order.boxId) === ordinaryExpected.boxId);
    const identity = ordinaryResidentOrderAuthorityIdentity(actual);
    return identity === ordinaryExpected.identity
      ? { ok: true }
      : { ok: false, reason: "ordinary-resident-order-final-authority-unproven" };
  }
  if (!expected.kind || !expected.identity || iface !== expected.iface) {
    return { ok: false, reason: "resident-order-expectation-invalid" };
  }
  // The final authority re-summarize must use the same team-order capability
  // as the submit plan. Without it, an authorized 49/99 crossing reverts to
  // default protection and the still-unchanged order is reported as stopped
  // (resident-board-stop), so the send is rejected before it starts.
  const validationCapability = resolveResidentOrderValidationCapability(requestContext);
  const status = summarizeOrderFlowerStatus(syncValue, {
    nowMs: expected.nowMs ?? Date.now(),
    ...(validationCapability
      ? { teamOrderCapability: validationCapability }
      : {}),
  });
  const actual = status?.[expected.kind];
  const identity = specialOrderAuthorityIdentity(actual);
  if (!identity) {
    return {
      ok: false,
      reason: "resident-order-final-authority-unproven",
      kind: expected.kind,
      status: actual?.status ?? "missing",
      stateReason: actual?.stateReason ?? null,
    };
  }
  if (identity !== expected.identity) {
    return {
      ok: false,
      reason: "resident-order-final-task-identity-changed",
      kind: expected.kind,
      status: actual?.status ?? null,
    };
  }
  return { ok: true };
}

export function parseTimeMs(value) {
  if (value == null || value === "") return 0;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return 0;
    return value < 10_000_000_000 ? value * 1000 : value;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}
