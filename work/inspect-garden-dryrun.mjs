import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertGameDataSyncStartAllowed } from "./system/game-data-sync-lock.mjs";
import { writeStatusArtifacts } from "./status-artifact-writer.mjs";
import {
  createAutomationModuleHealthRegistry,
} from "./automation-module-health.mjs";
import { createAccountScheduler } from "./account-scheduler.mjs";
import {
  CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS,
  createCustomerOrderScheduler,
} from "./customer-order-scheduler.mjs";
import {
  getLoopIntervalConfig,
  getLoopSleepSeconds,
} from "./loop-interval.mjs";
import {
  formatDateTime,
  loadFlowerNameMap,
} from "./status-format.mjs";
import {
  buildWaterDropFlow,
  decorateWaterDropStatus,
} from "./water-drop-status.mjs";
import {
  mergeGameSync as mergeLandSync,
  setWaterDropCount,
  summarizePlantCandidates,
} from "./garden-state.mjs";
// 花园资源状态投影（土地/水滴/双倍金币/账号资料），逐字搬自本文件。
import {
  buildWaterDecision,
  getAuthoritativeWaterDropCount,
  getState,
  getWaterDropStatus,
} from "./garden-resource-status.mjs";
// 花园种植上下文（该不该种 / 浇哪组 / 缺多少水），逐字搬自本文件。
import {
  getFirstSeededLandGroup,
  getPlantLandGroupCandidates,
  getPlantLandGroupWindowDecision,
  getPlantWaterRefillContext,
  getSeededLandGroup,
  isImmediateFillPlantingEnabled,
  nonEmptyGroupFlowerIds,
  PLANT_FILL_SELECTION_RULE_TEXT,
  PLANT_LAND_GROUP_SIZE,
  PLANT_LAND_GROUP_WINDOW_SECONDS,
  planImmediatePlantFill,
  plantingBlockerReasonText,
} from "./garden-plant-context.mjs";
// 本地道具增量（回包没体现时补影子账本）。
import {
  applyLocalItemDeltaPatchesForUnchanged,
} from "./garden-item-utils.mjs";
// 花园动作时钟（服务器时间快照 → 本地动作时间 / 每日重置窗口），逐字搬自本文件。
import {
  getResourceActionNowMs,
  resolveResourceActionTime,
} from "./garden-action-time.mjs";
import {
  attachFlowerRackRecommendations,
} from "./flower-rack-state.mjs";
import {
  assertFlowerRackOnlyPlan,
  buildFlowerRackOnlyStatus,
  executeFlowerRackOnlyActions,
  resolveFlowerRackOnlyStage,
} from "./flower-rack-only-gate.mjs";
import {
  resolveRoadGrowOnlyStatePath,
  runRoadGrowOnlyProbe,
} from "./roadgrow-only-gate.mjs";
import { runRoadGrowOnlyScan } from "./roadgrow-scan.mjs";
import { runCollectionOnlyScan } from "./collection-scan.mjs";
import { runSignOnlyScan } from "./sign-scan.mjs";
import {
  resolveRoadGrowBoxStatePath,
  runRoadGrowBoxOnlyClaim,
} from "./roadgrow-box-gate.mjs";
import {
  resolveRoadGrowBox60StatePath,
  runRoadGrowBox60OnlyClaim,
} from "./roadgrow-box60-gate.mjs";
import {
  resolveRoadGrowClaimStatePath,
  runRoadGrowClaimOnly,
} from "./roadgrow-claim-gate.mjs";
import {
  resolveMonthFlowerStatePath,
  runMonthFlowerOnlyBuy,
  runMonthFlowerOnlyScan,
} from "./month-flower-gate.mjs";
import { runMonthFlowerAutoCycle } from "./month-flower-auto.mjs";
import { runVipActivationBridge } from "./vip-activation-bridge.mjs";
import { runFlowerUpgradeOnly } from "./flower-upgrade-only-gate.mjs";
import { resolveFlowerUpgradeGuardStatePath } from "./flower-upgrade-guard-ledger.mjs";
import {
  resolveBenefitBoxOnlyStatePath,
  runBenefitBoxOnlyClaim,
} from "./benefit-box-only-gate.mjs";
import {
  resolveDailyTaskOnlyStatePath,
  runDailyTaskOnlyClaim,
} from "./daily-task-only-gate.mjs";
import { runSignClaimOnly } from "./sign-claim-gate.mjs";
import {
  resolvePearlDailyFreeStatePath,
  runPearlDailyFreeClaim,
} from "./pearl-daily-free-gate.mjs";
// 视频/分享奖励（gs.usr.share / gs.shopGiftbag.enter）—— 纯函数 + 注入式 request，
// 证据与风险说明见 work/video-reward.mjs 头部。所有开关默认关闭。
import {
  isVideoOrderRewardEnabled,
  isVideoShareEnabled,
} from "./video-reward.mjs";
import {
} from "./waterwheel-bucket-state.mjs";
// 游戏协议编解码（签名/schema 反解/响应清洗），逐字搬自本文件。
import {
  getLoginPackageInfo,
  readPackageAppVersionFromManifest,
  schemaGameJsPath,
  schemas,
  washResponse,
} from "./game-protocol-codec.mjs";
// 游戏协议网关（请求 + 回包折回），逐字搬自本文件。
import {
  mergeAccountGatewaySync,
  rawRequest,
  requestSync,
  requestSyncNow,
  requestSyncNowRaw,
} from "./game-protocol-gateway.mjs";
import { createRequestQueue, getActiveRequestQueue, REQUEST_QUEUE_BUDGET_EXCEEDED, resolveRequestQueuePolicy, runWithRequestQueue } from "./request-queue.mjs";
// 奖励段显式顺序表（Batch 5）：顺序不写在平铺代码里，按表执行并由模块校验。
import { runRewardStepTable } from "./cycle-reward-steps.mjs";
// 账号设置读取与默认值（阈值/上限/冷却），逐字搬自本文件后按三层再拆。
import {
  PLANT_SELECTION_RULE_TEXT,
  DEFAULT_PROFILE_SETTINGS,
  ACCOUNT_MODULE_INTERVAL_MS,
  MAX_MATERIAL_SHOP_REFRESH_ATTEMPTS_PER_CYCLE,
} from "./automation-settings-defaults.mjs";
import {
  normalizeProfileSettings,
} from "./automation-settings-normalize.mjs";
import {
  getCyclicStoryAutoSubmitSetting,
  getCyclicNoteOrdinaryResidentAutoSubmitSetting,
  getResidentOrderDailyTarget,
  getCyclicStoryOnlyHighestExperienceSetting,
  getWaterwheelAutomationSetting,
  resolveOrdinaryResidentSingleSampleValidation,
  assertAutoOnlyValueKnown,
  resolvePearlOnlyAutoLoop,
  resolveFlowerRackOnlyAutoLoop,
  resolveRoadGrowOnlyAutoLoop,
  resolveRoadGrowScanAutoLoop,
  resolveCollectionScanAutoLoop,
  resolveSignScanAutoLoop,
  resolveRoadGrowBoxAutoLoop,
  resolveRoadGrowBox60AutoLoop,
  resolveRoadGrowClaimAutoLoop,
  resolveMonthFlowerScanAutoLoop,
  resolveMonthFlowerBuyAutoLoop,
  resolveFlowerUpgradeOnlyAutoLoop,
  resolveBenefitBoxOnlyAutoLoop,
  resolveDailyTaskOnlyAutoLoop,
  resolveVipGiftOnlyAutoLoop,
  resolveSignClaimOnlyAutoLoop,
  resolvePearlDailyFreeOnlyAutoLoop,
  assertRegularGardenCycleAllowed,
  readVideoRewardAutomationSettings,
  getCustomerOrderGenerationDuringWaitRetryIntervalMs,
  isCustomerOrderGenerationDuringWaitEnabled,
} from "./automation-settings-readers.mjs";
// 静态配置表读取（c_shop_giftbag / c_share / c_lvl），逐字搬自本文件。
import {
  summarizeAccountLevel,
} from "./automation-config-cache.mjs";
// HTTP 请求原语（webgw / GW POST 封装 + env 配置），逐字搬自本文件。
import {
  cfg,
  validateConfig,
  postJson,
  postForm,
  webgw,
  gwRequest,
} from "./automation-http-client.mjs";
// 会话/ws 长连接/心跳/日志 tee（无状态部分），逐字搬自本文件。
import {
  installDirectLogTee,
  GAME_ID,
  APP_ID,
  PACKAGE_NAME,
  MDCL,
  MDGID,
  DEFAULT_SERVER_IDX,
  resolveGatewayServerIndex,
  createClientSession1,
  readPackUuid,
  readLoginQueryParam,
  waitForAutomationDelay,
  recoverInflightOnStartup,
  clearInflightForSession,
  rethrowGlobalAutomationError,
  getOnlineHeartTickIntervalMs,
  getAccountSnapshotIntervalMs,
  getAssetSyncIntervalMs,
  GameWs,
  remainingMs,
} from "./automation-session-ws.mjs";
// 订单动作权威刷新与提交校验，逐字搬自本文件。
import {
  requestResidentOrderAction,
} from "./automation-order-authority.mjs";
// 水滴权威判定，逐字搬自本文件。
import {
  mergeAuthoritativeWaterDropSync,
} from "./garden-waterdrop-authority.mjs";
// 同步包增量刷新，逐字搬自本文件。
import {
  refreshLazySync,
} from "./automation-sync-refresh.mjs";
// 珍珠线，逐字搬自本文件。
import {
  autoHandlePearl,
} from "./garden-pearl-line.mjs";
// 材料商店线，逐字搬自本文件。
import {
  getMaterialShopMidnightRefreshOptions,
  autoHandleMaterialShop,
} from "./garden-material-shop-line.mjs";
// 花架线，逐字搬自本文件。
import {
  autoHandleFlowerRack,
} from "./garden-flower-rack-line.mjs";
// 经验保护线（ws 包装层），逐字搬自本文件。
import {
  createExperienceGuardedWs,
  createAutomationAccountCommandGateway,
  createAutomationExperienceLevelGuard,
} from "./automation-experience-guard-ws.mjs";
// 经验保护线（判定层），逐字搬自本文件。
import {
  summarizeLand,
  summarizeExperienceGuard,
  isExperienceRewardIface,
  logExperienceGuardActionSkip,
  refreshExperienceGuardSync,
  createExperienceGuardStopSummary,
} from "./automation-experience-guard-line.mjs";
// 自动化错误分类与请求边界（会话过期/经验保护/用户停止/超时），逐字搬自本文件。
import {
  buildAutomationStoppedSummary,
  classifyAutomationError,
  createUserStoppedError,
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isSessionExpiredPayload,
  isUserStoppedError,
  isWsRequestTimeoutError,
  runAtAutomationRequestBoundary,
  throwIfAutomationStopped,
  wait,
  EXPERIENCE_GUARD_EXIT_CODE,
  SESSION_EXPIRED_EXIT_CODE,
} from "./automation-errors.mjs";
import {
  isAccountCommandGateway,
} from "./account-command-gateway.mjs";
// 土地种植线（播种/浇水/催熟/收获），逐字搬自本文件。
import {
  plantEmptyLands,
  plantEmptyLandsImmediateFill,
  decoratePlantingBlocker,
  waterSeededLandGroup,
  shouldRunFinalGrowthCheck,
  speedUpNearMature,
  harvestMatureLands,
  handleTimeCriticalGrowth,
  isPlantWaterEnoughForRefill,
  logWaterRefillSkip,
  getNearMatureLandRows,
} from "./garden-land-plant-line.mjs";
// 顾客订单刷新，逐字搬自本文件。
import {
  refreshCustomerOrders,
} from "./customer-order-refresh.mjs";
// 顾客订单状态/纯函数，逐字搬自本文件。
import {
  getCustomerOrderFlowerCurrencyRewardReleaseSetting,
  loadCustomerOrderFlowerCurrencyHistoryContext,
  getCustomerOrderNextGenTimeMs,
  getCustomerOrderTimeContext,
  getCustomerOrderGenerationStatus,
  getCustomerOrderNpcPlan,
  customerOrderGenerationErrorCategory,
  customerOrderActionFailureCategory,
} from "./customer-order-state.mjs";
// 土地/资产刷新线，逐字搬自本文件。
import {
  refreshLand,
  refreshLandForPotentialWaterAuthority,
  refreshInventoryBeforePlant,
  refreshStatusSnapshot,
  refreshAssetSync,
  preserveWaterDropCountAfterRefillSync,
} from "./garden-land-refresh-line.mjs";
import {
  autoSubmitCyclicStoryOrders,
} from "./garden-cyclic-story-line.mjs";
import {
  buildTeamOrderRunnerContext,
  createTeamOrderSessionRuntime,
  handleTeamOrderCheckpoint,
} from "./garden-team-order-runtime.mjs";
import {
  autoSubmitMainTasks,
  autoSubmitPalaceOrders,
} from "./garden-palace-order-line.mjs";
import {
  createSpecialOrderRefreshState,
  refreshSpecialOrders,
} from "./garden-special-order-refresh.mjs";
import {
  maybeFlowerArtFirstShareRewardAction,
  maybeLevelUpShareRewardAction,
  maybeCultivationShareRewardAction,
} from "./garden-share-reward-line.mjs";
// 成熟培育成果自动领取（gs.cultivate.recv）：只领 status=1 的已成熟花，默认开启（env AUTO_CULTIVATION_RECV=0 关闭）。
import { maybeCultivationRecvRewardAction } from "./cultivation-recv-line.mjs";
// 订单驱动新花培育开种（gs.cultivate.cultivate）：默认关闭（仅 env AUTO_ORDER_CULTIVATION=1/true/on/yes 开启）；未实机验证。
import { maybeOrderCultivationAction } from "./cultivation-start-line.mjs";
// 一日 VIP 特权卡用卡 + 每日 VIP 礼包：默认关闭（仅 env AUTO_VIP_TIMING=1/true/on/yes 开启）；未实机验证。
import { maybeVipTimingAction } from "./vip-timing-line.mjs";
import {
  autoReceiveFreeWaterDrops,
} from "./garden-free-water-receive-line.mjs";
import {
  autoReceiveOrderMilestones,
} from "./order-milestone-line.mjs";
import { autoHandleDailyTasks } from "./daily-task-line.mjs";
import { autoClaimMails, ensureMailList } from "./mail-line.mjs";
import { autoClaimYzCallDaily } from "./act-yz-call-line.mjs";
import { claimDailySignOnce } from "./sign-line.mjs";
import { claimVideoOrderRewards } from "./video-order-line.mjs";
import { claimLevelRewardsOnce } from "./level-reward-line.mjs";
import { claimTaskExtraRewardsOnce } from "./task-extra-line.mjs";
import { claimCollectionTiersOnce } from "./collection-line.mjs";
import { autoSubmitSpecialOrders } from "./special-order-submit-line.mjs";
import { autoSubmitCustomerOrders } from "./customer-order-line.mjs";
import { autoReceiveWaterwheelBuckets } from "./waterwheel-bucket-line.mjs";
import { claimConfiguredVideoShares } from "./video-share-line.mjs";
import { claimFreeGiftbagsOnce } from "./free-giftbag-line.mjs";
import {
  autoSubmitOrdinaryResidentOrders,
  getOrdinaryResidentPreflightActions,
} from "./ordinary-resident-order-line.mjs";
import {
  debugLandRaw,
  openGameWsSession,
  reopenGameWsSessionWithRetry,
} from "./game-ws-session-line.mjs";
import { createAutomationState } from "./automation-state.mjs";

// 状态文档线（DI-6）：writeStatusDocuments 与上一轮上下文缓存 helper 已搬出
import {
  clearStatusDocumentContextCache,
  writeStatusDocuments,
} from "./status-document-store.mjs";
// 日常循环实测记账（只本地累计、不发请求；见 docs/specs/2026-12-17-loop-stats/plan.md）
import { getOrCreateLoopMeasurementsRuntime } from "./loop-measurements-runtime.mjs";
// 周期汇总线（DI-6）：printSummary 依赖 writeStatusDocuments，单向
import { printSummary } from "./print-summary-line.mjs";
// 心跳 + 公会土地线（DI-6）
import {
  autoHarvestFmlLand,
  refreshOnlineState,
} from "./heartbeat-line.mjs";
// 循环便签线（P2-①）：autoHandleCyclicNote 与它的路由处理器已搬出
import { autoHandleCyclicNote } from "./cyclic-note-line.mjs";
// 花朵升级线（P2-②）：autoUpgradeFlowers 已搬出
import { autoUpgradeFlowers } from "./flower-upgrade-line.mjs";
// 种植选择日志（P2-③）：logPlantSelectionParsed 已搬出
import { logPlantSelectionParsed } from "./plant-selection-log.mjs";
// 一次性命令线（P2-④）：orders-status / plant-one / plant-empty|plant-all-empty 三条命令的实现已搬出
import {
  runOrdersStatusCommand,
  runPlantEmptyCommand,
  runPlantOneCommand,
} from "./cli-command-line.mjs";
import {
  autoReceiveBenefitBox,
} from "./benefit-box-line.mjs";


// 周期状态宿主（DI 化）：实例只在主文件创建一次，逐批把搬出去的状态字段交给它持有。
const automationState = createAutomationState();

installDirectLogTee();



function emitAutomationReady(syncValue, context = {}) {
  if (
    automationState.lastGardenArtifactCompletion
    && !automationState.lastGardenArtifactCompletion.complete
    && process.env.XJSKP_ASYNC_STATUS_WRITER !== "1"
  ) {
    return false;
  }
  const waterDrop = getWaterDropStatus(syncValue);
  const experienceGuard = summarizeExperienceGuard(syncValue);
  console.log(JSON.stringify({
    step: "automationReady",
    readyAt: new Date().toISOString(),
    action: process.env.ACTION || null,
    profileId: process.env.PROFILE_ID || null,
    statusJsonPath: process.env.STATUS_JSON_PATH || null,
    cycle: context.cycle || "startup",
    statusStep: context.step || "startupReady",
    waterDropCount: waterDrop.count,
    waterDropText: `${waterDrop.count}/${waterDrop.displayLimit}`,
    experienceGuardBlocked: experienceGuard.blocked,
  }));
  return true;
}

function writeExperienceGuardStopStatus(syncValue, { cycle = null, action = null, iface = null, step = "experienceGuardStop" } = {}) {
  const { err, experienceGuard, summary } = createExperienceGuardStopSummary(syncValue, { cycle, step });
  logExperienceGuardActionSkip({ cycle, action, iface, experienceGuard });
  writeStatusDocuments(syncValue, {
    step,
    cycle,
    summary,
  }, automationState);
  return err;
}

