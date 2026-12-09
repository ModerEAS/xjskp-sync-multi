// 队列看板状态投影：队列行查找、停机/登录/陈旧状态、花笺集芳与居民订单槽位。
import { formatPhaseRemaining } from "./cyclic-story-view.js";
// 依赖由 app.js 统一注入（拆分前这些名字都是 app.js 的模块级绑定）。
let ORDINARY_RESIDENT_ORDER_SLOT_COUNT, canMutateProfileSettings, currentExperienceGuard,
  currentProfile, getProfileLastExit, getProfileRun, state, valueOrDash;
export function setDeps(next) {
  ({
    ORDINARY_RESIDENT_ORDER_SLOT_COUNT, canMutateProfileSettings, currentExperienceGuard, currentProfile,
    getProfileLastExit, getProfileRun, state, valueOrDash,
  } = next);
}

function normalizeQueueState(row) {
  if (row?.state === "blocked") return "blocked";
  if (row?.state === "pending") return "pending";
  return "idle";
}

function shouldShowCyclicNoteQueueCard(byArea) {
  const cyclicNote = state.gardenData?.cyclicNote;
  const statusOk = state.status?.ok === true;
  return statusOk || cyclicNote?.active === true || byArea.has("花笺集芳");
}

function getExperienceGuardStopInfo() {
  const profileId = currentProfile()?.id || state.selectedProfileId || null;
  const stopped = state.status?.risk?.automationStopped || state.gardenData?.summary?.automationStopped || null;
  if (!getCurrentStatusStaleInfo() && stopped?.reason === "experience-guard") {
    return {
      profileId,
      title: "经验保护检测到异常经验",
      message: stopped.message || currentExperienceGuard()?.reasonText || "已停止后续收益动作。",
      stoppedAt: stopped.stoppedAt || null,
      source: "status",
    };
  }

  const lastExit = profileId ? getProfileLastExit(profileId) : state.runtime?.lastExit || null;
  if (
    lastExit?.reason === "experience-guard"
    && (!profileId || !lastExit.profileId || lastExit.profileId === profileId)
  ) {
    return {
      profileId: lastExit.profileId || profileId,
      title: "经验保护检测到异常经验",
      message: lastExit.message || "已停止后续收益动作。",
      stoppedAt: lastExit.exitedAt || null,
      source: "runtime",
    };
  }

  return null;
}

function getLoginStopInfo() {
  const profileId = currentProfile()?.id || state.selectedProfileId || null;
  const stopped = state.status?.risk?.automationStopped || state.gardenData?.summary?.automationStopped || null;
  if (!getCurrentStatusStaleInfo() && stopped?.reason === "session-expired") {
    return {
      profileId,
      title: "已自动停止：登录态失效",
      message: stopped.message || "账号可能在手机端登录，建议先验证账号，再重新启动循环。",
      stoppedAt: stopped.stoppedAt || null,
      source: "status",
    };
  }

  const lastExit = profileId ? getProfileLastExit(profileId) : state.runtime?.lastExit || null;
  if (
    lastExit?.reason === "session-expired"
    && (!profileId || !lastExit.profileId || lastExit.profileId === profileId)
  ) {
    return {
      profileId: lastExit.profileId || profileId,
      title: "已自动停止：登录态失效",
      message: "账号可能在手机端登录，建议先验证账号，再重新启动循环。",
      stoppedAt: lastExit.exitedAt || null,
      source: "runtime",
    };
  }

  return null;
}

function getCurrentStatusStaleInfo() {
  const profileId = currentProfile()?.id || state.selectedProfileId || null;
  const statusUpdatedAt = parseStatusTime(state.status?.updatedAt);
  if (!profileId || !statusUpdatedAt) return null;
  const run = getProfileRun(profileId);
  const lastExit = getProfileLastExit(profileId);
  const referenceTimes = [
    parseStatusTime(run?.startedAt),
    parseStatusTime(lastExit?.startedAt),
    parseStatusTime(lastExit?.exitedAt),
  ].filter(Boolean);
  if (!referenceTimes.length) return null;
  const newestReference = referenceTimes.sort((a, b) => b.getTime() - a.getTime())[0];
  if (statusUpdatedAt.getTime() >= newestReference.getTime()) return null;
  return {
    profileId,
    statusUpdatedAt,
    referenceTime: newestReference,
  };
}

