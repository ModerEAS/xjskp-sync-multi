/**
 * 操作日志的“人话”文案规则表：日志 step → 中文动作句 / 状态 / 变化。
 *
 * 这是一张共享的文案词典：新增自动化 step 时，只在这里补一条规则即可，
 * 解析引擎（action-log-describe.mjs）与前端（public/action-log-view.js）不用改。
 */
import {
  errorFromMessage,
  humanizeActionError,
  numberOrNull,
  scrubMachineText,
  translateErrorCode,
} from "./action-log-text.mjs";

export const KIND_TEXT = {
  harvest: "收获",
  "fml-harvest": "花圃收获",
  plant: "种植",
  water: "浇水",
  waterwheel: "水车",
  pearl: "珍珠",
  "daily-task": "每日任务",
  "main-task": "主线任务",
  "benefit-box": "福利宝箱",
  "customer-order": "顾客订单",
  "resident-order": "居民订单",
  "special-order": "丝绸订单",
  shop: "材料商店",
  upgrade: "花朵升级",
  "flower-rack": "花架",
  "speed-up": "催熟",
  "team-order": "组团订单",
  system: "系统",
  check: "检查",
  other: "其他",
};

/** 纯噪声 step：不进列表（连“包含检查/跳过”也不显示）。 */
const SILENT_STEPS = new Set([
  "schemas", "pcAuth", "packInit", "yxtLogin", "gameLogin", "gwLogin", "gsInfo", "wsConnect",
  "gsLogin", "lazySync", "usrLandRefresh", "orderFlowerEnter", "waterDropBaselineEstablished",
  "orderStatusParsed", "orderStatusDocumentUpdated", "statusDocumentUpdated", "cycleSummary",
  "cycleRefreshStart", "cycleRefreshAfterSpeedUp", "cycleRefreshAfterHarvest",
  "postWaterRefreshAfterSpeedUp", "postWaterRefreshAfterHarvest",
  "waterSeededAfterFillEmptyRefresh", "waterSeededAfterFillEmptyPostWaterRefreshAfterHarvest",
  "waterSeededAfterFillEmptyAuthoritativeWaterDropBeforeWater",
  "waterSeededBeforePlantAuthoritativeWaterDropBeforeWater", "waterSeededBeforePlantRefresh",
  "waterSeededBeforePlantPostWaterRefreshAfterHarvest",
  "plantFillSelection", "plantFillPlan", "plantEmptyPlan", "plantSelectionParsed",
  "cycleInventoryRefreshBeforePlant", "cycleRefreshAfterFillEmpty",
  "fmlLandStatusRefresh", "fmlLandScan", "fmlLandScanIntervalBypass",
  "experienceSettlementAudit",
  "waterwheelStatusRefresh", "waterwheelEnterBeforeReceive",
  "waterwheelAuthoritativeWaterDropBeforeReceive", "waterwheelAuthoritativeWaterDropAfterReceive",
  "waterwheelAuthoritativeLandRefreshAfterReceive",
  "cyclicStoryStatusRefresh",
  "benefitBoxActionPlan", "benefitBoxStatus", "benefitBoxLazySyncAfterDraw",
  "materialShopActionPlan", "materialShopRefreshPlan",
  "specialOrderSubmitPlan", "specialOrderStockRefreshAfterRejected", "specialOrderStockLazySyncAfterRejected",
  "ordinaryResidentOrderSubmitPlan", "ordinaryResidentOrderLazySyncAfterSubmit",
  "palaceOrderSubmitPlan", "palaceOrderRefreshBeforeSubmit",
  "customerOrderActionPlan", "customerOrderCheckRecorded", "customerOrderGenBeforeAction",
  "customerOrderGenDuringWait", "customerOrderDueEvent", "customerOrderDueEventHandled",
  "customerOrderGenerationRequestStart", "customerOrderGenerationResponse",
  "customerOrderGenerationReadyForAction", "customerOrderGenerationToAction",
  "customerOrderGenerationReassessment", "customerOrderGenerationAfterFinalization",
  "customerOrderGenerationWaitReturnedEarly", "customerOrderGenAfterFinish",
  "customerOrderHistoryRecorded", "customerOrderFlowerCurrencyHistoryUpdated",
  "customerOrderLocalCleared", "customerOrderLocalKept", "customerOrderLazySyncAfterAction",
  "customerOrderAuthoritativeSyncAfterMake", "customerOrderActionRequestStart",
  "flowerOrderResponseMergeTrace", "flowerRackArtSyncPending",
  "dailyTaskActionPlan", "dailyTaskLazySyncAfterAction", "pearlDailyFreeInventoryRefresh",
  "loopSleep", "loopHeartTick", "loopIntervalConfig", "automationReady",
  "customerFlowerArtActivationRefreshBeforeAction", "cycleHeartTickStart",
  "freeWaterAuthoritativeWaterDropBeforeReceive", "mainTaskLazySyncAfterSubmit",
  "customerOrderActionStepDone",
]);

