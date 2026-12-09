import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  FLOWER_ART_FIRST_SHARE_DAILY_LIMIT,
  FLOWER_ART_FIRST_SHARE_ID,
  FLOWER_ART_FIRST_SHARE_MAX_PER_ROUND,
  FLOWER_ART_FIRST_SHARE_SETTING_KEY,
  applyFlowerArtFirstShareClaimResult,
  beginFlowerArtFirstShareAttempt,
  buildFlowerArtFirstShareArgs,
  collectFlowerArtFirstShareCandidates,
  createEmptyFlowerArtFirstShareRewardState,
  extractFlowerArtShareLedger,
  isFlowerArtFirstShareRewardAwarded,
  loadFlowerArtFirstShareRewardState,
  maybeClaimFlowerArtFirstShareReward,
  planFlowerArtFirstShareReward,
  resolveFlowerArtFirstShareRewardStatePath,
  saveFlowerArtFirstShareRewardState,
  summarizeFlowerArtFirstShareRewardState,
} from "./flower-art-first-share-reward.mjs";

const TZ_DAY = (day, hour = 12) => new Date(2026, 11, day, hour, 0, 0).getTime();

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "flower-art-share-"));
}

function makeSync({ makeList = [300101, 300102], sRecvList = [] } = {}) {
  return {
    flowerArtTot: {
      flowerArt: {
        exp: 0,
        makeList,
        ...(sRecvList == null ? {} : { sRecvList }),
      },
    },
  };
}

function makeState({ attempts = [], pending = null } = {}) {
  return {
    ...createEmptyFlowerArtFirstShareRewardState("2088422287159905"),
    attempts,
    pending,
    updatedAt: new Date(TZ_DAY(8, 9)).toISOString(),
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

test("buildFlowerArtFirstShareArgs 使用客户端真实形态 shareId=6 / opType=1 / id=artId", () => {
  assert.deepEqual(buildFlowerArtFirstShareArgs(300101), {
    shareId: 6,
    ext: { opType: 1, id: 300101 },
  });
  assert.equal(FLOWER_ART_FIRST_SHARE_ID, 6);
  assert.throws(() => buildFlowerArtFirstShareArgs(0), TypeError);
  assert.throws(() => buildFlowerArtFirstShareArgs("300101"), TypeError);
});

test("isFlowerArtFirstShareRewardAwarded 以响应是否含 $usrTot 判断真实发奖", () => {
  assert.equal(isFlowerArtFirstShareRewardAwarded({ $usrTot: {}, taskTot: {}, shareTot: {} }), true);
  assert.equal(isFlowerArtFirstShareRewardAwarded({ taskTot: {}, shareTot: {} }), false);
  assert.equal(isFlowerArtFirstShareRewardAwarded(null), false);
  assert.equal(isFlowerArtFirstShareRewardAwarded("x"), false);
});

test("账本判定：makeList 已制作，sRecvList 已领（按 artId）", () => {
  const ledger = extractFlowerArtShareLedger(makeSync({ makeList: [300101, 300102], sRecvList: [300101] }));
  assert.equal(ledger.known, true);
  assert.deepEqual([...ledger.madeArtIds].sort(), [300101, 300102]);
  assert.deepEqual([...ledger.receivedArtIds], [300101]);
  assert.equal(ledger.receivedKnown, true);
  assert.equal(ledger.sourcePath, "flowerArtTot.flowerArt.makeList");
});

test("账本判定：sRecvList 缺失 = 空（与客户端 ||[] 同口径）", () => {
  const ledger = extractFlowerArtShareLedger(makeSync({ makeList: [300101], sRecvList: null }));
  assert.equal(ledger.known, true);
  assert.equal(ledger.receivedKnown, false);
  assert.equal(ledger.receivedArtIds.size, 0);
});

test("账本判定：无 makeList → known=false，绝不猜", () => {
  for (const sync of [null, undefined, {}, { flowerArtTot: {} }, { flowerArtTot: { flowerArt: {} } }]) {
    const ledger = extractFlowerArtShareLedger(sync);
    assert.equal(ledger.known, false, JSON.stringify(sync));
    assert.equal(ledger.madeArtIds.size, 0);
  }
});

test("候选 = 已制作 − 服务端已领 − 本地已尝试", () => {
  const ledger = extractFlowerArtShareLedger(
    makeSync({ makeList: [300101, 300102, 300103], sRecvList: [300101] }),
  );
  const state = makeState({
    attempts: [{ artId: 300102, at: new Date(TZ_DAY(8)).toISOString(), awarded: true, error: null }],
  });
  assert.deepEqual(collectFlowerArtFirstShareCandidates({ ledger, state }), [300103]);
});

test("新 artId → 恰好发 1 次，参数 id = artId，awarded=true", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const request = makeRequestStub();
  const logs = [];
  const result = await maybeClaimFlowerArtFirstShareReward({
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: makeSync({ makeList: [300101], sRecvList: [] }),
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: (entry) => logs.push(entry),
  });
  assert.equal(result.action, "claim");
  assert.equal(result.artId, 300101);
  assert.equal(result.awarded, true);
  assert.equal(request.calls.length, 1);
  assert.equal(request.calls[0].iface, "gs.usr.share");
  assert.deepEqual(request.calls[0].args, { shareId: 6, ext: { opType: 1, id: 300101 } });
  assert.ok(logs.some((entry) => entry.step === "flowerArtFirstShareRewardClaim" && entry.awarded === true));
  const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(saved.pending, null);
  assert.equal(saved.attempts.length, 1);
  assert.equal(saved.attempts[0].artId, 300101);
});

test("同一 artId 不再发（本地持久化去重，重启后也不重发）", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const request = makeRequestStub();
  const options = {
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: makeSync({ makeList: [300101], sRecvList: [] }),
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  };
  const first = await maybeClaimFlowerArtFirstShareReward(options);
  assert.equal(first.action, "claim");
  assert.equal(request.calls.length, 1);
  // 模拟进程重启：重新从磁盘读状态
  for (let index = 0; index < 3; index += 1) {
    const again = await maybeClaimFlowerArtFirstShareReward(options);
    assert.equal(again.action, "skip");
    assert.equal(again.reason, "no-candidate");
  }
  assert.equal(request.calls.length, 1);
});

