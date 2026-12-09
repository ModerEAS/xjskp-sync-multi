import {
  CYCLIC_NOTE_ACTIVITY_TYPE,
  CYCLIC_NOTE_PHASE_ACTIVE,
  getMapValue,
  getOwnMapEntry,
  isSafeNonNegativeInteger,
  isSafePositiveInteger,
  itemName,
  readOwnedPath,
  toFiniteNumberOrNull,
} from "./cyclic-note-config.mjs";

// 周期笔记活动的阶段时间解析、活动选择与任务记录读取。
function activityValue(act, key) {
  return act?.[key] ?? act?.d?.[key] ?? null;
}

function activityField(act, key) {
  const direct = act && typeof act === "object" && Object.hasOwn(act, key)
    ? { provided: true, value: act[key] }
    : null;
  const nested = act?.d && typeof act.d === "object" && Object.hasOwn(act.d, key)
    ? { provided: true, value: act.d[key] }
    : null;
  if (direct?.value != null || !nested) {
    return direct || { provided: false, value: null };
  }
  return nested;
}

function readOfficialTime(act) {
  const bmsField = activityField(act, "bms");
  const emsField = activityField(act, "ems");
  const durationBeforeField = activityField(act, "duration_before");
  const durationAfterField = activityField(act, "duration_after");
  // ActBaseCtrl._getMs uses JavaScript's `duration || 0` and only treats a
  // falsy bms/ems as a missing lifecycle boundary. Keep that display contract
  // separate from the stricter automation validation below.
  const bms = bmsField.value;
  const ems = emsField.value;
  const durationBefore = durationBeforeField.value || 0;
  const durationAfter = durationAfterField.value || 0;
  const hasOfficialBoundaries = Boolean(bms && ems);

  return {
    bms,
    ems,
    durationBefore: durationBeforeField.provided ? durationBefore : 0,
    durationAfter: durationAfterField.provided ? durationAfter : 0,
    rawDurationBefore: durationBeforeField.provided ? durationBeforeField.value : 0,
    rawDurationAfter: durationAfterField.provided ? durationAfterField.value : 0,
    hasOfficialBoundaries,
  };
}

function validateAutomationTime(time) {
  const bms = toFiniteNumberOrNull(time.bms);
  const ems = toFiniteNumberOrNull(time.ems);
  const durationBefore = toFiniteNumberOrNull(time.rawDurationBefore);
  const durationAfter = toFiniteNumberOrNull(time.rawDurationAfter);
  if (!time.hasOfficialBoundaries || bms == null || ems == null || bms <= 0 || ems <= 0) {
    return "automation-invalid-official-time";
  }
  if (ems <= bms) return "automation-invalid-official-time-range";
  if (durationBefore == null || durationAfter == null || durationBefore < 0 || durationAfter < 0) {
    return "automation-invalid-official-duration";
  }
  return null;
}

function resolveOfficialPhase(time, nowMs, nowError = null) {
  if (nowError) {
    return {
      phase: "unknown",
      phaseSource: "official-time",
      phaseStartMs: null,
      phaseEndMs: 0,
      phaseRemainingMs: null,
      bms: time.bms,
      ems: time.ems,
      durationBefore: time.durationBefore,
      durationAfter: time.durationAfter,
      timeError: nowError,
      automationSafetyError: validateAutomationTime(time),
    };
  }
  if (!time.hasOfficialBoundaries) {
    return {
      phase: 0,
      phaseSource: "official-time",
      phaseStartMs: null,
      phaseEndMs: 0,
      phaseRemainingMs: 0 - nowMs,
      bms: time.bms,
      ems: time.ems,
      durationBefore: time.durationBefore,
      durationAfter: time.durationAfter,
      timeError: "missing-official-time",
      automationSafetyError: validateAutomationTime(time),
    };
  }
  const { bms, ems, durationBefore, durationAfter } = time;

  const previewStartMs = bms - durationBefore;
  const exchangeEndMs = ems + durationAfter;
  const phase = nowMs < previewStartMs
    ? 0
    : nowMs < bms
      ? 1
      : nowMs < ems
        ? 2
        : nowMs < exchangeEndMs
          ? 3
          : 4;
  const phaseStartMs = phase === 0
    ? null
    : phase === 1
      ? previewStartMs
      : phase === 2
        ? bms
        : phase === 3
          ? ems
          : exchangeEndMs;
  const phaseEndMs = phase === 0
    ? previewStartMs
    : phase === 1
      ? bms
      : phase === 2
        ? ems
        : phase === 3
          ? exchangeEndMs
          : 0;
  return {
    phase,
    phaseSource: "official-time",
    phaseStartMs,
    phaseEndMs,
    phaseRemainingMs: phaseEndMs - nowMs,
    bms,
    ems,
    durationBefore,
    durationAfter,
    timeError: null,
    automationSafetyError: validateAutomationTime(time),
  };
}