/** 检查类 step：默认折叠，打开“包含检查/跳过”后才显示。 */
const CHECK_STEP_LABELS = {
  harvestMatureSkip: "本轮没有可收获的成熟花朵",
  plantEmptySkip: "本轮没有空地需要种植",
  waterwheelReceiveSkip: "本轮没有领取水桶",
  waterwheelVideoBucketSkip: "跳过一个视频水桶",
  waterwheelMidnightFlush: "临近每日重置，处理剩余水桶",
  freeWaterReceiveSkip: "本轮没有领取免费水滴",
  waterEnoughNoReceive: "水量已够，本轮不领取",
  speedUpFreeSkip: "本轮没有临近成熟的地可以催熟",
  pearlHireSkip: "珍珠位没有空位，本轮不雇佣",
  flowerRackActionStepSkipped: "花架本轮跳过一步",
  flowerRackActionPlan: "花架计划刷新",
  materialShopRefreshStopped: "材料商店刷新已停止",
  mainTaskActionPlan: "主线任务进度刷新",
  dailyTaskStatus: "每日任务进度刷新",
  orderMilestoneStatus: "订单里程碑进度刷新",
  cyclicStoryActionPlan: "莳花纪闻计划刷新",
  cyclicNoteSkip: "花笺集芳本轮跳过",
  fmlLandHarvestSkip: "花圃本轮没有成熟作物",
  customerOrderSubmitError: "顾客订单本轮未提交",
  customerOrderFinishExperienceBlocked: "顾客订单本轮未提交（经验保护）",
  experienceGuardActionSkip: "经验保护：跳过收益动作",
  experienceGuardRefreshBeforeAction: "经验保护：执行前校准",
  experienceGuardVerifyAfterAction: "经验保护：执行后确认",
  loopAuthoritativeSnapshotLazySyncError: "权威快照同步失败",
  loopTimeCriticalGrowth: "地块临近成熟，进入关键等待",
  cyclicStorySkip: "莳花纪闻本轮跳过",
  experienceUnexpectedSettlement: "出现意外经验结算，已记录",
};