async function waitWithOnlineHeartTick(ws, gsToken, syncValue, totalMs, options = {}) {
  await throwIfAutomationStopped(options);
  if (!isAccountCommandGateway(ws)) {
    ws = createAutomationAccountCommandGateway(ws, gsToken, syncValue, options);
  }
  ws.observeSync(syncValue, {
    ...options,
    cycle: options.cycle ?? null,
  });
  let next = syncValue;
  const nowFn = options.nowFn || Date.now;
  // 实测记账：等待期心跳里的收获也要逐次记录；只挂在本地 options 上，不改变任何判定/默认值/请求。
  const loopMeasurements = getOrCreateLoopMeasurementsRuntime(automationState, { nowMs: nowFn() });
  options = { ...options, loopMeasurements };
  const waitFn = options.waitFn || wait;
  const statusWriter = options.statusWriter || writeStatusDocuments;
  const statusRefresher = options.statusRefresher || refreshStatusSnapshot;
  const assetSyncRefresher = options.assetSyncRefresher || refreshAssetSync;
  const growthHandler = options.growthHandler || handleTimeCriticalGrowth;
  const customerOrderRefresher = options.customerOrderRefresher || refreshCustomerOrders;
  const customerOrderProcessor = options.customerOrderProcessor || autoSubmitCustomerOrders;
  const flowerNames = options.flowerNames || loadFlowerNameMap();
  const authoritativeSnapshotIntervalMs = options.authoritativeSnapshotIntervalMs
    ?? (options.statusRefreshIntervalMs != null
      ? options.statusRefreshIntervalMs
      : getAccountSnapshotIntervalMs());
  const assetSyncIntervalMs = options.assetSyncIntervalMs ?? getAssetSyncIntervalMs();
  const customerOrderRetryIntervalMs = getCustomerOrderGenerationDuringWaitRetryIntervalMs();
  const scheduler = options.accountScheduler || createAccountScheduler({
    accountId: process.env.PROFILE_ID || null,
    nowFn,
  });
  const customerOrderScheduler = options.customerOrderScheduler || createCustomerOrderScheduler({
    accountId: process.env.PROFILE_ID || null,
    nowFn,
    retryIntervalMs: customerOrderRetryIntervalMs,
    healthCheckIntervalMs: CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS,
  });
  const startMs = nowFn();
  const endMs = startMs + Math.max(0, totalMs);
  if (authoritativeSnapshotIntervalMs > 0 && !scheduler.hasModule("authoritativeSnapshot")) {
    scheduler.defer("authoritativeSnapshot", authoritativeSnapshotIntervalMs, {
      nowMs: startMs,
      intervalMs: authoritativeSnapshotIntervalMs,
    });
  }
  if (assetSyncIntervalMs > 0 && !scheduler.hasModule("assetSync")) {
    scheduler.defer("assetSync", assetSyncIntervalMs, {
      nowMs: startMs,
      intervalMs: assetSyncIntervalMs,
    });
  }
  const onlineHeartTickIntervalMs = getOnlineHeartTickIntervalMs();
  if (!scheduler.hasModule("onlineHeartbeat")) {
    scheduler.defer("onlineHeartbeat", 0, {
      nowMs: startMs,
      intervalMs: onlineHeartTickIntervalMs,
    });
  }
  let lastCustomerOrderGenerationAttemptAtMs = 0;
  // 零延迟兜底（2026-12-09）：记录上一轮循环结束时的时钟，用来识别「这一轮什么都没推进」的空转。
  let lastLoopObservedMs = null;
  while (nowFn() < endMs) {
    await throwIfAutomationStopped(options);
    // 上一轮结束后时钟没有前进（waitMs 恰为 0 且没有任何动作推进时间）时，至少让出 1ms，
    // 否则会无限空转（注入假时钟时是死循环，真实时钟下是白烧 CPU 直到本周期结束）。
    // 第一轮不等待，所以「到期动作发生在 0ms」这类既有顺序与时间戳保持不变。
    if (lastLoopObservedMs != null && nowFn() <= lastLoopObservedMs) {
      await waitForAutomationDelay(1, { ...options, waitFn, delayNowFn: nowFn });
    }
    lastLoopObservedMs = nowFn();
    const nowMs = nowFn();
    const remainingMs = Math.max(0, endMs - nowMs);
    const heartDueInMs = scheduler.dueInMs("onlineHeartbeat", {
      intervalMs: onlineHeartTickIntervalMs,
      nowMs,
    });
    const authorityDueInMs = authoritativeSnapshotIntervalMs > 0
      ? scheduler.dueInMs("authoritativeSnapshot", { intervalMs: authoritativeSnapshotIntervalMs, nowMs })
      : Infinity;
    const assetSyncDueInMs = assetSyncIntervalMs > 0
      ? scheduler.dueInMs("assetSync", { intervalMs: assetSyncIntervalMs, nowMs })
      : Infinity;
    const customerGenerationStatus = getCustomerOrderGenerationStatus(next, {
      nowMs,
      timeAuthority: options.timeAuthority,
    });
    customerOrderScheduler.observeSync({
      nextGenTimeMs: customerGenerationStatus.nextGenTimeMs,
      nextGenTimeInvalid: customerGenerationStatus.nextGenTimeInvalid,
      nowMs: customerGenerationStatus.nowMs,
    });
    const customerOrderDueInMs = isCustomerOrderGenerationDuringWaitEnabled()
      ? customerOrderScheduler.dueInMs({
        actionTime: customerGenerationStatus,
        nowMs: customerGenerationStatus.nowMs,
        clockSource: customerGenerationStatus.clockSource,
        timeTrusted: customerGenerationStatus.timeTrusted,
        allowInitialGeneration: !customerOrderScheduler.snapshot().hasGenerated,
      })
      : Infinity;
    const waitMs = Math.min(
      remainingMs,
      heartDueInMs,
      authorityDueInMs,
      assetSyncDueInMs,
      customerOrderDueInMs,
    );
    if (waitMs > 0 || remainingMs <= 0) {
      await waitForAutomationDelay(waitMs, {
        ...options,
        waitFn,
        delayNowFn: nowFn,
      });
    }
    await throwIfAutomationStopped(options);
    const afterWaitMs = nowFn();
    if (afterWaitMs >= endMs) break;

    if (scheduler.isDue("onlineHeartbeat", {
      intervalMs: onlineHeartTickIntervalMs,
      nowMs: afterWaitMs,
    })) {
      const heart = await scheduler.runDue("onlineHeartbeat", {
        intervalMs: onlineHeartTickIntervalMs,
        nowMs: afterWaitMs,
        task: () => refreshOnlineState(ws, gsToken, next, "loopHeartTick", {
          nowMs: afterWaitMs,
          force: true,
        }, automationState),
      });
      if (heart.ran) next = heart.value;
    }

    let businessRefreshRan = false;
    const afterWaitGenerationStatus = getCustomerOrderGenerationStatus(next, {
      nowMs: afterWaitMs,
      timeAuthority: options.timeAuthority,
    });
    customerOrderScheduler.observeSync({
      nextGenTimeMs: afterWaitGenerationStatus.nextGenTimeMs,
      nextGenTimeInvalid: afterWaitGenerationStatus.nextGenTimeInvalid,
      nowMs: afterWaitGenerationStatus.nowMs,
    });
    const shouldGenerateCustomerOrderNow = isCustomerOrderGenerationDuringWaitEnabled()
      && customerOrderScheduler.dueInMs({
        actionTime: afterWaitGenerationStatus,
        nowMs: afterWaitGenerationStatus.nowMs,
        clockSource: afterWaitGenerationStatus.clockSource,
        timeTrusted: afterWaitGenerationStatus.timeTrusted,
        allowInitialGeneration: !customerOrderScheduler.snapshot().hasGenerated,
      }) <= 0;
    if (shouldGenerateCustomerOrderNow) {
      lastCustomerOrderGenerationAttemptAtMs = afterWaitMs;
      try {
        const generationResult = await customerOrderRefresher(
          ws,
          gsToken,
          next,
          "customerOrderGenDuringWait",
          {
            flowerNames,
            nowFn,
            customerOrderScheduler,
            returnGenerationResult: true,
            ...(Object.hasOwn(options, "orderCustomerNpcConfig")
              ? { orderCustomerNpcConfig: options.orderCustomerNpcConfig }
              : {}),
            ...(Object.hasOwn(options, "flowerArtConfig")
              ? { flowerArtConfig: options.flowerArtConfig }
              : {}),
          },
        );
        const generatedSync = generationResult?.syncValue || generationResult;
        next = generatedSync;
        businessRefreshRan = true;
        if (generationResult?.generated) {
          const processResult = await customerOrderProcessor(
            ws,
            gsToken,
            next,
            options.cycle ?? null,
            options.teamOrderRuntime || null,
            {
              ...options,
              flowerNames,
              nowFn,
              customerOrderScheduler,
              customerOrderGenerationAtMs: generationResult.generationAtMs,
            },
            automationState,
          );
          next = processResult?.syncValue || processResult || next;
          ws.observeSync(next, {
            cycle: options.cycle ?? null,
            customerOrderScheduler: customerOrderScheduler.snapshot(),
          });
          console.log(JSON.stringify({
            step: "customerOrderGenerationToAction",
            cycle: options.cycle ?? null,
            generatedOrderCount: generationResult.generatedOrderCount ?? 0,
            generationAtMs: generationResult.generationAtMs ?? null,
            firstActionAtMs: customerOrderScheduler.snapshot().firstActionAtMs,
            generationToFirstActionMs: customerOrderScheduler.snapshot().generationToFirstActionMs,
            generationToFirstActionRequestStartMs: customerOrderScheduler.snapshot().generationToFirstActionMs,
            latencyMetricBasis: customerOrderScheduler.snapshot().latencyMetricBasis,
            actionCount: processResult?.actionCount ?? 0,
            customerOrderScheduler: customerOrderScheduler.snapshot(),
          }));
          console.log(JSON.stringify({
            step: "customerOrderGenerationWaitReturnedEarly",
            cycle: options.cycle ?? null,
            reason: "generated-order-processed",
            returnedAtMs: nowFn(),
            generationAtMs: generationResult.generationAtMs ?? null,
            latencyMetricBasis: customerOrderScheduler.snapshot().latencyMetricBasis,
            customerOrderScheduler: customerOrderScheduler.snapshot(),
          }));
          return next;
        }
      } catch (err) {
        if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isUserStoppedError(err)) throw err;
        console.log(JSON.stringify({
          step: "customerOrderGenDuringWaitError",
          cycle: options.cycle ?? null,
          category: customerOrderGenerationErrorCategory(err),
          message: err.message,
        }));
      }
    }

    let authoritativeSnapshotRan = false;
    if (
      authoritativeSnapshotIntervalMs > 0
      && scheduler.isDue("authoritativeSnapshot", {
        intervalMs: authoritativeSnapshotIntervalMs,
        nowMs: afterWaitMs,
      })
    ) {
      try {
        next = await scheduler.getAuthoritativeSnapshot({
          currentValue: next,
          intervalMs: authoritativeSnapshotIntervalMs,
          nowMs: afterWaitMs,
          refresher: (current) => statusRefresher(
            ws,
            gsToken,
            current,
            "loopAuthoritativeSnapshot",
          ),
        });
        authoritativeSnapshotRan = true;
        businessRefreshRan = true;
        ws.observeSync(next, { cycle: options.cycle ?? null });
        const growth = await growthHandler(
          ws,
          gsToken,
          next,
          "loopTimeCriticalGrowth",
          options,
        );
        next = mergeAccountGatewaySync(growth.syncValue, ws.getSyncValue());
      } catch (err) {
        rethrowGlobalAutomationError(err);
        const summary = {
          ...(options.summary || {}),
          accountScheduler: scheduler.snapshot(),
          customerOrderScheduler: customerOrderScheduler.snapshot(),
          loopError: err.message,
          loopErrorAt: formatDateTime(new Date(afterWaitMs)),
        };
        console.log(JSON.stringify({
          step: "loopStatusRefreshError",
          cycle: options.cycle ?? null,
          message: err.message,
        }));
        statusWriter(next, {
          step: "loopStatusRefreshError",
          cycle: options.cycle ?? null,
          summary,
          flowerNames,
          log: false,
        }, automationState);
      }
    }

    if (
      assetSyncIntervalMs > 0
      && scheduler.isDue("assetSync", { intervalMs: assetSyncIntervalMs, nowMs: afterWaitMs })
    ) {
      if (authoritativeSnapshotRan) {
        scheduler.markRun("assetSync", {
          atMs: afterWaitMs,
          intervalMs: assetSyncIntervalMs,
        });
      } else {
        try {
          const assetSync = await scheduler.runDue("assetSync", {
            intervalMs: assetSyncIntervalMs,
            nowMs: afterWaitMs,
            task: () => assetSyncRefresher(ws, gsToken, next, "assetSync"),
          });
          if (assetSync.ran) {
            next = assetSync.value;
            businessRefreshRan = true;
          }
        } catch (err) {
          if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isUserStoppedError(err)) throw err;
          console.log(JSON.stringify({
            step: "assetSyncError",
            cycle: options.cycle ?? null,
            message: err.message,
          }));
        }
      }
    }

    if (businessRefreshRan) {
      try {
        await statusWriter(next, {
          step: authoritativeSnapshotRan ? "loopStatusRefresh" : "loopStatusProjection",
          cycle: options.cycle ?? null,
          statusMode: "loop-refresh",
          summary: {
            ...(options.summary || {}),
            accountScheduler: scheduler.snapshot(),
            customerOrderScheduler: customerOrderScheduler.snapshot(),
          },
          flowerNames,
          log: false,
        }, automationState);
      } catch (err) {
        rethrowGlobalAutomationError(err);
        const summary = {
          ...(options.summary || {}),
          customerOrderScheduler: customerOrderScheduler.snapshot(),
          loopError: err.message,
          loopErrorAt: formatDateTime(new Date(afterWaitMs)),
        };
        console.log(JSON.stringify({
          step: "loopStatusRefreshError",
          cycle: options.cycle ?? null,
          message: err.message,
        }));
        statusWriter(next, {
          step: "loopStatusRefreshError",
          cycle: options.cycle ?? null,
          summary,
          flowerNames,
          log: false,
        }, automationState);
      }
    }
  }
  ws.observeSync(next, { cycle: options.cycle ?? null });
  return next;
}

async function finalizeUserStopped(syncValue, teamOrderRuntime, options = {}) {
  if (typeof teamOrderRuntime?.finalizeUserStop === "function") {
    await teamOrderRuntime.finalizeUserStop(syncValue);
  } else {
    teamOrderRuntime?.requestStop("user-stop");
    await teamOrderRuntime?.flush();
  }
  writeStatusDocuments(syncValue, {
    step: "userStopped",
    cycle: options.cycle ?? null,
    summary: buildAutomationStoppedSummary(createUserStoppedError(), {
      cycle: options.cycle ?? null,
      step: "userStopped",
    }),
  }, automationState);
  clearStatusDocumentContextCache(process.env.STATUS_JSON_PATH || path.join(
    process.env.STATUS_DOC_DIR || "outputs",
    "garden-status.json",
  ), automationState);
}

// AUTO_ONLY=pearl 单功能隔离门：只允许在 once(auto-loop + MAX_CYCLES=1) 路径调用。
// 复用现有 autoHandlePearl（资格/保留数/设置判断原样保留）与 printSummary 状态摘要写回；
// 不进入 runGardenCycle，也不触碰再收货/补种/浇水/升级/订单/邮件列表/分享等模块。
// gate.stage=recv-only（AUTO_ONLY_PEARL_STAGE=recv-only）时只允许一次 recvOneKey，
// 由 autoHandlePearl 的专用分支在领取后立即返回，不进入推荐/查雇佣状态/雇佣/每日免费。
async function runPearlOnlyAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolvePearlOnlyAutoLoop();
  if (!gate.enabled) {
    const error = new Error("Refusing pearl-only cycle: AUTO_ONLY=pearl once gate is not enabled");
    error.code = "AUTO_ONLY_PEARL_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const cycle = 1;
  if (typeof ws.observeSync === "function") {
    ws.observeSync(syncValue, { ...options, cycle });
  }
  const loopMeasurements = getOrCreateLoopMeasurementsRuntime(automationState, { nowMs: Date.now() });
  loopMeasurements.beginRound(syncValue, { cycle, nowMs: Date.now() });
  const pearl = await autoHandlePearl(ws, gsToken, syncValue, cycle, {
    ...options,
    loopMeasurements,
    pearlStage: gate.stage,
  });
  let next = pearl.syncValue || syncValue;
  if (typeof ws.getSyncValue === "function") {
    const gatewaySync = ws.getSyncValue();
    if (gatewaySync) next = mergeAccountGatewaySync(next, gatewaySync);
  }
  if (typeof ws.observeSync === "function") {
    ws.observeSync(next, { ...options, cycle });
  }
  loopMeasurements.finishRound(next, { cycle, nowMs: Date.now() });
  printSummary("cycleSummary", cycle, next, {
    autoOnly: "pearl",
    cycleErrors: [],
    pearlActionCount: pearl.actionCount,
    pearlActions: pearl.actions,
    pearlReceivedCount: pearl.receivedCount,
    pearlHireCount: pearl.hireCount,
    pearlDailyFreeCount: pearl.dailyFreeCount,
  }, automationState);
  return next;
}

// AUTO_ONLY=flower-rack 最小隔离门：只在 once(auto-loop + MAX_CYCLES=1) 路径调用。
// 复用现有 summarizeFlowerRackStatus / 账号设置只读 / 既有 3 个花架接口；
// 不进入 runGardenCycle，也不触碰收货、补种、浇水、升级、订单、邮件、分享、珍珠等模块。
async function runFlowerRackOnlyAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveFlowerRackOnlyAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing flower-rack-only cycle: AUTO_ONLY=flower-rack once gate is not enabled",
    );
    error.code = "AUTO_ONLY_FLOWER_RACK_GATE_REQUIRED";
    throw error;
  }
  const stage = resolveFlowerRackOnlyStage(process.env);
  await throwIfAutomationStopped(options);
  const cycle = 1;
  const queue = getActiveRequestQueue();
  if (queue) {
    const snapshot = queue.snapshot();
    if (snapshot.maxRequestsPerCycle !== stage.maxRequestsPerCycle
      || snapshot.minIntervalMs !== stage.minIntervalMs) {
      const error = new Error(
        "AUTO_ONLY=flower-rack request queue policy does not match the validated stage env",
      );
      error.code = "AUTO_ONLY_FLOWER_RACK_QUEUE_POLICY_MISMATCH";
      throw error;
    }
  }
  if (typeof ws.observeSync === "function") {
    ws.observeSync(syncValue, { ...options, cycle });
  }
  const loopMeasurements = getOrCreateLoopMeasurementsRuntime(automationState, { nowMs: Date.now() });
  loopMeasurements.beginRound(syncValue, { cycle, nowMs: Date.now() });
  const status = buildFlowerRackOnlyStatus(syncValue);
  const plannedActions = assertFlowerRackOnlyPlan(status, stage.phase, stage.mode);
  if (queue) {
    const snapshot = queue.snapshot();
    if (snapshot.cycleSentCount + plannedActions.length > snapshot.maxRequestsPerCycle) {
      const error = new Error(
        `request queue budget exceeded: cycle limit ${snapshot.maxRequestsPerCycle}`,
      );
      error.code = REQUEST_QUEUE_BUDGET_EXCEEDED;
      throw error;
    }
  }
  console.log(JSON.stringify({
    step: "flowerRackOnlyActionPlan",
    cycle,
    phase: stage.phase,
    targetArtId: status.targetArt.artId,
    targetArtSource: status.targetArt.targetArtSource,
    plannedCount: plannedActions.length,
    plannedIfaces: plannedActions.map((action) => action.iface),
  }));
  const execution = await executeFlowerRackOnlyActions(ws, gsToken, syncValue, plannedActions);
  let next = execution.syncValue || syncValue;
  if (typeof ws.getSyncValue === "function") {
    const gatewaySync = ws.getSyncValue();
    if (gatewaySync) next = mergeAccountGatewaySync(next, gatewaySync);
  }
  if (typeof ws.observeSync === "function") {
    ws.observeSync(next, { ...options, cycle });
  }
  loopMeasurements.finishRound(next, { cycle, nowMs: Date.now() });
  const doneActions = execution.actions;
  const receivedCount = doneActions.filter((action) => action.type === "recvSellMoney").length;
  const makeActions = doneActions.filter((action) => action.type === "makeFlowerArt");
  const makeActionCount = makeActions.length;
  const madeCount = makeActions.reduce(
    (sum, action) => sum + Number(action.num || action.args?.num || 0),
    0,
  );
  const shelvedCount = doneActions
    .filter((action) => action.type === "sell")
    .reduce(
      (sum, action) => sum + (action.args?.sellMap ? Object.keys(action.args.sellMap).length : 1),
      0,
    );
  printSummary("cycleSummary", cycle, next, {
    autoOnly: "flower-rack",
    flowerRackOnlyPhase: stage.phase,
    cycleErrors: [],
    flowerRackActionCount: receivedCount + makeActionCount + shelvedCount,
    flowerRackActions: doneActions,
    flowerRackGoldReceivedCount: receivedCount,
    flowerRackMakeActionCount: makeActionCount,
    flowerRackMadeCount: madeCount,
    flowerRackShelvedCount: shelvedCount,
  }, automationState);
  return next;
}

