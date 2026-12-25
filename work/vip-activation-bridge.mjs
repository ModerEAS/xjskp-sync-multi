// VIP 激活桥（MVP）：只在月花自动规划到达 vip-activation-window 时，自动领取一个已达标未领的 1008 宝箱。
//
// 约束：
//   - 只认 snapshotFresh===true 的新登录完整快照；包装器先过验证期显式开关 MONTH_FLOWER_AUTO_ENABLED=1。
//   - 先重新过 planMonthFlowerAuto 阶段（VIP 明确未激活、now ∈ [endTime-4h, endTime-30m]）与
//     现有 roadgrow-box / roadgrow-box60 纯规划硬门（含 vip-flower-timing、1008 配置/资格/probe）；
//   - 真正发送复用现有 runRoadGrowBoxOnlyClaim / runRoadGrowBox60OnlyClaim，绝不绕过其独立 .box/.box60 账本与
//     pending→in-flight→confirmed；每箱一次，已领/无资格只等待，不改道。
//   - 同一 windowEndMs 只允许一次激活尝试：先把尝试写共享月花账本 vipActivation（既有锁、读改写，保留 autoPlan/claims），
//     再调用 gate；失败/未知/state-blocked 不重试；下一换档窗口才重新允许。
//   - 领取后不在同一旧快照买当期：返回 awaiting-fresh-vip-verification；需下一次新登录快照 vipActive=true，
//     才由既有 runMonthFlowerAutoCycle 的 buy-current 购买。本模块无模块级可变状态。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  MONTH_FLOWER_DEFAULT_MAX_PRICE,
  acquireMonthFlowerGateLock,
  createEmptyMonthFlowerState,
  readMonthFlowerState,
} from "./month-flower-gate.mjs";
import { planMonthFlowerAuto } from "./month-flower-auto-plan.mjs";
import { isMonthFlowerAutoEnabled } from "./month-flower-auto.mjs";
import {
  planRoadGrowBoxClaim,
  readRoadGrowBoxState,
  runRoadGrowBoxOnlyClaim,
} from "./roadgrow-box-gate.mjs";
import {
  planRoadGrowBox60Claim,
  readRoadGrowBox60State,
  runRoadGrowBox60OnlyClaim,
} from "./roadgrow-box60-gate.mjs";
import { loadRoadGrowScanConfig } from "./roadgrow-scan.mjs";