const ACTION_RULES = {
  harvestMature: {
    kind: "harvest",
    ifaces: ["gs.usrLand.harvest"],
    describe(block) {
      const requested = numberOrNull(block.requestedCount);
      const harvested = numberOrNull(block.harvestedCount);
      if (harvested > 0) {
        return {
          label: harvested === requested || requested == null
            ? "收获成熟花朵 " + harvested + " 朵"
            : "收获成熟花朵 " + harvested + " 朵（本轮可收 " + requested + " 朵）",
          status: "ok",
        };
      }
      const reason = block.blockedReason
        || (block.experienceBlocked === true ? "experience-protection-boundary" : null);
      return {
        label: "本轮未收获（可收 " + (requested ?? 0) + " 朵）：" + blockedReasonText(reason),
        status: "skipped",
      };
    },
  },
  harvestMatureError: {
    kind: "harvest",
    describe(block) {
      return {
        label: "收获失败：" + (humanizeActionError(block.message) || blockedReasonText(block.reason)),
        status: "error",
      };
    },
  },
  fmlLandHarvest: {
    kind: "fml-harvest",
    ifaces: ["gs.fmlLand.harvest"],
    describe(block) {
      const requested = numberOrNull(block.requestedCount);
      const harvested = numberOrNull(block.harvestedCount);
      return {
        label: "收获花圃作物 " + (harvested ?? 0) + "/" + (requested ?? 0) + " 块地",
        status: (harvested || 0) > 0 ? "ok" : "skipped",
      };
    },
  },
  plantEmpty: {
    kind: "plant",
    ifaces: ["gs.usrLand.plant"],
    describe(block, context) {
      return {
        label: "种下花朵 " + (block.landCount ?? 0) + " 块地",
        target: context.flowerLabel(block.flowerId),
        status: "ok",
      };
    },
  },
  plantFillEmpty: {
    kind: "plant",
    ifaces: ["gs.usrLand.plant"],
    describe(block, context) {
      const breakdown = Array.isArray(block.flowerBreakdown) ? block.flowerBreakdown : [];
      const target = breakdown
        .map((item) => context.flowerLabel(item?.flowerId) + " " + (item?.landCount ?? 0) + " 块")
        .join("、");
      return {
        label: "补种空地 " + (block.plantedCount ?? 0) + " 块地",
        target,
        status: (block.plantedCount || 0) > 0 ? "ok" : "skipped",
      };
    },
  },
  waterSeededGroup: {
    kind: "water",
    ifaces: ["gs.usrLand.water"],
    describe(block) {
      const effects = [];
      pushRangeEffect(effects, "水滴", block.beforeWaterDropCount, block.waterDropTargetCount);
      return {
        label: "浇水 " + (block.wateredCount ?? 0) + " 块地",
        status: (block.wateredCount || 0) > 0 ? "ok" : "skipped",
        effects,
      };
    },
  },
  waterwheelReceive: {
    kind: "waterwheel",
    ifaces: ["gs.waterwheel.recv"],
    describe(block) {
      const effects = [];
      pushRangeEffect(effects, "水滴", block.beforeWaterDropCount, block.afterWaterDropCount);
      pushRangeEffect(effects, "剩余水桶", block.beforeRemainingBucketCount, block.afterRemainingBucketCount);
      pushRangeEffect(effects, "已存水桶", block.beforeStoredBucketCount, block.afterStoredBucketCount);
      return {
        label: block.bucketNo != null ? "领取水车水桶 #" + block.bucketNo : "领取水车水桶",
        status: "ok",
        effects,
      };
    },
  },
  pearlRecvOneKey: {
    kind: "pearl",
    describe(block) {
      return { label: "珍珠一键领取 " + (block.receivedCount ?? 0) + " 次", status: "ok" };
    },
  },
  pearlDailyFreeReceived: {
    kind: "pearl",
    describe(block) {
      return { label: "领取每日免费雇佣卡 " + (block.hireItemCount ?? 0) + " 张", status: "ok" };
    },
  },
  materialShopBuyDone: {
    kind: "shop",
    describe(block) {
      const effects = [];
      const price = numberOrNull(block.priceNum);
      if (price != null) {
        effects.push({
          label: block.priceItemName || "花费",
          from: null,
          to: null,
          delta: -price,
          text: (block.priceItemName || "花费") + " -" + price,
        });
      }
      return {
        label: "购买材料 " + (block.itemName || "") + " ×" + (block.itemNum ?? 1),
        target: block.itemName || "",
        status: "ok",
        effects,
      };
    },
  },
  flowerUpgrade: {
    kind: "upgrade",
    describe(block) {
      const upgraded = numberOrNull(block.upgradedCount) || 0;
      const failed = numberOrNull(block.failedCount) || 0;
      if (upgraded === 0 && failed === 0) {
        return { label: "本轮没有可升级的花朵", status: "skipped" };
      }
      return {
        label: "升级花朵 " + upgraded + " 次" + (failed ? "（失败 " + failed + " 次）" : ""),
        status: failed > 0 && upgraded === 0 ? "error" : "ok",
      };
    },
  },
  speedUpFree: {
    kind: "speed-up",
    ifaces: ["gs.usrLand.speedUpFree"],
    describe(block) {
      const near = numberOrNull(block.nearCount) || 0;
      return {
        label: near > 0 ? "免费催熟 " + near + " 块地" : "本轮没有催熟",
        status: near > 0 ? "ok" : "skipped",
      };
    },
  },
  specialOrderSubmitted: {
    kind: "special-order",
    describe(block) {
      return { label: orderLabel(block.kind), status: "ok" };
    },
  },
  specialOrderStockRejected: {
    kind: "special-order",
    describe(block) {
      const rejection = block.stockRejection || {};
      const need = numberOrNull(rejection.need);
      const have = numberOrNull(rejection.currentHave);
      const stockText = need != null && have != null
        ? "还差 " + Math.max(0, need - have) + " 朵"
        : "花朵不够";
      return {
        label: orderLabel(block.kind) + "被服务端拒绝：" + (block.statusText || "库存不足") + "（" + stockText + "）",
        status: "error",
        error: {
          code: rejection.code != null ? String(rejection.code) : null,
          text: translateErrorCode(rejection.code) || "库存不足",
        },
      };
    },
  },
  specialOrderSubmitFailed: {
    kind: "special-order",
    describe(block) {
      return {
        label: orderNoun(block.kind) + "提交失败：" + humanizeActionError(block.message),
        status: "error",
        error: errorFromMessage(block.message),
      };
    },
  },
  ordinaryResidentOrderSubmitted: {
    kind: "resident-order",
    describe(block) {
      return {
        label: "提交普通居民订单" + (block.boxId != null ? "（箱子 " + block.boxId + "）" : ""),
        status: "ok",
      };
    },
  },
  ordinaryResidentOrderSubmitFailed: {
    kind: "resident-order",
    describe(block) {
      return {
        label: "普通居民订单提交失败：" + humanizeActionError(block.message),
        status: "error",
        error: errorFromMessage(block.message),
      };
    },
  },
  customerOrderActionResponse: {
    kind: "customer-order",
    describe(block) {
      const label = customerOrderActionLabel(block.type);
      if (block.success === true) return { label, status: "ok" };
      const reason = humanizeActionError(block.warn || block.message);
      if (block.failureCategory === "experience-guard-blocked") {
        return {
          label: label + "被跳过：" + (reason || "经验保护中"),
          status: "skipped",
          error: { code: null, text: failureCategoryText(block.failureCategory) },
        };
      }
      return {
        label: label + "失败：" + (reason || "服务端未接受"),
        status: "error",
        error: { code: null, text: failureCategoryText(block.failureCategory) },
      };
    },
  },
  benefitBoxReceived: {
    kind: "benefit-box",
    describe() {
      return { label: "领取福利宝箱", status: "ok" };
    },
  },
  dailyTaskReceived: {
    kind: "daily-task",
    describe(block) {
      return {
        label: "领取每日任务奖励" + (block.taskId != null ? "（任务 " + block.taskId + "）" : ""),
        status: "ok",
      };
    },
  },
  dailyTaskBoxReceived: {
    kind: "daily-task",
    describe(block) {
      const index = numberOrNull(block.boxIdx);
      return {
        label: "领取每日任务宝箱" + (index != null ? " #" + (index + 1) : ""),
        status: "ok",
      };
    },
  },
  mainTaskSubmitDone: {
    kind: "main-task",
    describe(block) {
      const progress = block.curValue != null && block.targetValue != null
        ? "（进度 " + block.curValue + "/" + block.targetValue + "）"
        : "";
      return { label: "领取主线任务奖励" + progress, status: "ok" };
    },
  },
  flowerRackActionStepDone: {
    kind: "flower-rack",
    describe(block) {
      const text = scrubMachineText(block.outcomeText) || "花架操作";
      return { label: text, status: block.err ? "error" : "ok" };
    },
  },
  teamOrderExperienceHistoryUpdated: {
    kind: "team-order",
    describe(block) {
      const delta = numberOrNull(block.actualExpDelta);
      const effects = delta != null && delta !== 0
        ? [{ label: "经验", from: null, to: null, delta, text: "经验 +" + delta }]
        : [];
      return { label: "组团订单经验入账", status: "ok", effects };
    },
  },
  cycleError: {
    kind: "system",
    describe(block) {
      return { label: "本轮执行出错：" + humanizeActionError(block.message), status: "error" };
    },
  },
  loopWaitError: {
    kind: "system",
    describe(block) {
      return { label: "循环等待出错：" + humanizeActionError(block.message), status: "error" };
    },
  },
  error: {
    kind: "system",
    describe(block) {
      const message = String(block.message ?? "").trim();
      if (message) return { label: "自动化已停止：" + scrubMachineText(message), status: "error" };
      return { label: "自动化出错：" + (humanizeActionError(block.rawMessage) || "原因未知"), status: "error" };
    },
  },
  customerOrderGenDuringWaitError: {
    kind: "customer-order",
    describe(block) {
      return {
        label: "等待顾客订单刷新时出错：" + humanizeActionError(block.message),
        status: "error",
        error: errorFromMessage(block.message),
      };
    },
  },
};

