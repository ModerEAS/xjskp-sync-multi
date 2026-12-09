import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { AUTOMATION_GAME_CONTRACT } from "./automation-game-contract.mjs";
import { readDryrunSourceBundle } from "./fixtures/dryrun-source-bundle.mjs";
import {
  createRuntimeArtifactBaseline,
  runOfflineRuntimeArtifactBaseline,
} from "./runtime-artifact-baseline.mjs";

async function productionMjsFiles(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const filePath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "game-pkg" || entry.name === "game-pkg-latest") continue;
      files.push(...await productionMjsFiles(filePath));
    } else if (entry.name.endsWith(".mjs") && !entry.name.endsWith(".test.mjs")) {
      files.push(filePath);
    }
  }
  return files;
}

test("production game interface references exactly match the frozen automation contract", async () => {
  const names = new Set(AUTOMATION_GAME_CONTRACT.interfaces.map((entry) => entry.iface));
  const references = new Set();
  for (const filePath of await productionMjsFiles("work")) {
    const source = await readFile(filePath, "utf8");
    for (const match of source.matchAll(/\bgs\.[A-Za-z0-9_$]+\.[A-Za-z0-9_$]+\b/g)) {
      references.add(match[0]);
    }
  }
  assert.deepEqual([...references].sort(), [...names].sort());
});

test("production request cadence and system-log tee seams remain guarded", async () => {
  // 「自动化主循环源码」现在取 dryrun 本体 + 它的 import 闭包（拼接夹具自动发现，不手写清单）：
  // 心跳/重连这段正在按功能域拆出模块，断言原文一个字不放宽，只在读的位置上跟着搬。
  const source = readDryrunSourceBundle();
  // requestSync 的**定义**已搬进 work/game-protocol-gateway.mjs（P1 底座拆分第二批）；
  // 断言原文一个字不放宽，只是改成「定义在新模块 + dryrun 仍在用」的双文件断言，
  // 这样「有人删掉节流/tee」仍会被抓到（本用例的防护意图不变）。
  const gatewaySource = await readFile("work/game-protocol-gateway.mjs", "utf8");
  assert.match(
    gatewaySource,
    /async function requestSync\(ws, gsToken, iface, arg = \{\}, errorPrefix = iface, options = \{\}\)/,
  );
  assert.match(
    gatewaySource,
    /ws\.request\(\s*iface,\s*arg,\s*gsToken,\s*options\.requestContext \|\| \{\}/s,
  );
  // 接缝没被绕过：自动化主循环必须仍然通过 requestSync( **调用**发请求。
  // 注：拼接源里也包含 game-protocol-gateway.mjs 的 `async function requestSync(...)` 定义，
  // 所以这里用「调用点」写法（await requestSync(）而不是裸的 requestSync(，
  // 否则断言会被定义本身满足，等于没测。
  assert.match(source, /await requestSync\(/);
  assert.match(
    source,
    /const tick = await requestSync\(ws, gsToken, "gs\.usr\.heartTick", \{\},/,
  );
  assert.match(source, /const onlineHeartTickIntervalMs = getOnlineHeartTickIntervalMs\(\)/);
  assert.match(source, /scheduler\.runDue\("onlineHeartbeat"/);
  assert.match(source, /task: \(\) => refreshOnlineState\(ws, gsToken, next, "loopHeartTick"/);
  assert.match(source, /if \(isSessionExpiredError\(err\) \|\| isWsRequestTimeoutError\(err\)\) throw err/);
  // 日志 tee 的实现已搬到 work/automation-session-ws.mjs（第三步第 3 批）；
  // 两条断言原样保留，只是改成对「定义所在文件」断言。
  const sessionSource = await readFile("work/automation-session-ws.mjs", "utf8");
  assert.match(sessionSource, /fs\.appendFileSync\(logPath,/);
  assert.match(sessionSource, /wrap\("log"\);\s*wrap\("warn"\);\s*wrap\("error"\);/s);
});

test("Task 1 baseline records deterministic artifact, read, lifecycle, request and log metrics offline", () => {
  const baseline = runOfflineRuntimeArtifactBaseline();
  assert.deepEqual(
    {
      buildCount: baseline.artifact.buildCount,
      logicalWriteBytes: baseline.artifact.logicalWriteBytes,
      actualReplaceCount: baseline.artifact.actualReplaceCount,
      maxQueueLength: baseline.artifact.maxQueueLength,
      fullReadCount: baseline.fullStatusRead.requestCount,
      fullReadFiles: baseline.fullStatusRead.fileCount,
      parseCount: baseline.fullStatusRead.parseCount,
      responseBytes: baseline.fullStatusRead.responseBytes,
      renderCount: baseline.fullStatusRead.renderCount,
      firstOpenReads: baseline.fullStatusRead.byTrigger["first-open"],
      lifecycleLatency: baseline.lifecycle.latenciesMs,
    },
    {
      buildCount: 3,
      logicalWriteBytes: 195,
      actualReplaceCount: 9,
      maxQueueLength: 1,
      fullReadCount: 1,
      fullReadFiles: 2,
      parseCount: 2,
      responseBytes: 256,
      renderCount: 1,
      firstOpenReads: 1,
      lifecycleLatency: [40],
    },
  );
});

test("baseline recorder separates retries, failures, duplicate events and lost events", () => {
  const recorder = createRuntimeArtifactBaseline({ profileId: "p1" });
  recorder.recordGameRequest({
    atMs: 10,
    iface: "gs.usr.heartTick",
    args: {},
    trigger: "online-heartbeat",
    attempt: 2,
    outcome: "failed",
    errorCategory: "network",
  });
  recorder.recordFullStatusRead({
    atMs: 20,
    trigger: "manual-refresh",
    files: ["garden-status.json"],
    parsedFiles: 0,
    responseBytes: 0,
    rendered: false,
  });
  recorder.recordLifecycleEvent({
    event: "worker-exit",
    emittedAtMs: 30,
    domVisibleAtMs: 30,
    duplicate: true,
    lost: true,
  });
  recorder.recordSystemLog({
    atMs: 40,
    level: "warn",
    step: "requestFailed",
    message: "offline fixture",
    raw: "stable-log-line\n",
  });

  const snapshot = recorder.snapshot();
  assert.equal(snapshot.profileId, "p1");
  assert.equal(snapshot.game.retryCount, 1);
  assert.deepEqual(snapshot.game.failures[0], snapshot.game.requests[0]);
  assert.equal(snapshot.fullStatusRead.byTrigger["manual-refresh"], 1);
  assert.equal(snapshot.fullStatusRead.renderCount, 0);
  assert.equal(snapshot.lifecycle.duplicateCount, 1);
  assert.equal(snapshot.lifecycle.lostCount, 1);
  assert.equal(snapshot.logs.logicalBytes, Buffer.byteLength("stable-log-line\n", "utf8"));
});
