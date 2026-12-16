// 动作执行器：把「一轮领取动作」里反复出现的机械步骤收成一处。
//
// 为什么要有它：签到 / 花艺三线达档 / 等级奖励 / 周活跃+宝箱 四块领取逻辑，各自手抄了一遍同样的循环：
//   逐条发请求 -> 成功记账并合并回包 -> 失败按动作进冷却 -> 执行前后写日志。
//   抄四遍的代价不是行数，而是**改一处忘三处**：忘了清冷却 = 该重试的不重试；
//   忘了进冷却 = 失败动作每轮重发（违反 AGENTS.md §18.3 请求纪律）。
//
// 边界（很重要，别把判定搬进来）：
//   - 「哪些动作能领」「动作参数长什么样」「排序 / 单轮上限 / 开关 fail-closed」留在各业务域；
//   - 执行器不读同步包、不猜业务字段，只按调用方给的顺序跑动作清单；
//   - 日志文案也留在业务域：执行器只给 onSuccess / onFailure 两个钩子。
//
// 动作形状（四个领取域计划里的共同字段，其余业务字段原样带过、执行器不碰）：
//   { key: string, iface: string, args?: object }
//   key 是跨轮去重键，由业务域自己拼（例如带上 signDay / cycle），执行器只当字符串用。

function isPlainObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

/** 动作流水账默认保留条数：够状态文档展示最近一轮，又不把状态 JSON 撑大。 */
export const ACTION_LEDGER_LIMIT = 50;

/**
 * 动作流水账：只留最近 N 条，给状态文档的 recentActions 用（进程内，不落盘）。
 * @param {{limit?: number}} [options]
 * @returns {{record: (entry: object) => object|null, snapshot: (limit?: number) => Array<object>, size: number, clear: () => void}}
 */
export function createActionLedger(options = {}) {
  const limit = Number.isFinite(options.limit) && options.limit > 0
    ? Math.floor(options.limit)
    : ACTION_LEDGER_LIMIT;
  const entries = [];
  return {
    record(entry) {
      if (!entry || typeof entry !== "object") return null;
      entries.push(entry);
      while (entries.length > limit) entries.shift();
      return entry;
    },
    snapshot(take = limit) {
      const count = Number.isFinite(take) && take > 0 ? Math.min(Math.floor(take), limit) : limit;
      return entries.slice(-count);
    },
    get size() {
      return entries.length;
    },
    clear() {
      entries.length = 0;
    },
  };
}

/**
 * 领取记账本：claimed 记录「已经领过、别再发」，cooldownUntil 记录「失败过、到点再试」。
 * 四个业务域原来的工厂函数都返回这个形状，统一从这里造，避免各写一份。
 * @returns {{claimed: Set<string>, cooldownUntil: Map<string, number>}}
 */
export function createActionTracker() {
  return { claimed: new Set(), cooldownUntil: new Map() };
}

function recordLedgerAction(ledger, context, action, outcome) {
  if (!ledger || typeof ledger.record !== "function") return;
  const entry = {
    at: Date.now(),
    ...(context && typeof context === "object" ? context : {}),
    ok: Boolean(outcome?.ok),
    kind: action?.kind ?? null,
    iface: action?.iface ?? null,
    args: action?.args ?? null,
    key: action?.key ?? null,
  };
  if (!outcome?.ok) entry.message = String(outcome?.error?.message ?? outcome?.error ?? "");
  ledger.record(entry);
}

/**
 * 按顺序执行一批「已经判定可领」的动作。
 *
 * 失败一律不抛（与各域的 claimXxxAction 约定一致）；需要让「会话过期 / 请求超时 / 经验保护」
 * 这类致命错误穿透到主循环时，传 shouldRethrow 判断函数，命中就原样抛出，且**不记本动作失败**
 * （与原实现一致：致命错误交给上层重连，不消耗本动作的冷却）。
 *
 * @param {object} options
 * @param {Array<object>} options.actions 本轮要发的动作，顺序即发送顺序
 * @param {(action: object) => Promise<{ok: boolean, result?: object, value?: object, error?: unknown}>} options.claim
 *   单条发送回调；约定不抛（各域 claimXxxAction 的现有形状）
 * @param {{claimed?: Set<string>, cooldownUntil?: Map<string, number>}|null} [options.tracker]
 *   记账本；缺字段就跳过对应步骤（花艺域的 tracker 只有 cooldownUntil）
 * @param {number|null} [options.cooldownMs] 失败冷却毫秒数；各域都是 10 分钟，由调用方传常量
 * @param {number} [options.nowMs] 冷却起算时间（默认当前时间）
 * @param {unknown} [options.sync] 起始同步包（原样透传，执行器不解析）
 * @param {((sync: unknown, value: object) => unknown)|null} [options.mergeSync]
 *   成功回包合并函数；只在回包是普通对象、且传了它时才合并
 * @param {((error: unknown) => boolean)|null} [options.shouldRethrow] 致命错误判定
 * @param {((action: object) => (string|null))|null} [options.skipReason]
 *   本轮临时跳过判定（返回原因字符串则跳过、不发请求）；花艺域用它在同型失败后停发剩余档位
 * @param {((action: object, outcome: object, merge: {sync: unknown, merged: boolean}) => void)|null} [options.onSuccess]
 *   成功钩子；merge.sync 是合并后的同步包，merge.merged 表示这次是否真的合并了
 * @param {((action: object, outcome: object) => void)|null} [options.onFailure] 失败钩子（冷却已记好）
 * @param {((action: object, outcome: object) => object)|null} [options.toFailedEntry]
 *   失败记录形状；签到域要带上 message，其余域直接用原动作，默认不加字段
 * @param {{record: (entry: object) => unknown}|null} [options.ledger] 动作流水账（createActionLedger 产物）
 * @param {object} [options.ledgerContext] 每条流水的公共字段，例如 { cycle, feature: "benefitBox" }
 * @returns {Promise<{syncValue: unknown, claimed: Array<object>, failed: Array<object>,
 *   skipped: Array<{action: object, reason: string}>,
 *   claimedCount: number, failedCount: number, skippedCount: number}>}
 */
