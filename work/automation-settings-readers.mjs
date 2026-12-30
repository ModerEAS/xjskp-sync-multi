// 账号设置的**读取器**：每个开关/阈值/上限一个 getter，供主循环直接调用。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（底座第 1 批再拆第 3 刀），逻辑零改动。
// 依赖：defaults（默认值/常量）+ normalize（规范化读取）。

import {
  ORDER_MILESTONE_MAX_ACTIONS_PER_CYCLE_DEFAULT,
} from "./automation-settings-defaults.mjs";
import {
  readProfileAutomationSettings,
  readRawProfileAutomationSettings,
} from "./automation-settings-normalize.mjs";
import { DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND } from "./collection-state.mjs";
import {
  DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
  isValidExperienceGuardThresholdPercent,
  normalizeExperienceGuardMode,
  resolveExperienceGuardThresholdPercent,
} from "./experience-settlement.mjs";
import { FLOWER_ART_FIRST_SHARE_DAILY_LIMIT } from "./flower-art-first-share-reward.mjs";
import { CULTIVATION_SHARE_DAILY_LIMIT } from "./cultivation-share-reward.mjs";
import { DEFAULT_FREE_WATER_THRESHOLD } from "./free-water-state.mjs";
import { toFiniteNumber } from "./garden-item-utils.mjs";
import { getDoubleGoldStatus } from "./garden-resource-status.mjs";
import { DEFAULT_MAX_CLAIMS_PER_ROUND } from "./level-reward-state.mjs";
import { DEFAULT_MAX_ACTIONS_PER_CYCLE as DEFAULT_MAIL_ACTIONS_PER_CYCLE } from "./mail-state.mjs";
import {
  ORDER_VIDEO_MAX_PER_CYCLE_DEFAULT,
  RESIDENT_ORDER_DAILY_TARGET_DEFAULT,
  RESIDENT_ORDER_DAILY_TARGET_MAX,
} from "./order-state.mjs";
import { DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND } from "./sign-claim.mjs";
import { DEFAULT_MAX_CLAIMS_PER_ROUND as DEFAULT_TASK_EXTRA_MAX_PER_ROUND } from "./task-extra-state.mjs";
import { resolveVideoRewardSettings } from "./video-reward.mjs";
import { isVipTimingEnabled } from "./vip-timing-state.mjs";

// 持续业务拒绝熔断的 per-profile opt-in：每次由当前 worker 的 PROFILE_SETTINGS_PATH 读取归一化值。
// 仅严格布尔 true 才返回 true；缺失/非法/旧全局 env 均为 false。主文件在启动时取一次固定控制器 enabled。
export function isBusinessRejectionBreakerEnabledForProfile() {
  return readProfileAutomationSettings().businessRejectionBreakerEnabled === true;
}

export function getOrdinaryResidentAutoSubmitSetting() {
  const singleSampleValidation = resolveOrdinaryResidentSingleSampleValidation();
  if (singleSampleValidation.enabled) {
    return {
      ordinaryAutoSubmitEnabled: true,
      levelUpEnabled: true,
      reason: null,
      source: "single-sample-validation",
      singleSampleValidationEnabled: true,
      bypassSpecialOrderDailyLimit: true,
    };
  }
  if (process.env.AUTO_SUBMIT_SPECIAL_ORDERS === "0") {
    return {
      ordinaryAutoSubmitEnabled: false,
      levelUpEnabled: false,
      reason: "disabled",
      source: "runtime-disabled",
      singleSampleValidationEnabled: false,
      bypassSpecialOrderDailyLimit: false,
    };
  }
  if (process.env.AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS === "0") {
    return {
      ordinaryAutoSubmitEnabled: false,
      levelUpEnabled: false,
      reason: "ordinary-auto-submit-disabled-by-runtime-setting",
      source: "runtime-disabled",
      singleSampleValidationEnabled: false,
      bypassSpecialOrderDailyLimit: false,
    };
  }
  const settings = readProfileAutomationSettings();
  return settings.autoSubmitOrdinaryResidentOrdersForLevelUp === true
      ? {
        ordinaryAutoSubmitEnabled: true,
        levelUpEnabled: true,
        reason: null,
        source: "profile-setting",
        singleSampleValidationEnabled: false,
        bypassSpecialOrderDailyLimit: false,
      }
    : {
        ordinaryAutoSubmitEnabled: false,
        levelUpEnabled: false,
        reason: "ordinary-auto-submit-disabled-by-profile-setting",
        source: "profile-setting",
        singleSampleValidationEnabled: false,
        bypassSpecialOrderDailyLimit: false,
      };
}

export function getCyclicStoryAutoSubmitSetting() {
  const settings = readProfileAutomationSettings();
  return settings.autoSubmitCyclicStoryOrders === true
    ? {
        enabled: true,
        reason: null,
        source: "profile-setting",
      }
    : {
        enabled: false,
        reason: "auto-submit-disabled-by-profile-setting",
        source: "profile-setting",
      };
}

export function getCyclicNoteOrdinaryResidentAutoSubmitSetting() {
  const setting = getOrdinaryResidentAutoSubmitSetting();
  if (setting.source === "runtime-disabled") return setting;
  return {
    ...setting,
    ordinaryAutoSubmitEnabled: true,
    levelUpEnabled: true,
    reason: null,
    source: "cyclic-note-natural-target",
    bypassSpecialOrderDailyLimit: false,
  };
}

