import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  LEVEL_UP_SHARE_DAILY_LIMIT,
  LEVEL_UP_SHARE_ID,
  LEVEL_UP_SHARE_SETTING_KEY,
  applyLevelUpShareClaimResult,
  buildLevelUpShareArgs,
  buildLevelUpShareRewardReminder,
  createEmptyLevelUpShareRewardState,
  isLevelUpShareRewardAwarded,
  loadLevelUpShareRewardState,
  maybeClaimLevelUpShareReward,
  planLevelUpShareReward,
  resolveLevelUpShareRewardStatePath,
  saveLevelUpShareRewardState,
  summarizeLevelUpShareRewardState,
} from "./level-up-share-reward.mjs";

const TZ_DAY = (day, hour = 12) => new Date(2026, 11, day, hour, 0, 0).getTime();

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "lvlup-share-"));
}

function makeState({ lastObservedLevel = 8, claims = [] } = {}) {
  return {
    ...createEmptyLevelUpShareRewardState("2088000000000001"),
    lastObservedLevel,
    lastObservedAt: new Date(TZ_DAY(8, 9)).toISOString(),
    updatedAt: new Date(TZ_DAY(8, 9)).toISOString(),
    claims,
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

test("buildLevelUpShareArgs 使用客户端真实形态 shareId=4 / opType=1 / id=当前等级", () => {
  assert.deepEqual(buildLevelUpShareArgs(9), { shareId: 4, ext: { opType: 1, id: 9 } });
  assert.equal(LEVEL_UP_SHARE_ID, 4);
  assert.throws(() => buildLevelUpShareArgs(0), TypeError);
  assert.throws(() => buildLevelUpShareArgs("8"), TypeError);
});

test("isLevelUpShareRewardAwarded 以响应是否含 $usrTot 判断真实发奖", () => {
  assert.equal(isLevelUpShareRewardAwarded({ $usrTot: {}, taskTot: {}, shareTot: {} }), true);
  assert.equal(isLevelUpShareRewardAwarded({ taskTot: {}, shareTot: {} }), false);
  assert.equal(isLevelUpShareRewardAwarded(null), false);
  assert.equal(isLevelUpShareRewardAwarded("x"), false);
});

test("首次观察只记基线，不发请求", () => {
  const plan = planLevelUpShareReward({
    state: createEmptyLevelUpShareRewardState("p"),
    observedLevel: 8,
    enabled: true,
    nowMs: TZ_DAY(8),
  });
  assert.equal(plan.action, "skip");
  assert.equal(plan.reason, "baseline-recorded");
  assert.equal(plan.nextState.lastObservedLevel, 8);
  assert.equal(plan.nextState.claims.length, 0);
});

test("等级未变 → 不发请求", () => {
  const plan = planLevelUpShareReward({
    state: makeState({ lastObservedLevel: 8 }),
    observedLevel: 8,
    enabled: true,
    nowMs: TZ_DAY(8),
  });
  assert.equal(plan.action, "skip");
  assert.equal(plan.reason, "level-unchanged");
});

test("涨 1 级 → 发 1 次，参数 id = 新等级", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({ statePath, state: makeState({ lastObservedLevel: 8 }) });
  const request = makeRequestStub();
  const logs = [];
  const result = await maybeClaimLevelUpShareReward({
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    observedLevel: 9,
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: (entry) => logs.push(entry),
  });
  assert.equal(result.action, "claim");
  assert.equal(result.awarded, true);
  assert.equal(request.calls.length, 1);
  assert.equal(request.calls[0].iface, "gs.usr.share");
  assert.deepEqual(request.calls[0].args, { shareId: 4, ext: { opType: 1, id: 9 } });
  assert.ok(logs.some((entry) => entry.step === "levelUpShareRewardClaim" && entry.awarded === true));
});

test("设置关闭 → 只记录等级基线，绝不发请求", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({ statePath, state: makeState({ lastObservedLevel: 8 }) });
  const request = makeRequestStub();
  const result = await maybeClaimLevelUpShareReward({
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: false },
    observedLevel: 9,
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "disabled");
  assert.equal(request.calls.length, 0);
  const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(saved.lastObservedLevel, 9);
});

