// 状态文档线：把一份同步包渲染成 HTML / Markdown / JSON 三份产物并落盘（读上一轮、写本轮）。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-6 批，单函数 1629 行 + 4 个缓存 helper），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：上一轮上下文缓存、上次落盘完成度、上次公会土地扫描时间、模块健康登记表
//    全部由调用方通过 state 注入（见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
//
// 语义提醒（勿改）：本函数是「读上一轮、写本轮」。读端 readStatusDocumentContext 带 5 分钟 TTL 缓存，
//    写端成功后 rememberStatusDocumentContext 立刻回填，所以同一进程内连续写不会把上一轮的
//    lastActionWaterDropFlow / statusMode 丢掉。这一对必须同时搬、且共用同一份 state。
//
// 两处改名（纯改名、零语义变化，原因都是与 state 形参同名会语法错）：
//   · 函数体内的局部变量 state  → gardenSnapshot（它存的是 getState(syncValue) 的结果）
//   · 四个 helper 的 state 形参统一叫 state（第 14 条硬规矩：字面必须叫 state 才被 arity 口径覆盖）
//
// 写回型状态用 state.xxx 全路径（不能解构）：lastGardenArtifactCompletion 在函数末尾被整体赋值。

import { serializePearlStatus } from "./garden-pearl-line.mjs";
import { getActiveRequestQueue } from "./request-queue.mjs";
import { describeCustomerOrderAction } from "./run-history.mjs";
import fs from "node:fs";

// 状态文档「上一轮上下文」缓存的存活时长。原来在主文件里是模块级常量，随缓存 helper 一起搬过来。
// 只读常量、不是可变状态，所以不需要 state 注入（§18.12 允许新模块放只读常量）。
const STATUS_DOCUMENT_CONTEXT_CACHE_TTL_MS = 5 * 60 * 1000;
import { summarizeAccountLevel } from "./automation-config-cache.mjs";
import {
  summarizeCyclicNoteWithResourceActionTime,
  summarizeExperienceGuard,
} from "./automation-experience-guard-line.mjs";
import { resolvePersistentCycleErrors } from "./automation-module-health.mjs";
import {
  fmtDuration,
  getStatusRefreshIntervalMs,
  remainingMs,
} from "./automation-session-ws.mjs";
import {
  formatExperienceGuardThresholdPercent,
  getCyclicNoteNaturalCompletionSetting,
  getCyclicStoryAutoSubmitSetting,
  getCyclicStoryOnlyHighestExperienceSetting,
  getOrdinaryResidentAutoSubmitSetting,
  getPearlHireItemReserveCount,
  getPearlMaxHiresPerCycle,
  getResidentOrderDailyTarget,
  getWaterwheelAutomationSetting,
} from "./automation-settings-readers.mjs";
import {
  getAutoReceiveBenefitBoxActions,
  summarizeBenefitBoxStatus,
} from "./benefit-box-state.mjs";
import {
  getCustomerOrderFlowerCurrencyRewardReleaseSetting,
  getCustomerOrderQueueSnapshot,
  loadCustomerOrderFlowerCurrencyHistoryContext,
  normalizeExplicitCustomerOrderFlowerCurrencyRewardReleaseMask,
} from "./customer-order-state.mjs";
import { planCyclicNoteNaturalCompletion } from "./cyclic-note-natural-completion.mjs";
import {
  CYCLIC_STORY_MAX_SUBMIT_PER_CYCLE,
  getAutoSubmitCyclicStoryActions,
  summarizeCyclicStoryStatus,
} from "./cyclic-story-state.mjs";
import {
  getAutoSubmitDailyTaskActions,
  summarizeDailyTaskStatus,
} from "./daily-task-state.mjs";
import { summarizeFlowerRackStatus } from "./flower-rack-state.mjs";
import {
  getFmlLandScanIntervalMs,
  summarizeFmlLandStatus,
} from "./fml-land-state.mjs";
import { summarizeFreeWaterStatus } from "./free-water-state.mjs";
import {
  formatPlantingBlockerStatus,
  getPlantingBlockersFromSummary,
  getPlantingRuleStatus,
  resolvePlantSelectionRuleText,
} from "./garden-land-plant-line.mjs";
import { getMaterialShopMidnightRefreshOptions } from "./garden-material-shop-line.mjs";
import { getPlantWaterRefillContext } from "./garden-plant-context.mjs";
import {
  buildWaterDecision,
  getDoubleGoldStatus,
  getState,
  getWaterDropStatus,
} from "./garden-resource-status.mjs";
import {
  getBag,
  getCultivatedFlowerInventory,
  getFlowerInventory,
  getGardenResourceStatus,
} from "./garden-state.mjs";
import {
  getAutoSubmitMainTaskActions,
  summarizeMainTaskStatus,
} from "./main-task-state.mjs";
import { summarizeMaterialShopStatus } from "./material-shop-state.mjs";
import {
  getAutoReceiveOrderMilestoneActions,
  getAutoSubmitCustomerOrderActions,
  getAutoSubmitOrderActions,
  getAutoSubmitOrdinaryResidentOrderActions,
  getAutoSubmitPalaceOrderActions,
  summarizeFlowerArtInventory,
  summarizeOrderCustomerStatus,
  summarizeOrderFlowerStatus,
  summarizeOrderMilestoneStatus,
  summarizeOrderPalaceStatus,
} from "./order-state.mjs";
import { getOrdinaryResidentOrderGateReason } from "./ordinary-resident-order-line.mjs";
import {
  getAutoPearlActions,
  summarizePearlStatus,
} from "./pearl-state.mjs";
import { buildLoopMeasurementsStatusView } from "./loop-measurements.mjs";
import { readProfileAutomationSettings } from "./automation-settings-normalize.mjs";
import {
  buildCultivationShareRewardStatus,
  loadCultivationShareState,
  resolveCultivationShareStatePath,
} from "./cultivation-share-reward.mjs";
import {
  buildCultivationRecvStatus,
  isCultivationRecvEnabled,
  loadCultivationRecvState,
  resolveCultivationRecvStatePath,
} from "./cultivation-recv-reward.mjs";
import {
  buildCultivationStartRecvNotBefore,
  buildOrderCultivationStatus,
  isCultivationStartEnabled,
  loadCultivationStartState,
  resolveCultivationStartStatePath,
} from "./cultivation-start-reward.mjs";
import {
  buildVipTimingStatus,
  loadVipTimingState,
  resolveVipTimingStatePath,
} from "./vip-timing-state.mjs";
import { summarizeArtifactSubmission } from "./runtime-artifact-completion.mjs";
import { buildStatusArtifactFingerprint } from "./status-artifact-fingerprint.mjs";
import { writeStatusArtifacts } from "./status-artifact-writer.mjs";
import { maskPath, redactPlainTextContent, redactStatusDocumentContents } from "./system/privacy-redaction.mjs";
import {
  CUSTOMER_ORDER_ACTION_RULE_TEXT,
  CUSTOMER_ORDER_STATUS_RULE_TEXT,
  decorateDoubleGoldStatus,
  decorateFlowerRows,
  formatCompletedCount,
  formatCustomerCheckOrders,
  formatCustomerRequirements,
  formatHistoryCustomerRequirement,
  formatNullableCount,
  formatOrderRequirements,
  getNextMatureInSeconds,
  getNextMatureTime,
  getStatusDocumentContextCacheKey,
  getStatusMode,
  getStatusPageLifecycle,
  landStatusText,
  orderAutoSubmitText,
  projectStatusDocumentContext,
  readStatusDocument,
  sortStatusFlowerInventory,
  sortUncultivatedFlowerInventory,
} from "./status-document-format.mjs";
import {
  escHtml,
  formatMaturitySeconds,
  formatPlainSeconds,
  mdCell,
} from "./status-format-html.mjs";
import {
  flowerName,
  formatDateTime,
  formatFlowerLabel,
  loadFlowerNameMap,
} from "./status-format.mjs";
import { getTimeAuthoritySnapshot } from "./time-authority.mjs";
import {
  buildLoopRefreshWaterDropFlow,
  buildWaterDropFlow,
  decorateWaterDropStatus,
} from "./water-drop-status.mjs";
import {
  getAutoWaterwheelActions,
  summarizeWaterwheelStatus,
} from "./waterwheel-state.mjs";

export function readStatusDocumentContext(jsonPath, state) {
  const cacheKey = getStatusDocumentContextCacheKey(jsonPath);
  const cached = state.statusDocumentContextCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt <= STATUS_DOCUMENT_CONTEXT_CACHE_TTL_MS) {
    return cached.context;
  }
  if (cached) state.statusDocumentContextCache.delete(cacheKey);
  const previous = readStatusDocument(jsonPath);
  if (!previous) return null;
  const context = projectStatusDocumentContext(previous);
  state.statusDocumentContextCache.set(cacheKey, { cachedAt: Date.now(), context });
  return context;
}

export function rememberStatusDocumentContext(jsonPath, status, state) {
  state.statusDocumentContextCache.set(getStatusDocumentContextCacheKey(jsonPath), {
    cachedAt: Date.now(),
    context: projectStatusDocumentContext(status),
  });
}

export function clearStatusDocumentContextCache(jsonPath = null, state) {
  if (jsonPath == null) {
    state.statusDocumentContextCache.clear();
    return;
  }
  state.statusDocumentContextCache.delete(getStatusDocumentContextCacheKey(jsonPath));
}

export function readLastActionWaterDropFlow(jsonPath, previousStatus = null, state) {
  try {
    const previous = previousStatus || readStatusDocumentContext(jsonPath, state);
    if (previous?.lastActionWaterDropFlow) return previous.lastActionWaterDropFlow;
    const previousFlow = previous?.resources?.waterDropFlow || null;
    if (previous?.statusMode === "cycle-action" && previousFlow?.mode !== "loop-refresh-snapshot") {
      return previousFlow;
    }
  } catch {}
  return null;
}

