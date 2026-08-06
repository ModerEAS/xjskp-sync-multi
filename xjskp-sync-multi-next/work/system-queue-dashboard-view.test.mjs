import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const queueModule = await import("./system/public/queue-dashboard-view.js").catch(() => ({}));
const cyclicModule = await import("./system/public/cyclic-story-view.js").catch(() => ({}));
const { createQueueDashboardRenderer } = queueModule;
const { buildCyclicStoryView } = cyclicModule;

test("T4 exposes fixed queue cards, controls, and activity slots without queue rebuilds", async () => {
  assert.equal(typeof createQueueDashboardRenderer, "function");
  assert.equal(typeof buildCyclicStoryView, "function");
  const [app, view] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-dashboard-view.js", "utf8"),
  ]);
  const renderQueueSource = functionSlice(app, "renderQueue", "buildQueueDashboardView");
  const stopBannerSource = functionSlice(app, "renderAutomationStopBanner", "getExperienceGuardStopInfo", false);
  assert.doesNotMatch(renderQueueSource, /queueMatrix"\)\.innerHTML|activeElement[\s\S]*return;/);
  assert.doesNotMatch(stopBannerSource, /innerHTML/);
  assert.doesNotMatch(view, /innerHTML|outerHTML|insertAdjacentHTML|replaceChildren/);

  const fixture = createFixture();
  createRenderer(fixture);
  assert.equal(findAllByAttribute(fixture.nodes.queueMatrix, "data-queue-card").length, 14);
  assert.equal(findAllByAttribute(fixture.nodes.queueMatrix, "data-cyclic-story-slot").length, 3);
  for (const id of CONTROL_IDS) assert.ok(findById(fixture.document.body, id), id);
});

test("same new-object queue snapshot keeps identity and performs zero writes", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  renderer.render(view);
  const cards = findAllByAttribute(fixture.nodes.queueMatrix, "data-queue-card");
  const controls = CONTROL_IDS.map((id) => findById(fixture.document.body, id));
  fixture.clearWrites();

  renderer.render(structuredClone(view));

  assert.deepEqual(fixture.writes, []);
  assert.deepEqual(fixture.structuralWrites, []);
  assert.deepEqual(findAllByAttribute(fixture.nodes.queueMatrix, "data-queue-card"), cards);
  assert.deepEqual(CONTROL_IDS.map((id) => findById(fixture.document.body, id)), controls);
});

test("cyclic story auto submit toggle patches checked, disabled, and copy without rebuilds", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  renderer.render(view);
  const toggle = findById(fixture.document.body, "cyclicStoryAutoSubmitToggle");
  const enabledText = findByAttribute(
    fixture.document.body,
    "data-cyclic-story-field",
    "auto-submit-enabled",
  );
  assert.ok(toggle);
  assert.equal(toggle.checked, false);
  assert.equal(toggle.disabled, false);
  assert.equal(enabledText.textContent, "关闭");
  fixture.clearWrites();

  const enabledView = withValue(view, ["cyclicStory", "autoSubmitEnabled"], true);
  // app.js 每次重建 view 时 buildCyclicStoryView 会同步计算 enabledText
  enabledView.cyclicStory.enabledText = "开启";
  renderer.render(enabledView);
  assert.deepEqual(fixture.writes, [
    { node: toggle, kind: "property", name: "checked", value: true },
    { node: enabledText, kind: "property", name: "textContent", value: "开启" },
  ]);
  assert.deepEqual(fixture.structuralWrites, []);

  fixture.clearWrites();
  const disabledView = withValue(enabledView, ["cyclicStory", "disabled"], true);
  renderer.render(disabledView);
  assert.deepEqual(fixture.writes, [
    { node: toggle, kind: "property", name: "disabled", value: true },
  ]);
  assert.deepEqual(fixture.structuralWrites, []);

  fixture.clearWrites();
  renderer.render(structuredClone(disabledView));
  assert.deepEqual(fixture.writes, []);
  assert.deepEqual(fixture.structuralWrites, []);
});

