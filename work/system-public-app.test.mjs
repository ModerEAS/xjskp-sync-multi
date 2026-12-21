import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { readAppSource, readQueueDashboardSource, readStylesSource } from "./fixtures/public-source-bundle.mjs";
import { actionLogNodeIds, canonicalSettingsControls, createRefreshRaceHarness, RefreshRaceDocument, RefreshRaceElement, refreshRaceProfile, refreshRaceRuntime, refreshRaceExperienceGuard, findRefreshRaceById, findRefreshRaceByAttribute, findRefreshRaceByProfileId, refreshRaceJsonResponse, refreshRaceDeferred, flushRefreshRaceTasks } from "./fixtures/public-app-test-harness.mjs";

test("special order UI projects category states and exact missing item details", async () => {
  const { buildSpecialOrderCategoryView } = await import(
    "./system/public/special-order-view.js"
  );
  const stateCases = [
    [{ exists: false, status: "missing-order", statusText: "未生成" }, "未生成/未开启"],
    [{ exists: true, status: "ready", statusText: "可完成" }, "可完成"],
    [{ exists: true, status: "cooldown", statusText: "冷却中", remainingText: "3分20秒" }, "冷却中（3分20秒）"],
    [{ exists: true, status: "daily-limit", statusText: "已达上限" }, "已达上限"],
    [{ exists: true, status: "video", statusText: "视频订单" }, "视频订单"],
    [{ exists: true, status: "error", statusText: "读取失败" }, "读取失败"],
  ];
  for (const [order, expectedStatus] of stateCases) {
    assert.equal(buildSpecialOrderCategoryView(order).status, expectedStatus);
    assert.equal(buildSpecialOrderCategoryView(order).missing, "无");
  }

  const missing = buildSpecialOrderCategoryView({
    exists: true,
    status: "missing-items",
    statusText: "缺少材料",
    requirements: [
      { itemId: 23001, name: "红玫瑰", need: 3, have: 1, missing: 2 },
      { itemId: 23015, name: "黄玫瑰", need: 1, have: 0, missing: 1 },
      { itemId: 23020, name: "蓝玫瑰", need: 2, have: 2, missing: 0 },
    ],
  });
  assert.deepEqual(missing, {
    state: "missing-items",
    status: "缺少材料",
    missing: "红玫瑰(3/1)、黄玫瑰(1/0)",
  });

  const rejected = buildSpecialOrderCategoryView({
    exists: true,
    status: "server-confirmed-out-of-stock",
    statusText: "服务端确认缺货",
    requirements: [
      { itemId: 23015, name: "黄玫瑰", need: 1, have: 80, missing: 0 },
    ],
    stockRejection: { itemId: 23015, need: 1, observedHave: 80, exactHaveKnown: false },
  });
  assert.deepEqual(rejected, {
    state: "server-confirmed-out-of-stock",
    status: "服务端确认缺货",
    missing: "黄玫瑰(需1/本地可见80，非精确)",
  });

  const app = await readAppSource();
  assert.match(app, /import \{ buildSpecialOrderCategoryView \} from "\.\/special-order-view\.js"/);
  assert.match(app, /const satinView = buildSpecialOrderCategoryView\(satin\)/);
  assert.match(app, /const materialView = buildSpecialOrderCategoryView\(decorate\)/);
  assert.match(app, /satinMissing:\s*satinView\.missing/);
  assert.match(app, /materialMissing:\s*materialView\.missing/);
});

test("system UI v2 settings boundary covers all 30 controls without the legacy snapshot path", async () => {
  const app = await readAppSource();
  for (const [key, controlId] of Object.entries(canonicalSettingsControls)) {
    assert.match(app, new RegExp(`${key}: \\\"${controlId}\\\"`));
  }
  assert.match(app, /body: JSON\.stringify\(effect\.patch\)/);
  assert.match(app, /"if-match": effect\.ifMatch/);
  assert.match(app, /"x-xjskp-settings-transaction-id": effect\.transactionId/);
  assert.match(app, /profileSettingsClient\.applyProfilesResponse\(profilesData\)/);
  assert.match(app, /profileSettingsClient\.getEffectiveSettings\(profileId\)/);
  assert.doesNotMatch(app, /beginProfileSettingsUpdate|rollbackProfileSettingsUpdate|requestSettings/);
});

