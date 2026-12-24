// AUTO_ONLY=roadgrow 单次探针门的纯判定、两阶段 pending 状态与唯一允许的领取动作。
//
// 依据：docs/specs/2026-12-23-resource-maximization/roadgrow-recon.md §2/§3/§6，
// 以及 lead 2026-12-24 的最新口径（比 recon §6.3 更保守）：
//   - 默认关；只有 AUTO_ONLY=roadgrow + ACTION=auto-loop + MAX_CYCLES=1 才由主入口路由到这里。
//   - 只读登录回包（syncValue.roadGrow / $roadGrow）的 progress / recvMap；不另发查账请求。
//   - 只有 progress[1000] >= 1 且 recvMap[10000001] 非真，才允许至多一次
//     gs.roadGrow.recv { id: 10000001 }。
//   - 账本/进度缺失、源冲突、类型未知一律零请求结束。
//   - 发送前把 pending 写入 runtime/system/roadgrow-gate/<profileId>.json；
//     已有 probe 记录（成功 / 失败 / 结果未知 / 崩溃残留）时绝不复用、绝不重发。
//   - 不遍历其它 ID、不调用 gs.roadGrow.recvBox 或任何其它业务接口。
//   - 本模块没有模块级可变状态。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

export const ROADGROW_ONLY_IFACE = "gs.roadGrow.recv";
export const ROADGROW_ONLY_TARGET_ID = 10000001;
export const ROADGROW_ONLY_PROGRESS_BUCKET = 1000;
export const ROADGROW_ONLY_PROGRESS_MIN = 1;
export const ROADGROW_ONLY_STATE_VERSION = 1;
export const ROADGROW_ONLY_STATE_DIR_NAME = "roadgrow-gate";
export const ROADGROW_ONLY_STATE_DIR = `runtime/system/${ROADGROW_ONLY_STATE_DIR_NAME}`;

export const ROADGROW_ONLY_PROBE_PHASES = Object.freeze({
  PREPARED: "prepared",
  IN_FLIGHT: "in-flight",
  CONFIRMED: "confirmed",
  REJECTED: "rejected",
  DELIVERY_UNKNOWN: "delivery-unknown",
});

const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 状态文件路径：优先显式 statePath，其次由 PROFILE_SETTINGS_PATH 推导 runtime/system/roadgrow-gate。 */
export function resolveRoadGrowOnlyStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid roadgrow probe profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(
    runtimeDir,
    "system",
    ROADGROW_ONLY_STATE_DIR_NAME,
    `${normalizedProfileId}.json`,
  );
}

export function createEmptyRoadGrowOnlyState(profileId = null) {
  return {
    version: ROADGROW_ONLY_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    // 单次探测预算：非 null 表示已经尝试过（或正在尝试）；绝不因成功/失败/未知而复用。
    probe: null,
    // 只记录最近一次不上发请求的观察（preflight-blocked / ledger-observed / already-claimed）。
    lastObservation: null,
    updatedAt: null,
  };
}

// 从 sync 对象中取唯一的 roadGrow 对象；两个别名同时存在且不一致 => 冲突（fail-closed）。
export function readRoadGrowObject(syncValue) {
  if (!isPlainObject(syncValue)) return { status: "sync-invalid" };
  const keys = ["roadGrow", "$roadGrow"].filter((key) => syncValue[key] != null);
  if (keys.length === 0) return { status: "missing" };
  const values = keys.map((key) => syncValue[key]);
  if (values.some((value) => !isPlainObject(value))) return { status: "invalid" };
  if (values.length > 1 && !isDeepStrictEqual(values[0], values[1])) {
    return { status: "conflict" };
  }
  return { status: "ok", roadGrow: values[0] };
}

/**
 * 纯判定：能否对 10000001 发唯一一次 gs.roadGrow.recv。
 * 只有 action=recv（phase=eligible）才允许发请求；其余全部是零请求。
 * 返回内容只含字段名/计数/布尔，便于脱敏日志。
 */