test("changing cycle or a generic pending value only writes its own leaf and necessary state class", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  renderer.render(view);
  const cycle = findByAttribute(fixture.document.body, "data-queue-field", "cycle");
  const pending = findByAttribute(fixture.document.body, "data-queue-field", "free-water-pending");
  const freeWater = findByAttribute(fixture.document.body, "data-queue-card", "free-water");
  fixture.clearWrites();

  renderer.render({
    ...view,
    cycle: "11",
    common: {
      ...view.common,
      freeWater: { ...view.common.freeWater, state: "pending", pending: "1" },
    },
  });

  assert.deepEqual(fixture.writes, [
    { node: cycle, kind: "property", name: "textContent", value: "11" },
    { node: freeWater, kind: "class-toggle", name: "pending", value: true },
    { node: freeWater, kind: "class-toggle", name: "idle", value: false },
    { node: pending, kind: "property", name: "textContent", value: "1" },
  ]);
  assert.deepEqual(fixture.structuralWrites, []);
});

test("independent queue values patch only their own dynamic leaf", () => {
  const cases = [
    [["cycle"], "cycle", "11"],
    [["step"], "step", "submitOrders"],
    [["common", "waterwheel", "waterDrop"], "waterwheel-water-drop", "33/65"],
    [["common", "waterwheel", "nextDrop"], "waterwheel-next-drop", "1分08秒"],
    [["common", "waterwheel", "bucketCurrent"], "waterwheel-bucket-current", "31"],
    [["common", "waterwheel", "bucketMax"], "waterwheel-bucket-max", "61"],
    [["common", "waterwheel", "nextBucket"], "waterwheel-next-bucket", "32"],
    [["common", "freeWater", "status"], "free-water-status", "等待同步"],
    [["common", "freeWater", "rule"], "free-water-rule", "新的服务端规则"],
    [["common", "ordinary", "enabledText"], "ordinary-enabled", "开启"],
    [["common", "ordinary", "completed"], "ordinary-completed", "1"],
    [["common", "ordinary", "ready"], "ordinary-ready", "5"],
    [["common", "ordinary", "total"], "ordinary-total", "7"],
    [["common", "ordinary", "gateReason"], "ordinary-gate", "主线已放行"],
    [["common", "satin", "satin"], "satin-value", "338"],
    [["common", "satin", "material"], "material-value", "769"],
    [["common", "satin", "satinCompleted"], "satin-completed", "67"],
    [["common", "satin", "satinLimit"], "satin-limit", "121"],
    [["common", "satin", "materialCompleted"], "material-completed", "67"],
    [["common", "satin", "materialLimit"], "material-limit", "121"],
    [["common", "satin", "satinCooldown"], "satin-cooldown", "0分03秒"],
    [["common", "satin", "materialCooldown"], "material-cooldown", "0分03秒"],
    [["common", "experienceGuard", "status"], "experience-status", "即将触发"],
    [["common", "experienceGuard", "threshold"], "experience-threshold", "9180"],
    [["common", "experienceGuard", "remaining"], "experience-remaining", "577,3654"],
    [["common", "land", "status"], "land-replant-status", "存在空地 1 块"],
    [["common", "mainTask", "taskId"], "main-task-id", "5110002"],
    [["common", "mainTask", "taskType"], "main-task-type", "3"],
    [["common", "mainTask", "progress"], "main-task-progress", "46/47"],
    [["common", "mainTask", "remaining"], "main-task-remaining", "2"],
    [["common", "mainTask", "status"], "main-task-status", "可领取"],
    [["common", "mainTask", "detailTaskId"], "main-task-detail-id", "5110002"],
    [["common", "mainTask", "description"], "main-task-description", "等级提升至47级"],
    [["common", "mainTask", "receiveState"], "main-task-receive-state", "可领取"],
    [["common", "mainTask", "rule"], "main-task-rule", "新的主线规则"],
    [["secondary", "palace", "status"], "palace-order-status", "等待订单"],
    [["secondary", "customer", "status"], "customer-order-status", "等待顾客"],
    [["secondary", "guild", "status"], "guild-land-status", "等待土地"],
    [["secondary", "flowerRack", "description"], "flower-rack-description", "新配方说明"],
    [["secondary", "flowerRack", "selectedLabel"], "flower-rack-selected-label", "藤韵花篮"],
    [["secondary", "flowerRack", "status"], "flower-rack-status", "等待上架"],
    [["secondary", "flowerRack", "rule"], "flower-rack-rule", "新的花架规则"],
    [["secondary", "pearl", "status"], "pearl-status", "等待采集"],
    [["secondary", "materialShop", "enabledText"], "material-enabled-text", "已开启"],
    [["secondary", "materialShop", "maxSpend"], "material-rule-max-spend", "20"],
    [["secondary", "materialShop", "status"], "material-shop-status", "等待刷新"],
  ];

  for (const [path, field, value] of cases) {
    const fixture = createFixture();
    const renderer = createRenderer(fixture);
    const view = queueView();
    renderer.render(view);
    const node = findByAttribute(fixture.document.body, "data-queue-field", field);
    assert.ok(node, field);
    fixture.clearWrites();

    renderer.render(withValue(view, path, value));

    assert.deepEqual(fixture.writes, [
      { node, kind: "property", name: "textContent", value },
    ], path.join("."));
    assert.deepEqual(fixture.structuralWrites, [], path.join("."));
  }
});

