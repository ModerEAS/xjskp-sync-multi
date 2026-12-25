// 月花自动购买包装器（验证期显式开关 + 复用现有独立账本与单次购买门）。
//
// - 验证期安全门：只有环境变量 MONTH_FLOWER_AUTO_ENABLED=1 才启用；缺省/其它值零请求零写盘。
//   这是未实机功能进入正式循环前的显式测试开关，不是永久默认关闭/转交用户；实机验证后由正式开关接管。
// - 只接受调用方在「新登录完整同步」处传入的快照并显式标记 snapshotFresh=true；旧循环合并值不得标记。
// - 任何购买都委托 work/month-flower-gate.mjs 的 runMonthFlowerOnlyBuy：共享独立账本、共享锁、
//   pending → in-flight → confirmed 两阶段落盘；已有 confirmed 当前款 / 非 confirmed 残留 / 锁忙均零请求。
// - 只把白名单计划摘要写回同一账本的 autoPlan 字段；失败/未知不重试。本模块无模块级可变状态。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  MONTH_FLOWER_DEFAULT_MAX_PRICE,
  acquireMonthFlowerGateLock,
  createEmptyMonthFlowerState,
  readMonthFlowerState,
  runMonthFlowerOnlyBuy,
} from "./month-flower-gate.mjs";
import {
  planMonthFlowerAuto,
  sanitizeMonthFlowerAutoPlan,
} from "./month-flower-auto-plan.mjs";

export const MONTH_FLOWER_AUTO_ENABLED_ENV = "MONTH_FLOWER_AUTO_ENABLED";

/** 验证期显式测试开关：只有值严格等于字符串 "1" 才启用。 */
export function isMonthFlowerAutoEnabled(env = process.env) {
  return env?.[MONTH_FLOWER_AUTO_ENABLED_ENV] === "1";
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

function persistAutoPlan({ statePath, profileId, plan, outcome = null, nowMs }) {
  const lock = acquireMonthFlowerGateLock(statePath);
  if (!lock.ok) return false;
  try {
    const loaded = readMonthFlowerState(statePath);
    if (!loaded.ok) return false;
    const state = loaded.exists ? loaded.state : createEmptyMonthFlowerState(profileId);
    state.autoPlan = sanitizeMonthFlowerAutoPlan(plan);
    if (outcome) state.autoPlan.lastOutcome = outcome;
    state.updatedAt = new Date(nowMs).toISOString();
    atomicWriteJson(statePath, state);
    return true;
  } catch {
    return false;
  } finally {
    lock.release();
  }
}

/**
 * 自动月花一轮：纯规划 → 仅在 buy 时调用现有单次购买门 → 把白名单计划写回共享账本 autoPlan。
 * 不直接发请求、不自行写 claims、不改其它文件。
 */
export async function runMonthFlowerAutoCycle({
  syncValue,
  snapshotFresh = false,
  statePath = null,
  profileId = null,
  nowMs = Date.now(),
  maxPriceYuanbao = MONTH_FLOWER_DEFAULT_MAX_PRICE,
  request,
  env = process.env,
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const at = new Date(Number.isFinite(nowMs) ? nowMs : Date.now()).toISOString();
  if (!isMonthFlowerAutoEnabled(env)) {
    return {
      step: "monthFlowerAuto", phase: "verification-gate-closed", action: "none", target: null,
      requestAttempted: false, reasons: ["explicit-verification-switch-required"], at,
    };
  }
  if (!statePath) {
    const plan = planMonthFlowerAuto({ syncValue, nowMs, state: null, snapshotFresh, maxPriceYuanbao });
    return { ...plan, step: "monthFlowerAuto", action: "none", requestAttempted: false, reasons: ["state-path-unavailable"], at };
  }
  const loaded = readMonthFlowerState(statePath);
  if (!loaded.ok) {
    return {
      step: "monthFlowerAuto", phase: "state-blocked", action: "none", target: null,
      requestAttempted: false, reasons: [loaded.error || "state-invalid"], at,
    };
  }
  const state = loaded.exists ? loaded.state : createEmptyMonthFlowerState(profileId);
  const plan = planMonthFlowerAuto({ syncValue, nowMs, state, snapshotFresh, maxPriceYuanbao });
  if (plan.action !== "buy") {
    const planPersisted = persistAutoPlan({ statePath, profileId, plan, nowMs });
    const entry = { ...plan, step: "monthFlowerAuto", requestAttempted: false, planPersisted };
    log({ step: "monthFlowerAuto", phase: entry.phase, action: "none", target: entry.target, requestAttempted: false, reasons: entry.reasons });
    return entry;
  }
  if (typeof request !== "function") {
    const blockedPlan = { ...plan, action: "none", phase: "blocked", reasons: ["request-unavailable"] };
    const planPersisted = persistAutoPlan({ statePath, profileId, plan: blockedPlan, nowMs });
    return { ...blockedPlan, step: "monthFlowerAuto", requestAttempted: false, planPersisted, at };
  }
  const buy = await runMonthFlowerOnlyBuy({
    syncValue,
    request,
    statePath,
    profileId,
    nowMs,
    env: { MONTH_FLOWER_MAX_PRICE: String(maxPriceYuanbao) },
    log,
  });
  const outcome = {
    phase: buy.phase,
    requestAttempted: buy.requestAttempted === true,
    confirmation: buy.confirmation ?? null,
    error: buy.error ?? null,
    reasons: Array.isArray(buy.reasons) ? [...buy.reasons] : [],
  };
  const planPersisted = persistAutoPlan({ statePath, profileId, plan, outcome, nowMs });
  log({ step: "monthFlowerAuto", phase: plan.phase, action: "buy", target: plan.target, requestAttempted: outcome.requestAttempted, outcomePhase: outcome.phase, reasons: outcome.reasons });
  return { ...plan, step: "monthFlowerAuto", requestAttempted: outcome.requestAttempted, outcome, lastOutcome: outcome, planPersisted, at };
}
