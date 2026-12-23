import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  CULTIVATION_RECV_DEFAULT_ENABLED,
  CULTIVATION_RECV_FAILURE_COOLDOWN_MS,
  CULTIVATION_RECV_IFACE,
  CULTIVATION_RECV_MAX_PER_ROUND,
  CULTIVATION_RECV_REAL_MACHINE_VERIFIED,
  applyCultivationRecvResult,
  mergeCultivationRecvResponseSync,
  beginCultivationRecvAttempt,
  buildCultivationRecvArgs,
  buildCultivationRecvStatus,
  extractCultivationRecvLedger,
  isCultivationRecvEnabled,
  maybeClaimCultivationRecvReward,
  planCultivationRecv,
  summarizeCultivationRecvState,
} from "./cultivation-recv-reward.mjs";
import {
  createEmptyCultivationRecvState,
  normalizeCultivationRecvState,
} from "./cultivation-recv-state.mjs";
import { extractCultivationShareLedger } from "./cultivation-share-reward.mjs";

const NOW = new Date(2026, 11, 21, 19, 0, 0).getTime();

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cultivation-recv-"));
}

function makeSync(map = {
  23001: { flowerId: 23001, status: 2, isRecvShareRwd: 1 },
  23007: { flowerId: 23007, status: 1, isRecvShareRwd: 0 },
  23008: { flowerId: 23008, status: 0, isRecvShareRwd: 0 },
}) {
  return { cultivateTot: { cultivateMap: map } };
}

test("常量与默认值：独立接口、默认开启、单轮 1 次、已实机验证", () => {
  assert.equal(CULTIVATION_RECV_IFACE, "gs.cultivate.recv");
  assert.equal(CULTIVATION_RECV_DEFAULT_ENABLED, true);
  assert.equal(CULTIVATION_RECV_MAX_PER_ROUND, 1);
  assert.equal(CULTIVATION_RECV_REAL_MACHINE_VERIFIED, true);
  assert.equal(CULTIVATION_RECV_FAILURE_COOLDOWN_MS, 30 * 60 * 1000);
});

test("开关：默认开启，只有 AUTO_CULTIVATION_RECV=0 才关闭", () => {
  assert.equal(isCultivationRecvEnabled({}), true);
  assert.equal(isCultivationRecvEnabled({ AUTO_CULTIVATION_RECV: "1" }), true);
  assert.equal(isCultivationRecvEnabled({ AUTO_CULTIVATION_RECV: "0" }), false);
});

test("账本抽取：只把 status===1 当成熟待领；status=0/2/缺字段不候选", () => {
  const sync = makeSync({
    23007: { flowerId: 23007, status: 1, isRecvShareRwd: 0 },
    23001: { flowerId: 23001, status: 2, isRecvShareRwd: 1 },
    23008: { flowerId: 23008, status: 0, isRecvShareRwd: 0 },
    23009: { flowerId: 23009 },
    23010: { flowerId: 23010, status: "1" },
  });
  const ledger = extractCultivationRecvLedger(sync);
  assert.equal(ledger.known, true);
  assert.equal(ledger.sourcePath, "cultivateTot.cultivateMap");
  assert.deepEqual(ledger.maturedFlowerIds, [23007, 23010]);
  assert.deepEqual(ledger.claimedFlowerIds, [23001]);
  assert.deepEqual(ledger.notCultivatedFlowerIds, [23008]);
  assert.deepEqual(ledger.unknownStatusFlowerIds, [23009]);

  const missing = extractCultivationRecvLedger({});
  assert.equal(missing.known, false);
  assert.deepEqual(missing.maturedFlowerIds, []);
});

test("账本未知：即使开启也零请求（fail-closed）", async () => {
  const dir = tmpDir();
  const calls = [];
  const result = await maybeClaimCultivationRecvReward({
    request: async (...args) => { calls.push(args); return { value: {} }; },
    sync: {},
    enabled: true,
    statePath: path.join(dir, "state.json"),
    nowMs: NOW,
  });
  assert.equal(calls.length, 0);
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "ledger-unknown");
});

test("开关关闭：零请求", async () => {
  const dir = tmpDir();
  const calls = [];
  const result = await maybeClaimCultivationRecvReward({
    request: async (...args) => { calls.push(args); return { value: {} }; },
    sync: makeSync(),
    enabled: false,
    statePath: path.join(dir, "state.json"),
    nowMs: NOW,
  });
  assert.equal(calls.length, 0);
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "disabled");
});

