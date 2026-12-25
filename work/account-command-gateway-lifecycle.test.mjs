import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  isAccountCommandGateway,
} from "./account-command-gateway.mjs";
import {
  createGateway,
} from "./account-command-gateway-test-support.mjs";
import {
  getDryrunSourceFiles,
  readDryrunSourceBundle,
} from "./fixtures/dryrun-source-bundle.mjs";

// 从一段源码里截「顶层函数的函数体」：结束边界取下一个顶格声明。
// 与 work/cyclic-note-flow.test.mjs 同名同义，刻意不数花括号（字符串/注释/正则里的花括号会让计数错位）。
function extractFunctionSource(source, signature) {
  const match = signature.exec(source);
  assert.ok(match, `源码里应存在 ${signature}`);
  const start = match.index;
  const declarationEnd = source.indexOf("\n", start);
  assert.ok(declarationEnd > start, `${signature} 应是独占一行的顶层函数声明`);
  const rest = source.slice(declarationEnd + 1);
  const nextDeclaration = /\n(?=(?:export\s+)?(?:async\s+)?(?:function|const|let|var|class)\b)/.exec(rest);
  const bodyEnd = nextDeclaration ? nextDeclaration.index : rest.length;
  let extracted = source.slice(start, declarationEnd + 1 + bodyEnd);
  // 结束边界是「下一个顶格声明」，但两者之间可能夹着空行/注释（2026-12-15：runGardenCycle 之后
  // 先是一段「优雅停止」说明注释，再到 async function main ⇒ 不裁尾部注释就会带着注释去匹配 /}$/ 而假红）。
  // 裁掉尾部空行与整行注释，剩下的必须正好以函数体的右花括号收尾。
  const lines = extracted.split("\n");
  while (lines.length && /^\s*(\/\/.*)?$/.test(lines[lines.length - 1])) lines.pop();
  extracted = lines.join("\n");
  assert.match(extracted, /\}\s*$/);
  return extracted;
}

// 按「声明片段」在 dryrun 的 import 闭包里定位函数所在的**单个模块**。
// 为什么不直接对整个拼接源截函数体：拼接源是多文件首尾相接，函数若是某模块的最后一个顶层声明，
// 「下一个顶层声明」会越界到下一个模块（把别人的代码算进来），doesNotMatch 会假红。
function readDeclaringModule(fragment) {
  for (const file of getDryrunSourceFiles()) {
    const content = fs.readFileSync(path.join("work", file), "utf8");
    if (content.includes(fragment)) return content;
  }
  assert.fail(`dryrun 的 import 闭包里找不到包含「${fragment}」的模块`);
}

