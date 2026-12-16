import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readAppSource, readQueueDashboardSource, readStylesSource } from "./fixtures/public-source-bundle.mjs";
import { queueModule, cyclicModule, createQueueDashboardRenderer, buildCyclicStoryView, CONTROL_IDS, createRenderer, queueView, withValue, createFixture, FakeDocument, FakeElement, findById, findByAttribute, findAllByAttribute, assertDomRecords, normalizeDomRecord, describeDomNode, functionSlice } from "./fixtures/queue-dashboard-test-fixture.mjs";

test("video reward card renders six default-on switches with Chinese frequency copy", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  renderer.render(queueView());

  const card = findByAttribute(fixture.nodes.queueMatrix, "data-queue-card", "video-reward");
  assert.ok(card, "video-reward card must exist");
  const expected = [
    ["videoRewardShopGiftbagYuanbaoToggle", "商城礼包看视频领元宝", "每日 4 次"],
    ["videoRewardShopGiftbagWaterToggle", "商城礼包看视频领水滴", "每日 10 次上限"],
    ["videoRewardPearlToggle", "观看视频领珍珠", "每日 2 次，珍珠 ×500"],
    ["videoRewardDoubleGoldToggle", "看视频双倍金币", "每日上限 999"],
    ["videoRewardWaterSupplementToggle", "中午/晚上水滴补领", "每日 3 次，水滴 ×30"],
    ["videoRewardGuildToggle", "公会视频建设", "每日 1 次，元宝 ×10"],
  ];
  for (const [id, title, description] of expected) {
    const toggle = findById(fixture.document.body, id);
    assert.ok(toggle, id);
    // 2026-12-08 用户决定：6 项默认开启，控制台逐项关闭。
    assert.equal(toggle.checked, true, id);
    assert.equal(toggle.disabled, false, id);
    const label = findByAttribute(card, "for", id);
    // 开关行放在卡片外壳的「身」里（头/身/尾三段结构）。
    assert.equal(label.parentNode, findByAttribute(card, "data-card-part", "body"), id);
    assert.equal(label.classList.contains("queue-switch"), true, id);
    const text = label.children[1];
    assert.equal(text.children[0].textContent, title, id);
    assert.match(text.children[1].textContent, new RegExp(description), id);
  }

  // 卡片顺序：紧跟水车卡片。
  const cards = findAllByAttribute(fixture.nodes.queueMatrix, "data-queue-card");
  const waterwheelIndex = cards.findIndex((node) => node.getAttribute("data-queue-card") === "waterwheel");
  const videoIndex = cards.findIndex((node) => node.getAttribute("data-queue-card") === "video-reward");
  assert.equal(videoIndex, waterwheelIndex + 1);

  // 关闭一项后只翻转该开关。
  const disabledOne = queueView();
  disabledOne.common.videoReward.claimPearlVideoRewardEnabled = false;
  renderer.render(disabledOne);
  assert.equal(findById(fixture.document.body, "videoRewardPearlToggle").checked, false);
  assert.equal(findById(fixture.document.body, "videoRewardGuildToggle").checked, true);

  // 账号不可写时 6 个开关一起禁用。
  const blocked = queueView();
  blocked.common.videoReward.disabled = true;
  renderer.render(blocked);
  for (const [id] of expected) {
    assert.equal(findById(fixture.document.body, id).disabled, true, id);
  }
});

