// AUTO_ONLY=achievement-claim：成就白名单单次领取门聚焦测试（合成配置/回包，不涉及真实账号）。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  ACHIEVEMENT_CLAIM_IFACE,
  ACHIEVEMENT_CLAIM_PHASES,
  ACHIEVEMENT_CLAIM_WHITELIST,
  createEmptyAchievementClaimState,
  planAchievementClaim,
  readAchievementClaimState,
  resolveAchievementClaimStatePath,
  runAchievementClaimOnly,
  summarizeAchievementClaimResponse,
} from "./achievement-claim-gate.mjs";
import { createAchievementScanConfig, loadAchievementScanConfig } from "./achievement-scan.mjs";
import { AUTO_ONLY_EARLY_ROUTE_GATES, AUTO_ONLY_STATELESS_RUNNERS } from "./auto-only-route-dispatch-line.mjs";
import { runAchievementClaimAutoLoop } from "./auto-only-entry-line.mjs";
import {
  assertAutoOnlyValueKnown,
  assertRegularGardenCycleAllowed,
  resolveAchievementClaimAutoLoop,
} from "./automation-settings-readers.mjs";

const GROUPS = Array.from({ length: 17 }, (_, i) => i + 1);
// 2026-12-26 实解 c_task_ach（17组各1项）的12个严格免费组：id/group/value 与配置核对。
const EXPECTED_FREE_TASKS = [
  [10001, 1, 3], [20001, 2, 5], [30001, 3, 500], [50001, 5, 180],
  [60001, 6, 20], [70001, 7, 25], [80001, 8, 30], [90001, 9, 400],
  [110001, 11, 60], [120001, 12, 30], [130001, 13, 24], [170001, 17, 30],
];
const WHITELIST = EXPECTED_FREE_TASKS.map(([id]) => id);
// 组4购买道具/组10观看视频/组14-16使用元宝：永禁，不得因达标或账本改选。
const EXCLUDED_TASKS = [40001, 100001, 140001, 150001, 160001];
const VALUES = Object.fromEntries(EXPECTED_FREE_TASKS.map(([, group, value]) => [group, value]));
const ROWS = [
  { id: -1, $classifications: [GROUPS] },
  ...GROUPS.map((group) => ({ id: group * 10000 + 1, type: 1, value: VALUES[group] ?? 1, rewards: [] })),
];
const CONFIG = createAchievementScanConfig(ROWS);
const ALL_PROGRESS = Object.fromEntries(GROUPS.map((group) => [group, VALUES[group] ?? 1]));
const makeSync = ({ progress = {}, recvMap = {}, extra = {} } = {}) => ({
  taskTot: { ach: { progress: { ...ALL_PROGRESS, ...progress }, recvMap } },
  ...extra,
});

function newStatePath(t, profileId = "profile-a") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "achievement-claim-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "runtime", "system", "achievement-claim-gate", profileId + ".claims.json");
}
function seedState(statePath, claims, extra = {}) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify({ version: 1, claims, ...extra }), "utf8");
}
const seedClaim = (phase, taskId = 10001, attemptId = "seed-attempt") => ({ attemptId, taskId, phase, args: { id: taskId } });
function collectLogs() { const logs = []; return { logs, log: (entry) => logs.push(entry) }; }
const neverRequest = async (...args) => { throw new Error("unexpected request " + JSON.stringify(args)); };

