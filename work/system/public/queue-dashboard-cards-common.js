// 队列看板「常用」页卡片：水车、普通居民订单、顾客订单、主线任务、丝绸建材与经验保护卡片各自的 build / patch。
// 卡片清单（顺序、标题、尺寸）在 queue-card-registry.js。
import {
  setAttributeIfChanged,
  setBooleanPropertyIfChanged,
  setTextIfChanged,
} from "./dom-patch.js";
import {
  createCardShell,
  createGenericCard,
  patchDraftValue,
  patchGenericCard,
  patchPending,
  patchQueueState,
} from "./queue-dashboard-card-base.js";
import {
  createExperienceGuardCard,
  patchExperienceGuardCard,
} from "./queue-dashboard-card-experience-guard.js";
import {
  createLevelRewardCard,
  createMailClaimCard,
  createVideoRewardCard,
  createYzCallCard,
  patchLevelRewardCard,
  patchMailClaimCard,
  patchYzCallCard,
  patchVideoRewardCard,
} from "./queue-dashboard-cards-reward.js";
import {
  createControl,
  createElement,
  createMetrics,
  createTextLeaf,
  findField,
  metric,
  pairMetric,
  patchMetric,
  prefixedMetric,
  videoMetric,
  wrappedMetric,
} from "./queue-dashboard-dom.js";

function createSatinMaterialCard(document, card) {
  const record = createGenericCard(document, card, [
    metric("丝绸", "satin-value"),
    metric("建材", "material-value"),
    pairMetric("丝绸完成", "satin-completed", "satin-limit"),
    metric("丝绸状态", "satin-cooldown"),
    metric("丝绸缺货", "satin-missing"),
    pairMetric("建材完成", "material-completed", "material-limit"),
    metric("建材状态", "material-cooldown"),
    metric("建材缺货", "material-missing"),
  ]);
  record.metrics.root.classList.add("satin-material-metrics");
  return record;
}

function patchSatinMaterialCard(record, view) {
  patchGenericCard(record, view);
  for (const [field, value] of [
    ["satin-value", view.satin],
    ["material-value", view.material],
    ["satin-completed", view.satinCompleted],
    ["satin-limit", view.satinLimit],
    ["satin-cooldown", view.satinCooldown],
    ["satin-missing", view.satinMissing],
    ["material-completed", view.materialCompleted],
    ["material-limit", view.materialLimit],
    ["material-cooldown", view.materialCooldown],
    ["material-missing", view.materialMissing],
  ]) patchMetric(record.metrics, field, value);
}

// 「看视频奖励」6 个开关（水车视频奖励单独放在水车卡片里）。
// 每个开关都配一行中文小字说明「每日次数 + 奖励」，用户不需要知道内部 env 名。
// 2026-12-08 用户决定：7 项默认全部开启，控制台逐项关闭。卡片上的 rule 会写明风险
// （绕过广告直发，账号可能被风控），关闭后下一轮自动化循环生效。

