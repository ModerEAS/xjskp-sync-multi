// r128：四类金币结算双倍门控的共享脱敏 skip 日志构造（纯函数、无模块状态）。
// 只输出固定字段；不读取/复制余额、账号、eTime 原文、错误原文、动作参数等任何其它内容。
export const DOUBLE_GOLD_SKIP_STEPS = Object.freeze({
  customer: "customerOrderDoubleGoldSkip",
  ordinaryResident: "ordinaryResidentOrderDoubleGoldSkip",
  palace: "palaceOrderDoubleGoldSkip",
  flowerRack: "flowerRackDoubleGoldSkip",
});

function finiteNonNegative(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : fallback;
}

export function buildDoubleGoldSkipLog(flow, options = {}) {
  const step = DOUBLE_GOLD_SKIP_STEPS[flow];
  if (!step) return null;
  const gate = options.gate;
  if (!gate || gate.ready === true) return null;
  const skippedCount = finiteNonNegative(options.skippedCount, 0);
  if (skippedCount <= 0) return null;
  const minRemainingMs = Number(gate.minRemainingMs);
  const log = {
    step,
    cycle: typeof options.cycle === "number" && Number.isFinite(options.cycle) ? options.cycle : null,
    reason: "double-gold-not-ready",
    gateActive: gate.active === true,
    remainingMs: finiteNonNegative(gate.remainingMs, 0),
    minRemainingMs: Number.isFinite(minRemainingMs) ? minRemainingMs : null,
    skippedCount,
  };
  const extra = options.extra && typeof options.extra === "object" ? options.extra : {};
  if (typeof extra.phase === "string" && extra.phase) log.phase = extra.phase;
  const waitingCount = Number(extra.waitingCount);
  if (Number.isFinite(waitingCount)) log.waitingCount = Math.max(0, Math.floor(waitingCount));
  return log;
}