test("mixed configuration descriptions update only their controls and value fragments", () => {
  const cases = [
    {
      path: ["secondary", "pearl", "reserve"],
      value: "101",
      expected: [
        ["id", "pearlHireItemReserveInput", "value", "101"],
        ["field", "pearl-rule-reserve", "textContent", "101"],
      ],
    },
    {
      path: ["secondary", "materialShop", "maxCost"],
      value: "8",
      expected: [
        ["id", "materialShopRefreshMaxCostSelect", "value", "8"],
        ["field", "material-rule-max-cost", "textContent", "8"],
      ],
    },
  ];

  for (const { path, value, expected } of cases) {
    const fixture = createFixture();
    const renderer = createRenderer(fixture);
    const view = queueView();
    renderer.render(view);
    const expectedWrites = expected.map(([kind, key, name, nextValue]) => ({
      node: kind === "id"
        ? findById(fixture.document.body, key)
        : findByAttribute(fixture.document.body, "data-queue-field", key),
      kind: "property",
      name,
      value: nextValue,
    }));
    fixture.clearWrites();

    renderer.render(withValue(view, path, value));

    assert.deepEqual(fixture.writes, expectedWrites, path.join("."));
    assert.deepEqual(fixture.structuralWrites, [], path.join("."));
  }
});

test("automation stop banner keeps its shell and patches a changed title only", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = { ...queueView(), stopInfo: { kind: "experience-guard", title: "经验保护停止", message: "请检查配置" } };
  renderer.render(view);
  assert.equal(fixture.nodes.automationStopBanner.hidden, false);
  assert.equal(fixture.nodes.automationStopBanner.classList.contains("visible"), true);
  assert.equal(fixture.nodes.automationStopBanner.getAttribute("data-stop-kind"), "experience-guard");
  fixture.clearWrites();

  renderer.render({ ...view, stopInfo: { ...view.stopInfo, title: "登录状态停止" } });

  assert.deepEqual(fixture.writes, [{ node: fixture.nodes.automationStopTitle, kind: "property", name: "textContent", value: "登录状态停止" }]);
  assert.deepEqual(fixture.structuralWrites, []);
});

test("focused dirty config value survives polling while adjacent live fields update", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  renderer.render(view);
  const input = findById(fixture.document.body, "experienceGuardThresholdInput");
  const threshold = findByAttribute(fixture.document.body, "data-queue-field", "experience-threshold");
  fixture.document.activeElement = input;
  input.value = "0.07";
  fixture.clearWrites();

  renderer.render({
    ...view,
    common: {
      ...view.common,
      experienceGuard: {
        ...view.common.experienceGuard,
        inputValue: "0.05",
        threshold: "9180",
      },
    },
  }, { dirtyControlIds: new Set([input.id]) });

  assert.strictEqual(fixture.document.activeElement, input);
  assert.equal(input.value, "0.07");
  assert.deepEqual(fixture.writes, [
    { node: threshold, kind: "property", name: "textContent", value: "9180" },
  ]);

  fixture.clearWrites();
  renderer.render(view, {
    dirtyControlIds: new Set([input.id]),
    forceControlIds: new Set([input.id]),
  });
  assert.equal(input.value, "0.05");
  assert.deepEqual(fixture.writes, [
    { node: input, kind: "property", name: "value", value: "0.05" },
    { node: threshold, kind: "property", name: "textContent", value: "9179" },
  ]);
});

