// 视频分享「服务端拒绝后不重试」专项（2026-12-15 9905 实机发现）。
//
// 背景：15 轮 loop 实测 shareId 9/10/13/14 共发了 39 次无效请求 ——
// 每轮 60 秒最小间隔一过就再撞一次，服务端全回「已领取/额度用尽/未加入公会」。
// 用户铁律：「发过了就不要再发一次，不然就要被服务器当做异常处理了」。
// 修法：按服务端拒绝原因记**长冷却**（当天零点或 10 分钟），冷却内直接跳过，不发请求。

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import {
  classifyVideoShareFailure,
  claimVideoShareWithThrottle,
} from "./video-share-line.mjs";

function serverRejection(message) {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      throw new Error("share reward claim failed: " + message);
    },
  };
}

function acceptingRequest() {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      // m 必须是 null：washResponse 用 `raw.m || null` 判业务错误，空对象 {} 会被当成拒绝。
      return { v: { value: {} }, d: null, m: null };
    },
  };
}

// 选取北京时间 22:00（UTC 14:00）：距当天零点还有 2 小时，便于断言「当天冷却」的区间。
const EVENING_NOW_MS = Date.parse("2026-12-15T14:00:00.000Z");

test("服务端回「已领取」→ 判 claimed，冷却到当天零点", () => {
  const result = classifyVideoShareFailure(
    new Error('share reward claim failed: {"code":"freeWater_tips1","msg":"水滴已领取","args":[]}'),
    EVENING_NOW_MS,
  );
  assert.equal(result.kind, "claimed");
  assert.ok(result.untilMs > EVENING_NOW_MS, "冷却结束时间必须在未来");
  assert.ok(result.untilMs - EVENING_NOW_MS <= 2 * 60 * 60 * 1000 + 60_000, "最多到当天零点为止");
});

test("服务端回额度用尽 code 12 → 判 claimed（当天不再发）", () => {
  const result = classifyVideoShareFailure(
    new Error('share reward claim failed: {"code":12,"args":[]}'),
    EVENING_NOW_MS,
  );
  assert.equal(result.kind, "claimed");
  assert.ok(result.untilMs > EVENING_NOW_MS);
});

test("未加入公会 → 判 guild-not-joined，当天冷却（加了公会再试由下一天覆盖）", () => {
  const result = classifyVideoShareFailure(
    new Error('share reward claim failed: {"code":"$fml_notJoined","msg":"您还未加入任何公会","args":[]}'),
    EVENING_NOW_MS,
  );
  assert.equal(result.kind, "guild-not-joined");
  assert.ok(result.untilMs > EVENING_NOW_MS);
});

test("未知错误 → 判 unknown，短冷却（10 分钟）", () => {
  const result = classifyVideoShareFailure(new Error("socket hang up"), EVENING_NOW_MS);
  assert.equal(result.kind, "unknown");
  assert.equal(result.untilMs - EVENING_NOW_MS, 10 * 60 * 1000);
});

test("被拒后进入冷却：冷却内再调用不发请求（把 15 轮 39 次压到 1 次的关键）", async () => {
  const state = createAutomationState();
  const stub = serverRejection('{"code":"freeWater_tips1","msg":"水滴已领取","args":[]}');
  const first = await claimVideoShareWithThrottle(stub, "token", 9, 1, state, { settingKey: "claimWaterwheelVideoReward" });
  assert.equal(first.ok, true, "外层仍记为「已尝试」");
  assert.equal(stub.calls.length, 1);
  assert.ok(state.videoShareClaimCooldownUntil.has(9), "被拒后必须记冷却表");
  // 一分钟后再调用（模拟下一轮）：仍应被冷却挡住，且不产生请求
  const second = await claimVideoShareWithThrottle(stub, "token", 9, 2, state, {});
  assert.equal(second.skipped, true);
  assert.equal(second.cooldown, true, "必须能区分「冷却跳过」与「最小间隔跳过」");
  assert.equal(stub.calls.length, 1, "冷却内不许再发请求（请求次数不变是硬指标）");
});

