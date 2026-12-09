import { toFiniteNumber, toPositiveInteger, unknown, known } from "./experience-settlement-common.mjs";
import { itemAmount } from "./experience-settlement-config.mjs";
import { getNobleExperienceAdd } from "./experience-settlement-noble.mjs";
import { getCultivate, getFlowerSkillValue } from "./experience-settlement-estimators-order.mjs";

export function estimateHarvest(arg, syncValue, config, nowMs) {
  const landId = toPositiveInteger(arg?.landId);
  const land = syncValue?.usrLandTot?.usrLand?.landMap?.[landId]
    ?? syncValue?.usrLandTot?.usrLand?.landMap?.[String(landId)]
    ?? null;
  const flowerId = toPositiveInteger(land?.flowerId);
  const cultivate = flowerId ? getCultivate(syncValue, flowerId) : null;
  const flowerLevel = toPositiveInteger(cultivate?.lvl ?? land?.lvl);
  if (!landId || !land || !flowerId || !flowerLevel) {
    return unknown("harvest-state-missing", {
      landId: landId ?? null,
      flowerId: flowerId ?? null,
      flowerLevel: flowerLevel ?? null,
    });
  }
  const exactKey = `${flowerId}${String(flowerLevel).padStart(2, "0")}`;
  const exact = config.flowerLevelExact.get(exactKey);
  const base = config.flowerLevelExact.get(String(flowerId));
  const levelCfg = config.flowerLevelCfg.get(flowerLevel);
  const baseExp = toFiniteNumber(
    exact?.harvestExp ?? base?.harvestExp ?? levelCfg?.harvestExp,
    null,
  );
  const configSource = exact?.harvestExp != null
    ? "exact"
    : base?.harvestExp != null
      ? "flower-base"
      : levelCfg?.harvestExp != null
        ? "level-config"
        : "missing";
  if (baseExp == null) {
    return unknown("harvest-config-missing", {
      landId,
      flowerId,
      flowerLevel,
    });
  }
  const flowerSkillExpAdd = getFlowerSkillValue(syncValue, flowerId, config);
  const flowerAdjustedExp = Math.round(baseExp * (1 + flowerSkillExpAdd));
  const globalExpAdd = getNobleExperienceAdd(syncValue, config, nowMs);
  return {
    known: true,
    minExp: Math.max(0, flowerAdjustedExp),
    maxExp: Math.max(0, Math.ceil(flowerAdjustedExp * (1 + globalExpAdd))),
    source: "flower-level-harvest-exp",
    details: {
      landId,
      flowerId,
      flowerLevel,
      baseExp,
      flowerSkillExpAdd,
      globalExpAdd,
      configSource,
    },
  };
}

export function estimateTeamOrderReward(syncValue, config, nowMs) {
  const order = syncValue?.orderTeamTot?.orderTeam ?? null;
  const orderNum = toPositiveInteger(order?.orderNum);
  const orderConfig = config.teamOrder.orders.get(orderNum);
  const baseExp = toFiniteNumber(config.teamOrder.rewardBaseExperience, null);
  const magnification = toFiniteNumber(orderConfig?.magnification, null);
  if (!order || !orderNum || baseExp == null || magnification == null) {
    return unknown("team-order-reward-state-missing", {
      orderNum: orderNum ?? null,
    });
  }
  const pendingExp = itemAmount(order.rwd);
  const nobleAdd = getNobleExperienceAdd(syncValue, config, nowMs);
  const withNoble = Math.round((baseExp + pendingExp) * (1 + nobleAdd));
  const total = Math.round(withNoble * magnification / 100);
  return known(total, "team-order-reward-config", {
    orderNum,
    baseExp,
    pendingExp,
    nobleAdd,
    magnification,
  });
}

export function currentMainTaskId(syncValue, arg) {
  return toPositiveInteger(
    arg?.taskId
      ?? arg?.id
      ?? syncValue?.taskTot?.main?.curTaskId
      ?? syncValue?.taskTot?.main?.taskId
      ?? syncValue?.taskTot?.main?.id
      ?? syncValue?.taskMainTot?.taskMain?.taskId
      ?? syncValue?.taskMainTot?.taskMain?.id
      ?? syncValue?.taskMain?.taskId
      ?? syncValue?.taskMain?.id,
  );
}

export function currentCyclicNoteTaskId(syncValue, arg) {
  return toPositiveInteger(
    arg?.taskId
      ?? arg?.id
      ?? arg?.cfgId
      ?? syncValue?.actCyclicNoteTot?.actCyclicNote?.taskId
      ?? syncValue?.actCyclicNoteTot?.actCyclicNote?.cfgId,
  );
}

