import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assignCycleEnv,
} from "./fixtures/cycle-test-helpers.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：WebSocket 重连退避、请求超时与挂起请求清理。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("waitWithOnlineHeartTick rethrows websocket heart tick timeouts for reconnect", async () => {
  const oldEnv = { ...process.env };
  assignCycleEnv({
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
  });

  try {
    const { waitWithOnlineHeartTick } = await import(`./inspect-garden-dryrun.mjs?wait-heart-timeout-test=${Date.now()}`);
    let now = 1000;
    const ws = {
      async request(iface) {
        if (iface === "gs.usr.heartTick") throw new Error("WS request timeout gs.usr.heartTick");
        throw new Error(`unexpected iface ${iface}`);
      },
    };

    await assert.rejects(
      () => waitWithOnlineHeartTick(ws, "test-token", { marker: "sync" }, 16, {
        cycle: 7,
        nowFn: () => now,
        waitFn: async (ms) => {
          now += Math.max(1, Math.floor(ms));
        },
        statusRefreshIntervalMs: 50,
        customerOrderRefresher: async (wsArg, tokenArg, syncValue) => syncValue,
      }),
      /WS request timeout gs\.usr\.heartTick/,
    );
  } finally {
    process.env = oldEnv;
  }
});

test("reopenGameWsSessionWithRetry retries one transient failure with backoff and refreshes truth", async () => {
  const { reopenGameWsSessionWithRetry } = await import(`./inspect-garden-dryrun.mjs?reconnect-retry-test=${Date.now()}`);
  let closed = false;
  let attempts = 0;
  const waits = [];
  let nowMs = 0;
  let refreshCount = 0;
  const result = await reopenGameWsSessionWithRetry({
    ws: {
      close() {
        closed = true;
      },
    },
    gsInfo: { idx: 730 },
    gsLoginArg: { token: "old-token" },
    syncValue: { marker: "old-sync" },
    cycle: 9,
    reason: "WS request timeout gs.usrLand.refresh",
    reconnectJitterRatio: 0,
    waitFn: async (ms) => {
      waits.push(ms);
      nowMs += ms;
    },
    delayNowFn: () => nowMs,
    openSession: async () => {
      attempts++;
      if (attempts === 1) throw new Error("WS connect timeout wss://example");
      return {
        ws: { marker: "new-ws" },
        gsToken: "new-token",
        syncValue: { marker: "new-sync" },
      };
    },
    refreshLandFn: async (ws, gsToken, syncValue) => {
      refreshCount++;
      return { ...syncValue, refreshed: true };
    },
  });

  assert.equal(closed, true);
  assert.equal(attempts, 2);
  assert.equal(refreshCount, 1);
  assert.deepEqual(waits, [2000]);
  assert.deepEqual(result, {
    ws: { marker: "new-ws" },
    gsToken: "new-token",
    syncValue: { marker: "new-sync", refreshed: true },
  });
});

test("reconnect uses the bounded default backoff instead of the legacy fixed delay", async () => {
  const { reopenGameWsSessionWithRetry } = await import(
    `./inspect-garden-dryrun.mjs?reconnect-immediate-test=${Date.now()}`
  );
  let attempts = 0;
  const waits = [];
  let nowMs = 0;
  const oldValue = process.env.WS_RECONNECT_RETRY_SECONDS;
  process.env.WS_RECONNECT_RETRY_SECONDS = "30";
  try {
    const result = await reopenGameWsSessionWithRetry({
      ws: { close() {} },
      gsInfo: { idx: 730 },
      gsLoginArg: { token: "old-token" },
      syncValue: { marker: "old-sync" },
      reconnectJitterRatio: 0,
      waitFn: async (milliseconds) => {
        waits.push(milliseconds);
        nowMs += milliseconds;
      },
      delayNowFn: () => nowMs,
      openSession: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("first connect failed");
        return {
          ws: { marker: "new-ws" },
          gsToken: "new-token",
          syncValue: { marker: "new-sync" },
        };
      },
      refreshLandFn: async (_ws, _token, syncValue) => syncValue,
    });

    assert.equal(attempts, 2);
    assert.deepEqual(waits, [2000]);
    assert.equal(result.gsToken, "new-token");
  } finally {
    if (oldValue == null) delete process.env.WS_RECONNECT_RETRY_SECONDS;
    else process.env.WS_RECONNECT_RETRY_SECONDS = oldValue;
  }
});

test("reconnect stops after five failed connect attempts with bounded backoff", async () => {
  const { reopenGameWsSessionWithRetry } = await import(
    `./inspect-garden-dryrun.mjs?reconnect-attempt-limit-test=${Date.now()}`
  );
  let attempts = 0;
  const waits = [];
  let nowMs = 0;

  await assert.rejects(
    () => reopenGameWsSessionWithRetry({
      ws: { close() {} },
      gsInfo: { idx: 730 },
      gsLoginArg: { token: "old-token" },
      syncValue: { marker: "old-sync" },
      reconnectJitterRatio: 0,
      waitFn: async (milliseconds) => {
        waits.push(milliseconds);
        nowMs += milliseconds;
      },
      delayNowFn: () => nowMs,
      openSession: async () => {
        attempts += 1;
        throw new Error(`connect failed ${attempts}`);
      },
      refreshLandFn: async (_ws, _token, syncValue) => syncValue,
    }),
    /connect failed 5/,
  );

  assert.equal(attempts, 5);
  assert.deepEqual(waits, [2000, 5000, 10000, 30000]);
});