test("冷却过期后恢复发送，并在成功后不写冷却表", async () => {
  const state = createAutomationState();
  const stub = acceptingRequest();
  // 手工把冷却拨到过去（不真的等两小时）
  // 用 shareId 9（单变体）：13 有 id 0/1 两档，一次调用会发 2 条请求，不适合断言次数。
  state.videoShareClaimCooldownUntil.set(9, Date.now() - 1000);
  const result = await claimVideoShareWithThrottle(stub, "token", 9, 3, state, {});
  assert.equal(result.ok, true);
  assert.equal(result.skipped, false);
  assert.equal(stub.calls.length, 1);
  assert.equal(state.videoShareClaimCooldownUntil.has(9) && state.videoShareClaimCooldownUntil.get(9) > Date.now(), false, "成功不应该留下冷却");
});

test("漏传 state 当场 TypeError（新表同样不给默认值）", async () => {
  const stub = acceptingRequest();
  await assert.rejects(() => claimVideoShareWithThrottle(stub, "token", 9, null, undefined, {}), TypeError);
  assert.equal(stub.calls.length, 0);
});

test("服务端回 waterwheel_tips1 达到领取上限 → 判 claimed，冷却到当天零点", () => {
  const result = classifyVideoShareFailure(
    new Error('share reward claim failed: {"code":"waterwheel_tips1","msg":"已达到领取上限","args":[]}'),
    EVENING_NOW_MS,
  );
  assert.equal(result.kind, "claimed");
  assert.ok(result.untilMs > EVENING_NOW_MS + 10 * 60 * 1000, "不能落入 10 分钟 unknown 冷却");
  assert.ok(result.untilMs - EVENING_NOW_MS <= 2 * 60 * 60 * 1000 + 60_000, "最多到当天零点为止");
});

test("waterwheel_tips1 仅精确 token 命中：更长编号与其他未知/额度错误仍为 unknown 10 分钟", () => {
  const unknownCodes = [
    "waterwheel_tips10",
    "waterwheel_tips11",
    "waterwheel_tips1x",
    "waterwheel_tips1_extra",
    "waterwheel_tips1-future",
    "xwaterwheel_tips1",
    "waterwheel_tips2",
    "waterwheel_tips0",
    "quota_exhausted",
  ];
  for (const code of unknownCodes) {
    const result = classifyVideoShareFailure(
      new Error(`share reward claim failed: {"code":"${code}","msg":"额度不足","args":[]}`),
      EVENING_NOW_MS,
    );
    assert.equal(result.kind, "unknown", code);
    assert.equal(result.untilMs - EVENING_NOW_MS, 10 * 60 * 1000, code);
  }
});

test("旧白名单行为保持：freeWater_tips2、已领取、不可补领、code 12 仍判 claimed", () => {
  const oldClaimedMessages = [
    '{"code":"freeWater_tips2","msg":"次数已用完","args":[]}',
    '{"code":"future_limit","msg":"奖励已领取","args":[]}',
    '{"msg":"该奖励不可补领","args":[]}',
    '{"code":12,"args":[]}',
  ];
  for (const message of oldClaimedMessages) {
    const result = classifyVideoShareFailure(new Error(`share reward claim failed: ${message}`), EVENING_NOW_MS);
    assert.equal(result.kind, "claimed", message);
    assert.ok(result.untilMs > EVENING_NOW_MS + 10 * 60 * 1000, message);
  }
});

test("waterwheel_tips1 被拒后按当天冷却：跨过原 10 分钟点也不再重发必败请求", async () => {
  const state = createAutomationState();
  const stub = serverRejection('{"code":"waterwheel_tips1","msg":"已达到领取上限","args":[]}');
  const originalNow = Date.now;
  Date.now = () => EVENING_NOW_MS;
  try {
    const first = await claimVideoShareWithThrottle(stub, "token", 9, 1, state, { settingKey: "claimWaterwheelVideoReward" });
    assert.equal(first.ok, true, "外层仍记为已尝试，不把拒绝当到账");
    assert.equal(stub.calls.length, 1);
    assert.ok(
      state.videoShareClaimCooldownUntil.get(9) > EVENING_NOW_MS + 10 * 60 * 1000,
      "waterwheel_tips1 必须记到当天零点冷却，而非 10 分钟 unknown",
    );
    Date.now = () => EVENING_NOW_MS + 10 * 60 * 1000 + 1;
    const second = await claimVideoShareWithThrottle(stub, "token", 9, 2, state, {});
    assert.equal(second.skipped, true);
    assert.equal(second.cooldown, true, "过了 10 分钟仍应被当天冷却挡住");
    assert.equal(stub.calls.length, 1, "跨冷却边界也不许再发必败请求");
  } finally {
    Date.now = originalNow;
  }
});

