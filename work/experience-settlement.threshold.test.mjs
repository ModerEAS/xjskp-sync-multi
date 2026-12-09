import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateExperienceGuardThreshold,
  classifyExperienceInterface,
  DEFAULT_EXPERIENCE_GUARD_MODE,
  EXPERIENCE_GUARD_MODES,
  EXPERIENCE_GUARD_REMAINING_RATE,
  estimateExperienceAction,
  evaluateExperienceAction,
  isExperienceGuardActive,
  isValidExperienceGuardMode,
  loadExperienceSettlementConfig,
  normalizeExperienceGuardMode,
  resolveExperienceGuardThresholdPercent,
} from "./experience-settlement.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

test("calculateExperienceGuardThreshold reserves 0.5 percent of the level requirement", () => {
  assert.equal(EXPERIENCE_GUARD_REMAINING_RATE, 0.005);
  assert.deepEqual(calculateExperienceGuardThreshold(100_000), {
    thresholdPercent: 0.5,
    thresholdRemainingExp: 500,
    protectionLimitExp: 99_500,
  });
  assert.deepEqual(calculateExperienceGuardThreshold(1_001), {
    thresholdPercent: 0.5,
    thresholdRemainingExp: 6,
    protectionLimitExp: 995,
  });
});

test("calculateExperienceGuardThreshold accepts a user percentage with two decimal precision", () => {
  assert.deepEqual(calculateExperienceGuardThreshold(100_000, 0), {
    thresholdPercent: 0,
    thresholdRemainingExp: 0,
    protectionLimitExp: 100_000,
  });
  assert.deepEqual(calculateExperienceGuardThreshold(100_000, 0.01), {
    thresholdPercent: 0.01,
    thresholdRemainingExp: 10,
    protectionLimitExp: 99_990,
  });
  assert.deepEqual(calculateExperienceGuardThreshold(1_001, 1.25), {
    thresholdPercent: 1.25,
    thresholdRemainingExp: 13,
    protectionLimitExp: 988,
  });
  assert.deepEqual(calculateExperienceGuardThreshold(1_000, 100.01), {
    thresholdPercent: 100.01,
    thresholdRemainingExp: 1_001,
    protectionLimitExp: -1,
  });
});

test("calculateExperienceGuardThreshold rejects invalid user percentages", () => {
  for (const thresholdPercent of [0.001, 0.009, 0.011, -1, NaN, Infinity, "0.5"]) {
    assert.throws(
      () => calculateExperienceGuardThreshold(100_000, thresholdPercent),
      (error) => error?.code === "INVALID_EXPERIENCE_GUARD_THRESHOLD_PERCENT",
    );
  }
});

test("evaluateExperienceAction uses a strict 0.5 percent protection boundary", () => {
  assert.equal(evaluateExperienceAction({
    account: { known: true, currentExp: 900, requiredExp: 1_000 },
    estimate: { known: true, maxExp: 94 },
  }).blocked, false);

  const equality = evaluateExperienceAction({
    account: { known: true, currentExp: 900, requiredExp: 1_000 },
    estimate: { known: true, maxExp: 95 },
  });
  assert.equal(equality.blocked, true);
  assert.equal(equality.reason, "experience-protection-boundary");
  assert.equal(equality.thresholdPercent, 0.5);
  assert.equal(equality.thresholdRemainingExp, 5);
  assert.equal(equality.protectionLimitExp, 995);

  assert.equal(evaluateExperienceAction({
    account: { known: true, currentExp: 900, requiredExp: 1_000 },
    estimate: { known: false, maxExp: null },
  }).blocked, true);
});

test("evaluateExperienceAction disables the boundary entirely at 0 percent", () => {
  const crossing = evaluateExperienceAction({
    account: { known: true, currentExp: 999_000, requiredExp: 1_000_000 },
    estimate: { known: true, maxExp: 2_000 },
    thresholdPercent: 0,
  });
  assert.equal(crossing.blocked, false);
  assert.equal(crossing.reason, "experience-space-available");
  assert.equal(crossing.thresholdRemainingExp, 0);
  assert.equal(crossing.protectionLimitExp, 1_000_000);

  assert.equal(evaluateExperienceAction({
    account: { known: true, currentExp: 900, requiredExp: 1_000 },
    estimate: { known: true, maxExp: 200 },
    thresholdPercent: 0,
  }).blocked, false);

  assert.equal(evaluateExperienceAction({
    account: { known: false, currentExp: null, requiredExp: 1_000 },
    estimate: { known: true, maxExp: 10 },
    thresholdPercent: 0,
  }).blocked, true);

  assert.equal(evaluateExperienceAction({
    account: { known: true, currentExp: 900, requiredExp: 1_000 },
    estimate: { known: false, maxExp: null },
    thresholdPercent: 0,
  }).blocked, true);
});

