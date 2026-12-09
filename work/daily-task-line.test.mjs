// DI-2 每日任务专项用例：进入重试时间戳 + 动作失败冷却表都由调用方注入。
// 四条口径：冷却生效 / 冷却解除 / 两份状态互不共享 / 漏传当场炸且没发请求；
// 另外单独覆盖「进入重试时间戳」——它的语义是「上次尝试进入的时间」，不是冷却表，
// 所以读写方式不同（要写回状态对象），必须与失败冷却表放在同一份状态里一起搬。

import assert from "node:assert/strict";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { DAILY_TASK_IFACES } from "./daily-task-config.mjs";
import { autoHandleDailyTasks } from "./daily-task-line.mjs";

const NOW = Date.parse("2026-12-03T23:30:00+08:00");
const TODAY_U_TIME = "2026-12-03T00:00:05.000Z";
const YESTERDAY_U_TIME = "2026-12-02T00:00:05.000Z";
const TOKEN = "test-token";

/** 当日任务数据：30060001 可领、宝箱 1 档可开。口径对齐 daily-task-state.test.mjs。 */
function makeSync(overrides = {}) {
  return {
    taskTot: {
      dly: {
        uTime: TODAY_U_TIME,
        score: 65,
        taskMap: {
          30060001: { targetCnt: 30 },
          30140001: { targetCnt: 100 },
          30150001: { targetCnt: 40 },
        },
        progress: { 3006: 30, 3014: 40, 3015: 40 },
        recvMap: { 3015: 1 },
        boxes: { 0: 1 },
        ...overrides,
      },
    },
  };
}

/** 记录请求序列的假 ws；failIfaces 里的接口一律抛错，其余成功。 */
function makeWs(failIfaces = []) {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      if (failIfaces.includes(iface)) throw new Error(`${iface} failed: 服务端拒绝`);
      return { v: {} };
    },
  };
}

function count(ws, iface) {
  return ws.calls.filter((call) => call.iface === iface).length;
}

const OPTIONS = { nowMs: NOW };

test("daily task: a failed action writes a cooldown into the injected state", async () => {
  const state = createAutomationState();
  const ws = makeWs([DAILY_TASK_IFACES.recv]);

  const result = await autoHandleDailyTasks(ws, TOKEN, makeSync(), 1, OPTIONS, state);

  assert.equal(count(ws, DAILY_TASK_IFACES.recv), 1);
  assert.equal(result.failedActions.length, 1);
  assert.equal(state.dailyTaskFailureUntil.size, 1);
  const blockedUntil = [...state.dailyTaskFailureUntil.values()][0];
  assert.equal(typeof blockedUntil, "number");
  assert.ok(blockedUntil > Date.now(), "冷却解禁时间必须在将来");
  // 进入重试时间戳没被动过（这份同步包不是隔日数据，不需要进面板）。
  assert.equal(state.dailyTaskEnterAttemptAtMs, 0);
});

test("daily task: a cooldown in the injected state suppresses the next round", async () => {
  const state = createAutomationState();
  const failingWs = makeWs([DAILY_TASK_IFACES.recv]);
  await autoHandleDailyTasks(failingWs, TOKEN, makeSync(), 1, OPTIONS, state);
  assert.equal(count(failingWs, DAILY_TASK_IFACES.recv), 1);

  // 同一份 state 立刻再跑一轮：冷却未过期 ⇒ 该动作一个请求都不许发。
  const secondWs = makeWs();
  const second = await autoHandleDailyTasks(secondWs, TOKEN, makeSync(), 2, OPTIONS, state);

  assert.equal(count(secondWs, DAILY_TASK_IFACES.recv), 0);
  assert.equal(second.receivedCount, 0);
  assert.equal(second.failedActions.length, 0);
});

test("daily task: expiring the cooldown lets the next round request again", async () => {
  const state = createAutomationState();
  const failingWs = makeWs([DAILY_TASK_IFACES.recv]);
  await autoHandleDailyTasks(failingWs, TOKEN, makeSync(), 1, OPTIONS, state);

  // 把冷却时间改到过去，模拟「冷却已过期」。
  const [key] = [...state.dailyTaskFailureUntil.keys()];
  state.dailyTaskFailureUntil.set(key, Date.now() - 1);

  const secondWs = makeWs();
  const second = await autoHandleDailyTasks(secondWs, TOKEN, makeSync(), 2, OPTIONS, state);

  assert.equal(count(secondWs, DAILY_TASK_IFACES.recv), 1);
  assert.equal(second.receivedCount, 1);
  assert.equal(second.failedActions.length, 0);
});