test("achievement-claim：默认关、仅 AUTO_ONLY=achievement-claim 且 once 启用，常规循环与未知值登录前拒绝", async () => {
  assert.equal(CONFIG.available, true);
  assert.deepEqual(resolveAchievementClaimAutoLoop({}), { requested: false, enabled: false, reason: null });
  assert.deepEqual(
    resolveAchievementClaimAutoLoop({ AUTO_ONLY: "achievement-scan", ACTION: "auto-loop", MAX_CYCLES: "1" }),
    { requested: false, enabled: false, reason: null },
  );
  const enabled = { AUTO_ONLY: "achievement-claim", ACTION: "auto-loop", MAX_CYCLES: "1" };
  assert.deepEqual(resolveAchievementClaimAutoLoop(enabled), {
    requested: true, enabled: true, reason: "achievement-claim-single-cycle",
  });
  for (const bad of [
    { AUTO_ONLY: "achievement-claim", ACTION: "once", MAX_CYCLES: "1" },
    { AUTO_ONLY: "achievement-claim", ACTION: "auto-loop", MAX_CYCLES: "2" },
    { AUTO_ONLY: "achievement-claim", ACTION: "auto-loop" },
    { AUTO_ONLY: "achievement-claim", MAX_CYCLES: "1" },
  ]) {
    assert.throws(() => resolveAchievementClaimAutoLoop(bad),
      (error) => error.code === "AUTO_ONLY_ACHIEVEMENT_CLAIM_UNSAFE" && error.reasons.length > 0);
  }
  assert.doesNotThrow(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "achievement-claim" }));
  assert.deepEqual(
    resolveAchievementClaimAutoLoop({ AUTO_ONLY: "achievement-claim ", ACTION: "auto-loop", MAX_CYCLES: "1" }),
    { requested: false, enabled: false, reason: null },
  );
  assert.throws(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "achievement-claim " }),
    (error) => error.code === "AUTO_ONLY_UNKNOWN");
  assert.throws(() => assertAutoOnlyValueKnown({ AUTO_ONLY: "achievement-clai" }),
    (error) => error.code === "AUTO_ONLY_UNKNOWN");
  assert.throws(() => assertRegularGardenCycleAllowed({ AUTO_ONLY: "achievement-claim" }),
    (error) => error.code === "AUTO_ONLY_ACHIEVEMENT_CLAIM_REGULAR_CYCLE_FORBIDDEN");

  let wsTouched = 0;
  const ws = { close() { wsTouched += 1; } };
  await assert.rejects(
    () => runAchievementClaimAutoLoop(ws, "unused", makeSync(), {}),
    (error) => error.code === "AUTO_ONLY_ACHIEVEMENT_CLAIM_GATE_REQUIRED",
  );
  assert.equal(wsTouched, 0);

  assert.equal(AUTO_ONLY_EARLY_ROUTE_GATES.at(-1)?.route, "achievementClaimRoute");
  assert.equal(AUTO_ONLY_EARLY_ROUTE_GATES.at(-1)?.runner, "runAchievementClaimAutoLoop");
  assert.equal(typeof AUTO_ONLY_STATELESS_RUNNERS.runAchievementClaimAutoLoop, "function");

  const settingsPath = path.join(os.tmpdir(), "runtime", "settings", "automation-settings.json");
  assert.equal(
    resolveAchievementClaimStatePath({ settingsPath, profileId: "profile-a" }),
    path.join(os.tmpdir(), "runtime", "system", "achievement-claim-gate", "profile-a.claims.json"),
  );
  assert.equal(resolveAchievementClaimStatePath({ statePath: path.join(os.tmpdir(), "x.json"), settingsPath }),
    path.resolve(os.tmpdir(), "x.json"));
  assert.throws(() => resolveAchievementClaimStatePath({ settingsPath, profileId: "../escape" }), /Invalid achievement claim profile id/);
});

