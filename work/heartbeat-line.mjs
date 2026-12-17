// 心跳 + 公会土地两条轻量线：在线心跳节流、公会土地定期扫描与收割。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-6 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：上次心跳时间 / 上次土地扫描时间由调用方通过 state 注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
//
// 这两个状态都是「整体赋值」型，所以用 state.lastXxx 全路径、不解构（第 4 条硬规矩）。

import {
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { getOnlineHeartTickIntervalMs } from "./automation-session-ws.mjs";
import {
  FML_LAND_IFACES,
  getFmlLandHarvestPlan,
  getFmlLandScanIntervalMs,
  shouldScanFmlLand,
  summarizeFmlLandStatus,
} from "./fml-land-state.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { getResourceActionNowMs } from "./garden-action-time.mjs";
import { compactFmlLandRows } from "./garden-land-refresh-line.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import {
  attachTimeAuthorityState,
  createTimeAuthority,
} from "./time-authority.mjs";

export async function refreshOnlineState(ws, gsToken, syncValue, label = "heartTick", options = {}, state) {
  const nowMs = options.nowMs ?? Date.now();
  const intervalMs = getOnlineHeartTickIntervalMs();
  if (!options.force && state.lastOnlineHeartTickAttemptAtMs && nowMs - state.lastOnlineHeartTickAttemptAtMs < intervalMs) {
    return syncValue;
  }

  state.lastOnlineHeartTickAttemptAtMs = nowMs;
  const timeAuthorityNowFn = typeof options.timeAuthorityNowFn === "function"
    ? options.timeAuthorityNowFn
    : Date.now;
  const timeAuthority = createTimeAuthority({
    state: syncValue?.$timeAuthority,
    nowFn: timeAuthorityNowFn,
    maxAgeMs: Object.hasOwn(options, "timeAuthorityMaxAgeMs")
      ? options.timeAuthorityMaxAgeMs
      : intervalMs * 2,
  });
  timeAuthority.beginHeartbeat(timeAuthorityNowFn());
  try {
    const tick = await requestSync(ws, gsToken, "gs.usr.heartTick", {}, `${label} failed`);
    const timeAuthorityState = timeAuthority.recordHeartbeat({
      serverMs: tick.value?.$other?.ms,
      responseAtMs: timeAuthorityNowFn(),
    });
    const merged = tick.value ? mergeLandSync(syncValue, tick.value) : syncValue;
    const next = attachTimeAuthorityState(merged, timeAuthorityState);
    console.log(JSON.stringify({
      step: label,
      iface: "gs.usr.heartTick",
      intervalSeconds: Math.floor(intervalMs / 1000),
      clockSource: timeAuthorityState.clockSource,
      heartbeatDecision: timeAuthorityState.lastAttempt?.decision || null,
      rttMs: timeAuthorityState.lastAttempt?.rttMs ?? null,
      deltaMs: timeAuthorityState.lastAttempt?.deltaMs ?? null,
      rejectionReason: timeAuthorityState.rejectionReason,
      dsName: tick.dsName,
      err: null,
    }));
    return next;
  } catch (err) {
    const timeAuthorityState = timeAuthority.failHeartbeat(err, timeAuthorityNowFn());
    const failedSync = attachTimeAuthorityState(syncValue, timeAuthorityState);
    if (isSessionExpiredError(err) || isWsRequestTimeoutError(err)) {
      err.timeAuthorityState = timeAuthorityState;
      throw err;
    }
    console.log(JSON.stringify({
      step: label,
      iface: "gs.usr.heartTick",
      intervalSeconds: Math.floor(intervalMs / 1000),
      clockSource: timeAuthorityState.clockSource,
      heartbeatDecision: timeAuthorityState.lastAttempt?.decision || null,
      rttMs: timeAuthorityState.lastAttempt?.rttMs ?? null,
      deltaMs: timeAuthorityState.lastAttempt?.deltaMs ?? null,
      rejectionReason: timeAuthorityState.rejectionReason,
      warn: err.message,
    }));
    return failedSync;
  }
}

