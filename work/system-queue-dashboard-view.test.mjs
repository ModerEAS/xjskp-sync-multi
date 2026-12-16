import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readAppSource, readQueueDashboardSource, readStylesSource } from "./fixtures/public-source-bundle.mjs";
import { queueModule, cyclicModule, createQueueDashboardRenderer, buildCyclicStoryView, CONTROL_IDS, createRenderer, queueView, withValue, createFixture, FakeDocument, FakeElement, findById, findByAttribute, findAllByAttribute, assertDomRecords, normalizeDomRecord, describeDomNode, functionSlice } from "./fixtures/queue-dashboard-test-fixture.mjs";

test("T4 exposes fixed queue cards, controls, and activity slots without queue rebuilds", async () => {
  assert.equal(typeof createQueueDashboardRenderer, "function");
  assert.equal(typeof buildCyclicStoryView, "function");
  const [app, view] = await Promise.all([
    readAppSource(),
    readQueueDashboardSource(),
  ]);
  const renderQueueSource = functionSlice(app, "renderQueue", "buildQueueDashboardView");
  const stopBannerSource = functionSlice(app, "renderAutomationStopBanner", "getExperienceGuardStopInfo", false);
  assert.doesNotMatch(renderQueueSource, /queueMatrix"\)\.innerHTML|activeElement[\s\S]*return;/);
  assert.doesNotMatch(stopBannerSource, /innerHTML/);
  assert.doesNotMatch(view, /innerHTML|outerHTML|insertAdjacentHTML|replaceChildren/);

  const fixture = createFixture();
  createRenderer(fixture);
  // 17 张固定卡片 = 原 13 张 + 「看视频奖励」+「等级奖励补领」+「邮件附件自动领取」+ 花笺集芳动态卡
  // 18 张固定卡片 = 原 13 张 +「看视频奖励」+「等级奖励补领」+「邮件附件自动领取」+「为紫打call 每日免费道具」+ 花笺集芳动态卡
  assert.equal(findAllByAttribute(fixture.nodes.queueMatrix, "data-queue-card").length, 18);
  assert.equal(findAllByAttribute(fixture.nodes.queueMatrix, "data-cyclic-story-slot").length, 3);
  for (const id of CONTROL_IDS) assert.ok(findById(fixture.document.body, id), id);
});

test("flower rack is the first secondary card and is registered as a two-cell card", async () => {
  const fixture = createFixture();
  createRenderer(fixture);
  const cards = findAllByAttribute(fixture.nodes.queueMatrix, "data-queue-card");
  // 「看视频奖励」「等级奖励补领」紧跟水车卡片（水车视频奖励开关在水车卡里，其余 6 项在视频卡）。
  assert.deepEqual(cards.slice(0, 12).map((card) => card.getAttribute("data-queue-card")), [
    "waterwheel",
    "video-reward",
    "level-reward",
    "mail-claim",
    "yz-call",
    "free-water",
    "ordinary-resident",
    "satin-material",
    "experience-guard",
    "land-replant",
    "main-task",
    "customer-order",
  ]);
  assert.deepEqual(cards.slice(12, 17).map((card) => card.getAttribute("data-queue-card")), [
    "flower-rack",
    "palace-order",
    "guild-land",
    "pearl",
    "material-shop",
  ]);
  // 占格由注册表登记的尺寸决定：顾客订单 md（1 格），花架金币 lg（容器够宽时 2 格）。
  assert.equal(cards[11].getAttribute("data-card-size"), "md");
  assert.equal(cards[12].getAttribute("data-card-size"), "lg");

  const styles = await readStylesSource();
  assert.match(
    styles,
    /@container\s+cards\s*\(min-width:\s*612px\)[\s\S]*?\.queue-card\[data-card-size="lg"\]\s*\{\s*grid-column:\s*span 2;/,
  );
});

test("cyclic-note uses its dedicated tab, selected state, and collection host", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  view.activeTab = "cyclic-note";
  view.secondary.cyclicNoteVisible = true;

  renderer.render(view);

  assert.equal(fixture.nodes.queueTabCyclicNote.classList.contains("active"), true);
  assert.equal(fixture.nodes.queueTabCyclicNote.getAttribute("aria-selected"), "true");
  assert.equal(fixture.nodes.queueTabCommon.classList.contains("active"), false);
  assert.equal(fixture.nodes.queueTabCommon.getAttribute("aria-selected"), "false");
  assert.equal(fixture.nodes.queueMatrix.getAttribute("class"), "queue-matrix queue-matrix-cyclic-note");
  assert.equal(findById(fixture.nodes.queueMatrix, "cyclicNoteHost").hidden, false);

  renderer.render({ ...view, activeTab: "secondary" });

  assert.equal(fixture.nodes.queueTabCyclicNote.getAttribute("aria-selected"), "false");
  assert.equal(findById(fixture.nodes.queueMatrix, "cyclicNoteHost").hidden, true);
});

test("customer order card shows how many orders were skipped for an unknown reward", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  renderer.render(view);
  const skipLeaf = findByAttribute(
    fixture.document.body,
    "data-queue-field",
    "customer-order-unknown-reward-skip",
  );
  assert.ok(skipLeaf, "顾客订单卡必须暴露「未知收益跳过」叶子");
  // 0 单不显示：不给用户「跳过 0 单」这种噪音。
  assert.equal(skipLeaf.hidden, true);

  const skipped = structuredClone(view);
  skipped.common.customer.unknownRewardSkipVisible = true;
  skipped.common.customer.unknownRewardSkipText = "未知收益跳过 3 单";
  fixture.clearWrites();
  renderer.render(skipped);
  assert.equal(skipLeaf.hidden, false);
  assert.equal(skipLeaf.textContent, "未知收益跳过 3 单");
  // 只改一个叶子，不重建卡片。
  assertDomRecords(fixture.structuralWrites, []);

  // 回到 0 单时再次隐藏（不残留上一次的文案）。
  fixture.clearWrites();
  renderer.render(view);
  assert.equal(skipLeaf.hidden, true);
  assert.equal(skipLeaf.textContent, "");
  assertDomRecords(fixture.structuralWrites, []);
});