test("evaluateExperienceAction applies the configured percentage at the strict boundary", () => {
  assert.equal(evaluateExperienceAction({
    account: { known: true, currentExp: 900, requiredExp: 1_000 },
    estimate: { known: true, maxExp: 86 },
    thresholdPercent: 1.25,
  }).blocked, false);

  const equality = evaluateExperienceAction({
    account: { known: true, currentExp: 900, requiredExp: 1_000 },
    estimate: { known: true, maxExp: 87 },
    thresholdPercent: 1.25,
  });
  assert.equal(equality.blocked, true);
  assert.equal(equality.thresholdPercent, 1.25);
  assert.equal(equality.thresholdRemainingExp, 13);
  assert.equal(equality.protectionLimitExp, 987);
  assert.equal(equality.remainingToProtectionExp, 87);
});

test("evaluateExperienceAction allows a known zero-experience action at the protection line", () => {
  const decision = evaluateExperienceAction({
    account: { known: true, currentExp: 995, requiredExp: 1_000 },
    estimate: { known: true, maxExp: 0 },
  });

  assert.equal(decision.blocked, false);
  assert.equal(decision.reason, "experience-space-available");
  assert.equal(decision.projectedExp, 995);
  assert.equal(decision.protectionLimitExp, 995);
});

// ---------------------------------------------------------------------------
// 选项 C：experienceGuardMode（protect / follow）与阈值的关系
// ---------------------------------------------------------------------------
test("follow mode forces the protection threshold to zero regardless of the configured percent", () => {
  assert.equal(resolveExperienceGuardThresholdPercent("protect", 0.5), 0.5);
  assert.equal(resolveExperienceGuardThresholdPercent("protect", 0), 0);
  assert.equal(resolveExperienceGuardThresholdPercent("follow", 0.5), 0);
  assert.equal(resolveExperienceGuardThresholdPercent("follow", 3), 0);
  assert.equal(resolveExperienceGuardThresholdPercent("follow", 0), 0);
  // 非法模式 / 非法配置一律回落到 protect 语义
  assert.equal(resolveExperienceGuardThresholdPercent("unknown", 0.37), 0.37);
  assert.equal(resolveExperienceGuardThresholdPercent(undefined, undefined), 0.5);
  assert.equal(resolveExperienceGuardThresholdPercent("protect", -1), 0.5);
});

test("follow mode keeps the level guard active even though its threshold is zero", () => {
  // protect 模式沿用现状：阈值 0 等于关掉整层等级布防。
  assert.equal(isExperienceGuardActive("protect", 0.5), true);
  assert.equal(isExperienceGuardActive("protect", 0), false);
  // follow 模式阈值恒为 0，但等级上限/自动跟进这层安全阀必须继续生效。
  assert.equal(isExperienceGuardActive("follow", 0), true);
  assert.equal(isExperienceGuardActive("follow", 0.5), true);
});

test("a follow-mode zero threshold lets an action that would cross the 0.5 percent line through", () => {
  // 94_700 + 300 = 95_000，0.5% 保护线 = 100_000 - 500 = 99_500，还没到线；
  // 用 99_400 + 300 = 99_700 才真正越线，protect 必须拦、follow 必须放行。
  const account = { known: true, currentExp: 99_400, requiredExp: 100_000 };
  const estimate = { known: true, maxExp: 300 };

  const protectDecision = evaluateExperienceAction({
    account,
    estimate,
    thresholdPercent: resolveExperienceGuardThresholdPercent("protect", 0.5),
  });
  assert.equal(protectDecision.blocked, true);

  const followDecision = evaluateExperienceAction({
    account,
    estimate,
    thresholdPercent: resolveExperienceGuardThresholdPercent("follow", 0.5),
  });
  assert.equal(followDecision.blocked, false);
  assert.equal(followDecision.thresholdPercent, 0);
});

test("experience guard mode enum only accepts the two documented values", () => {
  assert.deepEqual(EXPERIENCE_GUARD_MODES, { PROTECT: "protect", FOLLOW: "follow" });
  assert.equal(DEFAULT_EXPERIENCE_GUARD_MODE, "protect");
  assert.equal(isValidExperienceGuardMode("protect"), true);
  assert.equal(isValidExperienceGuardMode("follow"), true);
  for (const invalid of ["", "PROTECT", "Follow", true, 0, null, undefined, {}]) {
    assert.equal(isValidExperienceGuardMode(invalid), false);
  }
  assert.equal(normalizeExperienceGuardMode("follow"), "follow");
  assert.equal(normalizeExperienceGuardMode("bogus"), "protect");
  assert.equal(normalizeExperienceGuardMode(undefined), "protect");
  assert.equal(normalizeExperienceGuardMode("bogus", "follow"), "follow");
});

// 三批「到达型奖励」新接口（花艺三线 / 周活跃 + 成长宝箱 / 每日签到 + 累计档）：
// 都必须归类为 none，否则经验保护会判 unknown => fail-closed 永久跳过整个功能，
// 而且把阈值调 0 也救不回来（AGENTS.md §18.6）。
test("new arrival-reward interfaces are classified as no-experience settlement points", () => {
  for (const iface of [
    "gs.collectRwd.recv",
    "gs.taskWeek.recv",
    "gs.roadGrow.recvBox",
    "gs.sign.enterSign",
    "gs.sign.sign",
    "gs.sign.recvGradeRwd",
    "gs.sign.sign_seven",
    "gs.signType.enter",
    "gs.signType.recv",
  ]) {
    assert.equal(classifyExperienceInterface(iface).kind, "none", iface);
  }
});
