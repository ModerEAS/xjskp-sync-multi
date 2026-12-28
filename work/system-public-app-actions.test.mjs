import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { readAppSource, readQueueDashboardSource, readStylesSource } from "./fixtures/public-source-bundle.mjs";
import { actionLogNodeIds, canonicalSettingsControls, createRefreshRaceHarness, RefreshRaceDocument, RefreshRaceElement, refreshRaceProfile, refreshRaceRuntime, refreshRaceExperienceGuard, findRefreshRaceById, findRefreshRaceByAttribute, findRefreshRaceByProfileId, refreshRaceJsonResponse, refreshRaceDeferred, flushRefreshRaceTasks } from "./fixtures/public-app-test-harness.mjs";

test("alipay login constants initialize before the module top-level await so early clicks never hit TDZ", async (t) => {
  // 回归：app.js 顶层 await（首屏初始化）之后才声明的 const，会在模块初始化挂起/中断期间
  // 被已绑定的事件处理器访问，抛 "Cannot access 'X' before initialization"。
  const app = await readAppSource();
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;
  const originalSetInterval = globalThis.setInterval;
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const document = new RefreshRaceDocument();
  const requests = [];
  globalThis.document = document;
  globalThis.setInterval = () => 0;
  globalThis.setTimeout = () => 0;
  globalThis.clearTimeout = () => {};
  globalThis.fetch = async (url, init = {}) => {
    const rawUrl = String(url);
    const [pathname] = rawUrl.split("?", 1);
    const method = init.method || "GET";
    requests.push({ pathname, method });
    if (pathname === "/api/session") return refreshRaceJsonResponse({ token: "test-session" });
    if (pathname === "/api/runtime") throw new Error("runtime unavailable");
    if (pathname === "/api/profiles") {
      return refreshRaceJsonResponse({ settingsProtocolVersion: 2, profiles: [] });
    }
    if (pathname === "/api/migration/legacy-credentials") {
      return refreshRaceJsonResponse({ exists: false, complete: false, missingFields: [] });
    }
    if (pathname === "/api/system/game-version") {
      return refreshRaceJsonResponse({ checking: false, comparison: "unknown" });
    }
    if (pathname === "/api/alipay-login/start" && method === "POST") {
      return refreshRaceJsonResponse({ sessionId: "session-1", phase: "opening", hasQr: false });
    }
    return refreshRaceJsonResponse({ message: `unexpected request ${method} ${pathname}` }, 404);
  };
  t.after(() => {
    globalThis.document = originalDocument;
    globalThis.fetch = originalFetch;
    globalThis.setInterval = originalSetInterval;
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  });

  // 首屏刷新会让模块顶层 await 挂起或抛错（后续顶层语句不再执行），
  // 但事件绑定已在 await 之前完成，此时点击扫码登录仍必须可用。
  await assert.rejects(
    import(`./system/public/app.js?tdz-regression=${Date.now()}-${Math.random()}`),
    /runtime unavailable/,
  );

  document.getElementById("alipayLoginButton").click();
  await flushRefreshRaceTasks();

  assert.doesNotMatch(
    document.getElementById("toast").textContent,
    /before initialization/,
    "模块初始化中断后点击扫码登录不应抛 TDZ 错误",
  );
  assert.ok(
    requests.some((request) => request.pathname === "/api/alipay-login/start" && request.method === "POST"),
    "扫码登录按钮应走通到启动接口",
  );

  const pollConstIndex = app.indexOf("const ALIPAY_LOGIN_POLL_MS");
  const terminalPhasesConstIndex = app.indexOf("const ALIPAY_LOGIN_TERMINAL_PHASES");
  const firstTopLevelAwaitIndex = app.search(/^await /m);
  assert.ok(pollConstIndex > 0, "缺少 ALIPAY_LOGIN_POLL_MS 常量");
  assert.ok(terminalPhasesConstIndex > pollConstIndex, "缺少 ALIPAY_LOGIN_TERMINAL_PHASES 常量");
  assert.ok(firstTopLevelAwaitIndex > 0, "缺少模块顶层 await 初始化语句");
  assert.ok(
    terminalPhasesConstIndex < firstTopLevelAwaitIndex,
    "扫码登录常量必须声明在模块顶层 await 之前，否则点击扫码登录会命中 TDZ",
  );
});

