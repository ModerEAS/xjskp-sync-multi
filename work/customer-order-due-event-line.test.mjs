import assert from "node:assert/strict";
import test from "node:test";

import { createCustomerOrderDueEventHandler } from "./customer-order-due-event-line.mjs";

const TIME_CONTEXT = Object.freeze({
  nowMs: 1000,
  localNowMs: 980,
  timeTrusted: true,
  clockSource: "server",
  timeAuthorityReason: "sample",
});
const DEFAULT_SNAPSHOTS = [
  { nextGenTimeMs: 1000, dueAtMs: 5000, awaitingNextGenTime: false, generationToFirstActionMs: 101, latencyMetricBasis: "before" },
  { generationToFirstActionMs: 111, latencyMetricBasis: "snap2" },
  { generationToFirstActionMs: 222, latencyMetricBasis: "snap3" },
  { latencyMetricBasis: "snap4" },
  { generationToFirstActionMs: 333, latencyMetricBasis: "snap5" },
];
// 后续调用（重试/嵌套）继续得到带完整 before 字段的不同对象；真实 scheduler 每次也会返回新快照。
for (const snapshot of DEFAULT_SNAPSHOTS) {
  if (!Object.hasOwn(snapshot, "nextGenTimeMs")) {
    snapshot.nextGenTimeMs = 1000;
    snapshot.dueAtMs = 5000;
    snapshot.awaitingNextGenTime = false;
  }
}
for (let i = DEFAULT_SNAPSHOTS.length; i < 12; i += 1) {
  DEFAULT_SNAPSHOTS.push({ nextGenTimeMs: 1000, dueAtMs: 5000, awaitingNextGenTime: false, generationToFirstActionMs: 400 + i, latencyMetricBasis: "pool-" + i });
}

function makeHarness(config = {}) {
  const S0 = { id: "S0" };
  const S1 = { id: "S1" };
  const S3 = { id: "S3" };
  let current = config.initialSync || S0;
  const events = [];
  const logs = [];
  const submitCalls = [];
  const setCalls = [];
  const snapshotCalls = [];
  const snapshots = config.snapshots || DEFAULT_SNAPSHOTS;
  let getCount = 0;
  let enabledCalls = 0;
  let logAttempt = 0;
  let snapshotIndex = 0;
  const ws = { ws: true };
  const gsToken = "token-placeholder";
  const cycle = 23;
  const options = { fromTestOptions: 1 };
  const flowerNames = { flower: "fixture" };
  const teamOrderRuntime = { team: true };
  const automationState = { automation: true };
  const recordCycleError = (...args) => { events.push(["record", ...args]); };
  const context = Object.assign({}, TIME_CONTEXT, config.timeContext || {});
  const scheduler = {
    observeSync(arg) { events.push(["observeSync", arg]); return config.onObserveSync?.(arg); },
    snapshot() {
      const index = snapshotIndex;
      snapshotIndex += 1;
      const snap = snapshots[Math.min(index, snapshots.length - 1)];
      snapshotCalls.push(snap);
      events.push(["snapshot", index]);
      const hook = config.onSnapshot?.(index, snap);
      if (hook instanceof Error) throw hook;
      return snap;
    },
    dueInMs(arg) {
      events.push(["dueInMs", arg]);
      const value = typeof config.dueInMs === "function" ? config.dueInMs(arg, h) : config.dueInMs;
      return value === undefined ? 0 : value;
    },
  };
  let h;
  const isEnabled = () => {
    enabledCalls += 1;
    events.push(["isEnabled"]);
    config.onEnabled?.(h);
    return config.enabled !== false;
  };
  const getTimeContext = (sync, opts) => {
    events.push(["getTimeContext", sync, opts]);
    return context;
  };
  const getNextGenTimeMs = (sync) => {
    events.push(["getNextGenTimeMs", sync]);
    return config.nextGenTimeMs === undefined ? 1000 : config.nextGenTimeMs;
  };
  h = {
    ws, gsToken, cycle, options, flowerNames, teamOrderRuntime, automationState, recordCycleError, scheduler,
    events, logs, submitCalls, setCalls, snapshotCalls,
    current: () => current,
    mutateSync: (value) => { current = value; },
    getCount: () => getCount,
    enabledCalls: () => enabledCalls,
    logAttempts: () => logAttempt,
    processed: Object.hasOwn(config, "processed") ? config.processed : { syncValue: S1, actionCount: 7 },
    consoleLog(line) {
      logAttempt += 1;
      const parsed = JSON.parse(line);
      if (config.shouldFailLog?.(logAttempt, parsed)) throw config.logError || new Error("log failed");
      logs.push(parsed);
      events.push(["log", logs.length]);
    },
  };
  Object.assign(h, { S0, S1, S3 });
  if (config.onSet) {
    h.onSetHook = config.onSet;
  }
  const controller = createCustomerOrderDueEventHandler({
    ws, gsToken, cycle, options, flowerNames, teamOrderRuntime, automationState,
    customerOrderScheduler: scheduler,
    recordCycleError,
    getSyncValue: () => { getCount += 1; return current; },
    setSyncValue: (value) => {
      events.push(["set", value]);
      setCalls.push(value);
      config.onSet?.(value, h);
      current = value;
    },
    isCustomerOrderGenerationDuringWaitEnabled: isEnabled,
    getCustomerOrderTimeContext: getTimeContext,
    getCustomerOrderNextGenTimeMs: getNextGenTimeMs,
    autoSubmitCustomerOrders: async (...args) => {
      submitCalls.push(args);
      events.push(["submit"]);
      if (config.onSubmit) return await config.onSubmit(args, h);
      return h.processed;
    },
  });
  h.run = (trigger = "natural-due") => controller.processCustomerOrderDueEvent(trigger);
  return h;
}