/**
 * 把 step 解析成规则；不认识的 step 按“检查类其他操作”处理（默认折叠）。
 * 返回 null 表示该 step 属于纯噪声，不产生条目。
 */
export function resolveStepRule(step) {
  const rule = ACTION_RULES[step];
  if (rule) {
    return { check: false, kind: rule.kind, ifaces: rule.ifaces || [], describe: rule.describe };
  }
  if (CHECK_STEP_LABELS[step]) {
    return {
      check: true,
      kind: "check",
      ifaces: [],
      describe: () => ({ label: CHECK_STEP_LABELS[step], status: "skipped", check: true }),
    };
  }
  if (SILENT_STEPS.has(step)) return null;
  return {
    check: true,
    kind: "other",
    ifaces: [],
    describe: () => ({ label: "其他操作", status: "skipped", check: true }),
  };
}

export function customerOrderActionLabel(type) {
  switch (type) {
    case "makeFlowerArt":
      return "为顾客制作花艺";
    case "finishCustomerOrder":
      return "完成顾客订单";
    case "rejectCustomerOrder":
      return "拒绝顾客订单";
    case "genCustomerOrder":
      return "刷新顾客订单";
    default:
      return "处理顾客订单";
  }
}

function orderLabel(kind) {
  if (kind === "decorate") return "提交装饰订单";
  if (kind === "ordinary") return "提交普通居民订单";
  return "提交丝绸订单";
}

