import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readAppSource, readQueueDashboardSource, readStylesSource } from "./fixtures/public-source-bundle.mjs";
import { queueModule, cyclicModule, createQueueDashboardRenderer, buildCyclicStoryView, CONTROL_IDS, createRenderer, queueView, withValue, createFixture, FakeDocument, FakeElement, findById, findByAttribute, findAllByAttribute, assertDomRecords, normalizeDomRecord, describeDomNode, functionSlice } from "./fixtures/queue-dashboard-test-fixture.mjs";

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
    assertDomRecords(fixture.structuralWrites, [], item.id);

    fixture.clearWrites();
    renderer.render(next, {
      dirtyControlIds: new Set([item.id]),
      forceControlIds: new Set([item.id]),
    });
    assert.equal(control.value, item.serverValue, item.id);
    assertDomRecords(fixture.writes, [
      { node: control, kind: "property", name: "value", value: item.serverValue },
    ], item.id);
  }
});

test("flower rack options follow the current account and retain an outside Top 5 selection", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const accountA = queueView();
  accountA.secondary.flowerRack = {
    ...accountA.secondary.flowerRack,
    selectedArtId: "302009",
    options: [
      { artId: null, label: "不自动上架", description: "只收取到期金币" },
      { artId: 302009, label: "302009(幽木流芳+星河映蕊+蜜合月见草+金白德鸢)", description: "金币单价 1200" },
      { artId: 301722, label: "301722(丹青瓷瓶+轻紫大花葱+蓝叶苏铁+粉鹤芋)", description: "金币单价 1100" },
    ],
  };

  renderer.render(accountA);
  const select = findById(fixture.document.body, "flowerRackTargetSelect");
  assert.equal(select.value, "302009");
  assert.deepEqual(
    select.children.map((option) => [option.getAttribute("value"), option.textContent]),
    [
      ["", "不自动上架"],
      ["302009", "302009(幽木流芳+星河映蕊+蜜合月见草+金白德鸢)"],
      ["301722", "301722(丹青瓷瓶+轻紫大花葱+蓝叶苏铁+粉鹤芋)"],
    ],
  );

  const accountB = structuredClone(accountA);
  accountB.secondary.flowerRack.selectedArtId = "305101";
  accountB.secondary.flowerRack.options = [
    { artId: null, label: "不自动上架", description: "只收取到期金币" },
    { artId: 300307, label: "300307(云纹瓶+红玫瑰)", description: "金币单价 900" },
    { artId: 305101, label: "305101(藤韵花篮+棉花小熊+轮生冬青+粉红木槿花)", description: "上次选择，不在当前金币 Top 5 中" },
  ];

  fixture.document.activeElement = select;
  select.value = "301722";
  fixture.clearWrites();
  renderer.render(accountB, { dirtyControlIds: new Set(["flowerRackTargetSelect"]) });
  assert.equal(select.value, "301722");
  assert.deepEqual(
    select.children.map((option) => option.getAttribute("value")),
    ["", "302009", "301722"],
  );
  assertDomRecords(fixture.structuralWrites, []);

  renderer.render(accountB, { forceControlIds: new Set(["flowerRackTargetSelect"]) });

  assert.equal(select.value, "305101");
  assert.deepEqual(
    select.children.map((option) => [option.getAttribute("value"), option.textContent]),
    [
      ["", "不自动上架"],
      ["300307", "300307(云纹瓶+红玫瑰)"],
      ["305101", "305101(藤韵花篮+棉花小熊+轮生冬青+粉红木槿花)"],
    ],
  );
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
  assertDomRecords(fixture.structuralWrites, []);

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
  assertDomRecords(fixture.structuralWrites, []);
});

test("T5 connects ordinary contents, cyclic note, and team archives to keyed renderers", async () => {
  const [app, queueCollections, archiveView, tasks] = await Promise.all([
    readAppSource(),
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