test("flower rack card shows this batch pending gold and how long it has been selling", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  renderer.render(view);
  const gold = findByAttribute(fixture.document.body, "data-queue-field", "flower-rack-pending-gold");
  const elapsed = findByAttribute(fixture.document.body, "data-queue-field", "flower-rack-elapsed");
  assert.ok(gold, "花架卡必须有「本批待收金币」格");
  assert.ok(elapsed, "花架卡必须有「这批已挂多久」格");
  // 拿不到时整格隐藏（不显示「-」占位）。
  assert.equal(gold.parentNode.parentNode.hidden, true);
  assert.equal(elapsed.parentNode.parentNode.hidden, true);
  assert.equal(gold.parentNode.parentNode.classList.contains("queue-stat"), true);
  assert.equal(elapsed.parentNode.parentNode.classList.contains("queue-stat"), true);

  const loaded = structuredClone(view);
  loaded.secondary.flowerRack.pendingGoldVisible = true;
  loaded.secondary.flowerRack.pendingGoldText = "约 2万零112 金币（按当前 2 倍结算）";
  loaded.secondary.flowerRack.elapsedVisible = true;
  loaded.secondary.flowerRack.elapsedText = "已挂 10分40秒，还剩 38分00秒";
  fixture.clearWrites();
  renderer.render(loaded);
  assert.equal(gold.parentNode.parentNode.hidden, false);
  assert.equal(elapsed.parentNode.parentNode.hidden, false);
  assert.equal(gold.textContent, "约 2万零112 金币（按当前 2 倍结算）");
  assert.equal(elapsed.textContent, "已挂 10分40秒，还剩 38分00秒");
  assertDomRecords(fixture.structuralWrites, []);

  // 同一视图重复渲染零写（保持原有「轮询不抖动」契约）。
  fixture.clearWrites();
  renderer.render(structuredClone(loaded));
  assertDomRecords(fixture.writes, []);
  assertDomRecords(fixture.structuralWrites, []);
});

