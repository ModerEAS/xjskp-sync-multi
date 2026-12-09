import { EXPERIENCE_GUARD_MODES, normalizeExperienceGuardMode } from "./experience-guard-state.mjs";

export const DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT = 0.5;
export const MIN_EXPERIENCE_GUARD_THRESHOLD_PERCENT = 0;
export const EXPERIENCE_GUARD_REMAINING_RATE =
  DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT / 100;

export const DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER = 2;
export const MIN_TEAM_ORDER_GUARD_MULTIPLIER = 0;
export const MAX_TEAM_ORDER_GUARD_MULTIPLIER = 10;

export function isValidTeamOrderGuardMultiplier(value) {
  if (
    typeof value !== "number"
    || !Number.isFinite(value)
    || value < MIN_TEAM_ORDER_GUARD_MULTIPLIER
    || value > MAX_TEAM_ORDER_GUARD_MULTIPLIER
  ) {
    return false;
  }
  const scaled = value * 100;
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(scaled)) * 4;
  return Number.isFinite(scaled)
    && Math.abs(scaled - Math.round(scaled)) <= tolerance;
}

export function isValidExperienceGuardThresholdPercent(value) {
  if (
    typeof value !== "number"
    || !Number.isFinite(value)
    || value < MIN_EXPERIENCE_GUARD_THRESHOLD_PERCENT
  ) {
    return false;
  }
  const scaled = value * 100;
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(scaled)) * 4;
  return Number.isFinite(scaled)
    && Math.abs(scaled - Math.round(scaled)) <= tolerance;
}

function assertExperienceGuardThresholdPercent(value) {
  if (isValidExperienceGuardThresholdPercent(value)) return;
  const error = new RangeError("Invalid experience guard threshold percent");
  error.code = "INVALID_EXPERIENCE_GUARD_THRESHOLD_PERCENT";
  throw error;
}

export function calculateExperienceGuardThreshold(
  requiredExp,
  thresholdPercent = DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT,
) {
  assertExperienceGuardThresholdPercent(thresholdPercent);
  const required = Number(requiredExp);
  if (!Number.isFinite(required) || required <= 0) {
    return {
      thresholdPercent,
      thresholdRemainingExp: null,
      protectionLimitExp: null,
    };
  }
  const thresholdRemainingExp = Math.ceil(
    required * (thresholdPercent / 100),
  );
  return {
    thresholdPercent,
    thresholdRemainingExp,
    protectionLimitExp: required - thresholdRemainingExp,
  };
}

// 账号设置 experienceGuardMode 与阈值的关系：
//   - protect：阈值取账号设置（默认 0.5，行为与旧版本一致）；
//   - follow ：阈值**强制按 0 处理**（不受 experienceGuardThresholdPercent 影响），
//     否则升级前仍会被 0.5% 保护线卡住，等于没放宽。
export function resolveExperienceGuardThresholdPercent(mode, configuredPercent) {
  if (normalizeExperienceGuardMode(mode) === EXPERIENCE_GUARD_MODES.FOLLOW) return 0;
  return isValidExperienceGuardThresholdPercent(configuredPercent)
    ? configuredPercent
    : DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT;
}

// 等级布防层是否启用：
//   - protect 模式沿用现状：阈值 0 = 整层布防关闭（enabled:false）；
//   - follow 模式阈值恒为 0，但「等级上限熔断 / 自动跟进」这层安全阀必须继续生效，
//     所以不能用 thresholdPercent > 0 判断，必须走这个函数。
export function isExperienceGuardActive(mode, thresholdPercent) {
  if (normalizeExperienceGuardMode(mode) === EXPERIENCE_GUARD_MODES.FOLLOW) return true;
  return isValidExperienceGuardThresholdPercent(thresholdPercent)
    && thresholdPercent > 0;
}

