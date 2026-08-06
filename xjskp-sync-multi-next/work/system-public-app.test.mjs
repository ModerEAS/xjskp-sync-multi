import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("system UI renders flower rack target from the current profile and ignores stale save responses", async () => {
  const [app, queueView, index] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-dashboard-view.js", "utf8"),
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

test("system UI renders and validates per-profile pearl hire item reserve", async () => {
  const [app, queueView, styles] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-dashboard-view.js", "utf8"),
    readFile("work/system/public/styles.css", "utf8"),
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

test("system UI renders an account-scoped 49/99 release switch with inverted persistence, confirmation, and rollback", async () => {
  const [app, queueView, index] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-dashboard-view.js", "utf8"),
    readFile("work/system/public/index.html", "utf8"),
  ]);

  assert.match(index, /id="teamOrderProtectionControl"/);
  assert.match(app, /teamOrderTriggerProtectionEnabled/);
  assert.match(queueView, /teamOrderProtectionToggle/);
  assert.match(queueView, /49\/99 组团触发放行/);
  assert.match(app, /const teamOrderTriggerReleaseEnabled = event\.target\.checked/);
  assert.match(app, /const teamOrderTriggerProtectionEnabled = !teamOrderTriggerReleaseEnabled/);
  assert.match(app, /confirm\("开启 49\/99 组团触发放行/);
  assert.match(
    app,
    /updateProfileSettings\(\s*\{\s*teamOrderTriggerProtectionEnabled/s,
  );
  assert.match(app, /rollbackProfileSettingsUpdate/);
});

test("system UI renders account-scoped yuanbao renewal release with inverted persistence, paid authorization confirmation, and rollback", async () => {
  const [app, queueView, styles] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-dashboard-view.js", "utf8"),
    readFile("work/system/public/styles.css", "utf8"),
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
    /confirm\("开启元宝续次数放行？这是按自然触发持续生效的付费授权；当前每次最多消费 60 元宝续开 1 次。每天可能在第 50\/100 单触发两次，若都有续开机会，当日最多可能消费 120 元宝。"\)/,
  );
  assert.match(
    app,
    /updateProfileSettings\(\s*\{\s*teamOrderPaidRenewProtectionEnabled/s,
  );
  assert.match(app, /rollbackProfileSettingsUpdate/);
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
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-dashboard-view.js", "utf8"),
    readFile("work/system/public/styles.css", "utf8"),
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
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/team-order-archive-view.js", "utf8"),
    readFile("work/system/public/index.html", "utf8"),
    readFile("work/system/public/styles.css", "utf8"),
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
  const app = await readFile("work/system/public/app.js", "utf8");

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
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-dashboard-view.js", "utf8"),
    readFile("work/system/public/styles.css", "utf8"),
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
  const app = await readFile("work/system/public/app.js", "utf8");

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
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-dashboard-view.js", "utf8"),
    readFile("work/system/public/styles.css", "utf8"),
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
  assert.match(queueView, /function createCommonCards\(/);
  assert.match(styles, /\.queue-matrix \.queue-card\s*\{\s*grid-column:\s*span 3;/);
  assert.doesNotMatch(styles, /\.queue-matrix-common \.queue-layout-common-4,[\s\S]*?grid-column:\s*span 6;/);
  assert.doesNotMatch(styles, /\.queue-matrix-secondary \.queue-layout-secondary-5\s*\{[\s\S]*?grid-column:\s*span (?:6|8);/);
});

test("system UI renders and saves the account experience guard percentage with rollback", async () => {
  const [app, queueView, guardView, styles] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-dashboard-view.js", "utf8"),
    readFile("work/system/public/experience-guard-view.js", "utf8"),
    readFile("work/system/public/styles.css", "utf8"),
  ]);

  assert.match(app, /setInterval\(\(\) => guardedRefreshAll\(\{\s*silent:\s*true\s*\}\)\.catch\(\(\) => \{\}\),\s*5000\)/);
  assert.match(app, /let refreshInFlight = null/);
  assert.match(app, /if \(refreshInFlight\) return refreshInFlight/);
  assert.match(app, /function currentExperienceGuard\(/);
  assert.match(app, /const canRunNow = canOperate && !currentRun && Boolean\(profile\?\.serverIdx\)/);
  assert.match(app, /const canRunOnceNow = canOperate && !currentRun && Boolean\(profile\?\.serverIdx\)/);
  assert.doesNotMatch(app, /const canRun(?:Once)?Now = [^\n]*!experienceGuardBlocked/);
  assert.match(app, /const canRunOrdersNow = canOperate && !currentRun && Boolean\(profile\?\.serverIdx\)/);
  assert.match(app, /ordersDisabled:\s*actionPending \|\| !canRunOrdersNow/);
  assert.match(app, /experience-guard/);
  assert.match(app, /经验保护/);
  assert.match(app, /experienceGuardThresholdPercent/);
  assert.match(queueView, /experienceGuardThresholdInput/);
  assert.equal((queueView.match(/"experienceGuardThresholdInput"/g) || []).length, 1);
  assert.match(queueView, /function createExperienceGuardCard\(/);
  assert.match(queueView, /function patchExperienceGuardCard\(/);
  assert.match(app, /\{ label: "经验保护"/);
  assert.match(app, /experienceGuard:\s*buildExperienceGuardQueueView\(/);
  assert.match(queueView, /patchVisibility\(common, activeTab === "common"\)/);
  assert.match(queueView, /patchCommon\(common, view\.common, document, renderOptions\)/);
  assert.match(app, /parseExperienceGuardThresholdPercentInput/);
  assert.match(app, /formatExperienceGuardThresholdPercent/);
  assert.match(
    app,
    /updateProfileSettings\(\s*\{\s*experienceGuardThresholdPercent/s,
  );
  assert.match(app, /renderQueue\(\{ forceControlIds: \[event\.target\.id\] \}\);[\s\S]*?try/s);
  assert.match(app, /rollbackProfileSettingsUpdate[\s\S]*?renderQueue\(\{ forceControlIds: changedControlIds \}\)/s);
  assert.match(app, /experienceGuardSettingsPendingProfileId/);
  assert.match(app, /event\.target\.disabled = true/);
  assert.match(app, /queueControlDrafts/);
  assert.match(queueView, /dirty && document\.activeElement === control && !force/);
  const updateSettings = app.slice(
    app.indexOf("async function updateProfileSettings"),
    app.indexOf("async function closeSystem"),
  );
  assert.match(updateSettings, /beginRefreshGeneration\(\)[\s\S]*?beginProfileSettingsUpdate/s);
  assert.match(updateSettings, /const data = await api[\s\S]*?beginRefreshGeneration\(\)[\s\S]*?state\.profiles =/s);
  assert.match(updateSettings, /catch \(err\) \{\s*beginRefreshGeneration\(\);\s*rollbackProfileSettingsUpdate/s);
  assert.doesNotMatch(app, /\["0\.5%经验保护门槛"/);
  assert.match(guardView, /有经验动作暂停，无经验动作继续/);
  assert.doesNotMatch(app, /固定\s*2000/);
  assert.match(styles, /\.experience-guard-panel/);
  assert.match(styles, /\.experience-guard-panel\.blocked/);
  assert.match(styles, /\.experience-guard-percent-control/);
  assert.match(styles, /\.experience-guard-queue-card \.experience-guard-panel/);
  assert.match(styles, /\.queue-matrix\s*>\s*\.queue-empty\s*{[^}]*grid-column:\s*1\s*\/\s*-1/s);
});

test("system UI default polling uses status payload logs and does not fetch logs separately", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /logs: status\.logs \|\| status\.summary\?\.logs \|\| \[\]/);
  assert.doesNotMatch(app, /api\(`\/api\/profiles\/\$\{encodeURIComponent\(profileId\)\}\/logs`\)/);
});

test("system UI keeps per-profile run badges without bulk controls", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");
  const collections = await readFile("work/system/public/keyed-collections-view.js", "utf8");
  const index = await readFile("work/system/public/index.html", "utf8");
  const styles = await readFile("work/system/public/styles.css", "utf8");

  assert.doesNotMatch(app, /selectedProfileIds/);
  assert.doesNotMatch(index, /id="bulkStartButton"/);
  assert.doesNotMatch(index, /id="bulkStopButton"/);
  assert.doesNotMatch(index, /id="stopAllButton"/);
  assert.doesNotMatch(index, /id="bulkRunText"/);
  assert.doesNotMatch(app, /api\("\/api\/profiles\/bulk\/start"/);
  assert.doesNotMatch(app, /api\("\/api\/profiles\/bulk\/stop"/);
  assert.match(app, /function getProfileRun\(/);
  assert.match(app, /function getProfileLastExit\(/);
  assert.match(app, /function getProfileRunBadge\(/);
  assert.doesNotMatch(app, /data-profile-checkbox/);
  assert.match(collections, /profile-run-badge/);
  assert.match(collections, /createTextLeaf\(document,\s*"span",\s*"",\s*"run-pid"\)/);
  assert.match(collections, /createTextLeaf\(document,\s*"span",\s*"",\s*"run-mode"\)/);
  assert.match(collections, /createTextLeaf\(document,\s*"span",\s*"",\s*"run-started-at"\)/);
  assert.match(app, /activeByProfile/);
  assert.match(app, /currentProfileRun/);
  assert.doesNotMatch(app, /legacyConflict/);
  assert.match(app, /const canOperate = Boolean\(profile\?\.hasCredentials\)/);
  assert.match(app, /const canRunNow = canOperate && !currentRun/);
  assert.match(app, /const canRunOnceNow = canOperate && !currentRun/);
  assert.doesNotMatch(styles, /\.bulk-actions/);
  assert.match(styles, /\.profile-card\.running/);
  assert.match(styles, /\.profile-run-badge/);
});

test("system UI treats old status as stale after a newer task start or exit", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /function getCurrentStatusStaleInfo\(/);
  assert.match(app, /function parseStatusTime\(/);
  assert.match(app, /最近状态早于本次启动\/退出，查看日志/);
  assert.match(app, /const staleStatus = getCurrentStatusStaleInfo\(\)/);
  assert.match(app, /!getCurrentStatusStaleInfo\(\)\s*&&\s*stopped\?\.reason === "session-expired"/s);
});

test("system UI keeps cyclic-note queue label out of fixed module groups", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.doesNotMatch(app, /common:\s*\[[\s\S]*?label:\s*["']花笺集芳["'][\s\S]*?\]/);
  assert.doesNotMatch(app, /secondary:\s*\[[\s\S]*?label:\s*["']花笺集芳["'][\s\S]*?\]/);
});

test("system UI builds the fixed queue dashboard through the area lookup helper", async () => {
  const [app, queueView] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-dashboard-view.js", "utf8"),
  ]);

  assert.match(app, /function buildQueueDashboardView\(/);
  assert.match(app, /const module = \(group, index\) => findQueueRow\(byArea, QUEUE_MODULE_GROUPS\[group\]\[index\]\)/);
  assert.match(app, /common:\s*\{[\s\S]*waterwheel:[\s\S]*mainTask:/s);
  assert.match(app, /secondary:\s*\{[\s\S]*palace:[\s\S]*materialShop:/s);
  assert.match(app, /queueDashboard\.render\(view/);
  assert.match(queueView, /noteStyle \? "p" : "em"/);
  assert.match(queueView, /"flower-rack"[\s\S]*rule: "note"/s);
});

test("system UI does not rebuild team archives during unrelated queue tab updates", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");
  const renderQueue = app.slice(
    app.indexOf("function renderQueue("),
    app.indexOf("function buildQueueDashboardView("),
  );
  const renderAll = app.slice(
    app.indexOf("function renderAll("),
    app.indexOf("function renderRuntime("),
  );

  assert.doesNotMatch(renderQueue, /renderTeamOrders\(/);
  assert.equal((renderAll.match(/renderTeamOrders\(/g) || []).length, 1);
  assert.match(app, /if \(nextTab === "team-orders"\) renderTeamOrders\(\)/);
});

test("system UI includes cyclic note queue renderer hook", async () => {
  const [app, collectionsView] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-collections-view.js", "utf8"),
  ]);

  assert.match(app, /function buildCyclicNoteQueueView\(/);
  assert.match(app, /queueCollections\.renderCyclicNote\(/);
  assert.match(collectionsView, /function createCyclicNoteCard\(/);
  assert.match(collectionsView, /data-cyclic-note-task-key/);
});

test("system UI keeps cyclic story in its named tab with three concise submission panels", async () => {
  const [app, queueView, cyclicView] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-dashboard-view.js", "utf8"),
    readFile("work/system/public/cyclic-story-view.js", "utf8"),
  ]);

  assert.match(app, /activities:\s*\[[\s\S]*area:\s*"莳花纪闻"[\s\S]*\]/s);
  assert.doesNotMatch(app, /function shouldShowCyclicStoryQueueCard\(/);
  assert.match(app, /cyclicStory:\s*buildCyclicStoryView\(cyclicStoryRow, state\.gardenData\?\.cyclicStory,\s*\{[\s\S]*autoSubmitEnabled[\s\S]*hasProfile[\s\S]*\}\)/);
  assert.match(queueView, /createCyclicStoryRenderer\(document, "queue-layout-activities-1"\)/);
  assert.match(cyclicView, /const SLOT_COUNT = 3/);
  assert.match(cyclicView, /const ACTIVE_PHASE = 2/);
  assert.match(cyclicView, /Array\.from\(\{ length: SLOT_COUNT \}/);
  assert.match(cyclicView, /`提交面板 \$\{slotNo\}`/);
  assert.match(cyclicView, /预告期（阶段1）/);
  assert.match(cyclicView, /活动尚未开始；进入阶段2后刷新订单/);
  assert.match(cyclicView, /兑换期（阶段3）/);
  assert.match(cyclicView, /function formatRemaining\(/);
  assert.match(cyclicView, /Math\.ceil\(Number\(value\) \/ 1_000\)/);
  assert.match(cyclicView, /padStart\(2, "0"\)/);
  for (const copy of ["冷却", "规则：仅阶段2；冷却结束且库存充足时提交；每轮最多3单，不刷新/付费", "花朵 ID", "本单只消耗这一种花", "需求/库存", "残页", "经验", "金币"]) {
    assert.match(cyclicView, new RegExp(copy.replace("/", "\\/")));
  }
  assert.doesNotMatch(cyclicView, /innerHTML|outerHTML|replaceChildren/);
});

test("system UI wires cyclic story auto submit toggle to profile settings", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /event\.target\?\.id === "cyclicStoryAutoSubmitToggle"/);
  assert.match(app, /updateProfileSettings\(\s*\{\s*autoSubmitCyclicStoryOrders:\s*event\.target\.checked\s*\},\s*\{\s*successMessage/);
  assert.match(app, /autoSubmitCyclicStoryOrders:\s*"cyclicStoryAutoSubmitToggle"/);
});

test("system UI gates cyclic-note queue entry by known activity state or area", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /function shouldShowCyclicNoteQueueCard\(/);
  assert.match(app, /const cyclicNote = state\.gardenData\?\.cyclicNote/);
  assert.match(app, /cyclicNote\?\.active/);
  assert.doesNotMatch(app, /cyclicNote\?\.exists\s*={1,3}\s*true/);
  assert.match(app, /(byArea\.has\(\s*["']花笺集芳["']\s*\)|area\s*={1,3}\s*["']花笺集芳["'])/);
});

test("system UI slices cyclic-note task slots to max three", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /taskSlots\.slice\(0,\s*3\)/);
});

test("system UI does not expose forbidden cyclic-note action names", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");
  const index = await readFile("work/system/public/index.html", "utf8");
  const forbiddenActionNames = [
    "recvTaskRwd",
    "cyclicNoteRecvTaskRwd",
    "cyclicNoteEnter",
    "autoReceiveCyclic",
  ];

  assert.doesNotMatch(index, /cyclicNote/i);
  for (const action of forbiddenActionNames) {
    assert.doesNotMatch(app, new RegExp(action));
  }
});

test("system UI disables duplicate task actions and only reports start after an active PID exists", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /pendingAction/);
  assert.match(app, /const actionProfileId = profile\.id/);
  assert.match(app, /getProfileRun\(actionProfileId\)/);
  assert.match(app, /启动失败：会话失效，请先验证账号/);
  assert.match(app, /启动失败：未检测到运行中的任务/);
  assert.match(app, /Number\(result\?\.exitCode \?\? 0\) !== 0/);
  assert.doesNotMatch(app, /start:\s*"循环已启动。"/);
});

test("system UI guards refresh generations so stale polling cannot overwrite action state", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /let refreshGeneration = 0/);
  assert.match(app, /function beginRefreshGeneration\(/);
  assert.match(app, /function isCurrentRefreshGeneration\(/);
  assert.match(app, /const snapshot = \{/);
  assert.match(app, /if \(!isCurrentRefreshGeneration\(generation\)\) return false/);
  assert.match(app, /Object\.assign\(state, snapshot\)/);
});

test("system UI separates successful action posts from post-action refresh failures", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /async function refreshAfterAction\(/);
  assert.match(app, /操作已提交，但状态刷新失败/);
  assert.match(app, /const refreshOk = await refreshAfterAction\(\)/);
  assert.match(app, /showToast\(refreshOk \? "验证账号通过，已更新最近验证时间。" : "验证账号已提交成功，状态刷新失败，请稍后刷新。"\)/);
});

test("system UI polls after start until the same profile is active or a same-start exit appears", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");

  assert.match(app, /async function waitForStartOutcome\(/);
  assert.match(app, /const START_CONFIRM_POLL_ATTEMPTS = 8/);
  assert.match(app, /const START_CONFIRM_POLL_INTERVAL_MS = 500/);
  assert.match(app, /lastExit\?\.startedAt === result\?\.startedAt/);
  assert.match(app, /return \{ state: "running", run \}/);
  assert.match(app, /return \{ state: "exited", lastExit \}/);
});

test("system UI reports validation session expiry as credential refresh instead of another validation", async () => {
  const app = await readFile("work/system/public/app.js", "utf8");
  const collections = await readFile("work/system/public/keyed-collections-view.js", "utf8");

  assert.match(app, /formatValidationErrorMessage/);
  assert.match(app, /验证失败：会话已过期，请重新导入最新凭据/);
  assert.match(app, /state: "expired", label: "会话失效"/);
  assert.match(collections, /expiredDetail = createTextLeaf\(document, "span", "需重导凭据"\)/);
  assert.match(collections, /record\.expiredDetail, "hidden", view\.runState !== "expired"/);
  assert.doesNotMatch(app, /state\.validationError = err\.message \|\| "验证失败，请重新导入凭据。"/);
});

test("5000ms silent polling callback absorbs refresh promise rejection", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [],
    failRuntimeAfterBoot: true,
  });

  assert.equal(harness.intervals.length, 1);
  assert.equal(harness.intervals[0].delay, 5000);
  const polling = harness.intervals[0].callback();
  assert.equal(typeof polling?.then, "function", "the interval callback must expose its handled refresh promise");
  await assert.doesNotReject(() => polling);
});

test("failed profile action schedules a fresh recovery after an invalidated poll is already in flight", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    holdRuntimeCall: 2,
    failOnceAction: true,
  });
  assert.equal(harness.runtimeCallCount(), 1);

  const stalePollResult = harness.intervals[0].callback();
  await flushRefreshRaceTasks();
  assert.equal(harness.runtimeCallCount(), 2);

  harness.document.getElementById("onceButton").click();
  await flushRefreshRaceTasks();
  harness.releaseHeldRuntime();
  await Promise.resolve(stalePollResult);
  await flushRefreshRaceTasks();
  await flushRefreshRaceTasks();

  assert.equal(
    harness.runtimeCallCount(),
    3,
    "the action failure must issue one new refresh instead of reusing the stale in-flight poll",
  );
});

async function createRefreshRaceHarness(t, options = {}) {
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;
  const originalSetInterval = globalThis.setInterval;
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const originalConfirm = globalThis.confirm;
  const document = new RefreshRaceDocument();
  const intervals = [];
  const heldRuntime = refreshRaceDeferred();
  let runtimeCalls = 0;

  globalThis.document = document;
  globalThis.setInterval = (callback, delay) => {
    intervals.push({ callback, delay });
    return intervals.length;
  };
  globalThis.setTimeout = () => 0;
  globalThis.clearTimeout = () => {};
  globalThis.confirm = () => true;
  globalThis.fetch = async (url, init = {}) => {
    const pathname = String(url);
    const method = init.method || "GET";
    if (pathname === "/api/session") {
      return refreshRaceJsonResponse({ token: "test-session" });
    }
    if (pathname === "/api/runtime") {
      runtimeCalls += 1;
      if (options.failRuntimeAfterBoot && runtimeCalls > 1) {
        throw new Error("runtime unavailable");
      }
      if (runtimeCalls === options.holdRuntimeCall) return heldRuntime.promise;
      return refreshRaceJsonResponse(refreshRaceRuntime());
    }
    if (pathname === "/api/profiles") {
      return refreshRaceJsonResponse({ profiles: options.profiles || [] });
    }
    if (pathname === "/api/migration/legacy-credentials") {
      return refreshRaceJsonResponse({ exists: false, complete: false, missingFields: [] });
    }
    if (pathname === "/api/system/game-version") {
      return refreshRaceJsonResponse({ checking: false, comparison: "unknown" });
    }
    if (pathname === "/api/profiles/p1/status") {
      return refreshRaceJsonResponse({
        summary: { profileId: "p1" },
        gardenStatus: { data: null },
        orderStatus: { data: null },
        logs: [],
      });
    }
    if (pathname === "/api/profiles/p1/team-orders?page=1&pageSize=50") {
      return refreshRaceJsonResponse({ page: 1, pageSize: 50, total: 0, items: [] });
    }
    if (pathname === "/api/profiles/p1/once" && method === "POST") {
      if (options.failOnceAction) throw new Error("once request failed");
      return refreshRaceJsonResponse({ exitCode: 0 });
    }
    return refreshRaceJsonResponse({ message: `unexpected request ${method} ${pathname}` }, 404);
  };

  t.after(() => {
    globalThis.document = originalDocument;
    globalThis.fetch = originalFetch;
    globalThis.setInterval = originalSetInterval;
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
    globalThis.confirm = originalConfirm;
  });

  await import(`./system/public/app.js?refresh-race=${Date.now()}-${Math.random()}`);
  return {
    document,
    intervals,
    runtimeCallCount: () => runtimeCalls,
    releaseHeldRuntime() {
      heldRuntime.resolve(refreshRaceJsonResponse(refreshRaceRuntime()));
    },
  };
}

class RefreshRaceDocument {
  constructor() {
    this.elements = new Map();
    this.activeElement = null;
  }

  createElement(tagName) {
    return new RefreshRaceElement("", this, tagName);
  }

  getElementById(id) {
    if (!this.elements.has(id)) {
      this.elements.set(id, new RefreshRaceElement(id, this));
    }
    return this.elements.get(id);
  }

  querySelectorAll() {
    return [];
  }

  addEventListener() {}
}

class RefreshRaceElement {
  constructor(id = "", ownerDocument = null, tagName = "div") {
    this.id = id;
    this.ownerDocument = ownerDocument;
    this.tagName = String(tagName).toUpperCase();
    this.parentNode = null;
    this.children = [];
    this.dataset = {};
    this.listeners = new Map();
    this.attributes = new Map();
    this.classes = new Set();
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.value = "";
    this._textContent = "";
    this.classList = {
      contains: (name) => this.classes.has(name),
      add: (...names) => names.forEach((name) => this.classes.add(name)),
      remove: (...names) => names.forEach((name) => this.classes.delete(name)),
      toggle: (name, enabled) => {
        if (enabled) this.classes.add(name);
        else this.classes.delete(name);
      },
    };
  }

  get textContent() {
    return this.children.length
      ? this.children.map((child) => child.textContent).join("")
      : this._textContent;
  }

  set textContent(value) {
    this._textContent = String(value);
  }

  set innerHTML(_value) {
    throw new Error("refresh race harness forbids innerHTML");
  }

  append(...nodes) {
    for (const node of nodes) this.insertBefore(node, null);
  }

  insertBefore(node, referenceNode) {
    if (node.parentNode) node.parentNode.removeChild(node);
    const index = referenceNode == null ? this.children.length : this.children.indexOf(referenceNode);
    if (index < 0) throw new Error("reference node must be a child");
    this.children.splice(index, 0, node);
    node.parentNode = this;
    return node;
  }

  removeChild(node) {
    const index = this.children.indexOf(node);
    if (index < 0) throw new Error("removed node must be a child");
    this.children.splice(index, 1);
    node.parentNode = null;
    return node;
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  setAttribute(name, value) {
    const normalized = String(value);
    this.attributes.set(name, normalized);
    if (name.startsWith("data-")) {
      const key = name.slice(5).replace(/-([a-z])/g, (_match, letter) => letter.toUpperCase());
      this.dataset[key] = normalized;
    }
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  addEventListener(type, handler) {
    const handlers = this.listeners.get(type) || [];
    handlers.push(handler);
    this.listeners.set(type, handlers);
  }

  click() {
    for (const handler of this.listeners.get("click") || []) handler({ target: this });
  }

  showModal() {}
  close() {}
}

function refreshRaceProfile(id) {
  return {
    id,
    label: `账号 ${id}`,
    hasCredentials: true,
    missingFields: [],
    settings: {},
    serverIdx: 1,
  };
}

function refreshRaceRuntime() {
  return {
    activeTasks: [],
    activeByProfile: {},
    lastTaskExits: {},
    runningCount: 0,
    legacyProcesses: [],
    server: { port: 43722, pid: 100, lock: true },
  };
}

function refreshRaceJsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return JSON.stringify(data);
    },
  };
}

function refreshRaceDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

async function flushRefreshRaceTasks() {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}
