// 游戏协议网关（有 IO 的那一半）：发请求 + 把网关回包折回同步包。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（P1 底座拆分第二批第 3 步），逻辑零改动。
// 与 work/game-protocol-codec.mjs 的分工（这是拆分时特意分开的）：
//   - codec：纯编解码、零 IO（签名/schema 反解/响应清洗），可脱离 ws 单测；
//   - 本模块：有 IO（真的 await ws.request），以及把回包并回同步包。
// 注意：createExperienceGuardedWs / createAutomationAccountCommandGateway 未搬，
//   它们依赖 13 个经验保护摘要层函数（summarizeExperienceGuard / summarizeAccountLevel 等），
//   现在搬会让网关层反向依赖经验保护层（成环 + 层次倒置），留给第 2 步「经验保护线」一起搬。
// 依赖：./game-protocol-codec.mjs（washResponse）、./time-authority.mjs（attachHardSyncState）、
//       ./garden-state.mjs（mergeExperienceSync / mergeLandSync）。

import { washResponse } from './game-protocol-codec.mjs';
import { getActiveRequestQueue } from './request-queue.mjs';
import { attachHardSyncState } from './time-authority.mjs';
import { mergeExperienceSync, mergeGameSync as mergeLandSync } from './garden-state.mjs';

// 以下声明逐字搬自 work/inspect-garden-dryrun.mjs（仅补 export 关键字，逻辑零改动）。
export async function requestSync(ws, gsToken, iface, arg = {}, errorPrefix = iface, options = {}) {
  // 阶段二点五 RQ-1：本次运行若激活了请求队列，统一交给队列调度；没有激活时直接发。
  // 激活入口在主文件 main()（runWithRequestQueue），单元测试默认不激活 ⇒ 行为零变化。
  const queue = getActiveRequestQueue();
  if (queue) {
    return queue.send(iface, arg, { ws, gsToken, errorPrefix, options });
  }
  // options.raw：业务点要原始回包自己判断（部分失败回退、失败退避）时走 raw 分支，不洗不抛。
  return (options?.raw === true ? requestSyncNowRaw : requestSyncNow)(ws, gsToken, iface, arg, errorPrefix, options);
}

/** 发请求但只返回原始回包（不清洗、不按 errMsg 抛错、不合并同步包）。
 * 用于「批量里部分失败要回退」「失败要记模块健康并退避」这类不能抛错的业务点。
 * 行为与直接调 ws.request 完全一致（第 4 参同样给空对象）。
 */
export async function requestSyncNowRaw(ws, gsToken, iface, arg = {}, errorPrefix = iface, options = {}) {
  if (options.signal?.aborted) {
    throw options.signal.reason instanceof Error
      ? options.signal.reason
      : new Error(String(options.signal.reason || "request aborted"));
  }
  return ws.request(iface, arg, gsToken, options.requestContext || {});
}

/** 想自己判断回包的业务点用这个：发请求、只回原始回包，但同样经过当前激活的请求队列。
 * 等价于原来直接 `await ws.request(iface, arg, gsToken)`，多的只是「过队列」和可选的 requestContext。
 */
export async function rawRequest(ws, gsToken, iface, arg = {}, options = {}) {
  const queue = getActiveRequestQueue();
  if (queue) {
    return queue.send(iface, arg, { ws, gsToken, errorPrefix: iface, options: { ...options, raw: true } });
  }
  return requestSyncNowRaw(ws, gsToken, iface, arg, iface, { ...options, raw: true });
}

export async function requestSyncNow(ws, gsToken, iface, arg = {}, errorPrefix = iface, options = {}) {
  if (options.signal?.aborted) {
    throw options.signal.reason instanceof Error
      ? options.signal.reason
      : new Error(String(options.signal.reason || "request aborted"));
  }
  const timeAuthorityNowFn = typeof options.timeAuthorityNowFn === "function"
    ? options.timeAuthorityNowFn
    : Date.now;
  const requestStartedAtMs = Number.isFinite(Number(options.requestStartedAtMs))
    ? Number(options.requestStartedAtMs)
    : timeAuthorityNowFn();
  const raw = await ws.request(
    iface,
    arg,
    gsToken,
    options.requestContext || {},
  );
  const responseAtMs = timeAuthorityNowFn();
  if (options.signal?.aborted) {
    throw options.signal.reason instanceof Error
      ? options.signal.reason
      : new Error(String(options.signal.reason || "request aborted"));
  }
  const rsp = washResponse(raw);
  if (rsp.errMsg) {
    const err = new Error(`${errorPrefix}: ${JSON.stringify(rsp.errMsg)}`);
    err.errMsg = rsp.errMsg;
    err.dsName = rsp.dsName;
    err.iface = iface;
    err.requestStartedAtMs = requestStartedAtMs;
    err.responseAtMs = responseAtMs;
    err.automationClassification = {
      category: "business-rejected",
      phase: "response-received",
      settlement: "rejected",
      reason: "explicit-business-rejection",
      iface,
    };
    throw err;
  }
  if (iface === "gs.usr.heartTick" || !rsp.value || typeof rsp.value !== "object") {
    return {
      ...rsp,
      requestStartedAtMs,
      responseAtMs,
    };
  }
  const hardSyncedValue = attachHardSyncState(rsp.value, {
    serverMs: rsp.value?.$other?.ms,
    requestStartedAtMs,
    responseAtMs,
    maxAgeMs: options.timeAuthorityMaxAgeMs,
  });
  return {
    ...(hardSyncedValue === rsp.value ? rsp : { ...rsp, value: hardSyncedValue }),
    requestStartedAtMs,
    responseAtMs,
  };
}

export function mergeAccountGatewaySync(syncValue, gatewaySyncValue) {
  const experienceReconciled = mergeExperienceSync(syncValue, gatewaySyncValue);
  const next = Object.hasOwn(gatewaySyncValue || {}, "orderFlowerTot")
    ? mergeLandSync(experienceReconciled, {
      orderFlowerTot: gatewaySyncValue.orderFlowerTot,
    })
    : experienceReconciled;
  return gatewaySyncValue?.$experienceGuardState
    ? {
        ...next,
        $experienceGuardState: gatewaySyncValue.$experienceGuardState,
      }
    : next;
}
