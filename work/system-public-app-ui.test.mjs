import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { readAppSource, readQueueDashboardSource, readStylesSource } from "./fixtures/public-source-bundle.mjs";
import { actionLogNodeIds, canonicalSettingsControls, createRefreshRaceHarness, RefreshRaceDocument, RefreshRaceElement, refreshRaceProfile, refreshRaceRuntime, refreshRaceExperienceGuard, findRefreshRaceById, findRefreshRaceByAttribute, findRefreshRaceByProfileId, refreshRaceJsonResponse, refreshRaceDeferred, flushRefreshRaceTasks } from "./fixtures/public-app-test-harness.mjs";

test("system UI renders and queues the account experience guard percentage through the v2 transaction client", async () => {
  const [app, queueView, guardView, styles] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
    readFile("work/system/public/experience-guard-view.js", "utf8"),
    readStylesSource(),
  ]);

  assert.match(app, /setInterval\(\(\) => guardedRefreshLive\(\{\s*silent:\s*true\s*\}\)\.catch\(\(\) => \{\}\),\s*5000\)/);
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
  assert.match(queueView, /patchQueueCards\(COMMON_CARDS, common, view\.common, document, renderOptions\)/);
  assert.match(app, /parseExperienceGuardThresholdPercentInput/);
  assert.match(app, /formatExperienceGuardThresholdPercent/);
  assert.match(
    app,
    /updateProfileSettings\(\s*\{\s*experienceGuardThresholdPercent/s,
  );
  assert.match(app, /getProfileSettingsControlState\([\s\S]*?"experienceGuardThresholdPercent"/s);
  assert.doesNotMatch(app, /rollbackProfileSettingsUpdate/);
  assert.doesNotMatch(app, /experienceGuardSettingsPendingProfileId/);
  assert.match(app, /control\.dataset\.settingsTransactionState = transactionView\.status/);
  assert.match(app, /queueControlDrafts/);
  assert.match(queueView, /dirty && document\.activeElement === control && !force/);
  assert.match(app, /function handleProfileSettingsChange\(\{ profileId, changedKeys = \[\] \}\)/);
  assert.match(app, /forceControlIds: getControlIdsForSettingKeys\(changedKeys\)/);
  assert.doesNotMatch(app, /forceControlIds: getControlIdsForSettings\(effectiveSettings \|\| \{\}\)/);
  const updateSettings = app.slice(
    app.indexOf("async function updateProfileSettings"),
    app.indexOf("async function closeSystem"),
  );
  assert.match(updateSettings, /profileSettingsClient\.enqueue\(profileId, nextSettings/);
  assert.doesNotMatch(updateSettings, /beginProfileSettingsUpdate|rollbackProfileSettingsUpdate|requestSettings/);
  assert.doesNotMatch(app, /\["0\.5%经验保护门槛"/);
  assert.match(guardView, /有经验动作暂停，无经验动作继续/);
  assert.doesNotMatch(app, /固定\s*2000/);
  assert.match(styles, /\.experience-guard-panel/);
  assert.match(styles, /\.experience-guard-panel\.blocked/);
  assert.match(styles, /\.experience-guard-percent-control/);
  assert.match(styles, /\.experience-guard-queue-card \.experience-guard-panel/);
  assert.match(styles, /\.queue-matrix\s*>\s*\.queue-empty\s*{[^}]*grid-column:\s*1\s*\/\s*-1/s);
});

test("system UI polling refreshes only the lightweight summary without fetching full logs separately", async () => {
  const app = await readAppSource();

  assert.match(app, /gardenData: status\.projection\?\.garden \|\| null/);
  assert.match(app, /orderData: status\.projection\?\.order \|\| null/);
  assert.match(app, /logs: \[\]/);
  const liveRefresh = app.slice(
    app.indexOf("async function refreshLive"),
    app.indexOf("async function loadProfileStatus"),
  );
  assert.match(liveRefresh, /fetchProfileStatus\(profileId, \{[^}]*etag:/);
  assert.doesNotMatch(liveRefresh, /full:\s*true/);
  assert.match(liveRefresh, /loadExperienceGuard: false/);
  assert.doesNotMatch(app, /api\(`\/api\/profiles\/\$\{encodeURIComponent\(profileId\)\}\/logs`\)/);
});

test("system UI keeps per-profile run badges without bulk controls", async () => {
  const app = await readAppSource();
  const collections = await readFile("work/system/public/keyed-collections-view.js", "utf8");
  const index = await readFile("work/system/public/index.html", "utf8");
  const styles = await readStylesSource();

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
  const app = await readAppSource();

  assert.match(app, /function getCurrentStatusStaleInfo\(/);
  assert.match(app, /function parseStatusTime\(/);
  assert.match(app, /最近状态早于本次启动\/退出，查看日志/);
  assert.match(app, /const staleStatus = getCurrentStatusStaleInfo\(\)/);
  assert.match(app, /!getCurrentStatusStaleInfo\(\)\s*&&\s*stopped\?\.reason === "session-expired"/s);
});

test("system UI keeps cyclic-note queue label out of fixed module groups", async () => {
  const app = await readAppSource();

  assert.doesNotMatch(app, /common:\s*\[[\s\S]*?label:\s*["']花笺集芳["'][\s\S]*?\]/);
  assert.doesNotMatch(app, /secondary:\s*\[[\s\S]*?label:\s*["']花笺集芳["'][\s\S]*?\]/);
});

test("system UI builds the fixed queue dashboard through the area lookup helper", async () => {
  const [app, queueView] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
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
  const app = await readAppSource();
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
  assert.match(app, /if \(nextTab === "team-orders"\) \{[\s\S]*renderTeamOrders\(\);[\s\S]*loadCurrentProfileTeamOrders/s);
});

test("system UI includes cyclic note queue renderer hook", async () => {
  const [app, collectionsView] = await Promise.all([
    readAppSource(),
    readFile("work/system/public/queue-collections-view.js", "utf8"),
  ]);

  assert.match(app, /function buildCyclicNoteQueueView\(/);
  assert.match(app, /queueCollections\.renderCyclicNote\(/);
  assert.match(collectionsView, /function createCyclicNoteCard\(/);
  assert.match(collectionsView, /data-cyclic-note-task-key/);
});

test("system UI keeps cyclic story in its named tab with three concise submission panels", async () => {
  const [app, queueView, cyclicView] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
    readFile("work/system/public/cyclic-story-view.js", "utf8"),
  ]);

  assert.match(app, /activities:\s*\[[\s\S]*area:\s*"莳花纪闻"[\s\S]*\]/s);
  assert.doesNotMatch(app, /function shouldShowCyclicStoryQueueCard\(/);
  assert.match(app, /cyclicStory:\s*buildCyclicStoryView\(cyclicStoryRow, state\.gardenData\?\.cyclicStory,\s*\{[\s\S]*autoSubmitEnabled[\s\S]*onlyHighestExperienceEnabled[\s\S]*hasProfile[\s\S]*\}\)/);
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
  for (const copy of ["冷却", "规则：仅阶段2；冷却结束且库存充足时提交；每轮最多3单，不刷新/付费", "只做最高经验订单", "任一单冷却时整轮等待", "花朵 ID", "本单只消耗这一种花", "需求/库存", "残页", "经验", "金币"]) {
    assert.match(cyclicView, new RegExp(copy.replace("/", "\\/")));
  }
  assert.doesNotMatch(cyclicView, /innerHTML|outerHTML|replaceChildren/);
});

test("system UI wires cyclic story auto submit toggle to profile settings", async () => {
  const app = await readAppSource();

  assert.match(app, /event\.target\?\.id === "cyclicStoryAutoSubmitToggle"/);
  assert.match(app, /updateProfileSettings\(\s*\{\s*autoSubmitCyclicStoryOrders:\s*event\.target\.checked\s*\},\s*\{\s*successMessage/);
  assert.match(app, /autoSubmitCyclicStoryOrders:\s*"cyclicStoryAutoSubmitToggle"/);
  const changeHandler = app.match(/document\.addEventListener\("change", \(event\) => \{([\s\S]*?)\n\}\);/u)?.[1] || "";
  assert.match(changeHandler, /event\.target\?\.id === "cyclicStoryAutoSubmitToggle"/);
});

test("system UI wires cyclic story highest experience toggle to profile settings", async () => {
  const app = await readAppSource();

  assert.match(app, /event\.target\?\.id === "cyclicStoryOnlyHighestExperienceToggle"/);
  assert.match(app, /updateProfileSettings\(\s*\{\s*cyclicStoryOnlyHighestExperienceOrder:\s*event\.target\.checked\s*\},\s*\{\s*successMessage/);
  assert.match(app, /cyclicStoryOnlyHighestExperienceOrder:\s*"cyclicStoryOnlyHighestExperienceToggle"/);
  const changeHandler = app.match(/document\.addEventListener\("change", \(event\) => \{([\s\S]*?)\n\}\);/u)?.[1] || "";
  assert.match(changeHandler, /event\.target\?\.id === "cyclicStoryOnlyHighestExperienceToggle"/);
});

test("system UI keeps cyclic story highest experience as a child of auto submit", async () => {
  const [app, cyclicView, styles] = await Promise.all([
    readAppSource(),
    readFile("work/system/public/cyclic-story-view.js", "utf8"),
    readStylesSource(),
  ]);

  assert.match(app, /key === "cyclicStoryOnlyHighestExperienceOrder"/);
  assert.match(app, /profile\?\.settings\?\.autoSubmitCyclicStoryOrders === false/);
  assert.match(cyclicView, /onlyHighestExperienceDisabled: !options\?\.hasProfile \|\| !autoSubmitEnabled/);
  assert.match(cyclicView, /任一当前订单冷却时整轮等待；最高经验单缺库存不降级/);
  assert.match(styles, /\.cyclic-story-highest-experience-switch\s*\{(?=[^}]*margin-left:\s*16px)(?=[^}]*min-width:\s*0)[^}]*\}/s);
  assert.match(styles, /\.cyclic-story-highest-experience-switch\s*>\s*span\s*\{(?=[^}]*display:\s*grid)(?=[^}]*gap:\s*2px)[^}]*\}/s);
});

test("system UI projects the cyclic-note card for every normal status snapshot", async () => {
  const app = await readAppSource();
  const visibilitySource = app.slice(
    app.indexOf("function shouldShowCyclicNoteQueueCard"),
    app.indexOf("function getExperienceGuardStopInfo"),
  );
  const phaseOneExistingState = {
    status: { ok: true },
    gardenData: {
      cyclicNote: {
        exists: true,
        phase: 1,
        active: false,
        score: 35,
        scoreLimit: 80,
        phaseEndMs: 2,
        phaseRemainingMs: 60_000,
        timeTrusted: true,
        taskSlots: [{ slotIndex: 1 }, { slotIndex: 2 }, { slotIndex: 3 }],
      },
    },
  };

  assert.match(app, /function shouldShowCyclicNoteQueueCard\(/);
  assert.match(app, /const cyclicNote = state\.gardenData\?\.cyclicNote/);
  assert.match(app, /const statusOk = state\.status\?\.ok === true/);
  assert.match(app, /return statusOk \|\| cyclicNote\?\.active === true \|\| byArea\.has\("花笺集芳"\)/);
  assert.match(app, /cyclicNote\?\.active/);
  assert.match(app, /(byArea\.has\(\s*["']花笺集芳["']\s*\)|area\s*={1,3}\s*["']花笺集芳["'])/);
  assert.equal(vm.runInNewContext(
    `${visibilitySource}; shouldShowCyclicNoteQueueCard(new Map())`,
    { state: phaseOneExistingState },
  ), true);
  assert.equal(vm.runInNewContext(
    `${visibilitySource}; shouldShowCyclicNoteQueueCard(new Map())`,
    { state: { ...phaseOneExistingState, status: { ok: false } } },
  ), false);
});

test("system UI keeps a phase-one existing cyclic note with three slots visible", async () => {
  const app = await readAppSource();
  const builderSource = app.slice(
    app.indexOf("function buildCyclicNoteQueueView"),
    app.indexOf("function buildOrdinaryResidentSlotsView"),
  );
  const phaseOneExistingState = {
    status: { ok: true },
    gardenData: {
      cyclicNote: {
        exists: true,
        phase: 1,
        active: false,
        score: 35,
        scoreLimit: 80,
        phaseEndMs: 2,
        phaseRemainingMs: 60_000,
        timeTrusted: true,
        taskSlots: [{ slotIndex: 1 }, { slotIndex: 2 }, { slotIndex: 3 }],
      },
    },
  };

  assert.match(app, /const cyclicNote = row\?\.cyclicNote \|\| state\.gardenData\?\.cyclicNote \|\| \{\}/);
  assert.match(app, /const taskSlots = Array\.isArray\(cyclicNote\.taskSlots\) \? cyclicNote\.taskSlots : \[\]/);
  assert.match(app, /Array\.from\(\{ length: 3 \}, \(_, index\) => taskSlots\[index\] \|\| \(/);
  assert.match(app, /const phaseText = cyclicNote\.phaseText \|\| cyclicNotePhaseText\(cyclicNote\.phase\)/);
  assert.match(app, /\? formatPhaseRemaining\(cyclicNote\.phaseRemainingMs\)\s*:\s*"--:--"/);
  const view = vm.runInNewContext(`${builderSource}; buildCyclicNoteQueueView(null)`, {
    state: phaseOneExistingState,
    currentProfile: () => null,
    canMutateProfileSettings: () => false,
    valueOrDash: (value) => value == null ? "-" : String(value),
    formatPair: (current, total) => total == null ? String(current) : `${current}/${total}`,
    formatPhaseRemaining: () => "0天00时01分00秒",
  });
  assert.deepEqual(Array.from(view.tasks, (task) => task.slotIndex), [1, 2, 3]);
  assert.equal(view.phase, "预告期（阶段1）");
  assert.equal(view.phaseRemaining, "0天00时01分00秒");
  assert.equal(view.score, "35/80");
  const untrustedView = vm.runInNewContext(`${builderSource}; buildCyclicNoteQueueView(null)`, {
    state: {
      ...phaseOneExistingState,
      gardenData: {
        cyclicNote: { ...phaseOneExistingState.gardenData.cyclicNote, timeTrusted: false },
      },
    },
    currentProfile: () => null,
    canMutateProfileSettings: () => false,
    valueOrDash: (value) => value == null ? "-" : String(value),
    formatPair: () => "-",
    formatPhaseRemaining: () => "不应调用",
  });
  assert.equal(untrustedView.phaseRemaining, "--:--");
});

test("system UI does not expose forbidden cyclic-note action names", async () => {
  const app = await readAppSource();
  const index = await readFile("work/system/public/index.html", "utf8");
  const forbiddenActionNames = [
    "recvTaskRwd",
    "cyclicNoteRecvTaskRwd",
    "cyclicNoteEnter",
    "autoReceiveCyclic",
  ];

  assert.match(index, /data-queue-tab="cyclic-note"/);
  for (const action of forbiddenActionNames) {
    assert.doesNotMatch(app, new RegExp(action));
  }
});

test("system UI disables duplicate task actions and only reports start after an active PID exists", async () => {
  const app = await readAppSource();

  assert.match(app, /pendingAction/);
  assert.match(app, /const actionProfileId = profile\.id/);
  assert.match(app, /getProfileRun\(actionProfileId\)/);
  assert.match(app, /启动失败：会话失效，请先验证账号/);
  assert.match(app, /启动失败：未检测到运行中的任务/);
  assert.match(app, /Number\(result\?\.exitCode \?\? 0\) !== 0/);
  assert.doesNotMatch(app, /start:\s*"循环已启动。"/);
});

test("system UI guards refresh generations so stale polling cannot overwrite action state", async () => {
  const app = await readAppSource();

  assert.match(app, /let refreshGeneration = 0/);
  assert.match(app, /function beginRefreshGeneration\(/);
  assert.match(app, /function isCurrentRefreshGeneration\(/);
  assert.match(app, /const snapshot = \{/);
  assert.match(app, /if \(!isCurrentRefreshGeneration\(generation\)\) return false/);
  assert.match(app, /Object\.assign\(state, snapshot\)/);
});

test("system UI separates successful action posts from post-action refresh failures", async () => {
  const app = await readAppSource();

  assert.match(app, /async function refreshAfterAction\(/);
  assert.match(app, /操作已提交，但状态刷新失败/);
  assert.match(app, /const refreshOk = await refreshAfterAction\(\)/);
  assert.match(app, /showToast\(refreshOk \? "验证账号通过，已更新最近验证时间。" : "验证账号已提交成功，状态刷新失败，请稍后刷新。"\)/);
});

test("system UI polls after start until the same profile is active or a same-start exit appears", async () => {
  const app = await readAppSource();

  assert.match(app, /async function waitForStartOutcome\(/);
  assert.match(app, /const START_CONFIRM_POLL_ATTEMPTS = 8/);
  assert.match(app, /const START_CONFIRM_POLL_INTERVAL_MS = 500/);
  assert.match(app, /lastExit\?\.startedAt === result\?\.startedAt/);
  assert.match(app, /return \{ state: "running", run \}/);
  assert.match(app, /return \{ state: "exited", lastExit \}/);
});

test("system UI reports validation session expiry as credential refresh instead of another validation", async () => {
  const app = await readAppSource();
  const collections = await readFile("work/system/public/keyed-collections-view.js", "utf8");

  assert.match(app, /formatValidationErrorMessage/);
  assert.match(app, /验证失败：会话已过期，请重新导入最新凭据/);
  assert.match(app, /state: "expired", label: "会话失效"/);
  assert.match(collections, /expiredDetail = createTextLeaf\(document, "span", "需重导凭据"\)/);
  assert.match(collections, /record\.expiredDetail, "hidden", view\.runState !== "expired"/);
  assert.doesNotMatch(app, /state\.validationError = err\.message \|\| "验证失败，请重新导入凭据。"/);
});

test("system UI explicitly rearms the selected account with fresh revision and never auto-retries conflicts", async () => {
  const [app, queueView] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
  ]);

  assert.match(queueView, /experienceGuardRearmButton/);
  assert.match(queueView, /onExperienceGuardRearm/);
  assert.match(app, /async function rearmCurrentExperienceGuard\(/);
  assert.match(app, /const actionProfileId = profile\.id/);
  assert.match(app, /api\(`\/api\/profiles\/\$\{encodedProfileId\}\/experience-guard`\)/);
  assert.match(app, /expectedStateRevision:\s*guardState\.stateRevision/);
  assert.match(app, /confirm:\s*true/);
  assert.match(app, /state\.selectedProfileId !== actionProfileId/);
  assert.match(app, /状态已更新，请查看最新状态后重新确认/);
  assert.doesNotMatch(app, /currentStateRevision[\s\S]{0,240}method:\s*"POST"/);
  assert.match(app, /已提交，等待(?:下一次)?实时等级确认/);
  assert.doesNotMatch(app, /重新布防已解除/);
});

test("experience guard rearm click posts the freshly fetched account revision", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    guardControls: [
      refreshRaceExperienceGuard(6),
      refreshRaceExperienceGuard(7),
      refreshRaceExperienceGuard(7, { pending: true }),
    ],
  });
  const button = findRefreshRaceById(
    harness.document.getElementById("queueMatrix"),
    "experienceGuardRearmButton",
  );
  assert.ok(button);
  assert.equal(button.hidden, false);
  assert.equal(button.disabled, false);

  button.click();
  await flushRefreshRaceTasks();
  await flushRefreshRaceTasks();

  const posts = harness.requests.filter((request) => (
    request.method === "POST"
    && request.pathname === "/api/profiles/p1/experience-guard"
  ));
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].body, {
    confirm: true,
    expectedStateRevision: 7,
  });
  assert.match(harness.confirmMessages[0], /账号 p1/);
  assert.match(harness.confirmMessages[0], /当前记录：20/);
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, "等待权威确认");
});

test("experience guard rearm cancellation sends no mutation", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    guardControls: [refreshRaceExperienceGuard(6), refreshRaceExperienceGuard(7)],
    confirmAnswers: [false],
  });
  const button = findRefreshRaceById(
    harness.document.getElementById("queueMatrix"),
    "experienceGuardRearmButton",
  );

  button.click();
  await flushRefreshRaceTasks();

  assert.equal(harness.confirmMessages.length, 1);
  assert.equal(harness.requests.filter((request) => request.method === "POST").length, 0);
});

test("experience guard rearm stays hidden for a non-recoverable invalid state even when breached", async (t) => {
  const guardControl = refreshRaceExperienceGuard(7);
  guardControl.state.invalid = true;
  guardControl.state.invalidReason = "experience-guard-account-identity-mismatch";
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    guardControls: [guardControl],
  });
  const button = findRefreshRaceById(
    harness.document.getElementById("queueMatrix"),
    "experienceGuardRearmButton",
  );

  assert.ok(button);
  assert.equal(button.hidden, true);
  assert.equal(harness.requests.filter((request) => request.method === "POST").length, 0);
});

test("experience guard rearm conflict refreshes state and never retries the mutation", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    guardControls: [
      refreshRaceExperienceGuard(6),
      refreshRaceExperienceGuard(7),
      refreshRaceExperienceGuard(8),
    ],
    guardPostStatus: 409,
  });
  const button = findRefreshRaceById(
    harness.document.getElementById("queueMatrix"),
    "experienceGuardRearmButton",
  );

  button.click();
  await flushRefreshRaceTasks();
  await flushRefreshRaceTasks();

  const posts = harness.requests.filter((request) => (
    request.method === "POST"
    && request.pathname === "/api/profiles/p1/experience-guard"
  ));
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].body, { confirm: true, expectedStateRevision: 7 });
  assert.equal(harness.guardGetCallCount(), 2);
  assert.match(
    harness.document.getElementById("toast").textContent,
    /状态已更新，请查看最新状态后重新确认；系统没有自动重试/,
  );
  assert.equal(button.disabled, false);
});

test("full refresh replaces a stale guard control before rendering the rearm button", async (t) => {
  const normalGuard = refreshRaceExperienceGuard(8, { breached: false });
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    guardControls: [refreshRaceExperienceGuard(7), normalGuard],
  });
  const button = findRefreshRaceById(
    harness.document.getElementById("queueMatrix"),
    "experienceGuardRearmButton",
  );
  assert.equal(button.hidden, false);

  harness.document.getElementById("refreshButton").click();
  await flushRefreshRaceTasks();

  assert.equal(button.hidden, true);
});

test("unresolved settlement is shown as pending reconciliation, not experience defense", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    guardControls: [refreshRaceExperienceGuard(7, {
      invalid: true,
      invalidReason: "experience-guard-settlement-unresolved",
    })],
  });
  const button = findRefreshRaceById(
    harness.document.getElementById("queueMatrix"),
    "experienceGuardRearmButton",
  );

  assert.equal(button.hidden, false);
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, "待核对未决请求");
});