// AUTO_ONLY=benefit-box 最小隔离门：只在启动同步到可得状态后、常规整轮之前路由。
// 只允许一次 gs.benefitBox.draw 与成功后一次配对 gs.usr.lazySync；不进入 runGardenCycle，
// 也不触碰任务/花架/珍珠/升级/订单/邮件/分享等其它模块。每轮最多 1 箱由 runBenefitBoxOnlyClaim 强制。
async function runBenefitBoxOnlyAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveBenefitBoxOnlyAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing benefit-box-only cycle: AUTO_ONLY=benefit-box once gate is not enabled",
    );
    error.code = "AUTO_ONLY_BENEFIT_BOX_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const statePath = resolveBenefitBoxOnlyStatePath({
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
  });
  const result = await runBenefitBoxOnlyClaim({
    ws,
    gsToken,
    syncValue,
    statePath,
    profileId: process.env.PROFILE_ID || null,
    nowMs: Date.now(),
  });
  printSummary("cycleSummary", 1, result.syncValue, {
    autoOnly: "benefit-box",
    benefitBoxOnlyPhase: result.phase,
    benefitBoxOnlyDrawRequests: result.drawRequests,
    benefitBoxOnlyPairedSyncRequests: result.pairedSyncRequests,
    benefitBoxOnlyAvailableBefore: result.availableBefore ?? null,
    benefitBoxOnlyAvailableAfter: result.availableAfter ?? null,
    cycleErrors: [],
  }, automationState);
  return result;
}

// AUTO_ONLY=vip-gift：启动并同步到可得状态后，只允许 maybeVipTimingAction({giftOnly:true})。
// 仅可能发 1 次 gs.rchgCard.recv {type:1}；绝不调用 planVipCardUse / gs.bag.use 或 runGardenCycle。
async function runVipGiftOnlyAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveVipGiftOnlyAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing vip-gift-only cycle: AUTO_ONLY=vip-gift once gate is not enabled",
    );
    error.code = "AUTO_ONLY_VIP_GIFT_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const outcome = await maybeVipTimingAction(ws, gsToken, syncValue, 1, automationState, { giftOnly: true });
  const result = outcome?.result ?? {};
  const phase = result.confirmed === true ? "confirmed"
    : result.accepted === false ? "failed" : result.accepted === true ? "unconfirmed" : "skipped";
  console.log(JSON.stringify({
    step: "vipGiftOnlyResult",
    autoOnly: "vip-gift",
    phase,
    reason: result.reason ?? null,
    iface: result.iface ?? null,
    requestAttempted: result.accepted === true || result.accepted === false,
    confirmed: result.confirmed === true,
    ledgerGiftClaimedToday: result.ledgerGiftClaimedToday ?? null,
  }));
  printSummary("cycleSummary", 1, outcome?.syncValue ?? syncValue, {
    autoOnly: "vip-gift",
    vipGiftOnlyPhase: phase,
    vipGiftOnlyReason: result.reason ?? null,
    vipGiftOnlyRequestAttempted: result.accepted === true || result.accepted === false,
    vipGiftOnlyConfirmed: result.confirmed === true,
    cycleErrors: [],
  }, automationState);
  return outcome;
}

// AUTO_ONLY=daily-task 最小隔离门：只在启动并同步到可得状态后、常规整轮之前路由。
// 只允许 1 次 gs.taskDly.recv {id} 与成功后 1 次配对 gs.usr.lazySync 核验；
// 不进入 runGardenCycle，也不触碰 taskDly.enter / recvBox / 其它任务/宝箱模块。
async function runDailyTaskOnlyAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveDailyTaskOnlyAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing daily-task-only cycle: AUTO_ONLY=daily-task once gate is not enabled",
    );
    error.code = "AUTO_ONLY_DAILY_TASK_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const statePath = resolveDailyTaskOnlyStatePath({
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
  });
  const result = await runDailyTaskOnlyClaim({
    ws,
    gsToken,
    syncValue,
    statePath,
    profileId: process.env.PROFILE_ID || null,
    nowMs: Date.now(),
  });
  printSummary("cycleSummary", 1, result.syncValue, {
    autoOnly: "daily-task",
    dailyTaskOnlyPhase: result.phase,
    dailyTaskOnlyClaimRequests: result.claimRequests,
    dailyTaskOnlyPairedSyncRequests: result.pairedSyncRequests,
    dailyTaskOnlyCandidateId: result.candidateId,
    dailyTaskOnlyConfirmed: result.confirmed === true,
    cycleErrors: [],
  }, automationState);
  return result;
}

// AUTO_ONLY=sign-claim：启动并同步到可得状态后只允许至多 1 次 gs.sign.sign {patchDay:null}，
// 成功后至多 1 次配对 gs.usr.lazySync 核验；独立状态文件两阶段落盘，非 confirmed 阻断，
// 不进入 runGardenCycle，也不调用旧 sign-line / sign-claim 批量动作或任何补签/累计档。
async function runSignClaimOnlyAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveSignClaimOnlyAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing sign-claim-only cycle: AUTO_ONLY=sign-claim once gate is not enabled",
    );
    error.code = "AUTO_ONLY_SIGN_CLAIM_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  return runSignClaimOnly({
    ws,
    gsToken,
    syncValue,
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
    nowMs: Date.now(),
  });
}

// AUTO_ONLY=pearl-daily-free：专用最小隔离门。只读启动同步账本，至多一次每日免费；
// 成功后仅一次配对 gs.usr.lazySync 确认；不进入旧珍珠线或 runGardenCycle。
async function runPearlDailyFreeOnlyAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolvePearlDailyFreeOnlyAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing pearl-daily-free-only cycle: AUTO_ONLY=pearl-daily-free once gate is not enabled",
    );
    error.code = "AUTO_ONLY_PEARL_DAILY_FREE_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const statePath = resolvePearlDailyFreeStatePath({
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
  });
  const result = await runPearlDailyFreeClaim({
    ws,
    gsToken,
    syncValue,
    statePath,
    nowMs: Date.now(),
    ...(options.pearlConfig !== undefined ? { pearlConfig: options.pearlConfig } : {}),
    ...(options.configPath !== undefined ? { configPath: options.configPath } : {}),
    // 默认输出一行白名单标量摘要便于审计；入口不做原始对象/响应/路径/profileId 打印。
    log: typeof options.pearlDailyFreeLog === "function"
      ? options.pearlDailyFreeLog
      : (entry) => console.log(JSON.stringify(entry)),
  });
  printSummary("cycleSummary", 1, result.syncValue, {
    autoOnly: "pearl-daily-free",
    pearlDailyFreeOnlyPhase: result.phase,
    pearlDailyFreeOnlyClaimRequests: result.claimRequests,
    pearlDailyFreeOnlyPairedSyncRequests: result.pairedSyncRequests,
    pearlDailyFreeOnlyConfirmed: result.confirmed === true,
    cycleErrors: [],
  }, automationState);
  return result;
}

// AUTO_ONLY=roadgrow 单次探针门：只在登录后、lazySync/土地刷新之前路由，
// 只读本次登录回包合并出的 syncValue.roadGrow.progress / recvMap。
// 不调用其它业务接口；只有可达且未领才会通过 runRoadGrowOnlyProbe 发唯一一次 recv。
async function runRoadGrowOnlyAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveRoadGrowOnlyAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing roadgrow-only cycle: AUTO_ONLY=roadgrow once gate is not enabled",
    );
    error.code = "AUTO_ONLY_ROADGROW_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const statePath = resolveRoadGrowOnlyStatePath({
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
  });
  return runRoadGrowOnlyProbe({
    syncValue,
    statePath,
    profileId: process.env.PROFILE_ID || null,
    request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
    nowMs: Date.now(),
  });
}

// AUTO_ONLY=roadgrow-scan 只读扫描门：只在登录后、lazySync/土地刷新之前路由；
// 只用登录回包里的 roadGrow.progress / recvMap 生成白名单候选并写 lastObservation。
// 没有任何 request/requestSync 调用，绝不发送领取请求，也不改已有 state.probe。
async function runRoadGrowScanAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveRoadGrowScanAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing roadgrow-scan cycle: AUTO_ONLY=roadgrow-scan once gate is not enabled",
    );
    error.code = "AUTO_ONLY_ROADGROW_SCAN_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const statePath = resolveRoadGrowOnlyStatePath({
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
  });
  return runRoadGrowOnlyScan({
    syncValue,
    statePath,
    profileId: process.env.PROFILE_ID || null,
    nowMs: Date.now(),
  });
}

// AUTO_ONLY=collection-scan：只允许登录（gs.index.login）这一次同步，读取登录回包里的
// collectRwdTot.rwdMap 生成花艺三线只读扫描摘要；无任何 request/requestSync 调用，不写状态。
async function runCollectionScanAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveCollectionScanAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing collection-scan cycle: AUTO_ONLY=collection-scan once gate is not enabled",
    );
    error.code = "AUTO_ONLY_COLLECTION_SCAN_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  return runCollectionOnlyScan({ syncValue });
}

// AUTO_ONLY=sign-scan：只允许登录（gs.index.login）这一次同步；只读登录回包里的签到账本，
// 输出白名单摘要；无任何业务请求调用，不写状态。
async function runSignScanAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveSignScanAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing sign-scan cycle: AUTO_ONLY=sign-scan once gate is not enabled",
    );
    error.code = "AUTO_ONLY_SIGN_SCAN_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  return runSignOnlyScan({ syncValue, nowMs: Date.now() });
}

// AUTO_ONLY=roadgrow-box：只允许登录（gs.index.login）这一次业务同步，
// 只读 syncValue.roadGrow 的 score/gradeRecord 与配置门槛/奖励；
// 满足严格条件才通过 runRoadGrowBoxOnlyClaim 发唯一一次 gs.roadGrow.recvBox {idx:1}。
async function runRoadGrowBoxAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveRoadGrowBoxAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing roadgrow-box cycle: AUTO_ONLY=roadgrow-box once gate is not enabled",
    );
    error.code = "AUTO_ONLY_ROADGROW_BOX_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const statePath = resolveRoadGrowBoxStatePath({
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
  });
  return runRoadGrowBoxOnlyClaim({
    syncValue,
    statePath,
    profileId: process.env.PROFILE_ID || null,
    request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
    nowMs: Date.now(),
  });
}

// AUTO_ONLY=roadgrow-box60：只允许登录（gs.index.login）这一次业务同步，
// 只读 syncValue.roadGrow 的 score/gradeRecord 与配置门槛/奖励；
// 满足严格条件才通过 runRoadGrowBox60OnlyClaim 发唯一一次 gs.roadGrow.recvBox {idx:2}。
async function runRoadGrowBox60AutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveRoadGrowBox60AutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing roadgrow-box60 cycle: AUTO_ONLY=roadgrow-box60 once gate is not enabled",
    );
    error.code = "AUTO_ONLY_ROADGROW_BOX60_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const statePath = resolveRoadGrowBox60StatePath({
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
  });
  return runRoadGrowBox60OnlyClaim({
    syncValue,
    statePath,
    profileId: process.env.PROFILE_ID || null,
    request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
    nowMs: Date.now(),
  });
}

// AUTO_ONLY=roadgrow-claim 候选单次领取门：只在登录后、lazySync/土地刷新之前路由；
// 只用本次登录回包的 roadGrow.progress/recvMap 与当前配置重新判定白名单候选；
// 满足严格条件才通过 runRoadGrowClaimOnly 发唯一一次 gs.roadGrow.recv {id}。
async function runRoadGrowClaimAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveRoadGrowClaimAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing roadgrow-claim cycle: AUTO_ONLY=roadgrow-claim once gate is not enabled",
    );
    error.code = "AUTO_ONLY_ROADGROW_CLAIM_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const statePath = resolveRoadGrowClaimStatePath({
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
  });
  return runRoadGrowClaimOnly({
    syncValue,
    statePath,
    profileId: process.env.PROFILE_ID || null,
    request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
    nowMs: Date.now(),
  });
}

// AUTO_ONLY=month-flower-scan：只在登录后、lazySync/土地刷新之前路由；只用登录回包里的
// monthFlower 与 openMap.shop_item_5.ext 生成白名单汇总并写 lastObservation，不发任何业务请求。
async function runMonthFlowerScanAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveMonthFlowerScanAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing month-flower-scan cycle: AUTO_ONLY=month-flower-scan once gate is not enabled",
    );
    error.code = "AUTO_ONLY_MONTH_FLOWER_SCAN_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const statePath = resolveMonthFlowerStatePath({
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
  });
  return runMonthFlowerOnlyScan({
    syncValue,
    statePath,
    profileId: process.env.PROFILE_ID || null,
    nowMs: Date.now(),
  });
}

// AUTO_ONLY=month-flower-buy：只在登录后、lazySync/土地刷新之前路由；只用登录回包实时核对
// monthFlower/价格/窗口/VIP/元宝/buyCount，全过且状态无未确认残留/同花未 confirmed 才至多发一次
// gs.monthFlower.buy {}；结束立即关 WS 返回，不进入常规整轮。
async function runMonthFlowerBuyAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveMonthFlowerBuyAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing month-flower-buy cycle: AUTO_ONLY=month-flower-buy once gate is not enabled",
    );
    error.code = "AUTO_ONLY_MONTH_FLOWER_BUY_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const statePath = resolveMonthFlowerStatePath({
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
  });
  return runMonthFlowerOnlyBuy({
    syncValue,
    statePath,
    profileId: process.env.PROFILE_ID || null,
    request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
    nowMs: Date.now(),
  });
}

// AUTO_ONLY=flower-upgrade：只在登录后、lazySync/土地刷新之前路由；只用本次登录回包 syncValue
// 做 guard 判定，只有明确 allow 才通过 requestSync 恰好发 1 次 gs.cultivate.upgrade {flowerId}；
// 不发其它业务接口，结束立即关 WS 返回，不进入常规整轮。
async function runFlowerUpgradeOnlyAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveFlowerUpgradeOnlyAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing flower-upgrade cycle: AUTO_ONLY=flower-upgrade once gate is not enabled",
    );
    error.code = "AUTO_ONLY_FLOWER_UPGRADE_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const statePath = resolveFlowerUpgradeGuardStatePath({
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
  });
  return runFlowerUpgradeOnly({
    syncValue,
    statePath,
    profileId: process.env.PROFILE_ID || null,
    request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
    nowMs: Date.now(),
    env: process.env,
  });
}