export function planRoadGrowOnlyProbe(syncValue) {
  const decision = {
    action: "none",
    phase: "preflight-blocked",
    reasons: [],
    roadGrowPresent: false,
    progressBucketKnown: false,
    progressBucketValue: null,
    progressReached: false,
    recvMapKnown: false,
    recvMapKeyCount: null,
    targetClaimed: null,
  };

  const found = readRoadGrowObject(syncValue);
  if (found.status === "sync-invalid") {
    decision.reasons.push("sync-not-object");
    return decision;
  }
  if (found.status === "missing") {
    decision.reasons.push("roadgrow-missing");
    return decision;
  }
  if (found.status === "invalid") {
    decision.reasons.push("roadgrow-invalid");
    return decision;
  }
  if (found.status === "conflict") {
    decision.reasons.push("roadgrow-conflict");
    return decision;
  }
  decision.roadGrowPresent = true;
  const roadGrow = found.roadGrow;

  const recvMap = roadGrow.recvMap;
  if (recvMap == null) {
    decision.reasons.push("ledger-missing");
  } else if (!isPlainObject(recvMap)) {
    decision.reasons.push("ledger-invalid");
  } else {
    decision.recvMapKnown = true;
    decision.recvMapKeyCount = Object.keys(recvMap).length;
    decision.targetClaimed = Boolean(recvMap[ROADGROW_ONLY_TARGET_ID]);
  }

  const progress = roadGrow.progress;
  if (progress == null) {
    decision.reasons.push("progress-missing");
  } else if (!isPlainObject(progress)) {
    decision.reasons.push("progress-invalid");
  } else {
    const bucket = progress[ROADGROW_ONLY_PROGRESS_BUCKET];
    if (typeof bucket === "number" && Number.isFinite(bucket)) {
      decision.progressBucketKnown = true;
      decision.progressBucketValue = bucket;
      decision.progressReached = bucket >= ROADGROW_ONLY_PROGRESS_MIN;
    } else {
      decision.reasons.push("progress-bucket-unknown");
    }
  }

  if (decision.progressBucketKnown && !decision.progressReached) {
    decision.reasons.push("progress-below-threshold");
  }
  if (!decision.progressReached || !decision.recvMapKnown) return decision;

  if (decision.targetClaimed) {
    decision.phase = "already-claimed";
    decision.reasons.push("target-already-claimed");
    return decision;
  }

  decision.action = "recv";
  decision.phase = "eligible";
  return decision;
}

// 回包只提取脱敏摘要：是否成功、recvMap 键数、10000001 是否已真、progress[1000] 是否数值。
export function summarizeRoadGrowRecvResponse(response) {
  if (response && response.errMsg) {
    return { rejected: true, roadGrowPresent: false, recvMapKeyCount: null, targetClaimed: null, progressBucketValue: null };
  }
  let value = response?.value;
  if (!isPlainObject(value)) {
    value = isPlainObject(response) && !Object.hasOwn(response, "value") ? response : null;
  }
  const found = readRoadGrowObject(value);
  if (found.status !== "ok") {
    return { rejected: false, roadGrowPresent: false, recvMapKeyCount: null, targetClaimed: null, progressBucketValue: null };
  }
  const roadGrow = found.roadGrow;
  const recvMap = isPlainObject(roadGrow.recvMap) ? roadGrow.recvMap : null;
  const progress = isPlainObject(roadGrow.progress) ? roadGrow.progress : null;
  const bucket = progress ? progress[ROADGROW_ONLY_PROGRESS_BUCKET] : null;
  return {
    rejected: false,
    roadGrowPresent: true,
    recvMapKeyCount: recvMap ? Object.keys(recvMap).length : null,
    targetClaimed: recvMap ? Boolean(recvMap[ROADGROW_ONLY_TARGET_ID]) : null,
    progressBucketValue: typeof bucket === "number" && Number.isFinite(bucket) ? bucket : null,
  };
}

// 原子写：先写临时文件并 fsync，再 rename 到最终路径。写失败就直接抛出，由调用方阻止发送。
function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  let fd = null;
  try {
    fd = fs.openSync(temporaryPath, "w");
    fs.writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    try { fs.fsyncSync(fd); } catch {}
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(temporaryPath, filePath);
  } finally {
    if (fd != null) {
      try { fs.closeSync(fd); } catch {}
    }
    try { fs.rmSync(temporaryPath, { force: true }); } catch {}
  }
}