async function withHarness(config, run) {
  const originalLog = console.log;
  const h = makeHarness(config);
  console.log = (line) => h.consoleLog(line);
  try {
    return await run(h);
  } finally {
    console.log = originalLog;
  }
}

test("禁用时只探一次 enabled，不读取同步/不调调度或提交", async () => {
  await withHarness({ enabled: false }, async (h) => {
    assert.equal(await h.run(), undefined);
    assert.deepEqual(h.events, [["isEnabled"]]);
    assert.equal(h.getCount(), 0);
    assert.equal(h.submitCalls.length, 0);
    assert.equal(h.logs.length, 0);
  });
});

test("提交挂起期间 inFlight 为真：重入立即返回，不探 enabled、不新增副作用；完成后可再跑", async () => {
  let release;
  let submitted = 0;
  await withHarness({
    onSubmit: async (args, h) => {
      submitted += 1;
      if (submitted === 1) return await new Promise((resolve) => { release = resolve; });
      return { syncValue: h.S1, actionCount: 1 };
    },
  }, async (h) => {
    const first = h.run("first");
    const beforeSecond = h.events.length;
    assert.equal(await h.run("second"), undefined);
    assert.equal(h.events.length, beforeSecond);
    assert.equal(h.enabledCalls(), 1);
    assert.equal(h.submitCalls.length, 1);
    release({ syncValue: h.S1, actionCount: 7 });
    await first;
    assert.equal(h.submitCalls.length, 1);
    await h.run("third");
    assert.equal(h.submitCalls.length, 2);
    assert.equal(h.enabledCalls(), 2);
  });
});

test("inFlight 要到通过全部闸门后才置位：onEnabled 内同步重入会被放行", async () => {
  let enabledCalls = 0;
  let submitCalls = 0;
  await withHarness({
    onEnabled: (h) => {
      enabledCalls += 1;
      if (enabledCalls === 1) h.nested = h.run("nested-during-enabled");
    },
    onSubmit: async (args, h) => {
      submitCalls += 1;
      return { syncValue: h.S1, actionCount: 1 };
    },
  }, async (h) => {
    await h.run("outer");
    await h.nested;
    assert.equal(submitCalls, 2);
    assert.equal(h.enabledCalls(), 2);
    assert.equal(h.logs.length, 4);
  });
});

