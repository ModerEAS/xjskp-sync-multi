import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  CULTIVATION_SHARE_DAILY_LIMIT,
  CULTIVATION_SHARE_DEFAULT_ENABLED,
  CULTIVATION_SHARE_FAILURE_COOLDOWN_MS,
  CULTIVATION_SHARE_ID,
  CULTIVATION_SHARE_MAX_PER_ROUND,
  CULTIVATION_SHARE_REAL_MACHINE_VERIFIED,
  CULTIVATION_SHARE_SETTING_KEY,
  buildCultivationShareArgs,
  buildCultivationShareRewardStatus,
  extractCultivationShareLedger,
  isCultivationShareRewardAwarded,
  maybeClaimCultivationShareReward,
  planCultivationShareReward,
  summarizeCultivationShareRewardState,
} from "./cultivation-share-reward.mjs";
import { createEmptyCultivationShareState, localDayKey } from "./cultivation-share-state.mjs";
import { DEFAULT_PROFILE_SETTINGS as DRYRUN_DEFAULTS } from "./automation-settings-defaults.mjs";
import { DEFAULT_PROFILE_SETTINGS as PROFILE_STORE_DEFAULTS, PROFILE_SETTING_INPUT_KEYS } from "./system/profile-settings-defaults.mjs";
import { normalizeProfileSettings } from "./system/profile-settings-merge.mjs";
import { isSettingWired, listUnwiredSettingKeys } from "./system/setting-availability.mjs";

const NOW = new Date(2026, 11, 21, 18, 0, 0).getTime();
const DAY = (day, hour = 12) => new Date(2026, 11, day, hour, 0, 0).getTime();

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cultivation-share-"));
}

function makeSync({ cultivateMap, withMap = true } = {}) {
  const map = cultivateMap || {
    23001: { flowerId: 23001, status: 2, isRecvShareRwd: 0 },
    23002: { flowerId: 23002, status: 2, isRecvShareRwd: 1 },
    23007: { flowerId: 23007, status: 1, isRecvShareRwd: 0 },
    23008: { flowerId: 23008, status: 0, isRecvShareRwd: 0 },
  };
  return withMap ? { cultivateTot: { cultivateMap: map } } : {};
}

function makeRequestStub(response = { $usrTot: { data: { dmd: 5 } } }, { reject = null } = {}) {
  const calls = [];
  const request = async (iface, args, message) => {
    calls.push({ iface, args, message });
    if (reject) throw reject;
    return { value: response, dsName: "G.ISyncData" };
  };
  request.calls = calls;
  return request;
}

test("分享 7 参数口径：gs.usr.share + ext.opType=1 + ext.id=flowerId", () => {
  assert.equal(CULTIVATION_SHARE_ID, 7);
  assert.deepEqual(buildCultivationShareArgs(23001), { shareId: 7, ext: { opType: 1, id: 23001 } });
  assert.throws(() => buildCultivationShareArgs(0), TypeError);
  assert.throws(() => buildCultivationShareArgs("23001"), TypeError);
});

test("真发奖判据：响应带 $usrTot 才算发奖", () => {
  assert.equal(isCultivationShareRewardAwarded({ $usrTot: { data: {} } }), true);
  assert.equal(isCultivationShareRewardAwarded({ taskTot: {}, shareTot: {} }), false);
  assert.equal(isCultivationShareRewardAwarded(null), false);
  assert.equal(isCultivationShareRewardAwarded([]), false);
});