export async function runActions(options = {}) {
  const actions = Array.isArray(options.actions) ? options.actions : [];
  const claim = options.claim;
  if (actions.length && typeof claim !== "function") {
    throw new Error("claim function is required");
  }
  const tracker = options.tracker || null;
  const cooldownMs = Number.isFinite(options.cooldownMs) ? options.cooldownMs : null;
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const mergeSync = typeof options.mergeSync === "function" ? options.mergeSync : null;
  const shouldRethrow = typeof options.shouldRethrow === "function" ? options.shouldRethrow : null;
  const skipReason = typeof options.skipReason === "function" ? options.skipReason : null;
  const onSuccess = typeof options.onSuccess === "function" ? options.onSuccess : null;
  const onFailure = typeof options.onFailure === "function" ? options.onFailure : null;
  const toFailedEntry = typeof options.toFailedEntry === "function" ? options.toFailedEntry : null;
  const ledger = options.ledger || null;
  const ledgerContext = options.ledgerContext && typeof options.ledgerContext === "object"
    ? options.ledgerContext
    : null;
  let sync = options.sync ?? null;
  const claimed = [];
  const failed = [];
  const skipped = [];

  for (const action of actions) {
    const reason = skipReason ? skipReason(action) : null;
    if (reason) {
      skipped.push({ action, reason });
      continue;
    }
    const outcome = await claim(action);
    if (outcome?.ok) {
      claimed.push(action);
      tracker?.claimed?.add?.(action.key);
      tracker?.cooldownUntil?.delete?.(action.key);
      const merged = Boolean(mergeSync) && isPlainObject(outcome.value);
      if (merged) sync = mergeSync(sync, outcome.value);
      recordLedgerAction(ledger, ledgerContext, action, outcome);
      if (onSuccess) onSuccess(action, outcome, { sync, merged });
      continue;
    }
    if (shouldRethrow && shouldRethrow(outcome?.error)) throw outcome.error;
    failed.push(toFailedEntry ? toFailedEntry(action, outcome) : action);
    if (tracker?.cooldownUntil && cooldownMs != null) {
      tracker.cooldownUntil.set(action.key, nowMs + cooldownMs);
    }
    recordLedgerAction(ledger, ledgerContext, action, outcome);
    if (onFailure) onFailure(action, outcome);
  }

  return {
    syncValue: sync,
    claimed,
    failed,
    skipped,
    claimedCount: claimed.length,
    failedCount: failed.length,
    skippedCount: skipped.length,
  };
}

