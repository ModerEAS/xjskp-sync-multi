// 日常循环实测记账：运行时适配（挂到 automationState.loopMeasurements，生命周期随状态宿主）。
//
// 职责：把纯口径模块（loop-measurements）与落盘模块（loop-measurements-store）接起来，
// 提供 observe / recordHarvestAction / beginRound / finishRound / getStatusView。
// 全部方法本地执行、不发请求；内部捕获异常并记录 lastError，绝不让统计失败打断循环。

import path from "node:path";

import {
  LOOP_MEASUREMENTS_LIMITS,
  appendLoopRound,
  buildLoopMeasurementsStatusView,
  buildRoundRecord,
  captureResourceSnapshot,
  createEmptyLoopMeasurements,
  observeLoopSnapshot,
  recordHarvestMeasurement,
} from "./loop-measurements.mjs";
import {
  loadLoopMeasurements,
  resolveLoopMeasurementsStatePath,
  saveLoopMeasurements,
} from "./loop-measurements-store.mjs";

function finiteNow(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : Date.now();
}

function storageKind(statePath) {
  if (!statePath) return "unconfigured";
  const parent = path.basename(path.dirname(statePath));
  if (parent === "loop-measurements") return "runtime-system";
  return "status-dir";
}

function createLoopMeasurementsRuntime({ env, statePath, nowMs, fileSystem, limits }) {
  const resolvedPath = statePath ? path.resolve(String(statePath)) : resolveLoopMeasurementsStatePath({ env });
  const loaded = loadLoopMeasurements({ statePath: resolvedPath, nowMs, fileSystem });
  const runtime = {
    statePath: resolvedPath,
    stats: loaded.stats || createEmptyLoopMeasurements({ nowMs }),
    limits: { ...LOOP_MEASUREMENTS_LIMITS, ...(limits || {}) },
    persistenceStatus: loaded.status,
    persistenceError: loaded.error || null,
    loadedAtMs: nowMs,
    lastSaveAtMs: 0,
    lastSaveError: null,
    currentRound: null,
    lastError: null,
    _fileSystem: fileSystem,
  };

  runtime.persist = (atMs = Date.now()) => {
    if (!runtime.statePath) {
      runtime.persistenceStatus = "unconfigured";
      return { ok: false, statePath: null, error: "state-path-unconfigured" };
    }
    const at = finiteNow(atMs);
    const result = saveLoopMeasurements({
      statePath: runtime.statePath,
      stats: runtime.stats,
      nowMs: at,
      fileSystem: runtime._fileSystem,
    });
    if (result.ok) {
      runtime.persistenceStatus = "saved";
      runtime.persistenceError = null;
      runtime.lastSaveAtMs = at;
      runtime.lastSaveError = null;
    } else {
      runtime.persistenceStatus = "save-failed";
      runtime.persistenceError = result.error || "save-failed";
      runtime.lastSaveError = runtime.persistenceError;
    }
    return result;
  };

  runtime.observe = (syncValue, meta = {}) => {
    try {
      const at = finiteNow(meta.nowMs);
      const snapshot = captureResourceSnapshot(syncValue, { nowMs: at });
      const result = observeLoopSnapshot(runtime.stats, snapshot, {
        ...meta,
        nowMs: at,
        limits: runtime.limits,
      });
      if (result.changed) runtime.persist(at);
      return result;
    } catch (err) {
      runtime.lastError = String(err?.message || err);
      return { cardGains: [], dayKey: null, newDay: false, changed: false, error: runtime.lastError };
    }
  };

  runtime.recordHarvestAction = (input = {}) => {
    try {
      const at = finiteNow(input.nowMs);
      const record = recordHarvestMeasurement(
        runtime.stats,
        { ...input, nowMs: at },
        { limits: runtime.limits },
      );
      runtime.persist(at);
      return record;
    } catch (err) {
      runtime.lastError = String(err?.message || err);
      return null;
    }
  };

  runtime.beginRound = (syncValue, meta = {}) => {
    try {
      const at = finiteNow(meta.nowMs);
      const snapshot = captureResourceSnapshot(syncValue, { nowMs: at });
      runtime.currentRound = {
        cycle: meta.cycle ?? null,
        startedAtMs: at,
        start: snapshot,
      };
      const observed = observeLoopSnapshot(runtime.stats, snapshot, {
        nowMs: at,
        cycle: meta.cycle ?? null,
        source: "round-start",
        limits: runtime.limits,
      });
      if (observed.changed) runtime.persist(at);
      return runtime.currentRound;
    } catch (err) {
      runtime.lastError = String(err?.message || err);
      return null;
    }
  };

  runtime.finishRound = (syncValue, meta = {}) => {
    try {
      const at = finiteNow(meta.nowMs);
      const snapshot = captureResourceSnapshot(syncValue, { nowMs: at });
      const current = runtime.currentRound;
      const start = current?.start || snapshot;
      const startedAtMs = current?.startedAtMs ?? at;
      const round = buildRoundRecord({
        start,
        end: snapshot,
        cycle: meta.cycle ?? current?.cycle ?? null,
        startedAtMs,
        endedAtMs: at,
        levelRows: meta.levelRows ?? null,
      });
      observeLoopSnapshot(runtime.stats, snapshot, {
        nowMs: at,
        cycle: round.cycle,
        source: "round-end",
        limits: runtime.limits,
      });
      appendLoopRound(runtime.stats, round, { limits: runtime.limits });
      runtime.currentRound = null;
      runtime.persist(at);
      return round;
    } catch (err) {
      runtime.lastError = String(err?.message || err);
      return null;
    }
  };

  runtime.getStatusView = () => {
    try {
      return buildLoopMeasurementsStatusView(runtime.stats, {
        limits: runtime.limits,
        storage: {
          status: runtime.persistenceStatus,
          file: runtime.statePath ? path.basename(runtime.statePath) : null,
          kind: storageKind(runtime.statePath),
        },
      });
    } catch (err) {
      runtime.lastError = String(err?.message || err);
      return buildLoopMeasurementsStatusView(null, {
        limits: runtime.limits,
        storage: {
          status: "view-error",
          file: runtime.statePath ? path.basename(runtime.statePath) : null,
          kind: storageKind(runtime.statePath),
        },
      });
    }
  };

  return runtime;
}

/**
 * 取或创建状态宿主上的运行时。路径变化时自动重载；同一路径复用同一份内存累计。
 * 注意：automationState 可为普通对象（测试用）；不会创建模块级单例。
 */
export function getOrCreateLoopMeasurementsRuntime(automationState, options = {}) {
  const env = options.env || process.env;
  const nowMs = finiteNow(options.nowMs);
  const explicitPath = options.statePath !== undefined && options.statePath !== null
    ? path.resolve(String(options.statePath))
    : null;
  const resolvedPath = explicitPath || resolveLoopMeasurementsStatePath({ env });
  const existing = automationState?.loopMeasurements || null;
  if (existing && existing.statePath === resolvedPath) {
    return existing;
  }
  const runtime = createLoopMeasurementsRuntime({
    env,
    statePath: manifestExplicitPath(options),
    nowMs,
    fileSystem: options.fileSystem,
    limits: options.limits,
  });
  if (automationState && typeof automationState === "object") {
    automationState.loopMeasurements = runtime;
  }
  return runtime;
}

function manifestExplicitPath(options) {
  if (options.statePath === undefined || options.statePath === null) return null;
  return String(options.statePath);
}