test("账本：按 cultivateMap 每花 status=2 且 isRecvShareRwd=0 才可领；缺失/未知一律不可领", () => {
  const ledger = extractCultivationShareLedger(makeSync({
    cultivateMap: {
      23001: { flowerId: 23001, status: 2, isRecvShareRwd: 0 },
      23002: { flowerId: 23002, status: 2, isRecvShareRwd: 1 },
      23007: { flowerId: 23007, status: 1, isRecvShareRwd: 0 },
      23008: { flowerId: 23008, status: 0, isRecvShareRwd: 0 },
      23009: { flowerId: 23009, status: 2 },
      23010: { flowerId: 23010, status: 3, isRecvShareRwd: 0 },
    },
  }));
  assert.equal(ledger.known, true);
  assert.deepEqual(ledger.eligibleFlowerIds, [23001]);
  assert.deepEqual(ledger.claimedFlowerIds, [23002]);
  assert.deepEqual(ledger.pendingRecvFlowerIds, [23007]);
  assert.deepEqual(ledger.notCultivatedFlowerIds, [23008]);
  const byId = new Map(ledger.flowers.map((f) => [f.flowerId, f]));
  assert.equal(byId.get(23009).eligible, false, "缺 isRecvShareRwd 必须 fail-closed");
  assert.equal(byId.get(23010).eligible, false, "未知 status 必须不可领");
  const unknown = extractCultivationShareLedger(makeSync({ withMap: false }));
  assert.equal(unknown.known, false);
  assert.equal(extractCultivationShareLedger(null).known, false);
});

test("规划：只有显式 true 才发；账本未知/无候选/当日上限/冷却均跳过", () => {
  const ledger = extractCultivationShareLedger(makeSync());
  const state = createEmptyCultivationShareState("p1");
  assert.equal(planCultivationShareReward({ state, ledger, enabled: false, nowMs: NOW }).reason, "disabled");
  assert.equal(planCultivationShareReward({ state, ledger, enabled: undefined, nowMs: NOW }).reason, "disabled");
  const unknown = extractCultivationShareLedger({});
  assert.equal(planCultivationShareReward({ state, ledger: unknown, enabled: true, nowMs: NOW }).reason, "ledger-unknown");
  const claim = planCultivationShareReward({ state, ledger, enabled: true, nowMs: NOW });
  assert.equal(claim.action, "claim");
  assert.equal(claim.flowerId, 23001, "历史已培育未分享的 23001 必须是候选");
  assert.deepEqual(claim.candidates, [23001]);
  const cooling = { ...state, cooldownUntil: NOW + 1000 };
  assert.equal(planCultivationShareReward({ state: cooling, ledger, enabled: true, nowMs: NOW }).reason, "failure-cooldown");
  const todayAttempts = Array.from({ length: CULTIVATION_SHARE_DAILY_LIMIT }, (_, i) => ({
    flowerId: 23090 + i, at: new Date(NOW - 60000 * (i + 1)).toISOString(), awarded: false, error: null,
  }));
  assert.equal(planCultivationShareReward({ state: { ...state, attempts: todayAttempts }, ledger, enabled: true, nowMs: NOW }).reason, "daily-limit");
  const yesterday = todayAttempts.map((a) => ({ ...a, at: new Date(DAY(20)).toISOString() }));
  assert.equal(planCultivationShareReward({ state: { ...state, attempts: yesterday }, ledger, enabled: true, nowMs: NOW }).action, "claim");
  const attempted = { ...state, attempts: [{ flowerId: 23001, at: new Date(NOW).toISOString(), awarded: false, error: null }] };
  assert.equal(planCultivationShareReward({ state: attempted, ledger, enabled: true, nowMs: NOW }).reason, "no-candidates");
});

