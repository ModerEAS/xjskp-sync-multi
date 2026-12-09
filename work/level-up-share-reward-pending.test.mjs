import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  LEVEL_UP_SHARE_DAILY_LIMIT,
  LEVEL_UP_SHARE_SETTING_KEY,
  applyLevelUpShareClaimResult,
  beginLevelUpShareAttempt,
  createEmptyLevelUpShareRewardState,
  maybeClaimLevelUpShareReward,
  normalizeLevelUpShareRewardState,
  planLevelUpShareReward,
  recoverLevelUpSharePending,
  saveLevelUpShareRewardState,
  summarizeLevelUpShareRewardState,
} from "./level-up-share-reward.mjs";

// 两阶段落盘（pending）回归测试。
// 用户硬要求「发过了就不要再发一次」：升级奖励的触发依据是**本地观察到的等级变化**，
// 服务端没有「这一级领过没有」的可读账本（重复请求会被静默忽略），所以必须在发请求前
// 先落盘「打算领哪一级」，请求中崩溃 → 下次启动只记结果未知，绝不重发。

const TZ_DAY = (day, hour = 12) => new Date(2026, 11, day, hour, 0, 0).getTime();

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lvlup-share-pending-"));
}

function makeState({ lastObservedLevel = 8, claims = [], pending = null } = {}) {
  return {
    ...createEmptyLevelUpShareRewardState("2088422287159905"),
    lastObservedLevel,
    lastObservedAt: new Date(TZ_DAY(8, 9)).toISOString(),
    updatedAt: new Date(TZ_DAY(8, 9)).toISOString(),
    claims,
    pending,
  };
}

function makeRequestStub(response = { $usrTot: { data: { dmd: 5 } } }) {
  const calls = [];
  const request = async (iface, args, message) => {
    calls.push({ iface, args, message });
    return { value: response, dsName: "G.ISyncData" };
  };
  request.calls = calls;
  return request;
}

function readState(statePath) {
  return JSON.parse(fs.readFileSync(statePath, "utf8"));
}

test("状态结构：空状态带 pending=null；旧版状态文件（无 pending 字段）可兼容读取", () => {
  assert.equal(createEmptyLevelUpShareRewardState("p").pending, null);
  const legacy = {
    version: 1,
    profileId: "p",
    lastObservedLevel: 8,
    lastObservedAt: new Date(TZ_DAY(8, 9)).toISOString(),
    claims: [{ level: 8, at: new Date(TZ_DAY(8, 9)).toISOString(), awarded: true, error: null }],
    updatedAt: new Date(TZ_DAY(8, 9)).toISOString(),
  };
  const normalized = normalizeLevelUpShareRewardState(legacy, { profileId: "p" });
  assert.equal(normalized.pending, null);
  assert.equal(normalized.lastObservedLevel, 8);
  assert.equal(normalized.claims.length, 1);
  const withPending = normalizeLevelUpShareRewardState(
    { ...legacy, pending: { level: 9, fromLevel: 8, at: new Date(TZ_DAY(8, 10)).toISOString() } },
    { profileId: "p" },
  );
  assert.deepEqual(withPending.pending, {
    level: 9,
    fromLevel: 8,
    at: new Date(TZ_DAY(8, 10)).toISOString(),
  });
});

test("阶段一：beginLevelUpShareAttempt 只写 pending，不写 claims / 不占当日次数", () => {
  const at = new Date(TZ_DAY(8, 10)).toISOString();
  const started = beginLevelUpShareAttempt(makeState({ lastObservedLevel: 8 }), {
    level: 9,
    fromLevel: 8,
    at,
  });
  assert.deepEqual(started.pending, { level: 9, fromLevel: 8, at });
  assert.equal(started.claims.length, 0);
  assert.equal(summarizeLevelUpShareRewardState(started, { nowMs: TZ_DAY(8) }).claimsToday, 0);
  assert.deepEqual(
    summarizeLevelUpShareRewardState(started, { nowMs: TZ_DAY(8) }).pending,
    { level: 9, fromLevel: 8, at },
  );
});

