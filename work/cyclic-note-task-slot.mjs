import {
  CYCLIC_NOTE_MAX_TASK_SLOTS,
  CYCLIC_NOTE_SCORE_ITEM_ID,
  getMapValue,
  getOwnMapEntry,
  isSafeNonNegativeInteger,
  isSafePositiveInteger,
  toFiniteNumberOrNull,
} from "./cyclic-note-config.mjs";
import {
  buildRewards,
  qualityFromTaskConfig,
  renderTaskDesc,
  statusTextFor,
  taskProgressForSlot,
} from "./cyclic-note-task-record.mjs";

// 周期笔记任务槽位构造与权威快照校验。
export function buildTaskSlot(
  taskIdRaw,
  slotIndex,
  progressMap,
  recvMap,
  config,
  itemNameMap,
  missingProgressMeansZero = false,
  strictRawProgress = false,
) {
  const taskId = toFiniteNumberOrNull(taskIdRaw);
  const taskCfg = taskId != null ? getMapValue(config.actCyclicNote, taskId) : null;
  if (!taskCfg) {
    return {
      slotIndex,
      taskId,
      status: "unknown",
      statusText: statusTextFor("unknown"),
      desc: "",
      quality: null,
      qualityText: "",
      type: null,
      current: taskProgressForSlot(progressMap, taskId, missingProgressMeansZero, strictRawProgress),
      target: null,
      displayProgress: null,
      progressText: "-",
      received: false,
      canReceive: false,
      rewards: [],
      rewardText: "",
    };
  }

  const current = taskProgressForSlot(progressMap, taskId, missingProgressMeansZero, strictRawProgress);
  const target = toFiniteNumberOrNull(taskCfg.value);
  const displayProgress = current != null && target != null ? Math.min(current, target) : current;
  const receipt = getOwnMapEntry(recvMap, taskId);
  const received = receipt.exists && receipt.value != null;
  const canReceive = !received && current != null && target != null && current >= target;
  let status = "inProgress";
  if (received) status = "received";
  else if (canReceive) status = "canReceive";
  const { rewards, rewardText, rewardDataValid, rewardError } = buildRewards(taskCfg.reward, itemNameMap);
  const scoreRewards = rewards.filter((reward) => reward.itemId === CYCLIC_NOTE_SCORE_ITEM_ID);
  // A missing, duplicated, or malformed score reward cannot be compared safely.
  const rewardScoreCount = rewardDataValid
    && scoreRewards.length === 1
    && isSafeNonNegativeInteger(scoreRewards[0].count)
    ? scoreRewards[0].count
    : null;
  const { quality, qualityText } = qualityFromTaskConfig(taskCfg);

  return {
    slotIndex,
    taskId,
    status,
    statusText: statusTextFor(status),
    quality,
    qualityText,
    type: toFiniteNumberOrNull(taskCfg.type),
    group: toFiniteNumberOrNull(taskCfg.group),
    color: toFiniteNumberOrNull(taskCfg.color),
    current,
    target,
    displayProgress,
    progressText: target != null
      ? `${displayProgress != null ? displayProgress : "-"}/${target}`
      : "-",
    received,
    canReceive,
    desc: renderTaskDesc(getMapValue(config.taskType, taskCfg.type)?.desc || "", taskCfg.value),
    rewards,
    rewardText,
    rewardDataValid,
    rewardError,
    rewardScoreCount,
  };
}

export function validateActiveSnapshot({
  selectionError,
  batchId,
  taskList,
  taskSlots,
  authoritativeProgress,
  authoritativeRecvMap,
}) {
  if (selectionError) return selectionError;
  if (!isSafePositiveInteger(batchId)) return "invalid-batch-id";
  if (!authoritativeProgress.authoritativeMapPresent || !authoritativeProgress.authoritativeRecordPresent) {
    return "missing-authoritative-task-record";
  }
  if (!authoritativeProgress.authoritativeFieldPresent) return "missing-authoritative-task-progress";
  if (!authoritativeRecvMap.authoritativeFieldPresent) return "missing-authoritative-task-recv-map";
  if (!taskList.valid || taskList.value.length !== CYCLIC_NOTE_MAX_TASK_SLOTS) {
    return "invalid-task-slot-count";
  }
  const taskIds = new Set();
  for (const slot of taskSlots) {
    if (
      !isSafePositiveInteger(slot?.taskId)
      || taskIds.has(slot.taskId)
      || !isSafePositiveInteger(slot?.type)
      || !isSafeNonNegativeInteger(slot?.current)
      || !isSafePositiveInteger(slot?.target)
      || slot?.rewardDataValid !== true
      || !isSafeNonNegativeInteger(slot?.rewardScoreCount)
    ) {
      return "invalid-task-slot";
    }
    taskIds.add(slot.taskId);
  }
  return null;
}