test("服务端账本已领（sRecvList 命中）→ 不发请求", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const request = makeRequestStub();
  const result = await maybeClaimFlowerArtFirstShareReward({
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: makeSync({ makeList: [300101, 300102], sRecvList: [300101, 300102] }),
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "no-candidate");
  assert.equal(request.calls.length, 0);
});

test("单轮最多 1 次请求：即使有多个候选也只发 1 个", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const request = makeRequestStub();
  const result = await maybeClaimFlowerArtFirstShareReward({
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: makeSync({ makeList: [300101, 300102, 300103, 300104], sRecvList: [] }),
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(result.action, "claim");
  assert.equal(request.calls.length, 1);
  assert.equal(FLOWER_ART_FIRST_SHARE_MAX_PER_ROUND, 1);
});

test("每日上限 5 次：第 6 个候选不发请求", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const request = makeRequestStub();
  const makeList = [300101, 300102, 300103, 300104, 300105, 300106, 300107];
  const base = {
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: makeSync({ makeList, sRecvList: [] }),
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  };
  for (let index = 0; index < FLOWER_ART_FIRST_SHARE_DAILY_LIMIT; index += 1) {
    const result = await maybeClaimFlowerArtFirstShareReward(base);
    assert.equal(result.action, "claim", `attempt ${index}`);
  }
  assert.equal(request.calls.length, FLOWER_ART_FIRST_SHARE_DAILY_LIMIT);
  const blocked = await maybeClaimFlowerArtFirstShareReward(base);
  assert.equal(blocked.action, "skip");
  assert.equal(blocked.reason, "daily-limit-reached");
  assert.equal(request.calls.length, FLOWER_ART_FIRST_SHARE_DAILY_LIMIT);
  const summary = summarizeFlowerArtFirstShareRewardState(
    JSON.parse(fs.readFileSync(statePath, "utf8")),
    { nowMs: TZ_DAY(8) },
  );
  assert.equal(summary.attemptsToday, FLOWER_ART_FIRST_SHARE_DAILY_LIMIT);
  assert.equal(summary.remainingToday, 0);
});

