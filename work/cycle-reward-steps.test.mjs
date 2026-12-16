import assert from "node:assert/strict";
import test from "node:test";

import { REWARD_STEP_ORDER, runRewardStepTable } from "./cycle-reward-steps.mjs";

// 奖励段顺序是「行为」的一部分（宝箱必须晚于任务、周活跃宝箱必须晚于等级奖励），
// 所以这里既钉住顺序常量本身，也验证执行器按表跑、乱序直接拒绝。

test("奖励段顺序：七个主奖励步骤的相对顺序与文档一致", () => {
  const mainRewardSteps = [
    "mainTask",
    "dailyTask",
    "benefitBox",
    "dailySign",
    "orderMilestone",
    "cyclicStory",
    "cyclicNote",
  ];
  const positions = mainRewardSteps.map((name) => REWARD_STEP_ORDER.indexOf(name));
  assert.deepEqual(positions, [...positions].sort((left, right) => left - right), "主奖励步骤必须保持文档顺序");
  assert.ok(positions.every((position) => position >= 0), "表里必须包含全部主奖励步骤");
  // 等级奖励在周活跃宝箱之前：等级奖励会抬高成长积分，顺序反了会少领宝箱。
  assert.ok(REWARD_STEP_ORDER.indexOf("levelReward") < REWARD_STEP_ORDER.indexOf("taskExtra"));
  // 每日签到挂在福利宝箱之后（两者都是日级纯领取），保持现有注释口径。
  assert.ok(REWARD_STEP_ORDER.indexOf("benefitBox") < REWARD_STEP_ORDER.indexOf("dailySign"));
});

test("奖励段执行器：严格按表顺序执行并返回步骤名", async () => {
  const ran = [];
  const names = await runRewardStepTable(REWARD_STEP_ORDER.map((name) => [name, async () => ran.push(name)]));
  assert.deepEqual(names, [...REWARD_STEP_ORDER]);
  assert.deepEqual(ran, [...REWARD_STEP_ORDER]);
});

test("奖励段执行器：少一步、多一步、换顺序都直接拒绝，且一个都不执行", async () => {
  const cases = [
    REWARD_STEP_ORDER.slice(0, -1).map((name) => [name, () => {}]),
    [...REWARD_STEP_ORDER.map((name) => [name, () => {}]), ["extraStep", () => {}]],
    (() => {
      const swapped = [...REWARD_STEP_ORDER];
      [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
      return swapped.map((name) => [name, () => {}]);
    })(),
  ];
  for (const table of cases) {
    let ran = 0;
    const decorated = table.map(([name, run]) => [name, () => { ran += 1; run(); }]);
    await assert.rejects(() => runRewardStepTable(decorated), /reward step order mismatch/);
    assert.equal(ran, 0, "顺序不对时不能半途执行");
  }
});

test("奖励段执行器：执行函数不是函数时报错", async () => {
  const table = REWARD_STEP_ORDER.map((name) => [name, () => {}]);
  table[3][1] = "not-a-function";
  await assert.rejects(() => runRewardStepTable(table), /runner must be a function/);
});
