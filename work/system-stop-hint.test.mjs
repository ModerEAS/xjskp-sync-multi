// 停止收尾提示：点「停止」后界面必须说明「正在收尾」，不能让用户以为卡死。
//
// 背景：2026-12-09 优雅停止改造后，停止会「先做完手上这条请求再停」，
// 有在途请求时最长约 30 秒（work/system/process-manager-stop.mjs 的 gracefulStopDrainMs）。
// 这些数据前端本来就拿得到，本用例锁定纯前端显示：
//   - state.pendingAction（点击停止的时刻）→ 收尾文案与 30 秒超时文案；
//   - /api/runtime 的 inflightRecovery → 「上次中断结果未知、不会重发」一行提示。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readAppSource, readStylesSource } from "./fixtures/public-source-bundle.mjs";
import { formatCompactDateTime } from "./system/public/app-utils.js";
import * as messages from "./system/public/app-messages.js";
import { createUpperDashboardRenderer } from "./system/public/upper-dashboard-view.js";

messages.setDeps({ formatCompactDateTime });

const STOP_GRACE_MS = 30_000;
const CLICKED_AT = 1_800_000_000_000;
const STOPPING_TEXT = "正在收尾，最多约 30 秒";
const FORCED_TEXT = "收尾超时，正在强制停止";

test("停止进行中显示「正在收尾」，超过 30 秒改为「强制停止」", () => {
  const pending = { action: "stop", profileId: "main", startedAt: CLICKED_AT };

  assert.deepEqual(messages.buildStopPendingHint(pending, CLICKED_AT + 1_000), {
    visible: true,
    state: "progress",
    text: STOPPING_TEXT,
  });
  assert.deepEqual(messages.buildStopPendingHint(pending, CLICKED_AT + STOP_GRACE_MS - 1), {
    visible: true,
    state: "progress",
    text: STOPPING_TEXT,
  });
  assert.deepEqual(messages.buildStopPendingHint(pending, CLICKED_AT + STOP_GRACE_MS), {
    visible: true,
    state: "warning",
    text: FORCED_TEXT,
  });

  // 其他动作（启动/一轮/查订单/验证）不显示收尾提示。
  for (const action of ["start", "once", "orders", "validate"]) {
    assert.equal(
      messages.buildStopPendingHint({ action, profileId: "main", startedAt: CLICKED_AT }, CLICKED_AT + 1_000).visible,
      false,
      action,
    );
  }
  // 没有待处理动作（=停止已完成 / 从未点击）时不显示，界面不会留永久转圈。
  assert.equal(messages.buildStopPendingHint(null, CLICKED_AT).visible, false);
  assert.equal(messages.buildStopPendingHint(undefined, CLICKED_AT).visible, false);
});

test("点击停止记录开始时间，停止结束后提示必须消失", () => {
  const state = { pendingAction: null };
  messages.setDeps({
    state,
    formatCompactDateTime,
    beginRefreshGeneration: () => 0,
    renderWizard: () => {},
    renderTask: () => {},
  });

  messages.setPendingAction("stop", "main");
  const pending = state.pendingAction;
  assert.equal(pending.action, "stop");
  assert.equal(typeof pending.startedAt, "number");
  assert.equal(messages.buildStopPendingHint(pending, pending.startedAt).visible, true);

  messages.clearPendingAction("stop", "main");
  assert.equal(state.pendingAction, null);
  assert.equal(messages.buildStopPendingHint(state.pendingAction, pending.startedAt).visible, false);

  messages.setDeps({ formatCompactDateTime });
});

test("上次中断遗留的在途请求只提示「结果未知、不会重发」一行", () => {
  assert.equal(messages.buildInflightRecoveryHint(null).visible, false);
  assert.equal(messages.buildInflightRecoveryHint({ count: 0, last: null }).visible, false);

  const hint = messages.buildInflightRecoveryHint({
    count: 1,
    last: {
      profileId: "main",
      iface: "gs.orderTeam.submitOrder",
      phase: "sent",
      archivedAt: "2026-12-09T05:20:00.000Z",
    },
  });
  assert.equal(hint.visible, true);
  assert.equal(hint.state, "warning");
  assert.match(hint.text, /1 条在途请求结果未知/);
  assert.match(hint.text, /不会重发/);
  assert.match(hint.text, /gs\.orderTeam\.submitOrder/);
  assert.match(hint.text, /main/);
  assert.match(hint.text, /归档于/);
});

