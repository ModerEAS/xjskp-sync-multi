// 发请求收拢队列（RQ-0）：只测队列本身，不接任何业务调用点。
// 方案：docs/specs/2026-12-09-request-queue/spec.md
// 验收（spec §6 RQ-0）：单测覆盖「串行 / 间隔 / 预算 / 停机 / 重入」，现有测试数字零变化。

import assert from "node:assert/strict";
import test from "node:test";

import {
  REQUEST_QUEUE_BUDGET_EXCEEDED,
  REQUEST_QUEUE_STOPPED,
  createRequestQueue,
  resolveRequestQueuePolicy,
} from "./request-queue.mjs";

test("默认参数 = 零间隔 + 不限预算：不改变现有行为", async () => {
  const calls = [];
  const queue = createRequestQueue({
    send: async (iface, args) => {
      calls.push({ iface, args });
      return { ok: true };
    },
  });
  assert.deepEqual(await queue.send("gs.a.enter", {}), { ok: true });
  assert.deepEqual(await queue.send("gs.b.enter", { x: 1 }), { ok: true });
  assert.deepEqual(calls.map((c) => c.iface), ["gs.a.enter", "gs.b.enter"]);
  // 默认零间隔：不插入任何等待
  assert.equal(queue.snapshot().minIntervalMs, 0);
  assert.equal(queue.snapshot().maxRequestsPerCycle, 0);
});

test("并发调用也串行：同时递 3 张单子，峰值并发为 1", async () => {
  let inFlight = 0;
  let peak = 0;
  const queue = createRequestQueue({
    send: async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return "done";
    },
  });
  const results = await Promise.all([
    queue.send("gs.a.enter", {}),
    queue.send("gs.b.enter", {}),
    queue.send("gs.c.enter", {}),
  ]);
  assert.deepEqual(results, ["done", "done", "done"]);
  assert.equal(peak, 1, "队列必须一次只发一个");
});

test("最小间隔：第二个请求要等够 minIntervalMs（发送时间可断言）", async () => {
  const sentAt = [];
  const sleeps = [];
  let fakeNow = 1000;
  const queue = createRequestQueue({
    minIntervalMs: 100,
    now: () => fakeNow,
    wait: async (ms) => {
      sleeps.push(ms);
      fakeNow += ms;
    },
    send: async () => {
      sentAt.push(fakeNow);
      return true;
    },
  });
  await queue.send("gs.a.enter", {});
  await queue.send("gs.b.enter", {});
  assert.deepEqual(sentAt, [1000, 1100], "第二次必须在第一次满 100ms 之后");
  assert.deepEqual(sleeps, [100]);
});

test("单轮预算：超过 maxRequestsPerCycle 的请求直接拒绝且不发出", async () => {
  const calls = [];
  const logs = [];
  const queue = createRequestQueue({
    maxRequestsPerCycle: 2,
    send: async (iface) => {
      calls.push(iface);
      return true;
    },
    log: (entry) => logs.push(entry),
  });
  queue.beginCycle();
  await queue.send("gs.a.enter", {});
  await queue.send("gs.b.enter", {});
  await assert.rejects(() => queue.send("gs.c.enter", {}), (error) => error.code === REQUEST_QUEUE_BUDGET_EXCEEDED);
  assert.deepEqual(calls, ["gs.a.enter", "gs.b.enter"], "超预算的请求绝不能真的发出去");
  assert.equal(logs.filter((entry) => entry.step === "requestQueueBudgetExceeded").length, 1);
  // 新一轮预算重置后能继续发
  queue.beginCycle();
  await queue.send("gs.d.enter", {});
  assert.deepEqual(calls, ["gs.a.enter", "gs.b.enter", "gs.d.enter"]);
});