test("customer order card renders daily count and exact reward release controls", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  view.common.customer = {
    state: "pending",
    hasData: true,
    pending: "2",
    dailyCompleted: "61",
    dailyLimit: "350",
    reward1Enabled: true,
    reward2Enabled: false,
    reward3Enabled: true,
    rewardControlsDisabled: false,
    rewardReleaseSummary: "放行收益 1、3；未选收益保持待处理或按官方按钮拒绝",
    settingsStatus: "设置已同步",
    status: "有 2 项待处理",
    rule: "按收益精确放行；库存/花艺保护继续生效",
  };

  renderer.render(view);

  assert.equal(
    findByAttribute(fixture.document.body, "data-queue-field", "customer-order-daily-completed").textContent,
    "61",
  );
  assert.equal(
    findByAttribute(fixture.document.body, "data-queue-field", "customer-order-daily-limit").textContent,
    "350",
  );
  assert.equal(findById(fixture.document.body, "customerOrderReward1Toggle").checked, true);
  assert.equal(findById(fixture.document.body, "customerOrderReward2Toggle").checked, false);
  assert.equal(findById(fixture.document.body, "customerOrderReward3Toggle").checked, true);
  const customerCard = findByAttribute(fixture.document.body, "data-queue-card", "customer-order");
  const customerBody = findByAttribute(customerCard, "data-card-part", "body");
  const dailyMetrics = customerBody.children.find((child) => child.classList.contains("customer-order-daily-metrics"));
  assert.ok(dailyMetrics);
  assert.equal(dailyMetrics.children.length, 1);
  assert.equal(dailyMetrics.children[0].children[0].textContent, "今日完成");
  assert.deepEqual(
    Array.from(dailyMetrics.children[0].children[1].children).map((child) => child.textContent),
    ["61", "/", "350"],
  );
  const releasePanel = customerBody.children.find((child) => child.classList.contains("customer-order-reward-switches"));
  assert.ok(releasePanel);
  assert.equal(releasePanel.children[0].textContent, "花坊币收益放行");
  for (const reward of [1, 2, 3]) {
    const id = `customerOrderReward${reward}Toggle`;
    const label = findByAttribute(customerCard, "for", id);
    assert.equal(label.parentNode, releasePanel);
    assert.equal(label.classList.contains("queue-switch"), true);
    assert.equal(label.children[0].id, id);
    assert.equal(label.children[1].textContent, `收益 ${reward}`);
  }
  assert.equal(findById(fixture.document.body, "customerOrderReward1Toggle").disabled, false);
  assert.equal(
    findByAttribute(fixture.document.body, "data-queue-field", "customer-order-settings-status").textContent,
    "设置已同步",
  );

  const unknown = structuredClone(view);
  unknown.common.customer.dailyCompleted = "-";
  unknown.common.customer.dailyLimit = "-";
  unknown.common.customer.rewardControlsDisabled = true;
  unknown.common.customer.settingsStatus = "设置冲突，已暂停修改";
  renderer.render(unknown);
  assert.equal(findById(fixture.document.body, "customerOrderReward1Toggle").disabled, true);
  assert.equal(
    findByAttribute(fixture.document.body, "data-queue-field", "customer-order-daily-completed").textContent,
    "-",
  );
  assert.equal(
    findByAttribute(fixture.document.body, "data-queue-field", "customer-order-daily-limit").textContent,
    "-",
  );
});

test("satin and material render independent status and missing detail leaves", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  view.common.satin.satinCooldown = "缺少材料";
  view.common.satin.satinMissing = "黄玫瑰(1/0)";
  view.common.satin.materialCooldown = "冷却中（3分20秒）";
  view.common.satin.materialMissing = "无";

  renderer.render(view);

  assert.equal(
    findByAttribute(fixture.document.body, "data-queue-field", "satin-cooldown")?.textContent,
    "缺少材料",
  );
  assert.equal(
    findByAttribute(fixture.document.body, "data-queue-field", "satin-missing")?.textContent,
    "黄玫瑰(1/0)",
  );
  assert.equal(
    findByAttribute(fixture.document.body, "data-queue-field", "material-cooldown")?.textContent,
    "冷却中（3分20秒）",
  );
  assert.equal(
    findByAttribute(fixture.document.body, "data-queue-field", "material-missing")?.textContent,
    "无",
  );
});