export const VIP_ACTIVATION_BRIDGE_VERSION = 1;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 纯规划：判断此刻是否应由自动流程领取 25/60 分 1008 宝箱激活 VIP；不读写文件、不发请求。 */
export function planVipActivationBridge({
  syncValue,
  nowMs,
  config,
  snapshotFresh = false,
  monthFlowerState = null,
  box1HasProbe = false,
  box60HasProbe = false,
  maxPriceYuanbao = MONTH_FLOWER_DEFAULT_MAX_PRICE,
} = {}) {
  const plan = {
    version: VIP_ACTIVATION_BRIDGE_VERSION,
    phase: "blocked",
    action: "none",
    target: null,
    boxIndex: null,
    boxKind: null,
    monthFlowerPhase: null,
    flowerId: null,
    endAtMs: null,
    windowStartMs: null,
    windowEndMs: null,
    snapshotFresh: snapshotFresh === true,
    observedAtMs: typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : null,
    previousAttemptPhase: null,
    reasons: [],
  };
  if (snapshotFresh !== true) {
    plan.phase = "waiting-fresh-sync";
    plan.reasons = ["fresh-login-snapshot-required"];
    return plan;
  }
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs <= 0) {
    plan.reasons = ["now-invalid"];
    return plan;
  }
  if (isPlainObject(monthFlowerState) && monthFlowerState.vipActivation != null
    && !isPlainObject(monthFlowerState.vipActivation)) {
    plan.phase = "state-blocked";
    plan.reasons = ["vip-activation-state-invalid"];
    return plan;
  }
  const auto = planMonthFlowerAuto({
    syncValue, nowMs, state: monthFlowerState, snapshotFresh: true, maxPriceYuanbao,
  });
  plan.monthFlowerPhase = auto.phase;
  plan.flowerId = auto.flowerId;
  plan.endAtMs = auto.endAtMs;
  plan.windowStartMs = auto.windowStartMs;
  plan.windowEndMs = auto.windowEndMs;
  if (auto.phase !== "vip-activation-window") {
    plan.phase = auto.phase === "waiting-fresh-sync" || auto.phase === "state-blocked"
      ? auto.phase
      : "not-needed";
    plan.reasons = [...auto.reasons];
    return plan;
  }
  if (!Number.isFinite(plan.windowEndMs) || plan.windowEndMs <= 0) {
    plan.reasons = ["vip-activation-window-unknown"];
    return plan;
  }
  const existingAttempt = monthFlowerState?.vipActivation;
  if (existingAttempt != null) {
    if (!isPlainObject(existingAttempt) || !Number.isFinite(existingAttempt.windowEndMs)) {
      plan.phase = "state-blocked";
      plan.reasons = ["vip-activation-state-invalid"];
      return plan;
    }
    if (existingAttempt.windowEndMs === plan.windowEndMs) {
      plan.phase = "already-attempted-this-window";
      plan.previousAttemptPhase = typeof existingAttempt.phase === "string" ? existingAttempt.phase : null;
      plan.reasons = ["vip-activation-already-attempted"];
      return plan;
    }
  }
  if (!isPlainObject(config) || config.available !== true) {
    plan.phase = "no-eligible-vip-box";
    plan.reasons = ["box-config-unavailable"];
    return plan;
  }
  const box25 = planRoadGrowBoxClaim(syncValue, config, nowMs);
  const box60 = planRoadGrowBox60Claim(syncValue, config, nowMs);
  const box25Eligible = box25.action === "recvBox" && box25.phase === "eligible";
  const box60Eligible = box60.action === "recvBox" && box60.phase === "eligible";
  if (box25Eligible && box1HasProbe !== true) {
    plan.phase = "ready-to-claim";
    plan.action = "recvBox";
    plan.target = "vip-box-25";
    plan.boxIndex = 1;
    plan.boxKind = "box25";
    return plan;
  }
  if (box60Eligible && box60HasProbe !== true) {
    plan.phase = "ready-to-claim";
    plan.action = "recvBox";
    plan.target = "vip-box-60";
    plan.boxIndex = 2;
    plan.boxKind = "box60";
    return plan;
  }
  plan.phase = "no-eligible-vip-box";
  const reasons = [];
  for (const reason of [...box25.reasons, ...box60.reasons]) {
    if (typeof reason === "string" && !reasons.includes(reason)) reasons.push(reason);
  }
  if (box25Eligible && box1HasProbe === true) reasons.push("prior-box25-probe");
  if (box60Eligible && box60HasProbe === true) reasons.push("prior-box60-probe");
  plan.reasons = reasons.length > 0 ? reasons : ["no-eligible-vip-box"];
  return plan;
}

function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = filePath + "." + process.pid + "." + Date.now() + "." + crypto.randomBytes(6).toString("hex") + ".tmp";
  let fd = null;
  try {
    fd = fs.openSync(temporaryPath, "w");
    fs.writeFileSync(fd, JSON.stringify(value, null, 2) + "\n", "utf8");
    try { fs.fsyncSync(fd); } catch {}
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(temporaryPath, filePath);
  } finally {
    if (fd != null) { try { fs.closeSync(fd); } catch {} }
    try { fs.rmSync(temporaryPath, { force: true }); } catch {}
  }
}

