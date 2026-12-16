import { TASK_EXTRA_IFACES, DEFAULT_TASK_WEEK_PROGRESS_TYPE, toNumber, isPlainObject, mapValue, firstObject, parseTimeMs, isSameLocalWeek } from "./task-extra-config.mjs";

export function claimedNumberSet(map) {
  const out = new Set();
  if (!isPlainObject(map)) return out;
  for (const [key, value] of Object.entries(map)) {
    if (!value) continue;
    const number = toNumber(key, null);
    if (number != null) out.add(number);
  }
  return out;
}

export function claimedIndexSet(list) {
  const out = new Set();
  for (const value of Array.isArray(list) ? list : []) {
    const number = toNumber(value, null);
    if (number != null) out.add(number);
  }
  return out;
}

/**
 * 从登录同步包里读账本（不需要额外请求）：
 *   taskTot.week.progress[3026] -> 本周活跃度；taskTot.week.recvMap -> 已领档位；
 *   taskTot.week.uTime          -> 跨周判定（不在本周 => 客户端已重置 => 进度/已领清零）
 *   roadGrow.score              -> 成长积分；roadGrow.gradeRecord -> 已领宝箱下标
 * 账本缺失 => known=false，调用方必须保守跳过（不领）。
 */
export function getTaskExtraProgress(sync, options = {}) {
  const nowMs = toNumber(options.nowMs, Date.now());
  const progressType = toNumber(options.progressType, DEFAULT_TASK_WEEK_PROGRESS_TYPE);
  const taskTot = firstObject(sync, ["taskTot", "$taskTot"]);
  const week = firstObject(taskTot, ["week", "$week"]);
  const weekKnown = isPlainObject(week);
  const progressMap = isPlainObject(week?.progress) ? week.progress : null;
  const recvMap = isPlainObject(week?.recvMap) ? week.recvMap : null;
  const sameWeek = isSameLocalWeek(week?.uTime, nowMs);
  const resetByWeek = weekKnown && sameWeek === false;
  const rawActivity = progressMap ? toNumber(mapValue(progressMap, progressType), null) : null;
  const roadGrow = firstObject(sync, ["roadGrow", "$roadGrow"]);
  const boxKnown = isPlainObject(roadGrow);
  // 服务端按 schema 省略零值字段：roadGrow 存在但 score 缺失 = 0 分、gradeRecord 缺失 = 一个都没领。
  // 客户端同样按 (d.score||0)/(d.gradeRecord||[]) 处理；这里对齐，避免把「0 分」误显示成「未知」。
  const score = boxKnown ? toNumber(roadGrow?.score, 0) : toNumber(roadGrow?.score, null);
  const gradeRecord = Array.isArray(roadGrow?.gradeRecord)
    ? roadGrow.gradeRecord
    : (boxKnown ? [] : null);
  return {
    week: {
      known: weekKnown,
      resetByWeek,
      // 跨周 => 客户端已把 progress 清零，这里按 0 处理（不是"未知"）。
      activity: resetByWeek ? 0 : rawActivity,
      activityKnown: resetByWeek || rawActivity != null,
      claimedIds: resetByWeek ? new Set() : claimedNumberSet(recvMap),
      // 防御：schema 声明 recvMap 键是 type，客户端代码按 taskId 索引。两种写法都当已领，
      // 只会导致少领，不会重发（请求纪律优先）。
      claimedCountByType: resetByWeek ? null : toNumber(mapValue(recvMap, progressType), null),
      uTimeMs: parseTimeMs(week?.uTime),
      sourcePath: weekKnown ? "taskTot.week" : null,
    },
    roadGrow: {
      known: boxKnown,
      score,
      scoreKnown: score != null,
      claimedIdx: claimedIndexSet(gradeRecord),
      recordKnown: gradeRecord != null,
      sourcePath: boxKnown ? "roadGrow" : null,
    },
  };
}

export function buildWeekEntries(config, progress, settings) {
  const week = progress.week;
  return config.week.tiers.map((tier) => {
    const claimed = week.known && (week.claimedIds.has(tier.id)
      || (tier.idx != null && week.claimedCountByType != null
        && tier.idx <= week.claimedCountByType));
    const reached = week.activityKnown ? week.activity >= tier.threshold : null;
    const claimable = week.known && week.activityKnown && settings.claimTaskWeekReward
      && !claimed && reached === true;
    return {
      taskId: tier.id,
      idx: tier.idx,
      threshold: tier.threshold,
      desc: tier.desc,
      items: tier.items,
      itemsText: tier.itemsText,
      claimed,
      reached,
      activity: week.activity,
      claimable,
      reason: !week.known
        ? "progress-unknown"
        : !week.activityKnown
          ? "activity-unknown"
          : claimed
            ? "already-claimed"
            : reached === false
              ? "activity-not-reached"
              : settings.claimTaskWeekReward ? "ready" : "setting-disabled",
    };
  });
}

export function buildBoxEntries(config, progress, settings) {
  const roadGrow = progress.roadGrow;
  return config.boxes.map((box) => {
    const claimed = roadGrow.known && roadGrow.claimedIdx.has(box.idx);
    const reached = roadGrow.scoreKnown ? roadGrow.score >= box.threshold : null;
    const claimable = roadGrow.known && roadGrow.scoreKnown && roadGrow.recordKnown
      && settings.claimRoadGrowBoxReward && !claimed && reached === true;
    return {
      boxIdx: box.idx,
      threshold: box.threshold,
      items: box.items,
      itemsText: box.itemsText,
      claimed,
      reached,
      score: roadGrow.score,
      claimable,
      reason: !roadGrow.known
        ? "progress-unknown"
        : !roadGrow.scoreKnown
          ? "score-unknown"
          : !roadGrow.recordKnown
            ? "record-unknown"
            : claimed
              ? "already-claimed"
              : reached === false
                ? "score-not-reached"
                : settings.claimRoadGrowBoxReward ? "ready" : "setting-disabled",
    };
  });
}

export function toWeekAction(entry) {
  return {
    kind: "taskWeek",
    iface: TASK_EXTRA_IFACES.taskWeekRecv,
    args: { id: entry.taskId },
    key: "taskWeek:" + entry.taskId,
    taskId: entry.taskId,
    threshold: entry.threshold,
    items: entry.items,
    itemsText: entry.itemsText,
    reason: "task-week-tier-unclaimed",
  };
}

export function toBoxAction(entry) {
  return {
    kind: "roadGrowBox",
    iface: TASK_EXTRA_IFACES.roadGrowRecvBox,
    args: { idx: entry.boxIdx },
    key: "roadGrowBox:" + entry.boxIdx,
    boxIdx: entry.boxIdx,
    threshold: entry.threshold,
    items: entry.items,
    itemsText: entry.itemsText,
    reason: "road-grow-box-unclaimed",
  };
}
