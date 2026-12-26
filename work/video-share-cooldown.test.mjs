// 视频分享「服务端拒绝后不重试」专项（2026-12-15 9905 实机发现）。
//
// 背景：15 轮 loop 实测 shareId 9/10/13/14 共发了 39 次无效请求 ——
// 每轮 60 秒最小间隔一过就再撞一次，服务端全回「已领取/额度用尽/未加入公会」。
// 用户铁律：「发过了就不要再发一次，不然就要被服务器当做异常处理了」。
// 修法：按服务端拒绝原因记**长冷却**（当天零点或 10 分钟），冷却内直接跳过，不发请求。

import assert from "node:assert/strict";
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

test("share13 首档unknown仍继续id1；成功则仍尝试余下ext，不误停", async () => {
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
