// 自动化错误分类与请求边界：把「会话过期 / 经验保护 / 用户停止 / 请求超时」四类异常
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（P1 底座拆分第二批第 1 步），逻辑零改动。
// 为什么单独成模块：四份新接线（花艺三线/签到/周活跃宝箱/视频额度）都要判四类异常，
//   而这些判定原本埋在 1.7 万行的 dryrun 里，任何异常口径的单测都得整份加载 dryrun。
// 依赖：仅 node 内置 + ./automation-stop.mjs（读停止标记文件）。

import { readAutomationStopRequest } from "./automation-stop.mjs";
// formatDateTime 原本是 dryrun 的模块内函数，搬到本文件后必须显式引入，
// 否则 buildAutomationStoppedSummary 一调用就 ReferenceError（2026-12-09 拆分时实测确认过）。
import { formatDateTime } from "./status-format.mjs";

// 以下声明逐字搬自 work/inspect-garden-dryrun.mjs（仅补 export 关键字，逻辑零改动）。
export class ExperienceGuardStopError extends Error {
  constructor(experienceGuard) {
    super(experienceGuard?.reasonText || "经验保护检测到异常经验，已停止后续收益动作");
    this.name = "ExperienceGuardStopError";
    this.reason = "experience-guard";
    this.category = "experience-guard";
    this.exitCode = EXPERIENCE_GUARD_EXIT_CODE;
    this.experienceGuard = experienceGuard || null;
  }
}

export class ExperienceActionBlockedError extends Error {
  constructor(experienceGuard) {
    super(experienceGuard?.reasonText || "经验保护已跳过当前有经验动作");
    this.name = "ExperienceActionBlockedError";
    this.reason = "experience-action-blocked";
    this.category = "experience-guard";
    this.skipped = true;
    this.experienceGuard = experienceGuard || null;
  }
}

export function isExperienceGuardError(err) {
  return err?.reason === "experience-guard" || err instanceof ExperienceGuardStopError;
}

export function isExperienceActionBlockedError(err) {
  return err?.reason === "experience-action-blocked"
    || err instanceof ExperienceActionBlockedError;
}

export const SESSION_EXPIRED_EXIT_CODE = 42;

export const EXPERIENCE_GUARD_EXIT_CODE = 43;

export const SESSION_EXPIRED_STOP_MESSAGE = "检测到账号在其他设备登录或会话已失效，自动化循环已自动停止。";

export function isSessionExpiredPayload(value) {
  if (value == null) return false;
  if (typeof value === "string") {
    const text = value.toLowerCase();
    return text.includes("会话已过期")
      || text.includes("会话过期")
      || text.includes("会话已失效")
      || text.includes("登录失效")
      || text.includes("重新登录")
      || text.includes("其他设备登录")
      || text.includes("别的设备登录")
      || text.includes("账号已在其他设备")
      || text.includes("token invalid")
      || text.includes("invalid token")
      || text.includes("unauthorized")
      || text.includes('"type":90000')
      || value.includes('"type": 90000');
  }
  if (value instanceof Error) return isSessionExpiredPayload(value.message);
  if (typeof value !== "object") return false;
  if (Number(value.type) === 90000) return true;
  return Object.values(value).some((item) => isSessionExpiredPayload(item));
}

export function isSessionExpiredError(err) {
  return isSessionExpiredPayload(err);
}

