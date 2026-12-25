import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  DEFAULT_MAX_CLAIMS_PER_ROUND,
  DEFAULT_TASK_WEEK_PROGRESS_TYPE,
  TASK_EXTRA_FAILURE_COOLDOWN_MS,
  TASK_EXTRA_IFACES,
  claimTaskExtraAction,
  createTaskExtraClaimTracker,
  createTaskExtraConfig,
  describeTaskExtraItems,
  getLocalWeekStartMs,
  getTaskExtraProgress,
  isSameLocalWeek,
  loadTaskExtraConfig,
  resolveTaskExtraSettings,
  runTaskExtraClaimRound,
  summarizeTaskExtraStatus,
} from "./task-extra-state.mjs";
import { createTerminalClaimStore } from "./claim-terminal-ledger.mjs";

// 行为类用例统一显式开启两个开关（生产默认关闭，见 resolveTaskExtraSettings 注释）。
const BOTH_ON = Object.freeze({ claimTaskWeekReward: true, claimRoadGrowBoxReward: true });

// 本地时间基准（不依赖机器时区）：2026-12-09（周三）10:00。
const NOW = new Date(2026, 11, 9, 10, 0, 0).getTime();
const THIS_WEEK_UTIME = new Date(2026, 11, 8, 12, 0, 0).getTime();
const LAST_WEEK_UTIME = new Date(2026, 10, 30, 12, 0, 0).getTime();
const NEXT_WEEK_UTIME = new Date(2026, 11, 16, 12, 0, 0).getTime();
const NEXT_WEEK_NOW = NOW + 7 * 24 * 60 * 60 * 1000;

// 合成配置：与 c_task_week / c_task_roadGrow 的实解结构同形。
function makeConfig({
  thresholds = [100, 200, 350, 500, 650],
  weekItems = [[1, 10], [7, 20]],
  grade = [10, 25, 60, 100],
  gradeRewards = [[11, 10000], [1008, 1], [1008, 1], [21282, 1]],
} = {}) {
  const taskWeekRows = thresholds.map((value, index) => ({
    id: 30260000 + index + 1,
    type: DEFAULT_TASK_WEEK_PROGRESS_TYPE,
    idx: index + 1,
    value: [value],
    rewards: weekItems,
    desc: "本周累计获得" + value + "活跃度",
  }));
  const roadGrowRows = [{ id: -1, $grade: grade, $gradeReward: gradeRewards }];
  return createTaskExtraConfig({ taskWeekRows, roadGrowRows });
}

function makeSync({ week, roadGrow } = {}) {
  const sync = {};
  if (week !== undefined) sync.taskTot = { week };
  if (roadGrow !== undefined) sync.roadGrow = roadGrow;
  return sync;
}

function makeWeek({ activity = 0, recvMap = {}, uTime = THIS_WEEK_UTIME } = {}) {
  return { uTime, progress: { [DEFAULT_TASK_WEEK_PROGRESS_TYPE]: activity }, recvMap };
}

test("config decodes weekly thresholds and the four box rewards", () => {
  const config = makeConfig();
  assert.equal(config.available, true);
  assert.equal(config.week.progressType, DEFAULT_TASK_WEEK_PROGRESS_TYPE);
  assert.deepEqual(config.week.tiers.map((tier) => tier.threshold), [100, 200, 350, 500, 650]);
  assert.deepEqual(config.week.tiers.map((tier) => tier.id), [
    30260001, 30260002, 30260003, 30260004, 30260005,
  ]);
  assert.deepEqual(config.week.tiers[0].items, [[1, 10], [7, 20]]);
  assert.equal(config.week.tiers[0].itemsText, "元宝×10+水滴×20");
  assert.deepEqual(config.boxes.map((box) => box.idx), [0, 1, 2, 3]);
  assert.deepEqual(config.boxes.map((box) => box.threshold), [10, 25, 60, 100]);
  assert.equal(config.boxes[0].itemsText, "金币×10000");
  assert.equal(config.boxes[1].itemsText, "VIP特权卡(1天)×1");
  assert.equal(config.boxes[3].itemsText, "粉红木槿花×1");
  assert.equal(describeTaskExtraItems([[123456, 3]]), "道具123456×3");
});

