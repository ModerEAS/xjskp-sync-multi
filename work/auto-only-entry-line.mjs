// AUTO_ONLY 一次性入口线（2026-12-26 自 inspect-garden-dryrun.mjs 整体搬出）
//
// 内容：17 个 AUTO_ONLY 一次性入口循环（Pearl / FlowerRack / BenefitBox / VipGift / DailyTask /
//   SignClaim / PearlDailyFree / RoadGrow / RoadGrowScan / CollectionScan / SignScan / RoadGrowBox /
//   RoadGrowBox60 / RoadGrowClaim / MonthFlowerScan / MonthFlowerBuy / FlowerUpgrade）。
//
// 搬迁规矩（纯搬迁 + 显式状态注入）：
// - 11 个无状态入口逐字搬出，函数体与主文件版本一字不差（只给函数声明加了 export）。
// - 6 个带状态的入口（Pearl / FlowerRack / BenefitBox / VipGift / DailyTask / PearlDailyFree）：
//   尾参加 state（字面名 state、无默认值），函数体除 automationState → state 外逐字不变；
//   调用时由主文件同名薄壳传入同一个 automationState 对象（状态实例只在主文件创建一次）。
// - 本模块不创建模块级可变状态、不新增/修改请求接口、不改判定/默认值/请求顺序。

import { throwIfAutomationStopped } from "./automation-errors.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import {
  resolveAchievementClaimAutoLoop,
  resolveAchievementScanAutoLoop,
  resolveBenefitBoxOnlyAutoLoop,
  resolveCollectionScanAutoLoop,
  resolveDailyTaskOnlyAutoLoop,
  resolveFlowerRackOnlyAutoLoop,
  resolveFlowerUpgradeOnlyAutoLoop,
  resolveMonthFlowerBuyAutoLoop,
  resolveMonthFlowerScanAutoLoop,
  resolvePearlDailyFreeOnlyAutoLoop,
  resolvePearlOnlyAutoLoop,
  resolveRoadGrowBox60AutoLoop,
  resolveRoadGrowBoxAutoLoop,
  resolveRoadGrowClaimAutoLoop,
  resolveRoadGrowOnlyAutoLoop,
  resolveRoadGrowScanAutoLoop,
  resolveSignClaimOnlyAutoLoop,
  resolveSignScanAutoLoop,
  resolveVipGiftOnlyAutoLoop,
} from "./automation-settings-readers.mjs";
import { resolveBenefitBoxOnlyStatePath, runBenefitBoxOnlyClaim } from "./benefit-box-only-gate.mjs";
import { runAchievementOnlyScan } from "./achievement-scan.mjs";
import { resolveAchievementClaimStatePath, runAchievementClaimOnly } from "./achievement-claim-gate.mjs";
import { runCollectionOnlyScan } from "./collection-scan.mjs";
import { resolveDailyTaskOnlyStatePath, runDailyTaskOnlyClaim } from "./daily-task-only-gate.mjs";
import {
  assertFlowerRackOnlyPlan,
  buildFlowerRackOnlyStatus,
  executeFlowerRackOnlyActions,
  resolveFlowerRackOnlyStage,
} from "./flower-rack-only-gate.mjs";
import { resolveFlowerUpgradeGuardStatePath } from "./flower-upgrade-guard-ledger.mjs";
import { runFlowerUpgradeOnly } from "./flower-upgrade-only-gate.mjs";
import { mergeAccountGatewaySync, requestSync } from "./game-protocol-gateway.mjs";
import { autoHandlePearl } from "./garden-pearl-line.mjs";
import { getOrCreateLoopMeasurementsRuntime } from "./loop-measurements-runtime.mjs";
import {
  resolveMonthFlowerStatePath,
  runMonthFlowerOnlyBuy,
  runMonthFlowerOnlyScan,
} from "./month-flower-gate.mjs";
import { resolvePearlDailyFreeStatePath, runPearlDailyFreeClaim } from "./pearl-daily-free-gate.mjs";
import { printSummary } from "./print-summary-line.mjs";
import { REQUEST_QUEUE_BUDGET_EXCEEDED, getActiveRequestQueue } from "./request-queue.mjs";
import { resolveRoadGrowBoxStatePath, runRoadGrowBoxOnlyClaim } from "./roadgrow-box-gate.mjs";
import { resolveRoadGrowBox60StatePath, runRoadGrowBox60OnlyClaim } from "./roadgrow-box60-gate.mjs";
import { resolveRoadGrowClaimStatePath, runRoadGrowClaimOnly } from "./roadgrow-claim-gate.mjs";
import { resolveRoadGrowOnlyStatePath, runRoadGrowOnlyProbe } from "./roadgrow-only-gate.mjs";
import { runRoadGrowOnlyScan } from "./roadgrow-scan.mjs";
import { runSignClaimOnly } from "./sign-claim-gate.mjs";
import { runSignOnlyScan } from "./sign-scan.mjs";
import { maybeVipTimingAction } from "./vip-timing-line.mjs";

