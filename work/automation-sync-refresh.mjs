// 同步包增量刷新（lazySync）：按需向服务端要增量同步包并折回当前同步值。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 8 批），逻辑零改动。
// 为什么单独成模块：花架/珍珠/订单/顾客订单多条线都要「临时刷一下同步包」，
//   它是跨业务域的**共用底座**，不属于任何单独业务线。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import { washResponse } from "./game-protocol-codec.mjs";
import { rawRequest } from "./game-protocol-gateway.mjs";
import { mergeAuthoritativeWaterDropSync } from "./garden-waterdrop-authority.mjs";
import { attachHardSyncState } from "./time-authority.mjs";

export async function refreshLazySync(ws, gsToken, syncValue, label = "lazySyncRefresh", options = {}) {
  if (options.signal?.aborted) {
    throw options.signal.reason instanceof Error
      ? options.signal.reason
      : new Error(String(options.signal.reason || "request aborted"));
  }
  const timeAuthorityNowFn = typeof options.timeAuthorityNowFn === "function"
    ? options.timeAuthorityNowFn
    : Date.now;
  const requestStartedAtMs = timeAuthorityNowFn();
  const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync");
  if (options.signal?.aborted) {
    throw options.signal.reason instanceof Error
      ? options.signal.reason
      : new Error(String(options.signal.reason || "request aborted"));
  }
  const lazy = washResponse(lazyRaw);
  if (lazy.errMsg) throw new Error(`${label} failed: ${JSON.stringify(lazy.errMsg)}`);
  const responseAtMs = timeAuthorityNowFn();
  const hardSyncedValue = lazy.value
    ? attachHardSyncState(lazy.value, {
      serverMs: lazy.value?.$other?.ms,
      requestStartedAtMs,
      responseAtMs,
      maxAgeMs: options.timeAuthorityMaxAgeMs,
    })
    : lazy.value;
  const waterMerged = hardSyncedValue ? mergeAuthoritativeWaterDropSync(syncValue, hardSyncedValue, label, {
    rawSourcePrefix: "lazySync",
    mergedSourcePrefix: "merged",
  }) : syncValue;
  const next = waterMerged;
  if (options.log !== false) {
    console.log(JSON.stringify({ step: label, iface: "gs.usr.lazySync", dsName: lazy.dsName, err: null }));
  }
  if (options.returnDetails === true) {
    return {
      syncValue: next,
      authoritativePayload: lazy.value ?? null,
      hardSyncedValue,
      requestStartedAtMs,
      responseAtMs,
      dsName: lazy.dsName,
    };
  }
  return next;
}