test("console exposes the operation log panel wired to the shared action log view", async () => {
  const [html, app, styles] = await Promise.all([
    readFile("work/system/public/index.html", "utf8"),
    readAppSource(),
    readStylesSource(),
  ]);

  for (const id of actionLogNodeIds) {
    const matches = html.match(new RegExp('id="' + id + '"', "g")) || [];
    assert.equal(matches.length, 1, id + " must exist exactly once");
  }
  assert.match(html, /<section id="actionLogPanel" class="action-log-panel"/);
  assert.match(html, /操作日志/);
  assert.match(html, /包含检查\/跳过/);
  assert.ok(
    html.indexOf('id="actionLogPanel"') > html.indexOf('class="monitor-panel"'),
    "操作日志面板必须排在自动化监控面板之后",
  );

  assert.match(app, /import \{ buildActionLogView, createActionLogRenderer \} from "\.\/action-log-view\.js"/);
  assert.match(app, /const actionLogView = createActionLogRenderer\(\$\)/);
  assert.match(app, /async function loadActionLog\(/);
  assert.match(app, /function renderActionLog\(/);
  assert.match(app, /function toggleActionLogChecks\(/);
  assert.match(app, /\/action-log\?/);
  assert.match(app, /includeChecks: state\.actionLog\.includeChecks \? "1" : "0"/);
  assert.match(app, /on\("actionLogToggleChecks", "change"/);
  assert.doesNotMatch(app, /\$\("actionLogList"\)[^\n]*innerHTML/);

  const renderAllBody = app.slice(app.indexOf("function renderAll()"));
  assert.match(
    renderAllBody.slice(0, 600),
    /renderActionLog\(\);/,
    "renderAll 必须渲染操作日志",
  );
  assert.match(styles, /\.action-log-panel\s*\{/);
  assert.match(styles, /\.action-log-row\[data-status="error"\] \.action-log-status/);
  assert.match(styles, /\.action-log-raw\s*\{/);
});

test("console stacks the wizard, task workspace, and operation log into three columns", async () => {
  const [html, styles] = await Promise.all([
    readFile("work/system/public/index.html", "utf8"),
    readStylesSource(),
  ]);

  const gridStart = html.indexOf('<section class="dashboard-grid">');
  const accountColumnStart = html.indexOf('<div class="console-column console-column-account">');
  const mainColumnStart = html.indexOf('<div class="console-column console-column-main">');
  const logColumnStart = html.indexOf('<div class="console-column console-column-log">');
  const actionLogStart = html.indexOf('id="actionLogPanel"');

  assert.ok(gridStart >= 0, "三栏容器 dashboard-grid 必须存在");
  assert.ok(accountColumnStart > gridStart, "左栏容器必须位于三栏容器内");
  assert.ok(mainColumnStart > accountColumnStart, "中栏容器必须排在左栏之后");
  assert.ok(logColumnStart > mainColumnStart, "右栏容器必须排在中栏之后");
  assert.ok(actionLogStart > logColumnStart, "操作日志面板必须放在右栏容器内");

  const leftColumn = html.slice(accountColumnStart, mainColumnStart);
  const middleColumn = html.slice(mainColumnStart, logColumnStart);
  const rightColumn = html.slice(logColumnStart, html.indexOf("</main>"));

  // 左栏：账号启动向导，保持原有 id 与内部结构
  assert.match(leftColumn, /<aside class="panel account-panel">/);
  for (const id of ["wizardPanel", "wizardBadge", "wizardTitle", "profiles", "profileItems"]) {
    assert.ok(leftColumn.includes('id="' + id + '"'), "左栏必须包含账号启动向导节点 " + id);
  }
  assert.doesNotMatch(
    leftColumn,
    /class="panel task-panel"|class="panel summary-panel"|class="monitor-panel"|id="actionLogPanel"/,
  );

  // 中栏：任务控制 → 状态摘要 → 自动化监控，自上而下
  const taskIndex = middleColumn.indexOf('<section class="panel task-panel">');
  const summaryIndex = middleColumn.indexOf('<aside class="panel summary-panel">');
  const monitorIndex = middleColumn.indexOf('<section class="monitor-panel">');
  assert.ok(taskIndex >= 0, "中栏必须包含任务控制面板");
  assert.ok(summaryIndex > taskIndex, "状态摘要必须排在任务控制之后");
  assert.ok(monitorIndex > summaryIndex, "自动化监控必须排在状态摘要之后");
  assert.doesNotMatch(middleColumn, /id="wizardPanel"|id="actionLogPanel"/);

  // 右栏：只放操作日志
  assert.match(rightColumn, /<section id="actionLogPanel" class="action-log-panel"/);
  assert.doesNotMatch(
    rightColumn,
    /class="panel account-panel"|class="panel task-panel"|class="panel summary-panel"|class="monitor-panel"/,
  );

  // 三栏网格：三条列轨道、栏间与栏内留白一致
  assert.match(
    styles,
    /\.dashboard-grid\s*{[^}]*grid-template-columns:\s*minmax\(280px,\s*clamp\(300px,\s*22vw,\s*360px\)\)\s+minmax\(0,\s*1fr\)\s+minmax\(320px,\s*clamp\(340px,\s*26vw,\s*480px\)\)/s,
  );
  // 栏间与栏内留白改用间距令牌（16px = --space-4）。
  assert.match(styles, /\.dashboard-grid\s*{[^}]*gap:\s*var\(--space-4\)/s);
  assert.match(styles, /\.console-column\s*{[^}]*display:\s*grid[^}]*gap:\s*var\(--space-4\)/s);

  // 操作日志栏限高并在面板内部滚动，避免整页被日志条数拉长
  assert.match(styles, /\.action-log-panel\s*{[^}]*max-height:\s*min\(760px,\s*calc\(100vh - 96px\)\)/s);
  assert.match(styles, /\.action-log-panel\s*{[^}]*margin-top:\s*0/s);
  assert.match(styles, /\.action-log-list\s*{[^}]*flex:\s*1\s+1\s+auto[^}]*overflow-y:\s*auto/s);
  // 右栏只有 360-480px 宽，日志行必须可换行，否则时间/状态等 nowrap 字段会被裁剪
  assert.match(styles, /\.action-log-row > summary\s*{[^}]*flex-wrap:\s*wrap/s);

  // 响应式降级：中屏左+中两栏、右栏通栏下移；窄屏单列堆叠
  const mediumStart = styles.indexOf("@media (max-width: 1399px)");
  const narrowStart = styles.indexOf("@media (max-width: 899px)", mediumStart);
  assert.ok(mediumStart > 0, "必须有 900-1400px 中屏降级 media query");
  assert.ok(narrowStart > mediumStart, "必须有 <900px 窄屏降级 media query");
  const mediumRules = styles.slice(mediumStart, narrowStart);
  const narrowRules = styles.slice(narrowStart);
  assert.match(
    mediumRules,
    /\.dashboard-grid\s*{[^}]*grid-template-columns:\s*minmax\(280px,\s*clamp\(300px,\s*30vw,\s*360px\)\)\s+minmax\(0,\s*1fr\)/s,
  );
  assert.match(mediumRules, /\.console-column-log\s*{[^}]*grid-column:\s*1\s*\/\s*-1/s);
  assert.match(narrowRules, /\.dashboard-grid\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s);
  assert.match(narrowRules, /\.action-log-panel\s*{[^}]*max-height:\s*min\(/s);
});

test("operation log polling asks for the newest entries and tolerates a failing endpoint", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
  });
  const baselineCount = harness.requests.length;

  await harness.intervals[0].callback();

  const requests = harness.requests.slice(baselineCount);
  assert.deepEqual(requests.map((request) => request.pathname), [
    "/api/runtime",
    "/api/profiles/p1/action-log",
    "/api/profiles/p1/status",
  ]);
  assert.match(requests[1].search, /limit=200/);
  assert.match(requests[1].search, /includeChecks=0/);
  assert.equal(requests[2].search, "");
  assert.equal(requests[2].headers["if-none-match"], "\"boot-etag\"");
  const errorNode = harness.document.getElementById("actionLogError");
  assert.equal(errorNode.hidden, false);
  assert.match(errorNode.textContent, /操作日志读取失败/);
});

test("operation log keeps the last rows when a later refresh fails", async (t) => {
  const entry = {
    key: "log#1",
    timeText: "21:54:11",
    cycle: 5,
    kindText: "丝绸订单",
    label: "提交装饰订单",
    status: "ok",
    statusText: "成功",
    check: false,
    effectsText: "经验 +495",
    raw: "{\"step\":\"specialOrderSubmitted\"}",
  };
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    actionLogResponses: [
      { body: { entries: [entry], totalEntries: 1, limit: 200, truncated: false, generatedAt: new Date().toISOString() } },
      { status: 500, message: "action log failed" },
    ],
  });

  await harness.intervals[0].callback();
  const list = harness.document.getElementById("actionLogList");
  assert.equal(list.children.length, 1);

  await harness.intervals[0].callback();

  assert.equal(list.children.length, 1, "失败刷新不得清空已读到的日志");
  const errorNode = harness.document.getElementById("actionLogError");
  assert.equal(errorNode.hidden, false);
  assert.match(errorNode.textContent, /操作日志读取失败/);
});

