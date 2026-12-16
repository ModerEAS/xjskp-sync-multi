/**
 * 发请求收拢队列（阶段二点五 RQ-0）。
 *
 * 方案：docs/specs/2026-12-09-request-queue/spec.md
 * 现状：66 处发请求散在 36 个业务文件里，「两次之间至少隔一会儿」「一轮最多发几个」全靠各模块自己记。
 * 本模块把**政策**集中到一处（一次只发一个 / 最小间隔 / 单轮预算 / 停机拒绝 / 记账），
 * 调用方写法几乎不变：原来 `await requestSync(ws, gsToken, iface, args)`，改完 `await queue.send(iface, args)`，
 * **返回同一个 Promise、抛同样的错**，调用方的 try/catch 一行不用动。
 *
 * 默认值（按 spec §8 的建议）：minIntervalMs = 0、maxRequestsPerCycle = 0（不限，但记账）。
 * 这两个默认值**不改变现有行为**；要收紧只能显式传参。
 *
 * RQ-0 只交付本模块 + 单测，**不接任何调用点**（spec §6 的分批要求）。
 */

import { AsyncLocalStorage } from "node:async_hooks";

export const REQUEST_QUEUE_BUDGET_EXCEEDED = "REQUEST_QUEUE_BUDGET_EXCEEDED";

export const REQUEST_QUEUE_STOPPED = "REQUEST_QUEUE_STOPPED";

// 重入判定：只有「从 send 回调的执行上下文里再调 queue.send」才算重入。
// 不能用「是否有任务在途」来判断 —— 在途请求期间外部的新调用也会被误判成重入（实测踩过）。
// AsyncLocalStorage 是 Node 内置、零依赖；陈旧的「回包处理里再发请求」会继承这个上下文。
const reentrancyContext = new AsyncLocalStorage();

/**
 * 创建一条全局请求队列（多账号也共用一条，见 spec §4.5）。
 * @param {object} options
 * @param {(iface: string, args: object) => Promise<any>} options.send 真正发请求的函数（如 requestSync 的绑定）
 * @param {number} [options.minIntervalMs] 两次发送之间的最小间隔，默认 0（不改变现有行为）
 * @param {number} [options.maxRequestsPerCycle] 单轮最多发几个，0 表示不限（默认）
 * @param {() => boolean} [options.isStopped] 停机判定；为 true 时排队中的请求不再发出
 * @param {() => number} [options.now] 时钟（测试可注入）
 * @param {(ms: number) => Promise<void>} [options.wait] 等待（测试可注入）
 * @param {(entry: object) => void} [options.log] 结构化日志出口
 * @returns {{send: Function, beginCycle: Function, snapshot: Function}}
 */