test("同一等级重复同步 → 不再发（本地持久化去重）", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({
    statePath,
    state: { ...makeState({ lastObservedLevel: 8 }), lastObservedLevel: 9, updatedAt: new Date(TZ_DAY(8)).toISOString() },
  });
  const request = makeRequestStub();
  const first = await maybeClaimLevelUpShareReward({
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    observedLevel: 9,
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  // 上一级刚领过 9：同等级再同步不应再发
  assert.equal(first.action, "skip");
  assert.equal(request.calls.length, 0);
});

test("升级领取后重复同步同一等级 → 不发（重启后也不重复）", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({ statePath, state: makeState({ lastObservedLevel: 8 }) });
  const request = makeRequestStub();
  const options = {
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    observedLevel: 9,
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  };
  const first = await maybeClaimLevelUpShareReward(options);
  assert.equal(first.action, "claim");
  assert.equal(request.calls.length, 1);
  // 模拟进程重启：重新从磁盘读状态
  const second = await maybeClaimLevelUpShareReward(options);
  assert.equal(second.action, "skip");
  assert.equal(second.reason, "level-unchanged");
  assert.equal(request.calls.length, 1);
});

test("每天最多 3 次：第 4 次升级不发请求", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({ statePath, state: makeState({ lastObservedLevel: 8 }) });
  const request = makeRequestStub();
  const base = {
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  };
  for (const level of [9, 10, 11]) {
    const result = await maybeClaimLevelUpShareReward({ ...base, observedLevel: level });
    assert.equal(result.action, "claim", `level ${level}`);
  }
  const summary = summarizeLevelUpShareRewardState(
    JSON.parse(fs.readFileSync(statePath, "utf8")),
    { nowMs: TZ_DAY(8) },
  );
  assert.equal(summary.claimsToday, LEVEL_UP_SHARE_DAILY_LIMIT);
  const fourth = await maybeClaimLevelUpShareReward({ ...base, observedLevel: 12 });
  assert.equal(fourth.action, "skip");
  assert.equal(fourth.reason, "daily-limit-reached");
  assert.equal(request.calls.length, LEVEL_UP_SHARE_DAILY_LIMIT);
});

test("跨天重置：第二天继续可领", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({ statePath, state: makeState({ lastObservedLevel: 8 }) });
  const request = makeRequestStub();
  const base = {
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    profileId: "p",
    statePath,
    log: () => {},
  };
  for (const level of [9, 10, 11]) {
    await maybeClaimLevelUpShareReward({ ...base, observedLevel: level, nowMs: TZ_DAY(8) });
  }
  const nextDay = await maybeClaimLevelUpShareReward({ ...base, observedLevel: 12, nowMs: TZ_DAY(9) });
  assert.equal(nextDay.action, "claim");
  assert.equal(request.calls.length, 4);
});

test("跳级（5→7）只领当前等级 1 次，绝不遍历历史等级", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const request = makeRequestStub();
  saveLevelUpShareRewardState({ statePath, state: makeState({ lastObservedLevel: 5 }) });
  const result = await maybeClaimLevelUpShareReward({
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    observedLevel: 7,
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(result.action, "claim");
  assert.equal(request.calls.length, 1);
  assert.deepEqual(request.calls[0].args, { shareId: 4, ext: { opType: 1, id: 7 } });
});

test("服务端受理但未发奖（无 $usrTot）→ awarded=false，但仍占用当日次数且不重发", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({ statePath, state: makeState({ lastObservedLevel: 8 }) });
  const request = makeRequestStub({ taskTot: {}, shareTot: {} });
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
  assert.equal(result.awarded, false);
  const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(saved.claims.length, 1);
  assert.equal(saved.claims[0].awarded, false);
  const summary = summarizeLevelUpShareRewardState(saved, { nowMs: TZ_DAY(8) });
  assert.equal(summary.claimsToday, 1);
});

test("请求失败 → 记录 error 并占用当日次数，返回 claim-failed", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({ statePath, state: makeState({ lastObservedLevel: 8 }) });
  const request = async () => { throw new Error("share reward claim failed: {\"code\":\"$argErr\"}"); };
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
  assert.equal(result.reason, "claim-failed");
  assert.equal(result.awarded, false);
  const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.match(saved.claims[0].error, /\$argErr/);
});

test("等级回退 → 不发请求并重置基线", () => {
  const plan = planLevelUpShareReward({
    state: makeState({ lastObservedLevel: 8 }),
    observedLevel: 5,
    enabled: true,
    nowMs: TZ_DAY(8),
  });
  assert.equal(plan.action, "skip");
  assert.equal(plan.reason, "level-decreased");
  assert.equal(plan.nextState.lastObservedLevel, 5);
});