test("成功路径：仅 1 次 recv；请求前 pending 已落盘；回包后清 pending 记 attempts；同花下轮不再发", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "state.json");
  const calls = [];
  let pendingOnDisk = null;
  const request = async (iface, args) => {
    calls.push({ iface, args });
    pendingOnDisk = JSON.parse(fs.readFileSync(statePath, "utf8")).pending;
    return {
      value: {
        $usrTot: { data: {} },
        cultivateTot: { cultivateMap: { 23007: { flowerId: 23007, status: 2, isRecvShareRwd: 0 } } },
      },
    };
  };
  const first = await maybeClaimCultivationRecvReward({
    request, sync: makeSync(), enabled: true, statePath, nowMs: NOW,
  });
  assert.equal(first.action, "claim");
  assert.equal(first.reason, "accepted");
  assert.equal(first.claimed, true);
  assert.equal(first.flowerId, 23007);
  assert.deepEqual(calls, [{ iface: "gs.cultivate.recv", args: { flowerId: 23007 } }]);
  assert.deepEqual(pendingOnDisk, { flowerId: 23007, at: new Date(NOW).toISOString() });
  assert.equal(first.responseHasUsrTot, true);
  assert.ok(first.responseKeys.includes("cultivateTot"));
  assert.ok(first.responseKeys.includes("$usrTot"));

  const after = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(after.pending, null);
  assert.equal(after.attempts.length, 1);
  assert.equal(after.attempts[0].flowerId, 23007);
  assert.equal(after.attempts[0].claimed, true);
  assert.equal(after.cooldownUntil, null);

  // 旧账本仍显示 status=1（拿的是上一轮同步）：同一朵花也绝不重发。
  const second = await maybeClaimCultivationRecvReward({
    request, sync: makeSync(), enabled: true, statePath, nowMs: NOW + 60_000,
  });
  assert.equal(calls.length, 1);
  assert.equal(second.action, "skip");
  assert.equal(second.reason, "all-attempted");
});

test("请求失败：claimed=false、冷却 30 分钟；冷却内零请求；同花永不再发", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "state.json");
  let calls = 0;
  const request = async () => { calls += 1; throw new Error("boom"); };
  const first = await maybeClaimCultivationRecvReward({
    request, sync: makeSync(), enabled: true, statePath, nowMs: NOW,
  });
  assert.equal(first.action, "claim");
  assert.equal(first.claimed, false);
  assert.equal(first.reason, "request-failed");
  assert.equal(first.error, "boom");
  const after = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(after.pending, null);
  assert.equal(after.attempts[0].claimed, false);
  assert.equal(after.attempts[0].error, "boom");
  assert.equal(after.cooldownUntil, NOW + CULTIVATION_RECV_FAILURE_COOLDOWN_MS);

  const inCooldown = await maybeClaimCultivationRecvReward({
    request, sync: makeSync(), enabled: true, statePath, nowMs: NOW + 5 * 60_000,
  });
  assert.equal(inCooldown.action, "skip");
  assert.equal(inCooldown.reason, "failure-cooldown");

  const afterCooldown = await maybeClaimCultivationRecvReward({
    request, sync: makeSync(), enabled: true, statePath, nowMs: NOW + 31 * 60_000,
  });
  assert.equal(afterCooldown.action, "skip");
  assert.equal(afterCooldown.reason, "all-attempted");
  assert.equal(calls, 1);
});

test("崩溃恢复：遗留 pending 时零请求，转 attempts 并冷却", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "state.json");
  fs.writeFileSync(statePath, JSON.stringify({
    version: 1,
    pending: { flowerId: 23007, at: new Date(NOW - 1000).toISOString() },
    attempts: [],
    cooldownUntil: null,
  }));
  let calls = 0;
  const result = await maybeClaimCultivationRecvReward({
    request: async () => { calls += 1; return { value: {} }; },
    sync: makeSync(), enabled: true, statePath, nowMs: NOW,
  });
  assert.equal(calls, 0);
  assert.equal(result.action, "recover");
  assert.equal(result.reason, "pending-recovered");
  assert.equal(result.flowerId, 23007);
  const after = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(after.pending, null);
  assert.equal(after.attempts.length, 1);
  assert.equal(after.attempts[0].flowerId, 23007);
  assert.equal(after.attempts[0].claimed, false);
  assert.equal(after.cooldownUntil, NOW + CULTIVATION_RECV_FAILURE_COOLDOWN_MS);
});