test("settings transaction actions stay above scrollable queue cards", async () => {
  const styles = await readStylesSource();
  const transactionPanelRule = styles.match(/\.settings-transaction-panel\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(transactionPanelRule, /position:\s*relative/);
  assert.match(transactionPanelRule, /z-index:\s*1/);
});

test("system UI wires every video reward switch to saved profile settings with a next-loop notice", async () => {
  const [app, queueView] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
  ]);
  const videoRewardSettings = [
    ["claimWaterwheelVideoReward", "waterwheelVideoRewardToggle"],
    ["claimShopGiftbagYuanbaoVideo", "videoRewardShopGiftbagYuanbaoToggle"],
    ["claimShopGiftbagWaterVideo", "videoRewardShopGiftbagWaterToggle"],
    ["claimPearlVideoReward", "videoRewardPearlToggle"],
    ["claimDoubleGoldVideo", "videoRewardDoubleGoldToggle"],
    ["claimWaterSupplementVideo", "videoRewardWaterSupplementToggle"],
    ["claimGuildVideoReward", "videoRewardGuildToggle"],
  ];
  const controlMapping = app.slice(
    app.indexOf("const PROFILE_SETTINGS_CONTROL_IDS"),
    app.indexOf("const VIDEO_REWARD_CONTROL_PROMPTS"),
  );
  // 1) 7 个开关都在 PROFILE_SETTINGS_CONTROL_IDS 里，且 id 唯一。
  for (const [key, controlId] of videoRewardSettings) {
    assert.match(controlMapping, new RegExp(`${key}:\\s*"${controlId}"`), key);
  }
  // 24 个原有控件 + 1 个升级分享奖励 + 2 个等级奖励补领 = 27（本表不覆盖商城币收益放行等 1 项）
  // 30 个 + 「为紫打call 每日免费道具」1 个 = 31
  // +「培育成功分享」1 个（2026-12-21 实机验证后默认开）= 32
  assert.equal(new Set(Object.values(canonicalSettingsControls)).size, 32);
  // 2) 每个开关都有 change 分支，且调用 updateProfileSettings 写对应设置键。
  const prompts = app.slice(
    app.indexOf("const VIDEO_REWARD_CONTROL_PROMPTS"),
    app.indexOf("const profileSettingsClient"),
  );
  const changeHandler = app.slice(
    app.indexOf('document.addEventListener("change"'),
    app.indexOf("await guardedRefreshAll"),
  );
  for (const [key, controlId] of videoRewardSettings) {
    assert.match(prompts, new RegExp(`${controlId}:\\s*\\{[\\s\\S]*?settingKey: "${key}"`), controlId);
    assert.match(prompts, new RegExp(`settingKey: "${key}",\\s*\\n\\s*label: "[^"]+"`), key);
  }
  assert.match(
    changeHandler,
    /const videoRewardControl = VIDEO_REWARD_CONTROL_PROMPTS\[event\.target\?\.id\]/,
  );
  assert.match(
    changeHandler,
    /updateProfileSettings\(\s*\{\s*\[videoRewardControl\.settingKey\]:\s*event\.target\.checked\s*\}/s,
  );
  assert.match(changeHandler, /下一轮自动化循环生效/);
  assert.match(changeHandler, /不再发送该入口的领取请求/);
  // 3) 中文文案不能暴露内部 env 名。
  assert.doesNotMatch(prompts, /AUTO_CLAIM_[A-Z_]+/);
  // 4) 视图层：水车卡 1 个开关 + 「看视频奖励」卡 6 个开关，全部来自账号设置且默认关闭语义。
  const waterwheelCard = queueView.slice(
    queueView.indexOf("function createWaterwheelCard"),
    queueView.indexOf("function patchWaterwheelCard"),
  );
  assert.match(waterwheelCard, /waterwheelVideoRewardToggle/);
  assert.match(waterwheelCard, /领取水车视频奖励/);
  assert.match(waterwheelCard, /每日 6 次，水滴 ×30/);
  const videoCard = queueView.slice(
    queueView.indexOf("const VIDEO_REWARD_SWITCHES"),
    queueView.indexOf("function createWaterwheelCard"),
  );
  for (const label of [
    "商城礼包看视频领元宝",
    "商城礼包看视频领水滴",
    "观看视频领珍珠",
    "看视频双倍金币",
    "中午/晚上水滴补领",
    "公会视频建设",
  ]) {
    assert.match(videoCard, new RegExp(label), label);
  }
  assert.match(videoCard, /每日 4 次/);
  assert.match(videoCard, /每日 2 次，珍珠 ×500/);
  assert.match(videoCard, /每日 1 次，元宝 ×10/);
  assert.match(videoCard, /每日 3 次，水滴 ×30/);
  // 5) 投影：checked 来自账号设置（默认开启 => !== false），disabled 来自账号设置可写性。
  const builder = app.slice(
    app.indexOf("function buildVideoRewardQueueView"),
    app.indexOf("function buildSatinMaterialQueueView"),
  );
  assert.match(builder, /settings\[settingKey\] !== false/);
  assert.match(builder, /disabled = !profile \|\| !canMutateProfileSettings/);
  for (const key of videoRewardSettings.map(([key]) => key).filter((key) => key !== "claimWaterwheelVideoReward")) {
    assert.match(builder, new RegExp(key), key);
  }
  const waterwheelBuilder = app.slice(
    app.indexOf("function buildWaterwheelQueueView"),
    app.indexOf("function buildVideoRewardQueueView"),
  );
  assert.match(waterwheelBuilder, /profile\?\.settings\?\.claimWaterwheelVideoReward !== false/);
  assert.match(waterwheelBuilder, /videoRewardEnabled:\s*\n\s*profile\?\.settings\?\.claimWaterwheelVideoReward !== false/);
  assert.match(waterwheelBuilder, /videoRewardDisabled:/);
  // 6) 卡片顺序：水车之后、丝绸之前。
  assert.match(
    queueView,
    /key: "waterwheel"[\s\S]*?build: createWaterwheelCard[\s\S]*?key: "video-reward"[\s\S]*?build: createVideoRewardCard[\s\S]*?key: "satin-material"[\s\S]*?build: createSatinMaterialCard/,
  );
  assert.match(queueView, /key: "video-reward"[\s\S]*?patch: patchVideoRewardCard/);
});