export function getCyclicNoteNaturalCompletionSetting() {
  const settings = readProfileAutomationSettings();
  const configuredEnabled = settings.autoHandleCyclicNote === true;
  const onlyHighestRewardTask = settings.autoCompleteCyclicNoteHighestRewardTask === true;
  const runtimeEnabled = process.env.AUTO_HANDLE_CYCLIC_NOTE !== "0";
  return {
    configuredEnabled,
    onlyHighestRewardTask,
    runtimeEnabled,
    enabled: configuredEnabled && runtimeEnabled,
    source: "profile-settings",
    reason: !configuredEnabled
      ? "cyclic-note-automation-disabled"
      : !runtimeEnabled ? "runtime-disabled" : "enabled",
  };
}

export function getResidentOrderDailyTarget() {
  return readProfileAutomationSettings().residentOrderDailyTarget;
}

export function getPearlHireItemReserveCount() {
  return readProfileAutomationSettings().pearlHireItemReserveCount;
}

// 等级布防模式（protect / follow）：每轮读一次设置文件（readProfileAutomationSettings 不缓存），
// 所以控制台切换后**下一轮自动化循环**生效，不需要重启任务。
export function getExperienceGuardMode() {
  return normalizeExperienceGuardMode(
    readProfileAutomationSettings().experienceGuardMode,
  );
}

export function getExperienceGuardThresholdPercent() {
  const settings = readProfileAutomationSettings();
  // follow 模式：阈值**强制按 0 处理**（不受 experienceGuardThresholdPercent 影响），
  // 否则升级前仍会被 0.5% 保护线卡住，等于没放宽；protect 模式行为与旧版本一致。
  return resolveExperienceGuardThresholdPercent(
    normalizeExperienceGuardMode(settings.experienceGuardMode),
    settings.experienceGuardThresholdPercent,
  );
}

export function formatExperienceGuardThresholdPercent(value) {
  const thresholdPercent = isValidExperienceGuardThresholdPercent(value)
    ? value
    : DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT;
  return thresholdPercent.toFixed(2);
}

export function getCyclicStoryOnlyHighestExperienceSetting() {
  const settings = readProfileAutomationSettings();
  return settings.cyclicStoryOnlyHighestExperienceOrder === true
    ? {
        enabled: true,
        reason: null,
        source: "profile-setting",
      }
    : {
        enabled: false,
        reason: "highest-experience-only-disabled-by-profile-setting",
        source: "profile-setting",
      };
}

export function getWaterwheelAutomationSetting() {
  const settings = readProfileAutomationSettings();
  const configuredAutoReceiveEnabled = settings.autoReceiveWaterwheelBuckets === true;
  const configuredSkipVideoBucketsEnabled = settings.skipWaterwheelVideoBuckets === true;
  const runtimeEnabled = process.env.AUTO_HANDLE_WATERWHEEL !== "0";
  const effectiveAutoReceiveEnabled = runtimeEnabled && configuredAutoReceiveEnabled;
  const effectiveSkipVideoBucketsEnabled = (
    effectiveAutoReceiveEnabled && configuredSkipVideoBucketsEnabled
  );
  const source = process.env.PROFILE_SETTINGS_PATH ? "profile-setting" : "profile-default";
  const reason = !runtimeEnabled
    ? "runtime-disabled"
    : configuredAutoReceiveEnabled
      ? null
      : "profile-setting-disabled";
  const reasonText = reason === "runtime-disabled"
    ? "AUTO_HANDLE_WATERWHEEL 已关闭水车自动处理"
    : reason === "profile-setting-disabled"
      ? "账号已关闭领取水车水桶"
      : null;

  return {
    configuredAutoReceiveEnabled,
    effectiveAutoReceiveEnabled,
    configuredSkipVideoBucketsEnabled,
    effectiveSkipVideoBucketsEnabled,
    source,
    reason,
    reasonText,
  };
}