test("默认关：未显式 true 时零请求（含缺省/undefined/false）", async () => {
  for (const settings of [{}, { [CULTIVATION_SHARE_SETTING_KEY]: false }, undefined]) {
    const dir = tmpDir();
    const request = makeRequestStub();
    const result = await maybeClaimCultivationShareReward({
      request, settings, sync: makeSync(), statePath: path.join(dir, "state.json"), nowMs: NOW,
    });
    assert.equal(request.calls.length, 0);
    assert.equal(result.action, "skip");
    assert.equal(result.reason, "disabled");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("账本未知：即使开关显式 true 也零请求（fail-closed）", async () => {
  const dir = tmpDir();
  const request = makeRequestStub();
  const result = await maybeClaimCultivationShareReward({
    request,
    settings: { [CULTIVATION_SHARE_SETTING_KEY]: true },
    sync: {},
    statePath: path.join(dir, "state.json"),
    nowMs: NOW,
  });
  assert.equal(request.calls.length, 0);
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "ledger-unknown");
});

test("两阶段落盘：请求前 pending 已写盘，成功后转 attempts；响应无 $usrTot 不算成功且进冷却", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "state.json");
  let pendingOnDisk = null;
  const request = async (iface, args) => {
    pendingOnDisk = JSON.parse(fs.readFileSync(statePath, "utf8")).pending;
    return { value: { $usrTot: { data: {} } } };
  };
  const ok = await maybeClaimCultivationShareReward({
    request, settings: { [CULTIVATION_SHARE_SETTING_KEY]: true }, sync: makeSync(), statePath, nowMs: NOW,
  });
  assert.equal(ok.action, "claim");
  assert.equal(ok.awarded, true);
  assert.equal(ok.flowerId, 23001);
  assert.deepEqual(pendingOnDisk, { flowerId: 23001, at: new Date(NOW).toISOString() });
  const after = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(after.pending, null);
  assert.equal(after.attempts.length, 1);
  assert.equal(after.attempts[0].awarded, true);
  assert.equal(after.cooldownUntil, null);

  const dir2 = tmpDir();
  const statePath2 = path.join(dir2, "state.json");
  const request2 = makeRequestStub({ taskTot: {}, shareTot: {} });
  const unknown = await maybeClaimCultivationShareReward({
    request: request2, settings: { [CULTIVATION_SHARE_SETTING_KEY]: true }, sync: makeSync(), statePath: statePath2, nowMs: NOW,
  });
  assert.equal(request2.calls.length, 1);
  assert.equal(unknown.action, "claim");
  assert.equal(unknown.awarded, false, "没有 $usrTot 不能当成功");
  assert.equal(unknown.reason, "accepted-without-award");
  const after2 = JSON.parse(fs.readFileSync(statePath2, "utf8"));
  assert.equal(after2.attempts[0].awarded, false);
  assert.ok(after2.cooldownUntil > NOW, "未知结果必须进冷却");
});

test("失败与绝不重发：请求异常记 attempts + 冷却；冷却后换下一朵；同花永不重发", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "state.json");
  const request = makeRequestStub(undefined, { reject: new Error("network down") });
  const result = await maybeClaimCultivationShareReward({
    request, settings: { [CULTIVATION_SHARE_SETTING_KEY]: true }, sync: makeSync(), statePath, nowMs: NOW,
  });
  assert.equal(request.calls.length, 1);
  assert.equal(result.action, "claim");
  assert.equal(result.reason, "request-failed");
  assert.equal(result.awarded, false);
  const stateAfter = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(stateAfter.attempts[0].flowerId, 23001);
  assert.equal(stateAfter.attempts[0].awarded, false);
  assert.match(stateAfter.attempts[0].error, /network down/);
  assert.ok(stateAfter.cooldownUntil >= NOW + CULTIVATION_SHARE_FAILURE_COOLDOWN_MS);
  // 冷却内零请求
  const coolingRequest = makeRequestStub();
  const cooling = await maybeClaimCultivationShareReward({
    request: coolingRequest, settings: { [CULTIVATION_SHARE_SETTING_KEY]: true }, sync: makeSync(), statePath, nowMs: NOW + 1000,
  });
  assert.equal(coolingRequest.calls.length, 0);
  assert.equal(cooling.reason, "failure-cooldown");
  // 冷却后：23001 已尝试过，即使账本仍为 0 也绝不重发；有别的可领才发别的
  const sync2 = makeSync({ cultivateMap: {
    23001: { flowerId: 23001, status: 2, isRecvShareRwd: 0 },
    23002: { flowerId: 23002, status: 2, isRecvShareRwd: 0 },
  } });
  const laterRequest = makeRequestStub();
  const later = await maybeClaimCultivationShareReward({
    request: laterRequest, settings: { [CULTIVATION_SHARE_SETTING_KEY]: true }, sync: sync2, statePath, nowMs: NOW + CULTIVATION_SHARE_FAILURE_COOLDOWN_MS + 1,
  });
  assert.equal(laterRequest.calls.length, 1);
  assert.equal(laterRequest.calls[0].args.ext.id, 23002, "23001 已尝试过绝不重发，换 23002");
  assert.equal(later.flowerId, 23002);
  // 再同同步只剩余 23001（未成功）→ 无候选，零请求
  const againRequest = makeRequestStub();
  const again = await maybeClaimCultivationShareReward({
    request: againRequest, settings: { [CULTIVATION_SHARE_SETTING_KEY]: true }, sync: sync2, statePath, nowMs: NOW + CULTIVATION_SHARE_FAILURE_COOLDOWN_MS + 2,
  });
  assert.equal(againRequest.calls.length, 0);
  assert.equal(again.reason, "no-candidates");
});