function createWaterwheelCard(document, card) {
  const record = createCardShell(document, card, { pending: true, status: true, rule: true });
  const bucketReceiveLabel = createElement(document, "label", ["queue-switch"]);
  setAttributeIfChanged(bucketReceiveLabel, "for", "waterwheelBucketReceiveToggle");
  const bucketReceiveToggle = createControl(
    document,
    "input",
    "waterwheelBucketReceiveToggle",
    { type: "checkbox" },
  );
  const bucketReceiveEnabledText = createTextLeaf(
    document,
    "b",
    "",
    "waterwheel-bucket-receive-enabled",
  );
  bucketReceiveLabel.append(
    bucketReceiveToggle,
    createTextLeaf(document, "span", "领取水车水桶"),
    bucketReceiveEnabledText,
  );

  const videoBucketSkipLabel = createElement(
    document,
    "label",
    ["queue-switch", "waterwheel-video-bucket-skip-switch"],
  );
  setAttributeIfChanged(videoBucketSkipLabel, "for", "waterwheelVideoBucketSkipToggle");
  const videoBucketSkipToggle = createControl(
    document,
    "input",
    "waterwheelVideoBucketSkipToggle",
    { type: "checkbox" },
  );
  const videoBucketSkipText = createElement(document, "span");
  const videoBucketSkipDescription = createTextLeaf(
    document,
    "small",
    "跳过视频观看，领取当前桶基础 3–7 水滴；不是丢弃该桶",
    "waterwheel-video-bucket-skip-description",
  );
  videoBucketSkipText.append(
    createTextLeaf(document, "strong", "跳过视频桶"),
    videoBucketSkipDescription,
  );
  videoBucketSkipLabel.append(videoBucketSkipToggle, videoBucketSkipText);

  // 水车视频奖励（水滴×30，每日 6 次）：与「跳过视频桶」是两件事——
  // 「跳过视频桶」决定视频桶要不要保留，「领取水车视频奖励」决定要不要把该桶的视频奖励领掉。
  const videoRewardLabel = createElement(
    document,
    "label",
    ["queue-switch", "waterwheel-video-reward-switch"],
  );
  setAttributeIfChanged(videoRewardLabel, "for", "waterwheelVideoRewardToggle");
  const videoRewardToggle = createControl(
    document,
    "input",
    "waterwheelVideoRewardToggle",
    { type: "checkbox" },
  );
  const videoRewardText = createElement(document, "span");
  const videoRewardDescription = createTextLeaf(
    document,
    "small",
    "每日 6 次，水滴 ×30；默认开启，可在此关闭",
    "waterwheel-video-reward-description",
  );
  videoRewardText.append(
    createTextLeaf(document, "strong", "领取水车视频奖励"),
    videoRewardDescription,
  );
  videoRewardLabel.append(videoRewardToggle, videoRewardText);

  const metrics = createMetrics(document, [
    metric("水滴", "waterwheel-water-drop"),
    metric("下一滴", "waterwheel-next-drop"),
    pairMetric("已储存水桶", "waterwheel-bucket-current", "waterwheel-bucket-max"),
    pairMetric("今日已领取", "waterwheel-claimed-today", "waterwheel-daily-max"),
    metric("今日剩余", "waterwheel-daily-remaining"),
    metric("下一桶生成", "waterwheel-next-generation"),
    videoMetric("下一桶", "waterwheel-next-bucket", "waterwheel-next-video"),
  ]);
  record.body.append(
    bucketReceiveLabel,
    videoBucketSkipLabel,
    videoRewardLabel,
    metrics.root,
  );
  return {
    ...record,
    bucketReceiveLabel,
    bucketReceiveToggle,
    bucketReceiveEnabledText,
    videoBucketSkipLabel,
    videoBucketSkipToggle,
    videoBucketSkipDescription,
    videoRewardLabel,
    videoRewardToggle,
    videoRewardDescription,
    metrics,
  };
}

function patchWaterwheelCard(record, view) {
  patchGenericCard(record, view);
  setBooleanPropertyIfChanged(record.bucketReceiveToggle, "checked", view.bucketReceiveEnabled);
  setBooleanPropertyIfChanged(record.bucketReceiveToggle, "disabled", view.bucketReceiveDisabled);
  setTextIfChanged(record.bucketReceiveEnabledText, view.bucketReceiveEnabledText);
  setBooleanPropertyIfChanged(record.videoBucketSkipToggle, "checked", view.videoBucketSkipEnabled);
  setBooleanPropertyIfChanged(record.videoBucketSkipToggle, "disabled", view.videoBucketSkipDisabled);
  setBooleanPropertyIfChanged(record.videoRewardToggle, "checked", view.videoRewardEnabled);
  setBooleanPropertyIfChanged(record.videoRewardToggle, "disabled", view.videoRewardDisabled);
  patchMetric(record.metrics, "waterwheel-water-drop", view.waterDrop);
  patchMetric(record.metrics, "waterwheel-next-drop", view.nextDrop);
  patchMetric(record.metrics, "waterwheel-bucket-current", view.bucketCurrent);
  patchMetric(record.metrics, "waterwheel-bucket-max", view.bucketMax);
  patchMetric(record.metrics, "waterwheel-claimed-today", view.claimedToday);
  patchMetric(record.metrics, "waterwheel-daily-max", view.dailyMax);
  patchMetric(record.metrics, "waterwheel-daily-remaining", view.dailyRemaining);
  patchMetric(record.metrics, "waterwheel-next-generation", view.nextGeneration);
  patchMetric(record.metrics, "waterwheel-next-bucket", view.nextBucket);
  patchMetric(record.metrics, "waterwheel-next-video", "视频");
  setBooleanPropertyIfChanged(
    record.metrics.get("waterwheel-next-video"),
    "hidden",
    !view.nextBucketVideo,
  );
}

