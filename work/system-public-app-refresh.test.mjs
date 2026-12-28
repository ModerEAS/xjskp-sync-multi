import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { readAppSource, readQueueDashboardSource, readStylesSource } from "./fixtures/public-source-bundle.mjs";
import { actionLogNodeIds, canonicalSettingsControls, createRefreshRaceHarness, RefreshRaceDocument, RefreshRaceElement, refreshRaceProfile, refreshRaceRuntime, refreshRaceExperienceGuard, findRefreshRaceById, findRefreshRaceByAttribute, findRefreshRaceByProfileId, refreshRaceJsonResponse, refreshRaceDeferred, flushRefreshRaceTasks } from "./fixtures/public-app-test-harness.mjs";

test("unresolved settlement recovery is account-bound, explicit, and never retries harvest", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    guardControls: [refreshRaceExperienceGuard(7, {
      invalid: true,
      invalidReason: "experience-guard-settlement-unresolved",
      pendingSettlement: {
        requestId: "pending-harvest",
        iface: "gs.usrLand.harvest",
        actionArgs: { landId: 1028 },
        actionEvidence: {
          land: {
            landId: 1028,
            snapshot: { landId: 1028, flowerId: 23001, state: 3, harvestCnt: 1 },
          },
        },
      },
    })],
  });
  const button = findRefreshRaceById(
    harness.document.getElementById("queueMatrix"),
    "experienceGuardRearmButton",
  );

  assert.equal(button.disabled, false);
  assert.equal(button.textContent, "确认恢复未决收益");
  button.click();
  await flushRefreshRaceTasks();
  await flushRefreshRaceTasks();

  const recoveryPosts = harness.requests.filter((request) => (
    request.method === "POST"
    && request.pathname === "/api/profiles/p1/experience-guard/recover-settlement"
  ));
  assert.equal(recoveryPosts.length, 1);
  assert.deepEqual(recoveryPosts[0].body, {
    confirm: true,
    expectedStateRevision: 7,
    pendingRequestId: "pending-harvest",
  });
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, "等待未决结算核对");
  assert.match(
    harness.confirmMessages[0],
    /不会自动重试收获/,
  );
});

test("legacy unresolved settlement exposes a stopped-account manual unlock with an audit reason", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    guardControls: [refreshRaceExperienceGuard(7, {
      invalid: true,
      invalidReason: "experience-guard-settlement-unresolved",
      pendingSettlement: {
        requestId: "pending-harvest",
        iface: "gs.usrLand.harvest",
        actionArgs: { landId: 1028 },
      },
    })],
  });
  const button = findRefreshRaceById(
    harness.document.getElementById("queueMatrix"),
    "experienceGuardRearmButton",
  );

  assert.equal(button.disabled, false);
  assert.equal(button.textContent, "人工解除历史锁");
  button.click();
  await flushRefreshRaceTasks();
  await flushRefreshRaceTasks();

  const resolutionPosts = harness.requests.filter((request) => (
    request.method === "POST"
    && request.pathname === "/api/profiles/p1/experience-guard/resolve-legacy-settlement"
  ));
  assert.equal(resolutionPosts.length, 1);
  assert.deepEqual(resolutionPosts[0].body, {
    confirm: true,
    legacyUnverified: true,
    expectedStateRevision: 7,
    pendingRequestId: "pending-harvest",
    operatorReason: "用户停止后遗留请求缺少执行前快照；人工接受远端可能已执行的不确定性，仅解除当前经验保护锁，不自动重试收益。",
  });
  assert.match(harness.confirmMessages[0], /无法证明请求未发送/);
  assert.match(harness.confirmMessages[0], /不会自动重试收获/);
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

test("5000ms polling refreshes runtime and the operation log together", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
  });
  const baselineCount = harness.requests.length;

  await harness.intervals[0].callback();
  const polled = harness.requests.slice(baselineCount).map((request) => request.pathname);

  // 操作日志与 runtime 在同一 tick 内串行刷新，不额外读 status。
  assert.deepEqual(polled, ["/api/runtime", "/api/profiles/p1/action-log"]);
});

test("steady polling does not request selected profile status", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
  });
  const baselineCount = harness.requests.length;

  await harness.intervals[0].callback();

  assert.deepEqual(
    harness.requests.slice(baselineCount).map((request) => request.pathname),
    ["/api/runtime", "/api/profiles/p1/action-log"],
  );
});