test("任务面板渲染器单独更新两条提示，重复快照零写入", () => {
  const fixture = createTrackedFixture();
  const renderer = createUpperDashboardRenderer(fixture.getNode);

  const runningView = createTaskView({
    stopHint: { visible: true, state: "progress", text: STOPPING_TEXT },
    inflightHint: { visible: true, state: "warning", text: "上次中断时有 1 条在途请求结果未知，已归档、不会重发" },
  });
  // 首帧把节点写到位（其余任务面板字段这里不看）。
  renderer.renderTask(runningView);
  assert.deepEqual(
    fixture.writes
      .filter(({ target }) => target === "stopPendingHint" || target === "inflightRecoveryHint")
      .map(({ target, kind, name, value }) => ({ target, kind, name, value })),
    [
      { target: "stopPendingHint", kind: "attribute-set", name: "data-state", value: "progress" },
      { target: "stopPendingHint", kind: "property", name: "textContent", value: STOPPING_TEXT },
      { target: "inflightRecoveryHint", kind: "attribute-set", name: "data-state", value: "warning" },
      { target: "inflightRecoveryHint", kind: "property", name: "textContent", value: "上次中断时有 1 条在途请求结果未知，已归档、不会重发" },
    ],
  );

  fixture.clearWrites();
  renderer.renderTask(runningView);
  assert.deepEqual(fixture.writes, []);

  // 超过 30 秒：只改收尾提示那一行，其他节点一个都不动。
  renderer.renderTask(createTaskView({
    stopHint: { visible: true, state: "warning", text: FORCED_TEXT },
    inflightHint: { visible: true, state: "warning", text: "上次中断时有 1 条在途请求结果未知，已归档、不会重发" },
  }));
  assert.deepEqual(
    fixture.writes.map(({ target, kind, name, value }) => ({ target, kind, name, value })),
    [
      { target: "stopPendingHint", kind: "attribute-set", name: "data-state", value: "warning" },
      { target: "stopPendingHint", kind: "property", name: "textContent", value: FORCED_TEXT },
    ],
  );

  // 停止完成：两行都必须回到隐藏。
  fixture.clearWrites();
  renderer.renderTask(createTaskView({
    stopHint: { visible: false, state: "progress", text: "" },
    inflightHint: { visible: false, state: "warning", text: "" },
  }));
  assert.deepEqual(
    fixture.writes.map(({ target, kind, name, value }) => ({ target, kind, name, value })),
    [
      { target: "stopPendingHint", kind: "property", name: "hidden", value: true },
      { target: "inflightRecoveryHint", kind: "property", name: "hidden", value: true },
    ],
  );
});

test("任务面板渲染参数接上点击中的停止与 inflightRecovery，停止完成后回到隐藏", async () => {
  const renderModule = await import("./system/public/app-render.js");
  const state = {
    profiles: [{ id: "main", label: "主号", hasCredentials: true, serverIdx: 726 }],
    selectedProfileId: "main",
    pendingAction: { action: "stop", profileId: "main", startedAt: Date.now() },
    runtime: {
      inflightRecovery: {
        count: 1,
        last: { profileId: "main", iface: "gs.orderTeam.submitOrder", archivedAt: "2026-12-09T05:20:00.000Z" },
      },
    },
  };
  let captured = null;
  renderModule.setDeps({
    state,
    upperDashboard: { renderTask: (view) => { captured = view; } },
    currentProfile: () => state.profiles[0],
    currentProfileRun: () => null,
    formatDateTime: (value) => String(value),
    modeText: () => "循环",
    pendingActionText: messages.pendingActionText,
    buildStopPendingHint: messages.buildStopPendingHint,
    buildInflightRecoveryHint: messages.buildInflightRecoveryHint,
  });

  renderModule.renderTask();
  assert.equal(captured.stopHint.visible, true);
  assert.equal(captured.stopHint.text, STOPPING_TEXT);
  assert.equal(captured.inflightHint.visible, true);
  assert.match(captured.inflightHint.text, /不会重发/);

  // 停止返回后：pendingAction 清空 + 没有遗留归档 → 两行都隐藏（不会留永久转圈）。
  state.pendingAction = null;
  state.runtime = {};
  renderModule.renderTask();
  assert.equal(captured.stopHint.visible, false);
  assert.equal(captured.inflightHint.visible, false);
});