function sequencedShareRequest(outcomes) {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      const outcome = outcomes[calls.length - 1];
      if (outcome != null) {
        throw new Error("share reward claim failed: " + outcome);
      }
      return { v: { value: {} }, d: null, m: null };
    },
  };
}

test("share13 首档终态拒绝后不再发余下ext：claimed/guild均立即冷却", async () => {
  const cases = [
    { label: "freeWater_tips2", failure: '{"code":"freeWater_tips2","msg":"该奖励不可补领","args":[]}' },
    { label: "guild-not-joined", failure: '{"code":"$fml_notJoined","msg":"您还未加入任何公会","args":[]}' },
  ];
  for (const { label, failure } of cases) {
    const state = createAutomationState();
    const stub = sequencedShareRequest([failure, failure]);
    const originalNow = Date.now;
    Date.now = () => EVENING_NOW_MS;
    try {
      const result = await claimVideoShareWithThrottle(stub, "token", 13, 1, state, {});
      assert.equal(stub.calls.length, 1, label + " 首档终态后不得再发 id1");
      assert.equal(stub.calls[0].iface, "gs.usr.share");
      assert.deepEqual(stub.calls[0].args, { shareId: 13, ext: { opType: 1, id: 0 } });
      assert.equal(result.ok, true);
      assert.equal(result.skipped, false);
      assert.deepEqual(result.values, []);
      assert.ok(result.failure instanceof Error, "失败事实必须保留，不能当成到账");
      assert.ok(
        state.videoShareClaimCooldownUntil.get(13) > EVENING_NOW_MS + 10 * 60 * 1000,
        label + " 必须按当天冷却，不能退化成10分钟",
      );
      const again = await claimVideoShareWithThrottle(stub, "token", 13, 2, state, {});
      assert.equal(again.skipped, true);
      assert.equal(again.cooldown, true);
      assert.equal(stub.calls.length, 1);
    } finally {
      Date.now = originalNow;
    }
  }
});

test("share13 首档非结构化unknown仍继续id1；成功则仍尝试余下ext，不误停", async () => {
  const stateUnknown = createAutomationState();
  const unknownStub = sequencedShareRequest(["socket hang up", null]);
  const originalNow = Date.now;
  Date.now = () => EVENING_NOW_MS;
  try {
    const unknownThenSuccess = await claimVideoShareWithThrottle(unknownStub, "token", 13, 1, stateUnknown, {});
    assert.equal(unknownStub.calls.length, 2, "unknown 不短路，仍试 id1");
    assert.deepEqual(unknownStub.calls.map((call) => call.args.ext), [
      { opType: 1, id: 0 },
      { opType: 1, id: 1 },
    ]);
    assert.equal(unknownThenSuccess.values.length, 1);
    assert.ok(unknownThenSuccess.failure instanceof Error);
    assert.equal(stateUnknown.videoShareClaimCooldownUntil.get(13) - EVENING_NOW_MS, 10 * 60 * 1000);
  } finally {
    Date.now = originalNow;
  }
  const stateSuccess = createAutomationState();
  const successStub = sequencedShareRequest([null, null]);
  const bothSuccess = await claimVideoShareWithThrottle(successStub, "token", 13, 2, stateSuccess, {});
  assert.equal(successStub.calls.length, 2, "两个ext都成功时仍保留两档领取，不得只发 id0");
  assert.equal(bothSuccess.values.length, 2);
  assert.equal(bothSuccess.failure, null);
  assert.equal(stateSuccess.videoShareClaimCooldownUntil.has(13), false);
});

const TERMINAL_LEDGER_DIR = "video-share-terminal-claims";
const TERMINAL_TEST_NOW_MS = Date.parse("2026-12-27T04:00:37.123Z");

function makeClock(startMs) {
  let current = startMs;
  const clock = () => current;
  clock.set = (value) => { current = value; };
  return clock;
}

