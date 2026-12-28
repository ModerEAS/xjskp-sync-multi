import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  extractTimestampMs,
  inferBlockTimestamps,
  parseLogBlocks,
  parseLogFileNameMs,
} from "./system/action-log-parse.mjs";
import { buildActionLogEntries } from "./system/action-log-describe.mjs";
import {
  clearActionLogCache,
  listActionLogFiles,
  readProfileActionLog,
} from "./system/action-log-service.mjs";

const BASE_MS = Date.UTC(2026, 11, 7, 13, 20, 0);

function buildBlocks(values) {
  return values.map((value, index) => ({ index, value }));
}

function entriesFor(values, options = {}) {
  const blocks = buildBlocks(values);
  const timestamps = blocks.map((block) => BASE_MS + block.index * 1000);
  return buildActionLogEntries({
    blocks,
    timestamps,
    flowerNames: options.flowerNames || {},
    file: options.file || "auto-plant-20261207-212000.log",
  });
}

function findEntry(entries, predicate) {
  return entries.find(predicate) || null;
}

test("parseLogBlocks keeps compact and pretty-printed JSON blocks and drops broken tails", () => {
  const text = [
    JSON.stringify({ step: "single", cycle: 1 }),
    "{",
    '  "step": "pretty",',
    '  "nested": {',
    '    "value": 2',
    "  }",
    "}",
    "not-json-line",
    '{"step": "truncated"',
  ].join("\n");

  const blocks = parseLogBlocks(text);

  assert.deepEqual(blocks.map((block) => block.value.step), ["single", "pretty"]);
  assert.equal(blocks[1].value.nested.value, 2);
  assert.deepEqual(blocks.map((block) => block.index), [0, 1]);
});

test("time anchors come from epoch fields, ISO fields and nested check entries", () => {
  assert.equal(extractTimestampMs({ requestStartedAtMs: BASE_MS }), BASE_MS);
  assert.equal(extractTimestampMs({ readyAt: "2026-12-07T13:20:06.353Z" }), Date.parse("2026-12-07T13:20:06.353Z"));
  assert.equal(
    extractTimestampMs({ checkEntry: { checkedAt: "2026-12-07T13:20:07.266Z" } }),
    Date.parse("2026-12-07T13:20:07.266Z"),
  );
  assert.equal(extractTimestampMs({ step: "no-time" }), null);
});

test("inferBlockTimestamps interpolates between anchors inside the file window", () => {
  const blocks = buildBlocks([
    { step: "a", requestStartedAtMs: BASE_MS },
    { step: "b" },
    { step: "c" },
    { step: "d", checkEntry: { checkedAt: new Date(BASE_MS + 3000).toISOString() } },
    { step: "e" },
  ]);

  const times = inferBlockTimestamps(blocks, {
    startedAtMs: BASE_MS - 1000,
    finishedAtMs: BASE_MS + 5000,
  });

  assert.equal(times[0], BASE_MS);
  assert.equal(times[3], BASE_MS + 3000);
  assert.ok(times[1] > times[0] && times[1] < times[3]);
  assert.ok(times[2] > times[1] && times[2] < times[3]);
  assert.ok(times[4] > times[3] && times[4] <= BASE_MS + 5000);
  for (let index = 1; index < times.length; index += 1) {
    assert.ok(times[index] >= times[index - 1], "time must be monotonic");
  }
});

test("a start boundary later than the first anchor never flattens block times", () => {
  const blocks = buildBlocks([
    { step: "a" },
    { step: "b", requestStartedAtMs: BASE_MS },
    { step: "c" },
  ]);

  const times = inferBlockTimestamps(blocks, {
    startedAtMs: BASE_MS + 5000,
    finishedAtMs: BASE_MS + 8000,
  });

  assert.equal(times[1], BASE_MS);
  assert.ok(times[2] > times[1], "trailing blocks must keep their own time");
  assert.ok(times[2] <= BASE_MS + 8000);
});

test("parseLogFileNameMs reads the automation log start time", () => {
  const ms = parseLogFileNameMs("auto-plant-20261207-212000-003.log");
  assert.equal(ms, new Date(2026, 11, 7, 21, 20, 0, 0).getTime());
  assert.equal(parseLogFileNameMs("notes.txt"), null);
});