export function createRequestQueue({
  send,
  minIntervalMs = 0,
  maxRequestsPerCycle = 0,
  isStopped = () => false,
  now = () => Date.now(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = () => {},
} = {}) {
  if (typeof send !== "function") throw new TypeError("request queue needs a send function");
  const minInterval = Math.max(0, Number(minIntervalMs) || 0);
  const maxPerCycle = Math.max(0, Math.floor(Number(maxRequestsPerCycle) || 0));

  // 串行执行器：tail 永远指向「队尾」，错误被吞掉以免一条失败毒化整条链。
  let tail = Promise.resolve();
  let lastSentAtMs = null;
  let cycleSentCount = 0;
  let totalSentCount = 0;
  let cycleIfaces = [];
  const records = [];

  function stoppedError() {
    const error = new Error("automation stopped: queued request is not sent");
    error.code = REQUEST_QUEUE_STOPPED;
    return error;
  }

  function budgetError() {
    const error = new Error("request queue budget exceeded: cycle limit " + maxPerCycle);
    error.code = REQUEST_QUEUE_BUDGET_EXCEEDED;
    return error;
  }

  function enqueue(task) {
    const result = tail.then(() => task());
    tail = result.then(() => undefined, () => undefined);
    return result;
  }

  async function execute(iface, args, meta) {
    if (maxPerCycle > 0 && cycleSentCount >= maxPerCycle) {
      log({ step: "requestQueueBudgetExceeded", iface, cycleSentCount, maxRequestsPerCycle: maxPerCycle });
      throw budgetError();
    }
    if (minInterval > 0 && lastSentAtMs != null) {
      const waitMs = minInterval - (now() - lastSentAtMs);
      if (waitMs > 0) await wait(waitMs);
    }
    if (isStopped()) throw stoppedError();
    cycleSentCount += 1;
    totalSentCount += 1;
    cycleIfaces.push(iface);
    const startedAtMs = now();
    lastSentAtMs = startedAtMs;
    return reentrancyContext.run({ inQueueTask: true }, async () => {
      try {
        const value = await send(iface, args, meta);
        records.push({ iface, startedAtMs, durationMs: now() - startedAtMs, ok: true });
        return value;
      } catch (error) {
        records.push({
          iface,
          startedAtMs,
          durationMs: now() - startedAtMs,
          ok: false,
          message: String(error?.message || error),
        });
        throw error;
      }
    });
  }

  async function sendRequest(iface, args, meta) {
    // 重入（回包处理里追加请求）：直接执行，不排到自己后面，否则死锁。
    if (reentrancyContext.getStore()?.inQueueTask === true) return execute(iface, args, meta);
    return enqueue(() => execute(iface, args, meta));
  }

  return {
    send: sendRequest,
    /** 新一轮开始：重置单轮预算与记账（调用方每轮开始调一次）。 */
    beginCycle() {
      cycleSentCount = 0;
      cycleIfaces = [];
    },
    /** 只读快照：策略配置 + 本轮/累计发送数 + 最近 20 条记录（供状态页显示）。 */
    snapshot() {
      return {
        minIntervalMs: minInterval,
        maxRequestsPerCycle: maxPerCycle,
        cycleSentCount,
        totalSentCount,
        cycleIfaces: [...cycleIfaces],
        lastRecords: records.slice(-20),
      };
    },
  };
}

// ── 运行期激活（RQ-1）──
// 所有业务模块都通过 requestSync 发请求。主文件 main() 里用 runWithRequestQueue 激活一条队列后，
// requestSync 会自动把请求交给它（调用点一行不改）。
// 用 AsyncLocalStorage 而不是模块级 setter：主文件被 ?cache-bust 成多份时每份各自独立，
// 单元测试默认不激活 ⇒ 行为与接入前完全一致。
const activeQueueContext = new AsyncLocalStorage();

/** 在本次运行上下文里激活一条请求队列。
 * @template T
 * @param {object} queue
 * @param {() => T} fn
 * @returns {T}
 */
export function runWithRequestQueue(queue, fn) {
  return activeQueueContext.run(queue, fn);
}

/** 当前运行上下文里的请求队列；没有激活则返回 null（此时 requestSync 直接发）。 */
export function getActiveRequestQueue() {
  return activeQueueContext.getStore() || null;
}

// ── RQ-3：环境变量策略（默认 0 = 不改变现有行为）──
export const REQUEST_QUEUE_MIN_INTERVAL_ENV = "AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS";
export const REQUEST_QUEUE_MAX_PER_CYCLE_ENV = "AUTO_REQUEST_QUEUE_MAX_PER_CYCLE";

function nonNegativePolicyNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return Math.floor(number);
}

/**
 * 读请求队列的策略旋钮（来自环境变量；默认 0 = 不改变现有行为）。
 * @param {object} [env]
 * @returns {{minIntervalMs: number, maxRequestsPerCycle: number}}
 */
export function resolveRequestQueuePolicy(env = process.env) {
  return {
    minIntervalMs: nonNegativePolicyNumber(env?.[REQUEST_QUEUE_MIN_INTERVAL_ENV]),
    maxRequestsPerCycle: nonNegativePolicyNumber(env?.[REQUEST_QUEUE_MAX_PER_CYCLE_ENV]),
  };
}