function parseStatusTime(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const text = String(value).trim();
  if (!text) return null;
  const parsed = new Date(text.includes("T") ? text : text.replace(" ", "T"));
  if (!Number.isNaN(parsed.getTime())) return parsed;
  const match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = "0"] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  return Number.isNaN(date.getTime()) ? null : date;
}

function findQueueRow(byArea, module) {
  const keys = [module.label, module.area, ...(module.aliases || [])].filter(Boolean);
  for (const key of keys) {
    const row = byArea.get(key);
    if (row) return row;
  }
  return null;
}

function buildCyclicNoteQueueView(row) {
  const cyclicNote = row?.cyclicNote || state.gardenData?.cyclicNote || {};
  const taskSlots = Array.isArray(cyclicNote.taskSlots) ? cyclicNote.taskSlots : [];
  const visibleTasks = Array.from({ length: 3 }, (_, index) => taskSlots[index] || ({
    slotIndex: index + 1,
    status: "empty",
    statusText: "空槽/等待服务端快照",
    desc: "暂无任务",
    progressText: "-",
    rewardText: "-",
  }));
  const pendingCount = row?.pending ?? cyclicNote.pendingReceiveActions?.length ?? 0;
  const phaseText = cyclicNote.phaseText || cyclicNotePhaseText(cyclicNote.phase);
  const statusText = row?.status || cyclicNote.reasonText || phaseText;
  const phaseRemaining = cyclicNote.timeTrusted === true
    && Number(cyclicNote.phaseEndMs) > 0
    && Number.isFinite(Number(cyclicNote.phaseRemainingMs))
    ? formatPhaseRemaining(cyclicNote.phaseRemainingMs)
    : "--:--";
  return {
    state: pendingCount > 0 ? "pending" : "idle",
    pending: valueOrDash(pendingCount),
    phase: phaseText,
    phaseRemaining,
    taskCount: String(visibleTasks.length),
    score: formatPair(cyclicNote.score, cyclicNote.scoreLimit) || "-",
    status: statusText,
    rule: row?.rule || cyclicNote.autoReceiveRule || "",
    autoHandleEnabled: currentProfile()?.settings?.autoHandleCyclicNote === true,
    autoHandleDisabled: !currentProfile() || !canMutateProfileSettings(currentProfile()?.id),
    autoCompleteEnabled: currentProfile()?.settings?.autoCompleteCyclicNoteHighestRewardTask === true,
    autoCompleteDisabled: !currentProfile()
      || !canMutateProfileSettings(currentProfile()?.id)
      || currentProfile()?.settings?.autoHandleCyclicNote !== true,
    tasks: visibleTasks.map((task, index) => ({
      slotIndex: task?.slotIndex ?? index + 1,
      taskId: task?.taskId,
      qualityText: task?.qualityText
        || (task?.quality ? `${task.quality}星` : `任务 ${valueOrDash(task?.taskId)}`),
      desc: task?.desc || "暂无任务描述",
      progressText: task?.progressText || formatPair(task?.current, task?.target) || "-",
      rewardText: task?.rewardText || "-",
      statusText: task?.statusText || task?.status || "-",
    })),
  };
}

function cyclicNotePhaseText(phase) {
  if (Number(phase) === 0) return "未开放（阶段0）";
  if (Number(phase) === 1) return "预告期（阶段1）";
  if (Number(phase) === 2) return "进行期（阶段2）";
  if (Number(phase) === 3) return "兑换期（阶段3）";
  if (Number(phase) === 4) return "已结束（阶段4）";
  return "阶段未知";
}