test("successful harvest reports flowers plus the experience change from the settlement audit", () => {
  const entries = entriesFor([
    {
      step: "experienceSettlementAudit",
      cycle: 6,
      iface: "gs.usrLand.harvest",
      actualExpDelta: 8208,
      beforeExp: 2404290,
      resolvedExp: 2412498,
    },
    { step: "harvestMature", requestedCount: 4, harvestedCount: 4, experienceBlocked: false },
  ]);

  const harvest = findEntry(entries, (entry) => entry.kind === "harvest" && entry.label.includes("收获成熟花朵"));
  assert.ok(harvest, "harvest entry must exist");
  assert.equal(harvest.label, "收获成熟花朵 4 朵");
  assert.equal(harvest.status, "ok");
  assert.equal(harvest.check, false);
  assert.equal(harvest.cycle, 6);
  assert.equal(harvest.effectsText, "经验 +8208");
  assert.deepEqual(harvest.effects[0], {
    label: "经验",
    from: 2404290,
    to: 2412498,
    delta: 8208,
    text: "经验 +8208",
  });
});

test("system errors never claim another action's experience settlement", () => {
  const entries = entriesFor([
    {
      step: "experienceSettlementAudit",
      cycle: 5,
      iface: "gs.usrLand.harvest",
      actualExpDelta: 20,
      beforeExp: 1000,
      resolvedExp: 1020,
    },
    { step: "loopWaitError", cycle: 5, message: 'loopAuthoritativeSnapshotLazySync failed: {"type":90000,"msg":"会话已过期，请重新登录"}' },
  ]);

  assert.equal(entries.length, 1);
  assert.equal(entries[0].kind, "system");
  assert.equal(entries[0].effectsText, "资源变化未记录");
  assert.equal(entries[0].label, "循环等待出错：会话已过期，请重新登录");
});

test("blocked harvest is folded as a check entry and keeps a readable reason", () => {
  const entries = entriesFor([
    { step: "harvestMature", requestedCount: 56, harvestedCount: 0, experienceBlocked: true, blockedReason: "experience-level-ceiling-breached" },
  ]);

  assert.equal(entries.length, 1);
  assert.equal(entries[0].check, true);
  assert.equal(entries[0].status, "skipped");
  assert.match(entries[0].label, /经验等级已达布防上限/);
  assert.equal(entries[0].effectsText, "");
});

test("duplicate harvest log lines for the same attempt collapse into one entry", () => {
  const entries = entriesFor([
    { step: "harvestMature", requestedCount: 15, harvestedCount: 0, experienceBlocked: true, blockedReason: "experience-level-ceiling-breached" },
    { step: "harvestMature", requestedCount: 15, harvestedCount: 0, experienceBlocked: true },
  ]);

  assert.equal(entries.length, 1);
});

test("waterwheel claim reports water drop and bucket changes", () => {
  const entries = entriesFor([
    {
      step: "waterwheelReceive",
      cycle: 8,
      bucketNo: 28,
      beforeWaterDropCount: 58,
      afterWaterDropCount: 65,
      beforeRemainingBucketCount: 33,
      afterRemainingBucketCount: 32,
      beforeStoredBucketCount: 8,
      afterStoredBucketCount: 7,
    },
  ]);

  assert.equal(entries.length, 1);
  assert.equal(entries[0].label, "领取水车水桶 #28");
  assert.equal(entries[0].status, "ok");
  assert.match(entries[0].effectsText, /水滴 58→65（\+7）/);
  assert.match(entries[0].effectsText, /剩余水桶 33→32/);
  assert.match(entries[0].effectsText, /已存水桶 8→7/);
});

test("watering reports how many lands were watered and the water drop spent", () => {
  const entries = entriesFor([
    { step: "waterSeededGroup", cycle: 3, wateredCount: 16, beforeWaterDropCount: 101, waterDropTargetCount: 85 },
  ]);

  assert.equal(entries[0].label, "浇水 16 块地");
  assert.match(entries[0].effectsText, /水滴 101→85（-16）/);
});