test("achievement-claim：白名单=实配已核12免费组；只取达标未领交集升序第一，未达/已领/排除不选", () => {
  assert.deepEqual(ACHIEVEMENT_CLAIM_WHITELIST, WHITELIST);
  assert.equal(ACHIEVEMENT_CLAIM_WHITELIST.length, 12);
  assert.equal(new Set(ACHIEVEMENT_CLAIM_WHITELIST).size, 12);
  assert.deepEqual([...ACHIEVEMENT_CLAIM_WHITELIST].sort((a, b) => a - b), WHITELIST);

  const actual = loadAchievementScanConfig();
  assert.equal(actual.available, true);
  assert.equal(actual.taskCount, 17);
  assert.equal(actual.groupCount, 17);
  assert.deepEqual(
    actual.tasks.filter((task) => WHITELIST.includes(task.id))
      .map((task) => [task.id, task.group, task.value]).sort((a, b) => a[0] - b[0]),
    EXPECTED_FREE_TASKS,
  );
  assert.equal(actual.tasks.filter((task) => WHITELIST.includes(task.id)).length, 12);
  for (const id of EXCLUDED_TASKS) {
    const task = actual.tasks.find((item) => item.id === id);
    assert.ok(task, "排除项仍须存在于实配: " + id);
    assert.equal(task.group, Math.floor(id / 10000));
    assert.equal(WHITELIST.includes(id), false);
    assert.equal(new Set(actual.tasks.filter((item) => item.group === task.group).map((item) => item.id)).size, 1);
  }
  for (const id of WHITELIST) {
    const task = actual.tasks.find((item) => item.id === id);
    assert.equal(actual.tasks.filter((item) => item.id === id).length, 1, "ID 唯一 " + id);
    assert.equal(actual.tasks.filter((item) => item.group === task.group).length, 1, "组内唯一 " + id);
  }

  const all = planAchievementClaim(makeSync(), CONFIG);
  assert.equal(all.scanKnown, true);
  assert.equal(all.whitelistCount, 12);
  assert.equal(all.action, "recv");
  assert.equal(all.phase, "eligible");
  assert.equal(all.selectedTaskId, 10001);
  assert.equal(all.beforeRecvCount, 0);
  assert.deepEqual(all.eligibleTaskIds, WHITELIST);
  assert.deepEqual(all.eligibleTaskIds, [...all.eligibleTaskIds].sort((a, b) => a - b));
  for (const id of EXCLUDED_TASKS) assert.equal(all.eligibleTaskIds.includes(id), false);

  const behind = planAchievementClaim(makeSync({ progress: { 1: VALUES[1] - 1 } }), CONFIG);
  assert.equal(behind.selectedTaskId, 20001);
  assert.deepEqual(behind.eligibleTaskIds, WHITELIST.slice(1));

  const claimed = planAchievementClaim(makeSync({ recvMap: { 1: 1 } }), CONFIG);
  assert.equal(claimed.selectedTaskId, 20001);
  assert.deepEqual(claimed.eligibleTaskIds, WHITELIST.slice(1));

  // 110001=组11 type1006 value60：未达阈值或缺层账本已领该组时都不得入选。
  const behind110001 = planAchievementClaim(makeSync({ progress: { 11: VALUES[11] - 1 } }), CONFIG);
  assert.equal(behind110001.selectedTaskId, 10001);
  assert.equal(behind110001.eligibleTaskIds.includes(110001), false);
  assert.deepEqual(behind110001.eligibleTaskIds, WHITELIST.filter((id) => id !== 110001));
  const claimed110001 = planAchievementClaim(makeSync({ recvMap: { 11: 1 } }), CONFIG);
  assert.equal(claimed110001.selectedTaskId, 10001);
  assert.equal(claimed110001.eligibleTaskIds.includes(110001), false);
  assert.deepEqual(claimed110001.eligibleTaskIds, WHITELIST.filter((id) => id !== 110001));

  // 即使只有5个排除组达标，也一个都不选。
  const EXCLUDED_GROUPS = [4, 10, 14, 15, 16];
  const onlyExcludedProgress = Object.fromEntries(GROUPS.map((g) => [g, EXCLUDED_GROUPS.includes(g) ? 1 : 0]));
  const onlyExcluded = planAchievementClaim(makeSync({ progress: onlyExcludedProgress }), CONFIG);
  assert.equal(onlyExcluded.scanKnown, true);
  assert.equal(onlyExcluded.action, "none");
  assert.equal(onlyExcluded.phase, "no-eligible");
  assert.deepEqual(onlyExcluded.eligibleTaskIds, []);
  assert.equal(onlyExcluded.selectedTaskId, null);

  const allWhitelistClaimed = planAchievementClaim(makeSync({
    recvMap: Object.fromEntries(WHITELIST.map((id) => [Math.floor(id / 10000), 1])),
  }), CONFIG);
  assert.equal(allWhitelistClaimed.action, "none");
  assert.equal(allWhitelistClaimed.phase, "no-eligible");
  assert.deepEqual(allWhitelistClaimed.eligibleTaskIds, []);

  const noneReached = planAchievementClaim(makeSync({ progress: Object.fromEntries(GROUPS.map((g) => [g, 0])) }), CONFIG);
  assert.equal(noneReached.action, "none");
  assert.equal(noneReached.phase, "no-eligible");

  const missingLedger = planAchievementClaim({}, CONFIG);
  assert.equal(missingLedger.scanKnown, false);
  assert.equal(missingLedger.action, "none");
  assert.equal(missingLedger.phase, "preflight-blocked");
  assert.deepEqual(missingLedger.eligibleTaskIds, []);
  assert.equal(missingLedger.selectedTaskId, null);

  const invalidLedger = planAchievementClaim(makeSync({ recvMap: { 1: 2 } }), CONFIG);
  assert.equal(invalidLedger.scanKnown, false);
  assert.equal(invalidLedger.action, "none");

  const withoutWhitelistTask = createAchievementScanConfig(ROWS.filter((row) => row.id !== 170001).map((row) => (
    row.id === -1 ? { ...row, $classifications: [GROUPS.filter((g) => g !== 17)] } : row
  )));
  const incomplete = planAchievementClaim(makeSync(), withoutWhitelistTask);
  assert.equal(incomplete.action, "none");
  assert.equal(incomplete.phase, "preflight-blocked");
  assert.ok(incomplete.reasons.includes("whitelist-config-missing"));
});