test("console keeps one global light timer and no profile-local status timer", async () => {
  const app = await readAppSource();

  assert.equal((app.match(/\bsetInterval\(/g) || []).length, 1);
  assert.match(app, /setInterval\(\(\) => guardedRefreshLive\(\{\s*silent:\s*true\s*\}\)\.catch\(\(\) => \{\}\),\s*5000\)/);
  assert.doesNotMatch(app, /setInterval\([\s\S]{0,240}\bprofileId\b/);
});

test("first open and manual refresh carry distinct full-read triggers", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
  });
  const firstOpen = harness.requests.find((request) => request.pathname === "/api/profiles/p1/status");
  assert.match(firstOpen?.search || "", /full=1/);
  assert.match(firstOpen?.search || "", /trigger=first-open/);

  harness.document.getElementById("refreshButton").click();
  await flushRefreshRaceTasks();
  const manualRefresh = harness.requests
    .filter((request) => request.pathname === "/api/profiles/p1/status")
    .at(-1);
  assert.match(manualRefresh?.search || "", /trigger=manual-refresh/);
});

test("account switch performs one full read with the account-switch trigger", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1"), refreshRaceProfile("p2")],
  });
  const p2Card = findRefreshRaceByProfileId(
    harness.document.getElementById("profileItems"),
    "p2",
  );
  assert.ok(p2Card);

  p2Card.click();
  await flushRefreshRaceTasks();

  const p2Reads = harness.requests.filter((request) => (
    request.pathname === "/api/profiles/p2/status"
    && /full=1/.test(request.search)
  ));
  assert.equal(p2Reads.length, 1);
  assert.match(p2Reads[0].search, /trigger=account-switch/);
});

test("runtime transport failure is visible and recovery performs one full read", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    failRuntimeCalls: [2],
  });

  await harness.intervals[0].callback();
  assert.equal(harness.document.getElementById("riskStatusValue").textContent, "状态不再实时");

  await harness.intervals[0].callback();
  await flushRefreshRaceTasks();
  const recoveredReads = harness.requests.filter((request) => (
    request.pathname === "/api/profiles/p1/status"
    && /trigger=browser-reconnect/.test(request.search)
  ));
  assert.equal(recoveredReads.length, 1);

  await harness.intervals[0].callback();
  await flushRefreshRaceTasks();
  assert.equal(
    harness.requests.filter((request) => /trigger=browser-reconnect/.test(request.search)).length,
    1,
  );
});

test("ordinary action refreshes runtime only and does not read profile status", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
  });
  const baselineCount = harness.requests.length;

  harness.document.getElementById("onceButton").click();
  await flushRefreshRaceTasks();
  await flushRefreshRaceTasks();

  const actionRequests = harness.requests.slice(baselineCount).map((request) => request.pathname);
  assert.equal(actionRequests.includes("/api/profiles/p1/status"), false);
  assert.equal(actionRequests.includes("/api/runtime"), true);
});

test("start waits for first artifact completion before one first-complete full read", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    startArtifactReadyAfterRuntimeCalls: 4,
    runTimersImmediately: true,
  });
  const baselineCount = harness.requests.length;

  harness.document.getElementById("startButton").click();
  for (let index = 0; index < 8; index += 1) await flushRefreshRaceTasks();

  const statusReads = harness.requests.slice(baselineCount).filter((request) => (
    request.pathname === "/api/profiles/p1/status"
  ));
  assert.equal(statusReads.length, 1);
  assert.match(statusReads[0].search, /full=1/);
  assert.match(statusReads[0].search, /trigger=first-complete/);
});

test("full refresh clears the previous account flower rack when the replacement account status fails", async (t) => {
  const profileA = refreshRaceProfile("p1");
  profileA.settings.flowerRackTargetArtId = 305101;
  const harness = await createRefreshRaceHarness(t, {
    profilesResponses: [[profileA], [refreshRaceProfile("p2")]],
    p1FlowerRack: {
      recommendedArts: [
        { artId: 300307, label: "300307(云纹瓶+红玫瑰)", salePrice: 900, rackGold: 21600 },
      ],
      targetArt: {
        artId: 305101,
        salePrice: 200,
        rackGold: 4800,
        recipe: {
          materials: [
            { kind: "vase", itemName: "青瓷瓶", needPerArt: 1 },
            { kind: "flower", itemName: "红玫瑰", needPerArt: 1 },
          ],
        },
      },
    },
    failP2Status: true,
  });
  const select = findRefreshRaceById(
    harness.document.getElementById("queueMatrix"),
    "flowerRackTargetSelect",
  );
  assert.equal(select.value, "305101");
  assert.deepEqual(
    select.children.map((option) => option.textContent),
    [
      "不自动上架",
      "云纹瓶+红玫瑰【双倍每架2万1600金币】",
      "青瓷瓶+红玫瑰【双倍每架4800金币】",
    ],
  );
  // 显示文本改为真实名称在前，但 option value 仍是原 artId，选中项回显不变。
  assert.deepEqual(
    select.children.map((option) => option.getAttribute("value")),
    ["", "300307", "305101"],
  );

  harness.document.getElementById("refreshButton").click();
  await flushRefreshRaceTasks();
  await flushRefreshRaceTasks();

  assert.equal(select.value, "");
  assert.deepEqual(
    select.children.map((option) => option.textContent),
    ["不自动上架"],
  );
  assert.deepEqual(
    select.children.map((option) => option.getAttribute("value")),
    [""],
  );
  assert.equal(
    harness.requests.some((request) => request.method === "POST" && request.pathname.endsWith("/settings")),
    false,
  );
});

