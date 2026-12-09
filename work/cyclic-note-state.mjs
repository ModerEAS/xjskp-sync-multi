import {
  CYCLIC_NOTE_IFACES,
  CYCLIC_NOTE_PHASE_ACTIVE,
  CYCLIC_NOTE_SCORE_ITEM_ID,
  isSafePositiveInteger,
  itemName,
  safeLoadCyclicNoteConfig,
  safeLoadItemNameMap,
  toFiniteNumberOrNull,
  toNumber,
} from "./cyclic-note-config.mjs";
import {
  activityBatchId,
  activityScoreLimit,
  activityTmpId,
  getTaskList,
  getTaskRecordField,
  phaseTextFor,
  recordStatusFor,
  selectCurrentActivity,
} from "./cyclic-note-task-record.mjs";
import { buildTaskSlot, validateActiveSnapshot } from "./cyclic-note-task-slot.mjs";

export {
  CYCLIC_NOTE_ACTIVITY_TYPE,
  CYCLIC_NOTE_IFACES,
  CYCLIC_NOTE_MAX_TASK_SLOTS,
  CYCLIC_NOTE_SCORE_ITEM_ID,
  loadCyclicNoteConfig,
} from "./cyclic-note-config.mjs";

export function summarizeCyclicNoteStatus(syncValue, options = {}) {
  const config = safeLoadCyclicNoteConfig(options);
  const itemNameMap = safeLoadItemNameMap(options, config);
  const hasExplicitNowMs = Object.hasOwn(options, "nowMs");
  const requestedNowMs = toFiniteNumberOrNull(options.nowMs);
  const nowError = hasExplicitNowMs && requestedNowMs == null ? "invalid-now-ms" : null;
  const nowMs = requestedNowMs ?? Date.now();
  const timeTrusted = options.timeTrusted === true;
  const clockSource = typeof options.clockSource === "string" && options.clockSource
    ? options.clockSource
    : "local-fallback";
  const timeAuthorityReason = options.timeAuthorityReason ?? (timeTrusted ? null : "no-trusted-time-authority");
  const {
    act,
    phase,
    phaseSource,
    phaseStartMs,
    phaseEndMs,
    phaseRemainingMs,
    bms,
    ems,
    durationBefore,
    durationAfter,
    timeError,
    automationSafetyError = null,
    candidates,
    selectionError = null,
  } = selectCurrentActivity(syncValue, nowMs, nowError);
  if (!act) {
    return {
      exists: candidates.length > 0,
      active: phase === CYCLIC_NOTE_PHASE_ACTIVE,
      phase,
      phaseText: phaseTextFor(phase),
      phaseSource,
      phaseStartMs,
      phaseEndMs,
      phaseRemainingMs,
      bms,
      ems,
      durationBefore,
      durationAfter,
      timeError,
      recordStatus: null,
      timeTrusted,
      clockSource,
      timeAuthorityReason,
      reason: "unknown",
      reasonText: selectionError === "ambiguous-active-activity" ? "存在多个进行中的花笺集芳活动" : "活动ID不可用",
      batchId: null,
      tmpId: null,
      score: 0,
      scoreLimit: null,
      scoreLimitSourcePath: null,
      scoreItemId: CYCLIC_NOTE_SCORE_ITEM_ID,
      scoreItemName: itemName(CYCLIC_NOTE_SCORE_ITEM_ID, itemNameMap),
      taskSlots: [],
      configSourcePath: config.sourcePath || null,
      activityCount: candidates.length,
      activeActivityCount: candidates.filter((candidate) => candidate.phase === CYCLIC_NOTE_PHASE_ACTIVE).length,
      executionSafe: false,
      snapshotError: selectionError || automationSafetyError || timeError || "missing-activity",
      pendingReceiveActions: [],
    };
  }

  const batchId = activityBatchId(act);
  const tmpId = activityTmpId(act);
  const scoreLimit = activityScoreLimit(syncValue, tmpId);
  const taskList = getTaskList(act);
  const progress = getTaskRecordField(
    syncValue,
    batchId,
    "progress",
  );
  const recvMap = getTaskRecordField(
    syncValue,
    batchId,
    "recvMap",
  );
  const taskSlots = taskList.value.map((taskId, index) => buildTaskSlot(
    taskId,
    index + 1,
    progress.value,
    recvMap.value,
    config,
    itemNameMap,
    progress.authoritativeRecordPresent,
    progress.authoritativeRecordPresent,
  ));
  const active = phase === CYCLIC_NOTE_PHASE_ACTIVE;
  const snapshotError = selectionError
    || (timeError === "invalid-now-ms" ? timeError : null)
    || automationSafetyError
    || (active ? validateActiveSnapshot({
      selectionError,
      batchId,
      taskList,
      taskSlots,
      authoritativeProgress: progress,
      authoritativeRecvMap: recvMap,
    }) : null);
  const reason = phase === "unknown" || selectionError || snapshotError
    ? "unknown"
    : active ? "active" : "inactive";

  const status = {
    exists: true,
    active,
    phase,
    phaseText: phaseTextFor(phase),
    phaseSource,
    phaseStartMs,
    phaseEndMs,
    phaseRemainingMs,
    bms,
    ems,
    durationBefore,
    durationAfter,
    timeError,
    recordStatus: recordStatusFor(act),
    timeTrusted,
    clockSource,
    timeAuthorityReason,
    reason,
    reasonText: !timeTrusted
      ? "服务器标准时间未校准，已停止自动操作"
      : [
        "missing-authoritative-task-record",
        "missing-authoritative-task-progress",
        "missing-authoritative-task-recv-map",
      ].includes(snapshotError)
        ? "等待官方数据"
      : reason === "active"
        ? "活动进行中"
      : timeError
        ? "活动时间不完整，按官方规则显示为未开放"
      : automationSafetyError === "automation-invalid-official-time-range"
        ? "活动时间范围异常，已停止自动操作"
      : automationSafetyError === "automation-invalid-official-duration"
        ? "活动时长异常，已停止自动操作"
      : snapshotError === "invalid-task-slot-count"
        ? "权威任务槽位不是完整三个，已停止自动操作"
        : snapshotError === "invalid-task-slot"
          ? "权威任务或奖励数据异常，已停止自动操作"
      : reason === "inactive"
        ? `活动阶段 ${phase}`
        : "活动阶段未知",
    batchId,
    tmpId,
    score: toNumber(act.score ?? act.d?.score, 0),
    scoreLimit: scoreLimit.value,
    scoreLimitSourcePath: scoreLimit.sourcePath,
    scoreItemId: CYCLIC_NOTE_SCORE_ITEM_ID,
    scoreItemName: itemName(CYCLIC_NOTE_SCORE_ITEM_ID, itemNameMap),
    taskSlots,
    taskListSourcePath: taskList.sourcePath,
    progressSourcePath: progress.sourcePath,
    recvMapSourcePath: recvMap.sourcePath,
    configSourcePath: config.sourcePath || null,
    activityCount: candidates.length,
    activeActivityCount: candidates.filter((candidate) => candidate.phase === CYCLIC_NOTE_PHASE_ACTIVE).length,
    executionSafe: timeTrusted && active && phaseSource === "official-time" && !snapshotError,
    snapshotError,
  };
  status.pendingReceiveActions = getAutoReceiveCyclicNoteActions(status);
  return status;
}

export function getAutoReceiveCyclicNoteActions(status) {
  if (!status?.active || status?.phase !== CYCLIC_NOTE_PHASE_ACTIVE || status?.executionSafe !== true) return [];
  if (!isSafePositiveInteger(status?.batchId)) return [];
  return (status.taskSlots || [])
    .filter((slot) => slot?.canReceive)
    .map((slot) => ({
      kind: "cyclicNote",
      iface: CYCLIC_NOTE_IFACES.recvTaskRwd,
      args: {
        batchId: status.batchId,
        taskId: slot.taskId,
      },
      batchId: status.batchId,
      taskId: slot.taskId,
      slotIndex: slot.slotIndex,
      scoreItemId: status.scoreItemId,
      rewardText: slot.rewardText,
      statusText: slot.statusText,
      reason: "cyclic-note-task-ready",
    }));
}
