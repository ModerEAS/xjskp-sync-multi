import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { runAtAutomationRequestBoundary } from "./automation-errors.mjs";
import { writeAutomationStopRequest } from "./automation-stop.mjs";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(5);
  }
  throw new Error("waitFor timed out");
}

async function makeStopPath() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "automation-errors-boundary-"));
  return { dir, stopPath: path.join(dir, "main", "team-order-stop.json") };
}

test("a stop request during an in-flight request neither interrupts it nor closes the connection", async () => {
  const { dir, stopPath } = await makeStopPath();
  let releaseRequest = null;
  let requestStarted = false;
  let onStopCalls = 0;
  try {
    const pending = runAtAutomationRequestBoundary(
      { stopPath },
      () => new Promise((resolve) => {
        requestStarted = true;
        releaseRequest = () => resolve({ d: { ok: 1 } });
      }),
      () => { onStopCalls++; },
    );

    await waitFor(() => requestStarted);
    await writeAutomationStopRequest(stopPath, "user-stop");
    // 旧实现每 50ms 轮询一次停止文件，这里等 200ms 足以让旧实现先抛错。
    await delay(200);

    releaseRequest();
    const value = await pending;
    assert.deepEqual(value, { d: { ok: 1 } }, "在途请求的回包必须照常返回给调用方");
    assert.equal(onStopCalls, 0, "在途请求不允许触发 onStop（关连接）");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("the next action after the in-flight request is refused and raises user-stopped", async () => {
  const { dir, stopPath } = await makeStopPath();
  let requestCount = 0;
  try {
    await writeAutomationStopRequest(stopPath, "user-stop");
    await assert.rejects(
      () => runAtAutomationRequestBoundary({ stopPath }, async () => {
        requestCount++;
        return { ok: true };
      }),
      (error) => error?.reason === "user-stopped" && error?.stopReason === "user-stop",
    );
    assert.equal(requestCount, 0, "停止已生效时不允许再发请求");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("callers keep recording results after a late stop, then the following action stops", async () => {
  const { dir, stopPath } = await makeStopPath();
  const ledger = [];
  let releaseRequest = null;
  let requestStarted = false;
  try {
    const firstAction = (async () => {
      const value = await runAtAutomationRequestBoundary(
        { stopPath },
        () => new Promise((resolve) => {
          requestStarted = true;
          releaseRequest = () => resolve({ reward: "yuanbao" });
        }),
      );
      ledger.push({ recorded: value.reward });
      return value;
    })();

    await waitFor(() => requestStarted);
    await writeAutomationStopRequest(stopPath, "user-stop");
    releaseRequest();
    assert.deepEqual(await firstAction, { reward: "yuanbao" });
    assert.deepEqual(ledger, [{ recorded: "yuanbao" }], "服务端已回包的结果必须被调用方记下来");

    let secondRequestIssued = false;
    await assert.rejects(
      () => runAtAutomationRequestBoundary({ stopPath }, async () => {
        secondRequestIssued = true;
        return {};
      }),
      (error) => error?.reason === "user-stopped",
    );
    assert.equal(secondRequestIssued, false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("request failures during a stop keep their own classification (not user-stopped)", async () => {
  const { dir, stopPath } = await makeStopPath();
  let failRequest = null;
  let requestStarted = false;
  try {
    // 请求先发出（此时还没有停止），随后停止到达，再让请求超时失败：
    // 结果必须是「WS request timeout」原样抛出，不能被误判成用户停止。
    const pending = runAtAutomationRequestBoundary(
      { stopPath },
      () => new Promise((_, reject) => {
        requestStarted = true;
        failRequest = () => reject(new Error("WS request timeout gs.usrLand.refresh"));
      }),
    );
    await waitFor(() => requestStarted);
    await writeAutomationStopRequest(stopPath, "user-stop");
    failRequest();
    await assert.rejects(
      () => pending,
      (error) => error?.message === "WS request timeout gs.usrLand.refresh"
        && error?.reason !== "user-stopped",
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("a hard abort signal still interrupts the wait as a last resort", async () => {
  const { dir, stopPath } = await makeStopPath();
  const controller = new AbortController();
  let onStopCalls = 0;
  try {
    const pending = runAtAutomationRequestBoundary(
      { stopPath, signal: controller.signal },
      () => new Promise(() => {}),
      () => { onStopCalls++; },
    );
    await delay(10);
    controller.abort("user-stop");
    await assert.rejects(() => pending, (error) => error?.reason === "user-stopped");
    assert.equal(onStopCalls, 1, "硬停仍要关掉连接，避免卡死");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("without a stop request the boundary returns the request value unchanged", async () => {
  const { dir, stopPath } = await makeStopPath();
  try {
    const value = await runAtAutomationRequestBoundary({ stopPath }, async () => ({ d: { k: "1" } }));
    assert.deepEqual(value, { d: { k: "1" } });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
