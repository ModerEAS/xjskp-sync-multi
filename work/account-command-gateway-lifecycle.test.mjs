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
  const source = fs.readFileSync(
    path.join("work", "inspect-garden-dryrun.mjs"),
    "utf8",
  );
  const cycleSource = source.slice(
    source.indexOf("async function runGardenCycle("),
    source.indexOf("async function openGameWsSession("),
  );
  const waitSource = source.slice(
    source.indexOf("async function waitWithOnlineHeartTick("),
    source.indexOf("function getCustomerOrderGenerationDuringWaitRetryIntervalMs("),
  );
  const cycleCallStart = source.indexOf("syncValue = await runGardenCycle(");
  const cycleCallEnd = source.indexOf("        } catch (err) {", cycleCallStart);
  assert.ok(cycleCallStart >= 0);
  assert.ok(cycleCallEnd > cycleCallStart);
  const cycleCallSource = source.slice(cycleCallStart, cycleCallEnd);

  assert.match(
    source,
    /ws = createAutomationAccountCommandGateway\(ws, gsToken, syncValue, options\);/,
  );
  assert.match(source, /startupExperienceLevelGuard = createAutomationExperienceLevelGuard\(options\)/);
  assert.match(source, /startupPendingRearmRequestId = startupExperienceLevelGuard/);
  assert.match(source, /initialAuthorityEligibleRearmRequestId/);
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