export function resolveOrdinaryResidentSingleSampleValidation(env = process.env) {
  const requested = env.ORDINARY_RESIDENT_ORDER_SINGLE_SAMPLE === "1";
  if (!requested) {
    return {
      requested: false,
      enabled: false,
      reason: null,
      bypassSpecialOrderDailyLimit: false,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (Number(env.ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE) !== 1) {
    unsafeReasons.push("ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE must be 1");
  }
  if (env.AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS !== "1") {
    unsafeReasons.push("AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS must be 1");
  }
  for (const key of ORDINARY_RESIDENT_SINGLE_SAMPLE_DISABLED_FLAGS) {
    if (env[key] !== "0") unsafeReasons.push(`${key} must be 0`);
  }
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe ordinary resident single-sample runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "ORDINARY_RESIDENT_SINGLE_SAMPLE_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "single-sample-validation",
    bypassSpecialOrderDailyLimit: true,
  };
}

export const ORDINARY_RESIDENT_SINGLE_SAMPLE_DISABLED_FLAGS = [
  "AUTO_SUBMIT_SPECIAL_ORDERS",
  "AUTO_SUBMIT_CUSTOMER_ORDERS",
  "AUTO_SUBMIT_PALACE_ORDERS",
  "AUTO_SUBMIT_MAIN_TASKS",
  "AUTO_HANDLE_TEAM_ORDERS",
  "AUTO_HANDLE_GARDEN_LAND",
  "AUTO_HANDLE_FLOWER_RACK",
  "AUTO_HANDLE_PEARL",
  "AUTO_HANDLE_FML_LAND",
  "AUTO_HANDLE_FREE_WATER",
  "AUTO_HANDLE_WATERWHEEL",
  "AUTO_HANDLE_MATERIAL_SHOP",
  "AUTO_WATER",
  "AUTO_SPEEDUP_FREE",
];

// 未知 AUTO_ONLY 的安全契约：只有「未设置或空字符串」保持旧行为；
// 任何非空且非 pearl/flower-rack/roadgrow/roadgrow-scan/roadgrow-box/roadgrow-box60/roadgrow-claim/month-flower-scan/month-flower-buy/flower-upgrade/benefit-box/collection-scan/sign-scan/achievement-scan/achievement-claim/sign-claim/daily-task/pearl-daily-free/vip-gift 的值都在启动路由（读配置/登录前）明确拒绝，
// 不能因为拼错值就静默退回普通整轮。
export function assertAutoOnlyValueKnown(env = process.env) {
  const value = env?.AUTO_ONLY;
  if (value == null || value === "") return;
  if (value === "pearl" || value === "flower-rack" || value === "roadgrow"
    || value === "roadgrow-scan" || value === "roadgrow-box" || value === "roadgrow-box60"
    || value === "roadgrow-claim" || value === "month-flower-scan"
    || value === "month-flower-buy" || value === "flower-upgrade"
    || value === "benefit-box" || value === "collection-scan" || value === "sign-scan" || value === "achievement-scan" || value === "achievement-claim" || value === "sign-claim" || value === "daily-task"
    || value === "pearl-daily-free" || value === "vip-gift") return;
  const error = new Error(
    `Unsupported AUTO_ONLY value: ${JSON.stringify(value)} (expected pearl, flower-rack, roadgrow, roadgrow-scan, roadgrow-box, roadgrow-box60, roadgrow-claim, month-flower-scan, month-flower-buy, flower-upgrade, benefit-box, collection-scan, sign-scan, achievement-scan, achievement-claim, sign-claim, daily-task, pearl-daily-free or vip-gift) `,
  );
  error.code = "AUTO_ONLY_UNKNOWN";
  throw error;
}

// AUTO_ONLY=pearl 的显式阶段约束（2026-12-24）：未设置/空串保持旧行为（完整珍珠线）；
// 唯一受限阶段 recv-only 只允许一次 gs.pearlPlace.recvOneKey，同轮禁止
// getRecommendList / getHireStateByUids / hire / recvDailyFree 等其它业务动作。
// 其它任何值（含拼错、前后空格）一律启动前抛错，绝不静默退回完整珍珠线。
export const PEARL_ONLY_STAGE_ENV = "AUTO_ONLY_PEARL_STAGE";
export const PEARL_ONLY_RECV_ONLY_STAGE = "recv-only";

export function resolvePearlOnlyStage(env = process.env) {
  const value = env?.[PEARL_ONLY_STAGE_ENV];
  if (value == null || value === "") return null;
  if (value === PEARL_ONLY_RECV_ONLY_STAGE) return value;
  const error = new Error(
    `Unsupported ${PEARL_ONLY_STAGE_ENV} value: ${JSON.stringify(value)} (expected ${PEARL_ONLY_RECV_ONLY_STAGE})`,
  );
  error.code = "AUTO_ONLY_PEARL_STAGE_UNKNOWN";
  error.reasons = [`${PEARL_ONLY_STAGE_ENV} must be ${PEARL_ONLY_RECV_ONLY_STAGE}`];
  throw error;
}

// 单功能隔离门：只有显式 AUTO_ONLY=pearl 且处于 once 映射出的
// ACTION=auto-loop + MAX_CYCLES=1 时才放行；未设置或其它值由上层路由拒绝或忽略。
// AUTO_ONLY=pearl 但不在 once 路径时必须直接拒绝，不能退回整轮周期。
// stage 仅在显式设置时出现在返回值里（未设置时返回形状与旧版逐字段一致）。
export function resolvePearlOnlyAutoLoop(env = process.env) {
  const stage = resolvePearlOnlyStage(env);
  if (env?.AUTO_ONLY !== "pearl") {
    if (stage) {
      const error = new Error(
        `${PEARL_ONLY_STAGE_ENV}=${stage} requires AUTO_ONLY=pearl`,
      );
      error.code = "AUTO_ONLY_PEARL_STAGE_REQUIRES_AUTO_ONLY_PEARL";
      throw error;
    }
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=pearl runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_PEARL_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "pearl-only-single-cycle",
    ...(stage ? { stage } : {}),
  };
}

// 花架单功能隔离门：只有 AUTO_ONLY=flower-rack 且 once(auto-loop + MAX_CYCLES=1) 才启用；
// 其它值（含未设置/pearl）返回未启用；flower-rack 但非 once 在登录前直接拒绝。
export function resolveFlowerRackOnlyAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "flower-rack") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=flower-rack runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_FLOWER_RACK_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "flower-rack-only-single-cycle",
  };
}

// 成长之路单次探针门：只有 AUTO_ONLY=roadgrow 且 once(auto-loop + MAX_CYCLES=1) 才启用；
// 其它值（含未设置/pearl/flower-rack）返回未启用；roadgrow 但非 once 在登录前直接拒绝。
export function resolveRoadGrowOnlyAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "roadgrow") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=roadgrow runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_ROADGROW_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "roadgrow-only-single-cycle",
  };
}

// 成长之路只读扫描门：只有 AUTO_ONLY=roadgrow-scan 且 once(auto-loop + MAX_CYCLES=1) 才启用；
// 其它值返回未启用；roadgrow-scan 但非 once 在登录前直接拒绝。该模式绝不发业务请求。
export function resolveRoadGrowScanAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "roadgrow-scan") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=roadgrow-scan runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_ROADGROW_SCAN_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "roadgrow-scan-single-cycle",
  };
}

// 成长之路 25 分宝箱（idx=1）单次领取门：只有 AUTO_ONLY=roadgrow-box 且 once 才启用；
// 其它值返回未启用；roadgrow-box 但非 once 在登录前直接拒绝。
export function resolveRoadGrowBoxAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "roadgrow-box") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=roadgrow-box runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_ROADGROW_BOX_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "roadgrow-box-single-cycle",
  };
}