test("跨天重置：第二天继续可领", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const request = makeRequestStub();
  const base = {
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: makeSync({ makeList: [300101, 300102], sRecvList: [] }),
    profileId: "p",
    statePath,
    log: () => {},
  };
  await maybeClaimFlowerArtFirstShareReward({ ...base, nowMs: TZ_DAY(8) });
  const nextDay = await maybeClaimFlowerArtFirstShareReward({ ...base, nowMs: TZ_DAY(9) });
  assert.equal(nextDay.action, "claim");
  assert.equal(nextDay.artId, 300102);
  assert.equal(request.calls.length, 2);
});

test("设置关闭 → 零请求", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const request = makeRequestStub();
  const result = await maybeClaimFlowerArtFirstShareReward({
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: false },
    sync: makeSync({ makeList: [300101], sRecvList: [] }),
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "disabled");
  assert.equal(request.calls.length, 0);
  assert.equal(fs.existsSync(statePath), false);
});

test("设置缺省（未归一化）→ 视为开启", async () => {
  const dir = tmpDir();
  const request = makeRequestStub();
  const result = await maybeClaimFlowerArtFirstShareReward({
    request,
    settings: {},
    sync: makeSync({ makeList: [300101], sRecvList: [] }),
    profileId: "p",
    statePath: path.join(dir, "p.json"),
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(result.action, "claim");
  assert.equal(request.calls.length, 1);
});

test("两阶段落盘：pending 存在（上次崩溃）→ 绝不重发，记一次未知结果尝试", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  saveFlowerArtFirstShareRewardState({
    statePath,
    state: makeState({ pending: { artId: 300101, at: new Date(TZ_DAY(8, 9)).toISOString() } }),
  });
  const request = makeRequestStub();
  const warnings = [];
  const result = await maybeClaimFlowerArtFirstShareReward({
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: makeSync({ makeList: [300101], sRecvList: [] }),
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
    warn: (entry) => warnings.push(entry),
  });
  // 唯一候选正是崩溃中那条 → 必须判为已尝试，不发请求。
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "no-candidate");
  assert.equal(request.calls.length, 0);
  assert.ok(warnings.some((entry) => entry.step === "flowerArtFirstShareRewardPendingRecovered"));
  const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(saved.pending, null);
  assert.equal(saved.attempts.length, 1);
  assert.equal(saved.attempts[0].artId, 300101);
  assert.equal(saved.attempts[0].awarded, false);
  assert.equal(saved.attempts[0].error, "pending-unresolved");
});