test("非法等级（null/0）→ 不发请求", async () => {
  const request = makeRequestStub();
  const result = await maybeClaimLevelUpShareReward({
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    observedLevel: null,
    profileId: "p",
    statePath: path.join(tmpDir(), "p.json"),
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "invalid-level");
  assert.equal(request.calls.length, 0);
});

test("状态文件损坏 → 按空状态处理，不抛出", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "broken.json");
  fs.writeFileSync(statePath, "{ not json", "utf8");
  const warnings = [];
  const request = makeRequestStub();
  const result = await maybeClaimLevelUpShareReward({
    request,
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    observedLevel: 9,
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
    warn: (entry) => warnings.push(entry),
  });
  // 空状态 + 首次观察 → 只记基线，不发请求
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "baseline-recorded");
  assert.equal(request.calls.length, 0);
  assert.ok(warnings.some((entry) => entry.step === "levelUpShareRewardStateInvalid"));
});

test("状态路径：默认落在 runtime/system/level-up-share-rewards/<profileId>.json", () => {
  const runtimeDir = path.resolve("C:", "repo", "runtime");
  const settingsPath = path.join(runtimeDir, "settings", "p.json");
  const resolved = resolveLevelUpShareRewardStatePath({ settingsPath, profileId: "2088000000000001" });
  assert.equal(resolved, path.join(runtimeDir, "system", "level-up-share-rewards", "2088000000000001.json"));
  assert.equal(resolveLevelUpShareRewardStatePath({ statePath: "/tmp/x.json" }), path.resolve("/tmp/x.json"));
  assert.equal(resolveLevelUpShareRewardStatePath({}), null);
  assert.throws(() => resolveLevelUpShareRewardStatePath({ settingsPath, profileId: "../evil" }), TypeError);
});

test("load/save 往返保持 claims 与 lastLevelUp", () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const state = applyLevelUpShareClaimResult(
    { ...makeState({ lastObservedLevel: 9 }), lastLevelUp: { fromLevel: 8, toLevel: 9, at: new Date(TZ_DAY(8)).toISOString(), shared: false } },
    { level: 9, at: new Date(TZ_DAY(8)).toISOString(), awarded: true },
  );
  saveLevelUpShareRewardState({ statePath, state });
  const loaded = loadLevelUpShareRewardState({ statePath, profileId: "p" });
  assert.equal(loaded.corrupted, false);
  assert.equal(loaded.state.lastObservedLevel, 9);
  assert.equal(loaded.state.claims.length, 1);
  assert.equal(loaded.state.claims[0].awarded, true);
  assert.equal(loaded.state.lastLevelUp.shared, true);
});

test("阶段三提醒文案包含等级与三项奖励", () => {
  const text = buildLevelUpShareRewardReminder(9);
  assert.match(text, /刚升到 9 级/);
  assert.match(text, /元宝5/);
  assert.match(text, /水滴5/);
  assert.match(text, /金币1000/);
  assert.match(text, /手动点一下/);
});

test("真实发奖成功仅在 awarded=true 时附 responseValue 供本轮合并", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveLevelUpShareRewardState({ statePath, state: makeState({ lastObservedLevel: 8 }) });
  const response = { $usrTot: { data: { dmd: 12, gld: 25500, bag: { 7: 7 } } }, taskTot: {}, shareTot: {} };
  const request = makeRequestStub(response);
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
  assert.equal(result.responseValue, response);
});

test("未发奖与请求失败的结果不附 responseValue", async () => {
  const dir = tmpDir();
  const noAwardPath = path.join(dir, "no-award.json");
  saveLevelUpShareRewardState({ statePath: noAwardPath, state: makeState({ lastObservedLevel: 8 }) });
  const noAward = await maybeClaimLevelUpShareReward({
    request: makeRequestStub({ taskTot: {}, shareTot: {} }),
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    observedLevel: 9,
    profileId: "p",
    statePath: noAwardPath,
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(noAward.awarded, false);
  assert.equal(Object.hasOwn(noAward, "responseValue"), false);

  const failedPath = path.join(dir, "failed.json");
  saveLevelUpShareRewardState({ statePath: failedPath, state: makeState({ lastObservedLevel: 8 }) });
  const failed = await maybeClaimLevelUpShareReward({
    request: async () => { throw new Error("request failed"); },
    settings: { [LEVEL_UP_SHARE_SETTING_KEY]: true },
    observedLevel: 9,
    profileId: "p",
    statePath: failedPath,
    nowMs: TZ_DAY(8),
    log: () => {},
    warn: () => {},
  });
  assert.equal(failed.awarded, false);
  assert.equal(Object.hasOwn(failed, "responseValue"), false);
});