function createOrdinaryCard(document, card) {
  const record = createCardShell(document, card);
  const control = createElement(document, "label", ["queue-switch"]);
  setAttributeIfChanged(control, "for", "ordinaryAutoSubmitToggle");
  const input = createControl(document, "input", "ordinaryAutoSubmitToggle", { type: "checkbox" });
  const label = createTextLeaf(document, "span", "自动提交普通居民订单");
  const enabledText = createTextLeaf(document, "b", "", "ordinary-enabled");
  control.append(input, label, enabledText);
  const dailyTargetLabel = createElement(document, "label", ["queue-switch"]);
  setAttributeIfChanged(dailyTargetLabel, "for", "residentOrderDailyTargetInput");
  const dailyTargetInput = createControl(document, "input", "residentOrderDailyTargetInput", {
    type: "number",
    min: "0",
    max: "1000",
    step: "1",
  });
  dailyTargetLabel.append(
    createTextLeaf(document, "span", "每日完成上限"),
    dailyTargetInput,
    createTextLeaf(document, "b", "填 0 表示不限制，默认 200 单"),
  );
  const metrics = createMetrics(document, [
    metric("今日完成", "ordinary-completed"),
    pairMetric("可完成", "ordinary-ready", "ordinary-total"),
    metric("放行原因", "ordinary-gate"),
  ]);
  const slotsHost = createElement(document, "div");
  slotsHost.id = "ordinaryResidentSlotsHost";
  record.body.append(control, dailyTargetLabel, metrics.root, slotsHost);
  return { ...record, input, enabledText, metrics, slotsHost, dailyTargetInput };
}

function patchOrdinaryCard(record, view, document, options) {
  patchQueueState(record.root, view.state);
  setBooleanPropertyIfChanged(record.input, "checked", view.enabled);
  setBooleanPropertyIfChanged(record.input, "disabled", view.disabled);
  setTextIfChanged(record.enabledText, view.enabledText);
  patchDraftValue(document, record.dailyTargetInput, view.dailyTarget, options);
  setBooleanPropertyIfChanged(
    record.dailyTargetInput,
    "disabled",
    view.dailyTargetDisabled ?? view.disabled,
  );
  patchMetric(record.metrics, "ordinary-completed", view.completed);
  patchMetric(record.metrics, "ordinary-ready", view.ready);
  patchMetric(record.metrics, "ordinary-total", view.total);
  patchMetric(record.metrics, "ordinary-gate", view.gateReason);
}

function createCustomerOrderCard(document, card) {
  const record = createCardShell(document, card, { pending: true, status: true, rule: true });
  const metrics = createMetrics(document, [
    pairMetric("今日完成", "customer-order-daily-completed", "customer-order-daily-limit"),
  ]);
  metrics.root.classList.add("customer-order-daily-metrics");
  const releasePanel = createElement(document, "div", ["customer-order-reward-switches"]);
  releasePanel.append(createTextLeaf(document, "strong", "花坊币收益放行"));
  const controls = {};
  for (const reward of [1, 2, 3]) {
    const id = `customerOrderReward${reward}Toggle`;
    const label = createElement(document, "label", ["queue-switch"]);
    setAttributeIfChanged(label, "for", id);
    const input = createControl(document, "input", id, { type: "checkbox" });
    label.append(input, createTextLeaf(document, "span", `收益 ${reward}`));
    releasePanel.append(label);
    controls[reward] = { label, input };
  }
  const releaseSummary = createTextLeaf(document, "small", "", "customer-order-release-summary");
  const settingsStatus = createTextLeaf(document, "small", "", "customer-order-settings-status");
  // 「未知收益跳过 N 单」：数据来自后端已算好的 flowerCurrencySelection.unknownRewardOrderCount，
  // 只做展示（0 时隐藏），不参与任何提交/拒绝判定。
  const unknownRewardSkip = createTextLeaf(
    document,
    "small",
    "",
    "customer-order-unknown-reward-skip",
  );
  unknownRewardSkip.hidden = true;
  record.body.append(
    metrics.root,
    releasePanel,
    releaseSummary,
    settingsStatus,
    unknownRewardSkip,
  );
  return { ...record, metrics, releasePanel, controls, releaseSummary, settingsStatus, unknownRewardSkip };
}