test("refreshStatusSnapshot rethrows websocket failures before issuing another request", async () => {
  const { refreshStatusSnapshot } = await import(
    `./inspect-garden-dryrun.mjs?status-snapshot-ws-failure=${Date.now()}`
  );
  const requests = [];
  const ws = {
    async request(iface) {
      requests.push(iface);
      throw new Error(`WS closed while waiting for ${iface}`);
    },
  };

  await assert.rejects(
    () => refreshStatusSnapshot(ws, "test-token", { marker: "sync" }, "testStatus"),
    /WS closed while waiting for gs\.usr\.lazySync/,
  );
  assert.deepEqual(requests, ["gs.usr.lazySync"]);
});

test("GameWs rejects pending requests on socket close and clears their timers", async () => {
  const previousWebSocket = globalThis.WebSocket;
  class FakeWebSocket extends EventTarget {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    constructor() {
      super();
      this.readyState = FakeWebSocket.CONNECTING;
      queueMicrotask(() => {
        this.readyState = FakeWebSocket.OPEN;
        this.dispatchEvent(new Event("open"));
      });
    }

    send() {}

    close() {
      this.readyState = FakeWebSocket.CLOSED;
      this.dispatchEvent(new Event("close"));
    }
  }
  globalThis.WebSocket = FakeWebSocket;
  try {
    const { GameWs } = await import(
      `./inspect-garden-dryrun.mjs?game-ws-close-test=${Date.now()}`
    );
    const ws = new GameWs("ws://test", { requestTimeoutMs: 1000 });
    await ws.connect();
    const pending = ws.request("gs.orderTeam.submitOrder", {});
    ws.close();
    await assert.rejects(
      pending,
      /WS closed while waiting for gs\.orderTeam\.submitOrder/,
    );
    assert.equal(ws.pending.size, 0);
  } finally {
    globalThis.WebSocket = previousWebSocket;
  }
});

test("GameWs rejects requests immediately when the socket is already closed", async () => {
  const previousWebSocket = globalThis.WebSocket;
  class ClosedWebSocket extends EventTarget {
    static OPEN = 1;
    static CLOSED = 3;

    constructor() {
      super();
      this.readyState = ClosedWebSocket.OPEN;
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }

    send() {
      assert.fail("send must not run for a closed socket");
    }

    close() {
      this.readyState = ClosedWebSocket.CLOSED;
      this.dispatchEvent(new Event("close"));
    }
  }
  globalThis.WebSocket = ClosedWebSocket;
  try {
    const { GameWs } = await import(
      `./inspect-garden-dryrun.mjs?game-ws-already-closed=${Date.now()}`
    );
    const ws = new GameWs("ws://test");
    await ws.connect();
    ws.close();

    await assert.rejects(
      ws.request("gs.usrLand.refresh", {}),
      /WebSocket is not open: gs\.usrLand\.refresh/,
    );
    assert.equal(ws.pending.size, 0);
  } finally {
    globalThis.WebSocket = previousWebSocket;
  }
});

test("GameWs times out unanswered requests and removes them from pending", async () => {
  const previousWebSocket = globalThis.WebSocket;
  class SilentWebSocket extends EventTarget {
    static OPEN = 1;

    constructor() {
      super();
      this.readyState = SilentWebSocket.OPEN;
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }

    send() {}

    close() {}
  }
  globalThis.WebSocket = SilentWebSocket;
  try {
    const { GameWs } = await import(
      `./inspect-garden-dryrun.mjs?game-ws-request-timeout=${Date.now()}`
    );
    const ws = new GameWs("ws://test", { requestTimeoutMs: 10 });
    await ws.connect();

    await assert.rejects(
      ws.request("gs.usrLand.refresh", {}),
      /WS request timeout gs\.usrLand\.refresh/,
    );
    assert.equal(ws.pending.size, 0);
  } finally {
    globalThis.WebSocket = previousWebSocket;
  }
});

test("socket close and error while a request is pending are classified as recoverable network failures", async () => {
  const { classifyAutomationError } = await import(
    `./inspect-garden-dryrun.mjs?game-ws-classify-test=${Date.now()}`
  );

  for (const message of [
    "WS closed while waiting for gs.orderTeam.submitOrder",
    "WS error while waiting for gs.orderTeam.refreshOrder",
  ]) {
    const classified = classifyAutomationError(new Error(message));
    assert.equal(classified.category, "network", message);
    assert.equal(classified.exitCode, 1, message);
  }
});