function findCyclicStoryActivity(syncValue, batchId) {
  const map = syncValue?.actTot?.map;
  if (!map || typeof map !== "object") return null;
  const requestedBatchId = toPositiveInteger(batchId);
  const activities = Object.values(map).filter((act) => {
    const activityType = toPositiveInteger(
      act?.tmpType ?? act?.tmpId ?? act?.d?.tmpType ?? act?.d?.tmpId,
    );
    if (activityType !== 4003) return false;
    if (!requestedBatchId) return true;
    return toPositiveInteger(act?.batchId ?? act?.d?.batchId) === requestedBatchId;
  });
  return activities.find((act) => Number(act?.phase ?? act?.d?.phase) === 2) || activities[0] || null;
}

// 每日任务领取会真实涨经验，但配置里的 c_task_dly.rewards 经验项远小于服务端实际发放
// （实测 [2,120] 的任务一次给 5909 经验），无法用配置精确预测。
// 这里给一个显式的“允许上限”，只要实际不超过它就不算未预期；一旦超过，经验保护照旧停止流程。
export const DAILY_TASK_EXP_ALLOWANCE_DEFAULT = 30000;

function getDailyTaskExpAllowance() {
  const raw = Number(process.env.DAILY_TASK_EXP_ALLOWANCE);
  if (Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
  return DAILY_TASK_EXP_ALLOWANCE_DEFAULT;
}

export function estimateDailyTaskReward(iface, arg = {}) {
  const allowance = getDailyTaskExpAllowance();
  return {
    known: true,
    minExp: 0,
    maxExp: allowance,
    source: "daily-task-exp-allowance",
    details: {
      iface,
      taskId: toFiniteNumber(arg?.id, null),
      boxIdx: toFiniteNumber(arg?.idx, null),
      allowance,
      basis: "server-observation: c_task_dly rewards under-report granted experience",
    },
  };
}

export function estimateCyclicStoryOrder(arg, syncValue, config) {
  const batchId = toPositiveInteger(arg?.batchId);
  const orderIdx = toFiniteNumber(arg?.orderIdx, null);
  const act = findCyclicStoryActivity(syncValue, batchId);
  const data = act?.ext?.cyclicStory || act?.d?.ext?.cyclicStory;
  const info = orderIdx == null
    ? null
    : data?.orderInfo?.[orderIdx] ?? data?.orderInfo?.[String(orderIdx)] ?? null;
  const orderId = toPositiveInteger(info?.orderId, 1);
  const flowerId = toPositiveInteger(info?.flowerId);
  const order = config.cyclicStories.get(orderId);
  const flower = config.flowers.get(flowerId);
  const expOrderNum = toFiniteNumber(data?.expOrderNum, null);
  const expOrderMax = toFiniteNumber(config.cyclicStory?.expOrderMax, null);
  const expValue = toFiniteNumber(config.cyclicStory?.expValue, null);
  const details = {
    batchId: batchId ?? toPositiveInteger(act?.batchId ?? act?.d?.batchId),
    orderIdx,
    orderId,
    flowerId,
    flowerExperience: toFiniteNumber(flower?.experience, null),
    cost: toFiniteNumber(order?.cost, null),
    expOrderNum,
    expOrderMax,
    expValue,
  };

  if (!act || !info || orderIdx == null || !order || !flower) {
    return unknown("cyclic-story-order-state-missing", details);
  }
  if (expOrderNum == null || expOrderMax == null || expValue == null) {
    return unknown("cyclic-story-experience-state-missing", details);
  }
  if (expOrderNum >= expOrderMax) {
    return known(0, "cyclic-story-order-config", details);
  }
  if (details.flowerExperience == null || details.cost == null) {
    return unknown("cyclic-story-experience-config-missing", details);
  }
  return known(
    Math.ceil(details.flowerExperience * details.cost * expValue),
    "cyclic-story-order-config",
    details,
  );
}

/**
 * 邮件领取（gs.mail.pick / pickOneKey）的经验上界估算。
 *
 * 依据见 runtime/tmp/module-patch/impl-mail.md §7：
 * - 经验 = 道具 id 2（c_item#2 name="经验"），邮件附件 IMail.items = [[itemId, count], ...]；
 * - 本地 c_rwd 152 行邮件分组里含 [2,*] 的 = 0 行，但服务端运行期 IMailTmp.items / IMailAll.items
 *   允许任意 itemId，本地包证否不了线上当时的附件 → 必须按"可能有经验"估上界，不能按 0 放行；
 * - 取「服务端 items 求和」与「c_rwd 该模板分组求和」的**较大值**作为上界（只会更保守）；
 * - 找不到邮件或列表不可读 → unknown（经验保护 fail-closed，本轮不领这封）。
 */