function patchCustomerOrderCard(record, view) {
  patchQueueState(record.root, view.state);
  patchPending(record, view.hasData, view.pending);
  patchMetric(record.metrics, "customer-order-daily-completed", view.dailyCompleted);
  patchMetric(record.metrics, "customer-order-daily-limit", view.dailyLimit);
  for (const reward of [1, 2, 3]) {
    const control = record.controls[reward];
    const enabled = view[`reward${reward}`] ?? view[`reward${reward}Enabled`];
    setBooleanPropertyIfChanged(control.input, "checked", enabled === true);
    setBooleanPropertyIfChanged(control.input, "disabled", view.rewardControlsDisabled === true);
    setAttributeIfChanged(control.input, "aria-busy", view.rewardSettingsBusy ? "true" : "false");
    setAttributeIfChanged(
      control.input,
      "data-settings-transaction-state",
      view.rewardSettingsState || "idle",
    );
  }
  setTextIfChanged(record.releaseSummary, view.releaseSummary || view.rewardReleaseSummary || "");
  setTextIfChanged(record.settingsStatus, view.settingsStatus || "");
  setTextIfChanged(record.unknownRewardSkip, view.unknownRewardSkipText || "");
  setBooleanPropertyIfChanged(
    record.unknownRewardSkip,
    "hidden",
    !view.unknownRewardSkipVisible,
  );
  setTextIfChanged(record.status, view.status || "-");
  setTextIfChanged(record.rule, view.rule || "");
  setBooleanPropertyIfChanged(record.rule, "hidden", !view.rule);
}

function createMainTaskCard(document, card) {
  const record = createCardShell(document, card, { rule: true });
  const metrics = createMetrics(document, [
    metric("任务", "main-task-id"),
    prefixedMetric("类型", "type=", "main-task-type"),
    metric("进度", "main-task-progress"),
    wrappedMetric("剩余", "还差", "main-task-remaining", "次"),
  ]);
  const status = createTextLeaf(document, "small", "", "main-task-status");
  const detail = createElement(document, "p", ["queue-note"]);
  const detailTask = createElement(document, "span");
  const detailEmpty = createTextLeaf(document, "span", "暂无任务");
  detailTask.append(
    createTextLeaf(document, "span", "任务 "),
    createTextLeaf(document, "span", "", "main-task-detail-id"),
  );
  detail.append(
    createTextLeaf(document, "span", "任务详情："),
    detailTask,
    detailEmpty,
    createTextLeaf(document, "span", "；"),
    createTextLeaf(document, "span", "", "main-task-description"),
    createTextLeaf(document, "span", "；"),
    createTextLeaf(document, "span", "", "main-task-receive-state"),
  );
  record.body.append(metrics.root, status, detail);
  return { ...record, metrics, status, detail, detailTask, detailEmpty };
}

function patchMainTaskCard(record, view) {
  patchQueueState(record.root, view.state);
  for (const [field, value] of [
    ["main-task-id", view.taskId],
    ["main-task-type", view.taskType],
    ["main-task-progress", view.progress],
    ["main-task-remaining", view.remaining],
    ["main-task-detail-id", view.detailTaskId],
    ["main-task-description", view.description],
    ["main-task-receive-state", view.receiveState],
  ]) setTextIfChanged(findField(record.root, field), value);
  setBooleanPropertyIfChanged(record.detailTask, "hidden", !view.hasTask);
  setBooleanPropertyIfChanged(record.detailEmpty, "hidden", view.hasTask);
  setTextIfChanged(record.status, view.status);
  setTextIfChanged(record.rule, view.rule || "");
  setBooleanPropertyIfChanged(record.rule, "hidden", !view.rule);
}

export {
  createCustomerOrderCard,
  createMainTaskCard,
  createOrdinaryCard,
  createSatinMaterialCard,
  createWaterwheelCard,
  patchCustomerOrderCard,
  patchMainTaskCard,
  patchOrdinaryCard,
  patchSatinMaterialCard,
  patchWaterwheelCard,
};