function nextLocalMidnightMs(nowMs) {
  const next = new Date(nowMs);
  next.setHours(24, 0, 0, 0);
  return next.getTime();
}

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "video-share-ledger-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function captureConsoleLog(fn) {
  const logs = [];
  const original = console.log;
  console.log = (...args) => { logs.push(args.map(String).join(" ")); };
  try {
    return { value: await fn(), logs };
  } finally {
    console.log = original;
  }
}

function terminalLedgerLogs(logs) {
  return logs.flatMap((line) => {
    try {
      const parsed = JSON.parse(line);
      return parsed.step === "videoShareTerminalLedger" ? [parsed] : [];
    } catch {
      return [];
    }
  });
}

function claimedRejection(code = "freeWater_tips1", msg = "水滴已领取") {
  return serverRejection(JSON.stringify({ code, msg, args: [] }));
}

function assertHashedOnlyLedger(text, forbiddenPlain = []) {
  const parsed = JSON.parse(text);
  assert.deepEqual(Object.keys(parsed).sort(), ["entries", "updatedAt", "version"]);
  assert.equal(parsed.version, 1);
  assert.equal(parsed.entries.length, 1);
  assert.match(parsed.entries[0], /^[0-9a-f]{64}$/, "entries 只能落 SHA-256 十六进制");
  assert.ok(!text.includes("shareId") && !text.includes("profileId"), "不得落原始字段名");
  for (const plain of forbiddenPlain) assert.ok(!text.includes(plain), "账本内容不得含原标识");
}

test("终态 claimed 持久化：同日重启0请求并恢复至本地日末，跨日恢复尝试", async (t) => {
  const statePath = path.join(makeTempDir(t), "terminal.json");
  const clock = makeClock(TERMINAL_TEST_NOW_MS);
  const state1 = createAutomationState();
  const stub1 = claimedRejection();
  const first = await captureConsoleLog(() => claimVideoShareWithThrottle(
    stub1, "token", 9, 41, state1, {}, { clock, statePath },
  ));
  assert.equal(stub1.calls.length, 1);
  assert.equal(first.value.ok, true);
  assert.equal(first.value.skipped, false);
  assert.ok(first.value.failure instanceof Error);
  assert.ok(state1.videoShareClaimCooldownUntil.get(9) > TERMINAL_TEST_NOW_MS);
  assert.deepEqual(terminalLedgerLogs(first.logs), [{
    step: "videoShareTerminalLedger", cycle: 41, shareId: 9,
    operation: "record", outcome: "persisted", reason: "ok",
  }]);
  const firstText = fs.readFileSync(statePath, "utf8");
  assertHashedOnlyLedger(firstText);
  assert.equal(JSON.parse(firstText).updatedAt, new Date(TERMINAL_TEST_NOW_MS).toISOString());

  clock.set(TERMINAL_TEST_NOW_MS + 2 * 60 * 1000);
  const state2 = createAutomationState();
  const stub2 = acceptingRequest();
  const second = await captureConsoleLog(() => claimVideoShareWithThrottle(
    stub2, "token", 9, 42, state2, {}, { clock, statePath },
  ));
  const expectedUntil = nextLocalMidnightMs(clock());
  assert.equal(stub2.calls.length, 0, "同日重启后持久终态必须在任何请求前挡下");
  assert.deepEqual(second.value, { ok: false, skipped: true, cooldown: true, cooldownUntil: expectedUntil });
  assert.equal(state2.videoShareClaimCooldownUntil.get(9), expectedUntil);
  assert.deepEqual(terminalLedgerLogs(second.logs), [{
    step: "videoShareTerminalLedger", cycle: 42, shareId: 9,
    operation: "lookup", outcome: "hit", reason: "persisted-claimed", cooldownUntil: expectedUntil,
  }]);
  const third = await captureConsoleLog(() => claimVideoShareWithThrottle(
    stub2, "token", 9, 43, state2, {}, { clock, statePath },
  ));
  assert.equal(stub2.calls.length, 0, "恢复后的内存冷却继续挡住后续轮");
  assert.equal(third.value.cooldown, true);
  assert.deepEqual(terminalLedgerLogs(third.logs), [], "内存命中不重复记持久命中日志");

  clock.set(expectedUntil + 1);
  const nextDayState = createAutomationState();
  const nextDayStub = acceptingRequest();
  const afterReset = await claimVideoShareWithThrottle(
    nextDayStub, "token", 9, 44, nextDayState, {}, { clock, statePath },
  );
  assert.equal(nextDayStub.calls.length, 1, "本地日切换后旧哈希自然失效，可重新尝试");
  assert.equal(afterReset.skipped, false);
  assert.equal(fs.readFileSync(statePath, "utf8"), firstText, "成功不写持久账本");
});