/** 读取状态：不存在 → ok + exists=false；损坏/版本不对 → ok=false（调用方必须据此零请求）。 */
export function readRoadGrowOnlyState(statePath) {
  if (!statePath) return { ok: false, exists: false, state: null, error: "state-path-unavailable" };
  let text;
  try {
    text = fs.readFileSync(statePath, "utf8");
  } catch (err) {
    if (err?.code === "ENOENT") return { ok: true, exists: false, state: null, error: null };
    return { ok: false, exists: false, state: null, error: "state-read-failed" };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, exists: true, state: null, error: "state-json-invalid" };
  }
  if (!isPlainObject(parsed) || parsed.version !== ROADGROW_ONLY_STATE_VERSION) {
    return { ok: false, exists: true, state: null, error: "state-version-unsupported" };
  }
  if (parsed.probe != null && !isPlainObject(parsed.probe)) {
    return { ok: false, exists: true, state: null, error: "state-probe-invalid" };
  }
  return { ok: true, exists: true, state: parsed, error: null };
}

// 业务失败只记错误类别和数字/短码，不把原始消息写进状态或日志。
function summarizeProbeError(err) {
  const category = err?.automationClassification?.category;
  const payload = err?.errMsg && typeof err.errMsg === "object" ? err.errMsg : null;
  const rawCode = payload?.code ?? err?.code ?? null;
  const code = rawCode == null ? null : String(rawCode).replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 40) || null;
  return {
    category: typeof category === "string" && category
      ? category
      : (err?.errMsg ? "business-rejected" : "transport-or-unknown"),
    code,
  };
}

export function writeRoadGrowObservation(statePath, profileId, observation, log) {
  if (!statePath) return false;
  try {
    const loaded = readRoadGrowOnlyState(statePath);
    if (!loaded.ok) return false;
    const state = loaded.exists ? loaded.state : createEmptyRoadGrowOnlyState(profileId);
    state.lastObservation = observation;
    state.updatedAt = observation.at;
    atomicWriteJson(statePath, state);
    return true;
  } catch {
    log?.({ step: "roadGrowOnlyProbeStateWarn", warn: "observation-write-failed" });
    return false;
  }
}

function baseLogEntry(decision) {
  return {
    step: "roadGrowOnlyProbe",
    autoOnly: "roadgrow",
    reasons: [...decision.reasons],
    roadGrowPresent: decision.roadGrowPresent,
    progressBucketKnown: decision.progressBucketKnown,
    progressBucketValue: decision.progressBucketValue,
    progressReached: decision.progressReached,
    recvMapKnown: decision.recvMapKnown,
    recvMapKeyCount: decision.recvMapKeyCount,
    targetClaimed: decision.targetClaimed,
    requestAttempted: false,
  };
}

/**
 * 一次探针入口：先纯判定；仅 eligible 时读状态、写 pending、发唯一一次请求。
 * request(iface, args, message) 应返回 { value }（原 requestSync 的清洗回包）。
 * 任何失败/未知都会把 probe 留在终态（rejected / delivery-unknown），后续运行看到 probe 即零请求。
 */