test("achievement-claim：确认只认本次回包新 recvMap 目标组恰好 +1；缺失/未增/非法不确认，errMsg 拒绝", () => {
  const confirmed = summarizeAchievementClaimResponse({ value: { taskTot: { ach: { recvMap: { 1: 1 } } } } }, 10001, 0);
  assert.deepEqual(confirmed, { rejected: false, recvMapKnown: true, afterRecvCount: 1, confirmed: true });
  assert.equal(summarizeAchievementClaimResponse({ taskTot: { ach: { recvMap: { 17: 1 } } } }, 170001, 0).confirmed, true);
  for (const [response, taskId, before] of [
    [{}, 10001, 0],
    [{ value: {} }, 10001, 0],
    [{ value: { taskTot: { ach: { progress: ALL_PROGRESS } } } }, 10001, 0],
    [{ value: { taskTot: { ach: { recvMap: { 1: 0 } } } } }, 10001, 0],
    [{ value: { taskTot: { ach: { recvMap: { 1: "1" } } } } }, 10001, 0],
    [{ value: { taskTot: { ach: { recvMap: { 1: 2 } } } } }, 10001, 0],
    [{ value: { taskTot: { ach: { recvMap: { 2: 1 } } } } }, 10001, 0],
    [{ value: { taskTot: { ach: { recvMap: { 1: -1 } } } } }, 10001, 0],
  ]) {
    const summary = summarizeAchievementClaimResponse(response, taskId, before);
    assert.equal(summary.confirmed, false, JSON.stringify(response));
    assert.equal(summary.rejected, false);
  }
  assert.equal(summarizeAchievementClaimResponse({ value: { taskTot: { ach: { recvMap: { 1: 1 } } } } }, 10001, 1).confirmed, false);
  const rejected = summarizeAchievementClaimResponse({ errMsg: { code: "DEMO" }, value: { taskTot: { ach: { recvMap: { 1: 1 } } } } }, 10001, 0);
  assert.equal(rejected.rejected, true);
  assert.equal(rejected.confirmed, false);
});