test("nextGen 有限/NaN/Infinity 原样映射 observeSync", async () => {
  for (const [value, expected] of [
    [4321, { nextGenTimeMs: 4321, nextGenTimeInvalid: false, nowMs: 1000 }],
    [NaN, { nextGenTimeMs: null, nextGenTimeInvalid: true, nowMs: 1000 }],
    [Infinity, { nextGenTimeMs: null, nextGenTimeInvalid: false, nowMs: 1000 }],
  ]) {
    await withHarness({ nextGenTimeMs: value, dueInMs: 5 }, async (h) => {
      await h.run();
      const observe = h.events.find((event) => event[0] === "observeSync");
      assert.deepEqual(observe[1], expected);
    });
  }
});

test("before 缺 nextGenTimeMs(null/undefined) 或 awaitingNextGenTime 为真即返回", async () => {
  for (const before of [
    { nextGenTimeMs: null, awaitingNextGenTime: false },
    { nextGenTimeMs: undefined, awaitingNextGenTime: false },
    { nextGenTimeMs: 10, awaitingNextGenTime: true },
  ]) {
    await withHarness({ snapshots: [before, before], dueInMs: 0 }, async (h) => {
      assert.equal(await h.run(), undefined);
      assert.equal(h.events.filter((event) => event[0] === "snapshot").length, 1);
      assert.equal(h.events.some((event) => event[0] === "dueInMs"), false);
      assert.equal(h.submitCalls.length, 0);
      assert.equal(h.setCalls.length, 0);
      assert.equal(h.getCount(), 2);
      assert.equal(h.logs.length, 0);
    });
  }
});

test("dueInMs 正数或 Infinity 早退；0/负数/NaN 继续", async () => {
  for (const value of [1, Infinity]) {
    await withHarness({ dueInMs: value }, async (h) => {
      assert.equal(await h.run(), undefined);
      assert.equal(h.submitCalls.length, 0);
      assert.equal(h.logs.length, 0);
      assert.equal(h.setCalls.length, 0);
    });
  }
  for (const value of [0, -1, NaN]) {
    await withHarness({ dueInMs: value }, async (h) => {
      await h.run();
      assert.equal(h.submitCalls.length, 1);
      assert.equal(h.logs[0].dueInMs !== undefined, true);
    });
  }
});

test("dueInMs 入参逐字段保持原对象与 allowInitialGeneration:false", async () => {
  await withHarness({}, async (h) => {
    await h.run();
    const due = h.events.find((event) => event[0] === "dueInMs")[1];
    assert.deepEqual(due, {
      actionTime: Object.assign({}, TIME_CONTEXT, {}),
      nowMs: 1000,
      clockSource: "server",
      timeTrusted: true,
      allowInitialGeneration: false,
    });
  });
});

test("happy path 全序、两次日志精确字段、五个不同 snapshot 与 truthy 写回", async () => {
  await withHarness({}, async (h) => {
    assert.equal(await h.run("natural-due"), undefined);
    assert.deepEqual(h.events.map((event) => event[0]), [
      "isEnabled", "getTimeContext", "getNextGenTimeMs", "observeSync", "snapshot", "dueInMs",
      "log", "submit", "set", "snapshot", "snapshot", "snapshot", "snapshot", "log",
    ]);
    assert.equal(h.snapshotCalls.length, 5);
    const [before, snap2, snap3, snap4, snap5] = DEFAULT_SNAPSHOTS;
    assert.equal(h.snapshotCalls[0], before);
    assert.equal(h.snapshotCalls[1], snap2);
    assert.equal(h.snapshotCalls[2], snap3);
    assert.equal(h.snapshotCalls[3], snap4);
    assert.equal(h.snapshotCalls[4], snap5);
    assert.deepEqual(h.logs[0], {
      step: "customerOrderDueEvent",
      event: "customer-order-next-generation-due",
      trigger: "natural-due",
      dueInMs: 0,
      nowMs: 1000,
      localNowMs: 980,
      timeTrusted: true,
      clockSource: "server",
      timeAuthorityReason: "sample",
      nextGenTimeMs: before.nextGenTimeMs,
      dueAtMs: before.dueAtMs,
      customerOrderScheduler: before,
    });
    assert.deepEqual(h.logs[1], {
      step: "customerOrderDueEventHandled",
      event: "customer-order-next-generation-processed",
      trigger: "natural-due",
      actionCount: 7,
      generationToFirstActionMs: snap2.generationToFirstActionMs,
      generationToFirstActionRequestStartMs: snap3.generationToFirstActionMs,
      latencyMetricBasis: snap4.latencyMetricBasis,
      customerOrderScheduler: snap5,
    });
    assert.deepEqual(h.setCalls, [h.S1]);
    assert.equal(h.current(), h.S1);
    assert.equal(h.getCount(), 3);
  });
});