test("控制台把两条提示接到任务面板，并复用现有行内提示样式", async () => {
  const [html, styles, appSource] = await Promise.all([
    readFile("work/system/public/index.html", "utf8"),
    readStylesSource(),
    readAppSource(),
  ]);

  for (const id of ["stopPendingHint", "inflightRecoveryHint"]) {
    assert.equal((html.match(new RegExp(`id="${id}"`, "g")) || []).length, 1, `${id} 必须存在且只出现一次`);
  }

  // 复用现有「行内提示条」外观：与 .game-data-sync-feedback 同一组样式规则。
  const feedbackStart = styles.indexOf(".game-data-sync-feedback");
  const feedbackEnd = styles.indexOf(".profile-chip", feedbackStart);
  assert.ok(feedbackStart >= 0, "找不到 .game-data-sync-feedback 样式");
  assert.ok(feedbackEnd > feedbackStart, "找不到行内提示样式块结尾");
  const feedbackRule = styles.slice(feedbackStart, feedbackEnd);
  assert.match(feedbackRule, /\.task-stop-hint/);
  assert.match(feedbackRule, /\.task-inflight-hint/);
  assert.match(feedbackRule, /data-state="progress"/);
  assert.match(feedbackRule, /data-state="warning"/);

  // 30 秒是「客户端展示用的期望值」，与服务端 drain 上限一致；停止逻辑本身不动。
  assert.match(appSource, /STOP_PENDING_GRACE_MS = 30_000/);
  assert.match(appSource, /stopHint:\s*buildStopPendingHint\(/);
  assert.match(appSource, /inflightHint:\s*buildInflightRecoveryHint\(/);
  assert.match(appSource, /state\.runtime\?\.inflightRecovery/);
});

function createTaskView(overrides = {}) {
  return {
    profileName: "主号",
    profileId: "main",
    hasProfile: true,
    mode: "正在停止…",
    pid: "4321",
    startedAt: "2026/12/09 13:00:00",
    doubleGoldRemaining: "-",
    startDisabled: true,
    onceDisabled: true,
    ordersDisabled: true,
    stopDisabled: true,
    resetDisabled: false,
    deleteDisabled: true,
    stopHint: { visible: false, state: "progress", text: "" },
    inflightHint: { visible: false, state: "warning", text: "" },
    ...overrides,
  };
}

function createTrackedFixture() {
  const nodes = new Map();
  const writes = [];
  const getNode = (id) => {
    if (!nodes.has(id)) nodes.set(id, createTrackedNode(id, writes));
    return nodes.get(id);
  };
  return {
    getNode,
    writes,
    clearWrites() {
      writes.length = 0;
    },
  };
}

function createTrackedNode(target, writes) {
  const values = { textContent: "", hidden: false, disabled: false };
  const attributes = new Map();
  const node = {
    getAttribute(name) {
      return attributes.has(name) ? attributes.get(name) : null;
    },
    setAttribute(name, value) {
      const normalizedValue = String(value);
      attributes.set(name, normalizedValue);
      writes.push({ target, kind: "attribute-set", name, value: normalizedValue });
    },
    removeAttribute(name) {
      attributes.delete(name);
      writes.push({ target, kind: "attribute-remove", name, value: null });
    },
    classList: {
      contains: () => false,
      toggle: () => {},
    },
  };
  for (const propertyName of ["textContent", "hidden", "disabled"]) {
    Object.defineProperty(node, propertyName, {
      get() {
        return values[propertyName];
      },
      set(value) {
        values[propertyName] = value;
        writes.push({ target, kind: "property", name: propertyName, value });
      },
    });
  }
  return node;
}
