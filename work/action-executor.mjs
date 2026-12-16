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

/**
 * 领取记账本：claimed 记录「已经领过、别再发」，cooldownUntil 记录「失败过、到点再试」。
 * 四个业务域原来的工厂函数都返回这个形状，统一从这里造，避免各写一份。
 * @returns {{claimed: Set<string>, cooldownUntil: Map<string, number>}}
 */
export function createActionTracker() {
  return { claimed: new Set(), cooldownUntil: new Map() };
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
      if (onSuccess) onSuccess(action, outcome, { sync, merged });
      continue;
    }
    if (shouldRethrow && shouldRethrow(outcome?.error)) throw outcome.error;
    failed.push(toFailedEntry ? toFailedEntry(action, outcome) : action);
    if (tracker?.cooldownUntil && cooldownMs != null) {
      tracker.cooldownUntil.set(action.key, nowMs + cooldownMs);
    }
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
