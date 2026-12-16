import { createActionTracker, runActions } from "./action-executor.mjs";
import { getSignState, summarizeSignStatus } from "./sign-state.mjs";
import { summarizeMainTaskStatus } from "./main-task-state.mjs";

// 每日签到 + 累计签到档的**领取编排**（判定本身在 sign-state.mjs，纯函数）。
// 这一层只做四件事：开关 fail-closed、主线入口门槛、动作白名单、请求纪律（单轮上限 + 失败冷却）。
//
// ── 入口门槛（c_open 实解）─────────────────────────────────────────────
// c_open 行 id="sys_sign"（登录有礼，sysNumber 27）**没有 closed 字段**，但有
//   cnd = [["$mainTask", "320001"]]
// 即「主线任务做到 320001 才解锁签到」。320001 在 c_task_main 里 index=32、desc="32.累计培育6种花"
// => 门槛 = **主线第 32 步**。所以本模块在同步包里没有签到账本时**只读不发**：
// 不拿 gs.sign.enterSign 去试探（未解锁时试探等于白送一条异常请求）。
//
// ── 红线：付费补签永不可达 ────────────────────────────────────────────
// gs.sign.sign 的 patchDay 只有两种合法值：null（正常签到）与 N>0（**付费补签**，扣元宝
// min(5n, 20)，game.js @3763943 _tap_btn_signPatch）。本模块只允许 { patchDay: null } 这一种
// 参数形状，任何带正数 patchDay 的动作都会被白名单丢弃；代码里没有任何发送补签的路径。
//
// ── 请求纪律（AGENTS.md §18.3）──────────────────────────────────────
//   1) 已签（lTime 落在本地今天）-> 0 请求；2) 累计档已进 gradeRecord -> 0 请求；
//   3) 单轮上限默认 5；4) 失败进 10 分钟冷却，冷却内绝不重发同一个动作。
export const SIGN_CLAIM_SETTING_KEYS = Object.freeze({
  daily: "claimDailySignReward",
  grade: "claimSignGradeReward",
});

export const SIGN_ENTRY_GATE = Object.freeze({
  openId: "sys_sign",
  mainTaskId: 320001,
  mainTaskIndex: 32,
  cnd: Object.freeze([["$mainTask", "320001"]]),
});

export const DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND = 5;
export const SIGN_CLAIM_FAILURE_COOLDOWN_MS = 10 * 60 * 1000;

// 唯一允许下发的每日签到参数形状（补签需要 patchDay>0，恒不构造）。
const FREE_DAILY_SIGN_ARGS = Object.freeze({ patchDay: null });
const CLAIMABLE_SIGN_KINDS = new Set(["dailySign", "gradeReward"]);