test("崩溃恢复：pending 直接转成「已尝试、结果未知」，清空 pending，绝不重发", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const pendingAt = new Date(TZ_DAY(8, 10)).toISOString();
  saveLevelUpShareRewardState({
    statePath,
    state: makeState({
      lastObservedLevel: 9,
      pending: { level: 9, fromLevel: 8, at: pendingAt },
    }),
  });
  const request = makeRequestStub();
  const warnings = [];
  const options = {
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    observedLevel: 9,
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
    warn: (entry) => warnings.push(entry),
  };
  const first = await maybeClaimLevelUpShareReward(options);
  assert.equal(first.action, "skip");
  assert.equal(first.reason, "level-unchanged");
  assert.equal(request.calls.length, 0, "崩溃残留的 pending 绝不能再发一次请求");
  assert.ok(warnings.some((entry) => entry.step === "levelUpShareRewardPendingRecovered"));
  const saved = readState(statePath);
  assert.equal(saved.pending, null);
  assert.equal(saved.claims.length, 1);
  assert.equal(saved.claims[0].level, 9);
  assert.equal(saved.claims[0].awarded, false);
  assert.equal(saved.claims[0].error, "pending-unresolved");
  const summary = summarizeLevelUpShareRewardState(saved, { nowMs: TZ_DAY(8) });
  assert.equal(summary.claimsToday, 1, "结果未知的一次也要占当日次数，避免被当成没领过");
  assert.equal(summary.pending, null);
  // 再跑一轮：既不重发，也不重复记一次
  const second = await maybeClaimLevelUpShareReward(options);
  assert.equal(second.action, "skip");
  assert.equal(request.calls.length, 0);
  assert.equal(readState(statePath).claims.length, 1);
});

test("崩溃恢复不会永久封死后续等级：下一级照常领 1 次", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({
    statePath,
    state: makeState({
      lastObservedLevel: 9,
      pending: { level: 9, fromLevel: 8, at: new Date(TZ_DAY(8, 10)).toISOString() },
    }),
  });
  const request = makeRequestStub();
  const base = {
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
    warn: () => {},
  };
  await maybeClaimLevelUpShareReward({ ...base, observedLevel: 9 });
  assert.equal(request.calls.length, 0);
  const next = await maybeClaimLevelUpShareReward({ ...base, observedLevel: 10 });
  assert.equal(next.action, "claim");
  assert.equal(request.calls.length, 1);
  assert.deepEqual(request.calls[0].args, { shareId: 4, ext: { opType: 1, id: 10 } });
});

test("两阶段证据：请求发出时磁盘上已经有 pending，请求结束后 pending 清空", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({ statePath, state: makeState({ lastObservedLevel: 8 }) });
  const during = [];
  const request = async () => {
    during.push(readState(statePath));
    return { value: { $usrTot: { data: { dmd: 5 } } }, dsName: "G.ISyncData" };
  };
  const result = await maybeClaimLevelUpShareReward({
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    observedLevel: 9,
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(result.action, "claim");
  assert.equal(result.awarded, true);
  assert.equal(during.length, 1);
  assert.deepEqual(during[0].pending, {
    level: 9,
    fromLevel: 8,
    at: new Date(TZ_DAY(8)).toISOString(),
  });
  assert.equal(during[0].claims.length, 0);
  const after = readState(statePath);
  assert.equal(after.pending, null);
  assert.equal(after.claims.length, 1);
  assert.equal(after.claims[0].level, 9);
  assert.equal(after.claims[0].awarded, true);
});

test("pending 落盘失败 → 放弃本次请求（宁可不领也不能冒重复发的险）", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({ statePath, state: makeState({ lastObservedLevel: 8 }) });
  const fileSystem = {
    readFileSync: fs.readFileSync.bind(fs),
    mkdirSync: fs.mkdirSync.bind(fs),
    writeFileSync: () => { throw new Error("disk full"); },
    renameSync: fs.renameSync.bind(fs),
    rmSync: fs.rmSync.bind(fs),
  };
  const request = makeRequestStub();
  const warnings = [];
  const result = await maybeClaimLevelUpShareReward({
    fileSystem,
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    observedLevel: 9,
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
    warn: (entry) => warnings.push(entry),
  });
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "state-write-failed");
  assert.equal(request.calls.length, 0);
  assert.ok(warnings.some((entry) => entry.step === "levelUpShareRewardStateWriteFailed"));
  // 磁盘上的旧状态没有被破坏：仍是 8 级、没有新增 claim
  const saved = readState(statePath);
  assert.equal(saved.lastObservedLevel, 8);
  assert.equal(saved.claims.length, 0);
});