export function writeStatusDocuments(syncValue, context = {}, state) {
  const { runHistory } = state;   // runHistory 只读（DI-6 删掉了主文件的过渡别名）
  const outDir = process.env.STATUS_DOC_DIR || "outputs";
  fs.mkdirSync(outDir, { recursive: true });
  const htmlPath = process.env.STATUS_HTML_PATH || `${outDir}/garden-status.html`;
  const mdPath = process.env.STATUS_MD_PATH || `${outDir}/garden-status.md`;
  const jsonPath = process.env.STATUS_JSON_PATH || `${outDir}/garden-status.json`;
  const statusMode = getStatusMode(context);
  const automationRunId = String(process.env.XJSKP_AUTOMATION_RUN_ID || "").trim() || null;
  const automationStopped = context.summary?.automationStopped
    ? {
      ...context.summary.automationStopped,
      ...(automationRunId ? { runId: automationRunId } : {}),
    }
    : null;
  const previousStatus = statusMode === "loop-refresh" ? readStatusDocumentContext(jsonPath, state) : null;
  const localNowMs = Number.isFinite(context.nowMs) ? context.nowMs : Date.now();
  const timeAuthority = getTimeAuthoritySnapshot(syncValue?.$timeAuthority, {
    nowMs: localNowMs,
  });
  const nowMs = timeAuthority.trusted && Number.isFinite(timeAuthority.correctedNowMs)
    ? timeAuthority.correctedNowMs
    : localNowMs;
  const cyclicNoteActionTime = {
    nowMs,
    localNowMs,
    timeTrusted: timeAuthority.trusted === true && Number.isFinite(timeAuthority.correctedNowMs),
    clockSource: timeAuthority.trusted ? timeAuthority.clockSource : "local-fallback",
    timeAuthorityReason: timeAuthority.trusted ? null : (timeAuthority.rejectionReason || "no-trusted-time-authority"),
  };
  const gardenSnapshot = getState(syncValue, nowMs);
  const plantInventory = getCultivatedFlowerInventory(syncValue);
  const inventory = getFlowerInventory(syncValue);
  const now = new Date(localNowMs);
  const waterDrop = decorateWaterDropStatus(getWaterDropStatus(syncValue, nowMs));
  const waterDropCount = waterDrop.count;
  const waterDropFlow = context.summary?.waterDropFlow
    || (statusMode === "loop-refresh"
      ? buildLoopRefreshWaterDropFlow(waterDrop)
      : buildWaterDropFlow(context.summary?.waterDropBeforeWater, waterDrop, context.summary?.wateredCount));
  const lastActionWaterDropFlow = statusMode === "loop-refresh"
    ? (context.summary?.lastActionWaterDropFlow || readLastActionWaterDropFlow(jsonPath, previousStatus, state))
    : waterDropFlow;
  const plantingRule = context.summary?.plantingRule || getPlantingRuleStatus();
  const plantingBlockers = Array.isArray(context.summary?.plantingBlockers)
    ? context.summary.plantingBlockers
    : getPlantingBlockersFromSummary(context.summary || {});
  const plantingBlockerStatusText = formatPlantingBlockerStatus(plantingBlockers);
  const doubleGold = decorateDoubleGoldStatus(getDoubleGoldStatus(syncValue, nowMs));
  const resourceItems = getGardenResourceStatus(syncValue);
  const resourceList = Object.values(resourceItems);
  const flowerNames = context.flowerNames || loadFlowerNameMap();
  const decoratedInventory = sortStatusFlowerInventory(decorateFlowerRows(inventory, flowerNames, getBag(syncValue)));
  const flowerArtInventory = summarizeFlowerArtInventory(syncValue, { nameMap: flowerNames });
  const flowerRackStatus = summarizeFlowerRackStatus(syncValue, { nowMs: now.getTime(), flowerArtInventory, nameMap: flowerNames });
  const orderStatus = summarizeOrderFlowerStatus(syncValue, {
    nameMap: flowerNames,
    nowMs,
    residentOrderDailyTarget: Number.isFinite(context.residentOrderDailyTarget)
      ? context.residentOrderDailyTarget
      : getResidentOrderDailyTarget(),
  });
  const customerOrderFlowerCurrencyHistoryPath = context.customerOrderFlowerCurrencyHistoryPath
    || context.customerOrderFlowerCurrencyHistory?.historyPath
    || process.env.CUSTOMER_ORDER_FLOWER_CURRENCY_HISTORY_PATH;
  const customerOrderFlowerCurrencyHistory = customerOrderFlowerCurrencyHistoryPath
    ? loadCustomerOrderFlowerCurrencyHistoryContext(syncValue, {
      ...context,
      customerOrderFlowerCurrencyHistoryPath,
    })
    : context.customerOrderFlowerCurrencyHistory
      || loadCustomerOrderFlowerCurrencyHistoryContext(syncValue, { ...context, statusDir: outDir });
  const customerOrderRewardReleaseMask = Object.hasOwn(
    context,
    "customerOrderFlowerCurrencyRewardReleaseMask",
  )
    ? normalizeExplicitCustomerOrderFlowerCurrencyRewardReleaseMask(
      context.customerOrderFlowerCurrencyRewardReleaseMask,
    )
    : getCustomerOrderFlowerCurrencyRewardReleaseSetting().mask;
  const customerStatus = summarizeOrderCustomerStatus(syncValue, {
    nameMap: flowerNames,
    nowMs,
    customerOrderFlowerCurrencyRewardReleaseMask: customerOrderRewardReleaseMask,
    customerOrderFlowerCurrencyHistory,
  });
  const palaceStatus = summarizeOrderPalaceStatus(syncValue, { nameMap: flowerNames, nowMs });
  const mainTaskStatus = summarizeMainTaskStatus(syncValue);
  const accountLevel = summarizeAccountLevel(syncValue, { serverIdx: context.serverIdx ?? context.summary?.serverIdx });
  const experienceGuard = context.summary?.experienceGuard
    || summarizeExperienceGuard(syncValue, {
      accountLevel,
      stopped: context.summary?.automationStopped?.reason === "experience-guard",
    });
  const pearlStatus = summarizePearlStatus(syncValue, { nowMs });
  const materialShopStatus = summarizeMaterialShopStatus(syncValue, { nowMs });
  const materialShopRefreshOptions = getMaterialShopMidnightRefreshOptions();
  const fmlLandStatus = summarizeFmlLandStatus(syncValue, { nowMs });
  const plantWaterRefill = getPlantWaterRefillContext(syncValue);
  const waterRefillBlockedReason = context.summary?.waterRefillBlockedReason || null;
  const waterRefillBlockedReasonText = context.summary?.waterRefillBlockedReasonText || null;
  const waterDecision = buildWaterDecision(context.summary?.waterDecision || plantWaterRefill, {
    blockedReason: waterRefillBlockedReason,
    blockedReasonText: waterRefillBlockedReasonText,
  });
  const freeWaterStatus = summarizeFreeWaterStatus(syncValue, {
    nowMs: now.getTime(),
    waterDropThreshold: plantWaterRefill.threshold,
    plantWaterRefill,
  });
  const waterwheelAutomationSetting = getWaterwheelAutomationSetting();
  const waterwheelStatus = {
    ...summarizeWaterwheelStatus(syncValue, {
      nowMs,
      waterDropThreshold: plantWaterRefill.threshold,
      plantWaterRefill,
      autoReceiveEnabled: waterwheelAutomationSetting.effectiveAutoReceiveEnabled,
      autoReceiveDisabledReason: waterwheelAutomationSetting.reason,
      autoReceiveDisabledReasonText: waterwheelAutomationSetting.reasonText,
      skipVideoBuckets: waterwheelAutomationSetting.configuredSkipVideoBucketsEnabled,
    }),
    configuredAutoReceiveEnabled: waterwheelAutomationSetting.configuredAutoReceiveEnabled,
    effectiveAutoReceiveEnabled: waterwheelAutomationSetting.effectiveAutoReceiveEnabled,
    configuredSkipVideoBucketsEnabled: waterwheelAutomationSetting.configuredSkipVideoBucketsEnabled,
    effectiveSkipVideoBucketsEnabled: waterwheelAutomationSetting.effectiveSkipVideoBucketsEnabled,
    autoReceiveEnabled: waterwheelAutomationSetting.effectiveAutoReceiveEnabled,
    skipVideoBucketsEnabled: waterwheelAutomationSetting.effectiveSkipVideoBucketsEnabled,
    autoReceiveSettingSource: waterwheelAutomationSetting.source,
    autoReceiveDisabledReason: waterwheelAutomationSetting.reason,
    autoReceiveDisabledReasonText: waterwheelAutomationSetting.reasonText,
  };
  const ordinaryResidentAutoSubmitSetting = getOrdinaryResidentAutoSubmitSetting();
  const cyclicStoryAutoSubmitSetting = getCyclicStoryAutoSubmitSetting();
  const cyclicStoryOnlyHighestExperienceSetting = getCyclicStoryOnlyHighestExperienceSetting();
  const orderActions = getAutoSubmitOrderActions(orderStatus);
  const ordinaryResidentOrderActions = getAutoSubmitOrdinaryResidentOrderActions(orderStatus, mainTaskStatus, {
    autoSubmitEnabled: ordinaryResidentAutoSubmitSetting.ordinaryAutoSubmitEnabled,
    bypassSpecialOrderDailyLimit:
      ordinaryResidentAutoSubmitSetting.bypassSpecialOrderDailyLimit === true,
  });
  const ordinaryResidentOrderGateReason = getOrdinaryResidentOrderGateReason(
    orderStatus,
    ordinaryResidentOrderActions,
    ordinaryResidentAutoSubmitSetting,
  );
  const customerOrderActions = getAutoSubmitCustomerOrderActions(customerStatus);
  const palaceOrderActions = getAutoSubmitPalaceOrderActions(palaceStatus);
  const mainTaskActions = getAutoSubmitMainTaskActions(mainTaskStatus);
  const dailyTaskStatus = context.summary?.dailyTaskStatus
    || summarizeDailyTaskStatus(syncValue, { nowMs });
  const dailyTaskActions = getAutoSubmitDailyTaskActions(dailyTaskStatus);
  const benefitBoxStatus = context.summary?.benefitBoxStatus
    || summarizeBenefitBoxStatus(syncValue, { nowMs });
  const benefitBoxActions = getAutoReceiveBenefitBoxActions(benefitBoxStatus);
  const orderMilestoneStatus = context.summary?.orderMilestoneStatus
    || summarizeOrderMilestoneStatus(syncValue, { nowMs });
  const orderMilestoneActions = getAutoReceiveOrderMilestoneActions(orderMilestoneStatus);
  const cyclicStoryStatus = summarizeCyclicStoryStatus(syncValue, {
    autoSubmitEnabled: cyclicStoryAutoSubmitSetting.enabled,
    onlyHighestExperienceOrder: cyclicStoryOnlyHighestExperienceSetting.enabled,
  });
  const cyclicStoryActions = (cyclicStoryAutoSubmitSetting.enabled
    ? getAutoSubmitCyclicStoryActions(cyclicStoryStatus, {
      onlyHighestExperienceOrder: cyclicStoryOnlyHighestExperienceSetting.enabled,
    })
    : []
  ).slice(0, CYCLIC_STORY_MAX_SUBMIT_PER_CYCLE);
  const cyclicNoteStatus = summarizeCyclicNoteWithResourceActionTime(syncValue, {
    actionTime: cyclicNoteActionTime,
  });
  const cyclicNoteNaturalCompletion = getCyclicNoteNaturalCompletionSetting();
  const cyclicNoteNaturalPlan = cyclicNoteNaturalCompletion.enabled
    ? planCyclicNoteNaturalCompletion(cyclicNoteStatus, {
      onlyHighestRewardTask: cyclicNoteNaturalCompletion.onlyHighestRewardTask,
    })
    : null;
  const cyclicNoteActions = cyclicNoteNaturalCompletion.enabled
    ? (cyclicNoteNaturalPlan?.kind === "receive" ? cyclicNoteNaturalPlan.receives : [])
    : [];
  const decoratedCustomerOrderActions = customerOrderActions.map((action) => ({
    ...action,
    ...describeCustomerOrderAction(action),
  }));
  const customerOrderQueue = getCustomerOrderQueueSnapshot(
    customerStatus,
    decoratedCustomerOrderActions,
  );
  const waterwheelActions = getAutoWaterwheelActions(waterwheelStatus);
  const pearlHireItemReserveCount = getPearlHireItemReserveCount();
  const pearlActions = getAutoPearlActions(pearlStatus, {
    maxHires: getPearlMaxHiresPerCycle(),
    hireItemReserveCount: pearlHireItemReserveCount,
  });
  const materialShopActions = materialShopStatus.actions || [];
  const flowerRackActions = flowerRackStatus.actions || [];
  const flowerRackTargetText = `${flowerRackStatus.targetArt.name}(${flowerRackStatus.targetArt.artId})`;
  const flowerRackRuleText = `收取到期花架金币（逐件；有双倍金币或免广告卡时按 2 倍结算，否则 1 倍）；${flowerRackTargetText} 库存+可制作凑满几组就上架几组（每组 ${flowerRackStatus.targetArt.groupSize} 个，目标 ${flowerRackStatus.targetArt.targetGroups} 组；当前可凑满 ${flowerRackStatus.targetArt.sellableGroups} 组，不足目标时先上架能凑满的整组）`;
  const mainTaskDetailText = mainTaskStatus.exists
    ? `当前任务详情：任务 ${mainTaskStatus.taskId ?? "-"}，${mainTaskStatus.desc || "配置中没有任务说明"}；进度 ${mainTaskStatus.progressText}；状态 ${mainTaskStatus.statusText}；自动处理：${mainTaskStatus.actionText}。`
    : `当前任务详情：${mainTaskStatus.statusText || "暂无主线任务状态"}；当前值 ${mainTaskStatus.curValue ?? "-"}；数据来源 ${mainTaskStatus.sourcePath || "-"}${mainTaskStatus.rawFieldText ? `；原始字段 ${mainTaskStatus.rawFieldText}` : ""}。`;
  const statusPageLifecycle = getStatusPageLifecycle(context);
  const statusLifecycleProfileId = String(process.env.PROFILE_ID || "");
  const htmlRefreshSeconds = statusPageLifecycle.refreshEnabled
    ? Math.max(1, Math.ceil((getStatusRefreshIntervalMs() || 60_000) / 1000))
    : null;
  const htmlRefreshMeta = htmlRefreshSeconds == null
    ? ""
    : `  <meta http-equiv="refresh" content="${htmlRefreshSeconds}">`;
  const countdownScript = statusPageLifecycle.countdownEnabled
    ? `
  <script>
    function fmt(ms) {
      if (!Number.isFinite(ms)) return "-";
      if (ms <= 0) return "可收获";
      const total = Math.ceil(ms / 1000);
      const d = Math.floor(total / 86400);
      const h = Math.floor((total % 86400) / 3600);
      const m = Math.floor((total % 3600) / 60);
      const s = total % 60;
      if (d) return d + "天" + String(h).padStart(2, "0") + "小时" + String(m).padStart(2, "0") + "分" + String(s).padStart(2, "0") + "秒";
      return h ? h + "小时" + String(m).padStart(2, "0") + "分" + String(s).padStart(2, "0") + "秒" : m + "分" + String(s).padStart(2, "0") + "秒";
    }
    function tick() {
      const now = Date.now();
      document.querySelectorAll(".countdown").forEach((el) => {
        if (el.dataset.mature === "1") {
          el.textContent = "可收获";
          return;
        }
        const next = Number(el.dataset.nextMs || 0);
        el.textContent = next ? fmt(next - now) : "-";
      });
    }
    tick();
    let countdownTimer = setInterval(tick, 1000);
    let lifecycleTimer = null;
    let pageStopped = false;
    const profileId = ${JSON.stringify(statusLifecycleProfileId)};
    function stopPageLifecycle() {
      if (pageStopped) return;
      pageStopped = true;
      clearInterval(countdownTimer);
      if (lifecycleTimer) clearInterval(lifecycleTimer);
      document.querySelector('meta[http-equiv="refresh"]')?.remove();
      document.documentElement.dataset.statusLifecycle = "stopped";
    }
    async function pollPageLifecycle() {
      if (pageStopped || !profileId) return;
      try {
        const lifecycleUrl = "/api/profiles/"
          + encodeURIComponent(profileId)
          + "/status?full=0";
        const response = await fetch(lifecycleUrl, {
          cache: "no-store",
        });
        if (!response.ok) return;
        const status = await response.json();
        const stopped = status?.summary?.risk?.automationStopped
          || status?.projection?.garden?.summary?.automationStopped
          || status?.summary?.automationStopped;
        if (stopped?.stopped === true || stopped?.reason) stopPageLifecycle();
      } catch {}
    }
    if (profileId) {
      lifecycleTimer = setInterval(pollPageLifecycle, 5000);
      pollPageLifecycle();
    }
  </script>`
    : "";
  const recommendedFlower = gardenSnapshot.recommendation.plantFlower?.flowerId;
  const recommendedFlowerLabel = formatFlowerLabel(recommendedFlower, flowerNames);
  const selectedPlantInventory = recommendedFlower
    ? plantInventory.find((item) => item.flowerId === recommendedFlower)
    : null;
  const nextMatureTime = getNextMatureTime(gardenSnapshot.land);
  const nextMatureInSeconds = getNextMatureInSeconds(gardenSnapshot.land);
  const nextMatureText = nextMatureInSeconds == null ? "-" : fmtDuration(nextMatureInSeconds * 1000);
  const fmlLandScanIntervalMs = getFmlLandScanIntervalMs();
  const nextFmlLandScanAtMs = state.lastFmlLandScanAttemptAtMs ? state.lastFmlLandScanAttemptAtMs + fmlLandScanIntervalMs : 0;
  const nextFmlLandScanText = nextFmlLandScanAtMs ? formatDateTime(nextFmlLandScanAtMs) : "下一轮";
  const pearlHireItemText = `雇佣卡 ${pearlStatus.hireItemCount ?? "-"}`;
  const waterwheelSwitchStatusText = waterwheelStatus.effectiveAutoReceiveEnabled
    ? "领取水车水桶：开启"
    : `领取水车水桶：关闭（${waterwheelStatus.autoReceiveDisabledReasonText || "未生效"}）`;
  const waterwheelRuleText = !waterwheelStatus.effectiveAutoReceiveEnabled
    ? "领取开关未生效；仅同步水车状态，不调用 skip/recv"
    : waterwheelStatus.effectiveSkipVideoBucketsEnabled
      ? `需要种植土地组且种植前水滴少于 ${waterwheelStatus.threshold} 时，普通桶直接领取；视频桶跳过视频并领取基础水滴`
      : `需要种植土地组且种植前水滴少于 ${waterwheelStatus.threshold} 时，普通桶直接领取；保留视频桶不领取`;
  const waterwheelAutoReceiveRule = !waterwheelStatus.effectiveAutoReceiveEnabled
    ? "status sync only while bucket receive is disabled; do not call gs.waterwheel.skip or gs.waterwheel.recv"
    : waterwheelStatus.effectiveSkipVideoBucketsEnabled
      ? "only when a plantable land group exists and pre-plant water drops are below the plant refill threshold; receive normal buckets directly; for a video bucket, skip the video requirement then receive its base water drops"
      : "only when a plantable land group exists and pre-plant water drops are below the plant refill threshold; receive normal buckets directly; retain video buckets without receiving them";
  const waterwheelAutomationRow = {
    area: "水车水桶",
    pending: waterwheelActions.length,
    status: `${waterwheelSwitchStatusText}；已储存水桶 ${waterwheelStatus.storedBucketCount}/${waterwheelStatus.storedBucketMax}；今日已领取 ${waterwheelStatus.claimedBucketCount}/${waterwheelStatus.maxBucketCount}；今日剩余 ${waterwheelStatus.remainingDailyBucketCount}；下一桶 ${waterwheelStatus.nextBucketNo ?? "-"}；视频桶：${waterwheelStatus.nextBucketVideoText}；${waterwheelStatus.reasonText}`,
    rule: waterwheelRuleText,
  };
  const plantingAutomationRow = {
    area: "土地补种",
    pending: plantingBlockers.length,
    status: plantingBlockerStatusText,
    rule: plantingRule.ruleText,
  };
  const experienceGuardThresholdPercentText =
    formatExperienceGuardThresholdPercent(experienceGuard.thresholdPercent);
  const experienceGuardMode = experienceGuard.experienceGuardMode || "protect";
  const experienceGuardModeText = experienceGuardMode === "follow"
    ? "自动跟进模式（follow）"
    : "保护模式（protect）";
  const experienceGuardAutoFollowText = experienceGuardMode === "follow"
    ? `；已自动跟进 ${experienceGuard.autoFollowCount ?? 0} 次`
      + (experienceGuard.lastAutoFollow
        ? `（最近 ${experienceGuard.lastAutoFollow.fromLevel} → ${experienceGuard.lastAutoFollow.toLevel} 级）`
        : "")
    : "";
  const experienceGuardAutomationRow = {
    area: "经验保护",
    pending: experienceGuard.blocked ? 1 : 0,
    // 可审计：模式、阈值是否被忽略、自动跟进次数都写进状态文档。
    experienceGuardMode,
    autoFollowCount: experienceGuard.autoFollowCount ?? 0,
    lastAutoFollow: experienceGuard.lastAutoFollow ?? null,
    autoFollowAnomaly: experienceGuard.autoFollowAnomaly === true,
    status: `${experienceGuardModeText}：${experienceGuard.reasonText}`,
    rule: experienceGuardMode === "follow"
      ? `自动跟进模式：经验保护百分比已忽略（阈值按 0 处理），等级正常上涨自动跟进等级上限（= 自动重新布防）；安全阀保留——单次观察涨 ≥5 级、单次动作经验 ≥ 当前等级所需经验 ×10、或经验与等级自相矛盾时仍熔断，需人工重新布防${experienceGuardAutoFollowText}`
      : `${experienceGuardThresholdPercentText}%经验保护门槛：保护线为升级所需经验 × ${experienceGuardThresholdPercentText}% = ${experienceGuard.thresholdRemainingExp ?? "未知"}；已知有经验动作逐次按“当前经验 + 预测经验上界 < 升级所需经验 - 保护线”放行；到达或越过保护线仅跳过有经验动作，无经验动作继续`,
    state: experienceGuard.blocked ? "blocked" : "idle",
  };
  const cyclicNoteAutomationRow = cyclicNoteStatus.active
    ? {
      area: "花笺集芳",
      pending: cyclicNoteActions.length,
      status: !cyclicNoteStatus.executionSafe
        ? cyclicNoteStatus.reasonText
        : cyclicNoteStatus.active
        ? (cyclicNoteNaturalCompletion.enabled
          ? cyclicNoteNaturalPlan?.kind === "receive"
            ? `可领取 ${cyclicNoteActions.length} / 当前任务 ${cyclicNoteStatus.taskSlots.length}`
            : `目标 ${cyclicNoteNaturalPlan?.target?.slotIndex ?? "-"} 槽 / ${cyclicNoteNaturalPlan?.reason || "等待权威快照"}`
          : `自动执行已关闭 / 当前任务 ${cyclicNoteStatus.taskSlots.length}`)
        : cyclicNoteStatus.reasonText,
      rule: cyclicNoteNaturalCompletion.enabled
        ? (cyclicNoteNaturalCompletion.onlyHighestRewardTask
          ? "活动进行期先领取权威三槽中全部已完成任务；无完成任务时优先推进1107奖励最高的可支持任务；不使用元宝立即完成、不刷新星级、不解锁、不买礼包、不领宝箱、不进商店。"
          : "活动进行期先领取权威三槽中全部已完成任务；无完成任务时依槽位推进全部可支持任务；不使用元宝立即完成、不刷新星级、不解锁、不买礼包、不领宝箱、不进商店。")
        : "自动执行已关闭：仅展示活动与当前三槽任务进度，不自动推进或领取；不刷新星级、不解锁、不立即完成、不买礼包、不领宝箱、不进商店兑换",
      state: cyclicNoteActions.length ? "pending" : "idle",
      cyclicNote: cyclicNoteStatus,
    }
    : null;
  const cyclicStoryAutomationRow = cyclicStoryStatus.active
    ? {
      area: "莳花纪闻",
      pending: cyclicStoryActions.length,
      autoSubmitEnabled: cyclicStoryAutoSubmitSetting.enabled,
      onlyHighestExperienceOrder: cyclicStoryOnlyHighestExperienceSetting.enabled,
      status: cyclicStoryAutoSubmitSetting.enabled
        ? cyclicStoryOnlyHighestExperienceSetting.enabled
          ? `最高经验模式：可提交 ${cyclicStoryActions.length} / 当前订单 ${cyclicStoryStatus.orders.length}；经验单 ${cyclicStoryStatus.expOrderNum}/${cyclicStoryStatus.expOrderMax ?? "-"}`
          : `可提交 ${cyclicStoryActions.length} / 当前订单 ${cyclicStoryStatus.orders.length}；经验单 ${cyclicStoryStatus.expOrderNum}/${cyclicStoryStatus.expOrderMax ?? "-"}`
        : "已关闭：自动提交莳花纪闻订单开关关闭",
      rule: cyclicStoryOnlyHighestExperienceSetting.enabled
        ? "活动进行期锁定最新 enter 返回的当前3单；任一订单冷却时整轮等待，三单均结束后只提交 expectedExperience 最高的一单；最高经验单缺库存不降级；每轮最多1单；每单先过经验保护；不重随、不花元宝去冷却、不买礼包、不领进度奖励、不进商店"
        : "活动进行期仅提交倒计时结束且库存足够的当前订单；每单先过经验保护；不重随、不花元宝去冷却、不买礼包、不领进度奖励、不进商店",
      state: cyclicStoryActions.length ? "pending" : "idle",
      cyclicStory: cyclicStoryStatus,
    }
    : null;
  const automationRows = [
    experienceGuardAutomationRow,
    plantingAutomationRow,
    waterwheelAutomationRow,
    {
      area: "挑水工水滴",
      pending: freeWaterStatus.canReceive ? 1 : 0,
      status: freeWaterStatus.canReceive
        ? `水滴 ${freeWaterStatus.waterDropText}，可领取第 ${freeWaterStatus.nextReceiveNo} 次，每次 +${freeWaterStatus.receiveWaterDropCount}`
        : `${freeWaterStatus.reasonText}；今日 ${freeWaterStatus.receivedCountToday}/${freeWaterStatus.maxDailyCount}`,
      rule: `需要种植土地组且种植前水滴少于 ${freeWaterStatus.threshold} 时，只在 ${freeWaterStatus.slots.map((slot) => slot.timeWindowText).join("、")} 时间段调用挑水工领取，每天最多 ${freeWaterStatus.maxDailyCount} 次，不处理补领/广告/水车`,
    },
    {
      area: "丝绸/建材",
      pending: orderActions.length,
      status: orderActions.length ? "有可提交订单" : "暂无可提交",
      rule: "非视频/广告、材料足够、冷却结束才提交",
    },
    {
      area: "普通居民订单",
      pending: ordinaryResidentOrderActions.length,
      gateReason: ordinaryResidentOrderGateReason,
      ordinaryResidentOrderGateReason,
      ordinaryAutoSubmitEnabled: ordinaryResidentAutoSubmitSetting.ordinaryAutoSubmitEnabled,
      levelUpAutoSubmitEnabled: ordinaryResidentAutoSubmitSetting.levelUpEnabled,
      singleSampleValidationEnabled:
        ordinaryResidentAutoSubmitSetting.singleSampleValidationEnabled === true,
      specialDailyLimitBypassed:
        ordinaryResidentAutoSubmitSetting.bypassSpecialOrderDailyLimit === true,
      status: ordinaryResidentAutoSubmitSetting.singleSampleValidationEnabled
        ? `单次验证；可提交 ${orderStatus.ordinary?.readyCount ?? 0}/${orderStatus.ordinary?.total ?? 0}；本进程最多 1 轮、普通订单最多 1 笔`
        : !ordinaryResidentAutoSubmitSetting.ordinaryAutoSubmitEnabled
          ? "已关闭：自动提交普通居民订单开关关闭"
          : `开关已开启；主线仅作观测；可提交 ${orderStatus.ordinary?.readyCount ?? 0}/${orderStatus.ordinary?.total ?? 0}；丝绸上限 ${orderStatus.satin?.dailyLimitReached ? "是" : "否"}；建材上限 ${orderStatus.decorate?.dailyLimitReached ? "是" : "否"}；每日目标 ${orderStatus.residentBoard?.dailyTarget?.enabled ? `${orderStatus.residentBoard.dailyTarget.currentCount ?? "-"}/${orderStatus.residentBoard.dailyTarget.target}${orderStatus.residentBoard.dailyTarget.reached ? "（已达，停交花单；视频单仍领取）" : ""}` : "关闭"}`,
      rule: ordinaryResidentAutoSubmitSetting.singleSampleValidationEnabled
        ? "仅显式单次样本环境可旁路项目内部的丝绸/建材日上限门槛；必须同时满足单轮、单步和其他收益处理器关闭"
        : `开关开启后仅按普通居民订单自身的库存、视频、冷却、补位、每日上限、49/99及团队经验保护判断；当日完成数达到每日目标（${orderStatus.residentBoard?.dailyTarget?.enabled ? `${orderStatus.residentBoard.dailyTarget.target} 单` : "已关闭"}，账号设置“每日完成上限”可改、填 0 表示关闭）后当天停交花单（视频单奖励仍领取）；主线任务状态只展示不设门禁`,
    },
    {
      area: "宫廷订单",
      pending: palaceOrderActions.length,
      status: palaceStatus.exists
        ? `${palaceStatus.statusText}; ${palaceStatus.flowerLabel} ${palaceStatus.have ?? "-"}/${palaceStatus.need ?? "-"}; double gold ${palaceStatus.doubleGoldGate?.remainingText ?? "-"}`
        : palaceStatus.statusText,
      rule: "双倍金币剩余至少 1 分钟且所需花朵库存足够时自动提交",
    },
    {
      area: "主线任务",
      pending: mainTaskActions.length,
      status: mainTaskStatus.exists
        ? `任务 ${mainTaskStatus.taskId ?? "-"}：${mainTaskStatus.statusText}；进度 ${mainTaskStatus.progressText}`
        : mainTaskDetailText,
      rule: "当前主线任务进度达标且未领取时调用 gs.taskMain.recv；同轮最多领取 MAIN_TASK_MAX_SUBMIT_PER_CYCLE 次",
    },
    {
      area: "每日任务",
      pending: dailyTaskActions.length,
      status: dailyTaskStatus.exists
        ? `${dailyTaskStatus.statusText}；活跃分 ${dailyTaskStatus.scoreText}；宝箱 ${dailyTaskStatus.boxText}`
        : dailyTaskStatus.statusText,
      rule: "每日任务进度达标且未领取时调用 gs.taskDly.recv；活跃分达到 c_task_dly.$boxes 档位时调用 gs.taskDly.recvBox；跨天或数据缺失时先 gs.taskDly.enter",
    },
    {
      area: "福利宝箱",
      pending: benefitBoxActions.length,
      status: `${benefitBoxStatus.statusText}；可领 ${benefitBoxStatus.availableText}；${benefitBoxStatus.reasonText}`,
      rule: "主屏幕福利面板按 c_benefitBox.$boxCd（3600 秒）每小时生成 1 个、上限 $boxMax（8 个）；有可用宝箱时调用 gs.benefitBox.draw，每小时检查一次",
    },
    {
      area: "居民订单里程碑",
      pending: orderMilestoneActions.length,
      status: !orderMilestoneStatus.known
        ? (orderMilestoneStatus.reasonText || "里程碑进度未知")
        : `今日完成 ${orderMilestoneStatus.todayCount}；档位 ${orderMilestoneStatus.tiers.map((tier) => `${tier.target}档${tier.need}${tier.claimed ? "已领" : tier.claimable ? "可领" : ""}`).join("，")}`,
      rule: "当日完成数 = cntMap[105].tdyCnt + max(cntMap[109].tdyCnt - 1, 0) + max(cntMap[116].tdyCnt - 1, 0)（客户端 getOrderTdyNum(1/7/8) 的真实映射）；达到 c_orderRwd.$targetNum（15/30/45/60）且 recvIds 未包含该档时调用 gs.orderFlower.recvOrderRwd({target})，按 1→4 升序领取，失败冷却 10 分钟",
    },
    {
      area: "顾客订单",
      pending: customerOrderActions.length,
      status: customerOrderActions.length ? "有可处理订单" : "暂无可执行动作",
      rule: CUSTOMER_ORDER_STATUS_RULE_TEXT,
    },    {
      area: "公会土地",
      pending: fmlLandStatus.harvestableCount,
      status: !fmlLandStatus.exists
        ? "暂无公会土地状态"
        : `可收获 ${fmlLandStatus.harvestableCount} / ${fmlLandStatus.total}，下次扫描：${nextFmlLandScanText}`,
      rule: "明细每 5 秒刷新；自动收获每 15 分钟主动扫描一次，若刷新状态已可收获则立即复核并收获；成熟判断按 c_fmlLandLvl[lvl].time/stock 和 lastCalcTime/startTime，不按花朵自身成熟时间",
    },
    {
      area: "花架金币",
      pending: flowerRackActions.length,
      status: !flowerRackStatus.exists
        ? "暂无花架状态"
        : flowerRackStatus.reasonText,
      rule: flowerRackRuleText,
    },
    {
      area: "珍珠采集",
      pending: pearlActions.length,
      status: !pearlStatus.exists
        ? "暂无珍珠状态"
        : pearlActions.length
          ? `可收取/可雇佣，${pearlHireItemText}`
          : `空闲坑位 ${pearlStatus.freePlaceIds.length}，世界推荐 ${pearlStatus.recommendCount}，${pearlHireItemText}`,
      rule: `只用世界推荐；空闲坑位且雇佣卡大于 ${pearlHireItemReserveCount} 张时才自动雇佣，始终保留 ${pearlHireItemReserveCount} 张`,
    },
    {
      area: "材料商城",
      pending: materialShopActions.length,
      status: !materialShopStatus.exists
        ? "等待进入材料商店"
        : materialShopStatus.reasonText,
      rule: `右下角悬浮面板 -> 商城 -> 材料；仅当前可买项全部为金币且金币足够时才全部购买；午夜刷新${materialShopRefreshOptions.enabled ? `已开启（${materialShopRefreshOptions.windowStart}-${materialShopRefreshOptions.windowEnd}，单次价格 ≤ ${materialShopRefreshOptions.maxCostYuanbao} 元宝）` : "未开启"}`,
    },
  ];
  if (cyclicStoryAutomationRow) automationRows.push(cyclicStoryAutomationRow);
  if (cyclicNoteAutomationRow) automationRows.push(cyclicNoteAutomationRow);

  const cultivatedInventory = decoratedInventory.filter((item) => item.cultivated);
  const uncultivatedInventory = sortUncultivatedFlowerInventory(decoratedInventory.filter((item) => !item.cultivated));
  const cultivatedFlowerInventoryRows = (rows) => rows.map((item) => `
      <tr>
        <td>${escHtml(item.flowerName)}</td>
        <td>${item.flowerId}</td>
        <td>${item.count}</td>
        <td>${item.lvl}</td>
        <td>${escHtml(item.acquisitionText)}</td>
        <td>${escHtml(item.maturityText)}</td>
        <td>${item.plantedCount}</td>
        <td>${escHtml(item.cTimeText)}</td>
      </tr>`).join("");
  const uncultivatedFlowerInventoryRows = (rows) => rows.map((item) => `
      <tr>
        <td>${escHtml(item.flowerName)}</td>
        <td>${item.flowerId}</td>
        <td>${item.count}</td>
        <td>${item.lvl}</td>
        <td>${escHtml(item.acquisitionText)}</td>
        <td>${escHtml(item.maturityText)}</td>
        <td>${escHtml(item.cTimeText)}</td>
        <td>${escHtml(item.cultivationCostText)}</td>
        <td>${escHtml(item.missingCultivationCostText)}</td>
      </tr>`).join("");
  const cultivatedInventoryRows = cultivatedFlowerInventoryRows(cultivatedInventory);
  const uncultivatedInventoryRows = uncultivatedFlowerInventoryRows(uncultivatedInventory);
  const flowerArtRows = flowerArtInventory.map((item) => `
      <tr>
        <td>${escHtml(item.artName)}</td>
        <td>${escHtml(item.artId)}</td>
        <td>${escHtml(item.artCount)}</td>
        <td>${escHtml(item.salePriceText)}</td>
        <td>${escHtml(item.vaseText)}</td>
        <td>${escHtml(item.flowersText)}</td>
      </tr>`).join("");
  const orderRows = [orderStatus.satin, orderStatus.decorate].map((order) => `
      <tr>
        <td>${escHtml(order.kindText)}</td>
        <td>${escHtml(order.statusText)}</td>
        <td>${escHtml(formatCompletedCount(order))}</td>
        <td>${escHtml(order.completedCountSourceText || "-")}</td>
        <td>${escHtml(formatNullableCount(order.homePopupCompletedCount))}</td>
        <td>${escHtml(formatNullableCount(order.businessStatsCompletedCount))}</td>
        <td>${escHtml(formatNullableCount(order.finishCnt))}</td>
        <td>${escHtml(orderAutoSubmitText(order))}</td>
        <td>${order.isVideo ? "是" : "否"}</td>
        <td>${escHtml(order.remainingText)}</td>
        <td>${escHtml(order.cdTimeText)}</td>
        <td>${escHtml(formatOrderRequirements(order.requirements))}</td>
      </tr>`).join("");
  const palaceRows = palaceStatus.exists ? `
      <tr>
        <td>${escHtml(palaceStatus.statusText)}</td>
        <td>${escHtml(palaceStatus.actionText)}</td>
        <td>${escHtml(palaceStatus.flowerLabel)}</td>
        <td>${escHtml(palaceStatus.flowerId ?? "-")}</td>
        <td>${escHtml(palaceStatus.have ?? "-")}</td>
        <td>${escHtml(palaceStatus.need ?? "-")}</td>
        <td>${escHtml(palaceStatus.missing ?? "-")}</td>
        <td>${escHtml(palaceStatus.doubleGoldGate?.remainingText ?? "-")}</td>
        <td>${escHtml(palaceStatus.cTimeText)}</td>
      </tr>`
    : "";
  const mainTaskRows = `
      <tr>
        <td>${escHtml(mainTaskStatus.taskId ?? "-")}</td>
        <td>${escHtml(mainTaskStatus.statusText)}</td>
        <td>${escHtml(mainTaskStatus.actionText)}</td>
        <td>${escHtml(mainTaskStatus.progressText)}</td>
        <td>${escHtml(mainTaskStatus.curValue ?? "-")}</td>
        <td>${escHtml(mainTaskStatus.targetValue ?? "-")}</td>
        <td>${escHtml(mainTaskStatus.desc || mainTaskStatus.rawFieldText || "-")}</td>
        <td>${escHtml(mainTaskStatus.sourcePath || "-")}</td>
      </tr>`;
  const dailyTaskRows = (dailyTaskStatus.tasks || []).map((task) => `
      <tr>
        <td>${escHtml(task.id)}</td>
        <td>${escHtml(task.descText || task.desc || "-")}</td>
        <td>${escHtml(task.progressText)}</td>
        <td>${escHtml(task.received ? "已领取" : task.complete ? "可领取" : "进行中")}</td>
        <td>${escHtml(task.score ?? "-")}</td>
      </tr>`).join("");
  const dailyTaskBoxRows = (dailyTaskStatus.boxes || []).map((box) => `
      <tr>
        <td>${escHtml(box.idx)}</td>
        <td>${escHtml(box.target)}</td>
        <td>${escHtml(box.giftId ?? "-")}</td>
        <td>${escHtml(box.claimed ? "已领取" : box.claimable ? "可领取" : "分数不足")}</td>
      </tr>`).join("");
  const dailyTaskSummaryText = dailyTaskStatus.exists
    ? `活跃分 ${dailyTaskStatus.scoreText}；任务已领 ${dailyTaskStatus.receivedTaskCount}/${dailyTaskStatus.tasks?.length ?? 0}；宝箱 ${dailyTaskStatus.boxText}；${dailyTaskStatus.reasonText}`
    : dailyTaskStatus.reasonText || dailyTaskStatus.statusText;
  const benefitBoxSummaryText = `可领 ${benefitBoxStatus.availableText}（上限 ${benefitBoxStatus.boxMax}，每 ${benefitBoxStatus.boxCdText}生成 1 个）；${benefitBoxStatus.nextBoxAtText ? `下一个约在 ${benefitBoxStatus.nextBoxAtText}；` : ""}${benefitBoxStatus.reasonText}`;
  const benefitBoxPendingHtml = benefitBoxActions.length
    ? benefitBoxActions.map((action) => `<code>${escHtml(action.iface)}</code>`).join(" ")
    : "无";
  const residentBoard = orderStatus.residentBoard || {};
  const residentBoardStopText = residentBoard.pauseSpecialOrders
    ? "已触发暂停丝绸/建材自动提交"
    : "未触发暂停";
  const residentBoardSummary = `居民订单板总数：${formatNullableCount(residentBoard.completedCount)}；来源：${residentBoard.completedCountSourceText || "-"}；每日目标：${residentBoard.dailyTarget?.enabled ? `${residentBoard.dailyTarget.scope === "board" ? "板总数" : "普通居民订单"} ${formatNullableCount(residentBoard.dailyTarget.currentCount)}/${residentBoard.dailyTarget.target}${residentBoard.dailyTarget.reached ? "（已达，当天停交花单；视频单奖励仍领取）" : ""}` : "已关闭"}；触发前停单点：${(residentBoard.stopCounts || []).join("/") || "-"}；本轮还会限制批量提交，避免推进到 50/100；${residentBoardStopText}`;
  const customerRows = (customerStatus.orders || []).map((order) => `
      <tr>
        <td>${escHtml(order.npcId ?? "-")}</td>
        <td>${escHtml(order.statusText)}</td>
        <td>${escHtml(order.actionText)}</td>
        <td>${escHtml(order.flowerCurrencyReward ?? "-")}</td>
        <td>${escHtml(customerStatus.flowerCurrencySelection.historicalMaxReward ?? "-")}</td>
        <td>${escHtml(customerStatus.flowerCurrencySelection.releaseRewards?.join("、") || "未选择")}</td>
        <td>${escHtml(order.flowerCurrencyDecisionText ?? order.flowerCurrencyDecision ?? "-")}</td>
        <td>${escHtml(order.artLabel)}</td>
        <td>${escHtml(order.artId ?? "-")}</td>
        <td>${escHtml(order.haveArt ?? "-")}</td>
        <td>${escHtml(order.needArt ?? "-")}</td>
        <td>${escHtml(order.missingArt ?? "-")}</td>
        <td>${escHtml(order.vaseId ?? "-")}</td>
        <td>${escHtml(formatCustomerRequirements(order.flowerRequirements))}</td>
        <td>${escHtml(customerStatus.doubleGoldGate?.remainingText ?? "-")}</td>
        <td>${escHtml(order.cTimeText)}</td>
      </tr>`).join("");
  const customerDailyCountText = customerStatus.dailyLimit?.dailyCountKnown
    && customerStatus.dailyLimit?.tdyCompletedCount != null
    ? String(customerStatus.dailyLimit.tdyCompletedCount)
    : "-";
  const customerDailyLimitText = customerStatus.dailyLimit?.dailyLimit != null
    ? String(customerStatus.dailyLimit.dailyLimit)
    : "-";
  const customerHistorySummaryText = `账号 ${customerStatus.flowerCurrencySelection.historyAccountId ?? "-"}；历史最高（审计） ${customerStatus.flowerCurrencySelection.historicalMaxReward ?? "-"}；当前放行列表 ${customerStatus.flowerCurrencySelection.releaseRewards?.join("、") || "未选择"}；记录 ${customerStatus.flowerCurrencySelection.historyRecordStatus ?? "-"}`;
  const customerSummaryText = `今日完成 ${customerDailyCountText}/${customerDailyLimitText}；当前 ${customerStatus.total} 单；可提交 ${customerStatus.readyCount} 单；可制作并提交 ${customerStatus.makeArtReadyCount} 单；未在放行列表/暂时没货（按官方按钮拒绝）${customerStatus.temporaryOutOfStockCount} 单；花艺未激活 ${customerStatus.inactiveArtCount} 单；等待完成 ${customerStatus.pendingWaitCount} 单。${customerHistorySummaryText}。`;
  const pearlRows = (pearlStatus.placeRows || []).map((row) => `
      <tr>
        <td>${escHtml(row.placeId)}</td>
        <td>${escHtml(row.stateText)}</td>
        <td>${escHtml(row.laborDisplayText ?? row.laborUid ?? "-")}</td>
        <td>${escHtml(row.canRecvNum ?? 0)}</td>
        <td>${escHtml(row.totalRecvNum ?? "-")}</td>
        <td>${escHtml(row.remainingText ?? "-")}</td>
        <td>${escHtml(row.restRemainingText ?? "-")}</td>
        <td>${escHtml(row.laborEndTimeText ?? "-")}</td>
      </tr>`).join("");
  const materialShopRows = (materialShopStatus.rows || []).map((row) => `
      <tr>
        <td>${escHtml(row.index)}</td>
        <td>${escHtml(row.shopId)}</td>
        <td>${escHtml(row.itemName)}</td>
        <td>${escHtml(row.itemId ?? "-")}</td>
        <td>${escHtml(row.itemNum ?? "-")}</td>
        <td>${escHtml(row.priceText)}</td>
        <td>${escHtml(row.limitNum)}</td>
        <td>${escHtml(row.boughtCount)}</td>
        <td>${escHtml(row.remainingCount)}</td>
        <td>${escHtml(row.statusText)}</td>
        <td>${escHtml(row.reasonText)}</td>
      </tr>`).join("");
  // 花架售卖是「按时间定额售罄」（c_flowerRack: sellNum 12 × sellTime 240s = 48 分钟，
  // 客户端 getRackState 纯本地时间推算，不接受购买事件），所以这里只陈述已挂多久/共多久，
  // 由用户自己判断要不要干预，不做"必须现在收"之类的结论性文案。
  const rackElapsedText = (row) => {
    const totalMs = Number(row?.sellDurationMs) || 0;
    if (row?.empty || !totalMs) return "-";
    const elapsedMinutes = Math.floor((Number(row?.elapsedMs) || 0) / 60000);
    const totalMinutes = Math.round(totalMs / 60000);
    return `已挂 ${elapsedMinutes} 分钟 / 共 ${totalMinutes} 分钟`;
  };
  const flowerRackRows = (flowerRackStatus.rows || []).map((row) => {
    const artText = row.artId
      ? row.artId === flowerRackStatus.targetArt.artId
        ? `${flowerRackStatus.targetArt.name} (${row.artId})`
        : String(row.artId)
      : "-";
    return `
      <tr>
        <td>${escHtml(row.rackId)}</td>
        <td>${escHtml(row.statusText)}</td>
        <td>${escHtml(artText)}</td>
        <td>${escHtml(row.num || "-")}</td>
        <td>${escHtml(row.sellStartTimeText)}</td>
        <td>${escHtml(row.remainingText)}</td>
        <td>${escHtml(rackElapsedText(row))}</td>
      </tr>`;
  }).join("");
  const fmlLandRows = (fmlLandStatus.rows || []).map((row) => `
      <tr>
        <td>${escHtml(row.landId)}</td>
        <td>${escHtml(row.flowerId ? flowerName(row.flowerId, flowerNames) : "-")}</td>
        <td>${escHtml(row.flowerId || "-")}</td>
        <td>${escHtml(row.lvl ?? "-")}</td>
        <td>${escHtml(row.displayMatureFlwCnt ?? row.matureFlwCnt ?? 0)}</td>
        <td>${escHtml(row.stock ?? "-")}</td>
        <td>${escHtml(row.statusText)}</td>
        <td>${escHtml(formatDateTime(row.startTime))}</td>
        <td>${escHtml(formatDateTime(row.matureAtMs))}</td>
        <td>${escHtml(formatDateTime(row.lastCalcTime))}</td>
        <td>${escHtml(row.matureSource ?? "-")}</td>
      </tr>`).join("");
  const automationHtmlRows = automationRows.map((row) => `
      <tr>
        <td>${escHtml(row.area)}</td>
        <td>${escHtml(row.pending)}</td>
        <td>${escHtml(row.status)}</td>
        <td>${escHtml(row.rule)}</td>
      </tr>`).join("");
  const plantingBlockerHtmlRows = plantingBlockers.map((row) => `
      <tr>
        <td>${escHtml(row.groupIndex ?? row.groupKey ?? "-")}</td>
        <td>${escHtml(row.reasonText)}</td>
        <td>${escHtml(row.emptyLandCount)}</td>
        <td>${escHtml(row.waterDropCount ?? "-")}</td>
        <td>${escHtml(row.flowerId ?? "-")}</td>
        <td>${escHtml(row.currentMatureSpanText ?? "-")}</td>
        <td>${escHtml(row.predictedMatureSpanText ?? "-")}</td>
      </tr>`).join("");
  const waterwheelCardHtml = `
    <div class="card resource">水车水桶<b>${escHtml(`${waterwheelStatus.storedBucketCount}/${waterwheelStatus.storedBucketMax}`)}</b><small>今日已领取：${escHtml(`${waterwheelStatus.claimedBucketCount}/${waterwheelStatus.maxBucketCount}`)}；今日剩余：${escHtml(waterwheelStatus.remainingDailyBucketCount)}；下一桶：${escHtml(waterwheelStatus.nextBucketNo ?? "-")}；下一桶生成：${escHtml(waterwheelStatus.nextBucketGenerationInSeconds == null ? "-" : `${waterwheelStatus.nextBucketGenerationInSeconds}秒`)}；视频桶：${escHtml(waterwheelStatus.nextBucketVideoText)}；${escHtml(waterwheelStatus.reasonText)}</small></div>`;
  const resourceCardHtml = resourceList.map((item) => `
    <div class="card resource">${escHtml(item.label)}<b>${escHtml(item.displayText)}</b><small>itemId ${escHtml(item.itemId)}</small></div>`).join("");
  const customerHistoryRows = runHistory.customerOrderSubmissions.map((entry) => `
      <tr>
        <td>${escHtml(entry.submittedAtText)}</td>
        <td>${escHtml(entry.cycle ?? "-")}</td>
        <td>${escHtml(entry.npcId ?? "-")}</td>
        <td>${escHtml(entry.artLabel ?? "-")}</td>
        <td>${escHtml(entry.haveArt ?? "-")}/${escHtml(entry.needArt ?? "-")}</td>
        <td>${escHtml(formatHistoryCustomerRequirement(entry.flowerRequirements))}</td>
        <td>${escHtml(entry.outcomeText ?? "-")}</td>
        <td>${escHtml(entry.reason ?? "-")}</td>
      </tr>`).join("");
  const customerCheckRows = (runHistory.customerOrderChecks || []).map((entry) => `
      <tr>
        <td>${escHtml(entry.checkedAtText)}</td>
        <td>${escHtml(entry.cycle ?? "-")}</td>
        <td>${escHtml(entry.customerStep ?? "-")}</td>
        <td>${escHtml(entry.total ?? 0)}</td>
        <td>${escHtml(entry.actionCount ?? 0)}</td>
        <td>${escHtml(entry.resultText ?? "-")}</td>
        <td>${entry.doubleGoldReady ? "是" : "否"}</td>
        <td>${escHtml(entry.doubleGoldRemainingText ?? "-")}</td>
        <td>${escHtml(formatCustomerCheckOrders(entry.orders))}</td>
      </tr>`).join("");
  const landRows = gardenSnapshot.land.rows.map((row) => {
    const remain = remainingMs(row);
    const nextMs = row.nextTime ? Date.parse(row.nextTime) : "";
    return `
      <tr>
        <td>${row.landId}</td>
        <td>${escHtml(row.flowerId ? flowerName(row.flowerId, flowerNames) : "-")}</td>
        <td>${row.flowerId || "-"}</td>
        <td>${row.lvl ?? "-"}</td>
        <td>${landStatusText(row)}</td>
        <td>${escHtml(formatDateTime(row.nextTime))}</td>
        <td class="countdown" data-next-ms="${nextMs}" data-mature="${row.mature ? "1" : "0"}">${fmtDuration(remain)}</td>
        <td>${row.harvestCnt ?? "-"}</td>
      </tr>`;
  }).join("");
  const runtimeError = context.summary?.loopError || null;
  const runtimeErrorAt = context.summary?.loopErrorAt || null;
  const runtimeErrorHtml = runtimeError
    ? `<div class="panel error"><h2>自动任务异常</h2><p>${escHtml(runtimeErrorAt ? `${runtimeErrorAt}：` : "")}${escHtml(runtimeError)}</p></div>`
    : "";
  const runtimeErrorMd = runtimeError
    ? `\n> 自动任务异常：${mdCell(runtimeErrorAt ? `${runtimeErrorAt}：${runtimeError}` : runtimeError)}\n`
    : "";
  const cycleErrors = resolvePersistentCycleErrors({
    statusMode,
    currentErrors: context.summary?.cycleErrors,
    previousErrors: previousStatus?.summary?.cycleErrors,
  });
  const moduleHealth = context.summary?.moduleHealth
    || state.activeAutomationModuleHealth?.snapshot?.()
    || previousStatus?.moduleHealth
    || { status: "healthy", unhealthyCount: 0, modules: {} };
  const accountScheduler = context.summary?.accountScheduler
    || previousStatus?.accountScheduler
    || previousStatus?.summary?.accountScheduler
    || null;
  const customerOrderScheduler = context.customerOrderScheduler
    || context.summary?.customerOrderScheduler
    || previousStatus?.customerOrderScheduler
    || previousStatus?.summary?.customerOrderScheduler
    || null;
  const cycleErrorsHtml = cycleErrors.length
    ? `<div class="panel warning"><h2>本轮非致命异常</h2><ul>${cycleErrors.map((item) => `<li>${escHtml(item.step)}：${escHtml(item.message)}</li>`).join("")}</ul></div>`
    : "";
  const cycleErrorsMd = cycleErrors.length
    ? `\n> 本轮非致命异常：${cycleErrors.map((item) => `${mdCell(item.step)}：${mdCell(item.message)}`).join("；")}\n`
    : "";

  const waterDropFlowLabel = statusMode === "loop-refresh" ? "休眠刷新水滴快照" : "本轮水滴流水";
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
${htmlRefreshMeta}
  <title>花园自动化状态</title>
  <style>
    body { font-family: "Microsoft YaHei", Arial, sans-serif; margin: 24px; color: #1f2933; background: #f6f8fa; }
    h1 { margin: 0 0 8px; font-size: 24px; }
    h2 { margin: 0 0 10px; font-size: 18px; }
    .meta { color: #52616b; margin-bottom: 16px; }
    .cards { display: flex; gap: 12px; flex-wrap: wrap; margin: 16px 0; }
    .card { background: #fff; border: 1px solid #d9e2ec; border-radius: 8px; padding: 12px 16px; min-width: 120px; }
    .card.resource { border-color: #b6d7ff; background: #f8fbff; }
    .card b { display: block; font-size: 22px; margin-top: 4px; }
    .card small { display: block; margin-top: 4px; color: #627d98; font-size: 12px; line-height: 1.35; }
    .panel { margin: 16px 0; background: #fff; border: 1px solid #d9e2ec; border-radius: 8px; padding: 14px; }
    .panel.important { border-color: #b6d7ff; background: #fbfdff; }
    .panel.warning { border-color: #f5c542; background: #fffaf0; }
    .panel.error { border-color: #f5a3a3; background: #fff5f5; color: #8a1f1f; }
    .panel-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
    .quick { border: 1px solid #d9e2ec; border-radius: 8px; padding: 10px 12px; background: #fff; }
    .quick span { color: #627d98; display: block; font-size: 12px; }
    .quick b { display: block; margin-top: 4px; font-size: 17px; }
    table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #d9e2ec; }
    th, td { border: 1px solid #d9e2ec; padding: 7px 9px; text-align: left; font-size: 13px; }
    th { background: #edf2f7; position: sticky; top: 0; }
    .section { border: 1px solid #d9e2ec; }
    .hint { color: #627d98; font-size: 13px; }
  </style>
</head>
<body>
  <h1>花园自动化状态</h1>
  <div class="meta">更新时间：${escHtml(formatDateTime(now))} | 当前轮次：${escHtml(context.cycle ?? "-")} | 最近步骤：${escHtml(context.step ?? "-")}</div>
  ${runtimeErrorHtml}
  ${cycleErrorsHtml}
  <div class="cards">
    <div class="card">总土地<b>${gardenSnapshot.land.total}</b></div>
    <div class="card">空地<b>${gardenSnapshot.land.empty.length}</b></div>
    <div class="card">成长中<b>${gardenSnapshot.land.growing.length}</b></div>
    <div class="card">可收获<b>${gardenSnapshot.land.mature.length}</b></div>
    <div class="card">推荐种植<b>${escHtml(recommendedFlowerLabel)}</b></div>
    <div class="card resource">水滴<b>${escHtml(waterDrop.displayText)}</b><small>${escHtml(waterDrop.formulaText)}；下一滴：${escHtml(waterDrop.nextRestoreText)}；${escHtml(waterDropFlowLabel)}：${escHtml(waterDropFlow.flowText)}</small></div>
    <div class="card resource">双倍金币<b>${escHtml(doubleGold.remainingText)}</b></div>
    ${waterwheelCardHtml}
    ${resourceCardHtml}
  </div>

  <div class="panel important">
    <h2>自动化队列</h2>
    <div class="panel-grid">
      <div class="quick"><span>下一块成熟土地</span><b>${escHtml(nextMatureText)}</b></div>
      <div class="quick"><span>成熟时间</span><b>${escHtml(formatDateTime(nextMatureTime))}</b></div>
      <div class="quick"><span>本次启动记录</span><b>顾客检查 ${(runHistory.customerOrderChecks || []).length} / 顾客处理 ${runHistory.customerOrderSubmissions.length}</b></div>
    </div>
    <div class="section" style="margin-top: 12px;">
      <table>
        <thead><tr><th>模块</th><th>待执行动作</th><th>当前状态</th><th>规则</th></tr></thead>
        <tbody>${automationHtmlRows}</tbody>
      </table>
    </div>
  </div>

  <div class="panel">
    <h2>补种阻断诊断</h2>
    <p class="hint">${escHtml(plantingRule.ruleText)}</p>
    <div class="section">
    <table>
      <thead><tr><th>组</th><th>原因</th><th>空地</th><th>水滴</th><th>目标花</th><th>当前成熟跨度</th><th>预测成熟跨度</th></tr></thead>
      <tbody>${plantingBlockerHtmlRows || '<tr><td colspan="7">暂无同熟窗口阻断</td></tr>'}</tbody>
    </table>
    </div>
  </div>

  <div class="panel">
    <h2>公会土地状态</h2>
    <p class="hint">${statusPageLifecycle.refreshEnabled ? `明细每 ${htmlRefreshSeconds} 秒随状态页刷新；` : "页面已终止，不再刷新；"}自动收获每 ${Math.floor(fmlLandScanIntervalMs / 1000)} 秒主动扫描一次，若刷新状态已可收获则立即复核并收获。成熟判断按 c_fmlLandLvl[lvl].time/stock 和 lastCalcTime/startTime，不按花朵自身成熟时间。</p>
    <div class="section">
    <table>
      <thead><tr><th>土地ID</th><th>花名</th><th>flowerId</th><th>等级</th><th>成熟数量</th><th>stock</th><th>状态</th><th>开始时间</th><th>预计成熟</th><th>lastCalcTime</th><th>判定来源</th></tr></thead>
      <tbody>${fmlLandRows || '<tr><td colspan="11">暂无公会土地状态</td></tr>'}</tbody>
    </table>
    </div>
  </div>

  <div class="panel">
    <h2>花架金币状态</h2>
    <p class="hint">${escHtml(flowerRackRuleText)}；库存不足时会先制作补到能凑满的整组再上架。</p>
    <div class="section">
    <table>
      <thead><tr><th>花架</th><th>状态</th><th>花艺</th><th>数量</th><th>上架时间</th><th>剩余时间</th><th>售卖进度</th></tr></thead>
      <tbody>${flowerRackRows || '<tr><td colspan="7">暂无花架状态</td></tr>'}</tbody>
    </table>
    </div>
  </div>

  <div class="panel">
    <h2>珍珠采集状态</h2>
    <p class="hint">只使用世界推荐；空闲坑位且雇佣卡大于 ${escHtml(pearlHireItemReserveCount)} 张时自动雇佣，始终保留 ${escHtml(pearlHireItemReserveCount)} 张；已产出的珍珠会一键收取。雇佣卡剩余：${escHtml(pearlStatus.hireItemCount ?? "-")}（itemId ${escHtml(pearlStatus.hireItemId ?? "-")}）。</p>
    <div class="section">
    <table>
      <thead><tr><th>坑位</th><th>状态</th><th>雇佣玩家</th><th>可收珍珠</th><th>本轮总产量</th><th>采集剩余</th><th>休息剩余</th><th>采集结束</th></tr></thead>
      <tbody>${pearlRows || '<tr><td colspan="8">暂无珍珠状态</td></tr>'}</tbody>
    </table>
    </div>
  </div>

  <div class="panel">
    <h2>材料商城状态</h2>
    <p class="hint">入口：右下角悬浮面板 -> 商城 -> 材料。当前金币 ${escHtml(materialShopStatus.goldCount)}，当前可买金币总价 ${escHtml(materialShopStatus.totalGoldCost)}；${escHtml(materialShopStatus.reasonText)}。自动刷新：${materialShopRefreshOptions.enabled ? `已开启（${escHtml(materialShopRefreshOptions.windowStart)}-${escHtml(materialShopRefreshOptions.windowEnd)}，单次价格 ≤ ${escHtml(materialShopRefreshOptions.maxCostYuanbao)} 元宝）` : "未开启"}；剩余基础免费次数 ${escHtml(materialShopStatus.refresh.remainingFreeRefreshTimes)}，下一次价格 ${escHtml(materialShopStatus.refresh.nextRefreshCostYuanbao)} 元宝，本轮已刷新 ${escHtml(context.summary?.materialShopRefreshCount ?? 0)} 次、已消费 ${escHtml(context.summary?.materialShopSpentYuanbao ?? 0)} 元宝，停止原因 ${escHtml(context.summary?.materialShopRefreshStopReason ?? "-")}。自动刷新倒计时：${escHtml(materialShopStatus.refresh.remainingText)}。</p>
    <div class="section">
    <table>
      <thead><tr><th>序号</th><th>shopId</th><th>材料</th><th>itemId</th><th>数量</th><th>单价</th><th>限购</th><th>已购</th><th>剩余</th><th>状态</th><th>说明</th></tr></thead>
      <tbody>${materialShopRows || '<tr><td colspan="11">暂无材料商城状态</td></tr>'}</tbody>
    </table>
    </div>
  </div>

  <div class="panel">
    <h2>丝绸/建材订单状态</h2>
    <p class="hint">只在非视频/广告订单、材料足够且冷却结束时自动提交；已完成订单数优先取发布板 cntMap，缺失时才取经营状况面板，订单finishCnt仅作原始参考。自动提交会预测本轮提交后的居民订单板总数，避免把总数推进 50/100。${escHtml(residentBoardSummary)}。</p>
    <div class="section">
    <table>
      <thead><tr><th>订单</th><th>状态</th><th>已完成订单数</th><th>采用来源</th><th>弹窗完成数</th><th>经营状况完成数</th><th>订单finishCnt</th><th>自动提交</th><th>视频/广告</th><th>剩余时间</th><th>冷却时间</th><th>需求</th></tr></thead>
      <tbody>${orderRows || '<tr><td colspan="12">暂无数据</td></tr>'}</tbody>
    </table>
    </div>
  </div>

  <div class="panel">
    <h2>宫廷订单状态</h2>
    <p class="hint">只在双倍金币剩余时间大于等于 1 分钟，并且所需花朵库存足够时自动提交。</p>
    <div class="section">
    <table>
      <thead><tr><th>状态</th><th>自动处理</th><th>花朵</th><th>flowerId</th><th>库存</th><th>需求</th><th>缺少</th><th>双倍金币剩余</th><th>生成时间</th></tr></thead>
      <tbody>${palaceRows || '<tr><td colspan="9">暂无宫廷订单</td></tr>'}</tbody>
    </table>
    </div>
  </div>

  <div class="panel">
    <h2>主线任务状态</h2>
    <p class="hint">当前主线任务进度达标且未领取时自动提交；接口：gs.taskMain.recv。${escHtml(mainTaskDetailText)}</p>
    <div class="section">
    <table>
      <thead><tr><th>任务ID</th><th>状态</th><th>自动处理</th><th>进度</th><th>当前值</th><th>目标值</th><th>任务说明</th><th>数据来源</th></tr></thead>
      <tbody>${mainTaskRows || '<tr><td colspan="8">暂无主线任务状态</td></tr>'}</tbody>
    </table>
    </div>
  </div>

  <div class="panel">
    <h2>福利宝箱状态</h2>
    <p class="hint">主屏幕「福利」面板：c_benefitBox.$boxCd（3600 秒）每小时生成 1 个，上限 c_benefitBox.$boxMax（8 个）；有可用宝箱时调用 gs.benefitBox.draw，默认每小时检查一次。${escHtml(benefitBoxSummaryText)}</p>
    <div class="section">
    <table>
      <thead><tr><th>可领数量</th><th>服务端计数</th><th>生成间隔</th><th>计时起点</th><th>下一个宝箱</th><th>待执行动作</th></tr></thead>
      <tbody><tr>
        <td>${escHtml(benefitBoxStatus.availableText)}</td>
        <td>${escHtml(benefitBoxStatus.drawCnt ?? "-")}</td>
        <td>${escHtml(benefitBoxStatus.boxCdText)}</td>
        <td>${escHtml(benefitBoxStatus.resetAtText || "-")}</td>
        <td>${escHtml(benefitBoxStatus.nextBoxAtText || "-")}</td>
        <td>${benefitBoxPendingHtml}</td>
      </tr></tbody>
    </table>
    </div>
  </div>

  <div class="panel">
    <h2>每日任务状态</h2>
    <p class="hint">每日任务进度达标且未领取时调用 gs.taskDly.recv；活跃分达到 c_task_dly.$boxes 档位时调用 gs.taskDly.recvBox（idx 从 0 开始）。${escHtml(dailyTaskSummaryText)}</p>
    <div class="section">
    <table>
      <thead><tr><th>任务ID</th><th>任务说明</th><th>进度</th><th>状态</th><th>活跃分</th></tr></thead>
      <tbody>${dailyTaskRows || '<tr><td colspan="5">暂无每日任务状态</td></tr>'}</tbody>
    </table>
    </div>
    <div class="section">
    <table>
      <thead><tr><th>宝箱 idx</th><th>所需活跃分</th><th>礼包ID</th><th>状态</th></tr></thead>
      <tbody>${dailyTaskBoxRows || '<tr><td colspan="4">暂无宝箱档位</td></tr>'}</tbody>
    </table>
    </div>
  </div>

  <div class="panel">
    <h2>花朵库存明细（已培育 ${cultivatedInventory.length} 种，未培育 ${uncultivatedInventory.length} 种）</h2>
    <div class="body">
    <p class="hint">显示仓库里已有的花、已获取但未培育的花，以及培育/土地记录中出现过的花；已培育表按花朵库存 > flowerId 排序，未培育表按已获得 > 花朵库存 > flowerId 排序。已培育按 cultivateMap 等级大于 1 判断，已获得按 cultivateMap 中存在培育等级判断。获取途径从 c_flower.seedId 对应的种子道具读取，培育所需材料从 c_flower.culCost 读取。收获间隔时间 = 等级基础时间 - 进阶技能“收获间隔时间减少”，不是土地倒计时。</p>
    <h3>已培育花库存</h3>
    <div class="section">
    <table>
      <thead><tr><th>花名</th><th>flowerId</th><th>库存</th><th>培育等级</th><th>获取途径</th><th>收获间隔时间</th><th>当前种植数</th><th>培育时间</th></tr></thead>
      <tbody>${cultivatedInventoryRows || '<tr><td colspan="8">暂无已培育花朵</td></tr>'}</tbody>
    </table>
    </div>
    <h3>未培育花库存</h3>
    <div class="section">
    <table>
      <thead><tr><th>花名</th><th>flowerId</th><th>库存</th><th>培育等级</th><th>获取途径</th><th>收获间隔时间</th><th>培育时间</th><th>培育所需材料</th><th>缺少的材料清单</th></tr></thead>
      <tbody>${uncultivatedInventoryRows || '<tr><td colspan="9">暂无未培育花朵</td></tr>'}</tbody>
    </table>
    </div>
    </div>
  </div>

  <div class="panel">
    <h2>土地种植明细（总 ${gardenSnapshot.land.total}，成长中 ${gardenSnapshot.land.growing.length}，可收获 ${gardenSnapshot.land.mature.length}）</h2>
    <div class="body">
    <div class="section">
    <table>
      <thead><tr><th>土地ID</th><th>花名</th><th>flowerId</th><th>等级</th><th>状态</th><th>成熟时间</th><th>剩余时间</th><th>已收获次数</th></tr></thead>
      <tbody>${landRows || '<tr><td colspan="8">暂无数据</td></tr>'}</tbody>
    </table>
    </div>
    </div>
  </div>

  <div class="panel">
    <h2>花艺库存（${flowerArtInventory.length} 种，按售卖单价从高到低）</h2>
    <div class="body">
    <p class="hint">只显示当前背包中数量大于 0 的花艺；花艺名称在道具名与花瓶名相同时按“花瓶名：花朵组合”生成。</p>
    <div class="section">
    <table>
      <thead><tr><th>花艺名称</th><th>artId</th><th>花艺数量</th><th>售卖单价</th><th>所用花瓶</th><th>花朵及数量</th></tr></thead>
      <tbody>${flowerArtRows || '<tr><td colspan="6">暂无花艺库存</td></tr>'}</tbody>
    </table>
    </div>
    </div>
  </div>

  <div class="panel">
    <h2>顾客订单状态</h2>
    <p class="hint">${escHtml(CUSTOMER_ORDER_STATUS_RULE_TEXT)}。${escHtml(customerSummaryText)}</p>
    <div class="section">
    <table>
      <thead><tr><th>NPC</th><th>状态</th><th>自动处理</th><th>花坊币收益</th><th>历史最高（审计）</th><th>当前放行列表</th><th>收益决策</th><th>花艺</th><th>artId</th><th>成品库存</th><th>需要成品</th><th>缺少成品</th><th>花瓶</th><th>所需花库存</th><th>双倍金币剩余</th><th>生成时间</th></tr></thead>
      <tbody>${customerRows || '<tr><td colspan="16">暂无顾客订单</td></tr>'}</tbody>
    </table>
    </div>
  </div>

  <div class="panel">
    <h2>本次启动记录（顾客检查 ${(runHistory.customerOrderChecks || []).length}，顾客处理 ${runHistory.customerOrderSubmissions.length}）</h2>
    <div class="body">
    <p class="hint">脚本启动时间：${escHtml(runHistory.startedAtText)}；${escHtml(customerHistorySummaryText)}；检查记录用于说明每轮是否看到顾客订单，处理记录记录本次脚本进程启动后的自动制作、提交或官方拒绝动作；未在放行列表的已知收益订单标记为暂时没货并按官方按钮拒绝，不制作、不提交且不更新历史审计记录；收益未知、订单/配置数据不足或放行列表为空保持待处理并 fail-closed；只有最终完成才更新历史审计记录。</p>
    <h2>顾客订单检查记录</h2>
    <div class="section">
    <table>
      <thead><tr><th>检查时间</th><th>轮次</th><th>步骤</th><th>订单数</th><th>待执行动作</th><th>结果</th><th>双倍金币可用</th><th>双倍金币剩余</th><th>订单摘要</th></tr></thead>
      <tbody>${customerCheckRows || '<tr><td colspan="9">本次启动后暂无顾客订单检查记录</td></tr>'}</tbody>
    </table>
    </div>
    <h2 style="margin-top: 14px;">顾客订单处理记录</h2>
    <div class="section">
    <table>
      <thead><tr><th>处理时间</th><th>轮次</th><th>NPC</th><th>花艺</th><th>成品库存/需求</th><th>所需花库存</th><th>处理结果</th><th>原因</th></tr></thead>
      <tbody>${customerHistoryRows || '<tr><td colspan="8">本次启动后暂无顾客订单处理</td></tr>'}</tbody>
    </table>
    </div>
    </div>
  </div>

${countdownScript}
</body>
</html>`;

  const cultivatedInvMd = cultivatedInventory.map((item) => `| ${mdCell(item.flowerName)} | ${item.flowerId} | ${item.count} | ${mdCell(item.lvl)} | ${mdCell(item.acquisitionText)} | ${mdCell(item.maturityText)} | ${item.plantedCount} | ${mdCell(item.cTimeText)} |`).join("\n");
  const uncultivatedInvMd = uncultivatedInventory.map((item) => `| ${mdCell(item.flowerName)} | ${item.flowerId} | ${item.count} | ${mdCell(item.lvl)} | ${mdCell(item.acquisitionText)} | ${mdCell(item.maturityText)} | ${mdCell(item.cTimeText)} | ${mdCell(item.cultivationCostText)} | ${mdCell(item.missingCultivationCostText)} |`).join("\n");
  const flowerArtMd = flowerArtInventory.map((item) => `| ${mdCell(item.artName)} | ${item.artId} | ${item.artCount} | ${mdCell(item.salePriceText)} | ${mdCell(item.vaseText)} | ${mdCell(item.flowersText)} |`).join("\n");
  const orderMd = [orderStatus.satin, orderStatus.decorate].map((order) => `| ${mdCell(order.kindText)} | ${mdCell(order.statusText)} | ${mdCell(formatCompletedCount(order))} | ${mdCell(order.completedCountSourceText || "-")} | ${mdCell(formatNullableCount(order.homePopupCompletedCount))} | ${mdCell(formatNullableCount(order.businessStatsCompletedCount))} | ${mdCell(formatNullableCount(order.finishCnt))} | ${mdCell(orderAutoSubmitText(order))} | ${order.isVideo ? "是" : "否"} | ${mdCell(order.remainingText)} | ${mdCell(order.cdTimeText)} | ${mdCell(formatOrderRequirements(order.requirements))} |`).join("\n");
  const customerMd = (customerStatus.orders || []).map((order) => `| ${mdCell(order.npcId ?? "-")} | ${mdCell(order.statusText)} | ${mdCell(order.actionText)} | ${mdCell(order.flowerCurrencyReward ?? "-")} | ${mdCell(customerStatus.flowerCurrencySelection.historicalMaxReward ?? "-")} | ${mdCell(customerStatus.flowerCurrencySelection.releaseRewards?.join("、") || "未选择")} | ${mdCell(order.flowerCurrencyDecisionText ?? order.flowerCurrencyDecision ?? "-")} | ${mdCell(order.artLabel)} | ${mdCell(order.artId ?? "-")} | ${mdCell(order.haveArt ?? "-")} | ${mdCell(order.needArt ?? "-")} | ${mdCell(order.missingArt ?? "-")} | ${mdCell(order.vaseId ?? "-")} | ${mdCell(formatCustomerRequirements(order.flowerRequirements))} | ${mdCell(customerStatus.doubleGoldGate?.remainingText ?? "-")} | ${mdCell(order.cTimeText)} |`).join("\n");
  const pearlMd = (pearlStatus.placeRows || []).map((row) => `| ${mdCell(row.placeId)} | ${mdCell(row.stateText)} | ${mdCell(row.laborDisplayText ?? row.laborUid ?? "-")} | ${mdCell(row.canRecvNum ?? 0)} | ${mdCell(row.totalRecvNum ?? "-")} | ${mdCell(row.remainingText ?? "-")} | ${mdCell(row.restRemainingText ?? "-")} | ${mdCell(row.laborEndTimeText ?? "-")} |`).join("\n");
  const materialShopMd = (materialShopStatus.rows || []).map((row) => `| ${mdCell(row.index)} | ${mdCell(row.shopId)} | ${mdCell(row.itemName)} | ${mdCell(row.itemId ?? "-")} | ${mdCell(row.itemNum ?? "-")} | ${mdCell(row.priceText)} | ${mdCell(row.limitNum)} | ${mdCell(row.boughtCount)} | ${mdCell(row.remainingCount)} | ${mdCell(row.statusText)} | ${mdCell(row.reasonText)} |`).join("\n");
  const flowerRackMd = (flowerRackStatus.rows || []).map((row) => {
    const artText = row.artId
      ? row.artId === flowerRackStatus.targetArt.artId
        ? `${flowerRackStatus.targetArt.name} (${row.artId})`
        : String(row.artId)
      : "-";
    return `| ${mdCell(row.rackId)} | ${mdCell(row.statusText)} | ${mdCell(artText)} | ${mdCell(row.num || "-")} | ${mdCell(row.sellStartTimeText)} | ${mdCell(row.remainingText)} | ${mdCell(rackElapsedText(row))} |`;
  }).join("\n");
  const fmlLandMd = (fmlLandStatus.rows || []).map((row) => `| ${mdCell(row.landId)} | ${mdCell(row.flowerId ? flowerName(row.flowerId, flowerNames) : "-")} | ${mdCell(row.flowerId || "-")} | ${mdCell(row.lvl ?? "-")} | ${mdCell(row.displayMatureFlwCnt ?? row.matureFlwCnt ?? 0)} | ${mdCell(row.stock ?? "-")} | ${mdCell(row.statusText)} | ${mdCell(formatDateTime(row.startTime))} | ${mdCell(formatDateTime(row.matureAtMs))} | ${mdCell(formatDateTime(row.lastCalcTime))} | ${mdCell(row.matureSource ?? "-")} |`).join("\n");
  const automationMd = automationRows.map((row) => `| ${mdCell(row.area)} | ${row.pending} | ${mdCell(row.status)} | ${mdCell(row.rule)} |`).join("\n");
  const plantingBlockerMd = plantingBlockers.map((row) => `| ${mdCell(row.groupIndex ?? row.groupKey ?? "-")} | ${mdCell(row.reasonText)} | ${mdCell(row.emptyLandCount)} | ${mdCell(row.waterDropCount ?? "-")} | ${mdCell(row.flowerId ?? "-")} | ${mdCell(row.currentMatureSpanText ?? "-")} | ${mdCell(row.predictedMatureSpanText ?? "-")} |`).join("\n");
  const palaceMd = palaceStatus.exists
    ? `| ${mdCell(palaceStatus.statusText)} | ${mdCell(palaceStatus.actionText)} | ${mdCell(palaceStatus.flowerLabel)} | ${mdCell(palaceStatus.flowerId ?? "-")} | ${mdCell(palaceStatus.have ?? "-")} | ${mdCell(palaceStatus.need ?? "-")} | ${mdCell(palaceStatus.missing ?? "-")} | ${mdCell(palaceStatus.doubleGoldGate?.remainingText ?? "-")} | ${mdCell(palaceStatus.cTimeText)} |`
    : "";
  const mainTaskMd = `| ${mdCell(mainTaskStatus.taskId ?? "-")} | ${mdCell(mainTaskStatus.statusText)} | ${mdCell(mainTaskStatus.actionText)} | ${mdCell(mainTaskStatus.progressText)} | ${mdCell(mainTaskStatus.curValue ?? "-")} | ${mdCell(mainTaskStatus.targetValue ?? "-")} | ${mdCell(mainTaskStatus.desc || mainTaskStatus.rawFieldText || "-")} | ${mdCell(mainTaskStatus.sourcePath || "-")} |`;
  const dailyTaskMd = (dailyTaskStatus.tasks || []).map((task) => `| ${mdCell(task.id)} | ${mdCell(task.descText || task.desc || "-")} | ${mdCell(task.progressText)} | ${mdCell(task.received ? "已领取" : task.complete ? "可领取" : "进行中")} | ${mdCell(task.score ?? "-")} |`).join("\n");
  const dailyTaskBoxMd = (dailyTaskStatus.boxes || []).map((box) => `| ${mdCell(box.idx)} | ${mdCell(box.target)} | ${mdCell(box.giftId ?? "-")} | ${mdCell(box.claimed ? "已领取" : box.claimable ? "可领取" : "分数不足")} |`).join("\n");
  const customerCheckMd = (runHistory.customerOrderChecks || []).map((entry, idx) => `| ${entry.index ?? idx + 1} | ${mdCell(entry.timeText ?? entry.checkedAtText)} | ${mdCell(entry.cycle ?? "-")} | ${mdCell(entry.customerStep ?? "-")} | ${mdCell(entry.total ?? 0)} | ${mdCell(entry.actionCount ?? 0)} | ${mdCell(entry.resultText ?? "-")} | ${entry.doubleGoldReady ? "是" : "否"} | ${mdCell(entry.doubleGoldRemainingText ?? "-")} | ${mdCell(formatCustomerCheckOrders(entry.orders))} |`).join("\n");
  const customerHistoryMd = runHistory.customerOrderSubmissions.map((entry, idx) => `| ${entry.index ?? idx + 1} | ${mdCell(entry.timeText ?? entry.submittedAtText)} | ${mdCell(entry.cycle ?? "-")} | ${mdCell(entry.npcId ?? "-")} | ${mdCell(entry.artLabel)} | ${mdCell(entry.outcomeText ?? "-")} | ${mdCell(entry.reason)} | ${mdCell(formatHistoryCustomerRequirement(entry.flowerRequirements))} |`).join("\n");
  const landMd = gardenSnapshot.land.rows.map((row) => `| ${row.landId} | ${mdCell(row.flowerId ? flowerName(row.flowerId, flowerNames) : "-")} | ${row.flowerId || "-"} | ${row.lvl ?? "-"} | ${landStatusText(row)} | ${mdCell(formatDateTime(row.nextTime))} | ${fmtDuration(remainingMs(row))} | ${row.harvestCnt ?? "-"} |`).join("\n");
  const md = `# 花园自动化状态

更新时间：${formatDateTime(now)}

当前轮次：${context.cycle ?? "-"}

最近步骤：${context.step ?? "-"}
${runtimeErrorMd}
${cycleErrorsMd}

## 汇总

| 总土地 | 空地 | 成长中 | 可收获 | 下一块成熟 | 推荐种植 | 水滴 | 珍珠 | 花坊币 | 丝绸/绸缎 | 建材 | 元宝 | 金币 | 双倍金币 | 双倍金币结束时间 |
| --- | ---: | ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| ${gardenSnapshot.land.total} | ${gardenSnapshot.land.empty.length} | ${gardenSnapshot.land.growing.length} | ${gardenSnapshot.land.mature.length} | ${mdCell(nextMatureText)} | ${mdCell(recommendedFlowerLabel)} | ${mdCell(waterDrop.displayText)} | ${mdCell(resourceItems.pearl.displayText)} | ${mdCell(resourceItems.flowerShopCoin.displayText)} | ${mdCell(resourceItems.satinSilk.displayText)} | ${mdCell(resourceItems.buildingMaterial.displayText)} | ${mdCell(resourceItems.yuanbao.displayText)} | ${mdCell(resourceItems.gold.displayText)} | ${mdCell(doubleGold.remainingText)} | ${mdCell(doubleGold.eTimeText)} |

水滴计算：${waterDrop.formulaText}；恢复间隔：${waterDrop.restoreIntervalText}；下一滴：${waterDrop.nextRestoreText}。

${waterDropFlowLabel}：${waterDropFlow.flowText}。

## 自动化队列

| 模块 | 待执行动作 | 当前状态 | 规则 |
| --- | ---: | --- | --- |
${automationMd}

## 补种阻断诊断
${plantingRule.ruleText}

| 组 | 原因 | 空地 | 水滴 | 目标花 | 当前成熟跨度 | 预测成熟跨度 |
| --- | --- | ---: | ---: | ---: | --- | --- |
${plantingBlockerMd || "| - | 暂无同熟窗口阻断 | - | - | - | - | - |"}

## 公会土地状态

明细每 ${htmlRefreshSeconds} 秒随状态页刷新；自动收获每 ${Math.floor(fmlLandScanIntervalMs / 1000)} 秒主动扫描一次，若刷新状态已可收获则立即复核并收获。成熟判断按 c_fmlLandLvl[lvl].time/stock 和 lastCalcTime/startTime，不按花朵自身成熟时间。

| 土地ID | 花名 | flowerId | 等级 | 成熟数量 | stock | 状态 | 开始时间 | 预计成熟 | lastCalcTime | 判定来源 |
| ---: | --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- | --- |
${fmlLandMd || "| - | 暂无公会土地状态 | - | - | - | - | - | - | - | - | - |"}

## 花架金币状态

${flowerRackRuleText}；库存不足时会先制作补到能凑满的整组再上架。

| 花架 | 状态 | 花艺 | 数量 | 上架时间 | 剩余时间 | 售卖进度 |
| ---: | --- | --- | ---: | --- | --- | --- |
${flowerRackMd || "| - | 暂无花架状态 | - | - | - | - | - |"}

## 珍珠采集状态

只使用世界推荐；空闲坑位且雇佣卡大于 ${mdCell(pearlHireItemReserveCount)} 张时自动雇佣，始终保留 ${mdCell(pearlHireItemReserveCount)} 张；已产出的珍珠会一键收取。雇佣卡剩余：${mdCell(pearlStatus.hireItemCount ?? "-")}（itemId ${mdCell(pearlStatus.hireItemId ?? "-")}）。

| 坑位 | 状态 | 雇佣玩家 | 可收珍珠 | 本轮总产量 | 采集剩余 | 休息剩余 | 采集结束 |
| ---: | --- | ---: | ---: | ---: | --- | --- | --- |
${pearlMd || "| - | 暂无珍珠状态 | - | - | - | - | - | - |"}

## 材料商城状态

入口：右下角悬浮面板 -> 商城 -> 材料。当前金币 ${materialShopStatus.goldCount}，当前可买金币总价 ${materialShopStatus.totalGoldCost}；${materialShopStatus.reasonText}。自动刷新：${materialShopRefreshOptions.enabled ? `已开启（${materialShopRefreshOptions.windowStart}-${materialShopRefreshOptions.windowEnd}，单次价格 ≤ ${materialShopRefreshOptions.maxCostYuanbao} 元宝）` : "未开启"}；剩余基础免费次数 ${materialShopStatus.refresh.remainingFreeRefreshTimes}，下一次价格 ${materialShopStatus.refresh.nextRefreshCostYuanbao} 元宝，本轮已刷新 ${context.summary?.materialShopRefreshCount ?? 0} 次、已消费 ${context.summary?.materialShopSpentYuanbao ?? 0} 元宝，停止原因 ${context.summary?.materialShopRefreshStopReason ?? "-"}。自动刷新倒计时：${materialShopStatus.refresh.remainingText}。

| 序号 | shopId | 材料 | itemId | 数量 | 单价 | 限购 | 已购 | 剩余 | 状态 | 说明 |
| ---: | ---: | --- | ---: | ---: | --- | ---: | ---: | ---: | --- | --- |
${materialShopMd || "| - | - | 暂无材料商城状态 | - | - | - | - | - | - | - | - |"}

## 丝绸/建材订单状态

只在非视频/广告订单、材料足够且冷却结束时自动提交；已完成订单数优先取发布板 cntMap，缺失时才取经营状况面板，订单finishCnt仅作原始参考。自动提交会预测本轮提交后的居民订单板总数，避免把总数推进 50/100。${residentBoardSummary}。

| 订单 | 状态 | 已完成订单数 | 采用来源 | 弹窗完成数 | 经营状况完成数 | 订单finishCnt | 自动提交 | 视频/广告 | 剩余时间 | 冷却时间 | 需求 |
| --- | --- | ---: | --- | ---: | ---: | ---: | --- | --- | --- | --- | --- |
${orderMd || "| - | - | - | - | - | - | - | - | - | - | - | - |"}

## 宫廷订单状态

只在双倍金币剩余时间大于等于 1 分钟，并且所需花朵库存足够时自动提交。

| 状态 | 自动处理 | 花朵 | flowerId | 库存 | 需求 | 缺少 | 双倍金币剩余 | 生成时间 |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |
${palaceMd || "| 暂无宫廷订单 | - | - | - | - | - | - | - | - |"}

## 主线任务状态

当前主线任务进度达标且未领取时自动提交；接口：gs.taskMain.recv。

${mainTaskDetailText}

| 任务ID | 状态 | 自动处理 | 进度 | 当前值 | 目标值 | 任务说明 | 数据来源 |
| ---: | --- | --- | --- | ---: | ---: | --- | --- |
${mainTaskMd}

## 每日任务状态

每日任务进度达标且未领取时调用 gs.taskDly.recv；活跃分达到 c_task_dly.$boxes 档位时调用 gs.taskDly.recvBox（idx 从 0 开始）；跨天或数据缺失时先 gs.taskDly.enter。

${dailyTaskSummaryText}

| 任务ID | 任务说明 | 进度 | 状态 | 活跃分 |
| ---: | --- | --- | --- | ---: |
${dailyTaskMd || "| - | 暂无每日任务状态 | - | - | - |"}

| 宝箱 idx | 所需活跃分 | 礼包ID | 状态 |
| ---: | ---: | ---: | --- |
${dailyTaskBoxMd || "| - | - | - | 暂无宝箱档位 |"}

## 福利宝箱状态

主屏幕「福利」面板：c_benefitBox.$boxCd（3600 秒）每小时生成 1 个，上限 c_benefitBox.$boxMax（8 个）；有可用宝箱时调用 gs.benefitBox.draw，默认每小时检查一次。

${benefitBoxStatus.reasonText}

| 可领数量 | 服务端计数 | 生成间隔 | 计时起点 | 下一个宝箱 |
| --- | ---: | --- | --- | --- |
| ${mdCell(benefitBoxStatus.availableText)} | ${mdCell(benefitBoxStatus.drawCnt ?? "-")} | ${mdCell(benefitBoxStatus.boxCdText)} | ${mdCell(benefitBoxStatus.resetAtText || "-")} | ${mdCell(benefitBoxStatus.nextBoxAtText || "-")} |

## 顾客订单状态

${CUSTOMER_ORDER_STATUS_RULE_TEXT}。${customerSummaryText}

| NPC | 状态 | 自动处理 | 花坊币收益 | 历史最高（审计） | 当前放行列表 | 收益决策 | 花艺 | artId | 成品库存 | 需要成品 | 缺少成品 | 花瓶 | 所需花库存 | 双倍金币剩余 | 生成时间 |
| ---: | --- | --- | ---: | ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
${customerMd || "| - | 暂无顾客订单 | - | - | - | - | - | - | - | - | - | - | - | - | - | - |"}

## 本次启动记录

脚本启动时间：${mdCell(runHistory.startedAtText)}；${mdCell(customerHistorySummaryText)}；检查记录用于说明每轮是否看到顾客订单，处理记录记录本次脚本进程启动后的自动制作、提交或官方拒绝动作；未在放行列表的已知收益订单标记为暂时没货并按官方按钮拒绝，不制作、不提交且不更新历史审计记录；收益未知、订单/配置数据不足或放行列表为空保持待处理并 fail-closed；只有最终完成才更新历史审计记录。

### 顾客订单检查记录

| 序号 | 时间 | 轮次 | 步骤 | 订单数 | 待执行动作 | 结果 | 双倍金币可用 | 双倍金币剩余 | 订单摘要 |
| ---: | --- | ---: | ---: | ---: | ---: | --- | --- | --- | --- |
${customerCheckMd || "| - | 本次启动后暂无顾客订单检查记录 | - | - | - | - | - | - | - | - |"}

### 顾客订单处理记录

| 序号 | 时间 | 轮次 | NPC | 花艺 | 处理结果 | 原因 | 所需花 |
| ---: | --- | ---: | ---: | --- | --- | --- | --- |
${customerHistoryMd || "| - | 本次启动后暂无顾客订单处理 | - | - | - | - | - | - |"}

## 花艺库存


只显示当前背包中数量大于 0 的花艺；花艺名称在道具名与花瓶名相同时按“花瓶名：花朵组合”生成。

| 花艺名称 | artId | 花艺数量 | 售卖单价 | 所用花瓶 | 花朵及数量 |
| --- | ---: | ---: | --- | --- | --- |
${flowerArtMd || "| - | - | - | - | - | 暂无花艺库存 |"}


## 已培育花库存


显示仓库里已有的花、已获取但未培育的花，以及培育/土地记录中出现过的花；已培育和未培育分表显示。已培育表按花朵库存 > flowerId 排序，未培育表按已获得 > 花朵库存 > flowerId 排序。已培育按 cultivateMap 等级大于 1 判断，已获得按 cultivateMap 中存在培育等级判断。获取途径从 c_flower.seedId 对应的种子道具读取，培育所需材料从 c_flower.culCost 读取。收获间隔时间 = 等级基础时间 - 进阶技能“收获间隔时间减少”，不是土地倒计时。

| 花名 | flowerId | 库存 | 培育等级 | 获取途径 | 收获间隔时间 | 当前种植数 | 培育时间 |
| --- | --- | ---: | --- | --- | --- | ---: | --- |
${cultivatedInvMd || "| - | - | - | - | 暂无已培育花朵 | - | - | - |"}


## 未培育花库存


| 花名 | flowerId | 库存 | 培育等级 | 获取途径 | 收获间隔时间 | 培育时间 | 培育所需材料 | 缺少的材料清单 |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- |
${uncultivatedInvMd || "| - | - | - | - | 暂无未培育花朵 | - | - | - | - |"}


## 土地种植状态


| 土地ID | 花名 | flowerId | 等级 | 状态 | 成熟时间 | 剩余时间 | 已收获次数 |
| --- | --- | --- | ---: | --- | --- | --- | ---: |
${landMd || "| - | - | - | - | - | - | - | - |"}

`;

  // RQ-3：请求队列快照写进状态文档，刷新页面就能看到「本轮/累计发了多少请求」；
  // 队列没激活（例如单测直接调写文档）时写 null，不伪造 0。
  const requestQueueSnapshot = getActiveRequestQueue()?.snapshot() ?? null;
  const requestQueue = requestQueueSnapshot
    ? {
        minIntervalMs: requestQueueSnapshot.minIntervalMs,
        maxRequestsPerCycle: requestQueueSnapshot.maxRequestsPerCycle,
        cycleSentCount: requestQueueSnapshot.cycleSentCount,
        totalSentCount: requestQueueSnapshot.totalSentCount,
        cycleIfacesCount: requestQueueSnapshot.cycleIfaces.length,
        lastRecords: requestQueueSnapshot.lastRecords,
      }
    : null;
  // Batch 4：最近动作流水（统一执行器写入 state.actionLedger），只取最近 20 条，避免状态 JSON 变大。
  const recentActions = typeof state?.actionLedger?.snapshot === "function"
    ? state.actionLedger.snapshot(20)
    : [];
  // 日常循环实测记账（2026-12-17-loop-stats）：状态文档顶层紧凑视图；完整明细在 runtime 独立统计文件。
  // 无 runtime 的 state（单测/启动前）也输出占位，不抛错。
  const loopMeasurements = state?.loopMeasurements && typeof state.loopMeasurements.getStatusView === "function"
    ? state.loopMeasurements.getStatusView()
    : buildLoopMeasurementsStatusView(null);
  // 培育成功分享奖励（c_share[7]）只读状态：默认开关、实机验证标记、每花账本、本轮计划/最近结果。
  let cultivationShareRewardState = null;
  try {
    const cultivationShareRewardStatePath = resolveCultivationShareStatePath({
      statePath: process.env.CULTIVATION_SHARE_STATE_PATH || undefined,
      settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
      profileId: process.env.PROFILE_ID || null,
    });
    cultivationShareRewardState = loadCultivationShareState({
      statePath: cultivationShareRewardStatePath,
      profileId: process.env.PROFILE_ID || null,
    }).state;
  } catch {}
  const cultivationShareReward = buildCultivationShareRewardStatus({
    sync: syncValue,
    settings: readProfileAutomationSettings(),
    state: cultivationShareRewardState,
    lastRound: state?.cultivationShareReward ?? null,
    nameMap: flowerNames,
    nowMs: now.getTime(),
  });
  // 订单驱动新花培育（gs.cultivate.cultivate）只读状态：默认关/未实机、候选原因、冷却、最近结果。
  let orderCultivationState = null;
  try {
    const orderCultivationStatePath = resolveCultivationStartStatePath({
      statePath: process.env.CULTIVATION_START_STATE_PATH || undefined,
      settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
      profileId: process.env.PROFILE_ID || null,
    });
    orderCultivationState = loadCultivationStartState({
      statePath: orderCultivationStatePath,
      profileId: process.env.PROFILE_ID || null,
    }).state;
  } catch {}
  // 刚开种但预计未成熟的花：让 recv 状态也不把它们列为候选（与请求侧守卫同一张表）。
  const cultivationStartRecvNotBefore = buildCultivationStartRecvNotBefore(orderCultivationState, {
    nowMs: now.getTime(),
  });
  // 成熟培育成果自动领取（gs.cultivate.recv）只读状态：默认/开关、账本候选、pending、冷却、本轮结果。
  let cultivationRecvState = null;
  try {
    const cultivationRecvStatePath = resolveCultivationRecvStatePath({
      statePath: process.env.CULTIVATION_RECV_STATE_PATH || undefined,
      settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
      profileId: process.env.PROFILE_ID || null,
    });
    cultivationRecvState = loadCultivationRecvState({
      statePath: cultivationRecvStatePath,
      profileId: process.env.PROFILE_ID || null,
    }).state;
  } catch {}
  const cultivationRecvEnabled = isCultivationRecvEnabled(process.env);
  const cultivationRecv = buildCultivationRecvStatus({
    sync: syncValue,
    state: cultivationRecvState,
    lastRound: state?.cultivationRecv ?? null,
    nameMap: flowerNames,
    nowMs: now.getTime(),
    enabled: cultivationRecvEnabled,
    envDisabled: !cultivationRecvEnabled,
    notBeforeByFlowerId: cultivationStartRecvNotBefore,
  });
  const orderCultivationEnabled = isCultivationStartEnabled(process.env);
  const orderCultivation = buildOrderCultivationStatus({
    sync: syncValue,
    orders: customerStatus.orders,
    state: orderCultivationState,
    lastRound: state?.orderCultivation ?? null,
    nameMap: flowerNames,
    nowMs: now.getTime(),
    enabled: orderCultivationEnabled,
    envDisabled: !orderCultivationEnabled,
  });
  // 一日 VIP 特权卡用卡 + 每日 VIP 礼包（默认关、未实机）：只读状态与账本摘要。
  let vipTimingState = null;
  try {
    const vipTimingStatePath = resolveVipTimingStatePath({
      statePath: process.env.VIP_TIMING_STATE_PATH || undefined,
      settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
      profileId: process.env.PROFILE_ID || null,
    });
    vipTimingState = loadVipTimingState({
      statePath: vipTimingStatePath,
      profileId: process.env.PROFILE_ID || null,
    }).state;
  } catch {}
  const vipTiming = buildVipTimingStatus({
    sync: syncValue,
    env: process.env,
    state: vipTimingState,
    lastRound: state?.vipTiming ?? null,
    nowMs: now.getTime(),
  });
  const statusJson = {
    updatedAt: formatDateTime(now),
    ...(automationRunId ? { automationRunId } : {}),
    statusMode,
    moduleHealth,
    accountScheduler,
    customerOrderScheduler,
    customerOrderQueue,
    timeAuthority,
    cycle: context.cycle ?? null,
    step: context.step ?? null,
    requestQueue,
    recentActions,
    measurements: loopMeasurements,
    cultivationShareReward,
    cultivationRecv,
    orderCultivation,
    vipTiming,
    selectionRule: resolvePlantSelectionRuleText(),
    plantingRule,
    plantingBlockers,
    waterDecision,
    waterRefillBlockedReason,
    waterRefillBlockedReasonText,
    lastActionWaterDropFlow,
    inventoryScope: "owned/acquired flower inventory plus cultivated and planted flowers",
    inventorySource: "$usrTot.data.bag merged with $usrTot.itemAddChg.itemMap, cultivateTot.cultivateMap, current land flower ids, and c_flower.seedId -> c_item acquisition text",
    resources: {
      waterDropItemId: 7,
      waterDropCount,
      waterDrop,
      waterDropFlow,
      lastActionWaterDropFlow,
      items: resourceItems,
      pearlCount: resourceItems.pearl.count,
      flowerShopCoinCount: resourceItems.flowerShopCoin.count,
      satinSilkCount: resourceItems.satinSilk.count,
      buildingMaterialCount: resourceItems.buildingMaterial.count,
      yuanbaoCount: resourceItems.yuanbao.count,
      goldCount: resourceItems.gold.count,
      doubleGold,
    },
    accountLevel,
    experienceGuard,
    automationQueue: {
      nextMatureTime,
      nextMatureTimeText: formatDateTime(nextMatureTime),
      nextMatureInSeconds,
      nextMatureText,
      nextFmlLandScanAt: nextFmlLandScanText,
      rows: automationRows,
    },
    freeWater: {
      autoReceiveRule: "only when a plantable land group exists and pre-plant water drops are below the plant refill threshold, call gs.freeWater.recv inside a free water worker slot; do not use bucket, ad, share, or patch receive",
      pendingReceive: freeWaterStatus.canReceive,
      ...freeWaterStatus,
    },
    waterwheel: {
      autoReceiveRule: waterwheelAutoReceiveRule,
      ...waterwheelStatus,
      pendingWaterwheelActions: waterwheelActions,
      receivedCount: context.summary?.waterwheelReceivedCount ?? 0,
      normalReceivedCount: context.summary?.waterwheelNormalReceivedCount ?? 0,
      videoBaseReceivedCount: context.summary?.waterwheelVideoBaseReceivedCount ?? 0,
    },
    runHistory,
    flowerRack: {
      autoHandleRule: "collect every mature rack gold one by one at whatever gold multiplier is active (double gold / ad-free card = 2x, otherwise 1x); craft up to the target shortfall when it reaches at least one whole group, then shelf every whole group that has a free rack; double gold or ad-free card only changes the amount settled at recv time",
      pendingFlowerRackActions: flowerRackActions,
      ...flowerRackStatus,
    },
    pearl: {
      autoHandleRule: `use world recommended users only; hire into idle pearl places only when hire item count is greater than ${pearlHireItemReserveCount}; keep ${pearlHireItemReserveCount} hire items reserved; never use friend/random sources`,
      pendingPearlActions: pearlActions,
      ...serializePearlStatus(pearlStatus),
    },
    materialShop: {
      autoHandleRule: "open the third shop under right-bottom floating panel -> shop -> material; list current shopCultivate.infoMap rows; buy all visible gold-priced materials only when current gold covers the full total; optional pre-midnight refresh is fail-closed and uses the configured inclusive per-refresh yuanbao cap (hard maximum 16)",
      pendingMaterialShopActions: materialShopActions,
      ...materialShopStatus,
      refreshAutomation: {
        ...materialShopRefreshOptions,
        refreshCount: context.summary?.materialShopRefreshCount ?? 0,
        freeRefreshCount: context.summary?.materialShopFreeRefreshCount ?? 0,
        paidRefreshCount: context.summary?.materialShopPaidRefreshCount ?? 0,
        spentYuanbao: context.summary?.materialShopSpentYuanbao ?? 0,
        failedCount: context.summary?.materialShopRefreshFailedCount ?? 0,
        stopReason: context.summary?.materialShopRefreshStopReason ?? null,
      },
    },
    fmlLand: {
      autoHandleRule: "refresh guild land status with status page; actively scan every 15 minutes; bypass the interval when cached status is harvestable; estimate maturity from c_fmlLandLvl[lvl].time/stock and lastCalcTime/startTime, not flower maturity",
      scanIntervalSeconds: Math.floor(fmlLandScanIntervalMs / 1000),
      lastScanAt: state.lastFmlLandScanAttemptAtMs ? formatDateTime(state.lastFmlLandScanAttemptAtMs) : "-",
      nextScanAt: nextFmlLandScanText,
      ...fmlLandStatus,
    },
    specialOrders: {
      autoSubmitRule: "satin/decorate completion count uses home-popup cntMap first and business-statistics fallback; submit only when canFinish=true, isVideo=false, and this cycle will not advance resident board total to 50/100",
      pendingAutoSubmitActions: orderActions,
      ...orderStatus,
    },
    ordinaryResidentOrders: {
      autoSubmitRule: ordinaryResidentAutoSubmitSetting.singleSampleValidationEnabled
        ? "explicit single-sample validation only: one auto-loop cycle, one ordinary step, other configured reward handlers disabled, special daily-limit automation gate bypassed"
        : "ordinary resident order auto-submit switch is independent of main-task type, progress, and receive status; submit only when ordinary order conditions and satin/decorate daily limits pass",
      autoSubmitEnabled: ordinaryResidentAutoSubmitSetting.ordinaryAutoSubmitEnabled,
      ordinaryAutoSubmitEnabled: ordinaryResidentAutoSubmitSetting.ordinaryAutoSubmitEnabled,
      levelUpAutoSubmitEnabled: ordinaryResidentAutoSubmitSetting.levelUpEnabled,
      autoSubmitSource: ordinaryResidentAutoSubmitSetting.source,
      singleSampleValidationEnabled:
        ordinaryResidentAutoSubmitSetting.singleSampleValidationEnabled === true,
      specialDailyLimitBypassed:
        ordinaryResidentAutoSubmitSetting.bypassSpecialOrderDailyLimit === true,
      pendingAutoSubmitActions: ordinaryResidentOrderActions,
      ordinaryResidentOrderGateReason,
      submittedCount: context.summary?.ordinaryResidentOrderSubmittedCount ?? 0,
      submittedActions: context.summary?.ordinaryResidentOrderSubmittedActions ?? [],
      failedActions: context.summary?.ordinaryResidentOrderFailedActions ?? [],
      mainTaskStatusAfter: mainTaskStatus,
      satinDailyLimitReached: orderStatus.satin?.dailyLimitReached ?? false,
      decorateDailyLimitReached: orderStatus.decorate?.dailyLimitReached ?? false,
      ...orderStatus.ordinary,
    },
    palaceOrders: {
      autoSubmitRule: "submit palace order only while double gold has at least one minute left and required flower stock is enough",
      pendingPalaceOrderActions: palaceOrderActions,
      ...palaceStatus,
    },
    mainTasks: {
      autoSubmitRule: "when taskTot.main current task progress is complete and not received, call gs.taskMain.recv; repeat within MAIN_TASK_MAX_SUBMIT_PER_CYCLE",
      detailText: mainTaskDetailText,
      pendingMainTaskActions: mainTaskActions,
      ...mainTaskStatus,
    },
    dailyTasks: {
      autoSubmitRule: "when taskTot.dly task progress reaches its target and is not received, call gs.taskDly.recv({id}); when today's activity score reaches a c_task_dly.$boxes tier, call gs.taskDly.recvBox({idx}); taskTot.dly is refreshed by gs.taskDly.enter at daily reset or when missing",
      pendingDailyTaskActions: dailyTaskActions,
      ...dailyTaskStatus,
    },
    benefitBox: {
      autoReceiveRule: "main-screen welfare panel: c_benefitBox.$boxCd (3600s) spawns one box per hour up to $boxMax (8); when drawCnt > 0 call gs.benefitBox.draw, checked once per hour",
      pendingBenefitBoxActions: benefitBoxActions,
      ...benefitBoxStatus,
    },
    orderMilestones: {
      autoReceiveRule: "resident order milestone: today count = cntMap[105].tdyCnt + max(cntMap[109].tdyCnt - 1, 0) + max(cntMap[116].tdyCnt - 1, 0) (official client getOrderTdyNum(1/7/8) mapping); when a c_orderRwd.$targetNum tier (15/30/45/60) is reached and recvIds does not contain its target, call gs.orderFlower.recvOrderRwd({target}) in ascending order; failure cooldown 10 minutes",
      pendingOrderMilestoneActions: orderMilestoneActions,
      receivedCount: context.summary?.orderMilestoneReceivedCount ?? 0,
      receivedActions: context.summary?.orderMilestoneReceivedActions ?? [],
      failedActions: context.summary?.orderMilestoneFailedActions ?? [],
      ...orderMilestoneStatus,
    },
    cyclicNote: {
      autoReceiveRule: cyclicNoteNaturalCompletion.enabled
        ? (cyclicNoteNaturalCompletion.onlyHighestRewardTask
          ? "Active phase only: receive all authoritative completed three-slot tasks first; when none is complete, prefer the highest 1107 reward supported unfinished task; never direct-finish, reroll, unlock, gift, box, or shop."
          : "Active phase only: receive all authoritative completed three-slot tasks first; when none is complete, process supported unfinished tasks in slot order without allowing a blocked candidate to starve the next task; never direct-finish, reroll, unlock, gift, box, or shop.")
        : "Automation disabled: display the current activity and three-slot task progress only; do not enter, advance, or receive tasks; forbids refresh, unlock, direct finish, gift, box, and shop actions.",
      naturalCompletion: cyclicNoteNaturalCompletion,
      naturalPlan: cyclicNoteNaturalPlan,
      pendingReceiveActions: cyclicNoteActions,
      actionCount: context.summary?.cyclicNoteActionCount ?? 0,
      receivedCount: context.summary?.cyclicNoteReceivedCount ?? 0,
      failedCount: context.summary?.cyclicNoteFailedCount ?? 0,
      actions: context.summary?.cyclicNoteActions ?? [],
      failedActions: context.summary?.cyclicNoteFailedActions ?? [],
      ...cyclicNoteStatus,
    },
    cyclicStory: {
      autoSubmitRule: cyclicStoryOnlyHighestExperienceSetting.enabled
        ? "Active phase only: lock the latest enter three orders; if any is cooling, wait for all three; then submit only the highest expectedExperience order; do not downgrade for shortage; maximum 1 per cycle; forbids reroll, paid cooldown removal, gift, progress reward, and shop actions."
        : "Active phase only: submit an expired order when configured flower inventory is enough; re-enter after every success; maximum 3 per cycle; forbids reroll, paid cooldown removal, gift, progress reward, and shop actions.",
      autoSubmitEnabled: cyclicStoryAutoSubmitSetting.enabled,
      autoSubmitSource: cyclicStoryAutoSubmitSetting.source,
      onlyHighestExperienceOrder: cyclicStoryOnlyHighestExperienceSetting.enabled,
      onlyHighestExperienceSource: cyclicStoryOnlyHighestExperienceSetting.source,
      pendingAutoSubmitActions: cyclicStoryActions,
      actionCount: context.summary?.cyclicStoryActionCount ?? 0,
      submittedCount: context.summary?.cyclicStorySubmittedCount ?? 0,
      failedCount: context.summary?.cyclicStoryFailedCount ?? 0,
      actions: context.summary?.cyclicStoryActions ?? [],
      failedActions: context.summary?.cyclicStoryFailedActions ?? [],
      ...cyclicStoryStatus,
    },
    customerOrders: {
      autoSubmitRule: CUSTOMER_ORDER_ACTION_RULE_TEXT,
      pendingCustomerOrderActions: decoratedCustomerOrderActions,
      customerOrderQueue,
      ...customerStatus,
    },
    flowerArtInventory: {
      sortRule: "owned flower art only; unit sell price descending, then artId ascending",
      sourcePath: "c_flowerArt + c_item + flower-names + $usrTot.data.bag",
      total: flowerArtInventory.length,
      rows: flowerArtInventory,
    },
    selectedPlantFlower: gardenSnapshot.recommendation.plantFlower ? {
      ...gardenSnapshot.recommendation.plantFlower,
      flowerName: flowerName(gardenSnapshot.recommendation.plantFlower.flowerId, flowerNames),
      flowerLabel: formatFlowerLabel(gardenSnapshot.recommendation.plantFlower.flowerId, flowerNames),
      maturitySeconds: selectedPlantInventory?.maturitySeconds ?? null,
      maturityRawCd: selectedPlantInventory?.maturityRawCd ?? null,
      maturityText: formatMaturitySeconds(selectedPlantInventory?.maturitySeconds),
      baseMaturityText: formatMaturitySeconds(selectedPlantInventory?.maturityRawCd),
      advanceHarvestIntervalReductionSeconds: selectedPlantInventory?.advanceHarvestIntervalReductionSeconds ?? 0,
      advanceHarvestIntervalReductionText: formatPlainSeconds(selectedPlantInventory?.advanceHarvestIntervalReductionSeconds ?? 0),
      advanceEffects: selectedPlantInventory?.advanceEffects || {},
      advanceSlots: selectedPlantInventory?.advanceSlots || [],
      maturitySource: selectedPlantInventory?.maturitySource || "-",
      cTimeText: formatDateTime(gardenSnapshot.recommendation.plantFlower.cTime),
    } : null,
    inventorySorted: decoratedInventory.map((item) => ({
      ...item,
      flowerLabel: formatFlowerLabel(item.flowerId, flowerNames),
    })),
    cultivatedInventorySorted: cultivatedInventory.map((item) => ({
      ...item,
      flowerLabel: formatFlowerLabel(item.flowerId, flowerNames),
    })),
    uncultivatedInventorySorted: uncultivatedInventory.map((item) => ({
      ...item,
      flowerLabel: formatFlowerLabel(item.flowerId, flowerNames),
    })),
    plantCandidatesSorted: gardenSnapshot.candidates.map((item) => ({
      ...item,
      flowerName: flowerName(item.flowerId, flowerNames),
      flowerLabel: formatFlowerLabel(item.flowerId, flowerNames),
      cTimeText: formatDateTime(item.cTime),
    })),
    landRows: gardenSnapshot.land.rows.map((row) => ({
      ...row,
      flowerName: row.flowerId ? flowerName(row.flowerId, flowerNames) : "-",
      statusText: landStatusText(row),
      nextTimeText: formatDateTime(row.nextTime),
      remainingText: fmtDuration(remainingMs(row)),
    })),
    summary: {
      ...(context.summary?.autoOnly ? { autoOnly: context.summary.autoOnly } : {}),
      loopError: context.summary?.loopError ?? null,
      loopErrorAt: context.summary?.loopErrorAt ?? null,
      automationStopped,
      accountLevel,
      experienceGuard,
      timeAuthority,
      statusMode,
      moduleHealth,
      accountScheduler,
      customerOrderScheduler,
      customerOrderQueue,
      moduleHealthUnhealthyCount: moduleHealth.unhealthyCount ?? 0,
      cycleErrors,
      cycleErrorCount: cycleErrors.length,
      totalLand: gardenSnapshot.land.total,
      emptyCount: gardenSnapshot.land.empty.length,
      growingCount: gardenSnapshot.land.growing.length,
      matureCount: gardenSnapshot.land.mature.length,
      waterDropCount,
      waterDropText: waterDrop.displayText,
      pearlCount: resourceItems.pearl.count,
      pearlText: resourceItems.pearl.displayText,
      flowerShopCoinCount: resourceItems.flowerShopCoin.count,
      flowerShopCoinText: resourceItems.flowerShopCoin.displayText,
      satinSilkCount: resourceItems.satinSilk.count,
      satinSilkText: resourceItems.satinSilk.displayText,
      buildingMaterialCount: resourceItems.buildingMaterial.count,
      buildingMaterialText: resourceItems.buildingMaterial.displayText,
      yuanbaoCount: resourceItems.yuanbao.count,
      yuanbaoText: resourceItems.yuanbao.displayText,
      goldCount: resourceItems.gold.count,
      goldText: resourceItems.gold.displayText,
      waterDropFormulaText: waterDrop.formulaText,
      waterDropNextRestoreText: waterDrop.nextRestoreText,
      waterDropBeforeWaterText: waterDropFlow.beforeWaterText,
      waterDropRestoredBeforeWater: waterDropFlow.restoredBeforeWater,
      waterDropWateredCount: waterDropFlow.wateredCount,
      waterDropFlowText: waterDropFlow.flowText,
      lastActionWaterDropFlowText: lastActionWaterDropFlow?.flowText ?? null,
      waterDecisionReason: waterDecision.reason ?? null,
      waterDecisionCanReceiveWater: waterDecision.canReceiveWater,
      waterRefillBlockedReason,
      plantedCount: context.summary?.plantedCount ?? 0,
      plantedFlowerBreakdown: context.summary?.plantedFlowerBreakdown ?? [],
      plantFillRule: context.summary?.plantFillRule ?? null,
      plantingBlockerCount: plantingBlockers.length,
      wateredCount: context.summary?.wateredCount ?? 0,
      freeWaterActionCount: context.summary?.freeWaterActionCount ?? 0,
      freeWaterReceivedCount: context.summary?.freeWaterReceivedCount ?? 0,
      freeWaterThreshold: freeWaterStatus.threshold,
      freeWaterTodayReceivedCount: freeWaterStatus.receivedCountToday,
      freeWaterDailyMaxCount: freeWaterStatus.maxDailyCount,
      waterwheelActionCount: context.summary?.waterwheelActionCount ?? 0,
      waterwheelReceivedCount: context.summary?.waterwheelReceivedCount ?? 0,
      waterwheelNormalReceivedCount: context.summary?.waterwheelNormalReceivedCount ?? 0,
      waterwheelVideoBaseReceivedCount: context.summary?.waterwheelVideoBaseReceivedCount ?? 0,
      waterwheelThreshold: waterwheelStatus.threshold,
      waterwheelRemainingBucketCount: waterwheelStatus.remainingBucketCount,
      waterwheelMaxBucketCount: waterwheelStatus.maxBucketCount,
      waterwheelStoredBucketCount: waterwheelStatus.storedBucketCount,
      waterwheelStoredBucketMax: waterwheelStatus.storedBucketMax,
      waterwheelStoredBucketCapacity: waterwheelStatus.storedBucketCapacity,
      waterwheelClaimedBucketCount: waterwheelStatus.claimedBucketCount,
      waterwheelRemainingDailyBucketCount: waterwheelStatus.remainingDailyBucketCount,
      waterwheelNextBucketNo: waterwheelStatus.nextBucketNo,
      waterwheelNextBucketIsVideo: waterwheelStatus.nextBucketIsVideo,
      waterwheelNextBucketGenerationAt: waterwheelStatus.nextBucketGenerationAt,
      waterwheelNextBucketGenerationAtMs: waterwheelStatus.nextBucketGenerationAtMs,
      waterwheelNextBucketGenerationInSeconds: waterwheelStatus.nextBucketGenerationInSeconds,
      speedUpFree: context.summary?.speedUpFree ?? false,
      harvestedCount: context.summary?.harvestedCount ?? 0,
      postWaterSpeedUpFree: context.summary?.postWaterSpeedUpFree ?? false,
      postWaterHarvestedCount: context.summary?.postWaterHarvestedCount ?? 0,
      doubleGoldRemainingText: doubleGold.remainingText,
      doubleGoldEndTimeText: doubleGold.eTimeText,
      specialOrderSubmittedCount: context.summary?.specialOrderSubmittedCount ?? 0,
      ordinaryResidentOrderSubmittedCount: context.summary?.ordinaryResidentOrderSubmittedCount ?? 0,
      ordinaryResidentOrderCompletedCount: orderStatus.ordinary?.completedCount ?? null,
      ordinaryResidentOrderCompletedCountSourceText: orderStatus.ordinary?.completedCountSourceText ?? null,
      palaceOrderSubmittedCount: context.summary?.palaceOrderSubmittedCount ?? 0,
      mainTaskSubmittedCount: context.summary?.mainTaskSubmittedCount ?? 0,
      cyclicStoryActionCount: context.summary?.cyclicStoryActionCount ?? 0,
      cyclicStorySubmittedCount: context.summary?.cyclicStorySubmittedCount ?? 0,
      cyclicStoryFailedCount: context.summary?.cyclicStoryFailedCount ?? 0,
      cyclicNoteActionCount: context.summary?.cyclicNoteActionCount ?? 0,
      cyclicNoteReceivedCount: context.summary?.cyclicNoteReceivedCount ?? 0,
      cyclicNoteFailedCount: context.summary?.cyclicNoteFailedCount ?? 0,
      customerOrderActionCount: context.summary?.customerOrderActionCount ?? 0,
      flowerRackActionCount: context.summary?.flowerRackActionCount ?? 0,
      flowerRackGoldReceivedCount: context.summary?.flowerRackGoldReceivedCount ?? 0,
      flowerRackMakeActionCount: context.summary?.flowerRackMakeActionCount ?? 0,
      flowerRackMadeCount: context.summary?.flowerRackMadeCount ?? 0,
      flowerRackShelvedCount: context.summary?.flowerRackShelvedCount ?? 0,
      flowerRackFailedCount: context.summary?.flowerRackFailedCount ?? 0,
      pearlActionCount: context.summary?.pearlActionCount ?? 0,
      pearlReceivedCount: context.summary?.pearlReceivedCount ?? 0,
      pearlHireCount: context.summary?.pearlHireCount ?? 0,
      pearlDailyFreeCount: context.summary?.pearlDailyFreeCount ?? 0,
      materialShopActionCount: context.summary?.materialShopActionCount ?? 0,
      materialShopBoughtCount: context.summary?.materialShopBoughtCount ?? 0,
      materialShopSpentGold: context.summary?.materialShopSpentGold ?? 0,
      materialShopFailedCount: context.summary?.materialShopFailedCount ?? 0,
      materialShopRefreshCount: context.summary?.materialShopRefreshCount ?? 0,
      materialShopFreeRefreshCount: context.summary?.materialShopFreeRefreshCount ?? 0,
      materialShopPaidRefreshCount: context.summary?.materialShopPaidRefreshCount ?? 0,
      materialShopSpentYuanbao: context.summary?.materialShopSpentYuanbao ?? 0,
      materialShopRefreshFailedCount: context.summary?.materialShopRefreshFailedCount ?? 0,
      materialShopRefreshStopReason: context.summary?.materialShopRefreshStopReason ?? null,
      flowerArtInventoryCount: flowerArtInventory.length,
    },
  };

  // 内容层脱敏：状态 HTML / Markdown / JSON 与 summary 字段在写盘前统一按字段语义脱敏，
  // 账号、他人 UID/昵称、本机路径与 token 不写入产物；业务计数与结构保持不变。
  const safeDocument = redactStatusDocumentContents({
    json: statusJson,
    html,
    md,
    extraSecrets: [process.env.PROFILE_ID || ""],
  });
  const redactedStatusJson = safeDocument.json;
  const fingerprint = buildStatusArtifactFingerprint(redactedStatusJson);
  const writeResults = writeStatusArtifacts([
    { path: htmlPath, content: safeDocument.html, fingerprint },
    { path: mdPath, content: safeDocument.md, fingerprint },
    {
      path: jsonPath,
      content: `${JSON.stringify(redactedStatusJson, null, 2)}\n`,
      fingerprint,
    },
  ]);
  const artifactCompletion = summarizeArtifactSubmission("garden", writeResults, {
    requiredTargets: [jsonPath, htmlPath, mdPath],
  });
  state.lastGardenArtifactCompletion = artifactCompletion;
  if (artifactCompletion.complete) rememberStatusDocumentContext(jsonPath, redactedStatusJson, state);
  for (const result of writeResults) {
    if (!result.ok) {
      console.warn(JSON.stringify({
        step: "statusDocumentWriteError",
        path: maskPath(result.path),
        attempts: result.attempts,
        errorCode: result.errorCode,
        message: redactPlainTextContent(result.errorMessage || "", "text"),
      }));
    }
  }
  if (context.log !== false) {
    console.log(JSON.stringify({ step: "statusDocumentUpdated", htmlPath: maskPath(htmlPath), mdPath: maskPath(mdPath), jsonPath: maskPath(jsonPath) }));
  }
  return {
    chain: "garden",
    fingerprint,
    writeResults,
    artifactCompletion,
  };
}