test("system UI wires waterwheel parent and child switches to saved profile settings", async () => {
  const app = await readAppSource();
  const builder = app.slice(
    app.indexOf("function buildWaterwheelQueueView"),
    app.indexOf("function buildSatinMaterialQueueView"),
  );
  const changeHandler = app.slice(
    app.indexOf('document.addEventListener("change"'),
    app.indexOf("await guardedRefreshAll"),
  );
  const controlMapping = app.slice(
    app.indexOf("const PROFILE_SETTINGS_CONTROL_IDS"),
    app.indexOf("const profileSettingsClient"),
  );

  assert.match(
    builder,
    /const bucketReceiveEnabled\s*=\s*profile\?\.settings\?\.autoReceiveWaterwheelBuckets\s*!==\s*false/,
  );
  assert.match(
    builder,
    /const videoBucketSkipEnabled\s*=\s*profile\?\.settings\?\.skipWaterwheelVideoBuckets\s*===\s*true/,
  );
  assert.match(builder, /bucketReceiveEnabled,/);
  assert.match(builder, /bucketReceiveDisabled:\s*!profile/);
  assert.match(builder, /bucketReceiveEnabledText:\s*bucketReceiveEnabled\s*\?\s*"开启"\s*:\s*"关闭"/);
  assert.match(builder, /videoBucketSkipEnabled,/);
  assert.match(builder, /videoBucketSkipDisabled:\s*!profile\s*\|\|\s*!bucketReceiveEnabled/);
  assert.doesNotMatch(
    builder,
    /(?:bucketReceiveEnabled|videoBucketSkipEnabled)\s*=.*(?:configured|effective)(?:AutoReceive|SkipVideoBuckets)/s,
  );

  assert.match(changeHandler, /event\.target\?\.id === "waterwheelBucketReceiveToggle"/);
  assert.match(
    changeHandler,
    /updateProfileSettings\(\s*\{\s*autoReceiveWaterwheelBuckets:\s*event\.target\.checked\s*\}/s,
  );
  assert.match(changeHandler, /event\.target\?\.id === "waterwheelVideoBucketSkipToggle"/);
  assert.match(
    changeHandler,
    /updateProfileSettings\(\s*\{\s*skipWaterwheelVideoBuckets:\s*event\.target\.checked\s*\}/s,
  );
  assert.match(
    controlMapping,
    /autoReceiveWaterwheelBuckets:\s*"waterwheelBucketReceiveToggle"/,
  );
  assert.match(
    controlMapping,
    /skipWaterwheelVideoBuckets:\s*"waterwheelVideoBucketSkipToggle"/,
  );
  assert.match(app, /profileSettingsClient\.enqueue\(profileId, nextSettings/);
  assert.doesNotMatch(app, /beginProfileSettingsUpdate|rollbackProfileSettingsUpdate/);
});

test("system UI renders flower rack target from the current profile and ignores stale save responses", async () => {
  const [app, queueView, index] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
    readFile("work/system/public/index.html", "utf8"),
  ]);

  assert.match(app, /QUEUE_MODULE_GROUPS/);
  assert.match(index, /data-queue-tab/);
  assert.match(queueView, /function createFlowerRackCard\(/);
  assert.match(queueView, /function patchFlowerRackCard\(/);
  assert.match(app, /profile\?\.settings\?\.flowerRackTargetArtId/);
  assert.match(queueView, /flowerRackTargetSelect/);
  assert.match(app, /updateProfileSettings\(\s*\{\s*flowerRackTargetArtId/s);
  assert.match(app, /const profileId = profile\.id/);
  assert.match(app, /state\.selectedProfileId !== profileId/);
});

test("flower rack dropdown is built from current account recommendations without fixed business options", async () => {
  const [app, queueView] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
  ]);
  const flowerRackBuilder = app.slice(
    app.indexOf("function buildFlowerRackQueueView"),
    app.indexOf("function buildPearlQueueView"),
  );

  assert.doesNotMatch(app, /FLOWER_RACK_TARGET_OPTIONS/);
  assert.doesNotMatch(app, /藤韵花篮 \(305101\)|丹青瓷瓶 \(301722\)/);
  assert.match(flowerRackBuilder, /state\.gardenData\?\.flowerRack/);
  assert.match(flowerRackBuilder, /recommendedArts/);
  assert.match(flowerRackBuilder, /targetArt/);
  assert.match(flowerRackBuilder, /flowerRackTargetArtId/);
  assert.match(queueView, /patchFlowerRackOptions/);
  assert.match(queueView, /view\.options/);
});

test("flower rack frontend formats Chinese four-digit units without duplicated zeroes", async () => {
  const app = await readAppSource();
  const source = app.slice(
    app.indexOf("function formatChineseInteger"),
    app.indexOf("function buildPearlQueueView"),
  ).trim();
  const formatChineseInteger = vm.runInNewContext(`(${source})`);

  assert.equal(formatChineseInteger(100000001), "1亿零1");
  assert.equal(formatChineseInteger(100001000), "1亿零1000");
  assert.equal(formatChineseInteger(100010001), "1亿零1万零1");
});

test("system UI renders and validates per-profile pearl hire item reserve", async () => {
  const [app, queueView, styles] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
    readStylesSource(),
  ]);

  assert.match(queueView, /function createPearlCard\(/);
  assert.match(queueView, /function patchPearlCard\(/);
  assert.match(app, /pearlHireItemReserveCount/);
  assert.match(queueView, /pearlHireItemReserveInput/);
  assert.match(app, /Number\.isSafeInteger/);
  assert.match(app, /event\.target\.value\.trim\(\)/);
  assert.match(queueView, /珍珠雇佣卡保留量/);
  assert.match(queueView, /min:\s*"0"/);
  assert.match(queueView, /step:\s*"1"/);
  assert.match(styles, /\.queue-switch input\[type="number"\]/);
});

test("system UI renders and validates the account resident order daily target", async () => {
  const [app, queueView, styles] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
    readStylesSource(),
  ]);

  assert.match(queueView, /function createOrdinaryCard\(/);
  assert.match(queueView, /function patchOrdinaryCard\(/);
  assert.match(queueView, /residentOrderDailyTargetInput/);
  assert.match(queueView, /每日完成上限/);
  assert.match(queueView, /填 0 表示不限制，默认 200 单/);
  assert.match(queueView, /min:\s*"0"/);
  assert.match(queueView, /max:\s*"1000"/);
  assert.match(queueView, /step:\s*"1"/);
  assert.match(queueView, /patchDraftValue\(document, record\.dailyTargetInput, view\.dailyTarget, options\)/);

  assert.match(app, /const RESIDENT_ORDER_DAILY_TARGET_MAX = 1000/);
  assert.match(app, /const RESIDENT_ORDER_DAILY_TARGET_DEFAULT = 200/);
  assert.match(app, /"residentOrderDailyTargetInput"/);
  assert.match(app, /residentOrderDailyTarget: "residentOrderDailyTargetInput"/);
  assert.match(app, /event\.target\?\.id === "residentOrderDailyTargetInput"/);
  assert.match(app, /每日居民订单上限必须是 0～\$\{RESIDENT_ORDER_DAILY_TARGET_MAX\} 的整数/);
  assert.match(app, /每日居民订单上限已更新为/);
  assert.match(app, /每日居民订单上限已关闭（不限制）/);
  assert.match(app, /已达每日居民订单目标，当天停单（视频单仍领取）/);
  assert.match(
    app,
    /updateProfileSettings\(\s*\{\s*residentOrderDailyTarget\s*\}/s,
  );
  assert.match(app, /dailyTarget: String\(/);
  assert.match(app, /dailyTargetDisabled: !profile/);
  assert.match(styles, /\.queue-switch input\[type="number"\]/);
});

test("system UI renders an account-scoped 49/99 release switch with inverted persistence and repeatable confirmation", async () => {
  const [app, queueView, index] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
    readFile("work/system/public/index.html", "utf8"),
  ]);

  assert.match(index, /id="teamOrderProtectionControl"/);
  assert.match(app, /teamOrderTriggerProtectionEnabled/);
  assert.match(queueView, /teamOrderProtectionToggle/);
  assert.match(queueView, /49\/99 组团触发放行/);
  assert.match(app, /const teamOrderTriggerReleaseEnabled = event\.target\.checked/);
  assert.match(app, /const teamOrderTriggerProtectionEnabled = !teamOrderTriggerReleaseEnabled/);
  assert.match(app, /const confirmationMessage = "开启 49\/99 组团触发放行/);
  assert.match(app, /reconfirm: teamOrderTriggerReleaseEnabled/);
  assert.match(
    app,
    /updateProfileSettings\(\s*\{\s*teamOrderTriggerProtectionEnabled/s,
  );
  assert.doesNotMatch(app, /rollbackProfileSettingsUpdate/);
});

test("system UI renders account-scoped yuanbao renewal release with inverted persistence and repeatable paid confirmation", async () => {
  const [app, queueView, styles] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
    readStylesSource(),
  ]);

  assert.match(app, /teamOrderPaidRenewProtectionEnabled/);
  assert.match(queueView, /teamOrderPaidRenewProtectionToggle/);
  assert.match(queueView, /元宝续次数放行/);
  assert.match(
    app,
    /profile\?\.settings\?\.teamOrderPaidRenewProtectionEnabled === false/,
  );
  assert.match(app, /const teamOrderPaidRenewReleaseEnabled = event\.target\.checked/);
  assert.match(app, /const teamOrderPaidRenewProtectionEnabled = !teamOrderPaidRenewReleaseEnabled/);
  assert.match(queueView, /未放行：不会自动消费元宝续次数/);
  assert.match(queueView, /已放行；当前每个自然触发的组团最多消费 60 元宝续开 1 次/);
  assert.match(
    app,
    /const confirmationMessage = "开启元宝续次数放行？这是按自然触发持续生效的付费授权；当前每次最多消费 60 元宝续开 1 次。每天可能在第 50\/100 单触发两次，若都有续开机会，当日最多可能消费 120 元宝。"/,
  );
  assert.match(
    app,
    /updateProfileSettings\(\s*\{\s*teamOrderPaidRenewProtectionEnabled/s,
  );
  assert.match(app, /reconfirm: teamOrderPaidRenewReleaseEnabled/);
  assert.doesNotMatch(app, /rollbackProfileSettingsUpdate/);
  assert.match(
    styles,
    /\.team-order-protection-control\s*\{[^}]*display:\s*grid[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s,
  );
  assert.match(
    styles,
    /@media \(max-width:\s*720px\)[\s\S]*?\.team-order-protection-control\s*\{[^}]*grid-template-columns:\s*1fr/s,
  );
});

test("system UI exposes usable material shop time and inclusive yuanbao threshold controls", async () => {
  const [app, queueView, styles] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
    readStylesSource(),
  ]);

  assert.match(queueView, /function createMaterialShopCard\(/);
  assert.match(queueView, /function patchMaterialShopCard\(/);
  assert.match(queueView, /materialShopMidnightRefreshToggle/);
  assert.match(queueView, /materialShopRefreshWindowStartInput/);
  assert.match(queueView, /materialShopRefreshMaxCostSelect/);
  assert.match(app, /materialShopMidnightRefreshEnabled/);
  assert.match(app, /materialShopRefreshWindowStart/);
  assert.match(app, /materialShopRefreshMaxCostYuanbao/);
  assert.match(app, /\[0, 1, 2, 4, 8, 12, 16\]/);
  assert.match(app, /包含所选值/);
  assert.match(styles, /\.queue-switch input\[type="time"\][\s\S]*?width:\s*112px/s);
  assert.match(styles, /\.queue-switch select[\s\S]*?height:\s*32px/s);
  assert.match(styles, /\.queue-matrix\s*{[^}]*grid-auto-rows:\s*max-content/s);
  assert.match(
    app,
    /updateProfileSettings\(\s*\{\s*materialShopMidnightRefreshEnabled/s,
  );
  assert.match(
    app,
    /updateProfileSettings\(\s*\{\s*materialShopRefreshMaxCostYuanbao/s,
  );
});

test("system UI renders a seven-day completed team-order grid without archive pagination", async () => {
  const [app, archiveView, index, styles] = await Promise.all([
    readAppSource(),
    readFile("work/system/public/team-order-archive-view.js", "utf8"),
    readFile("work/system/public/index.html", "utf8"),
    readStylesSource(),
  ]);

  assert.match(app, /getRecentCompletedTeamOrderGroups/);
  assert.match(app, /fetchRecentTeamOrders/);
  assert.match(app, /TEAM_ORDER_FETCH_PAGE_SIZE = 50/);
  assert.match(app, /teamOrderArchive\.render\(/);
  assert.match(app, /buildTeamOrderArchiveItemView/);
  assert.match(app, /submittedCount/);
  assert.match(app, /refreshedCount/);
  assert.match(app, /skippedCount/);
  assert.match(app, /displayedReward\[2\]/);
  assert.match(app, /displayedReward\[11\]/);
  assert.match(archiveView, /team-order-card-metric-row", "actions/);
  assert.match(archiveView, /team-order-card-metric-row", "rewards/);
  assert.match(archiveView, /encodeURIComponent\(profileId\)/);
  assert.match(archiveView, /createTextLeaf\(document, "a", "详情"/);
  assert.doesNotMatch(archiveView, /innerHTML|outerHTML|replaceChildren|insertAdjacentHTML/);
  assert.doesNotMatch(index, /teamOrderCurrent|teamOrderRecent/);
  assert.doesNotMatch(index, /teamOrderPrevButton|teamOrderNextButton/);
  assert.match(styles, /\.team-order-day-grid\s*{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(styles, /\.team-order-day-grid\s*{[^}]*align-items:\s*start/s);
  assert.doesNotMatch(styles, /\.team-order-archive-item\s*{[^}]*min-height:/s);
  assert.match(styles, /\.team-order-card-metric-row\.actions\s*{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(styles, /\.team-order-card-metric-row\.rewards\s*{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(styles, /\.team-order-card-metric-row\s*{[^}]*width:\s*100%[^}]*gap:\s*8px/s);
  assert.match(styles, /\.team-order-card-metric-row\s*>\s*span\s*{[^}]*justify-content:\s*flex-start/s);
});

test("system UI bootstraps a local session token and retries one invalid token response", async () => {
  const app = await readAppSource();

  assert.match(app, /let localSessionToken = null/);
  assert.match(app, /async function getLocalSessionToken\(force = false\)/);
  assert.match(app, /fetch\("\/api\/session", \{ cache: "no-store" \}\)/);
  assert.match(app, /x-xjskp-session-token/);
  assert.match(app, /attempt === 0/);
  assert.match(app, /api\(path, options, 1\)/);
  assert.doesNotMatch(app, /api\(path, options, attempt \+ 1\)/);
});

test("system UI shows server before level, formats progress, and avoids duplicated flower rack notes", async () => {
  const [app, queueView, styles] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
    readStylesSource(),
  ]);

  assert.match(app, /serverText/);
  assert.match(app, /formatAccountLevelProgress/);
  assert.match(app, /formatWanNumber/);
  const flowerRackBuilder = app.slice(
    app.indexOf("function buildFlowerRackQueueView"),
    app.indexOf("function buildPearlQueueView"),
  );
  assert.match(flowerRackBuilder, /rule:\s*row\?\.rule \|\| selectedOption\.description/);
  assert.match(queueView, /setTextIfChanged\(record\.rule, view\.rule \|\| ""\)/);
  assert.doesNotMatch(flowerRackBuilder, /shortenRule\(row\.rule\)/);
});

test("system UI formats every status resource count with four-digit comma groups", async () => {
  const app = await readAppSource();

  for (const field of [
    "goldText",
    "pearlText",
    "flowerShopCoinText",
    "satinSilkText",
    "buildingMaterialText",
    "yuanbaoText",
    "hireItemCountText",
  ]) {
    assert.match(app, new RegExp(`formatWanNumber\\(summary\\?\\.resources\\?\\.${field}\\)`));
  }
  assert.match(app, /hireItemCount:\s*formatWanNumber\(summary\?\.resources\?\.hireItemCountText\)/);
});

test("system UI keeps all common automation monitor cards in the desktop grid", async () => {
  const [app, queueView, styles] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
    readStylesSource(),
  ]);

  for (const label of [
    "经验保护",
    "水车水滴",
    "挑水工水滴",
    "土地补种",
    "主线任务",
    "普通居民订单",
    "丝绸建材",
  ]) {
    assert.match(app, new RegExp(`common:[\\s\\S]*\\{ label: "${label}"`));
    assert.match(queueView, new RegExp(label));
  }
  // 卡片清单改由注册表驱动：统一的装配函数是 createQueueCards（见 queue-card-registry.js）。
  assert.match(queueView, /function createQueueCards\(/);
  // 卡片不再固定占 3 列：full 通栏，lg 在容器至少两列宽时占 2 格。
  assert.match(styles, /\.queue-card\[data-card-size="full"\]\s*\{\s*grid-column:\s*1 \/ -1;/);
  assert.match(styles, /@container cards \(min-width: 612px\)[\s\S]*?\.queue-card\[data-card-size="lg"\]\s*\{\s*grid-column:\s*span 2;/);
  // 「丝绸建材」「材料商城」不占两倍宽：由注册表尺寸断言守住（system-queue-card-registry.test.mjs）。
});

test("customer order monitor is a common-page dedicated card with account-scoped exact release controls", async () => {
  const [app, queueView, projection, styles] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
    readFile("work/system/status-projection.mjs", "utf8"),
    readStylesSource(),
  ]);
  assert.match(app, /common:[\s\S]*顾客订单/);
  assert.match(app, /customer:\s*buildCustomerOrderQueueView\(/);
  assert.match(app, /customerOrderFlowerCurrencyRewardReleaseMask/);
  assert.match(app, /getEffectiveSettings\(profileId\)/);
  assert.match(app, /customerOrderReward[123]Toggle/);
  assert.match(queueView, /function createCustomerOrderCard\(/);
  assert.match(queueView, /function patchCustomerOrderCard\(/);
  assert.match(queueView, /今日完成/);
  assert.match(queueView, /花坊币收益放行/);
  assert.match(projection, /customerOrders:\s*garden\.customerOrders/);
  assert.doesNotMatch(app, /secondary:\s*\[[^\]]*顾客订单/);
  assert.doesNotMatch(styles, /history.*highest|历史最高收益门槛/);
});