test("all editable value controls protect only their focused draft during polling", () => {
  const cases = [
    {
      id: "flowerRackTargetSelect",
      draft: "305101",
      serverValue: "",
      update(view) {
        view.secondary.flowerRack.selectedArtId = "";
        view.secondary.flowerRack.description = "轮询后的配方说明";
      },
      adjacentField: "flower-rack-description",
      adjacentValue: "轮询后的配方说明",
    },
    {
      id: "pearlHireItemReserveInput",
      draft: "123",
      serverValue: "101",
      update(view) {
        view.secondary.pearl.reserve = "101";
        view.secondary.pearl.status = "轮询后的珍珠状态";
      },
      adjacentField: "pearl-status",
      adjacentValue: "轮询后的珍珠状态",
    },
    {
      id: "materialShopRefreshWindowStartInput",
      draft: "23:55",
      serverValue: "23:45",
      update(view) {
        view.secondary.materialShop.windowStart = "23:45";
        view.secondary.materialShop.status = "轮询后的商城状态";
      },
      adjacentField: "material-shop-status",
      adjacentValue: "轮询后的商城状态",
    },
    {
      id: "materialShopRefreshMaxCostSelect",
      draft: "12",
      serverValue: "8",
      update(view) {
        view.secondary.materialShop.maxCost = "8";
        view.secondary.materialShop.maxSpend = "20";
      },
      adjacentField: "material-rule-max-spend",
      adjacentValue: "20",
    },
    {
      id: "teamOrderGuardMultiplierInput",
      draft: "3",
      serverValue: "2",
      update(view) {
        view.teamOrderSettings.guardMultiplier = "2";
        view.teamOrderSettings.guardFormulaText = "历史最高 5000 × 2 = 10000";
      },
      adjacentField: "team-order-guard-formula",
      adjacentValue: "历史最高 5000 × 2 = 10000",
    },
  ];

  for (const item of cases) {
    const fixture = createFixture();
    const renderer = createRenderer(fixture);
    const view = queueView();
    renderer.render(view);
    const control = findById(fixture.document.body, item.id);
    const next = structuredClone(view);
    item.update(next);
    fixture.document.activeElement = control;
    control.value = item.draft;
    fixture.clearWrites();

    renderer.render(next, { dirtyControlIds: new Set([item.id]) });

    assert.equal(control.value, item.draft, item.id);
    assert.equal(fixture.writes.some((write) => write.node === control), false, item.id);
    assert.equal(
      findByAttribute(fixture.document.body, "data-queue-field", item.adjacentField).textContent,
      item.adjacentValue,
      item.id,
    );
    assert.deepEqual(fixture.structuralWrites, [], item.id);

    fixture.clearWrites();
    renderer.render(next, {
      dirtyControlIds: new Set([item.id]),
      forceControlIds: new Set([item.id]),
    });
    assert.equal(control.value, item.serverValue, item.id);
    assert.deepEqual(fixture.writes, [
      { node: control, kind: "property", name: "value", value: item.serverValue },
    ], item.id);
  }
});

