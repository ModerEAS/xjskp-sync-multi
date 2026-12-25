// AUTO_ONLY=roadgrow-box60：成长之路 60 分宝箱（idx=2，1008×1 VIP 卡）单次领取隔离门。
//
// 依据：docs/specs/2026-12-23-resource-maximization/roadgrow-recon.md §2.4/§3、
// roadgrow-vip-box-progress.md（已验证的 idx1/25 分门）与 lead 2026-12-24 扫描结果
// （score=34、gradeRecord=[0,1]、20 个达标未领候选；60 分档仍可达）。
// 约束：
//   - 只有 AUTO_ONLY=roadgrow-box60 + ACTION=auto-loop + MAX_CYCLES=1 才由主入口路由到这里。
//   - 只读登录回包 roadGrow 的 score / gradeRecord（及可选的 gradeThresholds / gradeReward 对照），
//     阈值/奖励来自当前激活 c_task_roadGrow 的 $grade / $gradeReward。
//   - 严格确认 score>=60、gradeRecord 明确是数字数组且不含 2、idx2 门槛=60、奖励=[1008,1]
//     后才允许恰好一次 gs.roadGrow.recvBox { idx: 2 }；任何未知/缺失/冲突/不达标/已领都零请求。
//   - 发送前把 pending 原子写入独立状态文件
//     runtime/system/roadgrow-gate/<profileId>.box60.json（不改 <profileId>.json 与 .box.json）。
//   - 已有 probe（成功/失败/结果未知/崩溃残留）时永不复用、绝不重发。
//   - 只调用 gs.roadGrow.recvBox {idx:2}；不调用 gs.roadGrow.recv、其它 idx 或其它接口。
//   - 本模块没有模块级可变状态。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  ROADGROW_ONLY_STATE_DIR_NAME,
  readRoadGrowObject,
} from "./roadgrow-only-gate.mjs";
import { loadRoadGrowScanConfig } from "./roadgrow-scan.mjs";
import { evaluateVipFlowerTimingGate } from "./vip-flower-timing.mjs";

export const ROADGROW_BOX60_IFACE = "gs.roadGrow.recvBox";
export const ROADGROW_BOX60_TARGET_INDEX = 2;
export const ROADGROW_BOX60_TARGET_THRESHOLD = 60;
export const ROADGROW_BOX60_TARGET_ITEM_ID = 1008;
export const ROADGROW_BOX60_TARGET_ITEM_COUNT = 1;
export const ROADGROW_BOX60_STATE_VERSION = 1;
export const ROADGROW_BOX60_STATE_FILE_SUFFIX = ".box60.json";