// 用户 2026-12-09 原话：「把图标先做成灰的，实际接完了之后才让我能选」。
// 未接线（服务端 settingAvailability 判定 wired:false）的开关必须：强制显示为关、不可点、旁边写原因；
// 已接线的开关行为完全不变。
test("level reward switches that are not wired are forced off, disabled, and labelled", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  // 即使账号设置里存的是 true（历史脏数据），未接线开关也必须显示为关。
  view.common.levelReward.claimDailySignRewardEnabled = true;
  view.common.levelReward.unwired = {
    claimDailySignReward: "尚未接线，暂不可选",
    claimTaskWeekReward: "尚未接线，暂不可选",
  };
  renderer.render(view);

  const daily = findById(fixture.document.body, "dailySignRewardToggle");
  assert.equal(daily.checked, false, "未接线开关必须显示为关闭（不管存储值）");
  assert.equal(daily.disabled, true, "未接线开关必须不可点");
  const dailyNotice = findByAttribute(
    fixture.document.body,
    "data-queue-field",
    "dailySignRewardToggle-unwired",
  );
  assert.ok(dailyNotice, "未接线开关必须写明原因");
  assert.equal(dailyNotice.textContent, "尚未接线，暂不可选");
  assert.equal(dailyNotice.hidden, false);

  // 已接线的开关（等级奖励补领）行为不变：不额外禁用、不显示原因。
  const wiredToggle = findById(fixture.document.body, "levelRewardSysToggle");
  assert.equal(wiredToggle.disabled, false);
  const wiredNotice = findByAttribute(
    fixture.document.body,
    "data-queue-field",
    "levelRewardSysToggle-unwired",
  );
  assert.equal(wiredNotice.hidden, true, "已接线开关不显示未接线原因");

  // 账号不可写时整卡禁用（旧行为不回退）。
  const blocked = queueView();
  blocked.common.levelReward.disabled = true;
  renderer.render(blocked);
  assert.equal(findById(fixture.document.body, "levelRewardSysToggle").disabled, true);
});

test("waterwheel video bucket child control has real indentation and narrow-screen wrapping styles", async () => {
  const styles = await readStylesSource();

  assert.match(
    styles,
    /\.waterwheel-video-bucket-skip-switch\s*\{(?=[^}]*margin-left:\s*16px)(?=[^}]*min-width:\s*0)[^}]*\}/s,
  );
  assert.match(
    styles,
    /\.waterwheel-video-bucket-skip-switch\s*>\s*span\s*\{(?=[^}]*display:\s*grid)(?=[^}]*min-width:\s*0)[^}]*\}/s,
  );
  assert.match(
    styles,
    /\.waterwheel-video-bucket-skip-switch\s+small\s*\{(?=[^}]*display:\s*block)(?=[^}]*overflow-wrap:\s*anywhere)(?=[^}]*white-space:\s*normal)[^}]*\}/s,
  );
});

test("waterwheel parent off or no account disables the child without losing its saved checked value", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  view.common.waterwheel.videoBucketSkipEnabled = true;
  renderer.render(view);
  const receiveToggle = findById(fixture.document.body, "waterwheelBucketReceiveToggle");
  const skipToggle = findById(fixture.document.body, "waterwheelVideoBucketSkipToggle");
  const receiveState = findByAttribute(
    fixture.document.body,
    "data-queue-field",
    "waterwheel-bucket-receive-enabled",
  );
  fixture.clearWrites();

  const parentOff = structuredClone(view);
  parentOff.common.waterwheel.bucketReceiveEnabled = false;
  parentOff.common.waterwheel.bucketReceiveEnabledText = "关闭";
  parentOff.common.waterwheel.videoBucketSkipDisabled = true;
  renderer.render(parentOff);

  assert.equal(receiveToggle.checked, false);
  assert.equal(receiveState.textContent, "关闭");
  assert.equal(skipToggle.checked, true);
  assert.equal(skipToggle.disabled, true);
  assertDomRecords(fixture.writes, [
    { node: receiveToggle, kind: "property", name: "checked", value: false },
    { node: receiveState, kind: "property", name: "textContent", value: "关闭" },
    { node: skipToggle, kind: "property", name: "disabled", value: true },
  ]);
  assertDomRecords(fixture.structuralWrites, []);
  fixture.clearWrites();

  const parentOn = structuredClone(parentOff);
  parentOn.common.waterwheel.bucketReceiveEnabled = true;
  parentOn.common.waterwheel.bucketReceiveEnabledText = "开启";
  parentOn.common.waterwheel.videoBucketSkipDisabled = false;
  renderer.render(parentOn);

  assert.equal(receiveToggle.checked, true);
  assert.equal(receiveState.textContent, "开启");
  assert.equal(skipToggle.checked, true);
  assert.equal(skipToggle.disabled, false);
  assertDomRecords(fixture.writes, [
    { node: receiveToggle, kind: "property", name: "checked", value: true },
    { node: receiveState, kind: "property", name: "textContent", value: "开启" },
    { node: skipToggle, kind: "property", name: "disabled", value: false },
  ]);
  assertDomRecords(fixture.structuralWrites, []);
  fixture.clearWrites();

  const noAccount = structuredClone(parentOn);
  noAccount.common.waterwheel.bucketReceiveDisabled = true;
  noAccount.common.waterwheel.videoBucketSkipDisabled = true;
  renderer.render(noAccount);

  assert.equal(receiveToggle.disabled, true);
  assert.equal(skipToggle.checked, true);
  assert.equal(skipToggle.disabled, true);
  assertDomRecords(fixture.writes, [
    { node: receiveToggle, kind: "property", name: "disabled", value: true },
    { node: skipToggle, kind: "property", name: "disabled", value: true },
  ]);
  assertDomRecords(fixture.structuralWrites, []);
});