test("achievement-claim：首次 once 恰好 1 次 recv，发时账本 in-flight，回包新账本确认后 confirmed，且不泄露原始数据", async (t) => {
  const statePath = newStatePath(t);
  const syncValue = makeSync({ extra: { nickname: "secret-nick", token: "secret-token", uid: 987654321 } });
  const calls = [];
  let seen = null;
  const request = async (iface, args, message) => {
    calls.push([iface, args, message]);
    seen = readAchievementClaimState(statePath);
    return { value: { taskTot: { ach: { recvMap: { 1: 1 } } } } };
  };
  const { logs, log } = collectLogs();
  const entry = await runAchievementClaimOnly({
    syncValue, request, statePath, profileId: "profile-a", nowMs: 1760000000000, config: CONFIG, log,
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], [ACHIEVEMENT_CLAIM_IFACE, { id: 10001 }, ACHIEVEMENT_CLAIM_IFACE]);
  assert.equal(seen.ok, true);
  assert.equal(seen.state.claims.length, 1);
  assert.equal(seen.state.claims[0].phase, "in-flight");
  assert.equal(seen.state.claims[0].taskId, 10001);
  assert.equal(seen.state.claims[0].args.id, 10001);

  assert.equal(entry.phase, "confirmed");
  assert.equal(entry.attemptPhase, "confirmed");
  assert.equal(entry.requestAttempted, true);
  assert.equal(entry.selectedTaskId, 10001);
  assert.equal(entry.beforeRecvCount, 0);
  assert.equal(entry.evidence.afterRecvCount, 1);
  assert.equal(entry.ledgerSettled, true);
  assert.deepEqual(logs, [entry]);
  const state = readAchievementClaimState(statePath);
  assert.equal(state.ok, true);
  assert.equal(state.state.claims.length, 1);
  assert.equal(state.state.claims[0].phase, "confirmed");
  assert.equal(state.state.claims[0].afterRecvCount, 1);
  assert.equal(state.state.claims[0].attemptId, entry.attemptId);

  const stateText = fs.readFileSync(statePath, "utf8");
  const outputText = JSON.stringify(entry);
  for (const secret of ["secret-nick", "secret-token", "987654321"]) {
    assert.equal(stateText.includes(secret), false);
    assert.equal(outputText.includes(secret), false);
  }
  assert.equal(stateText.includes("recvMap"), false);
  assert.equal(outputText.includes("recvMap\":") || outputText.includes("recvMap\":{"), false);
  assert.equal(outputText.includes("secret-"), false);

  const source = fs.readFileSync(new URL("./achievement-claim-gate.mjs", import.meta.url), "utf8");
  const pendingIdx = source.indexOf("const pendingWrite");
  const inFlightIdx = source.indexOf("const inFlightWrite");
  const requestIdx = source.indexOf("await request(ACHIEVEMENT_CLAIM_IFACE");
  assert.ok(pendingIdx > 0 && pendingIdx < inFlightIdx && inFlightIdx < requestIdx,
    "必须先落 pending，再落 in-flight，最后才可调用唯一一次 recv");
});

test("achievement-claim：回包无新账本/未增/非法只留 delivery-unknown，重跑及新候选都零请求且账本原样", async (t) => {
  const { log } = collectLogs();
  for (const [name, response] of [
    ["empty", {}],
    ["no-recv-map", { value: { taskTot: { ach: { progress: ALL_PROGRESS } } } }],
    ["unchanged", { value: { taskTot: { ach: { recvMap: { 1: 0 } } } } }],
    ["wrong-type", { value: { taskTot: { ach: { recvMap: { 1: "1" } } } } }],
  ]) {
    const statePath = newStatePath(t);
    let calls = 0;
    const entry = await runAchievementClaimOnly({
      syncValue: makeSync(), statePath, profileId: "profile-a", nowMs: 1760000000001, config: CONFIG, log,
      request: async () => { calls += 1; return response; },
    });
    assert.equal(calls, 1, name);
    assert.equal(entry.phase, "delivery-unknown", name);
    assert.equal(entry.requestAttempted, true, name);
    assert.equal(entry.attemptPhase, "delivery-unknown", name);
    assert.equal(entry.evidence.confirmed, false, name);
    const state = readAchievementClaimState(statePath);
    assert.equal(state.state.claims[0].phase, "delivery-unknown", name);
    const beforeText = fs.readFileSync(statePath, "utf8");

    const rerun = await runAchievementClaimOnly({
      syncValue: makeSync({ recvMap: { 1: 1 } }), statePath, profileId: "profile-a", nowMs: 1760000000099, config: CONFIG, log,
      request: async () => { calls += 1; return { value: { taskTot: { ach: { recvMap: { 2: 1 } } } } }; },
    });
    assert.equal(calls, 1, name + " 不得重发");
    assert.equal(rerun.phase, "state-blocked", name);
    assert.equal(rerun.requestAttempted, false, name);
    assert.ok(rerun.reasons.includes("claim-residue-blocking"), name);
    assert.equal(fs.readFileSync(statePath, "utf8"), beforeText, name + " 残留不得被新候选改写");
  }
});