export const ROADGROW_BOX60_PHASES = Object.freeze({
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

/** 独立状态文件：同目录 runtime/system/roadgrow-gate/<profileId>.box60.json。 */
export function resolveRoadGrowBox60StatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid roadgrow box probe profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(
    runtimeDir,
    "system",
    ROADGROW_ONLY_STATE_DIR_NAME,
    `${normalizedProfileId}${ROADGROW_BOX60_STATE_FILE_SUFFIX}`,
  );
}

export function createEmptyRoadGrowBox60State(profileId = null) {
  return {
    version: ROADGROW_BOX60_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    // 单次领取预算：非 null 表示已尝试（或正在尝试）；成功/失败/未知都不复用。
    probe: null,
    // 只记录最近一次不上发请求的观察（blocked / already-claimed）。
    lastObservation: null,
    updatedAt: null,
  };
}

/** 读取 box 状态：不存在 → ok + exists=false；损坏/版本不对 → ok=false（调用方零请求）。 */
export function readRoadGrowBox60State(statePath) {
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
  if (!isPlainObject(parsed) || parsed.version !== ROADGROW_BOX60_STATE_VERSION) {
    return { ok: false, exists: true, state: null, error: "state-version-unsupported" };
  }
  if (parsed.probe != null && !isPlainObject(parsed.probe)) {
    return { ok: false, exists: true, state: null, error: "state-probe-invalid" };
  }
  return { ok: true, exists: true, state: parsed, error: null };
}

// 原子写：先写临时文件并 fsync，再 rename。写失败直接抛出，由调用方阻止发送。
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

export function writeRoadGrowBox60Observation(statePath, profileId, observation, log) {
  if (!statePath) return false;
  try {
    const loaded = readRoadGrowBox60State(statePath);
    if (!loaded.ok) return false;
    const state = loaded.exists ? loaded.state : createEmptyRoadGrowBox60State(profileId);
    state.lastObservation = observation;
    state.updatedAt = observation.at;
    atomicWriteJson(statePath, state);
    return true;
  } catch {
    log?.({ step: "roadGrowBox60StateWarn", warn: "observation-write-failed" });
    return false;
  }
}

const ROADGROW_STATUS_REASONS = Object.freeze({
  "sync-invalid": "sync-not-object",
  missing: "roadgrow-missing",
  invalid: "roadgrow-invalid",
  conflict: "roadgrow-conflict",
});

/**
 * 纯判定：能否对 idx=2 发唯一一次 gs.roadGrow.recvBox。
 * 只有 action=recvBox（phase=eligible）才允许发请求；其余全部是零请求。
 */
function resolvePlanNowMs(nowMsOrOptions) {
  if (nowMsOrOptions === undefined) return Date.now();
  if (typeof nowMsOrOptions === "number") return nowMsOrOptions;
  if (nowMsOrOptions && typeof nowMsOrOptions === "object" && !Array.isArray(nowMsOrOptions)) {
    return nowMsOrOptions.nowMs;
  }
  return NaN;
}

export function planRoadGrowBox60Claim(syncValue, config, nowMsOrOptions = undefined) {
  const nowMs = resolvePlanNowMs(nowMsOrOptions);
  const decision = {
    action: "none",
    phase: "preflight-blocked",
    reasons: [],
    score: null,
    scoreKnown: false,
    gradeRecordKnown: false,
    targetClaimed: null,
    threshold: null,
    rewardItemId: null,
    rewardCount: null,
    configKnown: Boolean(config && config.available === true),
    vipTiming: null,
  };

  const thresholds = Array.isArray(config?.gradeThresholds) ? config.gradeThresholds : [];
  const rewards = Array.isArray(config?.gradeRewards) ? config.gradeRewards : [];
  if (!decision.configKnown) decision.reasons.push("box-config-unavailable");
  decision.threshold = thresholds[ROADGROW_BOX60_TARGET_INDEX] ?? null;
  const reward = rewards[ROADGROW_BOX60_TARGET_INDEX];
  if (Array.isArray(reward)) {
    decision.rewardItemId = reward[0] ?? null;
    decision.rewardCount = reward[1] ?? null;
  }
  if (decision.configKnown) {
    if (decision.threshold !== ROADGROW_BOX60_TARGET_THRESHOLD) {
      decision.reasons.push("box-threshold-mismatch");
    }
    if (!(Array.isArray(reward)
      && reward[0] === ROADGROW_BOX60_TARGET_ITEM_ID
      && reward[1] === ROADGROW_BOX60_TARGET_ITEM_COUNT)) {
      decision.reasons.push("box-reward-mismatch");
    }
  }

  const found = readRoadGrowObject(syncValue);
  if (found.status !== "ok") {
    decision.reasons.push(ROADGROW_STATUS_REASONS[found.status] || "roadgrow-invalid");
    return decision;
  }
  const roadGrow = found.roadGrow;

  // 严格：score 必须明确是有限 number（缺失不能按 0 处理）。
  if (typeof roadGrow.score === "number" && Number.isFinite(roadGrow.score)) {
    decision.score = roadGrow.score;
    decision.scoreKnown = true;
  } else {
    decision.reasons.push("score-unknown");
  }

  // 严格：gradeRecord 必须明确是数字数组；缺失不能按 [] 猜成未领。
  if (Array.isArray(roadGrow.gradeRecord)
    && roadGrow.gradeRecord.every((value) => typeof value === "number" && Number.isFinite(value))) {
    decision.gradeRecordKnown = true;
    decision.targetClaimed = roadGrow.gradeRecord.includes(ROADGROW_BOX60_TARGET_INDEX);
  } else {
    decision.reasons.push("grade-record-unknown");
  }

  // 若登录 roadGrow 自身也携带门槛/奖励字段，必须与预期一致（不要求它必须存在）。
  if (roadGrow.gradeThresholds != null) {
    if (!(Array.isArray(roadGrow.gradeThresholds)
      && roadGrow.gradeThresholds[ROADGROW_BOX60_TARGET_INDEX] === ROADGROW_BOX60_TARGET_THRESHOLD)) {
      decision.reasons.push("sync-grade-threshold-mismatch");
    }
  }
  if (roadGrow.gradeReward != null) {
    const syncReward = Array.isArray(roadGrow.gradeReward) ? roadGrow.gradeReward[ROADGROW_BOX60_TARGET_INDEX] : null;
    if (!(Array.isArray(syncReward)
      && syncReward[0] === ROADGROW_BOX60_TARGET_ITEM_ID
      && syncReward[1] === ROADGROW_BOX60_TARGET_ITEM_COUNT)) {
      decision.reasons.push("sync-grade-reward-mismatch");
    }
  }

  if (decision.scoreKnown && decision.score < ROADGROW_BOX60_TARGET_THRESHOLD) {
    decision.reasons.push("score-below-threshold");
  }
  if (decision.targetClaimed === true) {
    decision.phase = "already-claimed";
    decision.reasons.push("box-already-claimed");
    return decision;
  }
  if (!decision.scoreKnown || decision.score < ROADGROW_BOX60_TARGET_THRESHOLD || !decision.gradeRecordKnown) {
    return decision;
  }
  if (decision.reasons.length > 0) return decision;

  // 领取即激活 1 天 VIP 的奖励（1008）必须落在月花换档前的安全窗口内：提前/已激活/字段不明零请求。
  if (decision.rewardItemId === ROADGROW_BOX60_TARGET_ITEM_ID) {
    decision.vipTiming = evaluateVipFlowerTimingGate(syncValue, {
      nowMs,
      rewardItemId: decision.rewardItemId,
    });
    if (!decision.vipTiming.allowed) {
      decision.reasons.push("waiting-safe-window");
      return decision;
    }
  }

  decision.action = "recvBox";
  decision.phase = "eligible";
  return decision;
}

// 回包只提取脱敏摘要：是否错误、是否包含 roadGrow、gradeRecord 是否已知、是否含 idx=2。
export function summarizeRoadGrowBox60Response(response) {
  const empty = {
    rejected: false,
    roadGrowPresent: false,
    gradeRecordKnown: false,
    targetClaimed: null,
    scoreKnown: false,
    score: null,
  };
  if (response && response.errMsg) return { ...empty, rejected: true };
  let value = response?.value;
  if (!isPlainObject(value)) {
    value = isPlainObject(response) && !Object.hasOwn(response, "value") ? response : null;
  }
  const found = readRoadGrowObject(value);
  if (found.status !== "ok") return empty;
  const roadGrow = found.roadGrow;
  const gradeRecord = Array.isArray(roadGrow.gradeRecord)
    && roadGrow.gradeRecord.every((item) => typeof item === "number" && Number.isFinite(item))
    ? roadGrow.gradeRecord
    : null;
  return {
    rejected: false,
    roadGrowPresent: true,
    gradeRecordKnown: Boolean(gradeRecord),
    targetClaimed: gradeRecord ? gradeRecord.includes(ROADGROW_BOX60_TARGET_INDEX) : null,
    scoreKnown: typeof roadGrow.score === "number" && Number.isFinite(roadGrow.score),
    score: typeof roadGrow.score === "number" && Number.isFinite(roadGrow.score) ? roadGrow.score : null,
  };
}

function summarizeBoxError(err) {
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

function baseLogEntry(decision) {
  return {
    step: "roadGrowBox60OnlyClaim",
    autoOnly: "roadgrow-box60",
    reasons: [...decision.reasons],
    score: decision.score,
    scoreKnown: decision.scoreKnown,
    gradeRecordKnown: decision.gradeRecordKnown,
    targetClaimed: decision.targetClaimed,
    threshold: decision.threshold,
    rewardItemId: decision.rewardItemId,
    rewardCount: decision.rewardCount,
    configKnown: decision.configKnown,
    requestAttempted: false,
  };
}

/**
 * 一次 60 分宝箱领取入口：先纯判定；仅 eligible 时读独立 box 状态、写 pending、发唯一一次请求。
 * request(iface, args, message) 应返回 { value }（原 requestSync 的清洗回包）。
 */
export async function runRoadGrowBox60OnlyClaim({
  syncValue,
  request,
  statePath = null,
  profileId = null,
  nowMs = Date.now(),
  config = undefined,
  log = (entry) => console.log(JSON.stringify(entry)),
} = {}) {
  const at = new Date(nowMs).toISOString();
  const resolvedConfig = config === undefined ? loadRoadGrowScanConfig() : config;
  const decision = planRoadGrowBox60Claim(syncValue, resolvedConfig, nowMs);
  const base = baseLogEntry(decision);

  if (decision.action !== "recvBox") {
    writeRoadGrowBox60Observation(statePath, profileId, {
      phase: decision.phase,
      reasons: decision.reasons,
      score: decision.score,
      targetClaimed: decision.targetClaimed,
      at,
    }, log);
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

  const loaded = readRoadGrowBox60State(statePath);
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

  const state = loaded.exists ? loaded.state : createEmptyRoadGrowBox60State(profileId);
  const probeId = `roadgrow-box60-${nowMs}-${crypto.randomBytes(6).toString("hex")}`;
  const preparedProbe = {
    probeId,
    phase: ROADGROW_BOX60_PHASES.PREPARED,
    iface: ROADGROW_BOX60_IFACE,
    args: { idx: ROADGROW_BOX60_TARGET_INDEX },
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

  state.probe = { ...preparedProbe, phase: ROADGROW_BOX60_PHASES.IN_FLIGHT, updatedAt: at };
  try {
    atomicWriteJson(statePath, state);
  } catch {
    const entry = {
      ...base,
      phase: "state-write-failed",
      reasons: [...decision.reasons, "in-flight-write-failed"],
      attemptPhase: ROADGROW_BOX60_PHASES.PREPARED,
    };
    log(entry);
    return entry;
  }

  log({ ...base, phase: "in-flight", attemptPhase: ROADGROW_BOX60_PHASES.IN_FLIGHT, probeId });

  const finalize = (phase, extra = {}, logExtra = {}) => {
    state.probe = { ...state.probe, ...extra, phase, updatedAt: at };
    state.updatedAt = at;
    try {
      atomicWriteJson(statePath, state);
    } catch {
      log({ step: "roadGrowBox60StateWarn", warn: "final-state-write-failed", attemptPhase: phase });
    }
    const entry = { ...base, ...logExtra, phase, attemptPhase: phase, requestAttempted: true, probeId };
    log(entry);
    return entry;
  };

  try {
    const response = await request(
      ROADGROW_BOX60_IFACE,
      { idx: ROADGROW_BOX60_TARGET_INDEX },
      "RoadGrow 60-point box receive failed",
    );
    const summary = summarizeRoadGrowBox60Response(response);
    const logExtra = {
      responseRoadGrowPresent: summary.roadGrowPresent,
      responseGradeRecordKnown: summary.gradeRecordKnown,
      responseTargetClaimed: summary.targetClaimed,
      responseScoreKnown: summary.scoreKnown,
      responseScore: summary.score,
    };
    if (summary.rejected) {
      return finalize(
        ROADGROW_BOX60_PHASES.REJECTED,
        { errorCategory: "business-rejected" },
        logExtra,
      );
    }
    if (summary.targetClaimed === true) {
      return finalize(
        ROADGROW_BOX60_PHASES.CONFIRMED,
        {
          targetClaimed: true,
          responseTargetClaimed: true,
          responseGradeRecordKnown: true,
          responseScore: summary.score,
        },
        logExtra,
      );
    }
    // 成功回包但没看到 gradeRecord 含 idx=2：按结果未知处理，绝不重发。
    return finalize(
      ROADGROW_BOX60_PHASES.DELIVERY_UNKNOWN,
      {
        targetClaimed: summary.targetClaimed,
        responseTargetClaimed: summary.targetClaimed,
        responseGradeRecordKnown: summary.gradeRecordKnown,
        responseScore: summary.score,
        responseUnconfirmed: true,
      },
      { ...logExtra, responseUnconfirmed: true },
    );
  } catch (err) {
    const info = summarizeBoxError(err);
    const phase = info.category === "business-rejected"
      ? ROADGROW_BOX60_PHASES.REJECTED
      : ROADGROW_BOX60_PHASES.DELIVERY_UNKNOWN;
    return finalize(
      phase,
      { errorCategory: info.category, errorCode: info.code },
      { errorCategory: info.category, errorCode: info.code },
    );
  }
}
