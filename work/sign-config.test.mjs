import assert from "node:assert/strict";
import test from "node:test";

import {
  SIGN_PATCH_COST_ITEM_ID,
  SIGN_TABLE,
  loadSignConfig,
  normalizeRewards,
} from "./sign-config.mjs";

// 这一组用例是**配置回归护栏**：一旦官方改 c_sign/c_signReward，这里必红。
// 签到收益的口径依据全部在此（见 runtime/tmp/module-patch/impl-signin.md §1.5/§5）。

test("c_sign 是 60 天循环：id=1..60 每天一档，其中 20 天给元宝 20", () => {
  const config = loadSignConfig();
  assert.equal(config.available, true);
  assert.equal(SIGN_TABLE, "c_sign");
  assert.equal(config.dailyTiers.length, 60);
  assert.deepEqual(
    config.dailyTiers.map((tier) => tier.day),
    Array.from({ length: 60 }, (_, i) => i + 1),
  );
  const yuanbaoDays = config.dailyTiers
    .filter((tier) => tier.itemId === 1 && tier.count === 20)
    .map((tier) => tier.day);
  assert.deepEqual(yuanbaoDays, [
    2, 6, 8, 12, 14, 18, 20, 24, 26, 30, 32, 36, 38, 42, 44, 48, 50, 54, 56, 60,
  ]);
  assert.equal(yuanbaoDays.length, 20);
});

test("c_sign 循环参数与累计档（$grade / $gradeReward）实解正确", () => {
  const config = loadSignConfig();
  assert.equal(config.circleDays, 30);
  assert.equal(config.newEndDay, 30);
  assert.equal(config.circleEndDay, 60);
  assert.deepEqual(
    config.gradeTiers.map((tier) => [tier.gradeIdx, tier.day, tier.itemId, tier.count]),
    [[0, 7, 7, 60], [1, 14, 1002, 100], [2, 21, 1001, 100], [3, 28, 1, 100]],
  );
});

test("签到相关表不含经验道具(2)——经验归类「无经验收益」的配置层证据", () => {
  const config = loadSignConfig();
  const itemIds = new Set();
  for (const tier of config.dailyTiers) for (const item of tier.items) itemIds.add(item.itemId);
  for (const tier of config.gradeTiers) for (const item of tier.items) itemIds.add(item.itemId);
  for (const tier of config.sevenDayTiers) for (const item of tier.items) itemIds.add(item.itemId);
  for (const tier of config.channelTiers) for (const item of tier.items) itemIds.add(item.itemId);
  assert.equal(itemIds.has(2), false, [...itemIds].join(","));
  // 元宝(1) 必须在集合里，否则「签到能拿元宝」这个前提就塌了
  assert.equal(itemIds.has(1), true);
});

test("渠道首签 firstrewardId 正确映射到 c_signReward，且恒不可领", () => {
  const config = loadSignConfig();
  assert.equal(config.channelTiers.length, 8);
  for (const tier of config.channelTiers) {
    assert.equal(tier.claimable, false);
    assert.equal(tier.reason, "channel-gated");
  }
  const yuanbaoTypes = config.channelTiers
    .filter((tier) => tier.items.some((item) => item.itemId === 1))
    .map((tier) => [tier.type, tier.firstRewardId]);
  // 只有 type 2/4/7/8 给元宝 50，其余给头像框券 1223
  assert.deepEqual(yuanbaoTypes, [[2, 11], [4, 31], [7, 61], [8, 71]]);
});

test("七日签到档只登记为提醒，且属于活动期门槛", () => {
  const config = loadSignConfig();
  assert.equal(config.sevenDayTiers.length, 7);
  assert.equal(config.sevenDayNotice.length, 7);
  for (const notice of config.sevenDayNotice) {
    assert.equal(notice.kind, "sevenDaySign");
    assert.equal(notice.reason, "activity-or-channel-gated");
  }
});

test("补签是付费档：货币是元宝(1)，默认不启用", () => {
  const config = loadSignConfig();
  assert.equal(SIGN_PATCH_COST_ITEM_ID, 1);
  assert.equal(config.patchCostItemId, 1);
  assert.equal(config.patchEnables, false);
});

test("normalizeRewards 同时吃得下列表形态与单个 [itemId,count] 对", () => {
  assert.deepEqual(normalizeRewards([[1, 20], [7, 30]]), [
    { itemId: 1, count: 20 }, { itemId: 7, count: 30 },
  ]);
  // $gradeReward[i] 就是单个对
  assert.deepEqual(normalizeRewards([1, 100]), [{ itemId: 1, count: 100 }]);
  // 脏数据不炸
  assert.deepEqual(normalizeRewards(null), []);
  assert.deepEqual(normalizeRewards([]), []);
  assert.deepEqual(normalizeRewards([[1], ["x", 2]]), []);
});

test("配置缺失时返回 available=false 的保守空配置，不抛异常", () => {
  const config = loadSignConfig("/nonexistent/path-to-g-data.text");
  assert.equal(config.available, false);
  assert.deepEqual(config.dailyTiers, []);
  assert.deepEqual(config.gradeTiers, []);
  assert.equal(config.patchEnables, false);
});
