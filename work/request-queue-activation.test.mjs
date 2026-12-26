// RQ-1 接入专项：requestSync 在「激活队列」与「未激活」两种上下文下的行为。
//
// 关键约束（spec §3）：调用方写法零改动 —— 原来 await requestSync(ws, gsToken, iface, args)，
// 激活队列后同一句调用自动过队列；没激活时（单元测试、一次性命令）行为与接入前完全一致。

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import { requestSync, requestSyncNow } from "./game-protocol-gateway.mjs";
import { requestSyncNowRaw } from "./game-protocol-gateway.mjs";
import {
  REQUEST_QUEUE_BUDGET_EXCEEDED,
  createRequestQueue,
  getActiveRequestQueue,
  runWithRequestQueue,
} from "./request-queue.mjs";
import { getDryrunSourceFiles, readDryrunSourceBundle } from "./fixtures/dryrun-source-bundle.mjs";

function makeWs() {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      return { v: { ok: 1 }, m: null };
    },
  };
}

function makeQueue(extra = {}) {
  return createRequestQueue({
    send: (iface, args, meta) => (meta?.options?.raw === true ? requestSyncNowRaw : requestSyncNow)(
      meta?.ws,
      meta?.gsToken,
      iface,
      args,
      meta?.errorPrefix,
      meta?.options,
    ),
    ...extra,
  });
}

test("未激活队列时 requestSync 直接发（单元测试/一次性命令行为零变化）", async () => {
  const ws = makeWs();
  const result = await requestSync(ws, "tok", "gs.test.enter", {});
  assert.equal(ws.calls.length, 1);
  assert.equal(ws.calls[0].iface, "gs.test.enter");
  assert.equal(result.value.ok, 1);
});

test("激活队列后同一句 requestSync 自动过队列，并被记账", async () => {
  const ws = makeWs();
  const queue = makeQueue();
  await runWithRequestQueue(queue, async () => {
    await requestSync(ws, "tok", "gs.a.enter", {});
    await requestSync(ws, "tok", "gs.b.enter", {});
  });
  assert.equal(ws.calls.length, 2);
  const snapshot = queue.snapshot();
  assert.equal(snapshot.cycleSentCount, 2);
  assert.deepEqual(snapshot.cycleIfaces, ["gs.a.enter", "gs.b.enter"]);
});

test("队列预算用尽时 requestSync 抛出同样的错误，且请求没发出去", async () => {
  const ws = makeWs();
  const queue = makeQueue({ maxRequestsPerCycle: 1 });
  queue.beginCycle();
  await runWithRequestQueue(queue, async () => {
    await requestSync(ws, "tok", "gs.a.enter", {});
    await assert.rejects(
      () => requestSync(ws, "tok", "gs.b.enter", {}),
      (error) => error.code === REQUEST_QUEUE_BUDGET_EXCEEDED,
    );
  });
  assert.equal(ws.calls.length, 1, "超预算的那条绝不能真的发出去");
});

test("业务错误原样穿透队列（调用方的 catch 不用改）", async () => {
  const ws = {
    async request() {
      throw new Error("game rejected");
    },
  };
  const queue = makeQueue();
  await runWithRequestQueue(queue, async () => {
    await assert.rejects(() => requestSync(ws, "tok", "gs.bad.enter", {}), /game rejected/);
  });
  assert.equal(queue.snapshot().lastRecords.at(-1).ok, false, "失败也要记账");
});

test("raw 模式返回原始回包，不洗不抛（业务点自己判断部分失败）", async () => {
  const raw = { RAW_MARK: true, v: {}, m: { errMsg: { code: 12 } } };
  const ws = { async request() { return raw; } };
  const got = await requestSync(
    ws, "tok", "gs.usrLand.plantBatch", {}, "gs.usrLand.plantBatch", { raw: true },
  );
  assert.equal(got, raw, "raw 模式必须原样返回，不能洗成 { value } 也不能因 errMsg 抛错");
});