test("pending 恢复：上次请求中崩溃 → 不重发，只记一次未知尝试并冷却", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "state.json");
  const state = { ...createEmptyCultivationShareState("p1"), pending: { flowerId: 23001, at: new Date(NOW - 1000).toISOString() } };
  fs.writeFileSync(statePath, JSON.stringify(state));
  const request = makeRequestStub();
  const result = await maybeClaimCultivationShareReward({
    request, settings: { [CULTIVATION_SHARE_SETTING_KEY]: true }, sync: makeSync(), statePath, nowMs: NOW,
  });
  assert.equal(request.calls.length, 0);
  assert.equal(result.action, "recover");
  assert.equal(result.reason, "pending-recovered");
  const after = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(after.pending, null);
  assert.equal(after.attempts.length, 1);
  assert.equal(after.attempts[0].flowerId, 23001);
  assert.equal(after.attempts[0].awarded, false);
  const nextRequest = makeRequestStub();
  const next = await maybeClaimCultivationShareReward({
    request: nextRequest, settings: { [CULTIVATION_SHARE_SETTING_KEY]: true }, sync: makeSync(), statePath, nowMs: NOW + 1000,
  });
  assert.equal(nextRequest.calls.length, 0);
  assert.equal(next.reason, "failure-cooldown");
});

test("落盘失败不发请求（否则无法保证崩溃不重发）", async () => {
  const request = makeRequestStub();
  const brokenFs = {
    mkdirSync() { throw new Error("disk full"); },
    writeFileSync() { throw new Error("disk full"); },
    readFileSync() { throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); },
    renameSync() { throw new Error("disk full"); },
    existsSync() { return false; },
  };
  const result = await maybeClaimCultivationShareReward({
    request,
    settings: { [CULTIVATION_SHARE_SETTING_KEY]: true },
    sync: makeSync(),
    statePath: path.join(tmpDir(), "state.json"),
    nowMs: NOW,
    fileSystem: brokenFs,
  });
  assert.equal(request.calls.length, 0);
  assert.equal(result.reason, "state-write-failed");
});