test("unknown 失败只保留同state 10分钟冷却，不写持久账本，新state可再试", async (t) => {
  const statePath = path.join(makeTempDir(t), "terminal.json");
  const clock = makeClock(TERMINAL_TEST_NOW_MS);
  const state1 = createAutomationState();
  const stub1 = sequencedShareRequest(["socket hang up", "socket timeout"]);
  const first = await captureConsoleLog(() => claimVideoShareWithThrottle(
    stub1, "token", 13, 51, state1, {}, { clock, statePath },
  ));
  assert.equal(stub1.calls.length, 2, "unknown 仍按原行为尝试两个 ext");
  assert.ok(first.value.failure instanceof Error);
  assert.equal(state1.videoShareClaimCooldownUntil.get(13), TERMINAL_TEST_NOW_MS + 10 * 60 * 1000);
  assert.deepEqual(terminalLedgerLogs(first.logs), []);
  assert.equal(fs.existsSync(statePath), false, "unknown 绝不落盘");

  clock.set(TERMINAL_TEST_NOW_MS + 10 * 60 * 1000 - 1);
  const sameState = await claimVideoShareWithThrottle(stub1, "token", 13, 52, state1, {}, { clock, statePath });
  assert.equal(stub1.calls.length, 2);
  assert.equal(sameState.cooldown, true, "同一state 10分钟内仍由原内存冷却挡住");

  clock.set(TERMINAL_TEST_NOW_MS);
  const state2 = createAutomationState();
  const stub2 = sequencedShareRequest(["socket hang up", "socket timeout"]);
  const restarted = await captureConsoleLog(() => claimVideoShareWithThrottle(
    stub2, "token", 13, 53, state2, {}, { clock, statePath },
  ));
  assert.equal(stub2.calls.length, 2, "重启不继承 unknown 的10分钟冷却");
  assert.equal(restarted.value.skipped, false);
  assert.deepEqual(terminalLedgerLogs(restarted.logs), []);
  assert.equal(fs.existsSync(statePath), false);

  clock.set(TERMINAL_TEST_NOW_MS + 10 * 60 * 1000 + 1);
  const expired = await claimVideoShareWithThrottle(stub1, "token", 13, 54, state1, {}, { clock, statePath });
  assert.equal(stub1.calls.length, 4, "原内存10分钟到期后恢复原发送行为");
  assert.equal(expired.skipped, false);
});

test("guild-not-joined 仍只内存冷却至日末，不查不写持久账本", async (t) => {
  const statePath = path.join(makeTempDir(t), "terminal.json");
  const clock = makeClock(TERMINAL_TEST_NOW_MS);
  const state1 = createAutomationState();
  const stub1 = serverRejection('{"code":"$fml_notJoined","msg":"您还未加入任何公会","args":[]}');
  const first = await captureConsoleLog(() => claimVideoShareWithThrottle(
    stub1, "token", 14, 61, state1, {}, { clock, statePath },
  ));
  assert.equal(stub1.calls.length, 1);
  assert.ok(first.value.failure instanceof Error);
  assert.ok(state1.videoShareClaimCooldownUntil.get(14) > TERMINAL_TEST_NOW_MS + 10 * 60 * 1000);
  assert.deepEqual(terminalLedgerLogs(first.logs), []);
  assert.equal(fs.existsSync(statePath), false);

  clock.set(TERMINAL_TEST_NOW_MS + 60 * 1000);
  const sameState = await claimVideoShareWithThrottle(stub1, "token", 14, 62, state1, {}, { clock, statePath });
  assert.equal(stub1.calls.length, 1);
  assert.equal(sameState.cooldown, true, "同进程仍保留原日末内存冷却");
  const state2 = createAutomationState();
  const stub2 = acceptingRequest();
  const restarted = await claimVideoShareWithThrottle(stub2, "token", 14, 63, state2, {}, { clock, statePath });
  assert.equal(stub2.calls.length, 1, "guild未持久，新state不会因旧拒绝被挡");
  assert.equal(restarted.skipped, false);
  assert.equal(fs.existsSync(statePath), false);
});