export function hasStructuredSessionExpiredType(value, seen = new Set()) {
  if (value == null || typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  if (Number(value.type) === 90000) return true;
  return Object.values(value).some((item) => hasStructuredSessionExpiredType(item, seen));
}

export function createUserStoppedError(reason = "user-stop") {
  const error = new Error("用户停止");
  error.reason = "user-stopped";
  error.category = "operator";
  error.stopReason = reason;
  return error;
}

export function isUserStoppedError(error) {
  return error?.reason === "user-stopped";
}

export async function throwIfAutomationStopped(options = {}) {
  if (options.signal?.aborted) {
    throw createUserStoppedError(options.signal.reason || "user-stop");
  }
  const stopPath = options.stopPath || process.env.TEAM_ORDER_STOP_PATH;
  if (!stopPath) return;
  const request = await readAutomationStopRequest(stopPath);
  if (request) throw createUserStoppedError(request.reason);
}

// 动作级停止边界（2026-12-09 优雅停止，spec: docs/specs/2026-12-09-graceful-stop/）。
//
// 一个「动作」= 发一条请求 → 等到回包/失败 → 调用方处理结果（写账本、合并同步包）。
// 停止只允许在动作**之间**生效，规则：
//   1. 请求开始前检查停止：命中就不开始新动作，直接抛 user-stopped（下面第 1 行）；
//   2. 请求进行中**不再轮询停止文件**：请求一旦发出，必须等回包/失败，
//      否则服务端可能已经执行（发奖、提交订单），而本地永远拿不到结果去记账；
//   3. 请求返回后也**不抛**：回包必须照常交给调用方记账，
//      停止由「下一个动作开始前」的检查生效（每个请求入口都会过本函数）；
//   4. 唯一能打断在途等待的是硬停信号 options.signal（分阶段停止的最后手段），
//      触发 onStop（通常是关连接）让请求立刻失败，对应「强杀前先把连接断掉」。
//
// 历史实现（2026-12-09 之前）在请求进行中每 50ms 轮询停止文件，命中即抛错并关连接，
// 会在「请求已发出、回包未处理」的中间态打断，造成服务端与本地账本不一致。
export async function runAtAutomationRequestBoundary(options, request, onStop = null) {
  await throwIfAutomationStopped(options);
  const outcome = Promise.resolve()
    .then(request)
    .then(
      (value) => ({ kind: "value", value }),
      (error) => ({ kind: "error", error }),
    );
  let onAbort = null;
  const aborted = options.signal
    ? new Promise((resolve) => {
      onAbort = () => resolve({
        kind: "stop",
        error: createUserStoppedError(options.signal.reason || "user-stop"),
      });
      options.signal.addEventListener("abort", onAbort, { once: true });
      if (options.signal.aborted) onAbort();
    })
    : null;
  try {
    const settled = aborted
      ? await Promise.race([outcome, aborted])
      : await outcome;
    if (settled.kind !== "value") throw settled.error;
    return settled.value;
  } catch (error) {
    if (isUserStoppedError(error)) {
      try {
        onStop?.();
      } catch {}
    }
    throw error;
  } finally {
    if (onAbort) options.signal.removeEventListener("abort", onAbort);
  }
}

export function classifyAutomationError(err) {
  const rawMessage = err?.message || String(err || "");
  const protectedClassification = err?.automationClassification;
  if (isUserStoppedError(err)) {
    return {
      reason: "user-stopped",
      category: "operator",
      exitCode: 0,
      message: "用户停止",
      rawMessage,
    };
  }
  // Protected business rejections keep their business meaning unless the
  // response object itself carries the authoritative session-expiry type.
  if (
    protectedClassification?.category === "business-rejected"
    && hasStructuredSessionExpiredType(err)
  ) {
    return {
      reason: "session-expired",
      category: "login-state",
      exitCode: SESSION_EXPIRED_EXIT_CODE,
      message: SESSION_EXPIRED_STOP_MESSAGE,
      rawMessage,
    };
  }
  if (protectedClassification?.category) {
    const category = String(protectedClassification.category);
    return {
      reason: `protected-${category}`,
      category,
      exitCode: category === "business-rejected" ? 0 : 1,
      message: rawMessage,
      rawMessage,
      automationClassification: protectedClassification,
    };
  }
  if (isSessionExpiredError(err)) {
    return {
      reason: "session-expired",
      category: "login-state",
      exitCode: SESSION_EXPIRED_EXIT_CODE,
      message: SESSION_EXPIRED_STOP_MESSAGE,
      rawMessage,
    };
  }
  if (isExperienceGuardError(err)) {
    return {
      reason: "experience-guard",
      category: "experience-guard",
      exitCode: EXPERIENCE_GUARD_EXIT_CODE,
      message: err?.experienceGuard?.reasonText || rawMessage,
      rawMessage,
      experienceGuard: err?.experienceGuard || null,
    };
  }
  if (err?.code === "MISSING_ACCOUNT_SERVER") {
    return {
      reason: "missing-account-server",
      category: "login-state",
      exitCode: 1,
      message: rawMessage,
      rawMessage,
    };
  }
  if (isWsRequestTimeoutError(err)) {
    return {
      reason: "ws-timeout",
      category: "network",
      exitCode: 1,
      message: rawMessage,
      rawMessage,
    };
  }
  return {
    reason: "error",
    category: "runtime",
    exitCode: 1,
    message: rawMessage,
    rawMessage,
  };
}

export function buildAutomationStoppedSummary(err, options = {}) {
  const classified = classifyAutomationError(err);
  const now = options.now ? options.now() : new Date();
  const stoppedAt = formatDateTime(now);
  return {
    loopError: classified.message,
    loopErrorAt: stoppedAt,
    automationStopped: {
      stopped: true,
      reason: classified.reason,
      category: classified.category,
      message: classified.message,
      rawMessage: classified.rawMessage,
      cycle: options.cycle ?? null,
      step: options.step || null,
      stoppedAt,
      exitCode: classified.exitCode,
      ...(classified.experienceGuard ? { experienceGuard: classified.experienceGuard } : {}),
    },
    ...(classified.experienceGuard ? { experienceGuard: classified.experienceGuard } : {}),
  };
}

export function isWsRequestTimeoutError(err) {
  const message = err?.message || String(err || "");
  return message.includes("WS request timeout ")
    || message.includes("WS connect timeout ")
    || message.includes("WS closed while waiting for ")
    || message.includes("WS error while waiting for ")
    || message.startsWith("WS error ")
    || message.includes("Received network error or non-101 status code")
    || message.includes("WebSocket is not open")
    || message.includes("WS stale sync ");
}

export function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
