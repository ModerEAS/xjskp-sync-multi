// AUTO_ONLY=roadgrow-claim：成长之路候选单次领取门（默认关，仅 once）。
//
// 依据：docs/specs/2026-12-23-resource-maximization/roadgrow-recon.md §2/§3
// 与 lead 2026-12-24 11:33 实机扫描的 20 个达标未领免费候选（score=34、gradeRecord=[0,1]）
// 及 2026-12-26 回合33 实机只读 roadgrow-scan 新确认的 3 个候选（10060004、20040001、20080001）。
// 约束：
//   - 只有 AUTO_ONLY=roadgrow-claim + ACTION=auto-loop + MAX_CYCLES=1 才由主入口路由到这里。
//   - 只读登录回包（syncValue.roadGrow / $roadGrow）的 progress / recvMap；
//     不调用 gs.usr.lazySync 或任何其它同步接口。
//   - 当前激活配置 c_task_roadGrow 必须可读，且白名单 23 条全部存在、type 明确且非 4、
//     value / score 为有限数值、bucket 与 id 一致；progress 里每个白名单桶必须是有限数值。
//     任一不明确 → 零请求。
//   - 只在白名单内选 progress[bucket] >= value 且 recvMap[id] 为假的任务；按 score 降序、
//     白名单顺序选 1 个。非白名单与 type=4 任务永不选中，也不碰宝箱或其它接口。
//   - 发送前在独立状态文件 runtime/system/roadgrow-gate/<profileId>.claims.json 追加
//     pending → in-flight，随后恰好一次 gs.roadGrow.recv { id }。
//   - 回包 recvMap 明确含该 id 为真 → confirmed；errMsg → rejected；其余 → delivery-unknown。
//   - 已有 pending / in-flight / rejected / delivery-unknown 记录，或状态损坏 → 之后一律零请求不重试。
//     已 confirmed 的 id 永不再发；下一次 once 可从新的登录账本里选下一个未领候选。
//   - 本模块没有模块级可变状态。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  ROADGROW_ONLY_STATE_DIR_NAME,
  readRoadGrowObject,
} from "./roadgrow-only-gate.mjs";
import { loadRoadGrowScanConfig } from "./roadgrow-scan.mjs";
import {
  evaluateVipFlowerTimingGate,
  isImmediateVipRewardItemId,
} from "./vip-flower-timing.mjs";

export const ROADGROW_CLAIM_IFACE = "gs.roadGrow.recv";
export const ROADGROW_CLAIM_STATE_VERSION = 1;
export const ROADGROW_CLAIM_STATE_FILE_SUFFIX = ".claims.json";

// 白名单 = lead 2026-12-24 11:33 实机只读扫描的 20 个 candidateTaskIds（已排除 type=4，合计 44 分）
// + 2026-12-26 回合33 实机只读 roadgrow-scan 的 3 个新候选（score 各 2，合计 6 分：
//   10060004/20040001/20080001，progress 已达标、recvMap 未领、type 1006/2004/2008 非 4）。
// 静态白名单只用来说明「哪些任务允许被这个门选中」；是否达标/已领每次都用新的登录 sync 重算，
// 绝不信任旧扫描缓存或旧状态里的候选列表。
export const ROADGROW_CLAIM_WHITELIST = Object.freeze([
  10000002, 10000003, 10000004, 10010001, 10060001, 10060002, 10060004, 10080001,
  10090001, 20020001, 20040001, 20050001, 20080001, 20120001, 30060001, 30070001,
  30100001, 30110001, 30150001, 30170001, 30230001, 30240001, 30280001,
]);

export const ROADGROW_CLAIM_PHASES = Object.freeze({
  PENDING: "pending",
  IN_FLIGHT: "in-flight",
  CONFIRMED: "confirmed",
  REJECTED: "rejected",
  DELIVERY_UNKNOWN: "delivery-unknown",
});

