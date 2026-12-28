// 控制台前端（public/app.js）测试共享夹具：刷新竞态 harness、假 DOM、请求桩与异步工具。

const actionLogNodeIds = [
  "actionLogPanel",
  "actionLogTitle",
  "actionLogCount",
  "actionLogUpdatedAt",
  "actionLogToggleChecks",
  "actionLogEmpty",
  "actionLogError",
  "actionLogLoading",
  "actionLogList",
];
const canonicalSettingsControls = {
  autoReceiveWaterwheelBuckets: "waterwheelBucketReceiveToggle",
  skipWaterwheelVideoBuckets: "waterwheelVideoBucketSkipToggle",
  experienceGuardThresholdPercent: "experienceGuardThresholdInput",
  autoSubmitOrdinaryResidentOrdersForLevelUp: "ordinaryAutoSubmitToggle",
  autoSubmitCyclicStoryOrders: "cyclicStoryAutoSubmitToggle",
  cyclicStoryOnlyHighestExperienceOrder: "cyclicStoryOnlyHighestExperienceToggle",
  autoHandleCyclicNote: "cyclicNoteAutomationToggle",
  autoCompleteCyclicNoteHighestRewardTask: "cyclicNoteNaturalCompletionToggle",
  teamOrderTriggerProtectionEnabled: "teamOrderProtectionToggle",
  teamOrderPaidRenewProtectionEnabled: "teamOrderPaidRenewProtectionToggle",
  flowerRackTargetArtId: "flowerRackTargetSelect",
  flowerRackAutoSelectTargetArt: "flowerRackAutoSelectToggle",
  pearlHireItemReserveCount: "pearlHireItemReserveInput",
  residentOrderDailyTarget: "residentOrderDailyTargetInput",
  materialShopMidnightRefreshEnabled: "materialShopMidnightRefreshToggle",
  materialShopRefreshWindowStart: "materialShopRefreshWindowStartInput",
  materialShopRefreshMaxCostYuanbao: "materialShopRefreshMaxCostSelect",
  teamOrderGuardMultiplier: "teamOrderGuardMultiplierInput",
  // 「看视频奖励」7 个入口（默认开启，可逐项关闭）
  claimWaterwheelVideoReward: "waterwheelVideoRewardToggle",
  claimShopGiftbagYuanbaoVideo: "videoRewardShopGiftbagYuanbaoToggle",
  claimShopGiftbagWaterVideo: "videoRewardShopGiftbagWaterToggle",
  claimPearlVideoReward: "videoRewardPearlToggle",
  claimDoubleGoldVideo: "videoRewardDoubleGoldToggle",
  claimWaterSupplementVideo: "videoRewardWaterSupplementToggle",
  claimGuildVideoReward: "videoRewardGuildToggle",
  claimLevelUpShareReward: "videoRewardLevelUpShareToggle",
  claimCultivationShareReward: "videoRewardCultivationShareToggle",
  // 「等级奖励补领」2 个入口（默认开启）
  claimLevelSysReward: "levelRewardSysToggle",
  claimRoadGrowReward: "levelRewardRoadGrowToggle",
  // 「邮件附件自动领取」2 个入口（默认开启）
  claimMailRewards: "mailClaimRewardsToggle",
  mailClaimRespectExperienceGuard: "mailClaimRespectExperienceGuardToggle",
  // 「为紫打call 每日免费道具」1 个入口（默认关闭）
  claimYzCallDailyRewards: "yzCallDailyRewardsToggle",
};
async function createRefreshRaceHarness(t, options = {}) {
  const originalDocument = globalThis.document;
  const originalFetch = globalThis.fetch;
  const originalSetInterval = globalThis.setInterval;
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const originalConfirm = globalThis.confirm;
  const document = new RefreshRaceDocument();
  const intervals = [];
  const requests = [];
  const confirmMessages = [];
  const confirmAnswers = [...(options.confirmAnswers || [true])];
  const heldRuntime = refreshRaceDeferred();
  const heldStart = refreshRaceDeferred();
  let runtimeCalls = 0;
  let profilesCalls = 0;
  let guardGetCalls = 0;
  let startRequested = false;
  let statusCalls = 0;

  if (options.exposeQueueTabs) document.exposeQueueTabs();
  globalThis.document = document;
  globalThis.setInterval = (callback, delay) => {
    intervals.push({ callback, delay });
    return intervals.length;
  };
  globalThis.setTimeout = (callback) => {
    if (options.runTimersImmediately) callback();
    return 0;
  };
  globalThis.clearTimeout = () => {};
  globalThis.confirm = (message) => {
    confirmMessages.push(String(message));
    return confirmAnswers.length ? confirmAnswers.shift() : true;
  };
  globalThis.fetch = async (url, init = {}) => {
    const rawUrl = String(url);
    const [pathname, searchText = ""] = rawUrl.split("?", 2);
    const search = searchText ? `?${searchText}` : "";
    const method = init.method || "GET";
    requests.push({
      pathname: pathname === "/api/profiles/p1/team-orders" ? rawUrl : pathname,
      search,
      method,
      body: init.body ? JSON.parse(init.body) : null,
      headers: { ...(init.headers || {}) },
    });
    if (pathname === "/api/session") {
      return refreshRaceJsonResponse({
        token: "test-session",
        // 可选的设置协议版本：默认不传（保持旧夹具行为）；需要验证「设置可写」的用例显式传 2。
        ...(options.sessionSettingsProtocolVersion
          ? { settingsProtocolVersion: options.sessionSettingsProtocolVersion }
          : {}),
      });
    }
    if (pathname === "/api/runtime") {
      runtimeCalls += 1;
      if (options.failRuntimeAfterBoot && runtimeCalls > 1) {
        throw new Error("runtime unavailable");
      }
      if (options.failRuntimeCalls?.includes(runtimeCalls)) {
        throw new Error("runtime unavailable");
      }
      if (runtimeCalls === options.holdRuntimeCall) return heldRuntime.promise;
      return refreshRaceJsonResponse(refreshRaceRuntime({
        startRequested,
        artifactComplete: startRequested
          && runtimeCalls >= Number(options.startArtifactReadyAfterRuntimeCalls || Number.POSITIVE_INFINITY),
      }));
    }
    if (
      (pathname === "/api/profiles/p1/status" || pathname === "/api/profiles/p2/status")
      && typeof options.statusHandler === "function"
    ) {
      statusCalls += 1;
      const handled = await options.statusHandler({
        profileId: pathname.split("/")[3],
        search,
        method,
        headers: { ...(init.headers || {}) },
        call: statusCalls,
        request: requests[requests.length - 1],
      });
      if (handled) return handled;
    }
    if (pathname === "/api/profiles") {
      const responses = options.profilesResponses || [options.profiles || []];
      const profiles = responses[Math.min(profilesCalls, responses.length - 1)];
      profilesCalls += 1;
      // 服务端接线可用性事实（work/system/setting-availability.mjs）：默认不传，保持旧夹具行为。
      return refreshRaceJsonResponse({
        settingsProtocolVersion: 2,
        profiles,
        ...(Array.isArray(options.settingAvailability)
          ? { settingAvailability: options.settingAvailability }
          : {}),
      });
    }
    if (pathname === "/api/migration/legacy-credentials") {
      return refreshRaceJsonResponse({ exists: false, complete: false, missingFields: [] });
    }
    if (pathname === "/api/system/game-version") {
      return refreshRaceJsonResponse({ checking: false, comparison: "unknown" });
    }
    if (pathname === "/api/profiles/p1/action-log") {
      const responses = options.actionLogResponses || [];
      const next = responses.length > 1 ? responses.shift() : responses[0];
      if (!next) return refreshRaceJsonResponse({ message: "action log unavailable" }, 404);
      if (next.status && next.status >= 400) {
        return refreshRaceJsonResponse({ message: next.message || "action log failed" }, next.status);
      }
      return refreshRaceJsonResponse(next.body || {});
    }
    if (pathname === "/api/profiles/p1/status") {
      return refreshRaceJsonResponse({
        summary: {
          profileId: "p1",
          land: {},
          resources: {},
          risk: {
            experienceGuardBlocked: Boolean(options.guardControls || options.guardControl),
          },
        },
        projection: {
          garden: options.p1Garden || (options.p1FlowerRack ? { flowerRack: options.p1FlowerRack } : null),
          order: null,
        },
        revision: "boot-etag",
      }, 200, { etag: '"boot-etag"' });
    }
    if (pathname === "/api/profiles/p2/status") {
      return options.failP2Status
        ? refreshRaceJsonResponse({ message: "p2 status unavailable" }, 503)
        : refreshRaceJsonResponse({
            summary: { profileId: "p2", land: {}, resources: {} },
            projection: { garden: null, order: null },
            revision: "p2-etag",
          }, 200, { etag: '"p2-etag"' });
    }
    if (pathname === "/api/profiles/p1/team-orders" && search === "?page=1&pageSize=50") {
      return refreshRaceJsonResponse({ page: 1, pageSize: 50, total: 0, items: [] });
    }
    if (pathname === "/api/profiles/p1/experience-guard" && method === "GET") {
      const controls = options.guardControls || [
        options.guardControl || refreshRaceExperienceGuard(),
      ];
      const control = controls[Math.min(guardGetCalls, controls.length - 1)];
      guardGetCalls += 1;
      return refreshRaceJsonResponse(control);
    }
    if (pathname === "/api/profiles/p1/experience-guard" && method === "POST") {
      return refreshRaceJsonResponse({
        profileId: "p1",
        rearmState: "pending-authoritative-confirmation",
        request: { requestId: "rearm-p1" },
      }, options.guardPostStatus || 202);
    }
    if (pathname === "/api/profiles/p1/experience-guard/recover-settlement" && method === "POST") {
      return refreshRaceJsonResponse({
        profileId: "p1",
        recoveryState: "pending-authoritative-settlement-confirmation",
        request: {
          requestId: "recovery-p1",
          pendingRequestId: "pending-harvest",
        },
      }, options.guardPostStatus || 202);
    }
    if (pathname === "/api/profiles/p1/experience-guard/resolve-legacy-settlement" && method === "POST") {
      return refreshRaceJsonResponse({
        profileId: "p1",
        resolutionState: "resolved-operator-confirmed-legacy-recovery",
        request: {
          requestId: "legacy-recovery-p1",
          pendingRequestId: "pending-harvest",
          recoveryMode: "legacy-unverified",
        },
        state: {
          stateRevision: 8,
          invalid: false,
          invalidReason: null,
          breached: false,
          settlementResolution: {
            recoveryMode: "legacy-unverified",
          },
        },
      }, options.guardPostStatus || 200);
    }
    if (pathname === "/api/profiles/p1/once" && method === "POST") {
      if (options.failOnceAction) throw new Error("once request failed");
      return refreshRaceJsonResponse({ exitCode: 0 });
    }
    if (pathname === "/api/profiles/p1/validate" && method === "POST") {
      return refreshRaceJsonResponse({
        valid: true,
        settingsProtocolVersion: 2,
        profile: options.validateProfileResult || refreshRaceProfile("p1"),
        result: { exitCode: 0 },
      });
    }
    if (pathname === "/api/profiles/p1/start" && method === "POST") {
      if (options.failStartAction) throw new Error("start request failed");
      startRequested = true;
      if (options.holdStartAction) return heldStart.promise;
      return refreshRaceJsonResponse({
        startedAt: "2026-08-14T12:00:00.000Z",
        pid: 321,
      });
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

  await import(`../system/public/app.js?refresh-race=${Date.now()}-${Math.random()}`);
  return {
    document,
    intervals,
    requests,
    confirmMessages,
    runtimeCallCount: () => runtimeCalls,
    guardGetCallCount: () => guardGetCalls,
    releaseHeldRuntime() {
      heldRuntime.resolve(refreshRaceJsonResponse(refreshRaceRuntime()));
    },
    releaseHeldStart() {
      heldStart.resolve(refreshRaceJsonResponse({
        startedAt: "2026-08-14T12:00:00.000Z",
        pid: 321,
      }));
    },
  };
}
class RefreshRaceDocument {
  constructor() {
    this.elements = new Map();
    this.activeElement = null;
    this.queueTabs = [];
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

  querySelectorAll(selector) {
    return selector === "[data-queue-tab]" ? this.queueTabs : [];
  }

  addEventListener() {}

  exposeQueueTabs() {
    this.queueTabs = ["common", "secondary", "activities", "cyclic-note", "team-orders"].map((key) => {
      const element = new RefreshRaceElement(`queue-tab-${key}`, this, "button");
      element.dataset.queueTab = key;
      return element;
    });
  }

  queueTab(key) {
    return this.queueTabs.find((element) => element.dataset.queueTab === key);
  }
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

  get firstChild() {
    return this.children[0] || null;
  }

  get nextSibling() {
    const parent = this.parentNode;
    if (!parent) return null;
    return parent.children[parent.children.indexOf(this) + 1] || null;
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
    if (name === "id") {
      this.id = normalized;
      this.ownerDocument?.elements.set(normalized, this);
    }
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
function refreshRaceProfile(id, settingOverrides = {}) {
  const settings = {
    autoReceiveWaterwheelBuckets: true,
    skipWaterwheelVideoBuckets: false,
    autoSubmitOrdinaryResidentOrdersForLevelUp: false,
    autoSubmitCyclicStoryOrders: false,
    autoHandleCyclicNote: false,
    autoCompleteCyclicNoteHighestRewardTask: false,
    customerOrderFlowerCurrencyRewardReleaseMask: 4,
    cyclicStoryOnlyHighestExperienceOrder: false,
    experienceGuardThresholdPercent: 0.5,
    // canonical 设置键（protect/follow）：fixture 必须齐全，否则设置快照会被判为
    // "missing canonical key" 并让整份账号列表被拒绝（真实服务端始终返回全量键）。
    experienceGuardMode: "protect",
    // 花艺首单分享奖励开关（另一位子代理的 canonical 键，同一份夹具必须一起齐全）。
    claimFlowerArtFirstShareReward: true,
    // 培育成功分享奖励开关（2026-12-21 新增 canonical 键；夹具必须齐全，否则整份账号列表被判缺键拒绝）。
    claimCultivationShareReward: true,
    flowerRackTargetArtId: null,
    flowerRackAutoSelectTargetArt: false,
    materialShopMidnightRefreshEnabled: false,
    materialShopRefreshWindowStart: "23:50",
    materialShopRefreshMaxCostYuanbao: 4,
    pearlHireItemReserveCount: 100,
    teamOrderTriggerProtectionEnabled: false,
    teamOrderPaidRenewProtectionEnabled: false,
    teamOrderGuardMultiplier: 2,
    residentOrderDailyTarget: 200,
    claimShopGiftbagYuanbaoVideo: false,
    claimShopGiftbagWaterVideo: false,
    claimWaterwheelVideoReward: false,
    claimPearlVideoReward: false,
    claimDoubleGoldVideo: false,
    claimWaterSupplementVideo: false,
    claimGuildVideoReward: false,
    claimLevelSysReward: false,
    claimRoadGrowReward: false,
    claimMailRewards: false,
    claimYzCallDailyRewards: false,
    mailClaimRespectExperienceGuard: true,
    claimLevelUpShareReward: true,
    // 三批「到达型奖励」新开关（默认关闭，待实机验证）：canonical 键必须齐全，
    // 否则协议层判 "missing canonical key" 并拒绝整份快照（真实服务端始终返回全量键）。
    claimCollectionTierReward: false,
    claimDailySignReward: false,
    claimSignGradeReward: false,
    claimTaskWeekReward: false,
    claimRoadGrowBoxReward: false,
  };
  Object.assign(settings, settingOverrides);
  return {
    id,
    label: `账号 ${id}`,
    hasCredentials: true,
    missingFields: [],
    settings,
    settingsEpoch: "00000000-0000-4000-8000-0000000000a1",
    settingsRevision: 0,
    settingsKeyRevisions: Object.fromEntries(Object.keys(settings).map((key) => [key, 0])),
    runtimeSyncStatus: "synced",
    serverIdx: 1,
  };
}
function refreshRaceRuntime(options = {}) {
  const run = options.startRequested
    ? {
        profileId: "p1",
        pid: 321,
        startedAt: "2026-08-14T12:00:00.000Z",
        artifactCompletion: {
          garden: { complete: Boolean(options.artifactComplete) },
        },
      }
    : null;
  return {
    activeTasks: [],
    activeByProfile: run ? { p1: run } : {},
    lastTaskExits: {},
    runningCount: 0,
    legacyProcesses: [],
    server: { port: 43722, pid: 100, lock: true },
  };
}
function refreshRaceExperienceGuard(stateRevision = 7, options = {}) {
  return {
    profileId: "p1",
    state: {
      stateRevision,
      armedLevel: 19,
      ceilingLevel: 19,
      lastAuthoritativeLevel: 20,
      breached: options.breached ?? true,
      invalid: options.invalid ?? false,
    ...(options.invalidReason ? { invalidReason: options.invalidReason } : {}),
    },
    pendingRearm: options.pending ? { requestId: "rearm-p1" } : null,
    pendingSettlement: options.pendingSettlement || null,
    pendingSettlementRecovery: options.pendingSettlementRecovery || null,
  };
}
function findRefreshRaceById(root, id) {
  if (root?.id === id) return root;
  for (const child of root?.children || []) {
    const match = findRefreshRaceById(child, id);
    if (match) return match;
  }
  return null;
}
function findRefreshRaceByAttribute(root, name, value) {
  if (root?.getAttribute?.(name) === value) return root;
  for (const child of root?.children || []) {
    const match = findRefreshRaceByAttribute(child, name, value);
    if (match) return match;
  }
  return null;
}
function findRefreshRaceByProfileId(root, profileId) {
  if (root?.getAttribute?.("data-profile-id") === profileId) return root;
  for (const child of root?.children || []) {
    const match = findRefreshRaceByProfileId(child, profileId);
    if (match) return match;
  }
  return null;
}
function refreshRaceJsonResponse(data, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return headers[String(name).toLowerCase()] || null;
      },
    },
    async json() {
      return data;
    },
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

export { actionLogNodeIds, canonicalSettingsControls, createRefreshRaceHarness, RefreshRaceDocument, RefreshRaceElement, refreshRaceProfile, refreshRaceRuntime, refreshRaceExperienceGuard, findRefreshRaceById, findRefreshRaceByAttribute, findRefreshRaceByProfileId, refreshRaceJsonResponse, refreshRaceDeferred, flushRefreshRaceTasks };