test("成功领取不写持久账本", async (t) => {
  const statePath = path.join(makeTempDir(t), "terminal.json");
  const clock = makeClock(TERMINAL_TEST_NOW_MS);
  const state1 = createAutomationState();
  const stub1 = acceptingRequest();
  const first = await captureConsoleLog(() => claimVideoShareWithThrottle(
    stub1, "token", 9, 71, state1, {}, { clock, statePath },
  ));
  assert.equal(stub1.calls.length, 1);
  assert.equal(first.value.skipped, false);
  assert.deepEqual(terminalLedgerLogs(first.logs), []);
  assert.equal(fs.existsSync(statePath), false);
  clock.set(TERMINAL_TEST_NOW_MS + 60 * 1000);
  const state2 = createAutomationState();
  const stub2 = acceptingRequest();
  const restarted = await claimVideoShareWithThrottle(stub2, "token", 9, 72, state2, {}, { clock, statePath });
  assert.equal(stub2.calls.length, 1);
  assert.equal(restarted.skipped, false);
  assert.equal(fs.existsSync(statePath), false);
});

test("损坏账本不覆盖、不阻断，仍回退内存冷却且日志只含脱敏枚举", async (t) => {
  const dir = makeTempDir(t);
  const statePath = path.join(dir, "terminal.json");
  const corrupt = "{broken-ledger\n";
  fs.writeFileSync(statePath, corrupt, "utf8");
  const clock = makeClock(TERMINAL_TEST_NOW_MS);
  const state1 = createAutomationState();
  const stub1 = claimedRejection();
  const first = await captureConsoleLog(() => claimVideoShareWithThrottle(
    stub1, "token", 9, 81, state1, {}, { clock, statePath },
  ));
  assert.equal(stub1.calls.length, 1);
  assert.ok(first.value.failure instanceof Error);
  assert.ok(state1.videoShareClaimCooldownUntil.get(9) > TERMINAL_TEST_NOW_MS);
  assert.deepEqual(terminalLedgerLogs(first.logs), [{
    step: "videoShareTerminalLedger", cycle: 81, shareId: 9,
    operation: "record", outcome: "memory-only", reason: "invalid",
  }]);
  assert.ok(!first.logs.join("\n").includes(dir), "诊断日志不得输出账本路径");
  assert.equal(fs.readFileSync(statePath, "utf8"), corrupt, "损坏文件禁止覆盖");

  clock.set(TERMINAL_TEST_NOW_MS + 60 * 1000);
  const sameState = await claimVideoShareWithThrottle(stub1, "token", 9, 82, state1, {}, { clock, statePath });
  assert.equal(stub1.calls.length, 1);
  assert.equal(sameState.cooldown, true, "写失败后本进程原内存冷却仍生效");
  const state2 = createAutomationState();
  const stub2 = claimedRejection();
  const restarted = await captureConsoleLog(() => claimVideoShareWithThrottle(
    stub2, "token", 9, 83, state2, {}, { clock, statePath },
  ));
  assert.equal(stub2.calls.length, 1, "损坏账本不提供持久命中，只保留原行为");
  assert.equal(restarted.value.skipped, false);
  assert.deepEqual(terminalLedgerLogs(restarted.logs), [{
    step: "videoShareTerminalLedger", cycle: 83, shareId: 9,
    operation: "record", outcome: "memory-only", reason: "invalid",
  }]);
  assert.equal(fs.readFileSync(statePath, "utf8"), corrupt);
});