function buildOrdinaryResidentSlotsView(orders = [], nowMs = Date.now()) {
  const orderByBoxId = new Map(
    (Array.isArray(orders) ? orders : [])
      .map((order) => [Number(order?.boxId), order])
      .filter(([boxId]) => Number.isInteger(boxId) && boxId >= 1 && boxId <= ORDINARY_RESIDENT_ORDER_SLOT_COUNT),
  );
  const slots = Array.from({ length: ORDINARY_RESIDENT_ORDER_SLOT_COUNT }, (_, index) => {
    const boxId = index + 1;
    const order = orderByBoxId.get(boxId);
    if (!order) {
      return { boxId, mode: "empty", state: "empty", remainingSeconds: "0", requirements: [] };
    }
    if (order.refillPending) {
      const refillAtMs = Date.parse(order.cdTime);
      const remainingSeconds = Number.isFinite(refillAtMs)
        ? Math.max(0, Math.ceil((refillAtMs - nowMs) / 1000))
        : Math.max(0, Math.ceil(Number(order.remainingMs || 0) / 1000));
      return {
        boxId,
        mode: "refill",
        state: "refill",
        statusText: remainingSeconds > 0 ? "等待补位" : "等待服务端补位",
        remainingSeconds: String(remainingSeconds),
        serviceWaiting: remainingSeconds <= 0,
        requirements: [],
      };
    }
    if (order.isVideo) {
      return { boxId, mode: "video", state: "video", remainingSeconds: "0", requirements: [] };
    }
    return {
      boxId,
      mode: "order",
      state: order.canFinish ? "ready" : "blocked",
      statusText: order.canFinish ? "可完成" : "未满足",
      remainingSeconds: "0",
      requirements: (Array.isArray(order.requirements) ? order.requirements : []).map((requirement) => ({
        itemId: requirement?.itemId,
        name: requirement?.name || requirement?.flowerName || `花朵${requirement?.itemId ?? ""}`,
        need: requirement?.need ?? "-",
      })),
    };
  });
  return { slots };
}

function getMainTaskStatus() {
  return state.gardenData?.mainTaskStatus
    || state.gardenData?.ordinaryResidentOrders?.mainTaskStatusAfter
    || state.gardenData?.mainTasks
    || null;
}

function formatOrdinaryResidentGateReason(reason) {
  if (reason === "ordinary-auto-submit-disabled") return "自动提交普通居民订单开关关闭";
  if (reason === "resident-order-daily-target-reached") return "已达每日居民订单目标，当天停单（视频单仍领取）";
  if (reason === "ordinary-order-ready") return "订单自身条件满足";
  if (reason === "special-order-still-actionable") return "丝绸/建材还有可做的订单，先让路";
  if (reason === "special-order-daily-limit-not-reached") return "丝绸/建材每日上限未达到";
  if (reason === "resident-board-team-trigger-protection") return "居民订单板49/99或团队保护";
  if (reason === "ordinary-order-conditions-blocked") return "库存、视频、冷却或补位条件未满足";
  if (reason === "ordinary-no-ready-order") return "暂无可完成普通居民订单";
  return "";
}

function formatMainTaskStatus(mainTaskStatus, row) {
  if (!mainTaskStatus?.exists) return row?.status || "暂无主线任务状态";
  if (mainTaskStatus.canReceive) return "可领取：当前主线进度已达标";
  if (mainTaskStatus.taskType === 3001 && mainTaskStatus.status === "in-progress") {
    return "当前主线任务是种植任务，自动化会等土地成熟/空地出现后继续推进；当前不可领取";
  }
  if (mainTaskStatus.status === "in-progress") return `进行中：还差 ${valueOrDash(mainTaskStatus.remainingValue)} 次`;
  return mainTaskStatus.statusText || row?.status || "-";
}

function formatPair(current, total) {
  if (current === null || current === undefined) return "";
  if (total === null || total === undefined) return String(current);
  return `${current}/${total}`;
}

function stripTaskIndex(desc) {
  return String(desc || "").replace(/^\d+\./, "");
}

function shortenRule(rule) {
  return String(rule || "").replace(/^仅当前主线/, "规则：仅主线");
}

export {
  normalizeQueueState, shouldShowCyclicNoteQueueCard, getExperienceGuardStopInfo, getLoginStopInfo, getCurrentStatusStaleInfo,
  parseStatusTime, findQueueRow, buildCyclicNoteQueueView, cyclicNotePhaseText, buildOrdinaryResidentSlotsView,
  getMainTaskStatus, formatOrdinaryResidentGateReason, formatMainTaskStatus, formatPair, stripTaskIndex,
  shortenRule,
};