test("raw 模式同样经过激活队列，并被记账", async () => {
  const raw = { RAW_MARK: true };
  const ws = { async request() { return raw; } };
  const queue = makeQueue();
  let got;
  await runWithRequestQueue(queue, async () => {
    got = await requestSync(ws, "tok", "gs.usrLand.water", {}, "gs.usrLand.water", { raw: true });
  });
  assert.equal(got, raw);
  assert.equal(queue.snapshot().cycleSentCount, 1);
});

test("RQ-3：每轮开头调 beginCycle 后单轮预算与计数重新从 0 开始", async () => {
  const ws = makeWs();
  const queue = makeQueue({ maxRequestsPerCycle: 1 });
  await runWithRequestQueue(queue, async () => {
    getActiveRequestQueue().beginCycle();
    await requestSync(ws, "tok", "gs.a.enter", {});
    await assert.rejects(
      () => requestSync(ws, "tok", "gs.b.enter", {}),
      (error) => error.code === REQUEST_QUEUE_BUDGET_EXCEEDED,
    );
    getActiveRequestQueue().beginCycle();
    await requestSync(ws, "tok", "gs.c.enter", {});
  });
  assert.deepEqual(ws.calls.map((call) => call.iface), ["gs.a.enter", "gs.c.enter"]);
  assert.equal(queue.snapshot().cycleSentCount, 1);
  assert.equal(queue.snapshot().totalSentCount, 2);
});

test("RQ-3 接线：main() 读策略环境变量，循环每轮开头 beginCycle", () => {
  // RQ-3 接线跨两个模块：main() 读策略并建队列/激活；每轮开头 beginCycle 随常规自动循环
  // 搬进 regular-auto-loop-line.mjs，因此同时锁住 dryrun 闭包、main 的激活链与 driver 的 while 内位置。
  const mainSource = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const driverSource = fs.readFileSync(new URL("./regular-auto-loop-line.mjs", import.meta.url), "utf8");
  assert.ok(getDryrunSourceFiles().includes("regular-auto-loop-line.mjs"), "常规循环 driver 必须在 dryrun import 闭包内");
  const bundle = readDryrunSourceBundle();
  assert.ok(bundle.includes(driverSource), "dryrun 源码闭包应实际包含搬出的 driver 模块");
  const policyIndex = mainSource.indexOf("const queuePolicy = resolveRequestQueuePolicy();");
  const queueIndex = mainSource.indexOf("const requestQueue = createRequestQueue({\n      ...queuePolicy,", policyIndex);
  const activateIndex = mainSource.indexOf("return await runWithRequestQueue(requestQueue, () => mainInternal(options));", policyIndex);
  const driverCallIndex = mainSource.indexOf("if (await runRegularAutoLoopDriver({", policyIndex);
  assert.ok(policyIndex > 0, "main() 必须读取策略环境变量");
  assert.ok(queueIndex > policyIndex, "main() 必须把 ...queuePolicy 传给 createRequestQueue");
  assert.ok(activateIndex > queueIndex, "main() 必须在激活的 requestQueue 作用域里跑 mainInternal");
  assert.ok(driverCallIndex > activateIndex, "mainInternal 必须调用搬出的常规循环 driver");

  const driverStart = driverSource.indexOf("export async function runRegularAutoLoopDriver(");
  const driverEnd = driverSource.indexOf("\n  return false;\n}", driverStart);
  assert.ok(driverStart > 0 && driverEnd > driverStart);
  const driverBody = driverSource.slice(driverStart, driverEnd);
  const autoLoopIndex = driverBody.indexOf('if (["auto-loop", "loop", "watch"].includes(process.env.ACTION)) {');
  assert.ok(autoLoopIndex > 0, "beginCycle 断言必须落在 auto-loop driver 分支");
  const whileIndex = driverBody.indexOf("while (!maxCycles || cycle < maxCycles) {", autoLoopIndex);
  const beginIndex = driverBody.indexOf("getActiveRequestQueue()?.beginCycle();", whileIndex);
  assert.ok(whileIndex > autoLoopIndex && beginIndex > whileIndex, "driver 必须在每轮 while 开头调用 getActiveRequestQueue()?.beginCycle();");
  assert.equal(driverBody.match(/getActiveRequestQueue\(\)\?\.beginCycle\(\);/g)?.length, 1);
});