const CLAIM_PHASE_VALUES = new Set(Object.values(ROADGROW_CLAIM_PHASES));
const PROFILE_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function addReason(decision, reason) {
  if (!decision.reasons.includes(reason)) decision.reasons.push(reason);
}

/** 独立状态文件：同目录 runtime/system/roadgrow-gate/<profileId>.claims.json。 */
export function resolveRoadGrowClaimStatePath({ statePath, settingsPath, profileId } = {}) {
  if (statePath) return path.resolve(String(statePath));
  if (!settingsPath) return null;
  const normalizedProfileId = String(profileId || "default").trim();
  if (!normalizedProfileId || !PROFILE_ID_PATTERN.test(normalizedProfileId)) {
    throw new TypeError("Invalid roadgrow claim profile id");
  }
  const runtimeDir = path.dirname(path.dirname(path.resolve(String(settingsPath))));
  return path.join(
    runtimeDir,
    "system",
    ROADGROW_ONLY_STATE_DIR_NAME,
    normalizedProfileId + ROADGROW_CLAIM_STATE_FILE_SUFFIX,
  );
}

export function createEmptyRoadGrowClaimState(profileId = null) {
  return {
    version: ROADGROW_CLAIM_STATE_VERSION,
    profileId: profileId ? String(profileId) : null,
    // 每次尝试一条记录（pending → in-flight → confirmed / rejected / delivery-unknown）。
    // 任何非 confirmed 的残留都阻断后续运行；confirmed 的 taskId 永不再选。
    claims: [],
    lastObservation: null,
    updatedAt: null,
  };
}

function isClaimRecord(entry) {
  if (!isPlainObject(entry)) return false;
  if (typeof entry.attemptId !== "string" || !entry.attemptId) return false;
  if (!Number.isSafeInteger(entry.taskId) || entry.taskId <= 0) return false;
  if (!CLAIM_PHASE_VALUES.has(entry.phase)) return false;
  if (entry.args != null && !isPlainObject(entry.args)) return false;
  if (isPlainObject(entry.args) && entry.args.id != null && entry.args.id !== entry.taskId) return false;
  return true;
}

/** 读取状态：不存在 → ok + exists=false；损坏/版本不对/记录不合法 → ok=false（调用方零请求）。 */
export function readRoadGrowClaimState(statePath) {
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
  if (!isPlainObject(parsed) || parsed.version !== ROADGROW_CLAIM_STATE_VERSION) {
    return { ok: false, exists: true, state: null, error: "state-version-unsupported" };
  }
  if (!Array.isArray(parsed.claims)) {
    return { ok: false, exists: true, state: null, error: "state-claims-invalid" };
  }
  if (!parsed.claims.every(isClaimRecord)) {
    return { ok: false, exists: true, state: null, error: "state-claims-invalid" };
  }
  if (parsed.lastObservation != null && !isPlainObject(parsed.lastObservation)) {
    return { ok: false, exists: true, state: null, error: "state-observation-invalid" };
  }
  return { ok: true, exists: true, state: parsed, error: null };
}

