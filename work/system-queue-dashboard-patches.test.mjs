import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readAppSource, readQueueDashboardSource, readStylesSource } from "./fixtures/public-source-bundle.mjs";
import { queueModule, cyclicModule, createQueueDashboardRenderer, buildCyclicStoryView, CONTROL_IDS, createRenderer, queueView, withValue, createFixture, FakeDocument, FakeElement, findById, findByAttribute, findAllByAttribute, assertDomRecords, normalizeDomRecord, describeDomNode, functionSlice } from "./fixtures/queue-dashboard-test-fixture.mjs";

test("cyclic story auto submit toggle patches checked, disabled, and copy without rebuilds", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  renderer.render(view);
  const toggle = findById(fixture.document.body, "cyclicStoryAutoSubmitToggle");
  const onlyHighestToggle = findById(
    fixture.document.body,
    "cyclicStoryOnlyHighestExperienceToggle",
  );
  const enabledText = findByAttribute(
    fixture.document.body,
    "data-cyclic-story-field",
    "auto-submit-enabled",
  );
  assert.ok(toggle);
  assert.ok(onlyHighestToggle);
  assert.equal(toggle.checked, false);
  assert.equal(toggle.disabled, false);
  assert.equal(onlyHighestToggle.checked, false);
  assert.equal(onlyHighestToggle.disabled, true);
  assert.equal(enabledText.textContent, "关闭");
  fixture.clearWrites();

  const enabledView = withValue(view, ["cyclicStory", "autoSubmitEnabled"], true);
  // app.js 每次重建 view 时 buildCyclicStoryView 会同步计算 enabledText
  enabledView.cyclicStory.enabledText = "开启";
  enabledView.cyclicStory.onlyHighestExperienceDisabled = false;
  renderer.render(enabledView);
  assertDomRecords(fixture.writes, [
    { node: toggle, kind: "property", name: "checked", value: true },
    { node: enabledText, kind: "property", name: "textContent", value: "开启" },
    { node: onlyHighestToggle, kind: "property", name: "disabled", value: false },
  ]);
  assertDomRecords(fixture.structuralWrites, []);

  fixture.clearWrites();
  const disabledView = withValue(enabledView, ["cyclicStory", "disabled"], true);
  renderer.render(disabledView);
  assertDomRecords(fixture.writes, [
    { node: toggle, kind: "property", name: "disabled", value: true },
  ]);
  assertDomRecords(fixture.structuralWrites, []);

  fixture.clearWrites();
  renderer.render(structuredClone(disabledView));
  assertDomRecords(fixture.writes, []);
  assertDomRecords(fixture.structuralWrites, []);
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

  assertDomRecords(fixture.writes, [
    { node: cycle, kind: "property", name: "textContent", value: "11" },
    { node: freeWater, kind: "class-toggle", name: "pending", value: true },
    { node: freeWater, kind: "class-toggle", name: "idle", value: false },
    { node: pending, kind: "property", name: "textContent", value: "1" },
  ]);
  assertDomRecords(fixture.structuralWrites, []);
});

test("independent queue values patch only their own dynamic leaf", () => {
  const cases = [
    [["cycle"], "cycle", "11"],
    [["step"], "step", "submitOrders"],
    [["common", "waterwheel", "waterDrop"], "waterwheel-water-drop", "33/65"],
    [["common", "waterwheel", "nextDrop"], "waterwheel-next-drop", "1分08秒"],
    [["common", "waterwheel", "bucketCurrent"], "waterwheel-bucket-current", "31"],
    [["common", "waterwheel", "bucketMax"], "waterwheel-bucket-max", "61"],
    [["common", "waterwheel", "claimedToday"], "waterwheel-claimed-today", "11"],
    [["common", "waterwheel", "dailyMax"], "waterwheel-daily-max", "61"],
    [["common", "waterwheel", "dailyRemaining"], "waterwheel-daily-remaining", "50"],
    [["common", "waterwheel", "nextGeneration"], "waterwheel-next-generation", "29秒"],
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
    [["common", "customer", "status"], "customer-order-status", "等待顾客"],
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

    assertDomRecords(fixture.writes, [
      { node, kind: "property", name: "textContent", value },
    ], path.join("."));
    assertDomRecords(fixture.structuralWrites, [], path.join("."));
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

    assertDomRecords(fixture.writes, expectedWrites, path.join("."));
    assertDomRecords(fixture.structuralWrites, [], path.join("."));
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

  assertDomRecords(fixture.writes, [{ node: fixture.nodes.automationStopTitle, kind: "property", name: "textContent", value: "登录状态停止" }]);
  assertDomRecords(fixture.structuralWrites, []);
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
  assertDomRecords(fixture.writes, [
    { node: threshold, kind: "property", name: "textContent", value: "9180" },
  ]);

  fixture.clearWrites();
  renderer.render(view, {
    dirtyControlIds: new Set([input.id]),
    forceControlIds: new Set([input.id]),
  });
  assert.equal(input.value, "0.05");
  assertDomRecords(fixture.writes, [
    { node: input, kind: "property", name: "value", value: "0.05" },
    { node: threshold, kind: "property", name: "textContent", value: "9179" },
  ]);
});

test("experience guard card exposes explicit rearm only for a recoverable persistent lock", () => {
  const fixture = createFixture();
  const rearmCalls = [];
  const renderer = createRenderer(fixture, {
    onExperienceGuardRearm: () => rearmCalls.push("rearm"),
  });
  const view = queueView();
  renderer.render(view);
  const button = findById(fixture.document.body, "experienceGuardRearmButton");
  const note = findByAttribute(
    fixture.document.body,
    "data-queue-field",
    "experience-rearm-status",
  );

  assert.ok(button);
  assert.equal(button.hidden, true);

  const blocked = structuredClone(view);
  blocked.common.experienceGuard = {
    ...blocked.common.experienceGuard,
    state: "blocked",
    panelBlocked: true,
    rearmVisible: true,
    rearmDisabled: false,
    rearmPending: false,
    rearmStatus: "停止或重启不会解除；请确认当前等级后重新布防。",
  };
  renderer.render(blocked);

  assert.equal(button.hidden, false);
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, "重新布防当前等级");
  assert.equal(note.textContent, "停止或重启不会解除；请确认当前等级后重新布防。");
  button.click();
  assert.deepEqual(rearmCalls, ["rearm"]);

  const pending = structuredClone(blocked);
  pending.common.experienceGuard.rearmDisabled = true;
  pending.common.experienceGuard.rearmPending = true;
  pending.common.experienceGuard.rearmStatus = "重新布防已提交，等待实时等级确认。";
  renderer.render(pending);
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, "等待权威确认");
  assert.equal(note.textContent, "重新布防已提交，等待实时等级确认。");
});
