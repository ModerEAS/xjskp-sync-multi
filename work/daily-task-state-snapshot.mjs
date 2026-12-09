import { STATE_PATHS, toNumber, getMapValue, hasMapKey } from "./daily-task-config.mjs";

export function getDailyTaskState(sync) {
  for (const path of STATE_PATHS) {
    let cur = sync;
    let ok = true;
    for (const key of path) {
      if (!cur || typeof cur !== "object") {
        ok = false;
        break;
      }
      cur = cur[key];
    }
    if (ok && cur && typeof cur === "object") {
      return { state: cur, sourcePath: path.join(".") };
    }
  }
  return { state: null, sourcePath: null };
}

export function readScore(state) {
  const score = toNumber(state?.score, null);
  return score == null || score < 0 ? null : score;
}

export function readClaimedBoxIdx(state) {
  const boxes = state?.boxes;
  const claimed = new Set();
  if (Array.isArray(boxes)) {
    boxes.forEach((value, index) => {
      if (value) claimed.add(index);
    });
    return claimed;
  }
  if (boxes && typeof boxes === "object") {
    for (const [key, value] of Object.entries(boxes)) {
      const idx = toNumber(key, null);
      if (idx == null) continue;
      if (value === false || value == null) continue;
      claimed.add(idx);
    }
  }
  return claimed;
}

export function buildTasks(state, config) {
  const taskMap = state?.taskMap && typeof state.taskMap === "object" ? state.taskMap : null;
  const progress = state?.progress && typeof state.progress === "object" ? state.progress : {};
  const recvMap = state?.recvMap && typeof state.recvMap === "object" ? state.recvMap : {};
  if (!taskMap) {
    return {
      tasks: [],
      assigned: false,
      assignedTaskIds: [],
      progress,
      recvMap,
    };
  }
  const tasks = [];
  for (const [rawId, entry] of Object.entries(taskMap)) {
    const id = toNumber(rawId, null);
    if (id == null) continue;
    const cfg = config.tasks.get(String(id)) || null;
    const type = toNumber(cfg?.type, null);
    const targetValue = toNumber(entry?.targetCnt, null)
      ?? (Array.isArray(cfg?.value) ? toNumber(cfg.value[0], null) : null);
    const curValue = type != null ? toNumber(getMapValue(progress, type), 0) : 0;
    const received = type != null
      ? hasMapKey(recvMap, type) || hasMapKey(recvMap, id)
      : hasMapKey(recvMap, id);
    const known = Boolean(cfg) && type != null && targetValue != null && targetValue > 0;
    const complete = known && curValue >= targetValue;
    const desc = cfg?.desc || "";
    tasks.push({
      id,
      type,
      desc,
      descText: desc.replace(/\$\{value\}/g, targetValue == null ? "-" : String(targetValue)),
      targetValue,
      curValue,
      remainingValue: known ? Math.max(0, targetValue - curValue) : null,
      progressText: known ? `${Math.min(curValue, targetValue)}/${targetValue}` : "-",
      score: toNumber(cfg?.score, null),
      rewards: cfg?.rewards || [],
      known,
      received,
      complete,
      canReceive: known && complete && !received,
      reason: !known
        ? "config-missing"
        : received
          ? "already-received"
          : complete
            ? "ready"
            : "in-progress",
    });
  }
  tasks.sort((a, b) => {
    if (a.canReceive !== b.canReceive) return a.canReceive ? -1 : 1;
    const idxA = toNumber(config.tasks.get(String(a.id))?.idx, 999);
    const idxB = toNumber(config.tasks.get(String(b.id))?.idx, 999);
    return idxA - idxB;
  });
  return {
    tasks,
    assigned: true,
    assignedTaskIds: tasks.map((task) => task.id),
    progress,
    recvMap,
  };
}