// 原子写：先写临时文件并 fsync，再 rename。写失败直接抛出，由调用方阻止发送。
function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = filePath + "." + process.pid + "." + Date.now() + "." + crypto.randomBytes(6).toString("hex") + ".tmp";
  let fd = null;
  try {
    fd = fs.openSync(temporaryPath, "w");
    fs.writeFileSync(fd, JSON.stringify(value, null, 2) + "\n", "utf8");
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

export function writeRoadGrowClaimObservation(statePath, profileId, observation, log) {
  if (!statePath) return false;
  try {
    const loaded = readRoadGrowClaimState(statePath);
    if (!loaded.ok) return false;
    const state = loaded.exists ? loaded.state : createEmptyRoadGrowClaimState(profileId);
    state.lastObservation = observation;
    state.updatedAt = observation.at;
    atomicWriteJson(statePath, state);
    return true;
  } catch {
    log?.({ step: "roadGrowClaimStateWarn", warn: "observation-write-failed" });
    return false;
  }
}

/**
 * 纯判定：能否从白名单里对某个候选发唯一一次 gs.roadGrow.recv。
 * 只有 action=recv（phase=eligible）才允许发请求；其余全部是零请求。
 * 返回内容只含字段名/计数/配置任务 ID，便于脱敏日志。
 */
function resolvePlanNowMs(nowMsOrOptions) {
  if (nowMsOrOptions === undefined) return Date.now();
  if (typeof nowMsOrOptions === "number") return nowMsOrOptions;
  if (nowMsOrOptions && typeof nowMsOrOptions === "object" && !Array.isArray(nowMsOrOptions)) {
    return nowMsOrOptions.nowMs;
  }
  return NaN;
}

export function planRoadGrowClaim(syncValue, config, nowMsOrOptions = undefined) {
  const nowMs = resolvePlanNowMs(nowMsOrOptions);
  const decision = {
    action: "none",
    phase: "preflight-blocked",
    reasons: [],
    whitelistCount: ROADGROW_CLAIM_WHITELIST.length,
    configKnown: false,
    whitelistConfigTaskCount: 0,
    recvMapKnown: false,
    recvMapKeyCount: null,
    progressKnown: false,
    progressBucketCount: null,
    whitelistClaimedCount: null,
    whitelistReachedCount: null,
    whitelistReachedUnclaimedCount: null,
    eligibleTaskIds: [],
    eligibleCount: 0,
    selectedTaskId: null,
    vipTiming: null,
  };

  const whitelistTasks = [];
  if (!config || config.available !== true || !Array.isArray(config.tasks)) {
    addReason(decision, "claim-config-unavailable");
  } else {
    const byId = new Map();
    let duplicate = false;
    for (const task of config.tasks) {
      if (!isPlainObject(task)) continue;
      if (!ROADGROW_CLAIM_WHITELIST.includes(task.id)) continue;
      if (byId.has(task.id)) duplicate = true;
      byId.set(task.id, task);
    }
    if (duplicate) addReason(decision, "whitelist-config-duplicate");
    let complete = !duplicate;
    for (const id of ROADGROW_CLAIM_WHITELIST) {
      const task = byId.get(id);
      if (!task) {
        complete = false;
        addReason(decision, "whitelist-config-missing");
        continue;
      }
      let taskOk = true;
      if (typeof task.type !== "number" || !Number.isFinite(task.type)) {
        taskOk = false;
        addReason(decision, "whitelist-config-type-unknown");
      } else if (task.type === 4) {
        taskOk = false;
        addReason(decision, "whitelist-config-consumption-task");
      }
      if (typeof task.value !== "number" || !Number.isFinite(task.value) || task.value < 0) {
        taskOk = false;
        addReason(decision, "whitelist-config-value-unknown");
      }
      if (typeof task.score !== "number" || !Number.isFinite(task.score) || task.score < 0) {
        taskOk = false;
        addReason(decision, "whitelist-config-score-unknown");
      }
      if (task.bucket !== Math.floor(id / 10000)) {
        taskOk = false;
        addReason(decision, "whitelist-config-bucket-mismatch");
      }
      if (taskOk) whitelistTasks.push(task);
      else complete = false;
    }
    decision.whitelistConfigTaskCount = whitelistTasks.length;
    decision.configKnown = complete && whitelistTasks.length === ROADGROW_CLAIM_WHITELIST.length;
  }

  const found = readRoadGrowObject(syncValue);
  if (found.status !== "ok") {
    const statusReasons = {
      "sync-invalid": "sync-not-object",
      missing: "roadgrow-missing",
      invalid: "roadgrow-invalid",
      conflict: "roadgrow-conflict",
    };
    addReason(decision, statusReasons[found.status] || "roadgrow-invalid");
    return decision;
  }
  const roadGrow = found.roadGrow;

  const recvMap = roadGrow.recvMap;
  if (recvMap == null) {
    addReason(decision, "ledger-missing");
  } else if (!isPlainObject(recvMap)) {
    addReason(decision, "ledger-invalid");
  } else {
    decision.recvMapKnown = true;
    decision.recvMapKeyCount = Object.keys(recvMap).length;
  }

  const progress = roadGrow.progress;
  if (progress == null) {
    addReason(decision, "progress-missing");
  } else if (!isPlainObject(progress)) {
    addReason(decision, "progress-invalid");
  } else {
    decision.progressKnown = true;
    decision.progressBucketCount = Object.keys(progress).length;
  }

  if (!decision.configKnown || !decision.recvMapKnown || !decision.progressKnown) return decision;

  for (const task of whitelistTasks) {
    const bucketValue = progress[task.bucket];
    if (typeof bucketValue !== "number" || !Number.isFinite(bucketValue)) {
      addReason(decision, "whitelist-progress-unknown");
      return decision;
    }
  }

  let claimedCount = 0;
  let reachedCount = 0;
  const eligible = [];
  for (const task of whitelistTasks) {
    const claimed = Boolean(recvMap[task.id]);
    if (claimed) claimedCount += 1;
    const reached = progress[task.bucket] >= task.value;
    if (reached) reachedCount += 1;
    if (reached && !claimed) eligible.push(task);
  }
  eligible.sort((left, right) => (
    right.score - left.score
    || ROADGROW_CLAIM_WHITELIST.indexOf(left.id) - ROADGROW_CLAIM_WHITELIST.indexOf(right.id)
  ));
  decision.whitelistClaimedCount = claimedCount;
  decision.whitelistReachedCount = reachedCount;
  decision.whitelistReachedUnclaimedCount = eligible.length;
  decision.eligibleTaskIds = eligible.map((task) => task.id);
  decision.eligibleCount = eligible.length;

  if (claimedCount === ROADGROW_CLAIM_WHITELIST.length) {
    decision.phase = "all-claimed";
    return decision;
  }
  if (eligible.length === 0) {
    decision.phase = "no-eligible";
    return decision;
  }

  // 候选若带「领取即激活 1 天 VIP」的 rewardItemId 1008，到期权资格判断前先过安全窗口硬门：
  // 未到窗口 / 已激活 / 字段不明一律零请求，只返回 waiting-safe-window，不写入 claim，之后到点仍可领。
  if (eligible.some((task) => isImmediateVipRewardItemId(task.rewardItemId))) {
    decision.vipTiming = evaluateVipFlowerTimingGate(syncValue, {
      nowMs,
      rewardItemId: 1008,
    });
    if (!decision.vipTiming.allowed) {
      addReason(decision, "waiting-safe-window");
      return decision;
    }
  }
  decision.action = "recv";
  decision.phase = "eligible";
  decision.selectedTaskId = eligible[0].id;
  return decision;
}

/**
 * 回包脱敏摘要：是否业务拒绝、recvMap 是否可知、该 taskId 是否被明确标为已领。
 * 支持标准 value.roadGrow.recvMap / value.$roadGrow.recvMap，以及同响应的 value.recvMap。
 */
export function summarizeRoadGrowClaimResponse(response, taskId) {
  const summary = {
    rejected: false,
    recvMapKnown: false,
    recvMapKeyCount: null,
    targetClaimed: null,
  };
  if (response && typeof response === "object" && response.errMsg) {
    summary.rejected = true;
    return summary;
  }
  const value = response && typeof response === "object" && Object.hasOwn(response, "value")
    ? response.value
    : response;
  if (!isPlainObject(value)) return summary;
  if (isPlainObject(value.roadGrow) || isPlainObject(value.$roadGrow)) {
    const found = readRoadGrowObject(value);
    if (found.status === "conflict" || found.status === "invalid") return summary;
  }
  const maps = [];
  if (isPlainObject(value.roadGrow) && isPlainObject(value.roadGrow.recvMap)) maps.push(value.roadGrow.recvMap);
  if (isPlainObject(value.$roadGrow) && isPlainObject(value.$roadGrow.recvMap)) maps.push(value.$roadGrow.recvMap);
  if (isPlainObject(value.recvMap)) maps.push(value.recvMap);
  if (isPlainObject(response) && isPlainObject(response.recvMap)) maps.push(response.recvMap);
  if (maps.length === 0) return summary;
  summary.recvMapKnown = true;
  summary.recvMapKeyCount = Object.keys(maps[0]).length;
  const relevant = maps.filter((map) => Object.hasOwn(map, taskId));
  summary.targetClaimed = relevant.length === 0
    ? false
    : relevant.some((map) => Boolean(map[taskId]));
  return summary;
}

// 业务失败只记错误类别和数字/短码，不把原始消息写进状态或日志。
function summarizeClaimError(err) {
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
    step: "roadGrowClaimOnly",
    autoOnly: "roadgrow-claim",
    reasons: [...decision.reasons],
    whitelistCount: decision.whitelistCount,
    configKnown: decision.configKnown,
    recvMapKnown: decision.recvMapKnown,
    recvMapKeyCount: decision.recvMapKeyCount,
    progressKnown: decision.progressKnown,
    progressBucketCount: decision.progressBucketCount,
    whitelistClaimedCount: decision.whitelistClaimedCount,
    whitelistReachedCount: decision.whitelistReachedCount,
    eligibleCount: decision.eligibleCount,
    eligibleTaskIds: [...decision.eligibleTaskIds],
    selectedTaskId: decision.selectedTaskId,
    requestAttempted: false,
  };
}