async function runGardenCycle(ws, gsToken, syncValue, cycle, options = {}) {
  assertRegularGardenCycleAllowed();
  options = {
    ...options,
    signal: options.signal || options.teamOrderRuntime?.signal || null,
    specialOrderRefreshState: options.specialOrderRefreshState
      || createSpecialOrderRefreshState(),
  };
  const flowerNames = options.flowerNames || loadFlowerNameMap();
  await throwIfAutomationStopped(options);
  // 实测记账（只本地快照/累计，不发请求）：轮初快照从本轮进入时的 syncValue 取，轮末在返回前取。
  const loopMeasurements = getOrCreateLoopMeasurementsRuntime(automationState, { nowMs: Date.now() });
  options = { ...options, loopMeasurements };
  loopMeasurements.beginRound(syncValue, { cycle, nowMs: Date.now() });
  if (!isAccountCommandGateway(ws)) {
    ws = createAutomationAccountCommandGateway(ws, gsToken, syncValue, options);
  }
  ws.observeSync(syncValue, { ...options, cycle });
  // 升级弹窗「分享/看视频」奖励（c_share[4]）：**事件驱动**，只在观察到等级真的上涨时
  // 发 1 次 gs.usr.share{shareId:4,ext:{opType:1,id:新等级}}。
  // 铁律：每升 1 级最多 1 次、每天最多 3 次、绝不遍历历史等级、绝不按天刷额度；
  // 本地持久化去重（重启不重发）。**默认开启**（账号设置 claimLevelUpShareReward 默认 true，
  // 用户要求升级时一并领取），控制台可显式关闭。
  await maybeLevelUpShareRewardAction(ws, gsToken, syncValue, cycle);
  // 首次制作花艺品「分享/看视频」奖励（c_share[6]）：按 artId 一次性领取，
  // 单轮最多 1 次、每天最多 5 次；账本未知或已领过一律不发。控制台可关闭
  // （账号设置 claimFlowerArtFirstShareReward=false）。
  await maybeFlowerArtFirstShareRewardAction(ws, gsToken, syncValue, cycle);
  // 培育成功分享奖励（c_share[7]，奖励在 c_flower[flowerId].shareRwd）：2026-12-21 实机验证通过后默认开启，
  // 只有账号设置 claimCultivationShareReward 显式 false 才不发。候选 = cultivateTot.cultivateMap 中
  // status=2 且 isRecvShareRwd=0 的已培育花（含历史已培育未分享的）；单轮最多 1 次、每天最多 3 次、
  // 失败冷却 30 分钟、两阶段落盘、绝不重发；只领分享奖励，不调用培育领取接口（cultivate.recv）。
  // 成熟培育成果自动领取（gs.cultivate.recv）：默认开启（env AUTO_CULTIVATION_RECV=0 关闭）；只对
  // cultivateMap 中 status=1 的已成熟花发 1 条 recv；不在本地投影 status=2 —— 只有真实回包带新账本时，
  // 下面的 share7 步骤才会同轮看到候选，否则等下一轮真实同步后再领。
  const cultivationRecvOutcome = await maybeCultivationRecvRewardAction(ws, gsToken, syncValue, cycle, automationState);
  if (cultivationRecvOutcome?.syncValue) syncValue = cultivationRecvOutcome.syncValue;
  await maybeCultivationShareRewardAction(ws, gsToken, syncValue, cycle, automationState);
  // 订单驱动新花培育开种（gs.cultivate.cultivate）：顾客订单缺「未培育新花」且材料账本足够时，
  // 按缺口优先级单轮最多开种 1 朵；默认关（仅 env AUTO_ORDER_CULTIVATION=1/true/on/yes 开启）；
  // 不买材料、不加速、不发 recv。状态写入 automationState.orderCultivation（状态文档 orderCultivation 段）。
  const orderCultivationOutcome = await maybeOrderCultivationAction(ws, gsToken, syncValue, cycle, automationState);
  if (orderCultivationOutcome?.syncValue) syncValue = orderCultivationOutcome.syncValue;
  // 一日 VIP 特权卡用卡 + 每日 VIP 礼包：默认关闭（仅 env AUTO_VIP_TIMING=1/true/on/yes 开启）；
  // 未实机验证。按账本判定，单轮至多 1 次请求；状态写入 automationState.vipTiming（状态文档 vipTiming 段）。
  const vipTimingOutcome = await maybeVipTimingAction(ws, gsToken, syncValue, cycle, automationState);
  if (vipTimingOutcome?.syncValue) syncValue = vipTimingOutcome.syncValue;
  // 视频/分享奖励（默认全部关闭）。开启前务必阅读 spec §5：绕过广告违反平台规则，
  // 账号可能被风控或封禁；仅限自有账号、低频、单账号使用。
  // 开关来源：账号设置优先、env 兜底（readVideoRewardAutomationSettings）。
  // 7 项默认**开启**（2026-12-08 用户决定），控制台可逐项关闭；全关且未设 env 时下面三个分支都不发任何请求。
  const videoRewardSettings = readVideoRewardAutomationSettings();
  const anyVideoRewardEnabled = Object.values(videoRewardSettings.enabled).some(Boolean);
  if (anyVideoRewardEnabled || isVideoShareEnabled()) {
    const shareRefresh = await claimConfiguredVideoShares(ws, gsToken, cycle, {
      videoRewardSettings,
      syncValue,
    }, automationState);
    // 同轮刷新双倍金币 buff 快照：花架在下面才执行，用它可以显示正确的收取倍率。
    // 只合并 videoDouble（buff 生效时间），不合并道具增量，避免重复记账。
    if (shareRefresh?.videoDouble) {
      syncValue = mergeLandSync(syncValue, { videoDouble: shareRefresh.videoDouble });
    }
  }
  if (isVideoOrderRewardEnabled()) {
    // path B 不接线（原因见 claimVideoOrderRewards 注释），开启也只会打印一次说明。
    await claimVideoOrderRewards(ws, gsToken, syncValue, cycle, automationState);
  }
  if (
    videoRewardSettings.enabled.claimShopGiftbagYuanbaoVideo
    || videoRewardSettings.enabled.claimShopGiftbagWaterVideo
    || String(process.env.AUTO_CLAIM_FREE_GIFTBAG || "") === "1"
  ) {
    // 传 syncValue：礼包侧也要读 shareTot 做 c_share 当日额度门控（不额外发请求）。
    await claimFreeGiftbagsOnce(ws, gsToken, cycle, { videoRewardSettings, syncValue }, automationState);
  }
  const accountScheduler = options.accountScheduler || null;
  const customerOrderScheduler = options.customerOrderScheduler || createCustomerOrderScheduler({
    nowFn: options.schedulerNowFn || options.nowFn || Date.now,
    retryIntervalMs: getCustomerOrderGenerationDuringWaitRetryIntervalMs(),
    healthCheckIntervalMs: CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS,
  });
  options = { ...options, customerOrderScheduler };
  const initialCustomerOrderTime = getCustomerOrderTimeContext(syncValue, options);
  const initialNextGenTimeMs = getCustomerOrderNextGenTimeMs(syncValue);
  customerOrderScheduler.observeSync({
    nextGenTimeMs: Number.isFinite(initialNextGenTimeMs) ? initialNextGenTimeMs : null,
    nextGenTimeInvalid: Number.isNaN(initialNextGenTimeMs),
    nowMs: initialCustomerOrderTime.nowMs,
  });
  accountScheduler?.observeAuthoritativeSnapshot?.(syncValue);
  const cycleErrors = [];
  let cyclicNote = { syncValue, actionCount: 0, receivedCount: 0, failedCount: 0, actions: [], failedActions: [] };
  const moduleHealth = options.moduleHealth || automationState.activeAutomationModuleHealth;
  const recordCycleError = (step, err) => {
    if (isExperienceActionBlockedError(err)) {
      const entry = {
        step,
        category: "action-blocked",
        customerOrderFailureCategory: step === "customerOrderSubmitError"
          ? "experience-guard-blocked"
          : null,
        submitErrorCategory: step === "customerOrderSubmitError"
          ? "experience-guard-blocked"
          : null,
        skipped: true,
        reason: err.experienceGuard?.reason || err.reason,
        message: err.message,
        iface: err.iface || err.experienceGuard?.blockedIface || null,
        experienceEstimateSource: err.experienceGuard?.predictionSource ?? null,
        customerOrderNobleStateUnknown:
          err.experienceGuard?.predictionSource === "customer-order-noble-state-unknown",
        experienceGuard: err.experienceGuard || null,
      };
      cycleErrors.push(entry);
      moduleHealth?.failure?.(step, err, { cycle });
      console.log(JSON.stringify({
        step,
        cycle,
        category: entry.category,
        customerOrderFailureCategory: entry.customerOrderFailureCategory,
        submitErrorCategory: entry.submitErrorCategory,
        experienceEstimateSource: entry.experienceEstimateSource,
        reason: entry.reason,
        message: entry.message,
      }));
      return entry;
    }
    if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err) || isUserStoppedError(err)) throw err;
    const entry = {
      step,
      message: err?.message || String(err),
      customerOrderFailureCategory: step === "customerOrderSubmitError"
        ? customerOrderActionFailureCategory(err, { type: "finishCustomerOrder" })
        : null,
      submitErrorCategory: step === "customerOrderSubmitError"
        ? customerOrderActionFailureCategory(err, { type: "finishCustomerOrder" })
        : null,
      iface: err?.iface || null,
      experienceEstimateSource: err?.experienceGuard?.predictionSource ?? null,
    };
    cycleErrors.push(entry);
    moduleHealth?.failure?.(step, err, { cycle });
    console.log(JSON.stringify({
      step,
        cycle,
        message: entry.message,
        customerOrderFailureCategory: entry.customerOrderFailureCategory,
        submitErrorCategory: entry.submitErrorCategory,
        experienceEstimateSource: entry.experienceEstimateSource,
    }));
    return entry;
  };
  const isCycleSyncValue = (value) => Boolean(
    value
    && typeof value === "object"
    && (
      Object.hasOwn(value, "$usrTot")
      || Object.hasOwn(value, "usrLandTot")
      || Object.hasOwn(value, "orderCustomerTot")
      || Object.hasOwn(value, "orderFlowerTot")
    )
  );
  const adoptCycleStepSync = (result) => {
    const candidate = result?.syncValue || (isCycleSyncValue(result) ? result : null);
    if (candidate) {
      syncValue = candidate;
      // 实测记账：每个步骤采纳新同步后只做本地比较（卡获得/观察日），不发请求。
      loopMeasurements.observe(candidate, { cycle, source: "cycle-step" });
    }
    return candidate;
  };
  let customerOrderDueEventInFlight = false;
  const processCustomerOrderDueEvent = async (trigger) => {
    if (
      customerOrderDueEventInFlight
      || !isCustomerOrderGenerationDuringWaitEnabled()
    ) return;
    const timeContext = getCustomerOrderTimeContext(syncValue, options);
    const currentNextGenTimeMs = getCustomerOrderNextGenTimeMs(syncValue);
    customerOrderScheduler.observeSync({
      nextGenTimeMs: Number.isFinite(currentNextGenTimeMs) ? currentNextGenTimeMs : null,
      nextGenTimeInvalid: Number.isNaN(currentNextGenTimeMs),
      nowMs: timeContext.nowMs,
    });
    const before = customerOrderScheduler.snapshot();
    if (before.nextGenTimeMs == null || before.awaitingNextGenTime) return;
    const dueInMs = customerOrderScheduler.dueInMs({
      actionTime: timeContext,
      nowMs: timeContext.nowMs,
      clockSource: timeContext.clockSource,
      timeTrusted: timeContext.timeTrusted,
      allowInitialGeneration: false,
    });
    if (dueInMs > 0 || dueInMs === Infinity) return;

    customerOrderDueEventInFlight = true;
    try {
      console.log(JSON.stringify({
        step: "customerOrderDueEvent",
        event: "customer-order-next-generation-due",
        trigger,
        dueInMs,
        nowMs: timeContext.nowMs,
        localNowMs: timeContext.localNowMs,
        timeTrusted: timeContext.timeTrusted,
        clockSource: timeContext.clockSource,
        timeAuthorityReason: timeContext.timeAuthorityReason,
        nextGenTimeMs: before.nextGenTimeMs,
        dueAtMs: before.dueAtMs,
        customerOrderScheduler: before,
      }));
      const processed = await autoSubmitCustomerOrders(
        ws,
        gsToken,
        syncValue,
        cycle,
        teamOrderRuntime,
        {
          ...options,
          flowerNames,
          customerOrderScheduler,
          recordCycleError,
        },
        automationState,
      );
      syncValue = processed?.syncValue || syncValue;
      console.log(JSON.stringify({
        step: "customerOrderDueEventHandled",
        event: "customer-order-next-generation-processed",
        trigger,
        actionCount: processed?.actionCount || 0,
        generationToFirstActionMs: customerOrderScheduler.snapshot().generationToFirstActionMs,
        generationToFirstActionRequestStartMs: customerOrderScheduler.snapshot().generationToFirstActionMs,
        latencyMetricBasis: customerOrderScheduler.snapshot().latencyMetricBasis,
        customerOrderScheduler: customerOrderScheduler.snapshot(),
      }));
    } finally {
      customerOrderDueEventInFlight = false;
    }
  };
  const runCycleStep = async (errorStep, fallback, fn, stepOptions = {}) => {
    const manageHealth = stepOptions.manageHealth !== false;
    if (manageHealth) moduleHealth?.begin?.(errorStep, { cycle });
    try {
      let result = await fn();
      adoptCycleStepSync(result);
      if (manageHealth) moduleHealth?.success?.(errorStep, { cycle });
      if (errorStep !== "customerOrderSubmitError") {
        const syncBeforeCustomerOrderEvent = syncValue;
        try {
          await processCustomerOrderDueEvent(errorStep);
        } catch (err) {
          recordCycleError("customerOrderSchedulerEventError", err);
        }
        if (syncValue !== syncBeforeCustomerOrderEvent) {
          result = result && typeof result === "object" && Object.hasOwn(result, "syncValue")
            ? { ...result, syncValue }
            : isCycleSyncValue(result)
              ? syncValue
              : result;
          loopMeasurements.observe(syncValue, { cycle, source: "cycle-step", step: "customerOrderDueEvent" });
        }
      }
      return result;
    } catch (err) {
      recordCycleError(errorStep, err);
      return fallback;
    }
  };
  const runScheduledCycleStep = async (
    moduleName,
    intervalMs,
    errorStep,
    fallback,
    fn,
    stepOptions = {},
  ) => {
    if (!accountScheduler) return runCycleStep(errorStep, fallback, fn, stepOptions);
    const scheduled = await accountScheduler.runDue(moduleName, {
      intervalMs,
      task: () => runCycleStep(errorStep, fallback, fn, stepOptions),
    });
    if (scheduled.ran) return scheduled.value;
    return fallback;
  };
  const refreshCycleState = async (errorStep, currentSyncValue, fn) => runCycleStep(
    errorStep,
    currentSyncValue,
    fn,
  );
  const teamOrderRuntime = options.teamOrderRuntime
    || createTeamOrderSessionRuntime(syncValue, options);
  const singleSampleValidation =
    resolveOrdinaryResidentSingleSampleValidation();

  syncValue = await refreshCycleState(
    "cycleRefreshStartError",
    syncValue,
    () => refreshLand(ws, gsToken, syncValue, "cycleRefreshStart"),
  );
  syncValue = await runScheduledCycleStep(
    "onlineHeartbeat",
    getOnlineHeartTickIntervalMs(),
    "cycleHeartTickStartError",
    syncValue,
    () => refreshOnlineState(
      ws,
      gsToken,
      syncValue,
      "cycleHeartTickStart",
      accountScheduler ? { force: true } : {},
      automationState,
        ),
  );
  const startupTeamOrder = await handleTeamOrderCheckpoint(ws, gsToken, syncValue, {
    cycle,
    trigger: "startup",
    teamOrderRuntime,
    recordCycleError,
    teamOrderSettlementPollMs: options.teamOrderSettlementPollMs,
    signal: options.signal,
    stopPath: options.stopPath,
    waitFn: options.waitFn,
    delayNowFn: options.delayNowFn,
    flowerNames,
  });
  syncValue = startupTeamOrder.syncValue;
  ws.observeSync(syncValue, { cycle });

  let waterwheel = {
    actionCount: 0,
    receivedCount: 0,
    normalReceivedCount: 0,
    videoBaseReceivedCount: 0,
    actions: [],
  };
  let freeWater = { actionCount: 0, receivedCount: 0, actions: [] };

  let speed = { syncValue, speedUp: false };
  let harvested = { syncValue, harvestedCount: 0 };
  if (singleSampleValidation.enabled) {
    console.log(JSON.stringify({
      step: "ordinaryResidentSingleSampleGardenSkip",
      cycle,
      reason: "single-sample-isolation",
    }));
  } else {
    speed = await runCycleStep(
      "speedUpFreeError",
      speed,
      () => speedUpNearMature(ws, gsToken, syncValue, options),
    );
    syncValue = speed.syncValue;
    if (speed.speedUp) {
      syncValue = await refreshCycleState(
        "cycleRefreshAfterSpeedUpError",
        syncValue,
        () => refreshLand(ws, gsToken, syncValue, "cycleRefreshAfterSpeedUp"),
      );
    }

    harvested = await runCycleStep(
      "harvestMatureError",
      { syncValue, harvestedCount: 0 },
      () => harvestMatureLands(ws, gsToken, syncValue, options),
    );
    syncValue = harvested.syncValue;
    if (harvested.experienceBlocked && harvested.blockedError) {
      recordCycleError("harvestMatureError", harvested.blockedError);
    }
    if (harvested.harvestedCount) {
      syncValue = await refreshCycleState(
        "cycleRefreshAfterHarvestError",
        syncValue,
        () => refreshLand(ws, gsToken, syncValue, "cycleRefreshAfterHarvest"),
      );
    }
    const flowerUpgrade = await runScheduledCycleStep(
      "flowerUpgrade",
      ACCOUNT_MODULE_INTERVAL_MS.flowerUpgrade,
      "flowerUpgradeError",
      { syncValue, failedActions: [] },
      () => autoUpgradeFlowers(ws, gsToken, syncValue, { cycle, moduleHealth }, automationState),
      { manageHealth: false },
    );
    syncValue = flowerUpgrade.syncValue;
    for (const failure of flowerUpgrade.failedActions || []) {
      cycleErrors.push({ step: "flowerUpgradeError", message: failure.message });
    }
  }

  const orderActionTime = resolveResourceActionTime(syncValue, options);
  const customerOrderFlowerCurrencyHistory = options.customerOrderFlowerCurrencyHistory
    || loadCustomerOrderFlowerCurrencyHistoryContext(syncValue, options);
  const customerOrderFlowerCurrencyHistoryPath = options.customerOrderFlowerCurrencyHistoryPath
    || process.env.CUSTOMER_ORDER_FLOWER_CURRENCY_HISTORY_PATH
    || customerOrderFlowerCurrencyHistory.historyPath;
  const orderActionOptions = {
    ...options,
    flowerNames,
    actionTime: orderActionTime,
    residentOrderDailyTarget: getResidentOrderDailyTarget(),
    requireCustomerOrderFlowerCurrencyHistory: true,
    customerOrderFlowerCurrencyHistory,
    customerOrderFlowerCurrencyHistoryPath,
    recordCycleError,
  };
  let specialOrders = { submittedCount: 0, submittedActions: [] };
  specialOrders = await runCycleStep("specialOrderSubmitError", specialOrders, async () => {
    specialOrders = await autoSubmitSpecialOrders(
      ws,
      gsToken,
      syncValue,
      cycle,
      teamOrderRuntime,
      recordCycleError,
      orderActionOptions,
      automationState,
    );
    syncValue = specialOrders.syncValue;
    return specialOrders;
  });

  let ordinaryResidentOrders = { submittedCount: 0, submittedActions: [], failedActions: [] };
  ordinaryResidentOrders = await runCycleStep("ordinaryResidentOrderSubmitError", ordinaryResidentOrders, async () => {
    ordinaryResidentOrders = await autoSubmitOrdinaryResidentOrders(
      ws,
      gsToken,
      syncValue,
      cycle,
      teamOrderRuntime,
      recordCycleError,
      orderActionOptions,
      automationState,
    );
    syncValue = ordinaryResidentOrders.syncValue;
    return ordinaryResidentOrders;
  });

  if (singleSampleValidation.enabled) {
    const summary = {
      cycleErrors,
      cycleErrorCount: cycleErrors.length,
      speedUpFree: false,
      harvestedCount: 0,
      plantedCount: 0,
      wateredCount: 0,
      specialOrderSubmittedCount: specialOrders.submittedCount || 0,
      ordinaryResidentOrderSubmittedCount:
        ordinaryResidentOrders.submittedCount || 0,
      ordinaryResidentOrderSubmittedActions:
        ordinaryResidentOrders.submittedActions || [],
      ordinaryResidentOrderFailedActions:
        ordinaryResidentOrders.failedActions || [],
      palaceOrderSubmittedCount: 0,
      customerOrderActionCount: 0,
      mainTaskSubmittedCount: 0,
    };
    console.log(JSON.stringify({
      step: "ordinaryResidentSingleSampleComplete",
      cycle,
      ordinaryResidentOrderSubmittedCount:
        summary.ordinaryResidentOrderSubmittedCount,
      harvestedCount: 0,
      plantedCount: 0,
      wateredCount: 0,
    }));
    console.log(JSON.stringify({
      step: "cycleSummary",
      cycle,
      ...summary,
    }));
    loopMeasurements.finishRound(syncValue, { cycle, nowMs: Date.now() });
    writeStatusDocuments(syncValue, {
      step: "ordinaryResidentSingleSampleComplete",
      cycle,
      summary,
      flowerNames,
      customerOrderFlowerCurrencyHistoryPath,
    }, automationState);
    return syncValue;
  }

  let palaceOrders = { submittedCount: 0, submittedActions: [] };
  palaceOrders = await runCycleStep("palaceOrderSubmitError", palaceOrders, async () => {
    palaceOrders = await autoSubmitPalaceOrders(ws, gsToken, syncValue, cycle, orderActionOptions);
    syncValue = palaceOrders.syncValue;
    return palaceOrders;
  });

  let customerOrders = { actionCount: 0, actions: [] };
  customerOrders = await runCycleStep("customerOrderSubmitError", customerOrders, async () => {
    customerOrders = await autoSubmitCustomerOrders(
      ws,
      gsToken,
      syncValue,
      cycle,
      teamOrderRuntime,
      orderActionOptions,
      automationState,
    );
    syncValue = customerOrders.syncValue;
    return customerOrders;
  });

  let fmlLand = { syncValue, scanned: false, actionCount: 0, actions: [], harvestedCount: 0, failedCount: 0 };
  fmlLand = await runScheduledCycleStep(
    "fmlLand",
    ACCOUNT_MODULE_INTERVAL_MS.fmlLand,
    "fmlLandHandleError",
    fmlLand,
    async () => {
    fmlLand = await autoHarvestFmlLand(ws, gsToken, syncValue, cycle, options, automationState);
    syncValue = fmlLand.syncValue;
    return fmlLand;
    },
  );
  syncValue = fmlLand.syncValue || syncValue;

  // 顺序依赖（勿重排）：claimConfiguredVideoShares（本轮开头）里 shareId=11 负责领「双倍金币」buff，
  // 服务端按收取时刻结算倍率；若把花架收取挪到它之前，同一轮内 recvSellMoney 会从 2 倍掉到 1 倍。
  // 刷不到 buff 时按 1 倍结算，绝不阻塞收取（见 flower-rack-state.mjs 的 B4/B5）。
  let flowerRack = { syncValue, actionCount: 0, actions: [], receivedCount: 0, makeActionCount: 0, madeCount: 0, shelvedCount: 0, failedCount: 0 };
  flowerRack = await runScheduledCycleStep(
    "flowerRack",
    ACCOUNT_MODULE_INTERVAL_MS.flowerRack,
    "flowerRackHandleError",
    flowerRack,
    async () => {
    flowerRack = await autoHandleFlowerRack(ws, gsToken, syncValue, cycle);
    syncValue = flowerRack.syncValue;
    return flowerRack;
    },
  );
  syncValue = flowerRack.syncValue || syncValue;

  let pearl = { syncValue, actionCount: 0, actions: [], receivedCount: 0, hireCount: 0, dailyFreeCount: 0 };
  pearl = await runScheduledCycleStep(
    "pearl",
    ACCOUNT_MODULE_INTERVAL_MS.pearl,
    "pearlHandleError",
    pearl,
    async () => {
    pearl = await autoHandlePearl(ws, gsToken, syncValue, cycle, options);
    syncValue = pearl.syncValue;
    return pearl;
    },
  );
  syncValue = pearl.syncValue || syncValue;

  let materialShop = {
    actionCount: 0,
    actions: [],
    boughtCount: 0,
    spentGold: 0,
    failedCount: 0,
    refreshActions: [],
    refreshCount: 0,
    freeRefreshCount: 0,
    paidRefreshCount: 0,
    spentYuanbao: 0,
    refreshFailedCount: 0,
    refreshStopReason: null,
  };
  materialShop.syncValue = syncValue;
  materialShop = await runScheduledCycleStep(
    "materialShop",
    ACCOUNT_MODULE_INTERVAL_MS.materialShop,
    "materialShopHandleError",
    materialShop,
    async () => {
    materialShop = await autoHandleMaterialShop(ws, gsToken, syncValue, cycle, options);
    syncValue = materialShop.syncValue;
    return materialShop;
    },
  );
  syncValue = materialShop.syncValue || syncValue;

  waterwheel = await runCycleStep("waterwheelHandleError", waterwheel, async () => {
    waterwheel = await autoReceiveWaterwheelBuckets(ws, gsToken, syncValue, cycle, options, automationState);
    syncValue = waterwheel.syncValue;
    return waterwheel;
  });

  freeWater = await runCycleStep("freeWaterHandleError", freeWater, async () => {
    freeWater = await autoReceiveFreeWaterDrops(ws, gsToken, syncValue, cycle);
    syncValue = freeWater.syncValue;
    return freeWater;
  });

  let waterRefillBlockedReason = waterwheel.blockedReason || freeWater.blockedReason || null;
  let waterRefillBlockedReasonText = waterwheel.blockedReasonText || freeWater.blockedReasonText || null;
  const plantWaterRefillAfterRefill = getPlantWaterRefillContext(syncValue);
  let waterRefillBlockClearedForPlanting = false;
  if (waterRefillBlockedReason) {
    const seededBacklogAfterRefill = getState(syncValue).land.rows.filter((row) => row.state === 1).length;
    const waterDropAfterRefill = getWaterDropStatus(syncValue);
    const authoritativeWaterAfterRefill = getAuthoritativeWaterDropCount(plantWaterRefillAfterRefill);
    const canPlantGroupAfterRefill = isPlantWaterEnoughForRefill(plantWaterRefillAfterRefill);
    const seededGroupAfterRefill = getFirstSeededLandGroup(syncValue);
    const canWaterSeededAfterRefill = Boolean(
      seededGroupAfterRefill
      && seededGroupAfterRefill.requiredWaterCount > 0
      && authoritativeWaterAfterRefill != null
      && authoritativeWaterAfterRefill >= seededGroupAfterRefill.requiredWaterCount,
    );
    if (canPlantGroupAfterRefill || canWaterSeededAfterRefill) {
      console.log(JSON.stringify({
        step: "waterRefillBlockClearedForPlanting",
        cycle,
        originalReason: waterRefillBlockedReason,
        originalReasonText: waterRefillBlockedReasonText,
        clearReason: canPlantGroupAfterRefill ? "plant-water-enough" : "seeded-water-available",
        waterDropCount: waterDropAfterRefill.count,
        waterDropText: `${waterDropAfterRefill.count}/${waterDropAfterRefill.displayLimit}`,
        threshold: plantWaterRefillAfterRefill.threshold,
        requiredWaterCount: plantWaterRefillAfterRefill.requiredWaterCount || plantWaterRefillAfterRefill.threshold,
        groupKey: plantWaterRefillAfterRefill.groupKey ?? null,
        groupIndex: plantWaterRefillAfterRefill.groupIndex ?? null,
        groupStartId: plantWaterRefillAfterRefill.groupStartId ?? null,
        groupEndId: plantWaterRefillAfterRefill.groupEndId ?? null,
        actualGroupSize: plantWaterRefillAfterRefill.actualGroupSize ?? null,
        maxGroupSize: plantWaterRefillAfterRefill.maxGroupSize ?? PLANT_LAND_GROUP_SIZE,
        emptyLandIds: plantWaterRefillAfterRefill.emptyLandIds || [],
        emptyLandCount: plantWaterRefillAfterRefill.emptyLandCount,
        seededBacklogCount: seededBacklogAfterRefill,
        seededGroupKey: seededGroupAfterRefill?.groupKey ?? null,
        seededRequiredWaterCount: seededGroupAfterRefill?.requiredWaterCount ?? null,
        flowerId: plantWaterRefillAfterRefill.flowerId ?? null,
        flowerSource: plantWaterRefillAfterRefill.flowerSource ?? null,
      }));
      waterRefillBlockedReason = null;
      waterRefillBlockedReasonText = null;
      waterRefillBlockClearedForPlanting = true;
    }
  }
  let cycleWaterDecision = buildWaterDecision(
    waterRefillBlockClearedForPlanting
      ? plantWaterRefillAfterRefill
      : freeWater.waterDecision || waterwheel.waterDecision || plantWaterRefillAfterRefill,
    {
      blockedReason: waterRefillBlockedReason,
      blockedReasonText: waterRefillBlockedReasonText,
    },
  );
  const waterDropBeforeWater = decorateWaterDropStatus(getWaterDropStatus(syncValue));
  let postWaterSpeed = { syncValue, speedUp: false };
  let postWaterHarvested = { syncValue, harvestedCount: 0 };
  const runGrowthAfterWater = async (phase, startSync) => {
    let next = startSync;
    let speedResult = await runCycleStep(
      `${phase}SpeedUpFreeError`,
      { syncValue: next, speedUp: false },
      () => speedUpNearMature(ws, gsToken, next, options),
    );
    next = speedResult.syncValue;
    if (speedResult.speedUp) {
      next = await refreshCycleState(
        `${phase}RefreshAfterSpeedUpError`,
        next,
        () => refreshLand(ws, gsToken, next, `${phase}RefreshAfterSpeedUp`),
      );
    }

    let harvestResult = await runCycleStep(
      `${phase}HarvestMatureError`,
      { syncValue: next, harvestedCount: 0 },
      () => harvestMatureLands(ws, gsToken, next, options),
    );
    next = harvestResult.syncValue;
    if (harvestResult.harvestedCount) {
      next = await refreshCycleState(
        `${phase}RefreshAfterHarvestError`,
        next,
        () => refreshLand(ws, gsToken, next, `${phase}RefreshAfterHarvest`),
      );
    }
    return { syncValue: next, speedUp: speedResult.speedUp, harvestedCount: harvestResult.harvestedCount };
  };
  const mergePostWaterGrowth = (growth) => {
    postWaterSpeed = { syncValue: growth.syncValue, speedUp: postWaterSpeed.speedUp || growth.speedUp };
    postWaterHarvested = {
      syncValue: growth.syncValue,
      harvestedCount: postWaterHarvested.harvestedCount + (growth.harvestedCount || 0),
    };
    syncValue = growth.syncValue;
  };
  const waterSeededUntilBlocked = async (phase) => {
    let next = syncValue;
    let totalWateredCount = 0;
    let speedUp = false;
    let harvestedCount = 0;
    const maxPasses = Math.max(1, getState(next).land.total || 1);
    const attemptedGroupKeys = new Set();
    for (let pass = 1; pass <= maxPasses; pass++) {
      const passState = getState(next);
      const seeded = passState.land.rows.find((row) => {
        if (row.state !== 1) return false;
        const group = getSeededLandGroup(next, row.landId);
        return !attemptedGroupKeys.has(group.groupKey);
      });
      const passWaterDrop = getWaterDropStatus(next);
      if (!seeded) break;
      const seededGroup = getSeededLandGroup(next, seeded.landId);
      if (false && seededGroup.requiredWaterCount > 0 && passWaterDrop.count < seededGroup.requiredWaterCount) {
        console.log(JSON.stringify({
          step: "waterSeededGroupSkip",
          phase,
          reason: "waiting-water-for-seeded-land-group",
          reasonText: "水滴不足，等待足够浇完整组已种土地后再继续",
          landId: Number(seeded.landId),
          groupKey: seededGroup.groupKey,
          groupIndex: seededGroup.groupIndex,
          groupStartId: seededGroup.groupStartId,
          groupEndId: seededGroup.groupEndId,
          actualGroupSize: seededGroup.actualGroupSize,
          maxGroupSize: PLANT_LAND_GROUP_SIZE,
          seededLandIds: seededGroup.seededLandIds,
          seededLandCount: seededGroup.seededLandIds.length,
          requiredWaterCount: seededGroup.requiredWaterCount,
          waterDropCount: passWaterDrop.count,
        }));
        break;
      }
      attemptedGroupKeys.add(seededGroup.groupKey);
      const watered = await runCycleStep(
        `${phase}Error`,
        { syncValue: next, wateredCount: 0, stopped: true },
        () => waterSeededLandGroup(ws, gsToken, next, seededGroup, { phase }),
      );
      next = watered.syncValue;
      if (!watered.wateredCount) break;
      totalWateredCount += watered.wateredCount;
      next = await refreshCycleState(
        `${phase}RefreshError`,
        next,
        () => refreshLand(ws, gsToken, next, `${phase}Refresh`),
      );
      next = setWaterDropCount(next, watered.waterDropTargetCount, watered.waterDropConsumedAtMs);
      const growth = await runGrowthAfterWater(`${phase}PostWater`, next);
      next = growth.syncValue;
      speedUp = speedUp || growth.speedUp;
      harvestedCount += growth.harvestedCount || 0;
      if (watered.stopped) break;
    }
    return { syncValue: next, wateredCount: totalWateredCount, speedUp, harvestedCount };
  };

  let firstWatered = { syncValue, wateredCount: 0, speedUp: false, harvestedCount: 0 };
  if (waterRefillBlockedReason) {
    console.log(JSON.stringify({
      step: "waterInvariantStop",
      source: "planting",
      cycle,
      reason: waterRefillBlockedReason,
      reasonText: waterRefillBlockedReasonText,
      waterDropCount: getWaterDropStatus(syncValue).count,
    }));
  } else {
    firstWatered = await waterSeededUntilBlocked("waterSeededBeforePlant");
    syncValue = firstWatered.syncValue;
    mergePostWaterGrowth(firstWatered);
  }

  let state = getState(syncValue);
  let plantWaterDrop = getWaterDropStatus(syncValue);
  let seededBacklogCount = state.land.rows.filter((row) => row.state === 1).length;
  if (!waterRefillBlockedReason && !seededBacklogCount && state.recommendation.emptyLandIds.length) {
    const beforeInventoryRefreshForPlant = syncValue;
    syncValue = await refreshCycleState(
      "cycleInventoryRefreshBeforePlantError",
      syncValue,
      () => refreshInventoryBeforePlant(ws, gsToken, syncValue, "cycleInventoryRefreshBeforePlant"),
    );
    if ((waterwheel.receivedCount || 0) > 0 || (freeWater.receivedCount || 0) > 0) {
      const preserved = preserveWaterDropCountAfterRefillSync(beforeInventoryRefreshForPlant, syncValue);
      syncValue = preserved.syncValue;
      if (preserved.preserved) {
        console.log(JSON.stringify({
          step: "waterRefillWaterDropPreservedAfterLazySync",
          cycle,
          sources: [
            (waterwheel.receivedCount || 0) > 0 ? "waterwheel" : null,
            (freeWater.receivedCount || 0) > 0 ? "freeWater" : null,
          ].filter(Boolean),
          beforeWaterDropCount: preserved.beforeWaterDropCount,
          staleAfterWaterDropCount: preserved.afterWaterDropCount,
          preservedWaterDropCount: preserved.preservedWaterDropCount,
        }));
      }
    }
    const waterwheelPatch = applyLocalItemDeltaPatchesForUnchanged(syncValue, waterwheel.localItemDeltaPatches || []);
    syncValue = waterwheelPatch.syncValue;
    if (waterwheelPatch.appliedPatchCount > 0) {
      console.log(JSON.stringify({
        step: "waterwheelConservativeCreditPreservedAfterLazySync",
        cycle,
        appliedPatchCount: waterwheelPatch.appliedPatchCount,
        waterDropCount: getWaterDropStatus(syncValue).count,
      }));
    }
    state = getState(syncValue);
    plantWaterDrop = getWaterDropStatus(syncValue);
    let plantWaterRefillBeforePlant = getPlantWaterRefillContext(syncValue);
    if (plantWaterRefillBeforePlant.waterDropTrust !== "authoritative") {
      try {
        const refreshed = await refreshLandForPotentialWaterAuthority(
          ws,
          gsToken,
          syncValue,
          plantWaterRefillBeforePlant,
          "plantingAuthoritativeLandRefreshBeforeBlock",
        );
        syncValue = refreshed.syncValue;
        plantWaterRefillBeforePlant = refreshed.plantWaterRefill;
        state = getState(syncValue);
        plantWaterDrop = getWaterDropStatus(syncValue);
      } catch (err) {
        recordCycleError("plantingAuthoritativeLandRefreshBeforeBlockError", err);
      }
    }
    if (plantWaterRefillBeforePlant.waterDropTrust !== "authoritative") {
      waterRefillBlockedReason = "waiting-authoritative-water-drop-before-plant";
      waterRefillBlockedReasonText = "waiting authoritative water drop before planting";
      logWaterRefillSkip("planting", cycle, waterRefillBlockedReason, waterRefillBlockedReasonText, plantWaterRefillBeforePlant);
    }
    logPlantSelectionParsed(syncValue, {
      cycle,
      mode: "auto-loop",
      emptyLandCount: state.recommendation.emptyLandIds.length,
      flowerNames,
    });
  }
  seededBacklogCount = getState(syncValue).land.rows.filter((row) => row.state === 1).length;
  let planted = { syncValue, plantedCount: 0, flowerId: state.recommendation.plantFlower?.flowerId || null };
  let postPlantWatered = { syncValue, wateredCount: 0 };
  const blockedPlantGroups = [];
  const waterBlockedPlantGroups = [];
  if (waterRefillBlockedReason) {
    console.log(JSON.stringify({
      step: "plantEmptySkip",
      reason: waterRefillBlockedReason,
      reasonText: waterRefillBlockedReasonText,
      emptyLandCount: state.recommendation.emptyLandIds.length,
      waterDropCount: plantWaterDrop.count,
      seededBacklogCount,
    }));
  } else if (seededBacklogCount) {
    console.log(JSON.stringify({
      step: "plantEmptySkip",
      reason: "seeded-backlog-before-plant",
      emptyLandCount: state.recommendation.emptyLandIds.length,
      waterDropCount: plantWaterDrop.count,
      seededBacklogCount,
    }));
  } else if (isImmediateFillPlantingEnabled()) {
    const fillPreview = planImmediatePlantFill(syncValue, {
      waterDropCount: getAuthoritativeWaterDropCount(getPlantWaterRefillContext(syncValue)) ?? plantWaterDrop.count,
    });
    console.log(JSON.stringify({
      step: "plantFillSelection",
      cycle,
      emptyLandCount: fillPreview.emptyLandCount,
      waterDropCount: fillPreview.waterDropCount,
      plantCount: fillPreview.assignments.length,
      unplantedLandCount: fillPreview.unplantedLandCount,
      inventoryShortfallCount: fillPreview.inventoryShortfallCount,
      flowerBreakdown: fillPreview.groups.map((group) => ({
        flowerId: group.flowerId,
        landCount: group.landIds.length,
        seedInventory: group.seedInventory,
      })),
      selectionRule: PLANT_FILL_SELECTION_RULE_TEXT,
    }));
    const filled = await runCycleStep(
      "plantFillEmptyError",
      { syncValue, plantedCount: 0, flowerId: fillPreview.assignments[0]?.flowerId || null, filledByFlower: [] },
      () => plantEmptyLandsImmediateFill(ws, gsToken, syncValue),
    );
    planted = {
      syncValue: filled.syncValue,
      plantedCount: filled.plantedCount || 0,
      flowerId: filled.flowerId || null,
      filledByFlower: filled.filledByFlower || [],
    };
    syncValue = planted.syncValue;
    if (planted.plantedCount > 0) {
      syncValue = await refreshCycleState(
        "cycleRefreshAfterFillEmptyError",
        syncValue,
        () => refreshLand(ws, gsToken, syncValue, "cycleRefreshAfterFillEmpty"),
      );
      const fillWatered = await waterSeededUntilBlocked("waterSeededAfterFillEmpty");
      syncValue = fillWatered.syncValue;
      postPlantWatered = { syncValue, wateredCount: fillWatered.wateredCount || 0 };
      postWaterSpeed = { syncValue, speedUp: postWaterSpeed.speedUp || Boolean(fillWatered.speedUp) };
      postWaterHarvested = {
        syncValue,
        harvestedCount: (postWaterHarvested.harvestedCount || 0) + (fillWatered.harvestedCount || 0),
      };
    }
  } else {
    const plantGroupTargets = new Map();
    const plantGroupStartedAtMs = new Map();
    const maxPlantPasses = Math.max(1, getState(syncValue).land.total || 1);
    for (let pass = 1; pass <= maxPlantPasses; pass++) {
      state = getState(syncValue);
      plantWaterDrop = getWaterDropStatus(syncValue);
      if (plantWaterDrop.count <= 0) {
        if (!planted.plantedCount) {
          console.log(JSON.stringify({
            step: "plantEmptySkip",
            reason: "no-water-for-plant",
            emptyLandCount: state.recommendation.emptyLandIds.length,
            waterDropCount: plantWaterDrop.count,
            seededBacklogCount: 0,
          }));
        }
        break;
      }
      const forcedFlowerId = Number(process.env.FLOWER_ID) || 0;
      const fallbackFlowerId = forcedFlowerId || state.recommendation.plantFlower?.flowerId;
      const candidates = getPlantLandGroupCandidates(
        syncValue,
        fallbackFlowerId,
        plantGroupTargets,
        { forcedFlowerId },
      );
      let selectedGroup = null;
      const passBlockedGroups = [];
      const passWaterBlockedGroups = [];
      for (const candidate of candidates) {
        const actualGroupSize = candidate.actualGroupSize ?? candidate.groupLandIds.length;
        const groupStartedAtMs = plantGroupStartedAtMs.get(candidate.groupKey) || null;
        const existingFlowerIds = nonEmptyGroupFlowerIds(candidate.groupRows);
        if (!candidate.wholeGroupEmpty) {
          const blockedGroup = {
            groupKey: candidate.groupKey,
            groupIndex: candidate.groupIndex,
            groupStartId: candidate.groupStartId,
            groupEndId: candidate.groupEndId,
            actualGroupSize,
            maxGroupSize: PLANT_LAND_GROUP_SIZE,
            reason: "waiting-empty-for-land-group",
            source: candidate.source,
            flowerId: candidate.flowerId,
            existingFlowerIds,
            emptyLandIds: candidate.emptyLandIds,
            requiredWaterCount: candidate.requiredWaterCount,
            waterDropCount: plantWaterDrop.count,
          };
          passBlockedGroups.push(blockedGroup);
          console.log(JSON.stringify({
            step: "plantLandGroupSkip",
            landId: candidate.startLandId,
            flowerId: candidate.flowerId,
            reason: "waiting-empty-for-land-group",
            reasonText: plantingBlockerReasonText("waiting-empty-for-land-group"),
            source: candidate.source,
            actualGroupSize,
            maxGroupSize: PLANT_LAND_GROUP_SIZE,
            groupWindowSeconds: PLANT_LAND_GROUP_WINDOW_SECONDS,
            groupIndex: candidate.groupIndex,
            groupStartId: candidate.groupStartId,
            groupEndId: candidate.groupEndId,
            groupLandIds: candidate.groupLandIds,
            emptyLandIds: candidate.emptyLandIds,
            existingFlowerIds,
            requiredWaterCount: candidate.requiredWaterCount,
            waterDropCount: plantWaterDrop.count,
          }));
          continue;
        }

        const groupWindow = getPlantLandGroupWindowDecision(syncValue, candidate, groupStartedAtMs);
        const windowExistingFlowerIds = groupWindow.existingFlowerIds || existingFlowerIds;
        if (!groupWindow.ok) {
          const blockedGroup = {
            groupKey: candidate.groupKey,
            groupIndex: candidate.groupIndex,
            groupStartId: candidate.groupStartId,
            groupEndId: candidate.groupEndId,
            actualGroupSize,
            maxGroupSize: PLANT_LAND_GROUP_SIZE,
            reason: groupWindow.reason,
            source: candidate.source,
            flowerId: candidate.flowerId,
            existingFlowerIds: windowExistingFlowerIds,
            emptyLandIds: candidate.emptyLandIds,
            requiredWaterCount: candidate.requiredWaterCount,
            waterDropCount: plantWaterDrop.count,
            elapsedMs: groupWindow.elapsedMs ?? null,
            currentMatureSpanMs: groupWindow.spanMs ?? null,
            predictedMatureSpanMs: groupWindow.predictedSpanMs ?? null,
          };
          passBlockedGroups.push(blockedGroup);
          console.log(JSON.stringify({
            step: "plantLandGroupSkip",
            landId: candidate.startLandId,
            flowerId: candidate.flowerId,
            reason: groupWindow.reason,
            reasonText: plantingBlockerReasonText(groupWindow.reason),
            source: candidate.source,
            actualGroupSize,
            maxGroupSize: PLANT_LAND_GROUP_SIZE,
            groupWindowSeconds: PLANT_LAND_GROUP_WINDOW_SECONDS,
            groupIndex: candidate.groupIndex,
            groupStartId: candidate.groupStartId,
            groupEndId: candidate.groupEndId,
            groupLandIds: candidate.groupLandIds,
            emptyLandIds: candidate.emptyLandIds,
            existingFlowerIds: windowExistingFlowerIds,
            requiredWaterCount: candidate.requiredWaterCount,
            waterDropCount: plantWaterDrop.count,
            elapsedMs: groupWindow.elapsedMs ?? null,
            currentMatureSpanMs: groupWindow.spanMs ?? null,
            predictedMatureSpanMs: groupWindow.predictedSpanMs ?? null,
          }));
          continue;
        }
        if (plantWaterDrop.count < candidate.requiredWaterCount) {
          const waterBlockedGroup = {
            groupKey: candidate.groupKey,
            groupIndex: candidate.groupIndex,
            groupStartId: candidate.groupStartId,
            groupEndId: candidate.groupEndId,
            actualGroupSize,
            maxGroupSize: PLANT_LAND_GROUP_SIZE,
            reason: "waiting-water-for-land-group",
            source: candidate.source,
            flowerId: candidate.flowerId,
            existingFlowerIds: windowExistingFlowerIds,
            emptyLandIds: candidate.emptyLandIds,
            requiredWaterCount: candidate.requiredWaterCount,
            waterDropCount: plantWaterDrop.count,
          };
          passWaterBlockedGroups.push(waterBlockedGroup);
          continue;
        }
        selectedGroup = {
          ...candidate,
          groupWindow,
          groupStartedAtMs,
          existingFlowerIds: windowExistingFlowerIds,
        };
        break;
      }
      blockedPlantGroups.push(...passBlockedGroups);
      waterBlockedPlantGroups.push(...passWaterBlockedGroups);
      if (!selectedGroup) {
        if (!planted.plantedCount) {
          const emptyLandCount = state.recommendation.emptyLandIds.length;
          const passWaitingEmptyOnly = passBlockedGroups.length
            && passBlockedGroups.every((group) => group.reason === "waiting-empty-for-land-group")
            && !passWaterBlockedGroups.length;
          const reason = emptyLandCount && passWaterBlockedGroups.length && !passBlockedGroups.length
            ? "waiting-water-for-land-group"
            : emptyLandCount && passWaitingEmptyOnly
              ? "waiting-empty-for-land-group"
              : emptyLandCount && (passBlockedGroups.length || blockedPlantGroups.length)
                ? "no-eligible-empty-land"
                : emptyLandCount
                  ? "waiting-water-for-land-group"
                  : "no-empty-land";
          console.log(JSON.stringify({
            step: "plantEmptySkip",
            reason,
            reasonText: reason === "no-eligible-empty-land"
              ? "保留同组同熟窗口导致跳过补种"
              : plantingBlockerReasonText(reason),
            emptyLandCount,
            waterDropCount: plantWaterDrop.count,
            blockedGroupCount: blockedPlantGroups.length,
            waterBlockedGroupCount: waterBlockedPlantGroups.length,
            blockedGroups: blockedPlantGroups.map(decoratePlantingBlocker),
            waterBlockedGroups: waterBlockedPlantGroups.map(decoratePlantingBlocker),
          }));
          if (plantWaterDrop.count > 0 && emptyLandCount && reason !== "waiting-water-for-land-group") {
            console.log(JSON.stringify({
              step: "plantingBlockedWithEnoughWater",
              reason,
              reasonText: reason === "no-eligible-empty-land"
                ? "保留同组同熟窗口导致跳过补种"
                : plantingBlockerReasonText(reason),
              emptyLandCount,
              waterDropCount: plantWaterDrop.count,
              blockedGroupCount: blockedPlantGroups.length,
              waterBlockedGroupCount: waterBlockedPlantGroups.length,
              blockedGroups: blockedPlantGroups.map(decoratePlantingBlocker),
              waterBlockedGroups: waterBlockedPlantGroups.map(decoratePlantingBlocker),
            }));
          }
        }
        break;
      }

      console.log(JSON.stringify({
        step: "plantLandGroupSelect",
        landId: selectedGroup.startLandId,
        flowerId: selectedGroup.flowerId,
        source: selectedGroup.source,
        actualGroupSize: selectedGroup.groupLandIds.length,
        maxGroupSize: PLANT_LAND_GROUP_SIZE,
        emptyLandIds: selectedGroup.emptyLandIds,
        requiredWaterCount: selectedGroup.requiredWaterCount,
        waterDropCount: plantWaterDrop.count,
        groupWindowSeconds: PLANT_LAND_GROUP_WINDOW_SECONDS,
        groupWindowReason: selectedGroup.groupWindow.reason,
        currentMatureSpanMs: selectedGroup.groupWindow.spanMs ?? null,
        predictedMatureSpanMs: selectedGroup.groupWindow.predictedSpanMs ?? null,
        groupIndex: selectedGroup.groupIndex,
        groupStartId: selectedGroup.groupStartId,
        groupEndId: selectedGroup.groupEndId,
        groupLandIds: selectedGroup.groupLandIds,
        existingFlowerIds: selectedGroup.existingFlowerIds,
      }));
      if (!selectedGroup.groupStartedAtMs) plantGroupStartedAtMs.set(selectedGroup.groupKey, Date.now());

      let groupStopped = false;
      const plantedGroup = await runCycleStep(
        "plantLandGroupError",
        { syncValue, plantedCount: 0, flowerId: selectedGroup.flowerId, failed: true },
        () => plantEmptyLands(
          ws,
          gsToken,
          syncValue,
          {
            emptyLandIds: selectedGroup.emptyLandIds,
            plantFlower: { flowerId: selectedGroup.flowerId },
          },
        {
            maxPlantCount: selectedGroup.emptyLandIds.length,
            preferSingle: true,
            noFallback: true,
          },
        ),
      );
      syncValue = plantedGroup.syncValue;
      planted = {
        syncValue,
        plantedCount: planted.plantedCount + (plantedGroup.plantedCount || 0),
        flowerId: plantedGroup.flowerId || planted.flowerId,
      };
      if (plantedGroup.plantedCount !== selectedGroup.emptyLandIds.length) {
        groupStopped = true;
      } else {
        syncValue = await refreshCycleState(
          "cycleRefreshAfterPlantGroupError",
          syncValue,
          () => refreshLand(ws, gsToken, syncValue, "cycleRefreshAfterPlantGroup"),
        );
        const seededGroupAfterPlant = getSeededLandGroup(syncValue, selectedGroup.startLandId);
        const wateredGroup = await runCycleStep(
          "waterSeededAfterPlantGroupError",
          { syncValue, wateredCount: 0, stopped: true },
          () => waterSeededLandGroup(ws, gsToken, syncValue, seededGroupAfterPlant, { phase: "waterSeededAfterPlantGroup" }),
        );
        syncValue = wateredGroup.syncValue;
        if (wateredGroup.wateredCount) {
          postPlantWatered = {
            syncValue,
            wateredCount: postPlantWatered.wateredCount + wateredGroup.wateredCount,
          };
          syncValue = await refreshCycleState(
            "cycleRefreshAfterWaterGroupError",
            syncValue,
            () => refreshLand(ws, gsToken, syncValue, "cycleRefreshAfterWaterGroup"),
          );
          syncValue = setWaterDropCount(syncValue, wateredGroup.waterDropTargetCount, wateredGroup.waterDropConsumedAtMs);
          const growth = await runGrowthAfterWater("waterSeededAfterPlantGroupPostWater", syncValue);
          mergePostWaterGrowth(growth);
        }
        if (!wateredGroup.wateredCount || wateredGroup.stopped) {
          groupStopped = true;
        }
      }
      if (groupStopped) break;
    }
  }
  const watered = {
    syncValue,
    wateredCount: (firstWatered.wateredCount || 0) + (postPlantWatered.wateredCount || 0),
  };
  syncValue = watered.syncValue;

  if (watered.wateredCount || shouldRunFinalGrowthCheck(syncValue, options)) {
    // Mid-cycle order/shop/pearl work can move lands into the free speed-up window.
    const finalGrowth = await runGrowthAfterWater("postWater", syncValue);
    mergePostWaterGrowth(finalGrowth);
  }

  // ── 奖励段：显式顺序表 ─────────────────────────────────────────────
  // 先声明本轮各步骤的结果容器（后面 printSummary / 状态文档继续读它们），
  // 再按 rewardStepTable 的顺序执行；顺序由 work/cycle-reward-steps.mjs 的 REWARD_STEP_ORDER 校验。
  let mainTasks = { submittedCount: 0, submittedActions: [], failedActions: [] };
  let dailyTasks = {
    syncValue: null,
    entered: false,
    receivedCount: 0,
    boxReceivedCount: 0,
    receivedActions: [],
    boxActions: [],
    failedActions: [],
    dailyTaskStatus: null,
  };
  let benefitBox = {
    syncValue,
    receivedCount: 0,
    receivedActions: [],
    failedActions: [],
    benefitBoxStatus: null,
  };
  let dailySign = {
    syncValue,
    claimedCount: 0,
    failedCount: 0,
    claimed: [],
    failed: [],
    signStatus: null,
  };
  let levelRewardResult = null;
  let levelReward = null;
  let collectionResult = null;
  let collection = null;
  let taskExtraResult = null;
  let taskExtra = null;
  let mailClaim = {
    syncValue,
    claimedCount: 0,
    claimedActions: [],
    failedActions: [],
    deferredActions: [],
    mailStatus: null,
  };
  let orderMilestones = {
    syncValue,
    receivedCount: 0,
    receivedActions: [],
    failedActions: [],
    orderMilestoneStatus: null,
  };
  let cyclicStory = { syncValue, actionCount: 0, submittedCount: 0, failedCount: 0, actions: [], failedActions: [] };
  await runRewardStepTable([
    ["mainTask", async () => {
      mainTasks = await runCycleStep("mainTaskSubmitError", mainTasks, async () => {
        mainTasks = await autoSubmitMainTasks(ws, gsToken, syncValue, cycle);
        syncValue = mainTasks.syncValue;
        return mainTasks;
      });
    }],
    ["dailyTask", async () => {
      dailyTasks = await runScheduledCycleStep(
        "dailyTask",
        ACCOUNT_MODULE_INTERVAL_MS.dailyTask,
        "dailyTaskReceiveError",
        dailyTasks,
        async () => {
          dailyTasks = await autoHandleDailyTasks(ws, gsToken, syncValue, cycle, {}, automationState);
          syncValue = dailyTasks.syncValue;
          return dailyTasks;
        },
      );
    }],
    ["benefitBox", async () => {
      benefitBox = await runScheduledCycleStep(
        "benefitBox",
        ACCOUNT_MODULE_INTERVAL_MS.benefitBox,
        "benefitBoxReceiveError",
        benefitBox,
        async () => {
          benefitBox = await autoReceiveBenefitBox(ws, gsToken, syncValue, cycle, {}, automationState);
          syncValue = benefitBox.syncValue;
          return benefitBox;
        },
      );
    }],
    // 每日签到 + 累计档差集：开关默认关 -> 零请求；已签 / 已领 -> 零请求（内部早退）。
    // 挂在 benefitBox 之后：两者都是「日级、纯领取」模块。
    ["dailySign", async () => {
      dailySign = await runScheduledCycleStep(
        "dailySign",
        ACCOUNT_MODULE_INTERVAL_MS.dailySign,
        "dailySignClaimError",
        dailySign,
        async () => {
          const result = await claimDailySignOnce(ws, gsToken, syncValue, cycle, automationState);
          dailySign = {
            syncValue: result?.syncValue ?? syncValue,
            claimedCount: result?.claimedCount ?? 0,
            failedCount: result?.failedCount ?? 0,
            claimed: result?.claimed ?? [],
            failed: result?.failed ?? [],
            signStatus: result?.status ?? null,
          };
          syncValue = dailySign.syncValue;
          return dailySign;
        },
      );
    }],
    // 到达型等级奖励补领：任务系统等级档位（c_task_sys_lvl.rwdO）+ 成长之路等级节点
    // （c_task_roadGrow type=2）。两项账号设置默认开启；没有可领档位时零请求。
    // 这两个接口已归类为「无经验」（level-reward-no-experience），不受经验布防拦截。
    ["levelReward", async () => {
      levelRewardResult = await claimLevelRewardsOnce(ws, gsToken, syncValue, cycle, automationState);
      levelReward = {
        syncValue: levelRewardResult?.syncValue ?? syncValue,
        claimedCount: levelRewardResult?.claimedCount ?? 0,
        failedCount: levelRewardResult?.failedCount ?? 0,
        claimedActions: levelRewardResult?.claimed ?? [],
        failedActions: levelRewardResult?.failed ?? [],
        levelRewardStatus: levelRewardResult?.status ?? null,
      };
      syncValue = levelReward.syncValue;
    }],
    // 花艺三线达档奖励（c_flowerCollect type=11/12/13）：账号设置默认关闭；
    // 没有可领档位 / 账本未知时零请求。已归类为「无经验」，不受经验布防拦截。
    ["collection", async () => {
      collectionResult = await claimCollectionTiersOnce(ws, gsToken, syncValue, cycle, automationState);
      collection = {
        syncValue: collectionResult?.syncValue ?? syncValue,
        claimedCount: collectionResult?.claimedCount ?? 0,
        failedCount: collectionResult?.failedCount ?? 0,
        claimedActions: collectionResult?.claimed ?? [],
        failedActions: collectionResult?.failed ?? [],
        collectionStatus: collectionResult?.status ?? null,
      };
      syncValue = collection.syncValue;
    }],
    // 周活跃任务档位 + 成长之路宝箱：两项账号设置默认关闭；没有可领项时零请求。
    // 顺序要求：必须排在等级奖励（节点领取会加成长积分）之后；本模块内部也是先领任务后领宝箱。
    // 两个接口已归类为「无经验」，不受经验布防拦截。
    ["taskExtra", async () => {
      taskExtraResult = await claimTaskExtraRewardsOnce(ws, gsToken, syncValue, cycle, automationState);
      taskExtra = {
        syncValue: taskExtraResult?.syncValue ?? syncValue,
        claimedCount: taskExtraResult?.claimedCount ?? 0,
        failedCount: taskExtraResult?.failedCount ?? 0,
        weekClaimedCount: taskExtraResult?.weekClaimedCount ?? 0,
        boxClaimedCount: taskExtraResult?.boxClaimedCount ?? 0,
        claimedActions: taskExtraResult?.claimed ?? [],
        failedActions: taskExtraResult?.failed ?? [],
        taskExtraStatus: taskExtraResult?.status ?? null,
      };
      syncValue = taskExtra.syncValue;
    }],
    // 邮件附件自动领取：列表来自 syncValue.mailTot，取不到就 fail-closed 一封不领。
    // 只发 gs.mail.pick；每轮上限 8 封（临期优先）；失败 10 分钟冷却。
    ["mailClaim", async () => {
      try {
        mailClaim = await autoClaimMails(ws, gsToken, syncValue, cycle, {}, automationState);
        syncValue = mailClaim.syncValue;
      } catch (error) {
        // 会话过期 / 超时 / 经验保护停止 必须上抛，不能吞（与其它模块一致）。
        if (isSessionExpiredError(error) || isWsRequestTimeoutError(error) || isExperienceGuardError(error)) throw error;
        console.warn(JSON.stringify({
          step: "mailCycleFailed",
          cycle,
          message: String(error?.message || error),
        }));
      }
    }],
    // 为紫打call（tmpType 5801）每日免费道具：默认关；同一天最多发一次（本地账本）。
    // 拿不到服务端「今天领没领」的标记（drTime 不在同步包里），所以宁可漏一天也不重撞。
    ["yzCallDaily", async () => {
      try {
        await autoClaimYzCallDaily(ws, gsToken, syncValue, cycle, {}, automationState);
      } catch (error) {
        if (isSessionExpiredError(error) || isWsRequestTimeoutError(error) || isExperienceGuardError(error)) throw error;
        console.warn(JSON.stringify({
          step: "yzCallCycleFailed",
          cycle,
          message: String(error?.message || error),
        }));
      }
    }],
    ["orderMilestone", async () => {
      orderMilestones = await runScheduledCycleStep(
        "orderMilestone",
        ACCOUNT_MODULE_INTERVAL_MS.orderMilestone,
        "orderMilestoneReceiveError",
        orderMilestones,
        async () => {
          orderMilestones = await autoReceiveOrderMilestones(ws, gsToken, syncValue, cycle, {}, automationState);
          syncValue = orderMilestones.syncValue;
          return orderMilestones;
        },
      );
    }],
    ["cyclicStory", async () => {
      cyclicStory = await runScheduledCycleStep(
        "cyclicStory",
        ACCOUNT_MODULE_INTERVAL_MS.cyclicStory,
        "cyclicStorySubmitError",
        cyclicStory,
        async () => {
          cyclicStory = await autoSubmitCyclicStoryOrders(ws, gsToken, syncValue, cycle);
          syncValue = cyclicStory.syncValue;
          return cyclicStory;
        },
      );
      syncValue = cyclicStory.syncValue || syncValue;
    }],
    ["cyclicNote", async () => {
      cyclicNote = await runScheduledCycleStep(
        "cyclicNote",
        ACCOUNT_MODULE_INTERVAL_MS.cyclicNote,
        "cyclicNoteHandleError",
        cyclicNote,
        async () => {
          cyclicNote = await autoHandleCyclicNote(ws, gsToken, syncValue, cycle, options, automationState);
          syncValue = cyclicNote.syncValue;
          return cyclicNote;
        },
      );
      syncValue = cyclicNote.syncValue || syncValue;
    }],
  ]);

  if (ws.getSyncValue()) syncValue = mergeAccountGatewaySync(syncValue, ws.getSyncValue());
  if (getState(syncValue).land.rows.some((row) => row.state === 1)) {
    cycleWaterDecision = buildWaterDecision(getPlantWaterRefillContext(syncValue), {
      blockedReason: waterRefillBlockedReason,
      blockedReasonText: waterRefillBlockedReasonText,
    });
  }
  loopMeasurements.finishRound(syncValue, { cycle, nowMs: Date.now() });
  printSummary("cycleSummary", cycle, syncValue, {
    flowerNames,
    ...(Object.hasOwn(options, "customerOrderFlowerCurrencyRewardReleaseMask")
      ? {
        customerOrderFlowerCurrencyRewardReleaseMask:
          options.customerOrderFlowerCurrencyRewardReleaseMask,
      }
      : {}),
    cycleErrors,
    rateLimit: ws.getRateLimitState?.() || null,
    moduleHealth: moduleHealth?.snapshot?.() || null,
    accountScheduler: accountScheduler?.snapshot?.() || null,
    customerOrderScheduler: customerOrderScheduler.snapshot(),
    speedUpFree: speed.speedUp || postWaterSpeed.speedUp,
    harvestedCount: harvested.harvestedCount + postWaterHarvested.harvestedCount,
    postWaterSpeedUpFree: postWaterSpeed.speedUp,
    postWaterHarvestedCount: postWaterHarvested.harvestedCount,
    waterwheelActionCount: waterwheel.actionCount,
    waterwheelActions: waterwheel.actions,
    waterwheelReceivedCount: waterwheel.receivedCount,
    waterwheelNormalReceivedCount: waterwheel.normalReceivedCount,
    waterwheelVideoBaseReceivedCount: waterwheel.videoBaseReceivedCount,
    freeWaterActionCount: freeWater.actionCount,
    freeWaterActions: freeWater.actions,
    freeWaterReceivedCount: freeWater.receivedCount,
    waterDecision: cycleWaterDecision,
    waterRefillBlockedReason,
    waterRefillBlockedReasonText,
    specialOrderSubmittedCount: specialOrders.submittedCount,
    specialOrderSubmittedActions: specialOrders.submittedActions,
    ordinaryResidentOrderSubmittedCount: ordinaryResidentOrders.submittedCount,
    ordinaryResidentOrderSubmittedActions: ordinaryResidentOrders.submittedActions,
    ordinaryResidentOrderFailedActions: ordinaryResidentOrders.failedActions,
    palaceOrderSubmittedCount: palaceOrders.submittedCount,
    palaceOrderSubmittedActions: palaceOrders.submittedActions,
    mainTaskSubmittedCount: mainTasks.submittedCount,
    mainTaskSubmittedActions: mainTasks.submittedActions,
    dailyTaskReceivedCount: dailyTasks.receivedCount,
    dailyTaskBoxReceivedCount: dailyTasks.boxReceivedCount,
    dailyTaskReceivedActions: dailyTasks.receivedActions,
    dailyTaskBoxActions: dailyTasks.boxActions,
    dailyTaskFailedActions: dailyTasks.failedActions,
    benefitBoxReceivedCount: benefitBox.receivedCount,
    benefitBoxReceivedActions: benefitBox.receivedActions,
    benefitBoxFailedActions: benefitBox.failedActions,
    benefitBoxStatusText: benefitBox.benefitBoxStatus?.statusText ?? null,
    benefitBoxAvailableText: benefitBox.benefitBoxStatus?.availableText ?? null,
    levelRewardClaimedCount: levelReward.claimedCount,
    dailySignClaimedCount: dailySign.claimedCount,
    dailySignFailedCount: dailySign.failedCount,
    dailySignClaimedActions: dailySign.claimed,
    dailySignFailedActions: dailySign.failed,
    dailySignStatusText: dailySign.signStatus?.statusText ?? null,
    dailySignSignedToday: dailySign.signStatus?.signedToday ?? null,
    dailySignTotalSignDays: dailySign.signStatus?.totalSignDays ?? null,
    dailySignEntryGateUnlocked: dailySign.signStatus?.entryGate?.unlocked ?? null,
    dailySignEntryGateReason: dailySign.signStatus?.entryGate?.reason ?? null,
    levelRewardFailedCount: levelReward.failedCount,
    levelRewardClaimedActions: levelReward.claimedActions,
    levelRewardFailedActions: levelReward.failedActions,
    levelRewardStatusText: levelReward.levelRewardStatus?.statusText ?? null,
    levelRewardPendingCount: levelReward.levelRewardStatus?.pendingCount ?? 0,
    levelRewardSysProgressKnown: levelReward.levelRewardStatus?.sysProgressKnown ?? null,
    levelRewardRoadProgressKnown: levelReward.levelRewardStatus?.roadProgressKnown ?? null,
    levelRewardCurrentLevel: levelReward.levelRewardStatus?.currentLevel ?? null,
    collectionClaimedCount: collection.claimedCount,
    taskExtraClaimedCount: taskExtra.claimedCount,
    taskExtraFailedCount: taskExtra.failedCount,
    taskExtraWeekClaimedCount: taskExtra.weekClaimedCount,
    taskExtraBoxClaimedCount: taskExtra.boxClaimedCount,
    taskExtraClaimedActions: taskExtra.claimedActions,
    taskExtraFailedActions: taskExtra.failedActions,
    taskExtraStatusText: taskExtra.taskExtraStatus?.statusText ?? null,
    taskExtraPendingCount: taskExtra.taskExtraStatus?.pendingCount ?? 0,
    taskExtraWeekProgressKnown: taskExtra.taskExtraStatus?.weekProgressKnown ?? null,
    taskExtraWeekActivity: taskExtra.taskExtraStatus?.weekActivity ?? null,
    taskExtraBoxProgressKnown: taskExtra.taskExtraStatus?.boxProgressKnown ?? null,
    taskExtraBoxScore: taskExtra.taskExtraStatus?.boxScore ?? null,
    collectionFailedCount: collection.failedCount,
    collectionStatusText: collection.collectionStatus?.statusText ?? null,
    collectionPlanCount: collection.collectionStatus?.planCount ?? 0,
    collectionLedgerKnown: collection.collectionStatus?.ledgerKnown ?? null,
    mailClaimedCount: mailClaim.claimedCount,
    mailClaimedActions: mailClaim.claimedActions.map((action) => ({
      mailKey: action.mailKey,
      tmpId: action.tmpId,
      estimatedExperience: action.estimatedExperience,
      estimatedYuanbao: action.estimatedYuanbao,
    })),
    mailFailedActions: mailClaim.failedActions,
    mailDeferredCount: mailClaim.deferredActions.length,
    mailStatusText: mailClaim.mailStatus?.statusText ?? null,
    mailClaimableCount: mailClaim.mailStatus?.totals?.claimable ?? 0,
    mailExpiringSoonCount: mailClaim.mailStatus?.totals?.expiringSoonCount ?? 0,
    mailClaimableYuanbao: mailClaim.mailStatus?.totals?.claimableYuanbao ?? 0,
    mailClaimableExperience: mailClaim.mailStatus?.totals?.claimableExperience ?? 0,
    mailSkippedReasons: (mailClaim.mailStatus?.skipped || []).reduce((acc, entry) => {
      acc[entry.reason] = (acc[entry.reason] || 0) + 1;
      return acc;
    }, {}),
    mailConfigAvailable: mailClaim.mailStatus?.configAvailable ?? null,
    orderMilestoneReceivedCount: orderMilestones.receivedCount,
    orderMilestoneReceivedActions: orderMilestones.receivedActions,
    orderMilestoneFailedActions: orderMilestones.failedActions,
    orderMilestoneStatus: orderMilestones.orderMilestoneStatus,
    cyclicStoryActionCount: cyclicStory.actionCount,
    cyclicStorySubmittedCount: cyclicStory.submittedCount,
    cyclicStoryFailedCount: cyclicStory.failedCount,
    cyclicStoryActions: cyclicStory.actions,
    cyclicStoryFailedActions: cyclicStory.failedActions,
    cyclicNoteActionCount: cyclicNote.actionCount,
    cyclicNoteReceivedCount: cyclicNote.receivedCount,
    cyclicNoteFailedCount: cyclicNote.failedCount,
    cyclicNoteActions: cyclicNote.actions,
    cyclicNoteFailedActions: cyclicNote.failedActions,
    customerOrderActionCount: customerOrders.actionCount,
    customerOrderActions: customerOrders.actions,
    customerOrderFlowerCurrencyHistoryPath,
    fmlLandScanned: fmlLand.scanned,
    fmlLandActionCount: fmlLand.actionCount,
    fmlLandActions: fmlLand.actions,
    fmlLandHarvestedCount: fmlLand.harvestedCount,
    fmlLandFailedCount: fmlLand.failedCount,
    flowerRackActionCount: flowerRack.actionCount,
    flowerRackActions: flowerRack.actions,
    flowerRackGoldReceivedCount: flowerRack.receivedCount,
    flowerRackMakeActionCount: flowerRack.makeActionCount,
    flowerRackMadeCount: flowerRack.madeCount,
    flowerRackShelvedCount: flowerRack.shelvedCount,
    flowerRackFailedCount: flowerRack.failedCount,
    pearlActionCount: pearl.actionCount,
    pearlActions: pearl.actions,
    pearlReceivedCount: pearl.receivedCount,
    pearlHireCount: pearl.hireCount,
    pearlDailyFreeCount: pearl.dailyFreeCount,
    materialShopActionCount: materialShop.actionCount,
    materialShopActions: materialShop.actions,
    materialShopBoughtCount: materialShop.boughtCount,
    materialShopSpentGold: materialShop.spentGold,
    materialShopFailedCount: materialShop.failedCount,
    materialShopRefreshActions: materialShop.refreshActions,
    materialShopRefreshCount: materialShop.refreshCount,
    materialShopFreeRefreshCount: materialShop.freeRefreshCount,
    materialShopPaidRefreshCount: materialShop.paidRefreshCount,
    materialShopSpentYuanbao: materialShop.spentYuanbao,
    materialShopRefreshFailedCount: materialShop.refreshFailedCount,
    materialShopRefreshStopReason: materialShop.refreshStopReason,
    plantedCount: planted.plantedCount,
    wateredCount: watered.wateredCount,
    waterDropFlow: buildWaterDropFlow(
      waterDropBeforeWater,
      decorateWaterDropStatus(getWaterDropStatus(syncValue)),
      watered.wateredCount,
    ),
    plantedFlowerId: planted.flowerId || null,
    plantedFlowerBreakdown: planted.filledByFlower || [],
    plantFillRule: isImmediateFillPlantingEnabled() ? PLANT_FILL_SELECTION_RULE_TEXT : null,
    blockedPlantGroups,
    waterBlockedPlantGroups,
  }, automationState);
  ws.observeSync(syncValue, { cycle });
  accountScheduler?.observeAuthoritativeSnapshot?.(syncValue);
  return syncValue;
}