test("processed.syncValue 为 falsy(含缺 processed)时，回退读取 await 之后的当前同步再 set", async () => {
  for (const processed of [undefined, null, { syncValue: 0, actionCount: 0 }, { syncValue: "", actionCount: 0 }, { syncValue: false }]) {
    await withHarness({
      onSubmit: async (args, h) => { h.mutateSync(h.S3); return processed; },
    }, async (h) => {
      await h.run("falsy");
      assert.deepEqual(h.setCalls, [h.S3]);
      assert.equal(h.current(), h.S3);
      assert.equal(h.getCount(), 4);
      assert.equal(h.logs[1].actionCount, processed?.actionCount || 0);
    });
  }
});

test("autoSubmit 参数精确：新 options 对象含四个覆盖键、原 options 不变、同步取调用时值", async () => {
  await withHarness({}, async (h) => {
    await h.run("args");
    assert.equal(h.submitCalls.length, 1);
    const args = h.submitCalls[0];
    assert.equal(args.length, 7);
    assert.equal(args[0], h.ws);
    assert.equal(args[1], h.gsToken);
    assert.equal(args[2], h.S0);
    assert.equal(args[3], h.cycle);
    assert.equal(args[4], h.teamOrderRuntime);
    assert.equal(args[6], h.automationState);
    assert.notEqual(args[5], h.options);
    assert.deepEqual(args[5], {
      fromTestOptions: 1,
      flowerNames: h.flowerNames,
      customerOrderScheduler: h.scheduler,
      recordCycleError: h.recordCycleError,
    });
    assert.deepEqual(h.options, { fromTestOptions: 1 });
  });
});

test("autoSubmit 同步抛错/异步拒绝原样传播，不 setter/不第二条日志，finally 复位可重试", async () => {
  const boom = new Error("submit failed");
  let calls = 0;
  await withHarness({
    onSubmit: async (args, h) => {
      calls += 1;
      if (calls === 1) throw boom;
      return { syncValue: h.S1, actionCount: 2 };
    },
  }, async (h) => {
    await assert.rejects(h.run("first"), (error) => error === boom);
    assert.equal(h.logs.length, 1);
    assert.equal(h.setCalls.length, 0);
    assert.equal(h.snapshotCalls.length, 1);
    await h.run("second");
    assert.equal(calls, 2);
    assert.deepEqual(h.setCalls, [h.S1]);
    assert.equal(h.logs.length, 3);
  });
});

test("setter 抛错原样传播，无第二条日志，finally 复位可重试", async () => {
  const boom = new Error("setter failed");
  let calls = 0;
  await withHarness({
    onSet: () => { calls += 1; if (calls === 1) throw boom; },
  }, async (h) => {
    await assert.rejects(h.run("first"), (error) => error === boom);
    assert.equal(h.logs.length, 1);
    assert.equal(h.setCalls.length, 1);
    assert.equal(h.getCount(), 3);
    await h.run("second");
    assert.equal(calls, 2);
    assert.equal(h.logs.length, 3);
    assert.equal(h.current(), h.S1);
  });
});