test("order submission picks up the completed-count change from the next order snapshot", () => {
  const entries = entriesFor([
    { step: "orderStatusParsed", cycle: 7, satin: { completedCount: 11 }, decorate: { completedCount: 11 } },
    { step: "specialOrderSubmitted", cycle: 7, kind: "satin", iface: "gs.orderFlower.finishSatinOrder", err: null },
    { step: "orderStatusParsed", cycle: 7, satin: { completedCount: 12 }, decorate: { completedCount: 11 } },
  ]);

  const entry = findEntry(entries, (item) => item.kind === "special-order");
  assert.ok(entry);
  assert.equal(entry.label, "提交丝绸订单");
  assert.match(entry.effectsText, /丝绸单完成数 11→12/);
});

test("benefit box claim reports the next claimable count", () => {
  const entries = entriesFor([
    { step: "benefitBoxActionPlan", cycle: 9, availableText: "1/8" },
    { step: "benefitBoxReceived", cycle: 9, benefitBoxStep: 1, iface: "gs.benefitBox.draw", err: null },
    { step: "benefitBoxActionPlan", cycle: 9, availableText: "0/8" },
  ]);

  const entry = findEntry(entries, (item) => item.kind === "benefit-box");
  assert.equal(entry.label, "领取福利宝箱");
  assert.match(entry.effectsText, /可领宝箱 1\/8→0\/8/);
});

test("failed submissions use human readable Chinese with translated error codes", () => {
  const entries = entriesFor([
    {
      step: "specialOrderSubmitFailed",
      cycle: 3,
      kind: "satin",
      iface: "gs.orderFlower.finishSatinOrder",
      message: 'satin order submit failed: {"code":301,"param":{"iid":23024}}',
    },
  ]);

  assert.equal(entries[0].status, "error");
  assert.equal(entries[0].statusText, "失败");
  assert.equal(entries[0].label, "丝绸订单提交失败：库存不足");
  assert.equal(entries[0].error.code, "301");
  assert.doesNotMatch(entries[0].label, /gs\.|code|\{|\}/);
});

test("customer order actions keep Chinese action text and merge the outcome detail", () => {
  const entries = entriesFor([
    {
      step: "customerOrderActionResponse",
      cycle: 4,
      customerStep: 1,
      npcId: 2,
      artId: 300203,
      type: "makeFlowerArt",
      iface: "gs.flowerArt.makeFlowerArt",
      success: true,
    },
    {
      step: "customerOrderActionStepDone",
      cycle: 4,
      customerStep: 1,
      npcId: 2,
      type: "makeFlowerArt",
      outcomeText: "制作花艺，等待刷新后提交",
      err: null,
    },
  ]);

  assert.equal(entries.length, 1);
  assert.equal(entries[0].label, "为顾客制作花艺（制作花艺，等待刷新后提交）");
  assert.equal(entries[0].status, "ok");
});

test("finishing a customer order does not repeat a redundant outcome suffix", () => {
  const entries = entriesFor([
    {
      step: "customerOrderActionResponse",
      cycle: 2,
      customerStep: 2,
      npcId: 5,
      type: "finishCustomerOrder",
      iface: "gs.orderCustomer.finishOrder",
      success: true,
    },
    {
      step: "customerOrderActionStepDone",
      cycle: 2,
      customerStep: 2,
      type: "finishCustomerOrder",
      outcomeText: "完成订单",
      err: null,
    },
  ]);

  assert.equal(entries.length, 1);
  assert.equal(entries[0].label, "完成顾客订单");
});

test("experience guard skips stay folded but keep a readable reason", () => {
  const entries = entriesFor([
    {
      step: "customerOrderActionResponse",
      cycle: 4,
      type: "finishCustomerOrder",
      iface: "gs.orderCustomer.finishOrder",
      success: false,
      failureCategory: "experience-guard-blocked",
      warn: "经验保护（0.50%门槛）：gs.orderCustomer.finishOrder 预测经验上界 423，距保护线 11，已跳过当前有经验动作",
    },
  ]);

  assert.equal(entries[0].check, true);
  assert.equal(entries[0].status, "skipped");
  assert.match(entries[0].label, /完成顾客订单被跳过/);
  assert.doesNotMatch(entries[0].label, /gs\.orderCustomer/);
  assert.equal(entries[0].error.text, "经验保护拦截");
  assert.doesNotMatch(entries[0].error.text, /experience-guard/);
});