test("停机：排队中的请求不再发出（在途的照常完成）", async () => {
  let stopped = false;
  const calls = [];
  let releaseFirst;
  const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
  const queue = createRequestQueue({
    isStopped: () => stopped,
    send: async (iface) => {
      calls.push(iface);
      if (iface === "gs.first.enter") await firstGate;
      return iface;
    },
  });
  const first = queue.send("gs.first.enter", {});
  // 先让第一条真正进入「在途」（send 已开始、卡在 firstGate），再设置停机。
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ["gs.first.enter"], "第一条应该已经在途");
  // 先挂 handler：否则 second 在 await first 期间就被拒，会被判 unhandled rejection。
  const secondOutcome = queue.send("gs.second.enter", {}).then(() => null, (error) => error);
  stopped = true;
  releaseFirst();
  assert.equal(await first, "gs.first.enter", "在途请求照常完成");
  const stoppedError = await secondOutcome;
  assert.ok(stoppedError, "停机后排队的那条必须被拒绝");
  assert.equal(stoppedError.code, REQUEST_QUEUE_STOPPED);
  assert.deepEqual(calls, ["gs.first.enter"], "停机后排队的那条不许发");
});

test("重入：send 内部再调 queue.send 不会死锁", async () => {
  const calls = [];
  const queue = createRequestQueue({
    send: async (iface) => {
      calls.push(iface);
      if (iface === "gs.outer.enter") {
        // 回包处理里追加一个请求（Inner-request-on-response）
        const inner = await queue.send("gs.inner.enter", {});
        return { outer: true, inner };
      }
      return "inner-done";
    },
  });
  const result = await queue.send("gs.outer.enter", {});
  assert.deepEqual(result, { outer: true, inner: "inner-done" });
  assert.deepEqual(calls, ["gs.outer.enter", "gs.inner.enter"]);
  // 队列仍然可用
  assert.equal(await queue.send("gs.after.enter", {}), "inner-done");
});

test("错误原样抛给调用方，队列不被毒化", async () => {
  const queue = createRequestQueue({
    send: async (iface) => {
      if (iface === "gs.bad.enter") throw new Error("boom");
      return "ok";
    },
  });
  await assert.rejects(() => queue.send("gs.bad.enter", {}), /boom/);
  assert.equal(await queue.send("gs.good.enter", {}), "ok");
});

test("记账：snapshot 能看到本轮发了哪些接口与次数", async () => {
  const queue = createRequestQueue({ send: async () => true });
  queue.beginCycle();
  await queue.send("gs.a.enter", {});
  await queue.send("gs.a.enter", {});
  await queue.send("gs.b.enter", {});
  const snapshot = queue.snapshot();
  assert.equal(snapshot.cycleSentCount, 3);
  assert.deepEqual(snapshot.cycleIfaces.sort(), ["gs.a.enter", "gs.a.enter", "gs.b.enter"]);
  assert.equal(snapshot.totalSentCount, 3);
});

test("RQ-3 策略旋钮：环境变量默认 0，非法值按 0，合法值原样进队列", async () => {
  assert.deepEqual(resolveRequestQueuePolicy({}), { minIntervalMs: 0, maxRequestsPerCycle: 0 });
  assert.deepEqual(resolveRequestQueuePolicy({
    AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "3000",
    AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "120",
  }), { minIntervalMs: 3000, maxRequestsPerCycle: 120 });
  assert.deepEqual(resolveRequestQueuePolicy({
    AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "-5",
    AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "abc",
  }), { minIntervalMs: 0, maxRequestsPerCycle: 0 });

  const sent = [];
  const queue = createRequestQueue({
    ...resolveRequestQueuePolicy({
      AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS: "0",
      AUTO_REQUEST_QUEUE_MAX_PER_CYCLE: "2",
    }),
    send: async (iface) => { sent.push(iface); return true; },
  });
  queue.beginCycle();
  await queue.send("gs.a.enter", {});
  await queue.send("gs.b.enter", {});
  await assert.rejects(
    () => queue.send("gs.c.enter", {}),
    (error) => error.code === REQUEST_QUEUE_BUDGET_EXCEEDED,
  );
  assert.deepEqual(sent, ["gs.a.enter", "gs.b.enter"]);
});

test("RQ-3 beginCycle 只清本轮计数，不清累计总数", async () => {
  const queue = createRequestQueue({ send: async () => true });
  queue.beginCycle();
  await queue.send("gs.a.enter", {});
  await queue.send("gs.b.enter", {});
  let snapshot = queue.snapshot();
  assert.equal(snapshot.cycleSentCount, 2);
  assert.equal(snapshot.totalSentCount, 2);
  queue.beginCycle();
  snapshot = queue.snapshot();
  assert.equal(snapshot.cycleSentCount, 0);
  assert.equal(snapshot.totalSentCount, 2);
  assert.deepEqual(snapshot.cycleIfaces, []);
});