test("team-order archive loads only after its tab is selected", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    exposeQueueTabs: true,
  });
  assert.equal(harness.requests.some((request) => request.pathname.includes("/team-orders?")), false);

  harness.document.queueTab("team-orders").click();
  await flushRefreshRaceTasks();

  assert.equal(
    harness.requests.filter((request) => request.pathname.includes("/team-orders?")).length,
    1,
  );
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

test("validate success refreshes the profile list so start recovers without a page reload", async (t) => {
  // 回归：扫码/验证只刷 runtime 时，state.profiles 里的 serverIdx 一直是旧值，
  // canRunNow 恒为 false → “启动循环”按钮永久灰，必须整页刷新才恢复。
  const staleProfile = refreshRaceProfile("p1");
  delete staleProfile.serverIdx;
  const harness = await createRefreshRaceHarness(t, {
    profilesResponses: [[staleProfile], [refreshRaceProfile("p1")]],
  });
  const startButton = harness.document.getElementById("startButton");
  const validateButton = harness.document.getElementById("validateProfileButton");
  assert.equal(startButton.disabled, true, "缺少 serverIdx 时“启动循环”应为禁用态");
  assert.equal(validateButton.disabled, false, "凭据完整的账号应允许验证");

  const baselineCount = harness.requests.length;
  validateButton.click();
  for (let index = 0; index < 8; index += 1) await flushRefreshRaceTasks();

  const actionRequests = harness.requests.slice(baselineCount);
  const validateIndex = actionRequests.findIndex((request) => (
    request.pathname === "/api/profiles/p1/validate" && request.method === "POST"
  ));
  assert.ok(validateIndex >= 0, "验证按钮必须 POST /api/profiles/:id/validate");
  const profilesRefreshIndex = actionRequests.findIndex((request, index) => (
    index > validateIndex && request.pathname === "/api/profiles" && request.method === "GET"
  ));
  assert.ok(
    profilesRefreshIndex > validateIndex,
    "验证成功后必须重新拉取 /api/profiles：只刷 runtime 不会更新 serverIdx，启动按钮会永久灰",
  );
  assert.equal(startButton.disabled, false, "验证成功后“启动循环”应恢复可用，无需整页刷新");
  assert.match(harness.document.getElementById("toast").textContent, /验证账号通过/);
});

test("long start shows pending copy, disables every action, and clears pending at the confirmation timeout", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    holdStartAction: true,
    runTimersImmediately: true,
  });
  const startButton = harness.document.getElementById("startButton");
  const stopButton = harness.document.getElementById("stopButton");
  const onceButton = harness.document.getElementById("onceButton");
  const ordersButton = harness.document.getElementById("ordersButton");
  const taskMode = harness.document.getElementById("taskMode");
  assert.equal(startButton.disabled, false, "有 serverIdx 且未运行时启动按钮应可用");

  startButton.click();
  await flushRefreshRaceTasks();

  assert.equal(startButton.disabled, true, "启动请求进行中必须禁用启动按钮");
  assert.equal(stopButton.disabled, true, "启动请求进行中必须禁用停止按钮");
  assert.equal(onceButton.disabled, true, "启动请求进行中必须禁用执行一轮");
  assert.equal(ordersButton.disabled, true, "启动请求进行中必须禁用查询订单");
  assert.equal(taskMode.textContent, "正在启动…", "状态行必须提示正在启动，避免用户以为卡死");
  assert.match(
    harness.document.getElementById("toast").textContent,
    /正在启动任务，约需 10 秒/,
    "启动期间必须给出耗时提示",
  );

  harness.releaseHeldStart();
  for (let index = 0; index < 30; index += 1) await flushRefreshRaceTasks();

  assert.notEqual(taskMode.textContent, "正在启动…", "启动确认超时后必须清理 pending 文案");
  assert.equal(stopButton.disabled, false, "pending 清理后必须能停止已启动的任务");
  assert.equal(startButton.disabled, true, "已有运行中的任务时启动按钮保持禁用");
});

test("failed start clears pending state and restores the action buttons", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    failStartAction: true,
  });
  const startButton = harness.document.getElementById("startButton");
  const taskMode = harness.document.getElementById("taskMode");

  startButton.click();
  for (let index = 0; index < 8; index += 1) await flushRefreshRaceTasks();

  assert.notEqual(taskMode.textContent, "正在启动…", "启动失败后必须清理 pending 文案");
  assert.equal(startButton.disabled, false, "启动失败后按钮必须恢复可用，不能永久灰");
  assert.match(harness.document.getElementById("toast").textContent, /start request failed/);
});