/** 读改写共享月花账本：只用既有锁，保留 claims/autoPlan/其它字段，只替换 vipActivation。 */
function writeVipActivationRecord({ monthFlowerStatePath, profileId, record, nowMs, lockHeld = false }) {
  const lock = lockHeld ? { ok: true, release() {} } : acquireMonthFlowerGateLock(monthFlowerStatePath);
  if (!lock.ok) return { ok: false, reason: lock.reason };
  try {
    const loaded = readMonthFlowerState(monthFlowerStatePath);
    if (!loaded.ok) return { ok: false, reason: loaded.error || "state-invalid" };
    const state = loaded.exists ? loaded.state : createEmptyMonthFlowerState(profileId);
    state.vipActivation = {
      version: VIP_ACTIVATION_BRIDGE_VERSION,
      windowEndMs: record.windowEndMs,
      flowerId: record.flowerId,
      boxIndex: record.boxIndex,
      boxKind: record.boxKind,
      phase: record.phase,
      requestAttempted: record.requestAttempted === true,
      attemptAtMs: record.attemptAtMs,
      outcomeReasons: Array.isArray(record.outcomeReasons)
        ? record.outcomeReasons.filter((reason) => typeof reason === "string").slice(0, 20)
        : [],
    };
    state.updatedAt = new Date(nowMs).toISOString();
    atomicWriteJson(monthFlowerStatePath, state);
    return { ok: true, reason: null };
  } catch {
    return { ok: false, reason: "state-write-failed" };
  } finally {
    lock.release();
  }
}