// 2026-12-09 优雅停止（docs/specs/2026-12-09-graceful-stop/）：
// 会话外层负责在途请求记录的「启动恢复 + 退出清理」：
//   - 启动时若发现上次「请求已发出、结果未知」的残留：归档 + 打 inflightRecovered 日志，绝不自动重发；
//   - 无论正常结束 / 用户停止 / 异常退出，都在 finally 清掉记录（只有崩溃/强杀才会把它留给下一次启动）。
async function main(options = {}) {
  try {
    // 阶段二点五 RQ-1：一次运行一条请求队列（全局一条，多账号共用）。
    // 所有业务模块都通过 requestSync 发请求，激活后自动过队列（调用点零改动）；
    // 默认零间隔、不限预算 ⇒ 不改变现有行为，策略只在这一处调。
    // RQ-3：两个旋钮走环境变量（默认 0 = 不改变现有行为）。
    const queuePolicy = resolveRequestQueuePolicy();
    const requestQueue = createRequestQueue({
      ...queuePolicy,
      send: (iface, args, meta) => (meta?.options?.raw === true ? requestSyncNowRaw : requestSyncNow)(
        meta?.ws,
        meta?.gsToken,
        iface,
        args,
        meta?.errorPrefix,
        meta?.options,
      ),
    });
    return await runWithRequestQueue(requestQueue, () => mainInternal(options));
  } finally {
    await clearInflightForSession(options);
  }
}