test("achievement-claim：业务拒绝或传输异常都占位阻断不重发，原始错误文本不落盘不出日志", async (t) => {
  for (const mode of ["returned", "thrown", "transport"]) {
    const statePath = newStatePath(t);
    let calls = 0;
    const request = async () => {
      calls += 1;
      if (mode === "returned") return { errMsg: { code: "E_DEMO", message: "secret-biz-detail" } };
      if (mode === "thrown") throw Object.assign(new Error("secret-thrown-detail"), { errMsg: { code: "E_DEMO" } });
      throw new Error("secret-transport-detail");
    };
    const { logs, log } = collectLogs();
    const entry = await runAchievementClaimOnly({
      syncValue: makeSync(), statePath, profileId: "profile-a", nowMs: 1760000000002, config: CONFIG, log,
      request,
    });
    assert.equal(calls, 1, mode);
    assert.equal(entry.requestAttempted, true, mode);
    assert.equal(entry.phase, mode === "transport" ? "delivery-unknown" : "rejected", mode);
    const state = readAchievementClaimState(statePath);
    assert.equal(state.state.claims[0].phase, entry.phase, mode);
    const stateText = fs.readFileSync(statePath, "utf8");
    const logText = JSON.stringify(logs);
    for (const secret of ["secret-biz-detail", "secret-thrown-detail", "secret-transport-detail"]) {
      assert.equal(stateText.includes(secret), false, mode);
      assert.equal(logText.includes(secret), false, mode);
    }
    const rerun = await runAchievementClaimOnly({
      syncValue: makeSync({ recvMap: { 1: 1 } }), statePath, profileId: "profile-a", config: CONFIG, log,
      request: async () => { calls += 1; return { value: { taskTot: { ach: { recvMap: { 2: 1 } } } } }; },
    });
    assert.equal(calls, 1, mode + " 不得重发");
    assert.equal(rerun.phase, "state-blocked", mode);
  }
});

test("achievement-claim：前4旧项 confirmed 后，新达标的组11 110001 是下个唯一选定；未达时零请求", async (t) => {
  const statePath = newStatePath(t);
  const { log } = collectLogs();
  const oldConfirmed = [10001, 20001, 30001, 170001];
  seedState(statePath, oldConfirmed.map((id) => seedClaim("confirmed", id, "old-" + id)));
  // 本轮首个新候选110001=组11 value60；仅旧4项与组11达标（其余组未达）。
  const reachedGroups = [1, 2, 3, 11, 17];
  const newOnlyProgress = Object.fromEntries(GROUPS.map((g) => [g, reachedGroups.includes(g) ? VALUES[g] : 0]));
  const freshSync = makeSync({ progress: newOnlyProgress });
  const planned = planAchievementClaim(freshSync, CONFIG);
  assert.deepEqual(planned.eligibleTaskIds, [10001, 20001, 30001, 110001, 170001]);

  let calls = 0;
  const notReached = await runAchievementClaimOnly({
    syncValue: makeSync({ progress: { ...newOnlyProgress, 11: VALUES[11] - 1 } }), statePath,
    profileId: "profile-a", config: CONFIG, log,
    request: async () => { calls += 1; return {}; },
  });
  assert.equal(calls, 0, "110001未达阈值不得请求");
  assert.equal(notReached.phase, "no-eligible");
  assert.equal(notReached.requestAttempted, false);
  assert.ok(notReached.reasons.includes("all-eligible-confirmed"));

  const sent = [];
  const entry = await runAchievementClaimOnly({
    syncValue: freshSync, statePath, profileId: "profile-a", nowMs: 1760000000050, config: CONFIG, log,
    request: async (_iface, args) => {
      sent.push(args.id);
      return { value: { taskTot: { ach: { recvMap: { 11: 1 } } } } };
    },
  });
  assert.deepEqual(sent, [110001]);
  assert.equal(entry.selectedTaskId, 110001);
  assert.equal(entry.requestAttempted, true);
  assert.equal(entry.phase, "confirmed");
  assert.equal(entry.evidence.afterRecvCount, 1);
  const state = readAchievementClaimState(statePath);
  assert.equal(state.state.claims.length, 5);
  assert.deepEqual(state.state.claims.slice(0, 4).map((claim) => claim.taskId), oldConfirmed);
  assert.equal(state.state.claims.slice(0, 4).every((claim) => claim.phase === "confirmed"), true);
  assert.equal(state.state.claims[4].taskId, 110001);
  assert.equal(state.state.claims[4].phase, "confirmed");

  let moreCalls = 0;
  const afterAll = await runAchievementClaimOnly({
    syncValue: freshSync, statePath, profileId: "profile-a", config: CONFIG, log,
    request: async () => { moreCalls += 1; return { value: { taskTot: { ach: { recvMap: { 11: 1 } } } } }; },
  });
  assert.equal(moreCalls, 0);
  assert.equal(afterAll.phase, "no-eligible");
  assert.equal(afterAll.requestAttempted, false);
  assert.ok(afterAll.reasons.includes("all-eligible-confirmed"));
  assert.equal(readAchievementClaimState(statePath).state.claims.length, 5);
});