// 成长之路 60 分宝箱（idx=2）单次领取门：只有 AUTO_ONLY=roadgrow-box60 且 once 才启用；
// 其它值返回未启用；roadgrow-box60 但非 once 在登录前直接拒绝。
export function resolveRoadGrowBox60AutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "roadgrow-box60") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=roadgrow-box60 runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_ROADGROW_BOX60_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "roadgrow-box60-single-cycle",
  };
}

// 成长之路候选单次领取门：只有 AUTO_ONLY=roadgrow-claim 且 once 才启用；
// 其它值返回未启用；roadgrow-claim 但非 once 在登录前直接拒绝。
export function resolveRoadGrowClaimAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "roadgrow-claim") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=roadgrow-claim runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_ROADGROW_CLAIM_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "roadgrow-claim-single-cycle",
  };
}

// 月度 VIP 花只读扫描门：只有 AUTO_ONLY=month-flower-scan 且 once 才启用；
// 其它值返回未启用；month-flower-scan 但非 once 在登录前直接拒绝。该模式绝不发业务请求。
export function resolveMonthFlowerScanAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "month-flower-scan") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=month-flower-scan runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_MONTH_FLOWER_SCAN_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "month-flower-scan-single-cycle",
  };
}

// 花艺三线达档只读扫描门：只有 AUTO_ONLY=collection-scan 且 once 才启用；
// 其它值返回未启用；collection-scan 但非 once 在登录前直接拒绝。该模式绝不发业务请求。
export function resolveCollectionScanAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "collection-scan") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=collection-scan runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_COLLECTION_SCAN_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "collection-scan-single-cycle",
  };
}

// 签到账本只读扫描门：只有 AUTO_ONLY=sign-scan 且 once 才启用；
// 其它值返回未启用；sign-scan 但非 once 在登录前直接拒绝。该模式绝不发业务请求、不写状态。
export function resolveSignScanAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "sign-scan") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=sign-scan runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_SIGN_SCAN_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "sign-scan-single-cycle",
  };
}

// 成就 17 条只读扫描门：只有 AUTO_ONLY=achievement-scan 且 once(auto-loop + MAX_CYCLES=1) 才启用；
// 其它值返回未启用；achievement-scan 但非 once 在登录前直接拒绝。该模式绝不多发业务请求、不写状态。
export function resolveAchievementScanAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "achievement-scan") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=achievement-scan runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_ACHIEVEMENT_SCAN_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "achievement-scan-single-cycle",
  };
}

// 成就严格免费 12 组任务的单次领取门：只有 AUTO_ONLY=achievement-claim 且 once 才启用；
// 其它值返回未启用；achievement-claim 但非 once 在登录前直接拒绝。每次独立 once 至多 1 请求。
export function resolveAchievementClaimAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "achievement-claim") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=achievement-claim runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_ACHIEVEMENT_CLAIM_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "achievement-claim-single-cycle",
  };
}

// 月度 VIP 花单次购买门：只有 AUTO_ONLY=month-flower-buy 且 once 才启用；
// 其它值返回未启用；month-flower-buy 但非 once 在登录前直接拒绝。
export function resolveMonthFlowerBuyAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "month-flower-buy") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=month-flower-buy runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_MONTH_FLOWER_BUY_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "month-flower-buy-single-cycle",
  };
}

// 花朵升级专用单次门：只有 AUTO_ONLY=flower-upgrade 且 once(auto-loop + MAX_CYCLES=1) 才启用；
// 其它值返回未启用；flower-upgrade 但非 once 在登录前直接拒绝。是否真正进入闸门（guard）由
// runFlowerUpgradeOnly 内再验 AUTO_HANDLE_FLOWER_UPGRADE=guard，未开则零请求拒绝。
export function resolveFlowerUpgradeOnlyAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "flower-upgrade") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=flower-upgrade runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_FLOWER_UPGRADE_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "flower-upgrade-single-cycle",
  };
}

// 福利宝箱单功能隔离门：只有 AUTO_ONLY=benefit-box 且 once(auto-loop + MAX_CYCLES=1) 才启用；
// 其它值返回未启用；benefit-box 但非 once、既有 AUTO_BENEFIT_BOX=0 开关被关闭、
// 或请求队列策略缺失/不安全时，都在登录前直接拒绝（AUTO_ONLY_BENEFIT_BOX_UNSAFE），零业务请求。
export function resolveBenefitBoxOnlyAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "benefit-box") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (env.AUTO_BENEFIT_BOX === "0") {
    unsafeReasons.push("AUTO_BENEFIT_BOX=0 disables the benefit box line and must not be bypassed");
  }
  // 请求纪律：最小间隔必须显式 >=3000ms；单轮队列预算必须显式给 5 或 6。
  // 5 = 启动同步 3 次（lazySync ×2 + usrLand.refresh）+ draw 1 + 成功后配对 lazySync 1 的实需；
  // 6 只多留 1 个名额。AUTO_REQUEST_QUEUE_* 未设置时队列策略是 0/0（不限流/不限量），
  // 所以这里必须要求显式有效值，缺失/空/非法/超范围一律登录前拒绝。
  const minIntervalRaw = env.AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS;
  const minIntervalMs = Number(minIntervalRaw);
  if (minIntervalRaw == null || minIntervalRaw === "" || !Number.isFinite(minIntervalMs)
    || minIntervalMs < 3000) {
    unsafeReasons.push("AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS must be explicitly >= 3000");
  }
  const maxRequestsRaw = env.AUTO_REQUEST_QUEUE_MAX_PER_CYCLE;
  const maxRequestsPerCycle = Number(maxRequestsRaw);
  if (maxRequestsRaw == null || maxRequestsRaw === ""
    || !Number.isSafeInteger(maxRequestsPerCycle)
    || maxRequestsPerCycle < 5 || maxRequestsPerCycle > 6) {
    unsafeReasons.push("AUTO_REQUEST_QUEUE_MAX_PER_CYCLE must be explicitly 5 or 6");
  }
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=benefit-box runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_BENEFIT_BOX_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "benefit-box-only-single-cycle",
  };
}