test("satin material metrics use the stock row followed by silk and material rows", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  renderer.render(queueView());

  const card = findByAttribute(fixture.nodes.queueMatrix, "data-queue-card", "satin-material");
  const metrics = findByAttribute(card, "data-card-part", "body").children.find((child) => child.classList.contains("satin-material-metrics"));
  assert.ok(metrics);
  assert.deepEqual(
    Array.from(metrics.children).map((metricRoot) => metricRoot.children[0].textContent),
    ["丝绸", "建材", "丝绸完成", "丝绸状态", "丝绸缺货", "建材完成", "建材状态", "建材缺货"],
  );
  assert.deepEqual(
    Array.from(metrics.children).map((metricRoot) => findAllByAttribute(metricRoot, "data-queue-field")[0]?.getAttribute("data-queue-field")),
    [
      "satin-value",
      "material-value",
      "satin-completed",
      "satin-cooldown",
      "satin-missing",
      "material-completed",
      "material-cooldown",
      "material-missing",
    ],
  );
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

  assertDomRecords(fixture.writes, []);
  assertDomRecords(fixture.structuralWrites, []);
  assert.deepEqual(findAllByAttribute(fixture.nodes.queueMatrix, "data-queue-card"), cards);
  assert.deepEqual(CONTROL_IDS.map((id) => findById(fixture.document.body, id)), controls);
});

test("waterwheel card renders account bucket receive and indented video bucket controls", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);

  renderer.render(queueView());

  const receiveToggle = findById(fixture.document.body, "waterwheelBucketReceiveToggle");
  const skipToggle = findById(fixture.document.body, "waterwheelVideoBucketSkipToggle");
  const receiveLabel = findByAttribute(
    fixture.document.body,
    "for",
    "waterwheelBucketReceiveToggle",
  );
  const skipLabel = findByAttribute(
    fixture.document.body,
    "for",
    "waterwheelVideoBucketSkipToggle",
  );
  const receiveState = findByAttribute(
    fixture.document.body,
    "data-queue-field",
    "waterwheel-bucket-receive-enabled",
  );
  const explanation = findByAttribute(
    fixture.document.body,
    "data-queue-field",
    "waterwheel-video-bucket-skip-description",
  );

  assert.ok(receiveToggle);
  assert.ok(skipToggle);
  assert.equal(receiveToggle.checked, true);
  assert.equal(receiveToggle.disabled, false);
  assert.equal(skipToggle.checked, false);
  assert.equal(skipToggle.disabled, false);
  assert.equal(receiveLabel.classList.contains("queue-switch"), true);
  assert.equal(skipLabel.classList.contains("queue-switch"), true);
  assert.equal(skipLabel.classList.contains("waterwheel-video-bucket-skip-switch"), true);
  assert.equal(receiveState.textContent, "开启");
  assert.equal(explanation.textContent, "跳过视频观看，领取当前桶基础 3–7 水滴；不是丢弃该桶");

  // 「领取水车视频奖励」开关（水滴×30，每日 6）与水车桶开关并列，默认勾选（可关闭）。
  const videoRewardToggle = findById(fixture.document.body, "waterwheelVideoRewardToggle");
  const videoRewardLabel = findByAttribute(fixture.document.body, "for", "waterwheelVideoRewardToggle");
  const videoRewardExplanation = findByAttribute(
    fixture.document.body,
    "data-queue-field",
    "waterwheel-video-reward-description",
  );
  assert.ok(videoRewardToggle);
  assert.equal(videoRewardToggle.checked, false);
  assert.equal(videoRewardToggle.disabled, false);
  assert.equal(videoRewardLabel.classList.contains("queue-switch"), true);
  assert.equal(videoRewardLabel.classList.contains("waterwheel-video-reward-switch"), true);
  assert.equal(
    videoRewardExplanation.textContent,
    "每日 6 次，水滴 ×30；默认开启，可在此关闭",
  );

  // 与水车桶开关的联动：父开关关闭或不选账号时禁用；不会改写已保存的勾选值。
  const disabledView = queueView();
  disabledView.common.waterwheel.bucketReceiveEnabled = false;
  disabledView.common.waterwheel.bucketReceiveDisabled = false;
  disabledView.common.waterwheel.videoRewardEnabled = true;
  disabledView.common.waterwheel.videoRewardDisabled = true;
  renderer.render(disabledView);
  const disabledToggle = findById(fixture.document.body, "waterwheelVideoRewardToggle");
  assert.equal(disabledToggle.checked, true);
  assert.equal(disabledToggle.disabled, true);
});