test("两个profile终态互相隔离，默认路径在system目录且文件内容仅哈希", async (t) => {
  const root = makeTempDir(t);
  const runtimeDir = path.join(root, "runtime");
  const settingsA = path.join(runtimeDir, "profiles", "acct-alpha.test.json");
  const settingsB = path.join(runtimeDir, "profiles", "acct-beta.test.json");
  const ledgerDir = path.join(runtimeDir, "system", TERMINAL_LEDGER_DIR);
  const pathA = path.join(ledgerDir, "acct-alpha.test.json");
  const pathB = path.join(ledgerDir, "acct-beta.test.json");
  const clock = makeClock(TERMINAL_TEST_NOW_MS);
  const stubA = claimedRejection();
  await claimVideoShareWithThrottle(stubA, "token", 9, 91, createAutomationState(), {}, {
    clock, settingsPath: settingsA, profileId: "acct-alpha.test", env: {},
  });
  assert.equal(stubA.calls.length, 1);
  assert.equal(fs.existsSync(pathA), true);
  assert.equal(fs.existsSync(pathB), false);
  const stubB = acceptingRequest();
  const bResult = await claimVideoShareWithThrottle(stubB, "token", 9, 92, createAutomationState(), {}, {
    clock, settingsPath: settingsB, profileId: "acct-beta.test", env: {},
  });
  assert.equal(stubB.calls.length, 1, "A的持久终态不得挡住B");
  assert.equal(bResult.skipped, false);
  assert.equal(fs.existsSync(pathB), false, "成功不创建B账本");
  const aRestartStub = acceptingRequest();
  const aRestart = await claimVideoShareWithThrottle(aRestartStub, "token", 9, 93, createAutomationState(), {}, {
    clock, settingsPath: settingsA, profileId: "acct-alpha.test", env: {},
  });
  assert.equal(aRestartStub.calls.length, 0, "A重启仍被A账本挡下");
  assert.equal(aRestart.cooldown, true);
  const bReject = claimedRejection();
  await claimVideoShareWithThrottle(bReject, "token", 10, 94, createAutomationState(), {}, {
    clock, settingsPath: settingsB, profileId: "acct-beta.test", env: {},
  });
  assert.equal(fs.existsSync(pathB), true);
  const textA = fs.readFileSync(pathA, "utf8");
  const textB = fs.readFileSync(pathB, "utf8");
  assertHashedOnlyLedger(textA, ["acct-alpha.test", "acct-beta.test"]);
  assertHashedOnlyLedger(textB, ["acct-alpha.test", "acct-beta.test"]);
});

test("无有效profile不落default：只保留内存冷却且不创建runtime持久文件", async (t) => {
  const root = makeTempDir(t);
  const runtimeDir = path.join(root, "runtime");
  const settingsPath = path.join(runtimeDir, "profiles", "acct-missing.test.json");
  const ledgerDir = path.join(runtimeDir, "system", TERMINAL_LEDGER_DIR);
  const clock = makeClock(TERMINAL_TEST_NOW_MS);
  const state1 = createAutomationState();
  const stub1 = claimedRejection();
  const first = await captureConsoleLog(() => claimVideoShareWithThrottle(
    stub1, "token", 9, 101, state1, {}, { clock, settingsPath, env: {} },
  ));
  assert.equal(stub1.calls.length, 1);
  assert.ok(first.value.failure instanceof Error);
  assert.ok(state1.videoShareClaimCooldownUntil.get(9) > TERMINAL_TEST_NOW_MS);
  assert.deepEqual(terminalLedgerLogs(first.logs), [{
    step: "videoShareTerminalLedger", cycle: 101, shareId: 9,
    operation: "record", outcome: "memory-only", reason: "profile-unavailable",
  }]);
  assert.equal(fs.existsSync(ledgerDir), false, "无PROFILE_ID不得回退default共享文件");
  clock.set(TERMINAL_TEST_NOW_MS + 60 * 1000);
  const sameState = await claimVideoShareWithThrottle(stub1, "token", 9, 102, state1, {}, { clock, settingsPath, env: {} });
  assert.equal(stub1.calls.length, 1);
  assert.equal(sameState.cooldown, true);
  const stub2 = acceptingRequest();
  const restarted = await claimVideoShareWithThrottle(stub2, "token", 9, 103, createAutomationState(), {}, { clock, settingsPath, env: {} });
  assert.equal(stub2.calls.length, 1, "无profile不持久，新state仍按原内存语义重新尝试");
  assert.equal(restarted.skipped, false);
  assert.equal(fs.existsSync(ledgerDir), false);
});
