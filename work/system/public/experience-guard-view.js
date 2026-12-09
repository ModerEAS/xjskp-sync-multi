const DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT = 0.5;

export function parseExperienceGuardThresholdPercentInput(value) {
  const text = String(value ?? "").trim();
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(text)) return null;
  const percent = Number(text);
  return Number.isFinite(percent) && percent >= 0 ? percent : null;
}

export function formatExperienceGuardThresholdPercent(value) {
  if (value === null || value === undefined || value === "") {
    return DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT.toFixed(2);
  }
  const percent = Number(value);
  return Number.isFinite(percent) && percent >= 0
    ? percent.toFixed(2)
    : DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT.toFixed(2);
}

// 等级布防模式（与服务端 experienceGuardMode 枚举一致）：
//   - protect（默认）：0.5% 阈值 + 等级上限布防，行为与旧版本一致；
//   - follow（用户选定的「选项 C」）：阈值强制按 0 处理（不受设置百分比影响），
//     等级正常上涨自动跟进上限；只有异常跳跃/经验等级矛盾才熔断。
export const EXPERIENCE_GUARD_MODE_PROTECT = "protect";
export const EXPERIENCE_GUARD_MODE_FOLLOW = "follow";

export function normalizeExperienceGuardModeInput(value) {
  return value === EXPERIENCE_GUARD_MODE_FOLLOW
    ? EXPERIENCE_GUARD_MODE_FOLLOW
    : EXPERIENCE_GUARD_MODE_PROTECT;
}

export function buildExperienceGuardView({
  accountLevel,
  thresholdPercent,
  experienceGuard,
  mode = EXPERIENCE_GUARD_MODE_PROTECT,
} = {}) {
  let normalizedThresholdPercent;
  if (thresholdPercent === null || thresholdPercent === undefined || thresholdPercent === "") {
    normalizedThresholdPercent = DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT;
  } else {
    const parsedThresholdPercent = Number(thresholdPercent);
    normalizedThresholdPercent = Number.isFinite(parsedThresholdPercent)
      && parsedThresholdPercent >= 0
      ? parsedThresholdPercent
      : DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT;
  }
  const normalizedMode = normalizeExperienceGuardModeInput(mode);
  const followMode = normalizedMode === EXPERIENCE_GUARD_MODE_FOLLOW;
  // follow 模式：界面上仍显示账号配置的百分比（切回 protect 时立刻生效），
  // 但**计算全部按 0 处理**（阈值已忽略），否则升级前还会被旧保护线卡住。
  const effectiveThresholdPercent = followMode ? 0 : normalizedThresholdPercent;
  const noThreshold = effectiveThresholdPercent === 0;
  const currentExp = Number(accountLevel?.currentExp);
  const requiredExp = Number(accountLevel?.requiredExp);
  const known = accountLevel?.currentExp !== null
    && accountLevel?.currentExp !== undefined
    && accountLevel?.currentExp !== ""
    && accountLevel?.requiredExp !== null
    && accountLevel?.requiredExp !== undefined
    && accountLevel?.requiredExp !== ""
    && Number.isFinite(currentExp)
    && Number.isFinite(requiredExp)
    && requiredExp > 0;

  // follow 模式才追加的字段：protect 模式返回对象保持与旧版本完全一致（有测试 deepEqual 钉死）。
  const followFields = followMode
    ? {
        effectiveThresholdPercent,
        mode: normalizedMode,
        thresholdIgnored: true,
      }
    : {};
  if (!known) {
    return {
      thresholdPercent: normalizedThresholdPercent,
      thresholdPercentText: formatExperienceGuardThresholdPercent(normalizedThresholdPercent),
      known: false,
      blocked: false,
      statusText: "待刷新",
      thresholdRemainingExp: null,
      remainingToProtectionExp: null,
      ...followFields,
    };
  }

  const thresholdRemainingExp = noThreshold
    ? null
    : Math.ceil(
      requiredExp * effectiveThresholdPercent / 100,
    );
  const remainingExp = requiredExp - currentExp;
  const matchingGuardThreshold = Number(experienceGuard?.thresholdPercent)
    === normalizedThresholdPercent;
  const settlementUncertain = experienceGuard?.settlementUncertain === true;
  const persistentExperienceBlocked = experienceGuard?.experienceProtectionBlocked === true
    || (
      experienceGuard?.experienceProtectionBlocked === undefined
      && experienceGuard?.blocked === true
      && !settlementUncertain
    );
  const blocked = followMode
    // follow 模式不存在阈值拦截，只有持久化熔断（异常跳跃安全阀 / 状态损坏）会显示 blocked。
    ? persistentExperienceBlocked
    : !noThreshold
      && (remainingExp <= thresholdRemainingExp
        || (matchingGuardThreshold && persistentExperienceBlocked));

  return {
    thresholdPercent: normalizedThresholdPercent,
    thresholdPercentText: formatExperienceGuardThresholdPercent(normalizedThresholdPercent),
    known: true,
    blocked,
    settlementUncertain,
    statusText: followMode
      ? blocked
        ? "等级布防已熔断（异常跳跃/经验等级矛盾），请人工重新布防"
        : settlementUncertain
          ? "收益请求待权威核对，未判定为经验保护线命中"
          : "等级自动跟进：阈值已忽略，升级前不拦"
      : settlementUncertain
      ? "收益请求待权威核对，未判定为经验保护线命中"
      : noThreshold
      ? "不设门槛"
      : blocked ? "有经验动作暂停，无经验动作继续" : "正常",
    thresholdRemainingExp,
    remainingToProtectionExp: noThreshold
      ? null
      : Math.max(0, remainingExp - thresholdRemainingExp),
    ...followFields,
  };
}