test("daily task: two different states do not share any cooldown", async () => {
  const firstState = createAutomationState();
  const failingWs = makeWs([DAILY_TASK_IFACES.recv]);
  await autoHandleDailyTasks(failingWs, TOKEN, makeSync(), 1, OPTIONS, firstState);
  assert.equal(firstState.dailyTaskFailureUntil.size, 1);

  // 另一份 state 必须看不到上一份写入的冷却（证明状态没有被做成模块级单例）。
  const secondState = createAutomationState();
  assert.equal(secondState.dailyTaskFailureUntil.size, 0);
  assert.equal(secondState.dailyTaskEnterAttemptAtMs, 0);
  const secondWs = makeWs();
  const second = await autoHandleDailyTasks(secondWs, TOKEN, makeSync(), 1, OPTIONS, secondState);

  assert.equal(count(secondWs, DAILY_TASK_IFACES.recv), 1);
  assert.equal(second.receivedCount, 1);
});

test("daily task: a missing state throws before any request is sent", async () => {
  const ws = makeWs();

  await assert.rejects(
    () => autoHandleDailyTasks(ws, TOKEN, makeSync(), 1, OPTIONS, undefined),
    (error) => error instanceof TypeError,
  );
  // 关键：抛错必须发生在发请求之前，否则就成了「请求已发出、冷却没记上」。
  assert.equal(ws.calls.length, 0);
});

test("daily task: the enter-attempt timestamp is written back to the same injected state", async () => {
  // 隔日数据 ⇒ needsEnter ⇒ 先发一次进面板请求。
  const state = createAutomationState();
  const ws = makeWs();
  const result = await autoHandleDailyTasks(ws, TOKEN, makeSync({ uTime: YESTERDAY_U_TIME }), 1, OPTIONS, state);

  assert.equal(result.entered, true);
  assert.equal(count(ws, DAILY_TASK_IFACES.enter), 1);
  assert.ok(state.dailyTaskEnterAttemptAtMs > 0, "进入尝试时间必须写回状态对象");
  assert.ok(Date.now() - state.dailyTaskEnterAttemptAtMs < 60_000, "写回的应当是刚刚的时间");
});

test("daily task: the enter retry window is read from the injected state", async () => {
  const state = createAutomationState();
  const firstWs = makeWs();
  await autoHandleDailyTasks(firstWs, TOKEN, makeSync({ uTime: YESTERDAY_U_TIME }), 1, OPTIONS, state);
  assert.equal(count(firstWs, DAILY_TASK_IFACES.enter), 1);

  // 重试窗口内：状态里记着刚才试过 ⇒ 不再进面板。
  const secondWs = makeWs();
  const second = await autoHandleDailyTasks(secondWs, TOKEN, makeSync({ uTime: YESTERDAY_U_TIME }), 2, OPTIONS, state);
  assert.equal(count(secondWs, DAILY_TASK_IFACES.enter), 0);
  assert.equal(second.entered, false);

  // 把时间戳挪到窗口外 ⇒ 重新允许进面板。
  state.dailyTaskEnterAttemptAtMs = Date.now() - (5 * 60 * 1000 + 1_000);
  const thirdWs = makeWs();
  const third = await autoHandleDailyTasks(thirdWs, TOKEN, makeSync({ uTime: YESTERDAY_U_TIME }), 3, OPTIONS, state);
  assert.equal(count(thirdWs, DAILY_TASK_IFACES.enter), 1);
  assert.equal(third.entered, true);
});

test("daily task: one call writes both state fields into the same object", async () => {
  // 这条用例专门证明「进入重试」与「动作失败冷却」没有被拆到两份状态里：
  // 同一次调用里既写进了进入尝试时间，又写进了动作失败冷却。
  const state = createAutomationState();
  const ws = makeWs([DAILY_TASK_IFACES.recv]);
  await autoHandleDailyTasks(ws, TOKEN, makeSync({ uTime: YESTERDAY_U_TIME }), 1, OPTIONS, state);

  assert.equal(count(ws, DAILY_TASK_IFACES.enter), 1);
  assert.ok(state.dailyTaskEnterAttemptAtMs > 0);
  assert.equal(state.dailyTaskFailureUntil.size, 1);
});