test("real active config matches the documented weekly tiers and box rewards", () => {
  const config = loadTaskExtraConfig();
  assert.equal(config.available, true);
  assert.deepEqual(config.week.tiers.map((tier) => tier.threshold), [100, 200, 350, 500, 650]);
  assert.deepEqual(config.week.tiers.map((tier) => tier.id), [
    30260001, 30260002, 30260003, 30260004, 30260005,
  ]);
  const yuanbao = config.week.tiers.reduce(
    (total, tier) => total + (tier.items.find(([itemId]) => itemId === 1)?.[1] || 0),
    0,
  );
  assert.equal(yuanbao, 70);
  assert.deepEqual(config.boxes.map((box) => box.threshold), [10, 25, 60, 100]);
  assert.deepEqual(config.boxes.map((box) => box.items), [
    [[11, 10000]], [[1008, 1]], [[1008, 1]], [[21282, 1]],
  ]);
  // 两张表的奖励列里都没有经验道具(2) —— 这是经验归类 none 的配置证据。
  const rewardEntries = [
    ...config.week.tiers.flatMap((tier) => tier.items),
    ...config.boxes.flatMap((box) => box.items),
  ];
  assert.equal(rewardEntries.filter(([itemId]) => itemId === 2).length, 0);
});

test("weekly activity below the first threshold plans nothing", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ week: makeWeek({ activity: 99 }) }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.equal(status.weekProgressKnown, true);
  assert.equal(status.weekActivity, 99);
  assert.equal(status.weekActions.length, 0);
  assert.equal(status.taskWeek[0].reason, "activity-not-reached");
  assert.equal(status.taskWeek[0].reached, false);
});

test("weekly activity exactly on a threshold unlocks it with the exact request args", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ week: makeWeek({ activity: 100 }) }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.deepEqual(status.weekActions.map((action) => action.args), [{ id: 30260001 }]);
  assert.equal(status.weekActions[0].iface, TASK_EXTRA_IFACES.taskWeekRecv);
  assert.equal(status.weekActions[0].kind, "taskWeek");
  assert.equal(status.weekActions[0].reason, "task-week-tier-unclaimed");
  assert.equal(status.weekActions[0].itemsText, "元宝×10+水滴×20");
});

test("weekly activity reaching 350 plans the first three tiers in ascending order", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ week: makeWeek({ activity: 350 }) }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.deepEqual(status.weekActions.map((action) => action.args), [
    { id: 30260001 }, { id: 30260002 }, { id: 30260003 },
  ]);
  assert.deepEqual(status.taskWeek.map((entry) => entry.claimed), [false, false, false, false, false]);
});

test("already claimed weekly tiers are never planned twice", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ week: makeWeek({ activity: 660, recvMap: { 30260001: 1, 30260002: 1 } }) }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.deepEqual(status.weekActions.map((action) => action.args), [
    { id: 30260003 }, { id: 30260004 }, { id: 30260005 },
  ]);
  assert.equal(status.taskWeek[0].claimed, true);
  assert.equal(status.taskWeek[0].reason, "already-claimed");
});

test("a numeric count keyed by progress type is treated defensively as claimed tiers", () => {
  // 客户端按 taskId 索引 recvMap（game.js@8384704），但 schema 声明键是 type；
  // 两种写法都视为已领 —— 只会少领，不会重发（请求纪律优先）。
  const status = summarizeTaskExtraStatus(
    makeSync({ week: makeWeek({ activity: 660, recvMap: { [DEFAULT_TASK_WEEK_PROGRESS_TYPE]: 2 } }) }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.deepEqual(status.weekActions.map((action) => action.args), [
    { id: 30260003 }, { id: 30260004 }, { id: 30260005 },
  ]);
});

test("a weekly ledger from a previous week is reset: zero activity and zero claims", () => {
  const stale = makeSync({
    week: makeWeek({ activity: 660, recvMap: { 30260001: 1 }, uTime: LAST_WEEK_UTIME }),
  });
  const status = summarizeTaskExtraStatus(stale, {
    config: makeConfig(),
    settings: BOTH_ON,
    nowMs: NOW,
  });
  assert.equal(status.weekResetByWeek, true);
  assert.equal(status.weekActivity, 0);
  assert.equal(status.weekActions.length, 0);
  assert.equal(status.taskWeek[0].reason, "activity-not-reached");

  // 同一份账本，uTime 落在本周（含 ISO 字符串写法）→ 正常按 660 计算。
  const fresh = summarizeTaskExtraStatus(
    makeSync({ week: makeWeek({ activity: 660, recvMap: {}, uTime: new Date(THIS_WEEK_UTIME).toISOString() }) }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.equal(fresh.weekResetByWeek, false);
  assert.equal(fresh.weekActions.length, 5);
});

test("missing weekly ledger is unknown and never claims", () => {
  const status = summarizeTaskExtraStatus(makeSync({}), {
    config: makeConfig(),
    settings: BOTH_ON,
    nowMs: NOW,
  });
  assert.equal(status.weekProgressKnown, false);
  assert.equal(status.weekActions.length, 0);
  assert.equal(status.taskWeek[0].reason, "progress-unknown");
  assert.equal(status.status, "unknown");
  assert.equal(status.candidateCount, 0);
});

test("a weekly ledger without a progress map is treated as activity-unknown", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ week: { uTime: THIS_WEEK_UTIME, recvMap: {} } }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.equal(status.weekProgressKnown, true);
  assert.equal(status.weekActivityKnown, false);
  assert.equal(status.weekActions.length, 0);
  assert.equal(status.taskWeek[0].reason, "activity-unknown");
});

test("boxes below the score threshold are skipped", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ roadGrow: { score: 24, gradeRecord: [] } }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.equal(status.boxScore, 24);
  assert.deepEqual(status.boxActions.map((action) => action.args), [{ idx: 0 }]);
  assert.equal(status.roadGrowBox.find((box) => box.boxIdx === 1).reason, "score-not-reached");
  assert.equal(status.roadGrowBox.find((box) => box.boxIdx === 0).reason, "ready");
});