async function mainInternal(options = {}) {
  await throwIfAutomationStopped(options);
  assertAutoOnlyValueKnown();
  const pearlOnlyRoute = resolvePearlOnlyAutoLoop();
  const flowerRackOnlyRoute = resolveFlowerRackOnlyAutoLoop();
  const roadGrowOnlyRoute = resolveRoadGrowOnlyAutoLoop();
  const roadGrowScanRoute = resolveRoadGrowScanAutoLoop();
  const collectionScanRoute = resolveCollectionScanAutoLoop();
  const signScanRoute = resolveSignScanAutoLoop();
  const roadGrowBoxRoute = resolveRoadGrowBoxAutoLoop();
  const roadGrowBox60Route = resolveRoadGrowBox60AutoLoop();
  const roadGrowClaimRoute = resolveRoadGrowClaimAutoLoop();
  const monthFlowerScanRoute = resolveMonthFlowerScanAutoLoop();
  const monthFlowerBuyRoute = resolveMonthFlowerBuyAutoLoop();
  const flowerUpgradeOnlyRoute = resolveFlowerUpgradeOnlyAutoLoop();
  const benefitBoxOnlyRoute = resolveBenefitBoxOnlyAutoLoop();
  const dailyTaskOnlyRoute = resolveDailyTaskOnlyAutoLoop();
  const vipGiftOnlyRoute = resolveVipGiftOnlyAutoLoop();
  const signClaimOnlyRoute = resolveSignClaimOnlyAutoLoop();
  const pearlDailyFreeOnlyRoute = resolvePearlDailyFreeOnlyAutoLoop();
  if (flowerRackOnlyRoute.enabled) resolveFlowerRackOnlyStage(process.env);
  await recoverInflightOnStartup(options);
  const moduleHealth = options.moduleHealth || createAutomationModuleHealthRegistry();
  automationState.activeAutomationModuleHealth = moduleHealth;
  validateConfig();
  console.log(JSON.stringify({
    step: "schemas",
    count: Object.keys(schemas).length,
    hasISyncData: !!schemas["G.ISyncData"],
    gameJsPath: schemaGameJsPath,
  }));

  const auth = await runAtAutomationRequestBoundary(
    options,
    () => webgw(
      "com.alipay.gamecenterhome.common.facade.service.GameCenterPcGameFacade",
      "queryPcGameAuthInfo",
      "uprodhatchstation66500008",
      { appId: APP_ID },
    ),
  );
  const authCode = auth?.data?.authCode;
  if (!authCode) throw new Error(`No authCode: ${JSON.stringify(auth).slice(0, 300)}`);
  console.log(JSON.stringify({ step: "pcAuth", success: auth.success === true, authCodeLen: authCode.length }));

  const openData = JSON.stringify({
    query: {
      gameId: GAME_ID,
      chInfo: "pc_default",
      mBizScenario: "",
      mPageState: "",
      fullURL: "https://www.wanyiwan.top/game/xjskp",
      ref: "https://www.wanyiwan.top/game/xjskp",
    },
    scene: "other",
  });
  const systemInfo = JSON.stringify({
    model: "Windows PC",
    brand: "",
    platform: "windows",
    system: "Windows 10",
    screenHeight: 1280,
    screenWidth: 2048,
    language: "zh-CN",
  });
  const pack = await runAtAutomationRequestBoundary(
    options,
    () => postJson(`https://apizfbfast.babigame.cn/pack/init/packageName/${PACKAGE_NAME}`, {
      open_data: openData,
      system_info: systemInfo,
      version: "2.2.209",
      userParams: 1,
    }),
  );
  const packData = pack.data || pack;
  const packUuid = readPackUuid(pack);
  const up = typeof packData.userParams === "string" ? JSON.parse(packData.userParams) : packData.userParams;
  const loginPackageInfo = getLoginPackageInfo(up);
  console.log(JSON.stringify({
    step: "packInit",
    status: pack.status || packData.status || "ok",
    appVersion: up?.appVersion,
    manifestAppVersion: loginPackageInfo.manifestAppVersion,
    loginAppVersion: loginPackageInfo.appVersion,
    loginAppVersionSource: loginPackageInfo.appVersionSource,
    packageId: up?.packageId,
    loginPackageId: loginPackageInfo.packageId,
  }));

  const yxt = await runAtAutomationRequestBoundary(
    options,
    () => postForm("https://h5sdk.hnycgames.cn/Channel/login/yxtGame/wdhysj/yxtChannel/myxyx/yxtSubChannel/myxyx", {
      authCode,
      scene: "other",
    }),
  );
  if (yxt.errorCode !== 0) throw new Error(`YXT login failed: ${JSON.stringify(yxt).slice(0, 300)}`);
  const yd = yxt.data;
  console.log(JSON.stringify({ step: "yxtLogin", ok: true, yxtUserIdLen: String(yd.yxtUserId || "").length }));

  const gameLogin = await runAtAutomationRequestBoundary(
    options,
    () => postJson(`https://apizfbfast.babigame.cn/game/login/mdcl/c${MDCL}/mdgid/${MDGID}/env/prod`, {
      open_data: openData,
      system_info: systemInfo,
      yxtGame: yd.yxtGame,
      yxtChannel: yd.yxtChannel,
      yxtUserId: yd.yxtUserId,
      yxtLoginTime: yd.yxtLoginTime,
      yxtSign: yd.yxtSign,
      yxtChannelUserId: yd.yxtChannelUserId,
      lang: "zh",
      session1: createClientSession1(),
      ...(packUuid ? { uuid: packUuid } : {}),
    }),
  );
  const content = gameLogin?.data?.content;
  if (!content) throw new Error(`No game login content: ${JSON.stringify(gameLogin).slice(0, 300)}`);
  // 本次登录下发的游戏 token / open_id 在响应顶层 url 的查询串里，
  // 网关登录必须使用这一对，静态凭据里的 BABI_TOKEN 会过期。
  const loginToken = readLoginQueryParam(gameLogin, "token");
  const loginOpenId = readLoginQueryParam(gameLogin, "open_id");
  console.log(JSON.stringify({
    step: "gameLogin",
    status: gameLogin.status,
    code: gameLogin.code,
    contentLen: content.length,
    hasLoginToken: !!loginToken,
    hasLoginOpenId: !!loginOpenId,
  }));

  const now = Date.now();
  const gwLoginRaw = await runAtAutomationRequestBoundary(
    options,
    () => gwRequest("gw.index.login", {
      sdkId: 10000,
      chnId: MDCL,
      params: {
        token: loginToken || cfg.babiToken,
        open_id: loginOpenId || cfg.openId,
        content,
        zoneCode: loginPackageInfo.zoneCode,
        appVersion: loginPackageInfo.appVersion,
        packageId: loginPackageInfo.packageId,
        $ms: now,
      },
      msBeforeLogin: now - 1000,
      msAfterLogin: now,
      osType: 0,
      deviceId: "pc-web",
      isSimulator: 0,
    }),
  );
  const gwLogin = washResponse(gwLoginRaw).value;
  const gwToken = gwLogin?.$other?.token;
  if (!gwToken) throw new Error(`No GW token: ${JSON.stringify(gwLoginRaw).slice(0, 500)}`);
  const serverIdx = resolveGatewayServerIndex(gwLogin);
  console.log(JSON.stringify({ step: "gwLogin", accId: gwLogin?.acc?.id, lastGsIdx: gwLogin?.acc?.lastGsIdx, serverIdx, gwTokenLen: gwToken.length }));

  const gsListRaw = await runAtAutomationRequestBoundary(
    options,
    () => gwRequest(
      "gw.index.getGsInfoList",
      { aid: gwLogin.acc.id, idx: serverIdx, chnId: MDCL },
      gwToken,
    ),
  );
  const gsSync = washResponse(gsListRaw).value;
  const gsInfo = (gsSync?.$gsTot?.gsInfoList || [])
    .map((item) => ({ ...item, idx: item.idx || serverIdx || DEFAULT_SERVER_IDX }))
    .find((item) => Number(item.idx) === Number(serverIdx));
  if (!gsInfo) throw new Error(`No GS info for ${serverIdx}: ${JSON.stringify(gsSync?.$gsTot || {}).slice(0, 1000)}`);
  console.log(JSON.stringify({ step: "gsInfo", idx: gsInfo.idx, host: gsInfo.host, port_ssl: gsInfo.port_ssl, status: gsInfo.status }));

  const gsLoginArg = {
    aid: gwLogin.acc.id,
    gsIdx: serverIdx,
    token: gwToken,
    osType: 0,
    isNative: false,
    deviceId: "pc-web",
    isSimulator: 0,
    deviceInfo: {
      osType: "Windows",
      deviceId: "pc-web",
      isEmulator: 0,
      osVersion: "Windows 10",
      brand: "",
      model: "Windows PC",
      networkType: "4g",
      sysLanguage: "zh-CN",
      screenWidthPx: 2048,
      screenHeightPx: 1280,
      deviceType: "PC",
      appVersion: loginPackageInfo.appVersion,
    },
  };
  let { ws, gsToken, syncValue } = await openGameWsSession(
    gsInfo,
    gsLoginArg,
    null,
    options,
  );
  syncValue = { ...syncValue, $loginServerIdx: serverIdx };
  // AUTO_ONLY=sign-scan：只允许登录（gs.index.login）这一次同步；只读登录回包里的签到账本，
  // 生成白名单摘要并打印 JSON，不发任何业务请求，也不写状态。
  if (signScanRoute.enabled) {
    try {
      await runSignScanAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }
  // AUTO_ONLY=collection-scan：只允许登录（gs.index.login）这一次同步；只读登录回包里的
  // collectRwdTot 生成花艺三线只读扫描摘要并打印 JSON，不发任何业务/领取请求，也不写状态。
  if (collectionScanRoute.enabled) {
    try {
      await runCollectionScanAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }
  // AUTO_ONLY=roadgrow：最小单次探针只允许登录（gs.index.login）这一次业务同步；
  // 在 lazySync / 土地刷新 / 经验布防 / 状态文档写入之前结束，不进入常规整轮。
  if (roadGrowOnlyRoute.enabled) {
    try {
      await runRoadGrowOnlyAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }
  // AUTO_ONLY=roadgrow-scan：同样只允许登录（gs.index.login）这一次业务同步；
  // 只读扫描并写 state.lastObservation，不调用任何领取/同步接口，结束立即关 WS 返回。
  if (roadGrowScanRoute.enabled) {
    try {
      await runRoadGrowScanAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }
  // AUTO_ONLY=roadgrow-box：同样只允许登录这一次业务同步；只读 score/gradeRecord，
  // 严格条件满足才发唯一一次 gs.roadGrow.recvBox {idx:1}；结束即关 WS 返回，不进入 lazySync。
  if (roadGrowBoxRoute.enabled) {
    try {
      await runRoadGrowBoxAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }
  // AUTO_ONLY=roadgrow-box60：同样只允许登录这一次业务同步；只读 score/gradeRecord，
  // 严格条件满足才发唯一一次 gs.roadGrow.recvBox {idx:2}；结束即关 WS 返回，不进入 lazySync。
  if (roadGrowBox60Route.enabled) {
    try {
      await runRoadGrowBox60AutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }
  // AUTO_ONLY=roadgrow-claim：同样只允许登录这一次业务同步；只用登录回包 progress/recvMap
  // 实时重算白名单候选，严格条件满足才发唯一一次 gs.roadGrow.recv {id}；结束即关 WS 返回。
  if (roadGrowClaimRoute.enabled) {
    try {
      await runRoadGrowClaimAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }
  // AUTO_ONLY=month-flower-scan：同样只允许登录这一次业务同步；只用登录回包生成白名单汇总，
  // 零业务请求（不调用 lazySync/土地刷新/心跳）；结束即关 WS 返回。
  if (monthFlowerScanRoute.enabled) {
    try {
      await runMonthFlowerScanAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }
  // AUTO_ONLY=month-flower-buy：同样只允许登录这一次业务同步；全条件满足才至多发一次
  // gs.monthFlower.buy {}（独立 pending→in-flight→confirmed 状态文件）；结束即关 WS 返回。
  if (monthFlowerBuyRoute.enabled) {
    try {
      await runMonthFlowerBuyAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }
  // AUTO_ONLY=flower-upgrade：同样只允许登录这一次业务同步；只用登录回包 syncValue 过闸门，
  // 仅 guard 明确 allow 才恰好发 1 次 gs.cultivate.upgrade {flowerId}；结束即关 WS 返回。
  if (flowerUpgradeOnlyRoute.enabled) {
    try {
      await runFlowerUpgradeOnlyAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }
  // 自动月花：只认刚拿到的新登录完整同步快照；包装器内部先看验证期显式开关。
  try {
    await runMonthFlowerAutoCycle({
      syncValue,
      snapshotFresh: true,
      statePath: resolveMonthFlowerStatePath({
        settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
        profileId: process.env.PROFILE_ID || null,
      }),
      profileId: process.env.PROFILE_ID || null,
      nowMs: Date.now(),
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      env: process.env,
    });
    await runVipActivationBridge({
      syncValue,
      snapshotFresh: true,
      nowMs: Date.now(),
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      profileId: process.env.PROFILE_ID || null,
      monthFlowerStatePath: resolveMonthFlowerStatePath({
        settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
        profileId: process.env.PROFILE_ID || null,
      }),
      boxStatePath: resolveRoadGrowBoxStatePath({
        settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
        profileId: process.env.PROFILE_ID || null,
      }),
      box60StatePath: resolveRoadGrowBox60StatePath({
        settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
        profileId: process.env.PROFILE_ID || null,
      }),
      env: process.env,
    });
  } catch (err) {
    if (isSessionExpiredError(err)) throw err;
    console.log(JSON.stringify({ step: "monthFlowerAuto", warn: "step-failed" }));
  }
  try {
    const lazyRaw = await rawRequest(ws, gsToken, "gs.usr.lazySync");
    const lazy = washResponse(lazyRaw);
    if (!lazy.errMsg && lazy.value) {
      syncValue = {
        ...mergeAuthoritativeWaterDropSync(syncValue, lazy.value, "lazySync", {
          rawSourcePrefix: "lazySync",
          mergedSourcePrefix: "merged",
        }),
        $loginServerIdx: serverIdx,
      };
    }
    debugLandRaw("lazySync", lazyRaw, lazy.value);
    console.log(JSON.stringify({ step: "lazySync", dsName: lazy.dsName, err: lazy.errMsg || null }));
  } catch (err) {
    console.log(JSON.stringify({ step: "lazySync", warn: err.message }));
  }

  try {
    const refreshRaw = await rawRequest(ws, gsToken, "gs.usrLand.refresh");
    const refresh = washResponse(refreshRaw);
    if (!refresh.errMsg && refresh.value) {
      syncValue = {
        ...mergeAuthoritativeWaterDropSync(syncValue, refresh.value, "usrLandRefresh", {
          rawSourcePrefix: "usrLandRefresh",
          mergedSourcePrefix: "merged",
        }),
        $loginServerIdx: serverIdx,
      };
    }
    debugLandRaw("usrLandRefresh", refreshRaw, refresh.value);
    console.log(JSON.stringify({ step: "usrLandRefresh", dsName: refresh.dsName, err: refresh.errMsg || null }));
  } catch (err) {
    if (isSessionExpiredError(err)) throw err;
    console.log(JSON.stringify({ step: "usrLandRefresh", warn: err.message }));
  }

  const startupExperienceLevelGuard = createAutomationExperienceLevelGuard(options);
  let initialAuthorityEligibleRearmRequestId = null;
  if (process.env.ACTION !== "orders-status") {
    const startupPendingRearmRequestId = startupExperienceLevelGuard
      ?.getPendingRearm?.()?.requestId ?? null;
    const startupRefresh = await refreshExperienceGuardSync(
      ws,
      gsToken,
      syncValue,
      "experienceGuardRefreshBeforeAction",
      process.env.ACTION || null,
      { returnEvidence: true },
    );
    syncValue = startupRefresh.syncValue;
    initialAuthorityEligibleRearmRequestId = startupPendingRearmRequestId;
  }

  syncValue = attachFlowerRackRecommendations(syncValue);
  ws = createAutomationAccountCommandGateway(ws, gsToken, syncValue, {
    ...options,
    experienceLevelGuard: startupExperienceLevelGuard,
    initialAuthorityEligibleRearmRequestId,
  });
  syncValue = ws.getSyncValue() || syncValue;

  if (process.env.ACTION !== "orders-status") {
    // 实测记账：启动首屏状态也带累计；同时检测停机期间 bag[1038]/[1001] 是否增加（只读本地比较）。
    const loopMeasurements = getOrCreateLoopMeasurementsRuntime(automationState, { nowMs: Date.now() });
    loopMeasurements.observe(syncValue, { cycle: null, source: "startup" });
    const readyContext = { step: "startupReady", cycle: "startup" };
    writeStatusDocuments(syncValue, readyContext, automationState);
    emitAutomationReady(syncValue, readyContext);
  }

  // AUTO_ONLY=flower-rack：启动并同步到可得状态后只跑一次受限花架动作；
  // 不进入 runGardenCycle，也不触碰任何其它模块。阶段/预算/计划不符在发送前抛出。
  if (flowerRackOnlyRoute.enabled) {
    try {
      await runFlowerRackOnlyAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }

  // AUTO_ONLY=benefit-box：启动并同步到可得状态后只允许至多 1 次 gs.benefitBox.draw；
  // 成功后只允许 1 次配对 gs.usr.lazySync 核验；不进入 runGardenCycle，也不触碰任何其它模块。
  if (benefitBoxOnlyRoute.enabled) {
    try {
      await runBenefitBoxOnlyAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }

  // AUTO_ONLY=daily-task：启动并同步到可得状态后只允许至多 1 次 gs.taskDly.recv {id}；
  // 成功后只允许 1 次配对 gs.usr.lazySync 核验；不进入 runGardenCycle，也不触碰其它模块。
  if (dailyTaskOnlyRoute.enabled) {
    try {
      await runDailyTaskOnlyAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }

  // AUTO_ONLY=sign-claim：启动并同步到可得状态后只允许至多 1 次 gs.sign.sign {patchDay:null}，
  // 成功后至多 1 次配对 gs.usr.lazySync 核验；独立状态文件两阶段落盘，不进入 runGardenCycle。
  if (signClaimOnlyRoute.enabled) {
    try {
      await runSignClaimOnlyAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }

  // AUTO_ONLY=vip-gift：启动并同步到可得状态后，只可能发 1 次 gs.rchgCard.recv {type:1}；
  // 无 bag.use/配对同步，确认仅看合并回包后的 giftClaimedToday，非 confirmed 留 unknown 同日阻断。
  if (vipGiftOnlyRoute.enabled) {
    try {
      await runVipGiftOnlyAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }

  // AUTO_ONLY=pearl：启动并同步到可得状态后只跑一次现有珍珠线；
  // 不进入 ensureMailList / runGardenCycle / 常规循环。任何异常直接抛出，绝不退回整轮。
  if (pearlOnlyRoute.enabled) {
    try {
      await runPearlOnlyAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }

  // AUTO_ONLY=pearl-daily-free：只允许启动同步后一次 gs.pearl.recvDailyFree {} 与
  // 一次配对 gs.usr.lazySync 核验；不进入旧珍珠线、常规整轮或任何其它模块。
  if (pearlDailyFreeOnlyRoute.enabled) {
    try {
      await runPearlDailyFreeOnlyAutoLoop(ws, gsToken, syncValue, options);
    } finally {
      ws.close();
    }
    return;
  }

  if (process.env.ACTION === "orders-status") {
    await runOrdersStatusCommand(ws, gsToken, syncValue, options, automationState);
    return;
  }

  if (["auto-loop", "loop", "watch"].includes(process.env.ACTION)) {
    const intervalConfig = getLoopIntervalConfig(process.env);
    const maxCycles = Math.max(0, Number(process.env.MAX_CYCLES || 0));
    const teamOrderRuntime = createTeamOrderSessionRuntime(syncValue, options);
    const accountData = syncValue?.$usrTot?.data || syncValue?.$usrTot?.usr || {};
    const accountScheduler = options.accountScheduler || createAccountScheduler({
      accountId: process.env.PROFILE_ID || accountData.id || accountData.uid || null,
      nowFn: options.schedulerNowFn || Date.now,
    });
    const customerOrderScheduler = options.customerOrderScheduler || createCustomerOrderScheduler({
      nowFn: options.schedulerNowFn || Date.now,
      retryIntervalMs: getCustomerOrderGenerationDuringWaitRetryIntervalMs(),
      healthCheckIntervalMs: CUSTOMER_ORDER_HEALTH_CHECK_INTERVAL_MS,
    });
    const specialOrderRefreshState = createSpecialOrderRefreshState();
    let cycle = 0;
    console.log(JSON.stringify({ step: "loopIntervalConfig", ...intervalConfig }));
    try {
      while (!maxCycles || cycle < maxCycles) {
        cycle++;
        // RQ-3：每轮开始清零单轮发送计数/预算（否则跨轮累计）；策略本身默认 0 不改行为。
        getActiveRequestQueue()?.beginCycle();
        let retryAfterReconnect = false;
        try {
          // 邮件列表不在登录同步包里：每轮开始前补拉一次（10 分钟最多一次）。
          // 放在周期外，runGardenCycle 本身不多发请求；拉到 mailTot 后周期内只读账本。
          syncValue = await ensureMailList(ws, gsToken, syncValue, cycle, {}, automationState);
          syncValue = await runGardenCycle(ws, gsToken, syncValue, cycle, {
            teamOrderRuntime,
            accountScheduler,
            customerOrderScheduler,
            specialOrderRefreshState,
          });
        } catch (err) {
          console.log(JSON.stringify({ step: "cycleError", cycle, message: err.message }));
          if (isUserStoppedError(err)) {
            await finalizeUserStopped(syncValue, teamOrderRuntime, { cycle });
            return;
          }
          const summary = {
            ...(isSessionExpiredError(err) || isExperienceGuardError(err)
              ? buildAutomationStoppedSummary(err, { cycle, step: "cycleError" })
              : {
                  loopError: err.message,
                  loopErrorAt: formatDateTime(new Date()),
                }),
            customerOrderScheduler: customerOrderScheduler.snapshot(),
          };
          writeStatusDocuments(syncValue, {
            step: "cycleError",
            cycle,
            summary,
          }, automationState);
          if (isSessionExpiredError(err) || isExperienceGuardError(err)) throw err;
          if (isWsRequestTimeoutError(err)) {
            retryAfterReconnect = true;
            const reopened = await reopenGameWsSessionWithRetry({
              ...options,
              ws,
              gsInfo,
              gsLoginArg,
              syncValue,
              cycle,
              reason: err.message,
            });
            const reopenedSyncValue = {
              ...reopened.syncValue,
              $flowerRackRecommendations: syncValue.$flowerRackRecommendations,
            };
            await ws.replaceTransport(reopened.ws, {
              token: reopened.gsToken,
              syncValue: reopenedSyncValue,
              context: { cycle },
            });
            gsToken = reopened.gsToken;
            syncValue = reopenedSyncValue;
          }
        }
        if (maxCycles && cycle >= maxCycles) break;
        if (retryAfterReconnect) {
          console.log(JSON.stringify({ step: "loopReconnectRetry", cycle, seconds: 0 }));
          continue;
        }
        const sleepSeconds = getLoopSleepSeconds(process.env);
        console.log(JSON.stringify({ step: "loopSleep", cycle, seconds: sleepSeconds, intervalMode: intervalConfig.mode }));
        try {
          syncValue = await waitWithOnlineHeartTick(ws, gsToken, syncValue, sleepSeconds * 1000, {
            ...options,
            cycle,
            accountScheduler,
            customerOrderScheduler,
          });
        } catch (err) {
          console.log(JSON.stringify({ step: "loopWaitError", cycle, message: err.message }));
          if (isUserStoppedError(err)) {
            await finalizeUserStopped(syncValue, teamOrderRuntime, { cycle });
            return;
          }
          const summary = {
            ...(isSessionExpiredError(err) || isExperienceGuardError(err)
              ? buildAutomationStoppedSummary(err, { cycle, step: "loopWaitError" })
              : {
                  loopError: err.message,
                  loopErrorAt: formatDateTime(new Date()),
                }),
            customerOrderScheduler: customerOrderScheduler.snapshot(),
          };
          writeStatusDocuments(syncValue, {
            step: "loopWaitError",
            cycle,
            summary,
          }, automationState);
          if (isSessionExpiredError(err) || isExperienceGuardError(err)) throw err;
          if (!isWsRequestTimeoutError(err)) throw err;
          const reopened = await reopenGameWsSessionWithRetry({
            ...options,
            ws,
            gsInfo,
            gsLoginArg,
            syncValue,
            cycle,
            reason: err.message,
          });
          const reopenedSyncValue = {
            ...reopened.syncValue,
            $flowerRackRecommendations: syncValue.$flowerRackRecommendations,
          };
          await ws.replaceTransport(reopened.ws, {
            token: reopened.gsToken,
            syncValue: reopenedSyncValue,
            context: { cycle },
          });
          gsToken = reopened.gsToken;
          syncValue = reopenedSyncValue;
          console.log(JSON.stringify({ step: "loopReconnectRetry", cycle, seconds: 0 }));
        }
      }
      await teamOrderRuntime.flush();
      await waitForAutomationDelay(100, options);
    } catch (err) {
      if (!isUserStoppedError(err)) throw err;
      await finalizeUserStopped(syncValue, teamOrderRuntime, { cycle });
    } finally {
      ws.close();
    }
    return;
  }

  let land = summarizeLand(syncValue);
  let candidates = summarizePlantCandidates(syncValue);
  let recommendation = {
    harvestLandIds: land.mature.map((item) => item.landId),
    emptyLandIds: land.empty,
    plantFlower: candidates[0] || null,
    candidateTop5: candidates.slice(0, 5),
  };

  if (process.env.ACTION === "plant-one") {
    const plantResult = await runPlantOneCommand(ws, gsToken, syncValue, { land, candidates, recommendation }, options);
    syncValue = plantResult.syncValue;
    land = plantResult.land;
    recommendation = plantResult.recommendation;
  }

  if (process.env.ACTION === "plant-empty" || process.env.ACTION === "plant-all-empty") {
    const plantResult = await runPlantEmptyCommand(ws, gsToken, syncValue, { land, candidates, recommendation }, options);
    syncValue = plantResult.syncValue;
    land = plantResult.land;
    recommendation = plantResult.recommendation;
  }

  if (process.env.SUMMARY_ONLY === "1") {
    writeStatusDocuments(syncValue, { step: "summary", cycle: process.env.ACTION || "once" }, automationState);
    console.log(JSON.stringify({
      step: "summary",
      land: {
        total: land.total,
        emptyCount: land.empty.length,
        growingCount: land.growing.length,
        matureCount: land.mature.length,
      },
      recommendation: {
        harvestLandIds: recommendation.harvestLandIds,
        emptyLandIds: recommendation.emptyLandIds,
        plantFlower: recommendation.plantFlower,
        candidateTop5: recommendation.candidateTop5,
      },
    }, null, 2));
  } else {
    writeStatusDocuments(syncValue, { step: "dryRun", cycle: process.env.ACTION || "once" }, automationState);
    console.log(JSON.stringify({ step: "dryRun", land, recommendation }, null, 2));
  }
    await waitForAutomationDelay(100, options);
  ws.close();
}

export {
  // 已搬进 ./customer-order-state.mjs，保留原导出名做兼容（work/inspect-garden-cycle.runtime-setting-resolvers.test.mjs 直接从 dryrun import 它）。
  getCustomerOrderFlowerCurrencyRewardReleaseSetting,
  // 已搬进 ./garden-land-plant-line.mjs，保留原导出名做兼容（work/time-authority-resource-actions.test.mjs 直接从 dryrun import 它）。
  getNearMatureLandRows,
  // 已搬进 ./garden-plant-context.mjs，保留原导出名做兼容（work/plant-fill-plan.test.mjs 直接从 dryrun import 它）。
  planImmediatePlantFill,
  // 已搬进 ./garden-action-time.mjs；这里保留原导出名做兼容（历史上它是 dryrun 唯一公开的时钟函数）。
  getResourceActionNowMs,
  SESSION_EXPIRED_EXIT_CODE,
  EXPERIENCE_GUARD_EXIT_CODE,
  buildAutomationStoppedSummary,
  classifyAutomationError,
  isSessionExpiredPayload,
  readPackageAppVersionFromManifest,
  getLoginPackageInfo,
  resolveGatewayServerIndex,
  buildTeamOrderRunnerContext,
  getOrdinaryResidentPreflightActions,
  getCyclicNoteOrdinaryResidentAutoSubmitSetting,
  resolveOrdinaryResidentSingleSampleValidation,
  assertAutoOnlyValueKnown,
  resolvePearlOnlyAutoLoop,
  resolveFlowerRackOnlyAutoLoop,
  resolveRoadGrowOnlyAutoLoop,
  resolveRoadGrowScanAutoLoop,
  resolveCollectionScanAutoLoop,
  resolveSignScanAutoLoop,
  resolveRoadGrowBoxAutoLoop,
  resolveVipGiftOnlyAutoLoop,
  resolveSignClaimOnlyAutoLoop,
  resolveRoadGrowClaimAutoLoop,
  resolveFlowerRackOnlyStage,
  assertFlowerRackOnlyPlan,
  assertRegularGardenCycleAllowed,
  isExperienceRewardIface,
  createAutomationAccountCommandGateway,
  createExperienceGuardedWs,
  mergeAccountGatewaySync,
  requestResidentOrderAction,
  refreshSpecialOrders,
  refreshLazySync,
  refreshOnlineState,
  runGardenCycle,
  runPearlOnlyAutoLoop,
  runRoadGrowOnlyAutoLoop,
  runRoadGrowScanAutoLoop,
  runCollectionScanAutoLoop,
  runSignScanAutoLoop,
  runRoadGrowBoxAutoLoop,
  runRoadGrowBox60AutoLoop,
  runRoadGrowClaimAutoLoop,
  runMonthFlowerScanAutoLoop,
  runMonthFlowerBuyAutoLoop,
  runFlowerUpgradeOnlyAutoLoop,
  runFlowerRackOnlyAutoLoop,
  runBenefitBoxOnlyAutoLoop,
  runDailyTaskOnlyAutoLoop,
  runVipGiftOnlyAutoLoop,
  runSignClaimOnlyAutoLoop,
  runPearlDailyFreeOnlyAutoLoop,
  autoReceiveOrderMilestones,
  autoHandleCyclicNote,
  autoUpgradeFlowers,
  createTeamOrderSessionRuntime,
  finalizeUserStopped,
  openGameWsSession,
  refreshStatusSnapshot,
  reopenGameWsSessionWithRetry,
  main as runAutomationSession,
  waitWithOnlineHeartTick,
  summarizeAccountLevel,
  summarizeExperienceGuard,
  normalizeProfileSettings as normalizeProfileAutomationSettings,
  readVideoRewardAutomationSettings,
  getWaterwheelAutomationSetting,
  getCyclicStoryAutoSubmitSetting,
  getCyclicStoryOnlyHighestExperienceSetting,
  getMaterialShopMidnightRefreshOptions,
  getCustomerOrderGenerationStatus,
  getCustomerOrderNpcPlan,
  refreshCustomerOrders,
  writeStatusDocuments,
  clearStatusDocumentContextCache,
  writeStatusArtifacts,
  GameWs,
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  (async () => {
    assertGameDataSyncStartAllowed({
      runtimeDir: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "runtime"),
    });
    await main();
  })().catch((err) => {
    const classified = classifyAutomationError(err);
    console.error(JSON.stringify({
      step: "error",
      reason: classified.reason,
      category: classified.category,
      message: classified.message,
      rawMessage: classified.rawMessage,
      stack: err.stack?.split("\n").slice(0, 3),
    }, null, 2));
    process.exitCode = classified.exitCode;
  });
}