test("第一条日志抛错：不调用 submit，finally 复位；下一次可成功", async () => {
  const boom = new Error("first log failed");
  await withHarness({ shouldFailLog: (attempt) => attempt === 1, logError: boom }, async (h) => {
    await assert.rejects(h.run("first"), (error) => error === boom);
    assert.equal(h.submitCalls.length, 0);
    assert.equal(h.logs.length, 0);
    assert.equal(h.setCalls.length, 0);
    await h.run("second");
    assert.equal(h.submitCalls.length, 1);
    assert.equal(h.logs.length, 2);
    assert.equal(h.current(), h.S1);
  });
});

test("第二条日志抛错：setter 已执行、错误原样传播、finally 复位后下一次可成功", async () => {
  const boom = new Error("second log failed");
  await withHarness({ shouldFailLog: (attempt) => attempt === 2, logError: boom }, async (h) => {
    await assert.rejects(h.run("first"), (error) => error === boom);
    assert.equal(h.submitCalls.length, 1);
    assert.deepEqual(h.setCalls, [h.S1]);
    assert.equal(h.logs.length, 1);
    assert.equal(h.current(), h.S1);
    await h.run("second");
    assert.equal(h.submitCalls.length, 2);
    assert.equal(h.logs.length, 3);
  });
});

test("snapshot 抛错在置 inFlight 前传播，不提交；之后可再调用", async () => {
  const boom = new Error("snapshot failed");
  let fail = true;
  await withHarness({ onSnapshot: () => (fail ? boom : null) }, async (h) => {
    await assert.rejects(h.run("first"), (error) => error === boom);
    assert.equal(h.submitCalls.length, 0);
    assert.equal(h.logs.length, 0);
    assert.equal(h.getCount(), 2);
    fail = false;
    await h.run("second");
    assert.equal(h.submitCalls.length, 1);
  });
});

test("isCustomerOrderGenerationDuringWaitEnabled 抛错原样传播，不读取同步", async () => {
  const boom = new Error("enabled failed");
  await withHarness({ onEnabled: () => { throw boom; } }, async (h) => {
    await assert.rejects(h.run(), (error) => error === boom);
    assert.equal(h.getCount(), 0);
    assert.equal(h.submitCalls.length, 0);
    assert.deepEqual(h.events, [["isEnabled"]]);
  });
});

test("同一控制器连续两次成功调用不泄漏 inFlight，日志 trigger 各自保留", async () => {
  await withHarness({}, async (h) => {
    await h.run("one");
    await h.run("two");
    assert.equal(h.submitCalls.length, 2);
    assert.equal(h.logs.length, 4);
    assert.equal(h.logs[0].trigger, "one");
    assert.equal(h.logs[2].trigger, "two");
  });
});

test("due>0 早退不残留 inFlight，状态改为 0 后同一实例可继续", async () => {
  let due = 5;
  await withHarness({ dueInMs: () => due }, async (h) => {
    assert.equal(await h.run("blocked"), undefined);
    assert.equal(h.submitCalls.length, 0);
    assert.equal(h.logs.length, 0);
    due = 0;
    await h.run("now-due");
    assert.equal(h.submitCalls.length, 1);
    assert.equal(h.logs[0].trigger, "now-due");
    assert.equal(h.current(), h.S1);
  });
});

test("before.nextGenTimeMs 为 NaN 不等于 null：不早退，按旧行为进入 dueInMs", async () => {
  const snapshot = { nextGenTimeMs: NaN, dueAtMs: 5000, awaitingNextGenTime: false, generationToFirstActionMs: 1, latencyMetricBasis: "nan-before" };
  await withHarness({ snapshots: [snapshot, ...DEFAULT_SNAPSHOTS.slice(1)] }, async (h) => {
    await h.run("nan-next");
    assert.equal(h.submitCalls.length, 1);
    assert.equal(h.events.some((event) => event[0] === "dueInMs"), true);
  });
});