test("tab changes and team protection updates preserve fixed nodes", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  renderer.render(view);
  const cards = findAllByAttribute(fixture.nodes.queueMatrix, "data-queue-card");
  const trigger = findById(fixture.document.body, "teamOrderProtectionToggle");
  const remaining = findByAttribute(fixture.document.body, "data-queue-field", "team-trigger-double-gold");
  fixture.clearWrites();

  renderer.render({
    ...view,
    activeTab: "team-orders",
    teamOrderSettings: {
      ...view.teamOrderSettings,
      triggerReleaseEnabled: true,
      triggerMode: "forced",
      doubleGoldRemaining: "2分59秒",
    },
  });

  assert.deepEqual(findAllByAttribute(fixture.nodes.queueMatrix, "data-queue-card"), cards);
  assert.equal(trigger.checked, true);
  assert.equal(remaining.textContent, "2分59秒");
  assert.equal(fixture.nodes.queueMatrix.hidden, true);
  assert.equal(fixture.nodes.teamOrderPanel.hidden, false);
  assert.deepEqual(fixture.structuralWrites, []);

  const guardFormula = findByAttribute(fixture.document.body, "data-queue-field", "team-order-guard-formula");
  assert.equal(guardFormula.textContent, "暂无组团经验历史");
  fixture.clearWrites();
  renderer.render({
    ...view,
    activeTab: "team-orders",
    teamOrderSettings: {
      ...view.teamOrderSettings,
      guardMultiplier: "2",
      guardFormulaText: "历史最高 5000 × 2 = 10000",
    },
  });
  assert.equal(guardFormula.textContent, "历史最高 5000 × 2 = 10000");
  assert.deepEqual(fixture.structuralWrites, []);
});