// 每日任务单条受控领取门：只有 AUTO_ONLY=daily-task 且 once(auto-loop + MAX_CYCLES=1) 才启用；
// 其它值返回未启用；daily-task 但非 once、既有 AUTO_DAILY_TASKS=0 开关被关闭、
// 或请求队列策略缺失/不安全时，都在登录前直接拒绝（AUTO_ONLY_DAILY_TASK_UNSAFE），零业务请求。
export function resolveDailyTaskOnlyAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "daily-task") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }

  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (env.AUTO_DAILY_TASKS === "0") {
    unsafeReasons.push("AUTO_DAILY_TASKS=0 disables the daily task line and must not be bypassed");
  }
  // 请求纪律：最小间隔必须显式 >=3000ms；单轮队列预算必须显式且只能是 6。
  // 实机首验（2026-12-25）看到 5 条预算会被占满：启动同步 3 次（lazySync 1 + usrLand.refresh 1
  // + 经验保护刷新 lazySync 1）+ gs.taskDly.recv 1 后，经验保护在回包处理里自动补 1 次 lazySync，
  // 本门成功后的配对 lazySync 就变成第 6 条而被 REQUEST_QUEUE_BUDGET_EXCEEDED 拒绝。
  // 所以只接受 6（3 启动 + recv 1 + 保护自动 sync 1 + 本门配对 sync 1），5 或 >=7 都登录前拒绝。
  // AUTO_REQUEST_QUEUE_* 未设置时队列策略是 0/0（不限流/不限量），所以必须显式有效值。
  const minIntervalRaw = env.AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS;
  const minIntervalMs = Number(minIntervalRaw);
  if (minIntervalRaw == null || minIntervalRaw === "" || !Number.isFinite(minIntervalMs)
    || minIntervalMs < 3000) {
    unsafeReasons.push("AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS must be explicitly >= 3000");
  }
  const maxRequestsRaw = env.AUTO_REQUEST_QUEUE_MAX_PER_CYCLE;
  const maxRequestsPerCycle = Number(maxRequestsRaw);
  if (maxRequestsRaw == null || maxRequestsRaw === ""
    || !Number.isSafeInteger(maxRequestsPerCycle)
    || maxRequestsPerCycle !== 6) {
    unsafeReasons.push("AUTO_REQUEST_QUEUE_MAX_PER_CYCLE must be explicitly 6 (5 leaves no room for the post-claim guard sync)");
  }
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=daily-task runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_DAILY_TASK_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }

  return {
    requested: true,
    enabled: true,
    reason: "daily-task-only-single-cycle",
  };
}

// VIP 每日礼包单功能隔离门：只有 AUTO_ONLY=vip-gift 且 once、并仍显式打开 AUTO_VIP_TIMING 才启用。
// 该门在启动同步之后只走 maybeVipTimingAction(giftOnly:true)，绝不调用用卡分支或 gs.bag.use。
// 队列预算：启动同步 3 条 + 唯一 gs.rchgCard.recv 1 条 = 4；只接受显式安全整数 5..8（留 1..4 条余量），
// 0/缺省（不限量）、非整数与 >=9 的过宽预算都在登录前拒绝。
export function resolveVipGiftOnlyAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "vip-gift") {
    return { requested: false, enabled: false, reason: null };
  }
  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  if (!isVipTimingEnabled(env)) unsafeReasons.push("AUTO_VIP_TIMING must be explicitly enabled for vip-gift");
  const minIntervalRaw = env.AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS;
  const minIntervalMs = Number(minIntervalRaw);
  if (minIntervalRaw == null || minIntervalRaw === "" || !Number.isSafeInteger(minIntervalMs) || minIntervalMs < 3000) {
    unsafeReasons.push("AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS must be explicitly an integer >= 3000");
  }
  const maxRequestsRaw = env.AUTO_REQUEST_QUEUE_MAX_PER_CYCLE;
  const maxRequestsPerCycle = Number(maxRequestsRaw);
  if (maxRequestsRaw == null || maxRequestsRaw === "" || !Number.isSafeInteger(maxRequestsPerCycle)
    || maxRequestsPerCycle < 5 || maxRequestsPerCycle > 8) {
    unsafeReasons.push("AUTO_REQUEST_QUEUE_MAX_PER_CYCLE must be explicitly an integer in 5..8 (3 startup sync + 1 recv leaves headroom)");
  }
  if (unsafeReasons.length) {
    const error = new Error(`Unsafe AUTO_ONLY=vip-gift runtime: ${unsafeReasons.join("; ")}`);
    error.code = "AUTO_ONLY_VIP_GIFT_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }
  return { requested: true, enabled: true, reason: "vip-gift-only-single-cycle" };
}