test("多候选：单轮只发第一个；下一轮发第二个；再下一轮 0 请求", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "state.json");
  const sync = makeSync({
    23007: { flowerId: 23007, status: 1, isRecvShareRwd: 0 },
    23009: { flowerId: 23009, status: 1, isRecvShareRwd: 0 },
  });
  const calls = [];
  const request = async (iface, args) => { calls.push(args.flowerId); return { value: {} }; };
  const first = await maybeClaimCultivationRecvReward({
    request, sync, enabled: true, statePath, nowMs: NOW,
  });
  assert.equal(first.flowerId, 23007);
  assert.deepEqual(first.candidates, [23007, 23009]);
  const second = await maybeClaimCultivationRecvReward({
    request, sync, enabled: true, statePath, nowMs: NOW + 1000,
  });
  assert.equal(second.flowerId, 23009);
  assert.deepEqual(second.candidates, [23009]);
  const third = await maybeClaimCultivationRecvReward({
    request, sync, enabled: true, statePath, nowMs: NOW + 2000,
  });
  assert.equal(third.action, "skip");
  assert.equal(third.reason, "all-attempted");
  assert.deepEqual(calls, [23007, 23009]);
});

test("状态写入失败：不发请求（两阶段的第一阶段失败必须放弃）", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "state.json");
  const calls = [];
  const fileSystem = {
    readFileSync: () => { const e = new Error("missing"); e.code = "ENOENT"; throw e; },
    mkdirSync: () => {},
    writeFileSync: () => { throw new Error("disk full"); },
    renameSync: () => {},
  };
  const result = await maybeClaimCultivationRecvReward({
    request: async (...args) => { calls.push(args); return { value: {} }; },
    sync: makeSync(), enabled: true, statePath, nowMs: NOW, fileSystem,
  });
  assert.equal(calls.length, 0);
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "state-write-failed");
});

test("参数与服务端结果：buildCultivationRecvArgs 校验正整数；回包缺 $usrTot 仍算受理（recorded）", () => {
  assert.deepEqual(buildCultivationRecvArgs(23007), { flowerId: 23007 });
  assert.throws(() => buildCultivationRecvArgs("abc"), TypeError);
  assert.throws(() => buildCultivationRecvArgs(0), TypeError);

  const state = beginCultivationRecvAttempt(createEmptyCultivationRecvState(), {
    flowerId: 23007, at: new Date(NOW).toISOString(),
  });
  assert.deepEqual(state.pending, { flowerId: 23007, at: new Date(NOW).toISOString() });
  const done = applyCultivationRecvResult(state, {
    flowerId: 23007, at: new Date(NOW + 1000).toISOString(), claimed: true,
  });
  assert.equal(done.pending, null);
  assert.equal(done.attempts.length, 1);
  assert.equal(done.attempts[0].claimed, true);
  assert.equal(done.cooldownUntil, null);
  const plan = planCultivationRecv({
    state: done,
    ledger: extractCultivationRecvLedger(makeSync()),
    enabled: true,
    nowMs: NOW + 2000,
  });
  assert.equal(plan.action, "skip");
  assert.equal(plan.reason, "all-attempted");
});