// AUTO_ONLY=pearl 单功能隔离门：只允许在 once(auto-loop + MAX_CYCLES=1) 路径调用。
// 复用现有 autoHandlePearl（资格/保留数/设置判断原样保留）与 printSummary 状态摘要写回；
// 不进入 runGardenCycle，也不触碰再收货/补种/浇水/升级/订单/邮件列表/分享等模块。
// gate.stage=recv-only（AUTO_ONLY_PEARL_STAGE=recv-only）时只允许一次 recvOneKey，
// 由 autoHandlePearl 的专用分支在领取后立即返回，不进入推荐/查雇佣状态/雇佣/每日免费。
export async function runPearlOnlyAutoLoopWithState(ws, gsToken, syncValue, options = {}, state) {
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
  const loopMeasurements = getOrCreateLoopMeasurementsRuntime(state, { nowMs: Date.now() });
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
  }, state);
  return next;
}

// AUTO_ONLY=flower-rack 最小隔离门：只在 once(auto-loop + MAX_CYCLES=1) 路径调用。
// 复用现有 summarizeFlowerRackStatus / 账号设置只读 / 既有 3 个花架接口；
// 不进入 runGardenCycle，也不触碰收货、补种、浇水、升级、订单、邮件、分享、珍珠等模块。
export async function runFlowerRackOnlyAutoLoopWithState(ws, gsToken, syncValue, options = {}, state) {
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
  const loopMeasurements = getOrCreateLoopMeasurementsRuntime(state, { nowMs: Date.now() });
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
  }, state);
  return next;
}

// AUTO_ONLY=benefit-box 最小隔离门：只在启动同步到可得状态后、常规整轮之前路由。
// 只允许一次 gs.benefitBox.draw 与成功后一次配对 gs.usr.lazySync；不进入 runGardenCycle，
// 也不触碰任务/花架/珍珠/升级/订单/邮件/分享等其它模块。每轮最多 1 箱由 runBenefitBoxOnlyClaim 强制。
export async function runBenefitBoxOnlyAutoLoopWithState(ws, gsToken, syncValue, options = {}, state) {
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
  }, state);
  return result;
}

// AUTO_ONLY=vip-gift：启动并同步到可得状态后，只允许 maybeVipTimingAction({giftOnly:true})。
// 仅可能发 1 次 gs.rchgCard.recv {type:1}；绝不调用 planVipCardUse / gs.bag.use 或 runGardenCycle。
export async function runVipGiftOnlyAutoLoopWithState(ws, gsToken, syncValue, options = {}, state) {
  const gate = resolveVipGiftOnlyAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing vip-gift-only cycle: AUTO_ONLY=vip-gift once gate is not enabled",
    );
    error.code = "AUTO_ONLY_VIP_GIFT_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const outcome = await maybeVipTimingAction(ws, gsToken, syncValue, 1, state, { giftOnly: true });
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
  }, state);
  return outcome;
}

// AUTO_ONLY=daily-task 最小隔离门：只在启动并同步到可得状态后、常规整轮之前路由。
// 只允许 1 次 gs.taskDly.recv {id} 与成功后 1 次配对 gs.usr.lazySync 核验；
// 不进入 runGardenCycle，也不触碰 taskDly.enter / recvBox / 其它任务/宝箱模块。
export async function runDailyTaskOnlyAutoLoopWithState(ws, gsToken, syncValue, options = {}, state) {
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
  }, state);
  return result;
}

// AUTO_ONLY=sign-claim：启动并同步到可得状态后只允许至多 1 次 gs.sign.sign {patchDay:null}，
// 成功后至多 1 次配对 gs.usr.lazySync 核验；独立状态文件两阶段落盘，非 confirmed 阻断，
// 不进入 runGardenCycle，也不调用旧 sign-line / sign-claim 批量动作或任何补签/累计档。
export async function runSignClaimOnlyAutoLoop(ws, gsToken, syncValue, options = {}) {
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
export async function runPearlDailyFreeOnlyAutoLoopWithState(ws, gsToken, syncValue, options = {}, state) {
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
  }, state);
  return result;
}