function normalizePhase(act, nowMs, nowError = null) {
  const officialTime = readOfficialTime(act);
  return resolveOfficialPhase(officialTime, nowMs, nowError);
}

export function recordStatusFor(act) {
  return {
    phase: act?.phase ?? act?.d?.phase ?? null,
    status: act?.status ?? act?.d?.status ?? null,
  };
}

export function phaseTextFor(phase) {
  if (phase === 0) return "未开放（阶段0）";
  if (phase === 1) return "预告期（阶段1）";
  if (phase === CYCLIC_NOTE_PHASE_ACTIVE) return "进行期（阶段2）";
  if (phase === 3) return "兑换期（阶段3）";
  if (phase === 4) return "已结束（阶段4）";
  return "阶段未知";
}

function activityTypeValue(act) {
  return toFiniteNumberOrNull(act?.tmpType)
    ?? toFiniteNumberOrNull(act?.tmpId)
    ?? toFiniteNumberOrNull(act?.d?.tmpType)
    ?? toFiniteNumberOrNull(act?.d?.tmpId);
}

export function activityBatchId(act) {
  return toFiniteNumberOrNull(act?.batchId) ?? toFiniteNumberOrNull(act?.d?.batchId);
}

export function activityTmpId(act) {
  return toFiniteNumberOrNull(act?.tmpId)
    ?? toFiniteNumberOrNull(act?.tmpType)
    ?? toFiniteNumberOrNull(act?.d?.tmpId)
    ?? toFiniteNumberOrNull(act?.d?.tmpType);
}

export function activityScoreLimit(syncValue, tmpId) {
  if (!isSafePositiveInteger(tmpId)) {
    return { value: null, sourcePath: null };
  }
  const template = getMapValue(syncValue?.actTot?.tmpMap, tmpId);
  const directBoxes = readOwnedPath(template, ["boxes"]);
  const nestedBoxes = readOwnedPath(template, ["d", "boxes"]);
  const boxes = directBoxes.exists ? directBoxes.value : nestedBoxes.value;
  if (!Array.isArray(boxes) || boxes.length === 0) {
    return { value: null, sourcePath: null };
  }
  const lastIndex = boxes.length - 1;
  const lastBox = boxes[lastIndex];
  const limit = Array.isArray(lastBox) ? toFiniteNumberOrNull(lastBox[1]) : null;
  if (!isSafePositiveInteger(limit)) {
    return { value: null, sourcePath: null };
  }
  const boxesPath = directBoxes.exists ? "boxes" : "d.boxes";
  return {
    value: limit,
    sourcePath: `actTot.tmpMap["${tmpId}"].${boxesPath}[${lastIndex}][1]`,
  };
}

function getActivities(syncValue) {
  const map = syncValue?.actTot?.map;
  if (!map || typeof map !== "object") return [];
  return Object.values(map)
    .filter((act) => act && typeof act === "object")
    .filter((act) => activityTypeValue(act) === CYCLIC_NOTE_ACTIVITY_TYPE);
}

export function selectCurrentActivity(syncValue, nowMs, nowError) {
  const activities = getActivities(syncValue);
  if (!activities.length) return { act: null, ...normalizePhase(null, nowMs, nowError), candidates: [] };
  const candidates = activities.map((act) => ({ act, ...normalizePhase(act, nowMs, nowError) }));
  const activeCandidates = candidates.filter((candidate) => candidate.phase === CYCLIC_NOTE_PHASE_ACTIVE);
  if (activeCandidates.length > 1) {
    return {
      act: null,
      phase: CYCLIC_NOTE_PHASE_ACTIVE,
      phaseSource: "ambiguous",
      phaseStartMs: null,
      phaseEndMs: null,
      phaseRemainingMs: null,
      bms: null,
      ems: null,
      durationBefore: null,
      durationAfter: null,
      timeError: "ambiguous-active-activity",
      automationSafetyError: "ambiguous-active-activity",
      candidates,
      selectionError: "ambiguous-active-activity",
    };
  }
  const selected = activeCandidates[0] || candidates[0];
  return {
    ...selected,
    candidates,
    selectionError: null,
  };
}