test("AccountCommandGateway serializes every account request and releases the queue after failure", async () => {
  let releaseFirst;
  let firstStartedResolve;
  const firstStarted = new Promise((resolve) => {
    firstStartedResolve = resolve;
  });
  const firstBlocked = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  const calls = [];
  let active = 0;
  let maxActive = 0;
  const gateway = createGateway({
    async request(_iface, args) {
      calls.push(args.id);
      active += 1;
      maxActive = Math.max(maxActive, active);
      try {
        if (args.id === 1) {
          firstStartedResolve();
          await firstBlocked;
          throw new Error("first request failed");
        }
        return { v: { id: args.id } };
      } finally {
        active -= 1;
      }
    },
  });

  const first = gateway.request("gs.usrLand.refresh", { id: 1 });
  await firstStarted;
  const second = gateway.request("gs.usrLand.refresh", { id: 2 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, [1]);

  releaseFirst();
  await assert.rejects(first, /first request failed/);
  await second;

  assert.deepEqual(calls, [1, 2]);
  assert.equal(maxActive, 1);
});

test("AccountCommandGateway applies the stop boundary before transport send", async () => {
  let transportCalls = 0;
  const stopped = new Error("user stopped");
  const gateway = createGateway(
    {
      async request() {
        transportCalls += 1;
        return { v: {} };
      },
    },
    {
      runAtRequestBoundary: async () => {
        throw stopped;
      },
    },
  );

  await assert.rejects(gateway.request("gs.usrLand.refresh", {}), (error) => error === stopped);
  assert.equal(transportCalls, 0);
});

test("AccountCommandGateway keeps account queues isolated", async () => {
  let releaseA;
  let startedAResolve;
  const startedA = new Promise((resolve) => {
    startedAResolve = resolve;
  });
  const blockedA = new Promise((resolve) => {
    releaseA = resolve;
  });
  const gatewayA = createGateway({
    async request() {
      startedAResolve();
      await blockedA;
      return { v: { account: "A" } };
    },
  }, { marker: "A" });
  const gatewayB = createGateway({
    async request() {
      return { v: { account: "B" } };
    },
  }, { marker: "B" });

  const requestA = gatewayA.request("gs.usrLand.refresh", {});
  await startedA;
  const responseB = await gatewayB.request("gs.usrLand.refresh", {});
  assert.equal(responseB.v.account, "B");
  assert.equal(gatewayA.getSyncValue().marker, "A");
  assert.equal(gatewayB.getSyncValue().marker, "B");

  releaseA();
  await requestA;
});

test("AccountCommandGateway rebinds transport and token without exposing raw transport", async () => {
  const calls = [];
  const gateway = createGateway({
    async request(_iface, _args, token) {
      calls.push(["old", token]);
      return { v: {} };
    },
    close() {},
  }, { token: "old-token" });

  await gateway.request("gs.usrLand.refresh", {});
  await gateway.replaceTransport({
    async request(_iface, _args, token) {
      calls.push(["new", token]);
      return { v: {} };
    },
    close() {},
  }, {
    token: "new-token",
    syncValue: { marker: "reconnected" },
  });
  await gateway.request("gs.usrLand.refresh", {});

  assert.deepEqual(calls, [
    ["old", "old-token"],
    ["new", "new-token"],
  ]);
  assert.equal(gateway.getSyncValue().marker, "reconnected");
  assert.equal(isAccountCommandGateway(gateway), true);
  assert.equal("transport" in gateway, false);
  assert.equal("ws" in gateway, false);
  assert.equal("rawWs" in gateway, false);
});

test("AccountCommandGateway creates its experience client once and shares its state across contexts", async () => {
  let created = 0;
  const seen = [];
  const contextRef = { cycle: 1 };
  const gateway = createGateway(
    {
      async request(iface) {
        seen.push([iface, contextRef.cycle]);
        return { v: {} };
      },
    },
    {
      contextRef,
      createExperienceClient(safeTransport, _token, syncRef, sharedContext) {
        created += 1;
        let requestCount = 0;
        return {
          async request(iface, args, token, requestContext) {
            requestCount += 1;
            syncRef.current = { ...syncRef.current, requestCount };
            return safeTransport.request(iface, args, token, requestContext);
          },
        };
      },
    },
  );

  await gateway.request("gs.usrLand.refresh", {});
  gateway.observeSync({ marker: "wait" }, { cycle: 2 });
  await gateway.request("gs.usr.heartTick", {});

  assert.equal(created, 1);
  assert.deepEqual(seen, [
    ["gs.usrLand.refresh", 1],
    ["gs.usr.heartTick", 2],
  ]);
  assert.equal(gateway.getSyncValue().requestCount, 2);
});

test("automation session shares one AccountCommandGateway across cycle, wait, team binding, and reconnect", () => {
  // 断言口径不变，只修两处「会悄悄失效的取界」：
  //   1) 「整段源码」改读 dryrun 的 import 闭包拼接源（主循环正在拆成多个模块）；
  //   2) 「cycle/wait 的函数体」改成「定位函数所在模块 + 单文件截函数体」。
  // 原来 waitSource 的结束边界写死成 function getCustomerOrderGenerationDuringWaitRetryIntervalMs(，
  // 而那个函数早已搬进 work/automation-settings-readers.mjs ⇒ indexOf 返回 -1
  // ⇒ waitSource 实际变成「从 waitWithOnlineHeartTick 到文件末尾」。今天落在它上面的
  // 断言恰好是否定断言（范围变大反而更严）才没红，换个方向就是假绿。
  const source = readDryrunSourceBundle();
  const cycleSource = extractFunctionSource(
    readDeclaringModule("async function runGardenCycle("),
    /async function runGardenCycle\([^)]*\)\s*\{/,
  );
  const waitSource = extractFunctionSource(
    readDeclaringModule("async function waitWithOnlineHeartTickWithState("),
    /async function waitWithOnlineHeartTickWithState\([^)]*\)\s*\{/,
  );
  // 调用点切片：边界只在「声明这个调用点的那个模块」里找，不再依赖别的函数刚好没搬走。
  const callModule = readDeclaringModule("syncValue = await runGardenCycle(");
  const cycleCallStart = callModule.indexOf("syncValue = await runGardenCycle(");
  const cycleCallEnd = callModule.indexOf("        } catch (err) {", cycleCallStart);
  assert.ok(cycleCallStart >= 0);
  assert.ok(cycleCallEnd > cycleCallStart);
  const cycleCallSource = callModule.slice(cycleCallStart, cycleCallEnd);

  assert.match(
    source,
    /ws = createAutomationAccountCommandGateway\(ws, gsToken, syncValue, options\);/,
  );
  assert.match(source, /startupExperienceLevelGuard = createAutomationExperienceLevelGuard\(options\)/);
  assert.match(source, /startupPendingRearmRequestId = startupExperienceLevelGuard/);
  // 注意：这里不能只断言「标识符出现过」。`account-command-gateway.mjs` 里就有
  // `options.initialAuthorityEligibleRearmRequestId ?? null`，改读拼接源后，
  // 裸标识符断言会被那个模块满足 ⇒ 即使自动会话不再传这个值也照样绿（等于没测）。
  // 所以按「真的作为选项传进网关构造」的位置断言。
  assert.match(source, /initialAuthorityEligibleRearmRequestId,\s*\n\s*\}\);/);
  assert.match(source, /\{ returnEvidence: true \}/);
  assert.match(
    cycleCallSource,
    /runGardenCycle\(\s*ws,\s*gsToken,\s*syncValue,\s*cycle,\s*\{[\s\S]*\bteamOrderRuntime\b[\s\S]*\baccountScheduler\b[\s\S]*\}\s*\)/,
  );
  assert.match(
    source,
    /waitWithOnlineHeartTick\(ws, gsToken, syncValue, sleepSeconds \* 1000/,
  );
  assert.match(source, /runtime\.bind\(ws, gsToken\);/);
  assert.match(source, /await ws\.replaceTransport\(reopened\.ws/);
  assert.doesNotMatch(cycleSource, /createExperienceGuardedWs\(/);
  assert.doesNotMatch(waitSource, /createExperienceGuardedWs\(/);
});