// 每日签到单次隔离门：只有 AUTO_ONLY=sign-claim 且 once 才启用。
// 启动同步（lazySync/refresh/经验保护刷新共 3）之后只允许 1 次 gs.sign.sign {patchDay:null}
// 与成功后至多 1 次配对 gs.usr.lazySync；队列 env 必须显式：min 为安全整数 >=3000，
// max 为安全整数 5..8（覆盖启动同步 3 + 签到 1 + 配对 sync 1，另留余量）；0/缺省（不限量）一律拒绝。
export function resolveSignClaimOnlyAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "sign-claim") {
    return { requested: false, enabled: false, reason: null };
  }
  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  const minIntervalRaw = env.AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS;
  const minIntervalMs = Number(minIntervalRaw);
  if (minIntervalRaw == null || minIntervalRaw === ""
    || !Number.isSafeInteger(minIntervalMs) || minIntervalMs < 3000) {
    unsafeReasons.push("AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS must be explicitly an integer >= 3000");
  }
  const maxRequestsRaw = env.AUTO_REQUEST_QUEUE_MAX_PER_CYCLE;
  const maxRequestsPerCycle = Number(maxRequestsRaw);
  if (maxRequestsRaw == null || maxRequestsRaw === ""
    || !Number.isSafeInteger(maxRequestsPerCycle)
    || maxRequestsPerCycle < 5 || maxRequestsPerCycle > 8) {
    unsafeReasons.push("AUTO_REQUEST_QUEUE_MAX_PER_CYCLE must be explicitly an integer in 5..8 (3 startup sync + sign + paired sync leaves headroom)");
  }
  if (unsafeReasons.length) {
    const error = new Error(`Unsafe AUTO_ONLY=sign-claim runtime: ${unsafeReasons.join("; ")}`);
    error.code = "AUTO_ONLY_SIGN_CLAIM_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }
  return { requested: true, enabled: true, reason: "sign-claim-only-single-cycle" };
}

// 珍珠每日免费单功能隔离门：只有 AUTO_ONLY=pearl-daily-free 且 once 才启用。
// 队列 env 必须显式：最小间隔安全整数 >=3000；单轮 max 只允许 7 或 8。
// 7 = 启动同步 3 + 领取 1 + 网关/经验保护可能自动附加的 lazySync 1 + 本门配对同步 1 + 额外保守余量 1；
// 8 只比该最坏预算多 1 个未分配名额。其它值（含 0 默认无限、6 紧预算）一律登录前拒绝。
export function resolvePearlDailyFreeOnlyAutoLoop(env = process.env) {
  if (env?.AUTO_ONLY !== "pearl-daily-free") {
    return {
      requested: false,
      enabled: false,
      reason: null,
    };
  }
  const unsafeReasons = [];
  if (env.ACTION !== "auto-loop") unsafeReasons.push("ACTION must be auto-loop");
  if (Number(env.MAX_CYCLES) !== 1) unsafeReasons.push("MAX_CYCLES must be 1");
  const minIntervalRaw = env.AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS;
  const minIntervalMs = Number(minIntervalRaw);
  if (minIntervalRaw == null || minIntervalRaw === ""
    || !Number.isSafeInteger(minIntervalMs) || minIntervalMs < 3000) {
    unsafeReasons.push("AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS must be explicitly an integer >= 3000");
  }
  const maxRequestsRaw = env.AUTO_REQUEST_QUEUE_MAX_PER_CYCLE;
  const maxRequestsPerCycle = Number(maxRequestsRaw);
  if (maxRequestsRaw == null || maxRequestsRaw === ""
    || !Number.isSafeInteger(maxRequestsPerCycle)
    || (maxRequestsPerCycle !== 7 && maxRequestsPerCycle !== 8)) {
    unsafeReasons.push("AUTO_REQUEST_QUEUE_MAX_PER_CYCLE must be explicitly 7 or 8 (leave room for the post-claim guard sync and one spare slot)");
  }
  if (unsafeReasons.length) {
    const error = new Error(
      `Unsafe AUTO_ONLY=pearl-daily-free runtime: ${unsafeReasons.join("; ")}`,
    );
    error.code = "AUTO_ONLY_PEARL_DAILY_FREE_UNSAFE";
    error.reasons = unsafeReasons;
    throw error;
  }
  return {
    requested: true,
    enabled: true,
    reason: "pearl-daily-free-only-single-cycle",
  };
}