test("box score exactly on the threshold unlocks the box", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ roadGrow: { score: 10, gradeRecord: [] } }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.deepEqual(status.boxActions.map((action) => action.args), [{ idx: 0 }]);
  assert.equal(status.boxActions[0].iface, TASK_EXTRA_IFACES.roadGrowRecvBox);
  assert.equal(status.boxActions[0].kind, "roadGrowBox");
  assert.equal(status.boxActions[0].reason, "road-grow-box-unclaimed");
  assert.equal(status.boxActions[0].itemsText, "金币×10000");
});

test("boxes recorded in gradeRecord are skipped", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ roadGrow: { score: 100, gradeRecord: [0, 1] } }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.deepEqual(status.boxActions.map((action) => action.args), [{ idx: 2 }, { idx: 3 }]);
  assert.equal(status.roadGrowBox.find((box) => box.boxIdx === 1).claimed, true);
  assert.equal(status.roadGrowBox.find((box) => box.boxIdx === 1).reason, "already-claimed");
});

test("missing box score counts as zero (server omits zero fields)", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ roadGrow: { gradeRecord: [] } }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.equal(status.boxScoreKnown, true);
  assert.equal(status.boxScore, 0);
  assert.equal(status.boxActions.length, 0);
  assert.equal(status.roadGrowBox[0].reason, "score-not-reached");
});

test("missing gradeRecord counts as nothing claimed (server omits empty arrays)", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ roadGrow: { score: 100 } }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.equal(status.boxRecordKnown, true);
  assert.equal(status.boxActions.length, 4);
});

test("missing road grow ledger is unknown", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ week: makeWeek({ activity: 660 }) }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.equal(status.boxProgressKnown, false);
  assert.equal(status.boxActions.length, 0);
  assert.equal(status.roadGrowBox[0].reason, "progress-unknown");
  assert.equal(status.weekActions.length, 5);
});

test("weekly actions always precede box actions inside one plan", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ week: makeWeek({ activity: 660 }), roadGrow: { score: 100, gradeRecord: [] } }),
    { config: makeConfig(), settings: BOTH_ON, nowMs: NOW },
  );
  assert.deepEqual(
    status.candidates.map((action) => action.kind),
    ["taskWeek", "taskWeek", "taskWeek", "taskWeek", "taskWeek",
      "roadGrowBox", "roadGrowBox", "roadGrowBox", "roadGrowBox"],
  );
  assert.deepEqual(status.actions.map((action) => action.kind), status.candidates.map((a) => a.kind));
  assert.equal(status.pendingCount, 9);
  assert.equal(status.status, "ready");
});

test("each class is capped at five actions per round by default", () => {
  assert.equal(DEFAULT_MAX_CLAIMS_PER_ROUND, 5);
  const manyConfig = makeConfig({ thresholds: [10, 20, 30, 40, 50, 60, 70] });
  const syncWithEverything = makeSync({
    week: makeWeek({ activity: 999 }),
    roadGrow: { score: 100, gradeRecord: [] },
  });
  const byDefault = summarizeTaskExtraStatus(syncWithEverything, {
    config: manyConfig,
    settings: BOTH_ON,
    nowMs: NOW,
  });
  assert.equal(byDefault.weekActions.length, 5);
  assert.equal(byDefault.boxActions.length, 4);
  assert.equal(byDefault.actions.length, 9);
  assert.equal(byDefault.candidateCount, 11);

  const capped = summarizeTaskExtraStatus(syncWithEverything, {
    config: manyConfig,
    settings: BOTH_ON,
    nowMs: NOW,
    maxPerRound: 2,
  });
  assert.equal(capped.weekActions.length, 2);
  assert.equal(capped.boxActions.length, 2);
  assert.deepEqual(capped.actions.map((action) => action.args), [
    { id: 30260001 }, { id: 30260002 }, { idx: 0 }, { idx: 1 },
  ]);
});