test("状态摘要：默认开、已实机验证、账本可领/已领/待收/未培育与每花 isRecvShareRwd 可见", () => {
  assert.equal(CULTIVATION_SHARE_DEFAULT_ENABLED, true);
  assert.equal(CULTIVATION_SHARE_REAL_MACHINE_VERIFIED, true);
  const status = buildCultivationShareRewardStatus({
    sync: makeSync(),
    settings: {},
    state: createEmptyCultivationShareState("p1"),
    nameMap: { 23001: "白百合", 23002: "康乃馨", 23007: "紫罗兰", 23008: "粉郁金香" },
    nowMs: NOW,
  });
  assert.equal(status.defaultEnabled, true);
  assert.equal(status.realMachineVerified, true);
  assert.equal(status.configuredEnabled, true);
  assert.equal(status.effectiveEnabled, true);
  assert.equal(status.ledger.known, true);
  assert.equal(status.ledger.counts.eligible, 1);
  assert.equal(status.ledger.counts.claimed, 1);
  assert.equal(status.ledger.counts.pendingRecv, 1);
  assert.equal(status.ledger.counts.notCultivated, 1);
  assert.deepEqual(status.ledger.eligibleFlowerIds, [23001]);
  const f23002 = status.ledger.flowers.find((f) => f.flowerId === 23002);
  assert.equal(f23002.isRecvShareRwd, 1);
  assert.equal(f23002.verdictText, "已领");
  const f23001 = status.ledger.flowers.find((f) => f.flowerId === 23001);
  assert.equal(f23001.isRecvShareRwd, 0);
  assert.equal(f23001.name, "白百合");
  assert.equal(f23001.verdictText, "可领");
  assert.equal(status.plan.action, "claim");
  assert.equal(status.plan.reason, "eligible");
  const offStatus = buildCultivationShareRewardStatus({
    sync: makeSync(), settings: { [CULTIVATION_SHARE_SETTING_KEY]: false }, state: createEmptyCultivationShareState("p1"), nowMs: NOW,
  });
  assert.equal(offStatus.configuredEnabled, false);
  assert.equal(offStatus.effectiveEnabled, false);
  assert.equal(offStatus.plan.reason, "disabled");
  const onStatus = buildCultivationShareRewardStatus({
    sync: makeSync(), settings: { [CULTIVATION_SHARE_SETTING_KEY]: true }, state: createEmptyCultivationShareState("p1"), nowMs: NOW,
  });
  assert.equal(onStatus.effectiveEnabled, true);
  assert.equal(onStatus.plan.action, "claim");
  assert.equal(onStatus.plan.flowerId, 23001);
  assert.equal(onStatus.maxPerRound, CULTIVATION_SHARE_MAX_PER_ROUND);
  assert.equal(onStatus.dailyLimit, CULTIVATION_SHARE_DAILY_LIMIT);
});

test("默认值与设置接线：dryrun 与 profile-store 两处一致为 true（实机验证后默认开）；仅显式 false 才关；可用性已接线", () => {
  assert.equal(DRYRUN_DEFAULTS[CULTIVATION_SHARE_SETTING_KEY], true);
  assert.equal(PROFILE_STORE_DEFAULTS[CULTIVATION_SHARE_SETTING_KEY], true);
  assert.equal(CULTIVATION_SHARE_DEFAULT_ENABLED, true);
  assert.ok(PROFILE_SETTING_INPUT_KEYS.includes(CULTIVATION_SHARE_SETTING_KEY));
  assert.equal(normalizeProfileSettings({})[CULTIVATION_SHARE_SETTING_KEY], true);
  assert.equal(normalizeProfileSettings({ claimCultivationShareReward: true })[CULTIVATION_SHARE_SETTING_KEY], true);
  assert.equal(normalizeProfileSettings({ claimCultivationShareReward: false })[CULTIVATION_SHARE_SETTING_KEY], false);
  assert.equal(isSettingWired(CULTIVATION_SHARE_SETTING_KEY), true);
  assert.ok(!listUnwiredSettingKeys().includes(CULTIVATION_SHARE_SETTING_KEY));
});

test("本地日键与摘要：按本地日期统计当日尝试", () => {
  assert.equal(localDayKey(NOW), "2026-12-21");
  const state = { ...createEmptyCultivationShareState("p1"), attempts: [
    { flowerId: 23001, at: new Date(NOW - 3600000).toISOString(), awarded: true, error: null },
    { flowerId: 23002, at: new Date(DAY(20)).toISOString(), awarded: true, error: null },
  ] };
  const summary = summarizeCultivationShareRewardState(state, { nowMs: NOW });
  assert.equal(summary.attemptsToday, 1);
  assert.equal(summary.attemptsTotal, 2);
  assert.equal(summary.lastAttempt.flowerId, 23002);
});

test("缓存损坏 fail-closed：不发任何请求", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "share.json");
  fs.writeFileSync(statePath, "{bad-json", "utf8");
  const request = makeRequestStub();
  const result = await maybeClaimCultivationShareReward({
    request,
    settings: { [CULTIVATION_SHARE_SETTING_KEY]: true },
    sync: makeSync(),
    statePath,
    nowMs: NOW,
  });
  assert.equal(request.calls.length, 0);
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "state-invalid");
  fs.rmSync(dir, { recursive: true, force: true });
});