// 反向保护：只要 AUTO_ONLY=pearl、flower-rack、roadgrow、roadgrow-scan、roadgrow-box、roadgrow-box60、roadgrow-claim、month-flower-scan、month-flower-buy、flower-upgrade、benefit-box、collection-scan、sign-scan、daily-task 或 pearl-daily-free 已设置，
// 任何意外回到常规整轮的路径都必须在发出第一条周期请求前失败，绝不允许隔离实验串到其它模块。
export function assertRegularGardenCycleAllowed(env = process.env) {
  if (env.AUTO_ONLY === "pearl") {
    const error = new Error(
      "AUTO_ONLY=pearl forbids the regular garden cycle; only the pearl-only once path may run",
    );
    error.code = "AUTO_ONLY_PEARL_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "flower-rack") {
    const error = new Error(
      "AUTO_ONLY=flower-rack forbids the regular garden cycle; only the flower-rack-only once path may run",
    );
    error.code = "AUTO_ONLY_FLOWER_RACK_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "roadgrow") {
    const error = new Error(
      "AUTO_ONLY=roadgrow forbids the regular garden cycle; only the roadgrow-only once path may run",
    );
    error.code = "AUTO_ONLY_ROADGROW_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "roadgrow-scan") {
    const error = new Error(
      "AUTO_ONLY=roadgrow-scan forbids the regular garden cycle; only the roadgrow-scan once path may run",
    );
    error.code = "AUTO_ONLY_ROADGROW_SCAN_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "roadgrow-box") {
    const error = new Error(
      "AUTO_ONLY=roadgrow-box forbids the regular garden cycle; only the roadgrow-box once path may run",
    );
    error.code = "AUTO_ONLY_ROADGROW_BOX_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "roadgrow-box60") {
    const error = new Error(
      "AUTO_ONLY=roadgrow-box60 forbids the regular garden cycle; only the roadgrow-box60 once path may run",
    );
    error.code = "AUTO_ONLY_ROADGROW_BOX60_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "roadgrow-claim") {
    const error = new Error(
      "AUTO_ONLY=roadgrow-claim forbids the regular garden cycle; only the roadgrow-claim once path may run",
    );
    error.code = "AUTO_ONLY_ROADGROW_CLAIM_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "month-flower-scan") {
    const error = new Error(
      "AUTO_ONLY=month-flower-scan forbids the regular garden cycle; only the month-flower-scan once path may run",
    );
    error.code = "AUTO_ONLY_MONTH_FLOWER_SCAN_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "month-flower-buy") {
    const error = new Error(
      "AUTO_ONLY=month-flower-buy forbids the regular garden cycle; only the month-flower-buy once path may run",
    );
    error.code = "AUTO_ONLY_MONTH_FLOWER_BUY_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "flower-upgrade") {
    const error = new Error(
      "AUTO_ONLY=flower-upgrade forbids the regular garden cycle; only the flower-upgrade once path may run",
    );
    error.code = "AUTO_ONLY_FLOWER_UPGRADE_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "benefit-box") {
    const error = new Error(
      "AUTO_ONLY=benefit-box forbids the regular garden cycle; only the benefit-box once path may run",
    );
    error.code = "AUTO_ONLY_BENEFIT_BOX_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "collection-scan") {
    const error = new Error(
      "AUTO_ONLY=collection-scan forbids the regular garden cycle; only the collection-scan once path may run",
    );
    error.code = "AUTO_ONLY_COLLECTION_SCAN_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "sign-scan") {
    const error = new Error(
      "AUTO_ONLY=sign-scan forbids the regular garden cycle; only the sign-scan once path may run",
    );
    error.code = "AUTO_ONLY_SIGN_SCAN_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "sign-claim") {
    const error = new Error(
      "AUTO_ONLY=sign-claim forbids the regular garden cycle; only the sign-claim once path may run",
    );
    error.code = "AUTO_ONLY_SIGN_CLAIM_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "daily-task") {
    const error = new Error(
      "AUTO_ONLY=daily-task forbids the regular garden cycle; only the daily-task once path may run",
    );
    error.code = "AUTO_ONLY_DAILY_TASK_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "vip-gift") {
    const error = new Error(
      "AUTO_ONLY=vip-gift forbids the regular garden cycle; only the vip-gift once path may run",
    );
    error.code = "AUTO_ONLY_VIP_GIFT_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "pearl-daily-free") {
    const error = new Error(
      "AUTO_ONLY=pearl-daily-free forbids the regular garden cycle; only the pearl-daily-free once path may run",
    );
    error.code = "AUTO_ONLY_PEARL_DAILY_FREE_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "achievement-scan") {
    const error = new Error(
      "AUTO_ONLY=achievement-scan forbids the regular garden cycle; only the achievement-scan once path may run",
    );
    error.code = "AUTO_ONLY_ACHIEVEMENT_SCAN_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
  if (env.AUTO_ONLY === "achievement-claim") {
    const error = new Error(
      "AUTO_ONLY=achievement-claim forbids the regular garden cycle; only the achievement-claim once path may run",
    );
    error.code = "AUTO_ONLY_ACHIEVEMENT_CLAIM_REGULAR_CYCLE_FORBIDDEN";
    throw error;
  }
}

/**
 * 读取账号设置并解析「看视频奖励」7 个入口的开关。
 *
 * 开关来源：**账号设置优先、env 兜底**（见 video-reward.mjs resolveVideoRewardEntryEnabled）。
 *   - 账号设置（WebUI「看视频奖励」卡片 / 水车卡片）里是布尔值 => 以它为准；
 *   - 账号设置缺省（undefined）=> 才回退旧 env 变量，保证向后兼容；
 *   - 都没有 => 关闭（默认全关，行为与未接线前完全一致）。
 *
 * 旧 env 总开关 AUTO_CLAIM_VIDEO_SHARE / AUTO_CLAIM_SHARE_IDS / AUTO_CLAIM_FREE_GIFTBAG
 * 仍然有效，但只在对应账号设置项缺失时生效。
 */
export function readVideoRewardAutomationSettings() {
  const settings = readProfileAutomationSettings();
  // 注意：readProfileAutomationSettings 会把缺省项规范化成默认 false，
  // 那样就永远无法区分「用户显式关闭」与「用户没配置过」，env 兜底会失效。
  // 所以这里额外读一次原始 JSON，用「原始值是否为布尔」判断账号设置是否真的表达过意图。
  const resolved = resolveVideoRewardSettings({ settings: readRawProfileAutomationSettings() });
  const enabled = {};
  for (const [key, value] of Object.entries(resolved)) {
    enabled[key] = value.enabled === true;
  }
  return { settings, resolved, enabled };
}

export function getTeamOrderTriggerProtectionEnabled() {
  return readProfileAutomationSettings().teamOrderTriggerProtectionEnabled !== false;
}

export function getTeamOrderPaidRenewProtectionEnabled() {
  return readProfileAutomationSettings().teamOrderPaidRenewProtectionEnabled !== false;
}

export function getTeamOrderGuardMultiplier() {
  return readProfileAutomationSettings().teamOrderGuardMultiplier;
}

export function getFlowerArtFirstShareDailyLimit() {
  const configured = Number(process.env.AUTO_FLOWER_ART_SHARE_DAILY_LIMIT || "");
  return Number.isFinite(configured) && configured > 0
    ? Math.floor(configured)
    : FLOWER_ART_FIRST_SHARE_DAILY_LIMIT;
}

export function getCultivationShareDailyLimit() {
  const configured = Number(process.env.AUTO_CULTIVATION_SHARE_DAILY_LIMIT || "");
  return Number.isFinite(configured) && configured > 0
    ? Math.floor(configured)
    : CULTIVATION_SHARE_DAILY_LIMIT;
}

/** 同一 shareId 的最小领取间隔（A 与 A+ 两条路径共享，避免同一轮重复扣额度） */
export function getVideoShareMinIntervalMs() {
  const configured = Number(process.env.AUTO_CLAIM_SHARE_INTERVAL_MS || 60000);
  return Number.isFinite(configured) && configured > 0 ? configured : 60000;
}

/**
 * 双倍金币只在没有生效中的 buff 时才尝试续期。
 * active（remainingMs > 0）时提前续会被服务端 $dataErr 拒绝，任何剩余时间都不该发；
 * 已到期则允许重试。没有 videoDouble/同步（unknown）时仍保守尝试一次，
 * 失败沿用分享路径的 10 分钟冷却，成功带回新到期时间后下一轮即停，不会无冷却重发。
 */
export function shouldClaimDoubleGoldVideo(syncValue, nowMs = Date.now()) {
  if (!syncValue || typeof syncValue !== "object") return true;
  const doubleGold = getDoubleGoldStatus(syncValue, nowMs);
  return !doubleGold.active;
}

export function getSignClaimMaxPerRound() {
  const configured = Number(
    process.env.AUTO_CLAIM_SIGN_MAX_PER_ROUND || DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND,
  );
  return Number.isFinite(configured) && configured >= 0
    ? Math.floor(configured)
    : DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND;
}

export function getLevelRewardClaimMaxPerRound() {
  const configured = Number(
    process.env.AUTO_CLAIM_LEVEL_REWARD_MAX_PER_ROUND || DEFAULT_MAX_CLAIMS_PER_ROUND,
  );
  return Number.isFinite(configured) && configured > 0
    ? Math.floor(configured)
    : DEFAULT_MAX_CLAIMS_PER_ROUND;
}

export function getTaskExtraClaimMaxPerRound() {
  const configured = Number(
    process.env.AUTO_CLAIM_TASK_EXTRA_MAX_PER_ROUND || DEFAULT_TASK_EXTRA_MAX_PER_ROUND,
  );
  return Number.isFinite(configured) && configured > 0
    ? Math.floor(configured)
    : DEFAULT_TASK_EXTRA_MAX_PER_ROUND;
}

export function getCollectionClaimMaxPerRound() {
  const configured = Number(
    process.env.AUTO_CLAIM_COLLECTION_MAX_PER_ROUND || DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND,
  );
  return Number.isFinite(configured) && configured > 0
    ? Math.floor(configured)
    : DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND;
}

export function getMailMaxActionsPerCycle() {
  const raw = Number(process.env.AUTO_CLAIM_MAIL_MAX_PER_CYCLE);
  if (!Number.isSafeInteger(raw) || raw <= 0) return DEFAULT_MAIL_ACTIONS_PER_CYCLE;
  return Math.min(DEFAULT_MAIL_ACTIONS_PER_CYCLE, raw);
}

export function getOrderMilestoneMaxActionsPerCycle() {
  // 非数字环境变量不能让整段领取循环静默失效，回退到默认上限。
  const raw = Number(process.env.ORDER_MILESTONE_MAX_ACTIONS_PER_CYCLE);
  if (!Number.isSafeInteger(raw) || raw <= 0) return ORDER_MILESTONE_MAX_ACTIONS_PER_CYCLE_DEFAULT;
  return Math.min(ORDER_MILESTONE_MAX_ACTIONS_PER_CYCLE_DEFAULT, raw);
}

export function getVideoOrderMaxPerCycle() {
  const raw = Number(process.env.VIDEO_ORDER_MAX_PER_CYCLE);
  if (!Number.isSafeInteger(raw) || raw <= 0) return ORDER_VIDEO_MAX_PER_CYCLE_DEFAULT;
  return Math.min(5, raw);
}

export function getWaterwheelMaxReceivesPerCycle() {
  return Math.max(
    1,
    Math.floor(toFiniteNumber(process.env.WATERWHEEL_MAX_RECEIVES_PER_CYCLE, 8)),
  );
}

export function getFreeWaterThreshold() {
  return Math.max(
    0,
    toFiniteNumber(
      process.env.AUTO_FREE_WATER_THRESHOLD,
      DEFAULT_FREE_WATER_THRESHOLD,
    ),
  );
}

export function getPearlMaxHiresPerCycle() {
  const n = Number(process.env.PEARL_MAX_HIRES_PER_CYCLE);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 4;
}

export function getImmediateFillPlantBudget(waterDropCount) {
  const water = Math.max(0, Math.floor(Number(waterDropCount) || 0));
  // Sowing consumes one water drop per land; the watering step refuses to run
  // unless the remaining drops still cover every seeded land, so keep half in reserve.
  return Math.floor(water / 2);
}

export function getFreeSpeedUpThresholdMs() {
  const seconds = Number(process.env.FREE_SPEEDUP_SECONDS || 59);
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : 59) * 1000;
}

export function getCustomerOrderGenerationDuringWaitRetryIntervalMs() {
  const seconds = toFiniteNumber(process.env.CUSTOMER_ORDER_GEN_DURING_WAIT_RETRY_SECONDS, 30);
  return Math.max(1, seconds ?? 30) * 1000;
}

export function isCustomerOrderGenerationDuringWaitEnabled() {
  return process.env.AUTO_SUBMIT_CUSTOMER_ORDERS !== "0"
    && process.env.CUSTOMER_ORDER_GEN_BEFORE_ACTION !== "0"
    && process.env.CUSTOMER_ORDER_GEN_DURING_WAIT !== "0";
}
