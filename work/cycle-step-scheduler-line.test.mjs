import assert from "node:assert/strict";
import test from "node:test";

import { createScheduledCycleStepRunner } from "./cycle-step-scheduler-line.mjs";

const FALLBACK = { syncValue: { marker: "fallback" }, ran: false };
const FN = () => "task-fn";

test("无调度器时以原参数和原引用直调 runCycleStep", async () => {
  const calls = [];
  const stepOptions = { manageHealth: false };
  const runCycleStep = async (...args) => { calls.push(args); return "direct-value"; };
  const run = createScheduledCycleStepRunner({ accountScheduler: null, runCycleStep });
  const result = await run("module-a", 12345, "errorStep-a", FALLBACK, FN, stepOptions);
  assert.equal(result, "direct-value");
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 4), ["errorStep-a", FALLBACK, FN, stepOptions]);
  assert.equal(calls[0][1], FALLBACK);
  assert.equal(calls[0][2], FN);
  assert.equal(calls[0][3], stepOptions);
});

test("无调度器时 runCycleStep 抛错原样传播且不重试", async () => {
  const boom = new Error("direct-step-failure");
  let calls = 0;
  const run = createScheduledCycleStepRunner({
    accountScheduler: null,
    runCycleStep: async () => { calls += 1; throw boom; },
  });
  await assert.rejects(run("module-a", 1, "errorStep-b", FALLBACK, FN), (error) => error === boom);
  assert.equal(calls, 1);
});

test("调度到期时只传 moduleName/intervalMs/task，并等待任务结果", async () => {
  const events = [];
  const stepOptions = { custom: 1 };
  let taskResult;
  const accountScheduler = {
    async runDue(moduleName, options) {
      events.push(["runDue", moduleName, Object.keys(options)]);
      events.push(["intervalMs", options.intervalMs]);
      taskResult = await options.task();
      events.push(["after-task", taskResult]);
      return { ran: true, value: taskResult };
    },
  };
  const runCycleStep = async (...args) => {
    events.push(["runCycleStep", args[0], args[3]]);
    await Promise.resolve();
    return "scheduled-value";
  };
  const run = createScheduledCycleStepRunner({ accountScheduler, runCycleStep });
  const result = await run("dailySign", 60000, "dailySignError", FALLBACK, FN, stepOptions);
  assert.equal(result, "scheduled-value");
  assert.deepEqual(events, [
    ["runDue", "dailySign", ["intervalMs", "task"]],
    ["intervalMs", 60000],
    ["runCycleStep", "dailySignError", stepOptions],
    ["after-task", "scheduled-value"],
  ]);
  assert.equal(taskResult, "scheduled-value");
});

test("ran=true 时 scheduled.value 为 falsy 也原样返回，不退回 fallback", async () => {
  for (const value of [undefined, null, 0, "", false]) {
    const accountScheduler = { runDue: async (_moduleName, options) => ({ ran: true, value: await options.task() }) };
    const run = createScheduledCycleStepRunner({ accountScheduler, runCycleStep: async () => value });
    const result = await run("module-a", 1, "errorStep-d", FALLBACK, FN);
    assert.equal(result, value);
    assert.notEqual(result, FALLBACK);
  }
});

test("未到期时返回同一个 fallback 引用且不执行 task/runCycleStep", async () => {
  let taskCalls = 0;
  let stepCalls = 0;
  const accountScheduler = {
    runDue: async () => { taskCalls += 1; return { ran: false, value: { shouldNotEscape: true } }; },
  };
  const run = createScheduledCycleStepRunner({
    accountScheduler,
    runCycleStep: async () => { stepCalls += 1; return "must-not-run"; },
  });
  const result = await run("module-b", 999, "errorStep-e", FALLBACK, FN, { x: 1 });
  assert.equal(result, FALLBACK);
  assert.equal(taskCalls, 1);
  assert.equal(stepCalls, 0);
});

test("runDue 拒绝时原错误传播，不返回 fallback 也不调用任务", async () => {
  const boom = new Error("scheduler-failure");
  let taskCalls = 0;
  let stepCalls = 0;
  const accountScheduler = {
    runDue: async (_moduleName, options) => { taskCalls += 1; opts = options; throw boom; },
  };
  let opts;
  const run = createScheduledCycleStepRunner({
    accountScheduler,
    runCycleStep: async () => { stepCalls += 1; return "must-not-run"; },
  });
  await assert.rejects(run("module-c", 1, "errorStep-f", FALLBACK, FN), (error) => error === boom);
  assert.equal(taskCalls, 1);
  assert.equal(stepCalls, 0);
  assert.equal(typeof opts.task, "function");
});

test("task 执行 runCycleStep 拒绝时原错误传播且不重试", async () => {
  const boom = new Error("task-failure");
  let stepCalls = 0;
  const accountScheduler = { runDue: async (_moduleName, options) => ({ ran: true, value: await options.task() }) };
  const run = createScheduledCycleStepRunner({
    accountScheduler,
    runCycleStep: async () => { stepCalls += 1; throw boom; },
  });
  await assert.rejects(run("module-d", 1, "errorStep-g", FALLBACK, FN), (error) => error === boom);
  assert.equal(stepCalls, 1);
});

test("未传 stepOptions 时每次调用各自获得新的空对象", async () => {
  const seen = [];
  const runCycleStep = async (...args) => { seen.push(args[3]); return "ok"; };
  const run = createScheduledCycleStepRunner({ accountScheduler: null, runCycleStep });
  await run("module-e", 1, "errorStep-h", FALLBACK, FN);
  await run("module-e", 1, "errorStep-h", FALLBACK, FN);
  assert.deepEqual(seen, [{}, {}]);
  assert.notEqual(seen[0], seen[1]);
});
