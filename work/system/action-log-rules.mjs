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
import { CHECK_STEP_LABELS, SILENT_STEPS } from "./action-log-rule-tables.mjs";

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
  "video-share": "看视频/分享",
  "level-reward": "等级奖励",
  check: "检查",
  other: "其他",
};

const ACTION_RULES = {
  // Batch 4：统一执行器的通用动作日志。具体业务 step（如 benefitBoxReceived）仍有自己的规则；
  // 这里只兜底「只带 kind/iface/items 的新式动作」，按 step 精确匹配，不会盖掉老规则。
  actionExecuted: {
    kind: "other",
    describe(block) {
      const kindText = KIND_TEXT[block.kind] || "动作";
      const iface = typeof block.iface === "string" && block.iface ? "（" + block.iface + "）" : "";
      const items = typeof block.items === "string" && block.items.trim() ? "：" + block.items.trim() : "";
      return { label: "执行" + kindText + iface + items, status: "ok" };
    },
  },
  actionFailed: {
    kind: "other",
    describe(block) {
      const kindText = KIND_TEXT[block.kind] || "动作";
      const iface = typeof block.iface === "string" && block.iface ? "（" + block.iface + "）" : "";
      return {
        label: kindText + iface + "执行失败：" + (humanizeActionError(block.message) || "未知错误"),
        status: "error",
      };
    },
  },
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
  freeWaterReceive: {
    kind: "water",
    describe(block) {
      const syncState = typeof block.syncState === "string" ? block.syncState : null;
      const before = numberOrNull(block.beforeWaterDropCount);
      const after = numberOrNull(block.afterWaterDropCount);
      const hasPair = before != null && after != null;
      // 旧日志可能没有 syncState；有前后数值且确实变化也可以直接展示。
      const synced = syncState === "synced" || (syncState == null && hasPair && before !== after);
      if (syncState === "unchanged") {
        return { label: "领取免费水滴未生效", status: "skipped" };
      }
      const effects = [];
      if (synced) pushRangeEffect(effects, "水滴", before, after);
      const pending = syncState === "pending-water-sync";
      return {
        label: pending ? "领取免费水滴（水滴结果等待同步确认）" : "领取免费水滴",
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
    describe(block, context) {
      const upgraded = numberOrNull(block.upgradedCount) || 0;
      const failed = numberOrNull(block.failedCount) || 0;
      if (upgraded === 0 && failed === 0) {
        return { label: "本轮没有可升级的花朵", status: "skipped" };
      }
      const effects = [];
      if (upgraded > 0) {
        const evidence = context?.takeFlowerUpgradeEvidence?.(block);
        if (evidence) {
          pushRangeEffect(effects, "金币", evidence.beforeGold, evidence.afterGold);
          pushRangeEffect(effects, "花精华", evidence.beforeEssence, evidence.afterEssence);
        }
      }
      return {
        label: "升级花朵 " + upgraded + " 次" + (failed ? "（失败 " + failed + " 次）" : ""),
        status: failed > 0 && upgraded === 0 ? "error" : "ok",
        effects,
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
        // 免费催熟不花费资源；有可催熟地块时确认没有资源变化。
        knownNoChange: near > 0,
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
      if (block.success === true) {
        // 成功拒绝不会发花坊币或其他资源奖励；不是「未知」。
        if (block.type === "rejectCustomerOrder") return { label, status: "ok", knownNoChange: true };
        return { label, status: "ok" };
      }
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
  videoShareClaim: {
    kind: "video-share",
    describe(block) {
      return { label: "领取" + videoShareRewardName(block), status: "ok" };
    },
  },
  videoShareClaimFailed: {
    kind: "video-share",
    describe(block) {
      return {
        label: "领取" + videoShareRewardName(block) + "失败：" + humanizeActionError(block.message),
        status: "error",
        error: errorFromMessage(block.message),
      };
    },
  },
  levelRewardClaim: {
    kind: "level-reward",
    describe(block) {
      return { label: levelRewardActionLabel(block, false), status: "ok" };
    },
  },
  levelRewardClaimFailed: {
    kind: "level-reward",
    describe(block) {
      return {
        label: levelRewardActionLabel(block, true) + "：" + humanizeActionError(block.message),
        status: "error",
        error: errorFromMessage(block.message),
      };
    },
  },
  levelRewardCycleFailed: {
    kind: "level-reward",
    describe(block) {
      return {
        label: "等级奖励补领出错：" + humanizeActionError(block.message),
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

const VIDEO_SHARE_ID_NAMES = {
  2: "培育加速",
  3: "岛屿花一键收",
  4: "升级弹窗分享",
  5: "居民订单视频奖励",
  8: "商城礼包元宝",
  9: "水车视频奖励",
  10: "珍珠视频奖励",
  11: "双倍金币",
  12: "福利箱抽奖",
  13: "水滴补领",
  14: "公会视频建设",
  15: "商城礼包水滴",
  17: "活动礼包",
  18: "家族赛",
  19: "第 7 单视频奖励",
  24: "活动任务",
  32: "装饰加速",
  34: "第 8 单视频奖励",
};

const VIDEO_SHARE_SETTING_KEY_NAMES = {
  claimShopGiftbagYuanbaoVideo: "商城礼包元宝",
  claimShopGiftbagWaterVideo: "商城礼包水滴",
  claimWaterwheelVideoReward: "水车视频奖励",
  claimPearlVideoReward: "珍珠视频奖励",
  claimDoubleGoldVideo: "双倍金币",
  claimWaterSupplementVideo: "水滴补领",
  claimGuildVideoReward: "公会视频建设",
};

function videoShareRewardName(block) {
  const key = typeof block.settingKey === "string" ? block.settingKey : "";
  if (key && VIDEO_SHARE_SETTING_KEY_NAMES[key]) return VIDEO_SHARE_SETTING_KEY_NAMES[key];
  const shareId = numberOrNull(block.shareId);
  if (shareId != null && VIDEO_SHARE_ID_NAMES[shareId]) return VIDEO_SHARE_ID_NAMES[shareId];
  return shareId != null ? "视频/分享奖励 #" + shareId : "视频/分享奖励";
}

function levelRewardActionLabel(block, failed) {
  const name = block.kind === "roadGrow" ? "成长之路等级奖励" : "任务等级奖励";
  const tier = block.tier != null ? "（" + block.tier + " 级）" : "";
  const items = typeof block.items === "string" && block.items.trim() ? "：" + block.items.trim() : "";
  return failed ? "领取" + name + tier + "失败" : "领取" + name + tier + items;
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