test("operation log checkbox reloads the same account with checks included", async (t) => {
  const harness = await createRefreshRaceHarness(t, {
    profiles: [refreshRaceProfile("p1")],
    actionLogResponses: [{ body: { entries: [], totalEntries: 0, limit: 200, truncated: false } }],
  });
  await harness.intervals[0].callback();
  const baselineCount = harness.requests.length;

  const toggle = harness.document.getElementById("actionLogToggleChecks");
  toggle.checked = true;
  for (const handler of toggle.listeners.get("change") || []) handler({ target: toggle });
  await flushRefreshRaceTasks();

  const request = harness.requests
    .slice(baselineCount)
    .find((item) => item.pathname === "/api/profiles/p1/action-log");
  assert.ok(request, "勾选后必须重新请求操作日志");
  assert.match(request.search, /includeChecks=1/);
});

test("system UI exposes the experience guard mode radio and saves it through the settings transaction client", async () => {
  const [app, queueView, guardView] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
    readFile("work/system/public/experience-guard-view.js", "utf8"),
  ]);

  // 卡片上是**单选**（两个选项 + 说明文案），不是布尔开关。
  // id 在卡片里出现两次（创建 input + label 的 for），只断言存在且被 createControl 创建。
  assert.match(queueView, /createControl\(\s*document,\s*"input",\s*"experienceGuardModeProtectInput"/s);
  assert.match(queueView, /createControl\(\s*document,\s*"input",\s*"experienceGuardModeFollowInput"/s);
  assert.match(queueView, /name: "experienceGuardMode"/);
  assert.match(queueView, /自动跟进模式（选项 C）/);
  assert.match(queueView, /保护模式（默认）/);
  // 「下一轮生效」提示必须存在（worker 每轮读设置文件，切换不是即时生效）。
  assert.match(app, /下一轮自动化循环生效/);
  // 一个设置键映射两个控件 id，事务状态/失败重渲染都要覆盖到两个 radio。
  assert.match(
    app,
    /experienceGuardMode: \[\s*"experienceGuardModeProtectInput",\s*"experienceGuardModeFollowInput",\s*\]/,
  );
  assert.match(app, /updateProfileSettings\(\s*\{\s*experienceGuardMode\s*\}\s*,/s);
  // follow 模式的界面语义：阈值被忽略、持久化熔断仍然显示。
  assert.match(guardView, /thresholdIgnored/);
  assert.match(guardView, /normalizeExperienceGuardModeInput/);
});

test("arrival reward switches are wired to canonical settings and default on in the console UI", async () => {
  const [app, queueView] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
  ]);
  const switches = [
    ["claimCollectionTierReward", "collectionTierRewardToggle"],
    ["claimDailySignReward", "dailySignRewardToggle"],
    ["claimSignGradeReward", "signGradeRewardToggle"],
    ["claimTaskWeekReward", "taskWeekRewardToggle"],
    ["claimRoadGrowBoxReward", "roadGrowBoxRewardToggle"],
  ];
  for (const [key, controlId] of switches) {
    // 1) 设置键 → 控件 id 映射（事务状态层也靠这张表禁用/重渲染控件）。
    assert.match(app, new RegExp(`${key}: "${controlId}"`), key);
    // 2) change 事件文案表里必须带 settingKey，才能写回账号设置。
    assert.match(app, new RegExp(`settingKey: "${key}"`), key);
    // 3) 视图构建必须把该键放进「默认关闭 → 只有显式 true 才算开」的循环里。
    assert.ok(app.includes(`"${key}",`), key);
  }
  // 卡片开关从账号设置投影：这 5 项默认开，只有显式 false 才显示为关（与服务端 normalize 同口径）。
  assert.match(app, /view\[`\$\{settingKey\}Enabled`\] = settings\[settingKey\] !== false/);
  // 卡片 / 状态文案写明「默认开启」；等级奖励补领仍默认关，但 9905 已验证、不再标「待实机验证」。
  assert.match(queueView, /到达型奖励领取（花艺三线\/签到\/周活跃默认开启）/);
  assert.match(queueView, /默认开启/);
  assert.match(queueView, /默认关闭（显式开启才领）/);
  assert.match(app, /等级奖励补领仍默认关闭（已用 9905 验证）/);
  assert.equal(queueView.includes("（待实机验证）"), false, "卡片文案里不能再出现「（待实机验证）」");
  assert.equal(app.includes("（待实机验证）"), false, "设置文案里不能再出现「（待实机验证）」");
  for (const controlId of switches.map(([, controlId]) => controlId)) {
    assert.ok(queueView.includes(`id: "${controlId}"`), controlId);
  }
});
