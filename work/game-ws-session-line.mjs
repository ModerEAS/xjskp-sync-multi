// 游戏连接会话线：建立 WebSocket 会话（连接 + gs.index.login + 首次同步包合并）、断线重连（含退避与重连后土地刷新），
// 外加 DEBUG_SYNC 打开时打印原始同步包的调试函数。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 14 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import {
  isSessionExpiredError,
  isUserStoppedError,
  runAtAutomationRequestBoundary,
  throwIfAutomationStopped,
  wait,
} from "./automation-errors.mjs";
import {
  CLIENT_GAME_WS_RECONNECT_DELAYS_MS,
  createStopGuardedWs,
  GameWs,
  getWsReconnectDelayMs,
  rethrowGlobalAutomationError,
  sampleObjectMap,
  waitForAutomationDelay,
} from "./automation-session-ws.mjs";
import {
  markNobleSessionState,
  NOBLE_SESSION_STATE_FIELD,
} from "./experience-settlement.mjs";
import { washResponse } from "./game-protocol-codec.mjs";
import { refreshLand } from "./garden-land-refresh-line.mjs";
import { mergeAuthoritativeWaterDropSync } from "./garden-waterdrop-authority.mjs";

export function debugLandRaw(label, raw, decoded) {
  if (!process.env.DEBUG_SYNC) return;
  const rawLandMap = raw?.v?.["100"]?.["0"]?.["1"];
  const decodedLandMap = decoded?.usrLandTot?.usrLand?.landMap;
  console.log(JSON.stringify({
    step: "debugLand",
    label,
    rawUsrLandTotKeys: raw?.v?.["100"] ? Object.keys(raw.v["100"]) : null,
    rawLandKeys: rawLandMap ? Object.keys(rawLandMap).slice(0, 10) : null,
    rawLandSample: sampleObjectMap(rawLandMap),
    decodedLandKeys: decodedLandMap ? Object.keys(decodedLandMap).slice(0, 10) : null,
    decodedLandSample: sampleObjectMap(decodedLandMap),
  }));
}

export async function openGameWsSession(gsInfo, gsLoginArg, previousSyncValue = null, options = {}) {
  const connectStep = options.connectStep || "wsConnect";
  const loginStep = options.loginStep || "gsLogin";
  const debugLabel = options.debugLabel || loginStep;
  const wsFactory = options.wsFactory || ((url) => new GameWs(url));
  const ws = wsFactory(`wss://${gsInfo.host}:${gsInfo.port_ssl}`);
  await runAtAutomationRequestBoundary(
    options,
    () => ws.connect(),
    () => ws.close?.(),
  );
  console.log(JSON.stringify({ step: connectStep, ok: true }));

  const gsLoginRaw = await runAtAutomationRequestBoundary(
    options,
    () => ws.request("gs.index.login", gsLoginArg, null),
  );
  const gsLoginRsp = washResponse(gsLoginRaw);
  if (gsLoginRsp.errMsg) throw new Error(`GS login err: ${JSON.stringify(gsLoginRsp.errMsg)}`);
  const gsLoginValue = gsLoginRsp.value;
  debugLandRaw(debugLabel, gsLoginRaw, gsLoginValue);
  const gsToken = gsLoginValue?.$other?.token || gsLoginArg.token;
  const loginWithNobleState = gsLoginValue
    ? markNobleSessionState(gsLoginValue, { authoritativeComplete: true })
    : null;
  const loginSyncValue = previousSyncValue && gsLoginValue
    ? previousSyncValue
    : null;
  const syncValue = loginWithNobleState
    ? {
        ...mergeAuthoritativeWaterDropSync(loginSyncValue, loginWithNobleState, loginStep, {
          rawSourcePrefix: loginStep,
          mergedSourcePrefix: "merged",
        }),
        [NOBLE_SESSION_STATE_FIELD]: loginWithNobleState[NOBLE_SESSION_STATE_FIELD],
      }
    : gsLoginValue;
  console.log(JSON.stringify({
    step: loginStep,
    dsName: gsLoginRsp.dsName,
    usrId: gsLoginValue?.$usrTot?.data?.id || gsLoginValue?.$usrTot?.usr?.id,
    gsTokenLen: String(gsToken).length,
  }));
  return {
    ws: createStopGuardedWs(ws, options),
    gsToken,
    syncValue,
  };
}

export async function reopenGameWsSessionWithRetry(options = {}) {
  const {
    ws,
    gsInfo,
    gsLoginArg,
    syncValue,
    cycle = null,
    reason = "ws-timeout",
    openSession = openGameWsSession,
    refreshLandFn = refreshLand,
    connectStep = "wsReconnect",
    loginStep = "gsReconnectLogin",
    debugLabel = "gsReconnectLogin",
  } = options;
  const reconnectDelaysMs = Array.isArray(options.reconnectDelaysMs) && options.reconnectDelaysMs.length
    ? options.reconnectDelaysMs
    : CLIENT_GAME_WS_RECONNECT_DELAYS_MS;

  try {
    ws?.close?.();
  } catch {}

  let attempt = 0;
  while (true) {
    await throwIfAutomationStopped(options);
    attempt++;
    console.log(JSON.stringify({ step: "wsReconnectStart", cycle, reason, attempt }));
    try {
      const reopened = await openSession(gsInfo, gsLoginArg, syncValue, {
        connectStep,
        loginStep,
        debugLabel,
        signal: options.signal,
        stopPath: options.stopPath,
      });
      await throwIfAutomationStopped(options);
      let refreshedSyncValue = reopened.syncValue;
      try {
        refreshedSyncValue = await refreshLandFn(
          reopened.ws,
          reopened.gsToken,
          refreshedSyncValue,
          "cycleRefreshAfterReconnect",
        );
      } catch (refreshErr) {
        rethrowGlobalAutomationError(refreshErr);
        console.log(JSON.stringify({
          step: "cycleRefreshAfterReconnectError",
          cycle,
          message: refreshErr.message,
        }));
      }
      return {
        ws: reopened.ws,
        gsToken: reopened.gsToken,
        syncValue: refreshedSyncValue,
      };
    } catch (err) {
      if (isSessionExpiredError(err) || isUserStoppedError(err)) throw err;
      if (attempt >= reconnectDelaysMs.length) {
        console.log(JSON.stringify({
          step: "wsReconnectExhausted",
          cycle,
          reason,
          attempt,
          message: err.message,
        }));
        throw err;
      }
      const retryDelayMs = getWsReconnectDelayMs(attempt, options);
      console.log(JSON.stringify({
        step: "wsReconnectError",
        cycle,
        reason,
        attempt,
        message: err.message,
        retryInSeconds: Math.ceil(retryDelayMs / 1000),
      }));
      await waitForAutomationDelay(retryDelayMs, {
        ...options,
        waitFn: options.waitFn || wait,
      });
    }
  }
}