/**
 * 动态动作循环：每个动作发完都要重新看账本才能决定下一个动作时用它（福利宝箱、每日任务）。
 *
 * 与 runActions 的区别只有一个：动作清单不是一次算好的，而是每步现问 nextAction()。
 * 其余纪律完全相同：失败不抛、失败进冷却、成功清冷却并合并回包、致命错误穿透、
 * 「经验被拦」这类停止错误只中断本轮、不记失败。
 *
 * @param {object} options
 * @param {() => (object|null)} options.nextAction 现算下一个动作；返回 null 表示本轮结束
 * @param {(iface: string, args: object, message: string) => Promise<{value?: object, dsName?: string}>} options.request
 *   直接发请求；失败时抛错（与 requestSync 形状一致）
 * @param {number} [options.maxSteps] 本轮最多发几个动作（单轮上限，防死循环）
 * @param {unknown} [options.sync] 起始同步包
 * @param {((sync: unknown, value: object) => unknown)|null} [options.mergeSync] 成功回包合并函数
 * @param {Map<string, number>|null} [options.cooldownMap] 失败冷却表（键由 cooldownKey 决定）
 * @param {number|null} [options.cooldownMs] 失败冷却毫秒数
 * @param {(action: object) => string} [options.cooldownKey] 冷却键；默认按 iface
 * @param {((error: unknown) => boolean)|null} [options.shouldRethrow] 致命错误判定
 * @param {((error: unknown) => boolean)|null} [options.isStopError] 命中则中断本轮且不记失败
 * @param {((action: object, stepIndex: number) => void)|null} [options.onPlan] 发送前的计划日志
 * @param {((action: object, outcome: object, stepIndex: number, sync: unknown) => (object|undefined))|null} [options.onSuccess]
 *   成功钩子；sync 是合并后的同步包。返回一个普通对象则替换同步包（例如 lazySync 之后）；
 *   返回其它值（例如 Array.push 的长度）一律忽略，避免手滑把同步包换成数字。
 * @param {((action: object, error: unknown, stepIndex: number) => void)|null} [options.onFailure]
 *   失败钩子（冷却已记好）
 * @param {((action: object, error: unknown) => object)|null} [options.failedEntry] 失败记录形状
 * @param {(iface: string) => string} [options.requestMessage] 请求失败文案
 * @param {{record: (entry: object) => unknown}|null} [options.ledger] 动作流水账（createActionLedger 产物）
 * @param {object} [options.ledgerContext] 每条流水的公共字段，例如 { cycle, feature: "dailyTask" }
 * @returns {Promise<{syncValue: unknown, received: Array<object>, failed: Array<object>,
 *   receivedCount: number, failedCount: number}>}
 */
export async function runActionLoop(options = {}) {
  const nextAction = options.nextAction;
  const request = options.request;
  if (typeof nextAction !== "function" || typeof request !== "function") {
    throw new Error("nextAction and request functions are required");
  }
  const maxSteps = Number.isFinite(options.maxSteps) ? Math.max(1, options.maxSteps) : 1;
  const mergeSync = typeof options.mergeSync === "function" ? options.mergeSync : null;
  const cooldownMap = options.cooldownMap instanceof Map ? options.cooldownMap : null;
  const cooldownMs = Number.isFinite(options.cooldownMs) ? options.cooldownMs : null;
  const cooldownKey = typeof options.cooldownKey === "function" ? options.cooldownKey : (action) => action.iface;
  const shouldRethrow = typeof options.shouldRethrow === "function" ? options.shouldRethrow : null;
  const isStopError = typeof options.isStopError === "function" ? options.isStopError : null;
  const onPlan = typeof options.onPlan === "function" ? options.onPlan : null;
  const onSuccess = typeof options.onSuccess === "function" ? options.onSuccess : null;
  const onFailure = typeof options.onFailure === "function" ? options.onFailure : null;
  const failedEntry = typeof options.failedEntry === "function" ? options.failedEntry : null;
  const requestMessage = typeof options.requestMessage === "function"
    ? options.requestMessage
    : (iface) => `${iface} failed`;
  const ledger = options.ledger || null;
  const ledgerContext = options.ledgerContext && typeof options.ledgerContext === "object"
    ? options.ledgerContext
    : null;
  let sync = options.sync ?? null;
  const received = [];
  const failed = [];

  for (let stepIndex = 1; stepIndex <= maxSteps; stepIndex += 1) {
    const action = nextAction();
    if (!action) break;
    if (onPlan) onPlan(action, stepIndex);
    const key = cooldownKey(action);
    let outcome;
    try {
      const result = await request(action.iface, action.args || {}, requestMessage(action.iface));
      outcome = { ok: true, result, value: result?.value ?? null };
    } catch (error) {
      if (shouldRethrow && shouldRethrow(error)) throw error;
      if (isStopError && isStopError(error)) break;
      outcome = { ok: false, error };
    }
    if (outcome.ok) {
      received.push(action);
      if (cooldownMap && key != null) cooldownMap.delete(key);
      if (mergeSync && isPlainObject(outcome.value)) sync = mergeSync(sync, outcome.value);
      recordLedgerAction(ledger, ledgerContext, action, outcome);
      if (onSuccess) {
        const replaced = await onSuccess(action, outcome, stepIndex, sync);
        // 只认普通对象：钩子里常见的 `return array.push(x)` 会返回数字，不能拿它替换同步包。
        if (isPlainObject(replaced)) sync = replaced;
      }
      continue;
    }
    failed.push(failedEntry ? failedEntry(action, outcome.error) : action);
    if (cooldownMap && cooldownMs != null && key != null) cooldownMap.set(key, Date.now() + cooldownMs);
    recordLedgerAction(ledger, ledgerContext, action, outcome);
    if (onFailure) onFailure(action, outcome.error, stepIndex);
  }

  return {
    syncValue: sync,
    received,
    failed,
    receivedCount: received.length,
    failedCount: failed.length,
  };
}
