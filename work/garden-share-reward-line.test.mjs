import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { maybeLevelUpShareRewardAction } from "./garden-share-reward-line.mjs";
import {
  LEVEL_UP_SHARE_SETTING_KEY,
  createEmptyLevelUpShareRewardState,
  loadLevelUpShareRewardState,
  resolveLevelUpShareRewardStatePath,
  saveLevelUpShareRewardState,
} from "./level-up-share-reward.mjs";

function setupProfile({ enabled = true, lastObservedLevel = 8 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "garden-share-line-"));
  const settingsPath = path.join(dir, "runtime", "settings", "p.json");
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify({ [LEVEL_UP_SHARE_SETTING_KEY]: enabled }), "utf8");
  const statePath = resolveLevelUpShareRewardStatePath({ settingsPath, profileId: "p" });
  saveLevelUpShareRewardState({
    statePath,
    state: { ...createEmptyLevelUpShareRewardState("p"), lastObservedLevel },
  });
  const oldSettings = process.env.PROFILE_SETTINGS_PATH;
  const oldProfile = process.env.PROFILE_ID;
  process.env.PROFILE_SETTINGS_PATH = settingsPath;
  process.env.PROFILE_ID = "p";
  return {
    statePath,
    restore() {
      if (oldSettings === undefined) delete process.env.PROFILE_SETTINGS_PATH; else process.env.PROFILE_SETTINGS_PATH = oldSettings;
      if (oldProfile === undefined) delete process.env.PROFILE_ID; else process.env.PROFILE_ID = oldProfile;
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function makeSyncValue() {
  return {
    $usrTot: { data: { lvl: 9, dmd: 7, gld: 24500, bag: { 7: 2 } } },
    preserved: { untouched: true },
  };
}

function makeWs(response) {
  const calls = [];
  return {
    calls,
    request: async (iface, args) => {
      calls.push({ iface, args });
      if (response instanceof Error) throw response;
      return { v: response };
    },
  };
}

async function quietly(run) {
  const oldLog = console.log;
  const oldWarn = console.warn;
  console.log = () => {};
  console.warn = () => {};
  try { return await run(); } finally {
    console.log = oldLog;
    console.warn = oldWarn;
  }
}

test("升级分享真实发奖后用回包新权威值返回合并后的本轮快照，不改原快照", async () => {
  const profile = setupProfile();
  try {
    const baseline = makeSyncValue();
    const before = structuredClone(baseline);
    const response = {
      $usrTot: { data: { dmd: 12, gld: 25500, bag: { 7: 7 } } },
      taskTot: {},
      shareTot: {},
    };
    const ws = makeWs(response);
    const outcome = await quietly(() => maybeLevelUpShareRewardAction(ws, "test-token", baseline, 42));
    assert.ok(outcome?.syncValue, "成功发奖应把合并后的新快照交回主循环");
    assert.notEqual(outcome.syncValue, baseline);
    assert.deepEqual(baseline, before, "原基准快照不得原地修改");
    assert.equal(outcome.syncValue.$usrTot.data.dmd, 12);
    assert.equal(outcome.syncValue.$usrTot.data.gld, 25500);
    assert.equal(outcome.syncValue.$usrTot.data.bag[7], 7);
    assert.equal(outcome.syncValue.$usrTot.data.lvl, 9);
    assert.deepEqual(outcome.syncValue.preserved, { untouched: true });
    assert.equal(ws.calls.length, 1);
    assert.equal(ws.calls[0].iface, "gs.usr.share");
    assert.deepEqual(ws.calls[0].args, { shareId: 4, ext: { opType: 1, id: 9 } });
    const saved = loadLevelUpShareRewardState({ statePath: profile.statePath, profileId: "p" });
    assert.equal(saved.state.claims.length, 1);
    assert.equal(saved.state.claims[0].awarded, true);

    const second = await quietly(() => maybeLevelUpShareRewardAction(ws, "test-token", baseline, 43));
    assert.equal(second, undefined);
    assert.equal(ws.calls.length, 1, "已领过的等级不得重发请求");
  } finally {
    profile.restore();
  }
});

test("已受理未发奖不返回快照、不改原快照", async () => {
  const profile = setupProfile();
  try {
    const baseline = makeSyncValue();
    const before = structuredClone(baseline);
    const ws = makeWs({ taskTot: {}, shareTot: {} });
    const outcome = await quietly(() => maybeLevelUpShareRewardAction(ws, "test-token", baseline, 42));
    assert.equal(outcome, undefined);
    assert.deepEqual(baseline, before);
    assert.equal(ws.calls.length, 1);
  } finally {
    profile.restore();
  }
});

test("请求失败不返回快照、不改原快照", async () => {
  const profile = setupProfile();
  try {
    const baseline = makeSyncValue();
    const before = structuredClone(baseline);
    const ws = makeWs(new Error("simulated offline request failure"));
    const outcome = await quietly(() => maybeLevelUpShareRewardAction(ws, "test-token", baseline, 42));
    assert.equal(outcome, undefined);
    assert.deepEqual(baseline, before);
    assert.equal(ws.calls.length, 1);
  } finally {
    profile.restore();
  }
});

test("设置关闭或等级未变时skip不发请求也不返回快照", async () => {
  const disabled = setupProfile({ enabled: false });
  try {
    const baseline = makeSyncValue();
    const before = structuredClone(baseline);
    const ws = makeWs({ $usrTot: { data: { dmd: 99 } } });
    const outcome = await quietly(() => maybeLevelUpShareRewardAction(ws, "test-token", baseline, 42));
    assert.equal(outcome, undefined);
    assert.equal(ws.calls.length, 0);
    assert.deepEqual(baseline, before);
  } finally {
    disabled.restore();
  }

  const unchanged = setupProfile({ lastObservedLevel: 9 });
  try {
    const baseline = makeSyncValue();
    const ws = makeWs({ $usrTot: { data: { dmd: 99 } } });
    const outcome = await quietly(() => maybeLevelUpShareRewardAction(ws, "test-token", baseline, 42));
    assert.equal(outcome, undefined);
    assert.equal(ws.calls.length, 0);
  } finally {
    unchanged.restore();
  }
});

test("主循环接线测试：升级分享成功结果的新快照会被本轮syncValue接收", () => {
  const source = fs.readFileSync(new URL("./inspect-garden-dryrun.mjs", import.meta.url), "utf8");
  const wired = source.match(/const\s+([A-Za-z_$][\w$]*)\s*=\s*await\s+maybeLevelUpShareRewardAction\([^;]+;\s*\n\s*if\s*\(\1\?\.syncValue\)\s*syncValue\s*=\s*\1\.syncValue;/);
  assert.ok(wired, "主循环必须接住成功返回的新快照并替换 syncValue，未成功则保持原值");
});