test("achievement-claim：confirmed 的 taskId 永不再选，下次独立 once 按升序选下一个，全确认后零请求", async (t) => {
  const statePath = newStatePath(t);
  const { log } = collectLogs();
  const groupByTask = new Map(ACHIEVEMENT_CLAIM_WHITELIST.map((id) => [id, Math.floor(id / 10000)]));
  const sent = [];
  const request = async (_iface, args) => {
    sent.push(args.id);
    return { value: { taskTot: { ach: { recvMap: { [groupByTask.get(args.id)]: 1 } } } } };
  };
  for (let i = 0; i < WHITELIST.length; i += 1) {
    const entry = await runAchievementClaimOnly({
      syncValue: makeSync(), statePath, profileId: "profile-a", nowMs: 1760000000010 + i, config: CONFIG, log,
      request,
    });
    assert.equal(entry.phase, "confirmed", "第 " + (i + 1) + " 次独立 once");
    assert.equal(entry.requestAttempted, true);
  }
  assert.deepEqual(sent, WHITELIST);
  assert.equal(sent.length, 12);
  const state = readAchievementClaimState(statePath);
  assert.equal(state.state.claims.length, WHITELIST.length);
  assert.equal(state.state.claims.every((claim) => claim.phase === "confirmed"), true);
  assert.equal(new Set(state.state.claims.map((claim) => claim.taskId)).size, WHITELIST.length);

  let extraCalls = 0;
  const fifth = await runAchievementClaimOnly({
    syncValue: makeSync(), statePath, profileId: "profile-a", nowMs: 1760000000020, config: CONFIG, log,
    request: async () => { extraCalls += 1; return { value: { taskTot: { ach: { recvMap: { 1: 1 } } } } }; },
  });
  assert.equal(extraCalls, 0);
  assert.equal(fifth.phase, "no-eligible");
  assert.equal(fifth.requestAttempted, false);
  assert.ok(fifth.reasons.includes("all-eligible-confirmed"));
  assert.equal(readAchievementClaimState(statePath).state.claims.length, WHITELIST.length);
});

