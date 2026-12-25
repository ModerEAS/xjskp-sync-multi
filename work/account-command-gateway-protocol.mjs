// 账号命令网关的协议常量与花订单追踪摘要：不含任何网关实例状态。
export const TRANSPORT_REQUEST_STATE = Symbol("xjskp.transport-request-state");
// 标在“自己在真正调用底层发送前才置 started”的 transport 包装上（如 createStopGuardedWs）。
// 网关 privateTransport 见到该标记时不得提前置 started：停止预检失败必须保持 not-sent，
// 否则发前取消会被结算管线误判为“已发、结果未知”。
export const TRANSPORT_MARKS_REQUEST_START = Symbol("xjskp.transport-marks-request-start");
export const DEFAULT_TEAM_ORDER_ACTION_LOCK_MS = 300;
export const TEAM_ORDER_ACTION_LOCK_IFACES = new Set([
  "gs.orderTeam.submitOrder",
  "gs.orderTeam.refreshOrder",
]);
// Once the team-order flow has started, experience prediction must never
// interrupt its protocol. The trigger decision is made before admission;
// these requests must be allowed to finish, including reward collection.
export const UNINTERRUPTIBLE_TEAM_ORDER_IFACES = new Set([
  "gs.orderTeam.takeOrder",
  "gs.orderTeam.takeStoredOrder",
  "gs.orderTeam.submitOrder",
  "gs.orderTeam.refreshOrder",
  "gs.orderTeam.recvRwd",
  "gs.orderTeam.storeOrder",
]);
export const FLOWER_ORDER_TRACE_FIELDS = ["finishCnt", "cTime", "isVideo"];

function isTraceRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function summarizeFlowerOrderTraceValue(value) {
  if (value == null || ["string", "number", "boolean"].includes(typeof value)) {
    return value;
  }
  return `[${typeof value}]`;
}

function summarizeFlowerOrderTraceSlot(orderFlower, slotName) {
  const slot = isTraceRecord(orderFlower) && Object.hasOwn(orderFlower, slotName)
    ? orderFlower[slotName]
    : null;
  if (!isTraceRecord(slot)) {
    return { present: false, missing: FLOWER_ORDER_TRACE_FIELDS };
  }
  const missing = FLOWER_ORDER_TRACE_FIELDS.filter((field) => !Object.hasOwn(slot, field));
  return {
    present: true,
    ...(Object.hasOwn(slot, "finishCnt")
      ? { finishCnt: summarizeFlowerOrderTraceValue(slot.finishCnt) }
      : {}),
    ...(Object.hasOwn(slot, "cTime")
      ? { cTime: summarizeFlowerOrderTraceValue(slot.cTime) }
      : {}),
    ...(Object.hasOwn(slot, "isVideo")
      ? { isVideo: summarizeFlowerOrderTraceValue(slot.isVideo) }
      : {}),
    missing,
  };
}

export function summarizeFlowerOrderTrace(syncValue) {
  const orderFlowerTot = isTraceRecord(syncValue) && isTraceRecord(syncValue.orderFlowerTot)
    ? syncValue.orderFlowerTot
    : null;
  const orderFlower = orderFlowerTot && Object.hasOwn(orderFlowerTot, "orderFlower")
    ? orderFlowerTot.orderFlower
    : null;
  return {
    present: isTraceRecord(orderFlower),
    satin: summarizeFlowerOrderTraceSlot(orderFlower, "orderSatin"),
    decorate: summarizeFlowerOrderTraceSlot(orderFlower, "orderDecorate"),
  };
}

export function responseExplicitlyIncludesFlowerOrder(value) {
  return isTraceRecord(value)
    && isTraceRecord(value.orderFlowerTot)
    && Object.hasOwn(value.orderFlowerTot, "orderFlower");
}

export function flowerOrderTraceChanged(before, after) {
  return JSON.stringify(before) !== JSON.stringify(after);
}

export function emitFlowerOrderTrace(emit, entry) {
  try {
    emit?.(entry);
  } catch {
    // Diagnostics must not alter account-command flow.
  }
  try {
    console.log(JSON.stringify(entry));
  } catch {
    // Diagnostics must not alter account-command flow.
  }
}
