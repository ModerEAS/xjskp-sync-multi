// 日常循环实测记账：状态文件路径解析、原子读写与降级。
//
// 落盘位置（详见 docs/specs/2026-12-17-loop-stats/plan.md）：
//   1. 显式 LOOP_MEASUREMENTS_STATE_PATH 或 options.statePath；
//   2. PROFILE_SETTINGS_PATH 上两级推 runtimeDir → runtime/system/loop-measurements/<profileId>.json（正式循环）；
//   3. STATUS_DOC_DIR → <状态目录>/loop-measurements.json（测试/无 settings 时隔离在临时目录）；
//   4. STATUS_JSON_PATH 所在目录 → loop-measurements.json；
//   5. 都没有 → null（仅内存累计，不写盘）。
// 约定：读/写失败不抛到主流程；损坏文件降级为 missing/invalid，由调用方新开统计。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  LOOP_MEASUREMENTS_KIND,
  createEmptyLoopMeasurements,
  normalizeLoopMeasurements,
} from "./loop-measurements.mjs";

function nonEmptyString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function safeProfileSegment(value) {
  const raw = String(value ?? "").trim();
  const cleaned = raw.replace(/[^A-Za-z0-9._-]/g, "_");
  if (!cleaned || cleaned === "." || cleaned === "..") return "default";
  return cleaned;
}

/** 解析统计文件路径；未配置任何路径时返回 null（只内存累计）。 */
export function resolveLoopMeasurementsStatePath({ env = process.env, statePath = null } = {}) {
  if (nonEmptyString(statePath)) return path.resolve(String(statePath));
  const envObj = env || {};
  const explicit = nonEmptyString(envObj.LOOP_MEASUREMENTS_STATE_PATH);
  if (explicit) return path.resolve(explicit);
  const profileId = safeProfileSegment(envObj.PROFILE_ID || "default");
  const settingsPath = nonEmptyString(envObj.PROFILE_SETTINGS_PATH);
  if (settingsPath) {
    const runtimeDir = path.dirname(path.dirname(path.resolve(settingsPath)));
    return path.join(runtimeDir, "system", "loop-measurements", `${profileId}.json`);
  }
  const statusDocDir = nonEmptyString(envObj.STATUS_DOC_DIR);
  if (statusDocDir) return path.join(path.resolve(statusDocDir), "loop-measurements.json");
  const statusJsonPath = nonEmptyString(envObj.STATUS_JSON_PATH);
  if (statusJsonPath) return path.join(path.dirname(path.resolve(statusJsonPath)), "loop-measurements.json");
  return null;
}

/** 读状态文件；不抛错。status: loaded | missing | invalid | unconfigured。 */
export function loadLoopMeasurements({ statePath = null, nowMs = Date.now(), fileSystem = fs } = {}) {
  if (!nonEmptyString(statePath)) {
    return { statePath: null, status: "unconfigured", stats: null, error: null, loadedAtMs: nowMs };
  }
  const resolved = path.resolve(String(statePath));
  let rawText;
  try {
    rawText = fileSystem.readFileSync(resolved, "utf8");
  } catch (err) {
    if (err?.code === "ENOENT") {
      return { statePath: resolved, status: "missing", stats: null, error: null, loadedAtMs: nowMs };
    }
    return {
      statePath: resolved,
      status: "invalid",
      stats: null,
      error: String(err?.message || err),
      loadedAtMs: nowMs,
    };
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      statePath: resolved,
      status: "invalid",
      stats: null,
      error: `invalid-json: ${String(err?.message || err)}`,
      loadedAtMs: nowMs,
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { statePath: resolved, status: "invalid", stats: null, error: "invalid-root", loadedAtMs: nowMs };
  }
  if (parsed.kind != null && parsed.kind !== LOOP_MEASUREMENTS_KIND) {
    return { statePath: resolved, status: "invalid", stats: null, error: "unexpected-kind", loadedAtMs: nowMs };
  }
  try {
    return {
      statePath: resolved,
      status: "loaded",
      stats: normalizeLoopMeasurements(parsed, { nowMs }),
      error: null,
      loadedAtMs: nowMs,
    };
  } catch (err) {
    return {
      statePath: resolved,
      status: "invalid",
      stats: null,
      error: String(err?.message || err),
      loadedAtMs: nowMs,
    };
  }
}

function atomicWriteJson(fileSystem, filePath, value, nowMs) {
  const tempPath = `${filePath}.${process.pid}.${nowMs}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fileSystem.mkdirSync(path.dirname(filePath), { recursive: true });
  try {
    fileSystem.writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    fileSystem.renameSync(tempPath, filePath);
  } finally {
    try {
      fileSystem.rmSync(tempPath, { force: true });
    } catch {}
  }
}

/** 原子写状态文件（临时文件 + rename）；不抛错，返回 { ok, statePath, bytes?, error? }。 */
export function saveLoopMeasurements({ statePath = null, stats, nowMs = Date.now(), fileSystem = fs } = {}) {
  if (!nonEmptyString(statePath)) {
    return { ok: false, statePath: null, error: "state-path-unconfigured" };
  }
  const resolved = path.resolve(String(statePath));
  try {
    const value = stats && typeof stats === "object"
      ? stats
      : createEmptyLoopMeasurements({ nowMs });
    atomicWriteJson(fileSystem, resolved, value, nowMs);
    return { ok: true, statePath: resolved, bytes: Buffer.byteLength(JSON.stringify(value)) };
  } catch (err) {
    return { ok: false, statePath: resolved, error: String(err?.message || err) };
  }
}