/**
 * 一次候选领取入口：先纯判定；仅 eligible 时读 claims 状态、写 pending/in-flight、
 * 发唯一一次 gs.roadGrow.recv { id }。request(iface, args, message) 应返回 { value } 或
 * { errMsg, value }（原 requestSync 的清洗回包）。
 * 任何失败/未知都会把本次 claim 留在终态（rejected / delivery-unknown），后续运行零请求。
 */
export async function runRoadGrowClaimOnly({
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
  const decision = planRoadGrowClaim(syncValue, resolvedConfig, nowMs);
  const base = baseLogEntry(decision);

  if (decision.action !== "recv") {
    writeRoadGrowClaimObservation(statePath, profileId, {
      phase: decision.phase,
      reasons: [...decision.reasons],
      whitelistClaimedCount: decision.whitelistClaimedCount,
      whitelistReachedCount: decision.whitelistReachedCount,
      eligibleCount: decision.eligibleCount,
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

  const loaded = readRoadGrowClaimState(statePath);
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

  const priorClaims = loaded.exists ? loaded.state.claims : [];
  const blocking = priorClaims.find((claim) => claim.phase !== ROADGROW_CLAIM_PHASES.CONFIRMED);
  if (blocking) {
    const entry = {
      ...base,
      phase: "state-blocked",
      reasons: [...decision.reasons, "prior-unresolved-claim"],
      attemptPhase: blocking.phase,
      attemptId: blocking.attemptId ?? null,
    };
    log(entry);
    return entry;
  }

  const confirmedTaskIds = new Set(
    priorClaims
      .filter((claim) => claim.phase === ROADGROW_CLAIM_PHASES.CONFIRMED)
      .map((claim) => claim.taskId),
  );
  const remainingTaskIds = decision.eligibleTaskIds.filter((id) => !confirmedTaskIds.has(id));
  if (remainingTaskIds.length === 0) {
    const entry = {
      ...base,
      phase: "state-blocked",
      reasons: [...decision.reasons, "state-ledger-conflict"],
      attemptPhase: null,
    };
    log(entry);
    return entry;
  }
  const selectedTaskId = remainingTaskIds[0];

  const state = loaded.exists ? loaded.state : createEmptyRoadGrowClaimState(profileId);
  const attemptId = "roadgrow-claim-" + nowMs + "-" + crypto.randomBytes(6).toString("hex");
  const claim = {
    attemptId,
    taskId: selectedTaskId,
    phase: ROADGROW_CLAIM_PHASES.PENDING,
    iface: ROADGROW_CLAIM_IFACE,
    args: { id: selectedTaskId },
    budget: 1,
    createdAt: at,
    updatedAt: at,
  };
  state.claims.push(claim);
  state.lastObservation = {
    phase: decision.phase,
    reasons: [...decision.reasons],
    whitelistClaimedCount: decision.whitelistClaimedCount,
    whitelistReachedCount: decision.whitelistReachedCount,
    eligibleCount: decision.eligibleCount,
    selectedTaskId,
    at,
  };
  state.updatedAt = at;

  try {
    atomicWriteJson(statePath, state);
  } catch {
    const entry = {
      ...base,
      selectedTaskId,
      phase: "state-write-failed",
      reasons: [...decision.reasons, "pending-write-failed"],
      attemptPhase: null,
    };
    log(entry);
    return entry;
  }

  claim.phase = ROADGROW_CLAIM_PHASES.IN_FLIGHT;
  claim.updatedAt = at;
  try {
    atomicWriteJson(statePath, state);
  } catch {
    const entry = {
      ...base,
      selectedTaskId,
      phase: "state-write-failed",
      reasons: [...decision.reasons, "in-flight-write-failed"],
      attemptPhase: ROADGROW_CLAIM_PHASES.PENDING,
    };
    log(entry);
    return entry;
  }

  log({
    ...base,
    selectedTaskId,
    phase: "in-flight",
    attemptPhase: ROADGROW_CLAIM_PHASES.IN_FLIGHT,
    attemptId,
  });

  const finalize = (phase, extra = {}, logExtra = {}) => {
    Object.assign(claim, extra, { phase, updatedAt: at });
    state.updatedAt = at;
    try {
      atomicWriteJson(statePath, state);
    } catch {
      log({ step: "roadGrowClaimStateWarn", warn: "final-state-write-failed", attemptPhase: phase });
    }
    const entry = {
      ...base,
      selectedTaskId,
      ...logExtra,
      phase,
      attemptPhase: phase,
      requestAttempted: true,
      attemptId,
    };
    log(entry);
    return entry;
  };

  try {
    const response = await request(
      ROADGROW_CLAIM_IFACE,
      { id: selectedTaskId },
      "RoadGrow claim failed",
    );
    const summary = summarizeRoadGrowClaimResponse(response, selectedTaskId);
    const logExtra = {
      responseRecvMapKnown: summary.recvMapKnown,
      responseRecvMapKeyCount: summary.recvMapKeyCount,
      responseTargetClaimed: summary.targetClaimed,
    };
    if (summary.rejected) {
      return finalize(
        ROADGROW_CLAIM_PHASES.REJECTED,
        { errorCategory: "business-rejected" },
        logExtra,
      );
    }
    if (summary.targetClaimed === true) {
      return finalize(
        ROADGROW_CLAIM_PHASES.CONFIRMED,
        {
          targetClaimed: true,
          recvMapKeyCount: summary.recvMapKeyCount,
        },
        logExtra,
      );
    }
    // 有回包但无法证实 selectedTaskId 已领：按结果未知处理，绝不重发。
    return finalize(
      ROADGROW_CLAIM_PHASES.DELIVERY_UNKNOWN,
      {
        responseTargetClaimed: summary.targetClaimed,
        responseSummaryUnconfirmed: true,
      },
      logExtra,
    );
  } catch (err) {
    const info = summarizeClaimError(err);
    const phase = info.category === "business-rejected"
      ? ROADGROW_CLAIM_PHASES.REJECTED
      : ROADGROW_CLAIM_PHASES.DELIVERY_UNKNOWN;
    return finalize(
      phase,
      { errorCategory: info.category, errorCode: info.code },
      { errorCategory: info.category, errorCode: info.code },
    );
  }
}