test("both switches default to off (pending live verification) and fail closed", () => {
  assert.deepEqual(resolveTaskExtraSettings({}), {
    claimTaskWeekReward: false,
    claimRoadGrowBoxReward: false,
  });
  for (const value of ["true", 1, "1", 0, null, {}, []]) {
    assert.deepEqual(resolveTaskExtraSettings({ claimTaskWeekReward: value }), {
      claimTaskWeekReward: false,
      claimRoadGrowBoxReward: false,
    });
  }
  assert.deepEqual(resolveTaskExtraSettings({ claimTaskWeekReward: true, claimRoadGrowBoxReward: true }), {
    claimTaskWeekReward: true,
    claimRoadGrowBoxReward: true,
  });
});

test("disabled switches produce no candidates at all", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ week: makeWeek({ activity: 660 }), roadGrow: { score: 100, gradeRecord: [] } }),
    { config: makeConfig(), settings: {}, nowMs: NOW },
  );
  assert.equal(status.candidates.length, 0);
  assert.equal(status.actions.length, 0);
  assert.equal(status.taskWeek[0].reason, "setting-disabled");
  assert.equal(status.roadGrowBox[0].reason, "setting-disabled");
  assert.equal(status.status, "disabled");
});

test("only the weekly switch on plans only weekly tiers", () => {
  const status = summarizeTaskExtraStatus(
    makeSync({ week: makeWeek({ activity: 660 }), roadGrow: { score: 100, gradeRecord: [] } }),
    { config: makeConfig(), settings: { claimTaskWeekReward: true }, nowMs: NOW },
  );
  assert.equal(status.actions.every((action) => action.kind === "taskWeek"), true);
  assert.equal(status.roadGrowBox[0].reason, "setting-disabled");
});

test("a closed pair of switches sends zero requests and zero sync merges", async () => {
  const calls = [];
  const logs = [];
  const result = await runTaskExtraClaimRound({
    sync: makeSync({ week: makeWeek({ activity: 660 }), roadGrow: { score: 100, gradeRecord: [] } }),
    config: makeConfig(),
    settings: {},
    request: async (iface, args) => {
      calls.push({ iface, args });
      return { value: null };
    },
    mergeSync: () => {
      throw new Error("mergeSync must not be called when both switches are off");
    },
    log: (entry) => logs.push(entry),
    nowMs: NOW,
  });
  assert.equal(calls.length, 0);
  assert.equal(result.claimedCount, 0);
  assert.equal(result.disabled, true);
  assert.deepEqual(logs.map((entry) => entry.step), ["taskExtraPlan"]);
  assert.equal(logs[0].status, "disabled");
  assert.equal(logs[0].planCount, 0);
  assert.equal(logs[0].claimTaskWeekReward, false);
  assert.equal(logs[0].claimRoadGrowBoxReward, false);
});

test("claim round sends weekly claims before box claims and merges the sync", async () => {
  const calls = [];
  const logs = [];
  const mergeSync = (base, update) => ({ ...base, ...update });
  const result = await runTaskExtraClaimRound({
    sync: makeSync({ week: makeWeek({ activity: 660 }), roadGrow: { score: 30, gradeRecord: [] } }),
    config: makeConfig(),
    settings: BOTH_ON,
    request: async (iface, args) => {
      calls.push({ iface, args });
      const update = args.id ? { taskTot: { week: makeWeek({ activity: 660 }) } } : { roadGrow: { score: 30, gradeRecord: [args.idx] } };
      return { dsName: "G.ISyncData", value: update };
    },
    mergeSync,
    log: (entry) => logs.push(entry),
    nowMs: NOW,
    cycle: 11,
  });
  assert.deepEqual(calls.map((call) => call.iface), [
    TASK_EXTRA_IFACES.taskWeekRecv,
    TASK_EXTRA_IFACES.taskWeekRecv,
    TASK_EXTRA_IFACES.taskWeekRecv,
    TASK_EXTRA_IFACES.taskWeekRecv,
    TASK_EXTRA_IFACES.taskWeekRecv,
    TASK_EXTRA_IFACES.roadGrowRecvBox,
    TASK_EXTRA_IFACES.roadGrowRecvBox,
  ]);
  assert.deepEqual(calls.slice(5).map((call) => call.args), [{ idx: 0 }, { idx: 1 }]);
  assert.equal(result.claimedCount, 7);
  assert.equal(result.weekClaimedCount, 5);
  assert.equal(result.boxClaimedCount, 2);
  assert.equal(result.failedCount, 0);
  assert.equal(logs[0].step, "taskExtraPlan");
  assert.equal(logs[0].cycle, 11);
  assert.equal(logs[0].planCount, 7);
  assert.equal(logs[6].step, "taskExtraBoxPlan");
  assert.equal(logs[7].step, "taskExtraClaim");
});