test("waterwheel runtime effective state updates status without overriding profile checked values", () => {
  const fixture = createFixture();
  const renderer = createRenderer(fixture);
  const view = queueView();
  view.common.waterwheel.videoBucketSkipEnabled = true;
  renderer.render(view);
  const receiveToggle = findById(fixture.document.body, "waterwheelBucketReceiveToggle");
  const skipToggle = findById(fixture.document.body, "waterwheelVideoBucketSkipToggle");
  const status = findByAttribute(fixture.document.body, "data-queue-field", "waterwheel-status");
  fixture.clearWrites();

  const runtimeDisabled = structuredClone(view);
  runtimeDisabled.common.waterwheel.effectiveAutoReceiveEnabled = false;
  runtimeDisabled.common.waterwheel.effectiveSkipVideoBucketsEnabled = false;
  runtimeDisabled.common.waterwheel.status = "AUTO_HANDLE_WATERWHEEL 已关闭；仅同步状态";
  renderer.render(runtimeDisabled);

  assert.equal(receiveToggle.checked, true);
  assert.equal(skipToggle.checked, true);
  assertDomRecords(fixture.writes, [
    {
      node: status,
      kind: "property",
      name: "textContent",
      value: "AUTO_HANDLE_WATERWHEEL 已关闭；仅同步状态",
    },
  ]);
  assertDomRecords(fixture.structuralWrites, []);
});

test("each waterwheel switch field patches only its matching dynamic node or property", () => {
  const cases = [
    {
      path: ["common", "waterwheel", "bucketReceiveEnabled"],
      value: false,
      id: "waterwheelBucketReceiveToggle",
      name: "checked",
    },
    {
      path: ["common", "waterwheel", "bucketReceiveDisabled"],
      value: true,
      id: "waterwheelBucketReceiveToggle",
      name: "disabled",
    },
    {
      path: ["common", "waterwheel", "bucketReceiveEnabledText"],
      value: "关闭",
      field: "waterwheel-bucket-receive-enabled",
      name: "textContent",
    },
    {
      path: ["common", "waterwheel", "videoBucketSkipEnabled"],
      value: true,
      id: "waterwheelVideoBucketSkipToggle",
      name: "checked",
    },
    {
      path: ["common", "waterwheel", "videoBucketSkipDisabled"],
      value: true,
      id: "waterwheelVideoBucketSkipToggle",
      name: "disabled",
    },
  ];

  for (const item of cases) {
    const fixture = createFixture();
    const renderer = createRenderer(fixture);
    const view = queueView();
    renderer.render(view);
    const node = item.id
      ? findById(fixture.document.body, item.id)
      : findByAttribute(fixture.document.body, "data-queue-field", item.field);
    fixture.clearWrites();

    renderer.render(withValue(view, item.path, item.value));

    assertDomRecords(fixture.writes, [
      { node, kind: "property", name: item.name, value: item.value },
    ], item.path.join("."));
    assertDomRecords(fixture.structuralWrites, [], item.path.join("."));
  }
});