test("entries always carry expandable raw JSON, Chinese kind text and a stable key", () => {
  const entries = entriesFor([
    { step: "pearlRecvOneKey", cycle: 1, iface: "gs.pearlPlace.recvOneKey", receivedCount: 90, dsName: "G.ISyncData", err: null },
  ]);

  assert.equal(entries[0].key, "auto-plant-20261207-212000.log#0");
  assert.equal(entries[0].kindText, "珍珠");
  assert.equal(entries[0].label, "珍珠一键领取 90 次");
  assert.match(entries[0].raw, /"step": "pearlRecvOneKey"/);
  assert.match(entries[0].atText, /^2026-12-07 /);
  assert.equal(entries[0].timeText.length, 8);
});

test("actions without measurable resource changes say the record is missing instead of guessing", () => {
  const entries = entriesFor([
    { step: "dailyTaskReceived", cycle: 2, iface: "gs.taskDly.recv", taskId: 30160001, err: null },
  ]);

  assert.equal(entries[0].effectsText, "资源变化未记录");
  assert.deepEqual(entries[0].effects, []);
});

test("noise steps are skipped and unknown steps degrade to a folded check entry", () => {
  const entries = entriesFor([
    { step: "loopSleep", cycle: 1, seconds: 42 },
    { step: "orderStatusParsed", cycle: 1, satin: { completedCount: 1 } },
    { step: "levelRewardPlan", cycle: 1, status: "unknown" },
    { step: "brandNewStep", cycle: 1, reason: "whatever" },
  ]);

  assert.equal(entries.length, 1);
  assert.equal(entries[0].check, true);
  assert.equal(entries[0].label, "其他操作");
});

test("视频分享与等级奖励领取动作显示为普通人话条目", () => {
  const entries = entriesFor([
    {
      step: "videoShareClaim", shareId: 11, ext: { opType: 1 }, ok: true, dsName: "G.ISyncData",
      responseKeys: ["taskTot", "shareTot", "videoDouble"], idSource: "none", cycle: 1,
      settingKey: "claimDoubleGoldVideo", settingSource: "profile-setting",
    },
    {
      step: "levelRewardClaim", cycle: 1, kind: "roadGrow", tier: 9, nodeId: 20002,
      iface: "gs.roadGrow.recv", args: { id: 20002 }, items: "随机土壤×2", dsName: "G.ISyncData", err: null,
    },
    {
      step: "levelRewardClaim", cycle: 1, kind: "levelTaskSys", tier: 1,
      iface: "gs.taskSys.recvLvlRwd", args: { classify: 1, lvl: 1 }, items: "金币×10", dsName: "G.ISyncData", err: null,
    },
  ]);

  assert.equal(entries.length, 3);
  assert.deepEqual(entries.map((entry) => [entry.kind, entry.kindText, entry.status, entry.check]), [
    ["video-share", "看视频/分享", "ok", false],
    ["level-reward", "等级奖励", "ok", false],
    ["level-reward", "等级奖励", "ok", false],
  ]);
  assert.equal(entries[0].label, "领取双倍金币");
  assert.equal(entries[1].label, "领取成长之路等级奖励（9 级）：随机土壤×2");
  assert.equal(entries[2].label, "领取任务等级奖励（1 级）：金币×10");
});

test("双倍金币active跳过显示等到期文案，不沿用旧提前量说法", () => {
  const entries = entriesFor([
    { step: "videoShareDoubleGoldSkipped", cycle: 218, remainingMs: 300000, reason: "buff-active-wait-expiry" },
  ]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].check, true);
  assert.equal(entries[0].label, "双倍金币 buff 仍有效，等到期后再续，本轮跳过");
});