test("两阶段落盘：请求前先写 pending（请求中崩溃也不会重发）", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const seenPending = [];
  const request = async (iface, args) => {
    // 请求进行中读盘：pending 必须已经落盘
    seenPending.push(JSON.parse(fs.readFileSync(statePath, "utf8")).pending);
    return { value: { $usrTot: {} }, dsName: "G.ISyncData" };
  };
  await maybeClaimFlowerArtFirstShareReward({
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: makeSync({ makeList: [300101], sRecvList: [] }),
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.deepEqual(seenPending, [{ artId: 300101, at: new Date(TZ_DAY(8)).toISOString() }]);
});

test("服务端受理但未发奖（无 $usrTot）→ awarded=false，仍记已尝试且不重发", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const request = makeRequestStub({ taskTot: {}, shareTot: {} });
  const result = await maybeClaimFlowerArtFirstShareReward({
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: makeSync({ makeList: [300101], sRecvList: [] }),
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(result.action, "claim");
  assert.equal(result.awarded, false);
  assert.equal(result.reason, "accepted-without-award");
  const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.equal(saved.attempts.length, 1);
  assert.equal(saved.attempts[0].awarded, false);
  const again = await maybeClaimFlowerArtFirstShareReward({
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: makeSync({ makeList: [300101], sRecvList: [] }),
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(again.action, "skip");
  assert.equal(request.calls.length, 1);
});

test("请求失败 → 记录 error 并占用当日次数，返回 claim-failed", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const request = async () => {
    throw new Error('share reward claim failed: {"code":"$argErr"}');
  };
  const result = await maybeClaimFlowerArtFirstShareReward({
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: makeSync({ makeList: [300101], sRecvList: [] }),
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(result.action, "claim");
  assert.equal(result.reason, "claim-failed");
  assert.equal(result.awarded, false);
  const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
  assert.match(saved.attempts[0].error, /\$argErr/);
  assert.equal(saved.pending, null);
});

test("账本未知（同步包没有 makeList）→ 不发请求", async () => {
  const request = makeRequestStub();
  const result = await maybeClaimFlowerArtFirstShareReward({
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: { },
    profileId: "p",
    statePath: path.join(tmpDir(), "p.json"),
    nowMs: TZ_DAY(8),
    log: () => {},
  });
  assert.equal(result.action, "skip");
  assert.equal(result.reason, "ledger-unknown");
  assert.equal(request.calls.length, 0);
});

test("plan：非法 artId / 已尝试 / 上限边界", () => {
  const ledger = extractFlowerArtShareLedger(makeSync({ makeList: [300101], sRecvList: [] }));
  const empty = planFlowerArtFirstShareReward({
    state: makeState(),
    ledger: { ...ledger, madeArtIds: new Set([0, -1, "x"]) },
    enabled: true,
    nowMs: TZ_DAY(8),
  });
  assert.equal(empty.action, "skip");
  assert.equal(empty.reason, "no-candidate");
  assert.equal(empty.artId, null);
});

test("状态文件损坏 → 按空状态处理，不抛出", async () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "broken.json");
  fs.writeFileSync(statePath, "{ not json", "utf8");
  const warnings = [];
  const request = makeRequestStub();
  const result = await maybeClaimFlowerArtFirstShareReward({
    request,
    settings: { [FLOWER_ART_FIRST_SHARE_SETTING_KEY]: true },
    sync: makeSync({ makeList: [300101], sRecvList: [] }),
    profileId: "p",
    statePath,
    nowMs: TZ_DAY(8),
    log: () => {},
    warn: (entry) => warnings.push(entry),
  });
  assert.equal(result.action, "claim");
  assert.equal(request.calls.length, 1);
  assert.ok(warnings.some((entry) => entry.step === "flowerArtFirstShareRewardStateInvalid"));
});

test("状态路径：默认落在 runtime/system/flower-art-share/<profileId>.json", () => {
  const runtimeDir = path.resolve("C:", "repo", "runtime");
  const settingsPath = path.join(runtimeDir, "settings", "p.json");
  const resolved = resolveFlowerArtFirstShareRewardStatePath({ settingsPath, profileId: "2088422287159905" });
  assert.equal(resolved, path.join(runtimeDir, "system", "flower-art-share", "2088422287159905.json"));
  assert.equal(resolveFlowerArtFirstShareRewardStatePath({ statePath: "/tmp/x.json" }), path.resolve("/tmp/x.json"));
  assert.equal(resolveFlowerArtFirstShareRewardStatePath({}), null);
  assert.throws(
    () => resolveFlowerArtFirstShareRewardStatePath({ settingsPath, profileId: "../evil" }),
    TypeError,
  );
});

test("load/save 往返 + begin/apply 两阶段纯函数", () => {
  const dir = tmpDir();
  const statePath = path.join(dir, "p.json");
  const base = makeState();
  const pendingState = beginFlowerArtFirstShareAttempt(base, {
    artId: 300101,
    at: new Date(TZ_DAY(8)).toISOString(),
  });
  assert.deepEqual(pendingState.pending, { artId: 300101, at: new Date(TZ_DAY(8)).toISOString() });
  saveFlowerArtFirstShareRewardState({ statePath, state: pendingState });
  const loaded = loadFlowerArtFirstShareRewardState({ statePath, profileId: "p" });
  assert.equal(loaded.corrupted, false);
  assert.equal(loaded.state.pending.artId, 300101);
  const applied = applyFlowerArtFirstShareClaimResult(loaded.state, {
    artId: 300101,
    at: new Date(TZ_DAY(8)).toISOString(),
    awarded: true,
  });
  assert.equal(applied.pending, null);
  assert.equal(applied.attempts.length, 1);
  assert.equal(applied.attempts[0].awarded, true);
  const summary = summarizeFlowerArtFirstShareRewardState(applied, { nowMs: TZ_DAY(8) });
  assert.equal(summary.attemptsToday, 1);
  assert.equal(summary.awardedCount, 1);
});