export async function autoHarvestFmlLand(ws, gsToken, syncValue, cycle, options = {}, state) {
  if (process.env.AUTO_HANDLE_FML_LAND === "0") {
    console.log(JSON.stringify({ step: "fmlLandHarvestSkip", cycle, reason: "disabled" }));
    return { syncValue, scanned: false, actionCount: 0, actions: [], harvestedCount: 0, failedCount: 0 };
  }

  const nowMs = getResourceActionNowMs(syncValue, options);
  const intervalMs = getFmlLandScanIntervalMs();
  const intervalSeconds = Math.floor(intervalMs / 1000);
  const cachedStatus = summarizeFmlLandStatus(syncValue, { nowMs });
  const scanDue = shouldScanFmlLand({ lastScanAtMs: state.lastFmlLandScanAttemptAtMs, nowMs, intervalMs });
  if (!scanDue && cachedStatus.harvestableCount <= 0) {
    const nextScanInSeconds = Math.max(0, Math.ceil((state.lastFmlLandScanAttemptAtMs + intervalMs - nowMs) / 1000));
    console.log(JSON.stringify({
      step: "fmlLandHarvestSkip",
      cycle,
      reason: "scan-interval",
      intervalSeconds,
      nextScanInSeconds,
      harvestableCount: cachedStatus.harvestableCount,
    }));
    return { syncValue, scanned: false, actionCount: 0, actions: [], harvestedCount: 0, failedCount: 0, status: cachedStatus };
  }

  if (!scanDue && cachedStatus.harvestableCount > 0) {
    console.log(JSON.stringify({
      step: "fmlLandScanIntervalBypass",
      cycle,
      reason: "cached-harvestable",
      intervalSeconds,
      harvestableCount: cachedStatus.harvestableCount,
      harvestableLandIds: cachedStatus.harvestableLandIds,
      rows: compactFmlLandRows(cachedStatus),
    }));
  }

  state.lastFmlLandScanAttemptAtMs = nowMs;
  let next = syncValue;
  let enter;
  try {
    enter = await requestSync(ws, gsToken, FML_LAND_IFACES.enter, {}, "Guild fml enter failed");
    next = enter.value ? mergeLandSync(next, enter.value) : next;
  } catch (err) {
    console.log(JSON.stringify({
      step: "fmlLandScanError",
      cycle,
      iface: FML_LAND_IFACES.enter,
      intervalSeconds,
      message: err.message,
    }));
    return { syncValue: next, scanned: true, actionCount: 0, actions: [], harvestedCount: 0, failedCount: 1 };
  }

  const status = summarizeFmlLandStatus(next, { nowMs });
  console.log(JSON.stringify({
    step: "fmlLandScan",
    cycle,
    iface: FML_LAND_IFACES.enter,
    intervalSeconds,
    total: status.total,
    harvestableCount: status.harvestableCount,
    harvestableLandIds: status.harvestableLandIds,
    rows: compactFmlLandRows(status),
    dsName: enter.dsName,
    err: null,
  }));

  const action = getFmlLandHarvestPlan(status);
  if (!action) {
    console.log(JSON.stringify({
      step: "fmlLandHarvestSkip",
      cycle,
      reason: status.exists ? "no-mature-fml-land" : "no-fml-land-state",
      total: status.total,
      harvestableCount: status.harvestableCount,
    }));
    return { syncValue: next, scanned: true, actionCount: 0, actions: [], harvestedCount: 0, failedCount: 0, status };
  }

  try {
    const beforeHarvestSync = next;
    const requestedLandIds = Array.isArray(action.args?.landIds) ? action.args.landIds.map(Number) : [];
    const requestedLandIdSet = new Set(requestedLandIds);
    const harvestTargets = (status.rows || [])
      .filter((row) => requestedLandIdSet.has(Number(row.landId)))
      .map((row) => ({ landId: row.landId, flowerId: row.flowerId ?? null, level: row.lvl ?? null }));
    const targetLandIdSet = new Set(harvestTargets.map((row) => Number(row.landId)));
    for (const landId of requestedLandIds) {
      if (!targetLandIdSet.has(Number(landId))) {
        harvestTargets.push({ landId, flowerId: null, level: null });
      }
    }
    const rsp = await requestSync(ws, gsToken, action.iface, action.args, "Guild fml land harvest failed");
    next = rsp.value ? mergeLandSync(next, rsp.value) : next;
    // 实测记账（只本地累计，不发请求）：公会土地批量收获同样按合并前后快照记录。
    options.loopMeasurements?.recordHarvestAction?.({
      source: "fmlLand",
      iface: action.iface,
      cycle,
      landIds: action.args?.landIds || [],
      targets: harvestTargets,
      beforeSync: beforeHarvestSync,
      afterSync: next,
      observed: Boolean(rsp.value),
    });
    const recorded = {
      ...action,
      outcome: "harvested",
      outcomeText: "已收获公会土地",
      dsName: rsp.dsName,
      err: null,
    };
    console.log(JSON.stringify({
      step: "fmlLandHarvest",
      cycle,
      iface: action.iface,
      landIds: action.args.landIds,
      requestedCount: action.requestedCount,
      harvestedCount: action.requestedCount,
      dsName: rsp.dsName,
      err: null,
    }));
    return {
      syncValue: next,
      scanned: true,
      actionCount: 1,
      actions: [recorded],
      harvestedCount: action.requestedCount,
      failedCount: 0,
      status: summarizeFmlLandStatus(next, { nowMs }),
    };
  } catch (err) {
    const failed = {
      ...action,
      outcome: "failed",
      outcomeText: "公会土地收获失败",
      error: err.message,
    };
    console.log(JSON.stringify({
      step: "fmlLandHarvestError",
      cycle,
      iface: action.iface,
      landIds: action.args.landIds,
      requestedCount: action.requestedCount,
      message: err.message,
    }));
    return {
      syncValue: next,
      scanned: true,
      actionCount: 0,
      actions: [failed],
      harvestedCount: 0,
      failedCount: 1,
      status,
    };
  }
}