test("请求失败（抛错）：pending 清空 + 记 error，下一轮不会再补发同一级", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({ statePath, state: makeState({ lastObservedLevel: 8 }) });
  let calls = 0;
  const request = async () => {
    calls += 1;
    throw new Error("share reward claim failed: timeout");
  };
  const base = {
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
    warn: () => {},
  };
  const first = await maybeClaimLevelUpShareReward({ ...base, observedLevel: 9 });
  assert.equal(first.action, "claim");
  assert.equal(first.reason, "claim-failed");
  assert.equal(calls, 1);
  const saved = readState(statePath);
  assert.equal(saved.pending, null);
  assert.equal(saved.claims.length, 1);
  assert.match(saved.claims[0].error, /timeout/);
  const second = await maybeClaimLevelUpShareReward({ ...base, observedLevel: 9 });
  assert.equal(second.action, "skip");
  assert.equal(calls, 1, "同一等级失败过也不再补发（服务端可能已经发过奖）");
});

test("防御：状态里残留 pending 时，纯函数判定也不会再发起同一级领取", () => {
  const plan = planLevelUpShareReward({
    state: makeState({
      lastObservedLevel: 8,
      pending: { level: 9, fromLevel: 8, at: new Date(TZ_DAY(8, 10)).toISOString() },
    }),
    observedLevel: 9,
    enabled: true,
    nowMs: TZ_DAY(8),
  });
  assert.equal(plan.action, "skip");
  assert.equal(plan.reason, "already-claimed-level");
});

test("applyLevelUpShareClaimResult 记录结果时必定清空 pending", () => {
  const at = new Date(TZ_DAY(8, 11)).toISOString();
  const state = applyLevelUpShareClaimResult(
    makeState({
      lastObservedLevel: 9,
      pending: { level: 9, fromLevel: 8, at: new Date(TZ_DAY(8, 10)).toISOString() },
    }),
    { level: 9, at, awarded: true },
  );
  assert.equal(state.pending, null);
  assert.equal(state.claims.length, 1);
});

test("崩溃恢复的一次也占当日上限：用满后同日不再领（宁可少领也不多领）", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const at = new Date(TZ_DAY(8, 9)).toISOString();
  saveLevelUpShareRewardState({
    statePath,
    state: makeState({
      lastObservedLevel: 9,
      pending: { level: 9, fromLevel: 8, at },
      claims: [
        { level: 7, at, awarded: true, error: null },
        { level: 8, at, awarded: true, error: null },
      ],
    }),
  });
  const request = makeRequestStub();
  const base = {
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
    warn: () => {},
  };
  const result = await maybeClaimLevelUpShareReward({ ...base, observedLevel: 10 });
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "daily-limit-reached");
  assert.equal(request.calls.length, 0);
  const saved = readState(statePath);
  assert.equal(saved.pending, null);
  const summary = summarizeLevelUpShareRewardState(saved, { nowMs: TZ_DAY(8) });
  assert.equal(summary.claimsToday, LEVEL_UP_SHARE_DAILY_LIMIT);
  // 次日额度重置后，再升一级照常可领（恢复只占当天，不会永久封死）
  const nextDay = await maybeClaimLevelUpShareReward({ ...base, observedLevel: 11, nowMs: TZ_DAY(9) });
  assert.equal(nextDay.action, "claim");
  assert.equal(request.calls.length, 1, "第二天额度正常可用");
  assert.equal(nextDay.level, 11);
});
