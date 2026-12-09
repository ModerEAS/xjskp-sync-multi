// 花园动作时钟：把「服务器权威时间快照」消费成本地可用的动作时间。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（P1 底座拆分第 1 步），**逻辑零改动**。
// 为什么单独成模块：这 9 个函数是「纯时间换算」，不碰 ws、不碰设置、不碰业务账本，
//   被 4 个业务域共用（浇水/种植/水车/订单）。混在 1.7 万行的 dryrun 里时，任何时间口径的单测
//   都要整份加载 dryrun。
// 与 work/time-authority.mjs 的区别（容易被误认为重复）：
//   - time-authority.mjs 是「生产方」：采样/校验服务器时间，产出 $timeAuthority 快照；
//   - 本模块是「消费方」：把该快照换算成本地动作时间与每日重置窗口。
//   ⇒ 两者不是重复实现，不要合并。

import { getTimeAuthoritySnapshot } from "./time-authority.mjs";
export function getTrustedGardenNowMs(timeAuthority, localNowMs) {
  const fallbackNowMs = Number.isFinite(localNowMs) ? localNowMs : Date.now();
  const snapshot = getTimeAuthoritySnapshot(timeAuthority, { nowMs: fallbackNowMs });
  if (snapshot.trusted && Number.isFinite(snapshot.correctedNowMs)) {
    return snapshot.correctedNowMs;
  }
  if (!Object.hasOwn(timeAuthority || {}, "lastAcceptedSample")
    && timeAuthority?.trusted === true
    && Number.isFinite(timeAuthority.correctedNowMs)) {
    return timeAuthority.correctedNowMs;
  }
  return fallbackNowMs;
}

export function resolveGardenNowMs(syncValue, timeInput) {
  if (typeof timeInput === "number") {
    return Number.isFinite(timeInput) ? timeInput : Date.now();
  }

  if (timeInput && typeof timeInput === "object") {
    const localNowMs = Number.isFinite(timeInput.nowMs) ? timeInput.nowMs : Date.now();
    const explicitAuthority = timeInput.timeAuthority
      || (Object.hasOwn(timeInput, "trusted") || Object.hasOwn(timeInput, "correctedNowMs")
        ? timeInput
        : null);
    return explicitAuthority
      ? getTrustedGardenNowMs(explicitAuthority, localNowMs)
      : localNowMs;
  }

  const localNowMs = Date.now();
  return getTrustedGardenNowMs(syncValue?.$timeAuthority, localNowMs);
}

export function getResourceActionLocalNowMs(options = {}) {
  if (Object.hasOwn(options, "nowMs")) return options.nowMs;
  if (typeof options.nowFn === "function") {
    return options.nowFn();
  }
  if (typeof options.timeAuthorityNowFn === "function") {
    return options.timeAuthorityNowFn();
  }
  return Date.now();
}

export function getTrustedResourceActionNowMs(timeAuthority, localNowMs) {
  if (!Number.isFinite(localNowMs)) return Number.NaN;
  const fallbackNowMs = localNowMs;
  const snapshot = getTimeAuthoritySnapshot(timeAuthority, {
    nowMs: fallbackNowMs,
  });
  return snapshot.trusted && Number.isFinite(snapshot.correctedNowMs)
    ? snapshot.correctedNowMs
    : fallbackNowMs;
}

export function resolveResourceActionTime(syncValue, options = {}) {
  if (
    options.actionTime
    && typeof options.actionTime === "object"
    && Object.hasOwn(options.actionTime, "nowMs")
  ) {
    return options.actionTime;
  }
  const localNowMs = getResourceActionLocalNowMs(options);
  const timeAuthority = options.timeAuthority || syncValue?.$timeAuthority || null;
  const authoritySnapshot = getTimeAuthoritySnapshot(timeAuthority, {
    nowMs: localNowMs,
  });
  const trusted = Boolean(
    authoritySnapshot.trusted
    && Number.isFinite(authoritySnapshot.correctedNowMs),
  );
  return {
    localNowMs,
    nowMs: trusted ? authoritySnapshot.correctedNowMs : localNowMs,
    timeAuthority,
    timeTrusted: trusted,
    clockSource: trusted
      ? authoritySnapshot.clockSource
      : "local-fallback",
    timeAuthorityReason: trusted
      ? null
      : authoritySnapshot.rejectionReason || "no-trusted-time-authority",
  };
}

export function getResourceActionNowMs(syncValue, options = {}) {
  return resolveResourceActionTime(syncValue, options).nowMs;
}

// 水桶每日 0 点重置，未领的会被清空。临近重置时必须无条件领取，否则水滴白白浪费。
// 窗口默认 90 分钟（22:30 起），可用 WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES 调整；设为 0 关闭。
export function getWaterwheelFlushBeforeResetMinutes() {
  const raw = process.env.WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES;
  if (raw === undefined || raw === "") return 90;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return 90;
  return value;
}

export function getMinutesUntilDailyReset(nowMs = Date.now()) {
  const now = new Date(nowMs);
  const nextMidnight = new Date(now.getTime());
  nextMidnight.setHours(24, 0, 0, 0);
  return (nextMidnight.getTime() - now.getTime()) / 60000;
}

export function getWaterwheelMidnightFlushState(nowMs = Date.now()) {
  const windowMinutes = getWaterwheelFlushBeforeResetMinutes();
  if (!(windowMinutes > 0)) return { active: false, windowMinutes, minutesUntilReset: null };
  const minutesUntilReset = getMinutesUntilDailyReset(nowMs);
  return {
    active: minutesUntilReset <= windowMinutes,
    windowMinutes,
    minutesUntilReset: Math.round(minutesUntilReset * 10) / 10,
  };
}