test("视频分享与等级奖励失败动作显示失败原因，而不是折叠成其他操作", () => {
  const entries = entriesFor([
    { step: "videoShareClaimFailed", shareId: 13, ext: { opType: 1, id: 0 }, ok: false, message: "share reward claim failed: $argErr", idSource: "default-candidate", cycle: 1 },
    { step: "levelRewardClaimFailed", cycle: 1, kind: "roadGrow", tier: 6, nodeId: 20001, iface: "gs.roadGrow.recv", args: { id: 20001 }, cooldownMs: 600000, message: "gs.roadGrow.recv failed: $argErr" },
  ]);

  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map((entry) => [entry.kind, entry.status, entry.check]), [
    ["video-share", "error", false],
    ["level-reward", "error", false],
  ]);
  assert.match(entries[0].label, /领取水滴补领失败/);
  assert.match(entries[1].label, /领取成长之路等级奖励（6 级）失败/);
});

test("log service lists newest files first and merges them newest entry first", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-action-log-"));
  try {
    clearActionLogCache();
    const older = path.join(dir, "auto-plant-20261207-100000.log");
    const newer = path.join(dir, "auto-plant-20261207-110000.log");
    await writeFile(older, JSON.stringify({ step: "pearlRecvOneKey", cycle: 1, receivedCount: 5 }) + "\n", "utf8");
    await writeFile(newer, JSON.stringify({ step: "pearlRecvOneKey", cycle: 2, receivedCount: 7 }) + "\n", "utf8");
    const olderMs = BASE_MS - 60_000;
    const newerMs = BASE_MS;
    await utimes(older, new Date(olderMs), new Date(olderMs));
    await utimes(newer, new Date(newerMs), new Date(newerMs));

    const files = await listActionLogFiles(dir, { limit: 2 });
    assert.deepEqual(files.map((file) => file.name), [
      "auto-plant-20261207-110000.log",
      "auto-plant-20261207-100000.log",
    ]);

    const result = await readProfileActionLog({
      profileId: "9000000000000001",
      logDir: dir,
      limit: 200,
      fileLimit: 2,
      now: () => BASE_MS,
    });

    assert.equal(result.profileId, "9000000000000001");
    assert.equal(result.totalEntries, 2);
    assert.equal(result.truncated, false);
    assert.equal(result.generatedAt, new Date(BASE_MS).toISOString());
    assert.equal(result.entries[0].label, "珍珠一键领取 7 次");
    assert.equal(result.entries[1].label, "珍珠一键领取 5 次");
    assert.match(result.revision, /auto-plant-20261207-110000\.log/);
  } finally {
    await rm(dir, { recursive: true, force: true });
    clearActionLogCache();
  }
});

test("log service hides folded checks unless asked, and truncates by limit", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-action-log-"));
  try {
    clearActionLogCache();
    const file = path.join(dir, "auto-plant-20261207-110000.log");
    const lines = [
      JSON.stringify({ step: "plantEmptySkip", reason: "no-empty-land", emptyLandCount: 0 }),
      JSON.stringify({ step: "pearlRecvOneKey", cycle: 1, receivedCount: 5 }),
      JSON.stringify({ step: "dailyTaskReceived", cycle: 1, iface: "gs.taskDly.recv", taskId: 30160001 }),
    ];
    await writeFile(file, lines.join("\n") + "\n", "utf8");
    await utimes(file, new Date(BASE_MS), new Date(BASE_MS));

    const withoutChecks = await readProfileActionLog({ profileId: "p1", logDir: dir, limit: 200, now: () => BASE_MS });
    assert.equal(withoutChecks.totalEntries, 2);
    assert.equal(withoutChecks.entries.every((entry) => entry.check === false), true);

    const withChecks = await readProfileActionLog({
      profileId: "p1",
      logDir: dir,
      limit: 200,
      includeChecks: true,
      now: () => BASE_MS,
    });
    assert.equal(withChecks.totalEntries, 3);
    assert.equal(withChecks.entries.some((entry) => entry.check === true), true);

    const queryFlag = await readProfileActionLog({
      profileId: "p1",
      logDir: dir,
      limit: 200,
      includeChecks: "1",
      now: () => BASE_MS,
    });
    assert.equal(queryFlag.totalEntries, 3, "query flag string must enable checks too");

    const limited = await readProfileActionLog({ profileId: "p1", logDir: dir, limit: 1, now: () => BASE_MS });
    assert.equal(limited.entries.length, 1);
    assert.equal(limited.truncated, true);
    assert.equal(limited.totalEntries, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
    clearActionLogCache();
  }
});