function toNumber(value, fallback = null) {
  if (value == null || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function isPlainObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

/**
 * 两个账号开关**默认关闭 + fail-closed**（只有显式 true 才算开；字符串 "true"/1/{}/[] 都不算）。
 *   claimDailySignReward  每日签到主开关
 *   claimSignGradeReward  累计档开关，**跟随主开关**：主开关关时强制关（不允许单独绕过），
 *                         只有显式 false 才关掉累计档。
 * 默认关的理由见 runtime/tmp/shared-patch/sign-impl.md §3：
 * 接口从未实机验证，按 AGENTS.md §18.2「没测试完的不要进入生产环境」。
 */
export function resolveSignSettings(settings = {}) {
  const daily = settings?.claimDailySignReward === true;
  return {
    claimDailySignReward: daily,
    claimSignGradeReward: daily && settings?.claimSignGradeReward !== false,
  };
}

function gateResult(unlocked, reason, mainTaskIndex, mainTaskId) {
  return {
    unlocked,
    reason,
    openId: SIGN_ENTRY_GATE.openId,
    cnd: SIGN_ENTRY_GATE.cnd,
    requiredMainTaskId: SIGN_ENTRY_GATE.mainTaskId,
    requiredMainTaskIndex: SIGN_ENTRY_GATE.mainTaskIndex,
    mainTaskId: mainTaskId ?? null,
    mainTaskIndex: mainTaskIndex ?? null,
  };
}

/**
 * 主线门槛判定：
 *   1) 同步包里已有 $usrTot.sign -> 入口已下发 = 已解锁（服务端不会给未解锁的号下发签到账本）；
 *   2) 主线全部完成 -> 解锁；
 *   3) 用 $taskTot.main.curTaskId 去 c_task_main 反解 index（explain: summarizeMainTaskStatus.taskIndex）；
 *   4) 都取不到 -> **保守视为锁定**（"main-task-index-unknown"）。
 */
export function resolveSignEntryGate(sync, options = {}) {
  if (getSignState(sync).state) return gateResult(true, "sign-state-present", null, null);

  const mainTaskStatus = isPlainObject(options.mainTaskStatus)
    ? options.mainTaskStatus
    : summarizeMainTaskStatus(sync, {
      mainTaskConfig: options.mainTaskConfig,
      configPath: options.configPath,
    });
  const explicitIndex = toNumber(options.mainTaskIndex, null);
  const derivedIndex = toNumber(mainTaskStatus?.taskIndex, null);
  const mainTaskIndex = explicitIndex ?? derivedIndex;
  const mainTaskId = toNumber(mainTaskStatus?.taskId, null);

  if (mainTaskStatus?.status === "completed-all") {
    return gateResult(true, "main-task-completed-all", mainTaskIndex, mainTaskId);
  }
  if (mainTaskIndex == null) {
    return gateResult(false, "main-task-index-unknown", null, mainTaskId);
  }
  return mainTaskIndex >= SIGN_ENTRY_GATE.mainTaskIndex
    ? gateResult(true, "main-task-reached", mainTaskIndex, mainTaskId)
    : gateResult(false, "main-task-not-reached", mainTaskIndex, mainTaskId);
}

function normalizeArgs(args) {
  return isPlainObject(args) ? args : {};
}

/** 动作去重键：同一动作跨轮/跨天/跨周期必须区分开，否则会误杀下一轮的合法签到。 */
export function signActionKey(action, status = {}) {
  const args = normalizeArgs(action?.args);
  const signDay = toNumber(status?.signDay, null);
  const cycle = toNumber(status?.cycle, null);
  return [
    String(action?.kind || action?.type || "unknown"),
    String(action?.iface || ""),
    JSON.stringify(args),
    `signDay=${signDay == null ? "-" : signDay}`,
    `cycle=${cycle == null ? "-" : cycle}`,
  ].join("|");
}

export function createSignClaimTracker() {
  return createActionTracker();
}

function blockedUntilOf(tracker, key) {
  const until = tracker?.cooldownUntil?.get(key);
  return Number.isFinite(until) ? until : null;
}

/** 白名单：只认「每日签到（patchDay 必须 null）」与「累计档」两类；其余一律丢弃。 */
function isAllowedSignAction(action, settings) {
  if (!CLAIMABLE_SIGN_KINDS.has(action?.kind)) return false;
  if (action.kind === "dailySign") {
    if (!settings.claimDailySignReward) return false;
    const args = normalizeArgs(action.args);
    // 参数形状严格等价于 { patchDay: null }：多一个键、或 patchDay 是任何数字/变量，都拒绝。
    const keys = Object.keys(args);
    return keys.length === 1
      && Object.hasOwn(args, "patchDay")
      && args.patchDay === FREE_DAILY_SIGN_ARGS.patchDay;
  }
  return settings.claimSignGradeReward;
}

function toPlanCandidate(action, status) {
  const args = normalizeArgs(action.args);
  return {
    ...action,
    args,
    kind: action.kind,
    iface: action.iface,
    key: signActionKey(action, status),
    patchDay: args.patchDay ?? null,
    gradeIdx: action.gradeIdx ?? null,
  };
}

/**
 * 纯函数：算本轮可发清单。
 * 顺序固定为「先每日签到、再累计档」，因此单轮上限截断时不会出现「只剩累计档」的偏斜。
 */
export function planSignClaimActions(status, options = {}) {
  const settings = resolveSignSettings(options.settings);
  const tracker = options.tracker || null;
  const nowMs = toNumber(options.nowMs, Date.now());
  const maxPerRound = toNumber(options.maxPerRound, DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND);
  const pending = Array.isArray(status?.pendingActions) ? status.pendingActions : [];
  const candidates = pending
    .filter((action) => isAllowedSignAction(action, settings))
    .map((action) => toPlanCandidate(action, status));
  const available = candidates.filter((candidate) => {
    if (!tracker) return true;
    if (tracker.claimed?.has(candidate.key)) return false;
    const until = blockedUntilOf(tracker, candidate.key);
    return until == null || until <= nowMs;
  });
  const limited = maxPerRound != null && maxPerRound >= 0
    ? available.slice(0, Math.floor(maxPerRound))
    : available;
  return {
    settings,
    candidates,
    candidateCount: candidates.length,
    availableCount: available.length,
    actions: limited,
    planCount: limited.length,
  };
}

/** 只发一次签到/累计档请求；失败返回 {ok:false,error}，不抛（与 level-reward / mail 一致）。 */
export async function claimSignAction({ action, request } = {}) {
  if (typeof request !== "function") throw new Error("request function is required");
  if (!action?.iface) throw new Error("sign action iface is required");
  try {
    const result = await request(action.iface, normalizeArgs(action.args), `${action.iface} failed`);
    return { ok: true, action, result, value: result?.value ?? null };
  } catch (error) {
    return { ok: false, action, error };
  }
}

function emitPlanLog(emit, { status, gate, plan, disabled, cycle }) {
  emit({
    step: "signClaimPlan",
    cycle,
    status: disabled ? "disabled" : status.status,
    statusText: disabled
      ? "签到领取已关闭（默认关闭，待实机验证）"
      : status.statusText,
    entryGateUnlocked: gate.unlocked,
    entryGateReason: gate.reason,
    mainTaskIndex: gate.mainTaskIndex,
    signedToday: status.signedToday ?? null,
    signDay: status.signDay ?? null,
    totalSignDays: status.totalSignDays ?? null,
    pendingCount: status.pendingCount ?? 0,
    candidateCount: plan.candidateCount,
    planCount: plan.planCount,
    claimDailySignReward: plan.settings.claimDailySignReward,
    claimSignGradeReward: plan.settings.claimSignGradeReward,
    candidates: plan.actions.map((action) => ({
      key: action.key,
      kind: action.kind,
      iface: action.iface,
      args: action.args,
      gradeIdx: action.gradeIdx,
      reward: action.reward ?? null,
    })),
  });
}

/**
 * 单轮领取：判定 -> 白名单 -> 上限 -> 逐条请求 -> 成功记账 / 失败 10 分钟冷却。
 * request / mergeSync / log / tracker 全部注入，dryrun 与单测共用同一实现。
 * shouldRethrow 用来把「会话过期 / 超时 / 经验保护」这类致命错误上抛（默认全部吞成 failed）。
 */
export async function runSignClaimRound(options = {}) {
  const emit = typeof options.log === "function" ? options.log : () => {};
  const nowMs = toNumber(options.nowMs, Date.now());
  const tracker = options.tracker || createSignClaimTracker();
  const mergeSync = typeof options.mergeSync === "function" ? options.mergeSync : null;
  let sync = options.sync ?? null;
  const summary = summarizeSignStatus(sync, {
    config: options.config,
    configPath: options.configPath,
    timeAuthority: options.timeAuthority,
    nowMs,
  });
  const gate = resolveSignEntryGate(sync, {
    mainTaskIndex: options.mainTaskIndex,
    mainTaskStatus: options.mainTaskStatus,
    mainTaskConfig: options.mainTaskConfig,
    configPath: options.configPath,
  });
  const settings = resolveSignSettings(options.settings);
  const statusBase = {
    ...summary,
    entryGate: gate,
    settings,
    claimGateUnlocked: gate.unlocked,
  };

  const bothDisabled = !settings.claimDailySignReward && !settings.claimSignGradeReward;
  if (bothDisabled) {
    // 两个开关都关时必须**一个请求都不发**（连 sync 都不碰），只留一行诊断日志。
    const plan = { settings, candidates: [], candidateCount: 0, availableCount: 0, actions: [], planCount: 0 };
    emitPlanLog(emit, { status: statusBase, gate, plan, disabled: true, cycle: options.cycle ?? null });
    return {
      status: {
        ...statusBase,
        status: "disabled",
        statusText: "签到领取已关闭（默认关闭，待实机验证）",
        pendingActions: [],
        pendingCount: 0,
      },
      syncValue: sync,
      claimed: [],
      failed: [],
      claimedCount: 0,
      failedCount: 0,
      disabled: true,
      plan,
    };
  }

  const plan = planSignClaimActions(statusBase, {
    settings,
    tracker,
    maxPerRound: options.maxPerRound,
    nowMs,
  });
  const status = {
    ...statusBase,
    candidateCount: plan.candidateCount,
    pendingCount: plan.planCount,
    pendingActions: plan.actions,
  };
  emitPlanLog(emit, { status, gate, plan, disabled: false, cycle: options.cycle ?? null });
  if (plan.actions.length && typeof options.request !== "function") {
    throw new Error("request function is required");
  }
  const shouldRethrow = typeof options.shouldRethrow === "function" ? options.shouldRethrow : null;
  // 执行段交给统一执行器：成功记账/合并回包、失败进 10 分钟冷却；
  // 致命错误（会话过期 / 超时 / 经验保护）由 shouldRethrow 判定后原样上抛。
  const { syncValue, claimed, failed } = await runActions({
    actions: plan.actions,
    claim: (action) => claimSignAction({ action, request: options.request }),
    tracker,
    cooldownMs: SIGN_CLAIM_FAILURE_COOLDOWN_MS,
    nowMs,
    sync,
    mergeSync,
    shouldRethrow,
    ledger: options.ledger,
    ledgerContext: options.ledgerContext,
    // 签到域的失败记录带上错误文案（下游日志与状态文档按这个形状读）。
    toFailedEntry: (action, outcome) => ({
      ...action,
      message: String(outcome.error?.message || outcome.error),
    }),
    onSuccess: (action, outcome) => emit({
      step: "signClaim",
      cycle: options.cycle ?? null,
      kind: action.kind,
      key: action.key,
      iface: action.iface,
      args: action.args,
      gradeIdx: action.gradeIdx,
      reward: action.reward ?? null,
      dsName: outcome.result?.dsName ?? null,
      err: null,
    }),
    onFailure: (action, outcome) => emit({
      step: "signClaimFailed",
      cycle: options.cycle ?? null,
      kind: action.kind,
      key: action.key,
      iface: action.iface,
      args: action.args,
      gradeIdx: action.gradeIdx,
      cooldownMs: SIGN_CLAIM_FAILURE_COOLDOWN_MS,
      message: String(outcome.error?.message || outcome.error),
    }),
  });
  return {
    status,
    syncValue,
    claimed,
    failed,
    claimedCount: claimed.length,
    failedCount: failed.length,
    disabled: false,
    plan,
  };
}
