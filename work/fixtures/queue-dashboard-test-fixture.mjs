// 队列看板视图测试共享夹具：假 DOM、渲染器工厂、按属性查找与函数切片工具。

import assert from "node:assert/strict";
const queueModule = await import("../system/public/queue-dashboard-view.js").catch(() => ({}));
const cyclicModule = await import("../system/public/cyclic-story-view.js").catch(() => ({}));
const { createQueueDashboardRenderer } = queueModule;
const { buildCyclicStoryView } = cyclicModule;
const CONTROL_IDS = [
  "waterwheelBucketReceiveToggle",
  "waterwheelVideoBucketSkipToggle",
  "ordinaryAutoSubmitToggle",
  "experienceGuardThresholdInput",
  "experienceGuardRearmButton",
  "flowerRackTargetSelect",
  "pearlHireItemReserveInput",
  "materialShopMidnightRefreshToggle",
  "materialShopRefreshWindowStartInput",
  "materialShopRefreshMaxCostSelect",
  "teamOrderProtectionToggle",
  "teamOrderPaidRenewProtectionToggle",
  "teamOrderGuardMultiplierInput",
  "cyclicStoryAutoSubmitToggle",
  "cyclicStoryOnlyHighestExperienceToggle",
  "customerOrderReward1Toggle",
  "customerOrderReward2Toggle",
  "customerOrderReward3Toggle",
  // 「邮件附件自动领取」2 个开关（默认开启）
  "mailClaimRewardsToggle",
  "mailClaimRespectExperienceGuardToggle",
];
function createRenderer(fixture, options = {}) {
  return createQueueDashboardRenderer(fixture.getNode, {
    materialShopCostOptions: [0, 1, 2, 4, 8, 12, 16],
    ...options,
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
        bucketReceiveEnabled: true,
        bucketReceiveDisabled: false,
        bucketReceiveEnabledText: "开启",
        videoBucketSkipEnabled: false,
        videoBucketSkipDisabled: false,
        videoRewardEnabled: false,
        videoRewardDisabled: false,
        waterDrop: "32/65",
        nextDrop: "1分09秒",
        bucketCurrent: "30",
        bucketMax: "8",
        claimedToday: "2",
        dailyMax: "60",
        dailyRemaining: "58",
        nextGeneration: "30秒",
        nextBucket: "31",
        nextBucketVideo: false,
      }),
      videoReward: {
        state: "idle",
        hasData: true,
        disabled: false,
        status: "默认全部开启；可逐项关闭，关闭后下一轮自动化循环生效",
        rule: "默认开启、可逐项关闭。这些入口按「免视频月卡」方式直接领取，等于绕过广告：违反平台规则与用户协议，账号可能被风控或封禁，请自行评估后决定是否关闭。",
        claimShopGiftbagYuanbaoVideoEnabled: true,
        claimShopGiftbagWaterVideoEnabled: true,
        claimPearlVideoRewardEnabled: true,
        claimDoubleGoldVideoEnabled: true,
        claimWaterSupplementVideoEnabled: true,
        claimGuildVideoRewardEnabled: true,
      },
      // 「等级奖励补领」2 个开关：默认关闭（待实机验证）。
      levelReward: {
        state: "idle",
        hasData: true,
        disabled: false,
        status: "默认关闭（待实机验证）；开启后下一轮自动化循环生效",
        rule: "补领的是已经获得、只是没领的一次性奖励。",
        claimLevelSysRewardEnabled: false,
        claimRoadGrowRewardEnabled: false,
      },
      // 「邮件附件自动领取」2 个开关：收益开关默认关闭（待实机验证）、保护开关默认开启。
      mailClaim: {
        state: "idle",
        hasData: true,
        disabled: false,
        status: "默认关闭（尚未实机验证）；确认开启后下一轮自动化循环生效",
        rule: "邮件附件是已经发给你的产出，到期后服务端会连邮件一起删除、无法找回。",
        claimMailRewardsEnabled: false,
        mailClaimRespectExperienceGuardEnabled: true,
      },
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
        satinMissing: "无",
        materialCooldown: "0分04秒",
        materialMissing: "无",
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
        rearmVisible: false,
        rearmDisabled: true,
        rearmPending: false,
        rearmStatus: "",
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
      customer: {
        state: "idle",
        hasData: true,
        pending: "0",
        dailyCompleted: "-",
        dailyLimit: "-",
        reward1Enabled: false,
        reward2Enabled: false,
        reward3Enabled: true,
        rewardControlsDisabled: false,
        rewardReleaseSummary: "放行收益 3",
        settingsStatus: "设置已同步",
        // 「未知收益跳过 N 单」：默认 0 单 ⇒ 整行隐藏（真实后端字段 unknownRewardOrderCount）。
        unknownRewardSkipVisible: false,
        unknownRewardSkipText: "",
        status: "暂无可执行动作",
        rule: "按收益精确放行；库存/花艺保护继续生效",
      },
    },
    secondary: {
      palace: generic(),
      guild: generic(),
      flowerRack: {
        state: "idle",
        selectedArtId: "",
        options: [
          { artId: null, label: "不自动上架", description: "只收取到期金币" },
          { artId: 305101, label: "305101(藤韵花篮+棉花小熊)", description: "配方一" },
        ],
        disabled: false,
        description: "只收取到期金币",
        hasData: true,
        pending: "0",
        selectedLabel: "不自动上架",
        // 「本批待收金币 / 已挂多久」：默认拿不到 ⇒ 两格整格隐藏。
        pendingGoldVisible: false,
        pendingGoldText: "",
        elapsedVisible: false,
        elapsedText: "",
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
    "queueTabCyclicNote",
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
    ["queueTabCyclicNote", "cyclic-note"],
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
    this.listeners = new Map();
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
  addEventListener(type, handler) {
    const handlers = this.listeners.get(type) || [];
    handlers.push(handler);
    this.listeners.set(type, handlers);
  }
  click() {
    for (const handler of this.listeners.get("click") || []) handler({ target: this });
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
function assertDomRecords(actual, expected, message) {
  assert.deepEqual(
    actual.map(normalizeDomRecord),
    expected.map(normalizeDomRecord),
    message,
  );
}
function normalizeDomRecord(record) {
  const normalized = { ...record };
  if ("parent" in normalized) normalized.parent = describeDomNode(normalized.parent);
  if ("node" in normalized) normalized.node = describeDomNode(normalized.node);
  return normalized;
}
function describeDomNode(node) {
  if (!node || typeof node !== "object") return node;
  if (node.id) return `#${node.id}`;
  for (const attribute of [
    "data-cyclic-story-field",
    "data-queue-field",
    "data-queue-card",
    "data-cyclic-story-slot",
  ]) {
    const value = node.getAttribute?.(attribute);
    if (value !== null && value !== undefined) {
      return `${node.tagName || "node"}[${attribute}=${value}]`;
    }
  }
  return node.tagName || "node";
}
function functionSlice(script, startName, endName, required = true) {
  const start = script.indexOf(`function ${startName}`);
  const end = script.indexOf(`function ${endName}`);
  if (!required && start < 0) return "";
  assert.ok(start >= 0, `${startName} must exist`);
  assert.ok(end > start, `${endName} must follow ${startName}`);
  return script.slice(start, end);
}

export { queueModule, cyclicModule, createQueueDashboardRenderer, buildCyclicStoryView, CONTROL_IDS, createRenderer, queueView, withValue, createFixture, FakeDocument, FakeElement, findById, findByAttribute, findAllByAttribute, assertDomRecords, normalizeDomRecord, describeDomNode, functionSlice };