test("box planning is re-read after weekly claims so freshly earned score is used", async () => {
  const calls = [];
  const logs = [];
  const result = await runTaskExtraClaimRound({
    sync: makeSync({ week: makeWeek({ activity: 660 }), roadGrow: { score: 9, gradeRecord: [] } }),
    config: makeConfig(),
    settings: BOTH_ON,
    request: async (iface, args) => {
      calls.push({ iface, args });
      // 领周活跃奖励时服务端回包把成长积分抬到 100（模拟「先领任务」的关键作用）。
      if (args.id) return { value: { roadGrow: { score: 100, gradeRecord: [] } } };
      return { value: { roadGrow: { score: 100, gradeRecord: [args.idx] } } };
    },
    mergeSync: (base, update) => ({ ...base, ...update }),
    log: (entry) => logs.push(entry),
    nowMs: NOW,
  });
  // 计划阶段 score=9 → 0 个宝箱候选；周活跃领完（回包 score=100）后才补算宝箱。
  assert.equal(logs[0].candidateCount, 5);
  assert.equal(logs[0].boxCandidateCount, 0);
  const boxPlanLog = logs.find((entry) => entry.step === "taskExtraBoxPlan");
  assert.equal(boxPlanLog.boxCandidateCount, 4);
  assert.equal(boxPlanLog.planCount, 4);
  assert.equal(boxPlanLog.boxScore, 100);
  assert.deepEqual(calls.slice(5).map((call) => call.args), [
    { idx: 0 }, { idx: 1 }, { idx: 2 }, { idx: 3 },
  ]);
  assert.equal(result.weekClaimedCount, 5);
  assert.equal(result.boxClaimedCount, 4);
});

test("failures enter a ten minute cooldown and are retried afterwards", async () => {
  const tracker = createTaskExtraClaimTracker();
  const request = async (iface, args) => {
    if (args.id === 30260002) throw new Error("business reject");
    return { value: null };
  };
  const first = await runTaskExtraClaimRound({
    sync: makeSync({ week: makeWeek({ activity: 660 }) }),
    config: makeConfig(),
    settings: BOTH_ON,
    request,
    tracker,
    nowMs: NOW,
    maxPerRound: 3,
    log: () => {},
  });
  assert.equal(first.claimedCount, 2);
  assert.equal(first.failedCount, 1);
  assert.equal(tracker.cooldownUntil.get("taskWeek:30260002"), NOW + TASK_EXTRA_FAILURE_COOLDOWN_MS);

  const calls = [];
  const second = await runTaskExtraClaimRound({
    sync: makeSync({ week: makeWeek({ activity: 660 }) }),
    config: makeConfig(),
    settings: BOTH_ON,
    request: async (iface, args) => {
      calls.push({ iface, args });
      return { value: null };
    },
    tracker,
    nowMs: NOW + 60_000,
    maxPerRound: 3,
    log: () => {},
  });
  // 冷却中的 30260002 被跳过，30260004 顶上。
  assert.deepEqual(calls.map((call) => call.args), [{ id: 30260004 }, { id: 30260005 }]);
  assert.equal(second.claimedCount, 2);

  calls.length = 0;
  const third = await runTaskExtraClaimRound({
    sync: makeSync({ week: makeWeek({ activity: 660 }) }),
    config: makeConfig(),
    settings: BOTH_ON,
    request: async (iface, args) => {
      calls.push({ iface, args });
      return { value: null };
    },
    tracker,
    nowMs: NOW + TASK_EXTRA_FAILURE_COOLDOWN_MS + 1,
    maxPerRound: 5,
    log: () => {},
  });
  assert.deepEqual(calls.map((call) => call.args), [{ id: 30260002 }]);
  assert.equal(third.claimedCount, 1);
});

test("the tracker prevents duplicate claims across rounds", async () => {
  const tracker = createTaskExtraClaimTracker();
  const sync = makeSync({ week: makeWeek({ activity: 660 }), roadGrow: { score: 100, gradeRecord: [] } });
  const options = {
    sync,
    config: makeConfig(),
    settings: BOTH_ON,
    tracker,
    nowMs: NOW,
    request: async () => ({ value: null }),
    log: () => {},
  };
  const first = await runTaskExtraClaimRound(options);
  assert.equal(first.claimedCount, 9);
  const calls = [];
  const second = await runTaskExtraClaimRound({
    ...options,
    request: async (iface, args) => {
      calls.push({ iface, args });
      return { value: null };
    },
  });
  assert.equal(calls.length, 0);
  assert.equal(second.claimedCount, 0);
});