test("状态摘要：default/enabled/账本候选/pending/冷却/lastAttempt/lastRound/lastError", () => {
  const done = normalizeCultivationRecvState({
    pending: null,
    attempts: [{ flowerId: 23007, at: new Date(NOW - 1000).toISOString(), claimed: true, error: null }],
    cooldownUntil: null,
  });
  const status = buildCultivationRecvStatus({
    sync: makeSync(),
    state: done,
    lastRound: { action: "claim", reason: "accepted", flowerId: 23007, claimed: true, at: new Date(NOW - 1000).toISOString(), cycle: 5 },
    nameMap: { 23007: "紫罗兰" },
    nowMs: NOW,
    enabled: true,
  });
  assert.equal(status.defaultEnabled, true);
  assert.equal(status.enabled, true);
  assert.equal(status.realMachineVerified, true);
  assert.equal(status.ledgerKnown, true);
  assert.equal(status.ledgerSourcePath, "cultivateTot.cultivateMap");
  assert.deepEqual(status.maturedFlowerIds, [23007]);
  assert.deepEqual(status.candidateFlowerIds, []);
  assert.deepEqual(status.attemptedFlowerIds, [23007]);
  assert.deepEqual(status.claimedFlowerIds, [23007]);
  assert.equal(status.pending, null);
  assert.equal(status.attemptsTotal, 1);
  assert.equal(status.cooldownUntil, null);
  assert.equal(status.cooldownActive, false);
  assert.equal(status.lastAttempt.flowerId, 23007);
  assert.equal(status.lastAttempt.claimed, true);
  assert.equal(status.lastRound.flowerId, 23007);
  assert.equal(status.lastError, null);
  const flower = status.candidates.find((c) => c.flowerId === 23007);
  assert.equal(flower.name, "紫罗兰");
  assert.equal(flower.verdict, "matured");
  assert.equal(status.plan.action, "skip");

  const errored = normalizeCultivationRecvState({
    attempts: [{ flowerId: 23007, at: new Date(NOW - 1000).toISOString(), claimed: false, error: "boom" }],
    cooldownUntil: NOW + 10000,
  });
  const erroredStatus = buildCultivationRecvStatus({
    sync: makeSync(), state: errored, nowMs: NOW, enabled: true,
  });
  assert.equal(erroredStatus.cooldownActive, true);
  assert.equal(erroredStatus.lastError, "boom");
  assert.equal(erroredStatus.plan.reason, "failure-cooldown");
});

test("同轮衔接 share7：只合并服务端真实回包；回包带 status=2 才同轮可领，缺 cultivateTot 时不领也不造假投影", async () => {
  const original = makeSync();
  assert.deepEqual(extractCultivationShareLedger(original).eligibleFlowerIds, []);

  // 真实回包带 cultivateTot 且该花 status=2 → 合并后 share 账本判可领。
  const dir = tmpDir();
  const statePath = path.join(dir, "state.json");
  const result = await maybeClaimCultivationRecvReward({
    request: async () => ({ value: { cultivateTot: { cultivateMap: { 23007: { flowerId: 23007, status: 2, isRecvShareRwd: 0 } } } } }),
    sync: original, enabled: true, statePath, nowMs: NOW,
  });
  assert.equal(result.claimed, true);
  const merged = mergeCultivationRecvResponseSync(original, result.responseValue);
  assert.equal(original.cultivateTot.cultivateMap[23007].status, 1);
  assert.equal(merged.cultivateTot.cultivateMap[23007].status, 2);
  assert.equal(merged.cultivateTot.cultivateMap[23007].isRecvShareRwd, 0);
  assert.deepEqual(extractCultivationShareLedger(merged).eligibleFlowerIds, [23007]);

  // 回包没带 cultivateTot：绝不把本地 status 投影成 2；share7 本轮不领（不记 attempt），下一轮真实同步后再领。
  const mergedWithoutStatus = mergeCultivationRecvResponseSync(original, { $usrTot: {} });
  assert.equal(mergedWithoutStatus.cultivateTot.cultivateMap[23007].status, 1);
  assert.deepEqual(extractCultivationShareLedger(mergedWithoutStatus).eligibleFlowerIds, []);
  assert.deepEqual(extractCultivationShareLedger(original).eligibleFlowerIds, []);
});
test("summarizeCultivationRecvState 给出 attempts/pending/cooldown/lastAttempt", () => {
  const state = normalizeCultivationRecvState({
    pending: { flowerId: 23007, at: new Date(NOW).toISOString() },
    attempts: [],
    cooldownUntil: NOW + 5000,
  });
  const summary = summarizeCultivationRecvState(state, { nowMs: NOW });
  assert.equal(summary.attemptsTotal, 0);
  assert.deepEqual(summary.pending, { flowerId: 23007, at: new Date(NOW).toISOString() });
  assert.equal(summary.cooldownActive, true);
  assert.equal(summary.cooldownUntil, NOW + 5000);
  assert.equal(summary.lastAttempt, null);
});

test("缓存损坏 fail-closed：不发任何请求", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "recv.json");
  fs.writeFileSync(statePath, "{bad-json", "utf8");
  const calls = [];
  const request = async (iface, args) => { calls.push({ iface, args }); return { value: {} }; };
  const result = await maybeClaimCultivationRecvReward({
    request, sync: makeSync(), enabled: true, statePath, nowMs: NOW,
  });
  assert.equal(calls.length, 0);
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "state-invalid");
});