export async function runRoadGrowOnlyProbe({
  syncValue,
  request,
  statePath = null,
  profileId = null,
  nowMs = Date.now(),
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const at = new Date(nowMs).toISOString();
  const decision = planRoadGrowOnlyProbe(syncValue);
  const base = baseLogEntry(decision);

  if (decision.action !== "recv") {
    writeRoadGrowObservation(statePath, profileId, { phase: decision.phase, reasons: decision.reasons, at }, log);
    const entry = { ...base, phase: decision.phase, attemptPhase: null };
    log(entry);
    return entry;
  }

  if (!statePath) {
    const entry = {
      ...base,
      phase: "preflight-blocked",
      reasons: [...decision.reasons, "state-path-unavailable"],
      attemptPhase: null,
    };
    log(entry);
    return entry;
  }

  const loaded = readRoadGrowOnlyState(statePath);
  if (!loaded.ok) {
    const entry = {
      ...base,
      phase: "state-blocked",
      reasons: [...decision.reasons, loaded.error || "state-invalid"],
      attemptPhase: null,
    };
    log(entry);
    return entry;
  }
  if (loaded.state?.probe) {
    const attemptPhase = typeof loaded.state.probe.phase === "string" ? loaded.state.probe.phase : null;
    const entry = {
      ...base,
      phase: "state-blocked",
      reasons: [...decision.reasons, "prior-probe-attempt"],
      attemptPhase,
    };
    log(entry);
    return entry;
  }

  const state = loaded.exists ? loaded.state : createEmptyRoadGrowOnlyState(profileId);
  const probeId = `roadgrow-${nowMs}-${crypto.randomBytes(6).toString("hex")}`;
  const preparedProbe = {
    probeId,
    phase: ROADGROW_ONLY_PROBE_PHASES.PREPARED,
    iface: ROADGROW_ONLY_IFACE,
    args: { id: ROADGROW_ONLY_TARGET_ID },
    budget: 1,
    createdAt: at,
    updatedAt: at,
  };
  state.probe = preparedProbe;
  state.lastObservation = { phase: decision.phase, reasons: decision.reasons, at };
  state.updatedAt = at;
  try {
    atomicWriteJson(statePath, state);
  } catch {
    const entry = {
      ...base,
      phase: "state-write-failed",
      reasons: [...decision.reasons, "pending-write-failed"],
      attemptPhase: null,
    };
    log(entry);
    return entry;
  }

  state.probe = { ...preparedProbe, phase: ROADGROW_ONLY_PROBE_PHASES.IN_FLIGHT, updatedAt: at };
  try {
    atomicWriteJson(statePath, state);
  } catch {
    const entry = {
      ...base,
      phase: "state-write-failed",
      reasons: [...decision.reasons, "in-flight-write-failed"],
      attemptPhase: ROADGROW_ONLY_PROBE_PHASES.PREPARED,
    };
    log(entry);
    return entry;
  }

  log({ ...base, phase: "in-flight", attemptPhase: ROADGROW_ONLY_PROBE_PHASES.IN_FLIGHT, probeId });

  const finalize = (phase, extra = {}, logExtra = {}) => {
    state.probe = { ...state.probe, ...extra, phase, updatedAt: at };
    state.updatedAt = at;
    try {
      atomicWriteJson(statePath, state);
    } catch {
      log({ step: "roadGrowOnlyProbeStateWarn", warn: "final-state-write-failed", attemptPhase: phase });
    }
    const entry = { ...base, ...logExtra, phase, attemptPhase: phase, requestAttempted: true, probeId };
    log(entry);
    return entry;
  };

  try {
    const response = await request(
      ROADGROW_ONLY_IFACE,
      { id: ROADGROW_ONLY_TARGET_ID },
      "RoadGrow receive failed",
    );
    const summary = summarizeRoadGrowRecvResponse(response);
    const logExtra = {
      responseRoadGrowPresent: summary.roadGrowPresent,
      responseRecvMapKeyCount: summary.recvMapKeyCount,
      responseTargetClaimed: summary.targetClaimed,
      responseProgressBucketValue: summary.progressBucketValue,
    };
    if (summary.rejected) {
      return finalize(
        ROADGROW_ONLY_PROBE_PHASES.REJECTED,
        { errorCategory: "business-rejected" },
        logExtra,
      );
    }
    if (summary.targetClaimed === true) {
      return finalize(
        ROADGROW_ONLY_PROBE_PHASES.CONFIRMED,
        {
          recvMapKeyCount: summary.recvMapKeyCount,
          targetClaimed: true,
          progressBucketValue: summary.progressBucketValue,
        },
        logExtra,
      );
    }
    // 有回包但无法证实 10000001 已领：按结果未知处理，绝不重发。
    return finalize(
      ROADGROW_ONLY_PROBE_PHASES.DELIVERY_UNKNOWN,
      {
        recvMapKeyCount: summary.recvMapKeyCount,
        targetClaimed: summary.targetClaimed,
        progressBucketValue: summary.progressBucketValue,
        responseSummaryUnconfirmed: true,
      },
      logExtra,
    );
  } catch (err) {
    const info = summarizeProbeError(err);
    const phase = info.category === "business-rejected"
      ? ROADGROW_ONLY_PROBE_PHASES.REJECTED
      : ROADGROW_ONLY_PROBE_PHASES.DELIVERY_UNKNOWN;
    return finalize(phase, { errorCategory: info.category, errorCode: info.code }, { errorCategory: info.category, errorCode: info.code });
  }
}