test("log service falls back to the file name when birthtime is newer than mtime", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-action-log-"));
  try {
    clearActionLogCache();
    const file = path.join(dir, "auto-plant-20261207-100000.log");
    await writeFile(file, JSON.stringify({ step: "pearlRecvOneKey", cycle: 1, receivedCount: 3 }) + "\n", "utf8");
    // 复制/迁移会产生“birthtime 晚于 mtime”的日志，此时必须用文件名时间。
    const fileTimeMs = new Date(2026, 11, 7, 10, 0, 0, 0).getTime();
    await utimes(file, new Date(fileTimeMs), new Date(fileTimeMs));

    const result = await readProfileActionLog({ profileId: "p1", logDir: dir, limit: 10, now: () => BASE_MS });

    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0].atText, "2026-12-07 10:00:00");
  } finally {
    await rm(dir, { recursive: true, force: true });
    clearActionLogCache();
  }
});

test("log service tolerates a missing log directory", async () => {
  clearActionLogCache();
  const result = await readProfileActionLog({
    profileId: "missing",
    logDir: path.join(tmpdir(), "xjskp-action-log-does-not-exist"),
    now: () => BASE_MS,
  });

  assert.deepEqual(result.entries, []);
  assert.deepEqual(result.files, []);
  assert.equal(result.truncated, false);
});

test("log service keeps tail of oversized logs and ignores the cut first line", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-action-log-"));
  try {
    clearActionLogCache();
    const file = path.join(dir, "auto-plant-20261207-110000.log");
    const filler = JSON.stringify({ step: "timelineCheck", cycle: 1 }) + "\n";
    const last = JSON.stringify({ step: "pearlRecvOneKey", cycle: 2, receivedCount: 9 }) + "\n";
    // 超 4MB 以上的文件触发“只读尾部”分支。
    const body = filler.repeat(140000) + last;
    await writeFile(file, body, "utf8");
    await utimes(file, new Date(BASE_MS), new Date(BASE_MS));

    const result = await readProfileActionLog({ profileId: "p1", logDir: dir, limit: 20, now: () => BASE_MS });
    assert.ok(result.entries.some((entry) => entry.label === "珍珠一键领取 9 次"));
  } finally {
    await rm(dir, { recursive: true, force: true });
    clearActionLogCache();
  }
});

test("通用动作日志：actionExecuted/actionFailed 走新规则，具体业务 step 仍走老规则", () => {
  const entries = entriesFor([
    { step: "actionExecuted", kind: "benefit-box", iface: "gs.benefitBox.draw", items: "元宝 x10" },
    { step: "actionFailed", kind: "benefit-box", iface: "gs.benefitBox.draw", message: "business reject" },
    { step: "benefitBoxReceived", iface: "gs.benefitBox.draw", dsName: "G.ISyncData" },
    { step: "benefitBoxActionFailed", iface: "gs.benefitBox.draw", message: "business reject" },
  ]);
  const executed = findEntry(entries, (entry) => entry.label.includes("执行福利宝箱"));
  assert.ok(executed, "actionExecuted 应翻成「执行福利宝箱」");
  assert.equal(executed.status, "ok");
  assert.match(executed.label, /gs\.benefitBox\.draw/);
  assert.match(executed.label, /元宝 x10/);
  const failed = findEntry(entries, (entry) => entry.label.includes("执行失败"));
  assert.ok(failed, "actionFailed 应翻成「…执行失败：…」");
  assert.equal(failed.status, "error");
  // 老规则优先：具体的 benefitBoxReceived 仍走各自文案，不被通用规则盖掉。
  assert.ok(entries.some((entry) => entry.label === "领取福利宝箱"));
});