export function getTaskList(act) {
  const direct = readOwnedPath(act, ["ext", "cyclicNote", "taskList"]);
  if (direct.exists && Array.isArray(direct.value)) {
    return {
      value: direct.value.slice(),
      sourcePath: "ext.cyclicNote.taskList",
      valid: true,
    };
  }
  const nested = readOwnedPath(act, ["d", "ext", "cyclicNote", "taskList"]);
  if (nested.exists && Array.isArray(nested.value)) {
    return {
      value: nested.value.slice(),
      sourcePath: "d.ext.cyclicNote.taskList",
      valid: true,
    };
  }
  return { value: [], sourcePath: null, valid: false };
}

function getAuthoritativeTaskRecord(syncValue, batchId, idx = 0) {
  const taskRcdMap = syncValue?.actTot?.taskRcdMap;
  if (!taskRcdMap || typeof taskRcdMap !== "object") {
    return { available: false, record: null, sourceBasePath: null };
  }
  const key = `${batchId}|${idx}`;
  return {
    available: true,
    record: Object.hasOwn(taskRcdMap, key) && taskRcdMap[key] && typeof taskRcdMap[key] === "object"
      ? taskRcdMap[key]
      : null,
    sourceBasePath: `actTot.taskRcdMap["${key}"]`,
  };
}

export function getTaskRecordField(syncValue, batchId, fieldName) {
  const taskRecord = getAuthoritativeTaskRecord(syncValue, batchId);
  if (!taskRecord.available) {
    return {
      value: null,
      sourcePath: null,
      authoritativeMapPresent: false,
      authoritativeRecordPresent: false,
      authoritativeFieldPresent: false,
    };
  }
  const sourcePath = taskRecord.record ? `${taskRecord.sourceBasePath}.${fieldName}` : null;
  const value = taskRecord.record?.[fieldName];
  const valid = value && typeof value === "object" && !Array.isArray(value);
  return {
    value: valid ? value : null,
    sourcePath,
    authoritativeMapPresent: true,
    authoritativeRecordPresent: Boolean(taskRecord.record),
    authoritativeFieldPresent: Boolean(valid),
  };
}

export function renderTaskDesc(template, value) {
  if (!template) return "";
  return String(template).replaceAll("${value}", String(value ?? ""));
}

export function buildRewards(rewardValue, itemNameMap) {
  if (!Array.isArray(rewardValue) || !rewardValue.length || !rewardValue.every((entry) => Array.isArray(entry) && entry.length === 2)) {
    return { rewards: [], rewardText: "奖励数据异常", rewardDataValid: false, rewardError: "invalid-reward-structure" };
  }
  const rewards = [];
  const itemIds = new Set();
  for (const entry of rewardValue) {
    const itemId = toFiniteNumberOrNull(entry[0]);
    const count = toFiniteNumberOrNull(entry[1]);
    if (!isSafePositiveInteger(itemId) || !isSafeNonNegativeInteger(count) || itemIds.has(itemId)) {
      return { rewards: [], rewardText: "奖励数据异常", rewardDataValid: false, rewardError: "invalid-reward-entry" };
    }
    itemIds.add(itemId);
    rewards.push({ itemId, name: itemName(itemId, itemNameMap), count });
  }
  return {
    rewards,
    rewardText: rewards.map((reward) => `${reward.name}x${reward.count}`).join("、"),
    rewardDataValid: true,
    rewardError: null,
  };
}

export function statusTextFor(status) {
  if (status === "canReceive") return "可领取";
  if (status === "received") return "已领取";
  if (status === "inProgress") return "进行中";
  if (status === "empty") return "空槽";
  return "状态未知";
}

export function qualityFromTaskConfig(taskCfg) {
  const quality = toFiniteNumberOrNull(taskCfg?.color) ?? toFiniteNumberOrNull(taskCfg?.group);
  return {
    quality,
    qualityText: quality != null ? `${quality}星` : "",
  };
}

export function taskProgressForSlot(progressMap, taskId, missingMeansZero, strictRawProgress = false) {
  if (!progressMap || taskId == null) return null;
  const progress = getOwnMapEntry(progressMap, taskId);
  if (!progress.exists) return missingMeansZero ? 0 : null;
  if (strictRawProgress) {
    return isSafeNonNegativeInteger(progress.value) ? progress.value : null;
  }
  return toFiniteNumberOrNull(progress.value);
}