/** 激活桥包装器：先写尝试记录，再调用对应现有宝箱 runner；失败/未知/等待均只落尝试不重试。 */
async function runVipActivationBridgeLocked({
  syncValue,
  snapshotFresh = false,
  nowMs = Date.now(),
  request,
  config,
  profileId = null,
  monthFlowerStatePath = null,
  boxStatePath = null,
  box60StatePath = null,
  env = process.env,
  maxPriceYuanbao = MONTH_FLOWER_DEFAULT_MAX_PRICE,
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString();
  if (!isMonthFlowerAutoEnabled(env)) {
    return {
      step: "vipActivationBridge", phase: "verification-gate-closed", action: "none",
      requestAttempted: false, reasons: ["explicit-verification-switch-required"], at,
    };
  }
  if (!monthFlowerStatePath || !boxStatePath || !box60StatePath) {
    return {
      step: "vipActivationBridge", phase: "state-blocked", action: "none",
      requestAttempted: false, reasons: ["state-path-unavailable"], at,
    };
  }
  const loadedMonth = readMonthFlowerState(monthFlowerStatePath);
  if (!loadedMonth.ok) {
    return {
      step: "vipActivationBridge", phase: "state-blocked", action: "none",
      requestAttempted: false, reasons: [loadedMonth.error || "state-invalid"], at,
    };
  }
  const loadedBox = readRoadGrowBoxState(boxStatePath);
  if (!loadedBox.ok) {
    return {
      step: "vipActivationBridge", phase: "state-blocked", action: "none",
      requestAttempted: false, reasons: [loadedBox.error || "box-state-invalid"], at,
    };
  }
  const loadedBox60 = readRoadGrowBox60State(box60StatePath);
  if (!loadedBox60.ok) {
    return {
      step: "vipActivationBridge", phase: "state-blocked", action: "none",
      requestAttempted: false, reasons: [loadedBox60.error || "box60-state-invalid"], at,
    };
  }
  const resolvedConfig = config === undefined ? loadRoadGrowScanConfig() : config;
  const plan = planVipActivationBridge({
    syncValue, nowMs, config: resolvedConfig, snapshotFresh,
    monthFlowerState: loadedMonth.exists ? loadedMonth.state : null,
    box1HasProbe: Boolean(loadedBox.state?.probe),
    box60HasProbe: Boolean(loadedBox60.state?.probe),
    maxPriceYuanbao,
  });
  if (plan.action !== "recvBox") {
    return { ...plan, step: "vipActivationBridge", requestAttempted: false, at };
  }
  if (typeof request !== "function") {
    return { ...plan, phase: "blocked", action: "none", reasons: ["request-unavailable"], step: "vipActivationBridge", requestAttempted: false, at };
  }
  const attemptRecord = {
    windowEndMs: plan.windowEndMs,
    flowerId: plan.flowerId,
    boxIndex: plan.boxIndex,
    boxKind: plan.boxKind,
    phase: "attempting",
    requestAttempted: false,
    attemptAtMs: nowMs,
    outcomeReasons: [],
  };
  const prewrite = writeVipActivationRecord({
    monthFlowerStatePath, profileId, record: attemptRecord, nowMs, lockHeld: true,
  });
  if (!prewrite.ok) {
    return { ...plan, phase: "state-blocked", action: "none", reasons: ["activation-ledger-write-failed", prewrite.reason], step: "vipActivationBridge", requestAttempted: false, at };
  }
  const runnerArgs = { syncValue, request, profileId, nowMs, config: resolvedConfig, log };
  const outcome = plan.boxIndex === 1
    ? await runRoadGrowBoxOnlyClaim({ ...runnerArgs, statePath: boxStatePath })
    : await runRoadGrowBox60OnlyClaim({ ...runnerArgs, statePath: box60StatePath });
  const outcomeSummary = {
    phase: typeof outcome.phase === "string" ? outcome.phase : "unknown",
    requestAttempted: outcome.requestAttempted === true,
    attemptPhase: typeof outcome.attemptPhase === "string" ? outcome.attemptPhase : null,
    reasons: Array.isArray(outcome.reasons) ? [...new Set(outcome.reasons.filter((r) => typeof r === "string"))].slice(0, 20) : [],
  };
  const updatedRecord = {
    ...attemptRecord,
    phase: outcomeSummary.phase,
    requestAttempted: outcomeSummary.requestAttempted,
    outcomeReasons: outcomeSummary.reasons,
  };
  const persisted = writeVipActivationRecord({
    monthFlowerStatePath, profileId, record: updatedRecord, nowMs, lockHeld: true,
  });
  log({ step: "vipActivationBridge", phase: plan.phase, action: "recvBox", boxIndex: plan.boxIndex, requestAttempted: outcomeSummary.requestAttempted, outcomePhase: outcomeSummary.phase });
  return {
    ...plan,
    step: "vipActivationBridge",
    requestAttempted: outcomeSummary.requestAttempted,
    awaitingFreshVipVerification: outcomeSummary.phase === "confirmed",
    outcome: outcomeSummary,
    vipActivationRecord: updatedRecord,
    recordPersisted: persisted.ok,
    at,
  };
}

/** 对外包装：同一月花账本锁覆盖「读账本→预写尝试→调用宝箱门→写结果」，并发调用只放行一个。 */
export async function runVipActivationBridge(args = {}) {
  if (!isMonthFlowerAutoEnabled(args.env ?? process.env)) {
    return {
      step: "vipActivationBridge", phase: "verification-gate-closed", action: "none",
      requestAttempted: false, reasons: ["explicit-verification-switch-required"],
      at: new Date(Number.isFinite(args.nowMs) ? args.nowMs : Date.now()).toISOString(),
    };
  }
  if (!args.monthFlowerStatePath) {
    return {
      step: "vipActivationBridge", phase: "state-blocked", action: "none",
      requestAttempted: false, reasons: ["state-path-unavailable"],
      at: new Date(Number.isFinite(args.nowMs) ? args.nowMs : Date.now()).toISOString(),
    };
  }
  const lock = acquireMonthFlowerGateLock(args.monthFlowerStatePath);
  if (!lock.ok) {
    return {
      step: "vipActivationBridge", phase: "state-blocked", action: "none",
      requestAttempted: false, reasons: [lock.reason],
      at: new Date(Number.isFinite(args.nowMs) ? args.nowMs : Date.now()).toISOString(),
    };
  }
  try {
    return await runVipActivationBridgeLocked(args);
  } finally {
    lock.release();
  }
}