test("T5 connects ordinary contents, cyclic note, and team archives to keyed renderers", async () => {
  const [app, queueCollections, archiveView, tasks] = await Promise.all([
    readFile("work/system/public/app.js", "utf8"),
    readFile("work/system/public/queue-collections-view.js", "utf8"),
    readFile("work/system/public/team-order-archive-view.js", "utf8"),
    readFile("docs/specs/2026-08-03-console-static-structure-incremental-updates/tasks.md", "utf8"),
  ]);
  assert.match(app, /queueCollections\.renderOrdinary\(/);
  assert.match(app, /queueCollections\.renderCyclicNote\(/);
  assert.match(app, /teamOrderArchive\.render\(/);
  assert.doesNotMatch(app, /ordinaryResidentSlotsHost"\)\.innerHTML|cyclicNoteHost"\)\.innerHTML|teamOrderArchiveList"\)\.innerHTML/);
  assert.doesNotMatch(queueCollections, /innerHTML|outerHTML|replaceChildren|insertAdjacentHTML/);
  assert.doesNotMatch(archiveView, /innerHTML|outerHTML|replaceChildren|insertAdjacentHTML/);
  assert.match(tasks, /T5[\s\S]*六个普通居民订单槽位固定/s);
  assert.match(tasks, /T5[\s\S]*花笺集芳卡按条件增删/s);
  assert.match(tasks, /T5[\s\S]*组团日期组/s);
});

const CONTROL_IDS = [
  "ordinaryAutoSubmitToggle",
  "experienceGuardThresholdInput",
  "flowerRackTargetSelect",
  "pearlHireItemReserveInput",
  "materialShopMidnightRefreshToggle",
  "materialShopRefreshWindowStartInput",
  "materialShopRefreshMaxCostSelect",
  "teamOrderProtectionToggle",
  "teamOrderPaidRenewProtectionToggle",
  "teamOrderGuardMultiplierInput",
  "cyclicStoryAutoSubmitToggle",
];

function createRenderer(fixture) {
  return createQueueDashboardRenderer(fixture.getNode, {
    flowerRackOptions: [
      { artId: null, label: "不自动上架", description: "只收取到期金币" },
      { artId: 305101, label: "藤韵花篮 (305101)", description: "配方一" },
    ],
    materialShopCostOptions: [0, 1, 2, 4, 8, 12, 16],
  });
}

function queueView() {
  const generic = (overrides = {}) => ({
    state: "idle",
    hasData: true,
    pending: "0",
    status: "正常",
    rule: "固定服务端规则",
    ...overrides,
  });
  return {
    activeTab: "common",
    cycle: "10",
    step: "loopStatusRefresh",
    stopInfo: null,
    statusOk: true,
    common: {
      waterwheel: generic({
        waterDrop: "32/65",
        nextDrop: "1分09秒",
        bucketCurrent: "30",
        bucketMax: "60",
        nextBucket: "31",
        nextBucketVideo: false,
      }),
      freeWater: generic(),
      ordinary: {
        state: "idle",
        enabled: false,
        disabled: false,
        enabledText: "关闭",
        completed: "0",
        ready: "6",
        total: "6",
        gateReason: "等级提升主线未完成",
      },
      satin: generic({
        satin: "337",
        material: "768",
        satinCompleted: "66",
        satinLimit: "120",
        materialCompleted: "66",
        materialLimit: "120",
        satinCooldown: "0分04秒",
        materialCooldown: "0分04秒",
      }),
      experienceGuard: {
        state: "idle",
        hasData: true,
        pending: "0",
        inputValue: "0.05",
        inputDisabled: false,
        inputBusy: false,
        panelBlocked: false,
        panelPending: false,
        status: "正常",
        threshold: "9179",
        remaining: "577,3655",
        rule: "经验保护服务端规则",
      },
      land: generic(),
      mainTask: {
        state: "idle",
        hasTask: true,
        taskId: "5110001",
        taskType: "2",
        progress: "45/46",
        remaining: "1",
        status: "进行中：还差 1 次",
        detailTaskId: "5110001",
        description: "等级提升至46级",
        receiveState: "进行中/未达标",
        rule: "主线服务端规则",
      },
    },
    secondary: {
      palace: generic(),
      customer: generic(),
      guild: generic(),
      flowerRack: {
        state: "idle",
        selectedArtId: "",
        disabled: false,
        description: "只收取到期金币",
        hasData: true,
        pending: "0",
        selectedLabel: "不自动上架",
        status: "正常",
        rule: "花架服务端规则",
      },
      pearl: {
        state: "idle",
        reserve: "100",
        disabled: false,
        hasData: true,
        pending: "0",
        status: "正常",
        rule: "",
      },
      materialShop: {
        state: "idle",
        enabled: false,
        disabled: false,
        enabledText: "默认关闭",
        windowStart: "23:50",
        maxCost: "4",
        maxSpend: "15",
        hasData: true,
        pending: "0",
        status: "正常",
        rule: "",
      },
      cyclicNoteVisible: false,
    },
    cyclicStory: buildCyclicStoryView?.(null, {
      phase: 2,
      phaseText: "进行期（阶段2）",
      scoreItemName: "花史残页",
      score: 10,
      expOrderNum: 1,
      expOrderMax: 3,
      orders: [],
    }, { autoSubmitEnabled: false, hasProfile: true }),
    teamOrderSettings: {
      hasProfile: true,
      triggerReleaseEnabled: false,
      triggerMode: "protected",
      doubleGoldRemaining: "-",
      paidRenewReleaseEnabled: false,
      guardMultiplier: "2",
      guardMultiplierBusy: false,
      guardFormulaText: "暂无组团经验历史",
    },
  };
}

function withValue(view, path, value) {
  const next = structuredClone(view);
  let target = next;
  for (const key of path.slice(0, -1)) target = target[key];
  target[path.at(-1)] = value;
  return next;
}

function createFixture() {
  const document = new FakeDocument();
  const writes = [];
  const structuralWrites = [];
  document.writes = writes;
  document.structuralWrites = structuralWrites;
  const nodes = {};
  for (const id of [
    "queueTabCommon",
    "queueTabSecondary",
    "queueTabActivities",
    "queueTabTeamOrders",
    "queueCycleValue",
    "queueStepValue",
    "automationStopBanner",
    "automationStopTitle",
    "automationStopMessage",
    "queueMatrix",
    "teamOrderPanel",
    "teamOrderProtectionControl",
  ]) {
    nodes[id] = document.createElement("div");
    nodes[id].id = id;
    document.body.append(nodes[id]);
  }
  for (const [id, tab] of [
    ["queueTabCommon", "common"],
    ["queueTabSecondary", "secondary"],
    ["queueTabActivities", "activities"],
    ["queueTabTeamOrders", "team-orders"],
  ]) nodes[id].setAttribute("data-queue-tab", tab);
  writes.length = 0;
  structuralWrites.length = 0;
  return {
    document,
    nodes,
    writes,
    structuralWrites,
    getNode: (id) => nodes[id] || findById(document.body, id),
    clearWrites() {
      writes.length = 0;
      structuralWrites.length = 0;
    },
  };
}

class FakeDocument {
  constructor() {
    this.writes = [];
    this.structuralWrites = [];
    this.activeElement = null;
    this.body = new FakeElement("body", this);
  }

  createElement(tagName) {
    return new FakeElement(tagName, this);
  }
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.id = "";
    this.parentNode = null;
    this.children = [];
    this.attributes = new Map();
    this.classes = new Set();
    this._textContent = "";
    this._hidden = false;
    this._disabled = false;
    this._checked = false;
    this._value = "";
    this.classList = {
      contains: (name) => this.classes.has(name),
      add: (...names) => names.forEach((name) => this.classes.add(name)),
      remove: (...names) => names.forEach((name) => this.classes.delete(name)),
      toggle: (name, enabled) => {
        if (enabled) this.classes.add(name);
        else this.classes.delete(name);
        this.ownerDocument.writes.push({ node: this, kind: "class-toggle", name, value: Boolean(enabled) });
      },
    };
  }

  get textContent() { return this._textContent; }
  set textContent(value) {
    if (this.children.length) {
      for (const child of this.children) child.parentNode = null;
      this.children = [];
      this.ownerDocument.structuralWrites.push({ kind: "text-replace", node: this });
    }
    this.writeProperty("textContent", String(value));
  }
  get hidden() { return this._hidden; }
  set hidden(value) { this.writeProperty("hidden", Boolean(value)); }
  get disabled() { return this._disabled; }
  set disabled(value) { this.writeProperty("disabled", Boolean(value)); }
  get checked() { return this._checked; }
  set checked(value) { this.writeProperty("checked", Boolean(value)); }
  get value() { return this._value; }
  set value(value) { this.writeProperty("value", String(value)); }

  writeProperty(name, value) {
    this[`_${name}`] = value;
    this.ownerDocument.writes.push({ node: this, kind: "property", name, value });
  }

  append(...nodes) {
    for (const node of nodes) {
      if (node.parentNode) node.parentNode.removeChild(node, { moving: true });
      this.children.push(node);
      node.parentNode = this;
      this.ownerDocument.structuralWrites.push({ kind: "insert", parent: this, node });
    }
  }

  removeChild(node, options = {}) {
    const index = this.children.indexOf(node);
    assert.ok(index >= 0);
    this.children.splice(index, 1);
    node.parentNode = null;
    if (!options.moving) this.ownerDocument.structuralWrites.push({ kind: "remove", parent: this, node });
  }

  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  setAttribute(name, value) {
    const normalized = String(value);
    this.attributes.set(name, normalized);
    if (name === "id") this.id = normalized;
    this.ownerDocument.writes.push({ node: this, kind: "attribute-set", name, value: normalized });
  }
  removeAttribute(name) {
    this.attributes.delete(name);
    this.ownerDocument.writes.push({ node: this, kind: "attribute-remove", name });
  }
  set innerHTML(_value) { throw new Error("T4 fixed renderer must not use innerHTML"); }
}

function findById(root, id) {
  if (root.id === id) return root;
  for (const child of root.children) {
    const match = findById(child, id);
    if (match) return match;
  }
  return null;
}

function findByAttribute(root, name, value) {
  if (root.getAttribute(name) === value) return root;
  for (const child of root.children) {
    const match = findByAttribute(child, name, value);
    if (match) return match;
  }
  return null;
}

function findAllByAttribute(root, name) {
  const matches = [];
  if (root.getAttribute(name) !== null) matches.push(root);
  for (const child of root.children) matches.push(...findAllByAttribute(child, name));
  return matches;
}

function functionSlice(script, startName, endName, required = true) {
  const start = script.indexOf(`function ${startName}`);
  const end = script.indexOf(`function ${endName}`);
  if (!required && start < 0) return "";
  assert.ok(start >= 0, `${startName} must exist`);
  assert.ok(end > start, `${endName} must follow ${startName}`);
  return script.slice(start, end);
}