test("unknown ledgers cause zero requests in the claim round", async () => {
  let requestCalls = 0;
  const result = await runTaskExtraClaimRound({
    sync: {},
    config: makeConfig(),
    settings: BOTH_ON,
    request: async () => {
      requestCalls += 1;
      return { value: null };
    },
    log: () => {},
    nowMs: NOW,
  });
  assert.equal(requestCalls, 0);
  assert.equal(result.claimedCount, 0);
  assert.equal(result.status.status, "unknown");
});

test("claim helper reports success and failure without throwing", async () => {
  const action = { iface: TASK_EXTRA_IFACES.roadGrowRecvBox, args: { idx: 0 } };
  const ok = await claimTaskExtraAction({
    action,
    request: async (iface, args) => ({ dsName: "G.ISyncData", value: { args } }),
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.result.dsName, "G.ISyncData");
  const failed = await claimTaskExtraAction({
    action,
    request: async () => {
      throw new Error("network down");
    },
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.message, "network down");
  await assert.rejects(() => claimTaskExtraAction({ action }), /request function is required/);
});

test("the claim round can rethrow fatal errors such as a session expiry", async () => {
  const fatal = new Error("session expired");
  let threw = false;
  try {
    await runTaskExtraClaimRound({
      sync: makeSync({ week: makeWeek({ activity: 660 }) }),
      config: makeConfig(),
      settings: BOTH_ON,
      request: async () => {
        throw fatal;
      },
      shouldThrow: (error) => /session expired/.test(String(error?.message)),
      log: () => {},
      nowMs: NOW,
    });
  } catch (error) {
    threw = error === fatal;
  }
  assert.equal(threw, true);
});

test("the module only ever references the two claim interfaces (no paid or achievement lines)", async () => {
  const source = await readFile("work/task-extra-state.mjs", "utf8");
  const literals = [...new Set(source.match(/\bgs\.[A-Za-z0-9_$]+\.[A-Za-z0-9_$]+\b/g) || [])].sort();
  assert.deepEqual(literals, [
    TASK_EXTRA_IFACES.roadGrowRecvBox,
    TASK_EXTRA_IFACES.taskWeekRecv,
  ].sort());
  assert.equal(/taskInv|taskAch|shopGiftbag|fml\.bld|collectRwd/.test(source), false);
  assert.deepEqual(Object.keys(TASK_EXTRA_IFACES).sort(), ["roadGrowRecvBox", "taskWeekRecv"]);
});

test("achievement and invite ledgers in the sync never produce any action", () => {
  const sync = {
    taskTot: {
      week: makeWeek({ activity: 200 }),
      ach: { recvMap: { 10001: 1 } },
      inv: { recvMap: { 1: 1, 2: 1 } },
      sysMap: { 1: { lvlRwds: [1] } },
    },
    roadGrow: { score: 100, gradeRecord: [], recvMap: { 20001: 1 } },
  };
  const status = summarizeTaskExtraStatus(sync, {
    config: makeConfig(),
    settings: BOTH_ON,
    nowMs: NOW,
  });
  assert.deepEqual(status.actions.map((action) => action.kind), [
    "taskWeek", "taskWeek", "roadGrowBox", "roadGrowBox", "roadGrowBox", "roadGrowBox",
  ]);
  assert.equal(status.actions.some((action) => /inv|ach/i.test(action.iface)), false);
});

test("local week helpers follow a Monday 00:00 boundary", () => {
  assert.equal(getLocalWeekStartMs(NOW), new Date(2026, 11, 7, 0, 0, 0).getTime());
  assert.equal(isSameLocalWeek(THIS_WEEK_UTIME, NOW), true);
  assert.equal(isSameLocalWeek(LAST_WEEK_UTIME, NOW), false);
  assert.equal(isSameLocalWeek(null, NOW), null);
  const progress = getTaskExtraProgress(
    makeSync({ week: makeWeek({ activity: 120 }), roadGrow: { score: 11, gradeRecord: [0] } }),
    { nowMs: NOW },
  );
  assert.equal(progress.week.activity, 120);
  assert.equal(progress.week.resetByWeek, false);
  assert.equal(progress.roadGrow.score, 11);
  assert.deepEqual([...progress.roadGrow.claimedIdx], [0]);
});

function makeTerminalStatePath(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "task-week-terminal-claim-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "task-week-terminal-claims.json");
}

function taskWeekAlreadyClaimedError() {
  return Object.assign(new Error('gs.taskWeek.recv failed: "taskMission_1已领取"'), {
    errMsg: { msg: "taskMission_1已领取" },
  });
}

test("周任务：taskMission_1已领取 为终态，冷却到期且重建 tracker 后不再撞；其他档位仍领", async (t) => {
  const statePath = makeTerminalStatePath(t);
  const sync = makeSync({ week: makeWeek({ activity: 350 }) });
  const tracker1 = createTaskExtraClaimTracker();
  const store1 = createTerminalClaimStore({ statePath });
  const calls1 = [];
  const logs1 = [];
  const first = await runTaskExtraClaimRound({
    sync, config: makeConfig(), settings: BOTH_ON, tracker: tracker1, terminalStore: store1,
    nowMs: NOW,
    request: async (iface, args) => {
      calls1.push({ iface, args });
      if (args.id === 30260001) throw taskWeekAlreadyClaimedError();
      return { value: null };
    },
    mergeSync: (base, update) => ({ ...base, ...update }),
    log: (entry) => logs1.push(entry),
  });
  assert.deepEqual(calls1.map((call) => call.args.id), [30260001, 30260002, 30260003]);
  assert.equal(first.weekClaimedCount, 2);
  assert.equal(first.failedCount, 1);
  assert.equal(logs1.find((entry) => entry.step === "taskWeekTerminalClaim")?.persisted, true);

  const raw = fs.readFileSync(statePath, "utf8");
  assert.equal(raw.includes("30260001"), false, "账本不得保存原始 taskId");
  const saved = JSON.parse(raw);
  assert.equal(saved.version, 1);
  assert.equal(saved.entries.length, 1);
  assert.match(saved.entries[0], /^[0-9a-f]{64}$/);

  // 重建 tracker + store 等价于重启且冷却已过：30260001 不再发，其余档位照旧。
  const tracker2 = createTaskExtraClaimTracker();
  const store2 = createTerminalClaimStore({ statePath });
  const calls2 = [];
  const second = await runTaskExtraClaimRound({
    sync, config: makeConfig(), settings: BOTH_ON, tracker: tracker2, terminalStore: store2,
    nowMs: NOW + TASK_EXTRA_FAILURE_COOLDOWN_MS + 1,
    request: async (iface, args) => { calls2.push({ iface, args }); return { value: null }; },
    mergeSync: (base, update) => ({ ...base, ...update }),
    log: () => {},
  });
  assert.deepEqual(calls2.map((call) => call.args.id), [30260002, 30260003]);
  assert.equal(second.weekClaimedCount, 2);
  assert.equal(second.failedCount, 0);
});

test("周任务：临时/网络错误仍按原 10 分钟冷却并到期重试，不写终态哈希", async (t) => {
  const statePath = makeTerminalStatePath(t);
  const sync = makeSync({ week: makeWeek({ activity: 100 }) });
  const tracker = createTaskExtraClaimTracker();
  const store = createTerminalClaimStore({ statePath });
  const calls = [];
  const options = {
    sync, config: makeConfig(), settings: BOTH_ON, tracker, terminalStore: store, nowMs: NOW,
    request: async (iface, args) => { calls.push({ iface, args }); return { value: null }; },
    mergeSync: (base, update) => ({ ...base, ...update }),
    log: () => {},
  };
  const first = await runTaskExtraClaimRound({
    ...options,
    request: async () => { calls.push("fail"); throw new Error("network down"); },
  });
  assert.equal(first.failedCount, 1);
  assert.equal(tracker.cooldownUntil.get("taskWeek:30260001"), NOW + TASK_EXTRA_FAILURE_COOLDOWN_MS);
  assert.equal(fs.existsSync(statePath), false);

  const inCooldown = await runTaskExtraClaimRound({ ...options, nowMs: NOW + 60 * 1000 });
  assert.equal(calls.filter((c) => c !== "fail").length, 0);
  assert.equal(inCooldown.claimedCount, 0);

  const retried = await runTaskExtraClaimRound({ ...options, nowMs: NOW + TASK_EXTRA_FAILURE_COOLDOWN_MS + 1 });
  assert.equal(calls.filter((c) => c !== "fail").length, 1);
  assert.equal(retried.claimedCount, 1);
  assert.equal(fs.existsSync(statePath), false);

  const freshTracker = createTaskExtraClaimTracker();
  const freshStore = createTerminalClaimStore({ statePath });
  const again = await runTaskExtraClaimRound({ ...options, tracker: freshTracker, terminalStore: freshStore });
  assert.equal(again.claimedCount, 1, "临时错误不得跨重启变成已领");
});

test("周任务：跨周后旧终态哈希不匹配，新一周仍可发请求（不永久静音）", async (t) => {
  const statePath = makeTerminalStatePath(t);
  const tracker1 = createTaskExtraClaimTracker();
  const store1 = createTerminalClaimStore({ statePath });
  const oldSync = makeSync({ week: makeWeek({ activity: 350 }) });
  await runTaskExtraClaimRound({
    sync: oldSync, config: makeConfig(), settings: BOTH_ON, tracker: tracker1, terminalStore: store1,
    nowMs: NOW,
    request: async (iface, args) => {
      if (args.id === 30260001) throw taskWeekAlreadyClaimedError();
      return { value: null };
    },
    mergeSync: (base, update) => ({ ...base, ...update }),
    log: () => {},
  });
  assert.equal(fs.existsSync(statePath), true);

  const nextWeekSync = makeSync({ week: makeWeek({ activity: 350, uTime: NEXT_WEEK_UTIME }) });
  const tracker2 = createTaskExtraClaimTracker();
  const store2 = createTerminalClaimStore({ statePath });
  const calls = [];
  const next = await runTaskExtraClaimRound({
    sync: nextWeekSync, config: makeConfig(), settings: BOTH_ON, tracker: tracker2, terminalStore: store2,
    nowMs: NEXT_WEEK_NOW,
    request: async (iface, args) => { calls.push(args); return { value: null }; },
    mergeSync: (base, update) => ({ ...base, ...update }),
    log: () => {},
  });
  assert.deepEqual(calls.map((args) => args.id), [30260001, 30260002, 30260003]);
  assert.equal(next.weekClaimedCount, 3);
});

test("周任务：终态账本损坏时回退原行为，不提前阻断，也不覆盖损坏文件", async (t) => {
  const statePath = makeTerminalStatePath(t);
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, "{bad", "utf8");
  const store = createTerminalClaimStore({ statePath });
  assert.equal(store.status, "invalid");
  const calls = [];
  const result = await runTaskExtraClaimRound({
    sync: makeSync({ week: makeWeek({ activity: 100 }) }), config: makeConfig(), settings: BOTH_ON,
    tracker: createTaskExtraClaimTracker(), terminalStore: store, nowMs: NOW,
    request: async (iface, args) => { calls.push(args); return { value: null }; },
    log: () => {},
  });
  assert.equal(calls.length, 1);
  assert.equal(result.weekClaimedCount, 1);
  assert.equal(fs.readFileSync(statePath, "utf8"), "{bad");
});

test("周任务：终态落盘失败不抛错、不伪称已持久化；本进程用内存哈希兜底，重建后回退原语义", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "task-week-terminal-write-fail-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const blocker = path.join(dir, "blocker");
  fs.writeFileSync(blocker, "x", "utf8");
  const statePath = path.join(blocker, "task-week-terminal-claims.json");
  const sync = makeSync({ week: makeWeek({ activity: 100 }) });
  const tracker = createTaskExtraClaimTracker();
  const store = createTerminalClaimStore({ statePath });
  const logs = [];
  const first = await runTaskExtraClaimRound({
    sync, config: makeConfig(), settings: BOTH_ON, tracker, terminalStore: store, nowMs: NOW,
    request: async () => { throw taskWeekAlreadyClaimedError(); },
    log: (entry) => logs.push(entry),
  });
  assert.equal(first.failedCount, 1);
  assert.equal(logs.find((entry) => entry.step === "taskWeekTerminalClaim")?.persisted, false);
  assert.equal(tracker.cooldownUntil.get("taskWeek:30260001"), NOW + TASK_EXTRA_FAILURE_COOLDOWN_MS);

  tracker.cooldownUntil.delete("taskWeek:30260001");
  const calls = [];
  const second = await runTaskExtraClaimRound({
    sync, config: makeConfig(), settings: BOTH_ON, tracker, terminalStore: store,
    nowMs: NOW + TASK_EXTRA_FAILURE_COOLDOWN_MS + 1,
    request: async (iface, args) => { calls.push(args); return { value: null }; },
    log: () => {},
  });
  assert.equal(calls.length, 0, "本进程内存终态必须防止重撞");
  assert.equal(second.claimedCount, 0);

  const freshTracker = createTaskExtraClaimTracker();
  const freshStore = createTerminalClaimStore({ statePath });
  const calls3 = [];
  await runTaskExtraClaimRound({
    sync, config: makeConfig(), settings: BOTH_ON, tracker: freshTracker, terminalStore: freshStore,
    nowMs: NOW,
    request: async (iface, args) => {
      calls3.push(args);
      if (args.id === 30260001) throw taskWeekAlreadyClaimedError();
      return { value: null };
    },
    log: () => {},
  });
  assert.equal(calls3.length, 1, "写失败就没有跨重启记录，不能假装已持久化");
});