// AUTO_ONLY=roadgrow 单次探针门：只在登录后、lazySync/土地刷新之前路由，
// 只读本次登录回包合并出的 syncValue.roadGrow.progress / recvMap。
// 不调用其它业务接口；只有可达且未领才会通过 runRoadGrowOnlyProbe 发唯一一次 recv。
export async function runRoadGrowOnlyAutoLoop(ws, gsToken, syncValue, options = {}) {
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
export async function runRoadGrowScanAutoLoop(ws, gsToken, syncValue, options = {}) {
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
export async function runCollectionScanAutoLoop(ws, gsToken, syncValue, options = {}) {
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
export async function runSignScanAutoLoop(ws, gsToken, syncValue, options = {}) {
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

// AUTO_ONLY=achievement-scan：只允许登录（gs.index.login）这一次同步；只读登录回包 taskTot.ach
// 成就资格摘要（progress/recvMap），零业务请求、不写状态；不领取、不猜已领 ID。
export async function runAchievementScanAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveAchievementScanAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing achievement-scan cycle: AUTO_ONLY=achievement-scan once gate is not enabled",
    );
    error.code = "AUTO_ONLY_ACHIEVEMENT_SCAN_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  return runAchievementOnlyScan({ syncValue });
}

// AUTO_ONLY=achievement-claim：只允许登录（gs.index.login）这一次同步；只用登录回包 taskTot.ach
// 与配置重新判定，12 个严格免费组白名单交集升序取第一个、至多 1 次 gs.taskAch.recv {id}；
// 独立 ledger 先 pending→in-flight，只有回包新账本明确 +1 才 confirmed，其它残留零请求阻断。
export async function runAchievementClaimAutoLoop(ws, gsToken, syncValue, options = {}) {
  const gate = resolveAchievementClaimAutoLoop();
  if (!gate.enabled) {
    const error = new Error(
      "Refusing achievement-claim cycle: AUTO_ONLY=achievement-claim once gate is not enabled",
    );
    error.code = "AUTO_ONLY_ACHIEVEMENT_CLAIM_GATE_REQUIRED";
    throw error;
  }
  await throwIfAutomationStopped(options);
  const statePath = resolveAchievementClaimStatePath({
    settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
    profileId: process.env.PROFILE_ID || null,
  });
  return runAchievementClaimOnly({
    syncValue,
    statePath,
    profileId: process.env.PROFILE_ID || null,
    request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
    nowMs: Date.now(),
  });
}

// AUTO_ONLY=roadgrow-box：只允许登录（gs.index.login）这一次业务同步，
// 只读 syncValue.roadGrow 的 score/gradeRecord 与配置门槛/奖励；
// 满足严格条件才通过 runRoadGrowBoxOnlyClaim 发唯一一次 gs.roadGrow.recvBox {idx:1}。
export async function runRoadGrowBoxAutoLoop(ws, gsToken, syncValue, options = {}) {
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
export async function runRoadGrowBox60AutoLoop(ws, gsToken, syncValue, options = {}) {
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
export async function runRoadGrowClaimAutoLoop(ws, gsToken, syncValue, options = {}) {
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
export async function runMonthFlowerScanAutoLoop(ws, gsToken, syncValue, options = {}) {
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
export async function runMonthFlowerBuyAutoLoop(ws, gsToken, syncValue, options = {}) {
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

// AUTO_ONLY=flower-upgrade：在初始 lazySync/土地刷新之前路由；守卫判定只用本次登录回包 syncValue，
// 只有明确 allow 才通过 requestSync 恰好发 1 次 gs.cultivate.upgrade {flowerId}；仅无 errMsg 成功壳后
// 经注入 readback 至多再发 1 次只读 gs.usr.lazySync 取权威 after（总业务 ≤2，不重试；拒绝/异常不读回，
// 无证据/回读失败保持 unknown）。结束立即关 WS 返回，不进入常规整轮。
export async function runFlowerUpgradeOnlyAutoLoop(ws, gsToken, syncValue, options = {}) {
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
    readback: () => refreshLazySync(ws, gsToken, syncValue, "flowerUpgradeOnlyReadback", {
      log: false,
      returnDetails: true,
    }),
    nowMs: Date.now(),
    env: process.env,
  });
}
