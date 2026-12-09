// DI-5 专项：视频分享最小间隔缓存被 A / A+ 两条路径共用。
//
// 背景：注释里明写「A（按账号设置逐入口领）与 A+（水车视频桶领桶前领）共用缓存」，
// 所以两条路径必须拿到**同一份** Map；否则同一 shareId 在最小间隔内会真的发两次请求。
// 本文件用桩 request 驱动，不连网、不写状态文档。

import assert from "node:assert/strict";
import test from "node:test";

import { createAutomationState } from "./automation-state.mjs";
import { claimVideoShareWithThrottle } from "./video-share-line.mjs";

// DI-5 专项：视频分享最小间隔缓存 videoShareClaimCache。
//
// 这张表是本批唯一「一条数据被两条路径共用」的状态：
//   A  路径 = claimConfiguredVideoShares（按账号设置逐入口领）
//   A+ 路径 = waterwheel-bucket-line.mjs 里「领桶之前先领视频奖励」
// 注释明写两者共用缓存，所以**必须**证明它们拿到的是同一份对象 ——
// 光读代码不算数（第 9 条硬规矩：称「已覆盖」必须做负向取证）。
//
// 本文件用 claimVideoShareWithThrottle 直接驱动两条路径：
// 它既是 A 路径唯一的发请求入口，也是 A+ 路径唯一的发请求入口
// （两条路径都只通过它进 gs.usr.share），所以「两次调用共用同一份 state」等价于
// 「两条路径共用同一张表」。抓包用桩 request，不连网。

/** 造一个最小可用的桩：记录每次 gs.usr.share 请求，返回成功。 */
function makeStub() {
  const calls = [];
  return {
    calls,
    async request(iface, args) {
      calls.push({ iface, args });
      return { v: { value: {} }, d: { dsName: "ok" }, m: {} };
    },
  };
}

test("同一份 state 下，A 路径先领过之后 A+ 路径在窗口内被挡（共用同一张表）", async () => {
  const state = createAutomationState();
  const stub = makeStub();
  const shareId = 9; // 水车视频奖励
  // A 路径：按账号设置逐入口领（claimConfiguredVideoShares 内部的同一次调用）
  const first = await claimVideoShareWithThrottle(stub, "token", shareId, null, state, { settingKey: "claimWaterwheelVideoReward" });
  assert.equal(first.ok, true);
  assert.equal(first.skipped, false);
  assert.equal(stub.calls.length, 1, "第一次应当真发一次请求");
  // A+ 路径：水车领桶之前再领同一个 shareId（不同调用点、不同 extra，但同一份 state）
  const second = await claimVideoShareWithThrottle(stub, "token", shareId, null, state, { bucketNo: 3 });
  assert.equal(second.ok, false);
  assert.equal(second.skipped, true, "窗口内第二次必须被最小间隔挡掉");
  assert.equal(stub.calls.length, 1, "被挡掉时不许再发请求（请求次数不变是硬指标）");
  // 表里只有一条记录，且就是那个 shareId
  assert.deepEqual([...state.videoShareClaimCache.keys()], [shareId]);
});

test("两条路径若各自拿到不同 state，就会真的发两次请求（反证上面那条不是空断言）", async () => {
  const first = createAutomationState();
  const second = createAutomationState();
  assert.notStrictEqual(first.videoShareClaimCache, second.videoShareClaimCache, "两份 state 不能共用同一只 Map");
  const stub = makeStub();
  const shareId = 9;
  await claimVideoShareWithThrottle(stub, "token", shareId, null, first, { settingKey: "claimWaterwheelVideoReward" });
  const again = await claimVideoShareWithThrottle(stub, "token", shareId, null, second, { bucketNo: 3 });
  assert.equal(again.skipped, false, "不同 state 之间不该互相挡（这正是必须共用同一份 state 的理由）");
  assert.equal(stub.calls.length, 2, "各拿一份表就会各发一次请求 = 重复扣额度");
});

test("窗口过期后恢复发送，且时间戳被刷新", async () => {
  const state = createAutomationState();
  const stub = makeStub();
  const shareId = 10;
  // 手工把「上次领取时间」拨到很久以前，模拟窗口已过（不真的等 60 秒）
  state.videoShareClaimCache.set(shareId, Date.now() - 10 * 60 * 1000);
  const again = await claimVideoShareWithThrottle(stub, "token", shareId, null, state, {});
  assert.equal(again.ok, true);
  assert.equal(again.skipped, false);
  assert.equal(stub.calls.length, 1);
  const stamped = state.videoShareClaimCache.get(shareId);
  assert.ok(Number.isFinite(stamped) && Date.now() - stamped < 5000, "领取成功后应刷新时间戳");
});

test("收到失败（服务端拒绝）也会写冷却表 —— 失败不重试是请求纪律的核心", async () => {
  const state = createAutomationState();
  const shareId = 11;
  const calls = [];
  const failing = {
    async request(iface, args) {
      calls.push({ iface, args });
      throw new Error("server rejected");
    },
  };
  const first = await claimVideoShareWithThrottle(failing, "token", shareId, null, state, {});
  assert.equal(first.ok, true, "claimShareReward 内部吞掉失败，外层仍算「已尝试」");
  assert.equal(calls.length, 1);
  assert.ok(state.videoShareClaimCache.has(shareId), "失败也必须记进冷却表，否则会每轮重试");
  const second = await claimVideoShareWithThrottle(failing, "token", shareId, null, state, {});
  assert.equal(second.skipped, true, "失败后窗口内不许重试");
  assert.equal(calls.length, 1, "重试被挡住，请求次数不变");
});

test("漏传 state 当场 TypeError，不会静默新建一张表", async () => {
  const stub = makeStub();
  await assert.rejects(() => claimVideoShareWithThrottle(stub, "token", 9, null, undefined, {}), TypeError);
  await assert.rejects(() => claimVideoShareWithThrottle(stub, "token", 9, null, {}, {}), TypeError);
  assert.equal(stub.calls.length, 0, "拿不到 state 时绝不能真的发请求");
});
