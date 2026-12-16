// 奖励段执行顺序表（显式步骤表）。
//
// 背景：runGardenCycle 的奖励段原来是一串平铺的「声明结果容器 -> await 调一个模块 -> 把回包写回 syncValue」。
// 顺序是隐式的：谁写在前面谁先跑。这类顺序错误（例如宝箱抢在任务前面、宝箱抢在任务积分更新之前）
// 大多数账号上不会立刻报错，只会少领东西，很难靠日志发现。
//
// 现在把执行顺序钉成一张表：主文件按表提供 [步骤名, 执行函数]，由 runRewardStepTable 校验顺序后逐条执行；
// 顺序不对直接抛错（fail-closed：宁可不跑奖励，也不按错误顺序跑）。
//
// 为什么表里除了 7 个「主奖励步骤」还有 levelReward / collection / taskExtra / mailClaim / yzCallDaily：
//   它们本来就夹在中间执行（等级奖励会抬高成长积分，周活跃宝箱必须排在等级奖励之后），
//   只登记 7 个会让表与真实执行顺序对不上，等于把顺序又藏回代码里。

/** 奖励段真实执行顺序（与 work/inspect-garden-dryrun.mjs 的奖励段一致）。 */
export const REWARD_STEP_ORDER = Object.freeze([
  "mainTask",
  "dailyTask",
  "benefitBox",
  "dailySign",
  "levelReward",
  "collection",
  "taskExtra",
  "mailClaim",
  "yzCallDaily",
  "orderMilestone",
  "cyclicStory",
  "cyclicNote",
]);

/**
 * 按固定顺序执行奖励段步骤。
 * @param {Array<[string, () => (void|Promise<void>)]>} table 显式步骤表；名字必须与 REWARD_STEP_ORDER 完全一致
 * @returns {Promise<string[]>} 实际执行的步骤名（便于日志/测试核对）
 */
export async function runRewardStepTable(table) {
  if (!Array.isArray(table)) throw new TypeError("reward step table must be an array");
  const names = table.map((entry) => entry?.[0]);
  const matches = names.length === REWARD_STEP_ORDER.length
    && names.every((name, index) => name === REWARD_STEP_ORDER[index]);
  if (!matches) {
    throw new Error(
      "reward step order mismatch: expected " + REWARD_STEP_ORDER.join(",")
      + " but got " + names.join(","),
    );
  }
  for (const [name, run] of table) {
    if (typeof run !== "function") {
      throw new TypeError("reward step runner must be a function: " + name);
    }
    await run();
  }
  return names;
}