test("achievement-claim：旧账本兼容 confirmed 跳过；损坏/错版本/非法记录与四类非 confirmed 残留 fail-closed", async (t) => {
  // 旧账本：version=1、无 profileId/beforeRecvCount/updatedAt 也可读；confirmed=10001 → 只可选 20001。
  {
    const statePath = newStatePath(t);
    seedState(statePath, [seedClaim("confirmed", 10001, "old-attempt")]);
    const sent = [];
    const entry = await runAchievementClaimOnly({
      syncValue: makeSync(), statePath, profileId: "profile-a", config: CONFIG, log: () => {},
      request: async (_iface, args) => { sent.push(args.id); return { value: { taskTot: { ach: { recvMap: { 2: 1 } } } } }; },
    });
    assert.deepEqual(sent, [20001]);
    assert.equal(entry.phase, "confirmed");
    const state = readAchievementClaimState(statePath);
    assert.equal(state.state.claims.length, 2);
    assert.equal(state.state.claims[0].attemptId, "old-attempt");
    assert.equal(state.state.claims[0].phase, "confirmed");
    assert.equal(state.state.claims[1].taskId, 20001);
  }
  // 旧账本本身（无 profileId / updatedAt）可读，不代表可跳过阻断。
  {
    const statePath = newStatePath(t);
    seedState(statePath, [seedClaim("pending", 10001, "old-pending")]);
    const loaded = readAchievementClaimState(statePath);
    assert.equal(loaded.ok, true);
    assert.equal(loaded.exists, true);
    assert.equal(loaded.state.profileId, null);
  }
  for (const phase of [
    ACHIEVEMENT_CLAIM_PHASES.PENDING, ACHIEVEMENT_CLAIM_PHASES.IN_FLIGHT,
    ACHIEVEMENT_CLAIM_PHASES.REJECTED, ACHIEVEMENT_CLAIM_PHASES.DELIVERY_UNKNOWN,
  ]) {
    const statePath = newStatePath(t);
    seedState(statePath, [seedClaim(phase, 20001, "seed-" + phase)]);
    const beforeText = fs.readFileSync(statePath, "utf8");
    let calls = 0;
    const entry = await runAchievementClaimOnly({
      syncValue: makeSync(), statePath, profileId: "profile-a", config: CONFIG, log: () => {},
      request: async () => { calls += 1; return { value: { taskTot: { ach: { recvMap: { 1: 1 } } } } }; },
    });
    assert.equal(calls, 0, phase);
    assert.equal(entry.phase, "state-blocked", phase);
    assert.equal(entry.requestAttempted, false, phase);
    assert.ok(entry.reasons.includes("claim-residue-blocking"), phase);
    assert.equal(fs.readFileSync(statePath, "utf8"), beforeText, phase + " 原样保留");
  }
  for (const [name, text, reason] of [
    ["json", "{not-json", "state-json-invalid"],
    ["version", JSON.stringify({ version: 2, claims: [] }), "state-version-invalid"],
    ["non-whitelist-task", JSON.stringify({ version: 1, claims: [seedClaim("confirmed", 40001)] }), "state-invalid"],
    ["bad-phase", JSON.stringify({ version: 1, claims: [{ ...seedClaim("confirmed", 10001), phase: "done" }] }), "state-invalid"],
  ]) {
    const statePath = newStatePath(t);
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, text, "utf8");
    let calls = 0;
    const entry = await runAchievementClaimOnly({
      syncValue: makeSync(), statePath, profileId: "profile-a", config: CONFIG, log: () => {},
      request: async () => { calls += 1; return {}; },
    });
    assert.equal(calls, 0, name);
    assert.equal(entry.phase, "state-blocked", name);
    assert.equal(entry.requestAttempted, false, name);
    assert.ok(entry.reasons.includes(reason), name + " " + JSON.stringify(entry.reasons));
    assert.equal(fs.readFileSync(statePath, "utf8"), text, name + " 原样保留");
  }
  const missingPath = newStatePath(t);
  assert.deepEqual(readAchievementClaimState(missingPath), { ok: true, exists: false, state: null, error: null });
  assert.deepEqual(createEmptyAchievementClaimState("profile-a"), { version: 1, profileId: "profile-a", claims: [], updatedAt: null });
});

test("achievement-claim：前置不可判定零请求；in-flight 落盘失败时保留 pending 且零请求", async (t) => {
  const { logs, log } = collectLogs();
  let calls = 0;
  const blocked = await runAchievementClaimOnly({
    syncValue: {}, statePath: newStatePath(t), config: CONFIG, log,
    request: async () => { calls += 1; return {}; },
  });
  assert.equal(calls, 0);
  assert.equal(blocked.phase, "preflight-blocked");
  assert.equal(blocked.requestAttempted, false);
  assert.equal(logs.length, 1);

  const statePath = newStatePath(t);
  const realRename = fs.renameSync;
  let renames = 0;
  const mock = t.mock.method(fs, "renameSync", (...args) => {
    renames += 1;
    if (renames === 2) throw new Error("simulated in-flight write failure");
    return realRename(...args);
  });
  try {
    const entry = await runAchievementClaimOnly({
      syncValue: makeSync(), statePath, profileId: "profile-a", nowMs: 1760000000030, config: CONFIG, log: () => {},
      request: async () => { calls += 1; return { value: { taskTot: { ach: { recvMap: { 1: 1 } } } } }; },
    });
    assert.equal(renames, 2);
    assert.equal(calls, 0);
    assert.equal(entry.phase, "state-blocked");
    assert.equal(entry.requestAttempted, false);
    assert.ok(entry.reasons.includes("state-write-failed"));
    const state = readAchievementClaimState(statePath);
    assert.equal(state.state.claims[0].phase, "pending");
  } finally {
    mock.mock.restore();
  }
});