test("full queue render keeps the cyclic-note child disabled when its parent is off", async (t) => {
  const profile = refreshRaceProfile("p1", {
    autoHandleCyclicNote: false,
    autoCompleteCyclicNoteHighestRewardTask: true,
  });
  const harness = await createRefreshRaceHarness(t, {
    profiles: [profile],
    p1Garden: {
      cyclicNote: {
        active: true,
        phase: 2,
        taskSlots: [],
      },
    },
  });
  const child = harness.document.getElementById("cyclicNoteNaturalCompletionToggle");
  assert.equal(child.checked, true);
  assert.equal(child.disabled, true);
});

test("console greys out unwired settings from the server settingAvailability fact", async (t) => {
  const profile = refreshRaceProfile("p1", {
    claimLevelSysReward: true,
    // 历史脏数据：文件里存着 true，但该键还没接线 ⇒ 界面必须显示为关。
    claimDailySignReward: true,
  });
  const harness = await createRefreshRaceHarness(t, {
    profiles: [profile],
    // 声明「设置可写」（协议版本一致），这样已接线开关必须是可点的；未接线开关仍必须灰显。
    sessionSettingsProtocolVersion: 2,
    settingAvailability: [
      {
        key: "claimLevelSysReward",
        label: "等级任务奖励补领",
        wired: true,
        probe: "claimLevelRewardsOnce",
        reason: "已接线",
      },
      {
        key: "claimDailySignReward",
        label: "每日签到",
        wired: false,
        probe: "runSignClaimRound",
        reason: "代码路径尚未接通",
      },
    ],
  });

  // 假 DOM 的 id 注册只在 setAttribute 时发生，控件用 .id= 赋值 ⇒ 必须从队列树里找真实节点。
  const queueMatrix = harness.document.getElementById("queueMatrix");
  const unwired = findRefreshRaceById(queueMatrix, "dailySignRewardToggle");
  assert.ok(unwired, "卡片里必须存在每日签到开关（不隐藏，只是灰显）");
  assert.equal(unwired.disabled, true, "未接线开关必须灰显不可点");
  assert.equal(unwired.checked, false, "未接线开关必须显示为关闭（不管存储值）");
  // 提示节点与开关在同一个 label 里（“旁边写明原因”）。
  const notice = findRefreshRaceByAttribute(
    unwired.parentNode,
    "data-queue-field",
    "dailySignRewardToggle-unwired",
  );
  assert.ok(notice, "未接线开关旁边必须写明原因");
  assert.equal(notice.textContent, "尚未接线，暂不可选");
  assert.equal(notice.hidden, false);

  // 已接线开关：按账号设置显示为开、可点、不显示原因。
  const wired = findRefreshRaceById(queueMatrix, "levelRewardSysToggle");
  assert.equal(wired.checked, true);
  assert.equal(wired.disabled, false);
  const wiredNotice = findRefreshRaceByAttribute(
    wired.parentNode,
    "data-queue-field",
    "levelRewardSysToggle-unwired",
  );
  assert.equal(wiredNotice.hidden, true);
});

test("console account delete button confirms, posts the delete endpoint, and clears the selected account", async () => {
  const [app, index, upperDashboardView] = await Promise.all([
    readAppSource(),
    readFile("work/system/public/index.html", "utf8"),
    readFile("work/system/public/upper-dashboard-view.js", "utf8"),
  ]);

  assert.match(index, /<button id="deleteProfileButton" class="danger">删除当前账号<\/button>/);
  assert.match(index, /id="resetCredentialsButton"[\s\S]{0,200}?id="deleteProfileButton"/);

  assert.match(app, /on\("deleteProfileButton", "click", \(\) => guarded\(deleteCurrentProfile\)\)/);
  assert.match(app, /async function deleteCurrentProfile\(\)/);
  assert.match(app, /deleteDisabled: !profile \|\| Boolean\(state\.pendingAction\)/);
  assert.match(
    app,
    /async function deleteCurrentProfile\(\)[\s\S]*?确定删除账号[\s\S]*?runtime\/system\/account-delete\/[\s\S]*?\/api\/profiles\/\$\{encodeURIComponent\(profile\.id\)\}\/delete[\s\S]*?body: \{ confirm: true \}[\s\S]*?state\.selectedProfileId = null[\s\S]*?clearSelectedProfileView\(\)[\s\S]*?refreshAfterAction\(\{ refreshProfiles: true \}\)[\s\S]*?showToast\(/,
  );

  assert.match(upperDashboardView, /"deleteProfileButton"/);
  assert.match(
    upperDashboardView,
    /setBooleanPropertyIfChanged\(nodes\.deleteProfileButton, "disabled", view\.deleteDisabled\)/,
  );
});