/** 失败分类翻成人话，避免界面上出现 experience-guard-blocked 这类机器值。 */
function failureCategoryText(category) {
  switch (category) {
    case "experience-guard-blocked":
      return "经验保护拦截";
    case "business-rejected":
      return "服务端拒绝";
    case "network-error":
    case "network":
      return "网络异常";
    case "timeout":
      return "请求超时";
    default:
      return category ? "操作失败" : "";
  }
}

function orderNoun(kind) {
  if (kind === "decorate") return "装饰订单";
  if (kind === "ordinary") return "普通居民订单";
  return "丝绸订单";
}

function blockedReasonText(reason) {
  switch (reason) {
    case "experience-level-ceiling-breached":
      return "经验等级已达布防上限，需要重新布防";
    case "experience-protection-boundary":
      return "经验保护中（接近保护线）";
    case "no-mature-land":
      return "没有可收获的花";
    default:
      return reason ? "本轮跳过" : "本轮没有可执行作物";
  }
}

function pushRangeEffect(effects, label, fromValue, toValue) {
  const from = numberOrNull(fromValue);
  const to = numberOrNull(toValue);
  if (from == null || to == null) return;
  const delta = to - from;
  const deltaText = delta === 0 ? "" : "（" + (delta > 0 ? "+" : "") + delta + "）";
  effects.push({ label, from, to, delta, text: label + " " + from + "→" + to + deltaText });
}
