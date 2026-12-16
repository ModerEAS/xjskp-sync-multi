import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { AUTOMATION_GAME_CONTRACT } from "./automation-game-contract.mjs";
import { classifyExperienceInterface } from "./experience-settlement.mjs";
import { readDryrunSourceBundle } from "./fixtures/dryrun-source-bundle.mjs";
import {
  DEFAULT_MAX_CLAIMS_PER_ROUND,
  LEVEL_REWARD_FAILURE_COOLDOWN_MS,
  LEVEL_REWARD_IFACES,
  claimLevelRewardAction,
  createLevelRewardClaimTracker,
  createLevelRewardConfig,
  describeLevelRewardItems,
  getLevelRewardProgress,
  loadLevelRewardConfig,
  resolveLevelRewardSettings,
  runLevelRewardClaimRound,
  summarizeLevelRewardStatus,
} from "./level-reward-state.mjs";

// 合成配置：元数据与客户端 c_task_sys.$lvlRwdCol/$maxLvl 同形。
function makeConfig({
  rewardItemId = 1,
  amounts = { 1: 10, 4: 20, 5: 30, 10: 100, 11: 200, 17: 300 },
  roadNodes = [
    [20001, 6, 1, 10],
    [20002, 9, 956, 2],
    [20003, 12, 1, 10],
  ],
} = {}) {
  const taskSysRows = [{ id: -1, $lvlRwdCol: { 1: "rwdO" }, $lvlExpCol: { 1: "exp" }, $maxLvl: { 1: 10 } }];
  const taskSysLevelRows = Object.entries(amounts).map(([tier, count]) => ({
    id: Number(tier),
    exp: 0,
    rwdO: [[rewardItemId, count]],
  }));
  const roadGrowRows = roadNodes.map(([id, level, itemId, count]) => ({
    id,
    type: 2,
    value: level,
    rewards: [[itemId, count]],
    desc: `等级达到${level}级`,
  }));
  return createLevelRewardConfig({ taskSysRows, taskSysLevelRows, roadGrowRows });
}

// 行为类用例统一显式开启两个开关（生产默认是关闭的，见 resolveLevelRewardSettings 注释）。
const BOTH_ON = Object.freeze({ claimLevelSysReward: true, claimRoadGrowReward: true });

// 合成同步包：缺省某个键就表示「同步包里没有这个字段」。
function makeSync({
  lvlRwds,
  sysLevel = 10,
  recvMap,
  roadLevel,
  accountLevel = 13,
} = {}) {
  const sync = { $usrTot: { data: { lvl: accountLevel } } };
  if (lvlRwds !== undefined) {
    sync.taskTot = { sysMap: { 1: { lvl: sysLevel, ...(lvlRwds == null ? {} : { lvlRwds }) } } };
  }
  if (recvMap !== undefined || roadLevel !== undefined) {
    sync.roadGrow = {
      ...(recvMap == null ? {} : { recvMap }),
      ...(roadLevel === undefined ? {} : { progress: { 2: roadLevel } }),
    };
  }
  return sync;
}

test("config decode keeps every tier from the table and knows the client max level", () => {
  const config = makeConfig();
  assert.equal(config.available, true);
  assert.equal(config.classify, 1);
  assert.equal(config.rewardColumn, "rwdO");
  assert.equal(config.maxLvl, 10);
  assert.deepEqual(config.tiers.map((tier) => tier.tier), [1, 4, 5, 10, 11, 17]);
  assert.deepEqual(config.nodes.map((node) => node.level), [6, 9, 12]);
  assert.deepEqual(config.tiers[0].items, [[1, 10]]);
  assert.deepEqual(config.nodes[0].items, [[1, 10]]);
});

test("unclaimed tiers are planned in ascending order with the exact request args", () => {
  const status = summarizeLevelRewardStatus(
    makeSync({ lvlRwds: [], recvMap: {} }),
    { config: makeConfig(), maxPerRound: 20, settings: BOTH_ON },
  );
  assert.equal(status.sysProgressKnown, true);
  assert.equal(status.roadProgressKnown, true);
  assert.deepEqual(status.actions.map((action) => action.args), [
    { classify: 1, lvl: 1 },
    { classify: 1, lvl: 4 },
    { classify: 1, lvl: 5 },
    { classify: 1, lvl: 10 },
    { id: 20001 },
    { id: 20002 },
    { id: 20003 },
  ]);
  assert.equal(status.actions[0].iface, LEVEL_REWARD_IFACES.taskSysLevel);
  assert.equal(status.actions[0].reason, "level-task-tier-unclaimed");
  assert.equal(status.actions[4].iface, LEVEL_REWARD_IFACES.roadGrowRecv);
  assert.equal(status.actions[4].nodeId, 20001);
  assert.equal(status.actions[4].reason, "road-grow-node-unclaimed");
  assert.equal(status.status, "ready");
});

test("already claimed tiers and nodes are never planned twice", () => {
  const status = summarizeLevelRewardStatus(
    makeSync({ lvlRwds: [1, 4], recvMap: { 20001: 1 }, roadLevel: 13 }),
    { config: makeConfig(), maxPerRound: 20, settings: BOTH_ON },
  );
  assert.deepEqual(status.actions.map((action) => action.args), [
    { classify: 1, lvl: 5 },
    { classify: 1, lvl: 10 },
    { id: 20002 },
    { id: 20003 },
  ]);
  assert.equal(status.levelSys.find((entry) => entry.tier === 1).claimed, true);
  assert.equal(status.levelSys.find((entry) => entry.tier === 1).reason, "already-claimed");
  assert.equal(status.roadGrow.find((entry) => entry.id === 20001).claimed, true);
});

test("missing progress is unknown and never claims; empty progress means nothing claimed", () => {
  const unknown = summarizeLevelRewardStatus({}, { config: makeConfig(), settings: BOTH_ON });
  assert.equal(unknown.sysProgressKnown, false);
  assert.equal(unknown.roadProgressKnown, false);
  assert.equal(unknown.candidateCount, 0);
  assert.equal(unknown.pendingCount, 0);
  assert.equal(unknown.status, "unknown");
  assert.equal(unknown.levelSys[0].reason, "progress-unknown");
  assert.equal(unknown.roadGrow[0].reason, "progress-unknown");

  // sysMap 存在但缺 lvlRwds => 任务等级侧仍按未知处理（保守不领）。
  const partial = summarizeLevelRewardStatus(
    makeSync({ recvMap: {}, roadLevel: 13 }),
    { config: makeConfig(), settings: BOTH_ON },
  );
  assert.equal(partial.sysProgressKnown, false);
  assert.equal(partial.levelSys.every((entry) => entry.claimable === false), true);
  assert.equal(partial.roadProgressKnown, true);
  assert.equal(partial.actions.length, 3);

  // 存在但为空的对象 => 全部未领。
  const empty = summarizeLevelRewardStatus(
    makeSync({ lvlRwds: [], recvMap: {} }),
    { config: makeConfig(), settings: BOTH_ON },
  );
  assert.equal(empty.sysProgressKnown, true);
  assert.equal(empty.roadProgressKnown, true);
});

test("tiers beyond the client $maxLvl are visible but not claimable", () => {
  const status = summarizeLevelRewardStatus(
    makeSync({ lvlRwds: [], sysLevel: 40, recvMap: {}, roadLevel: 1 }),
    { config: makeConfig(), maxPerRound: 20, settings: BOTH_ON },
  );
  assert.deepEqual(status.actions.map((action) => action.args), [
    { classify: 1, lvl: 1 },
    { classify: 1, lvl: 4 },
    { classify: 1, lvl: 5 },
    { classify: 1, lvl: 10 },
  ]);
  const tier11 = status.levelSys.find((entry) => entry.tier === 11);
  assert.equal(tier11.withinMaxLvl, false);
  assert.equal(tier11.claimable, false);
  assert.equal(tier11.reason, "beyond-client-max-lvl");
});

test("task tier above the current task-system level is skipped when the level is known", () => {
  const status = summarizeLevelRewardStatus(
    makeSync({ lvlRwds: [], sysLevel: 4, recvMap: {} }),
    { config: makeConfig(), maxPerRound: 20, settings: BOTH_ON },
  );
  assert.deepEqual(
    status.actions.filter((action) => action.kind === "levelTaskSys").map((action) => action.args.lvl),
    [1, 4],
  );
  assert.equal(
    status.levelSys.find((entry) => entry.tier === 5).reason,
    "level-not-reached",
  );
});

test("road grow nodes require the reached level and fall back to the account level", () => {
  // progress[2] 给出等级 8：只有 6 级节点可领。
  const fromProgress = summarizeLevelRewardStatus(
    makeSync({ lvlRwds: [1, 4, 5, 10], recvMap: {}, roadLevel: 8 }),
    { config: makeConfig(), maxPerRound: 20, settings: BOTH_ON },
  );
  assert.deepEqual(fromProgress.actions.map((action) => action.args), [{ id: 20001 }]);
  assert.equal(fromProgress.currentLevelSource, "roadGrow.progress[2]");

  // progress 缺失时回退账号等级（13 级 => 6/9/12 全部可领）。
  const fromAccount = summarizeLevelRewardStatus(
    makeSync({ lvlRwds: [1, 4, 5, 10], recvMap: {} }),
    { config: makeConfig(), maxPerRound: 20, settings: BOTH_ON },
  );
  assert.equal(fromAccount.currentLevel, 13);
  assert.equal(fromAccount.currentLevelSource, "account-level");
  assert.deepEqual(fromAccount.actions.map((action) => action.args), [
    { id: 20001 },
    { id: 20002 },
    { id: 20003 },
  ]);

  // 等级完全未知 => 成长之路节点一律不领；任务等级侧只试「最小未领档」（同客户端语义）。
  const unknownLevel = summarizeLevelRewardStatus(
    { taskTot: { sysMap: { 1: { lvlRwds: [] } } }, roadGrow: { recvMap: {} } },
    { config: makeConfig(), maxPerRound: 20, settings: BOTH_ON },
  );
  assert.equal(unknownLevel.currentLevel, null);
  assert.equal(unknownLevel.roadGrow.every((entry) => entry.claimable === false), true);
  assert.equal(unknownLevel.roadGrow[0].reason, "level-unknown");
  assert.deepEqual(unknownLevel.actions.map((action) => action.args), [{ classify: 1, lvl: 1 }]);
  assert.equal(
    unknownLevel.levelSys.find((entry) => entry.tier === 4).reason,
    "level-unknown-single-tier-only",
  );
});

test("one round is capped by maxPerRound and defaults to a small batch", () => {
  assert.equal(DEFAULT_MAX_CLAIMS_PER_ROUND, 5);
  const sync = makeSync({ lvlRwds: [], recvMap: {} });
  const capped = summarizeLevelRewardStatus(sync, { config: makeConfig(), maxPerRound: 2, settings: BOTH_ON });
  assert.equal(capped.candidateCount, 7);
  assert.equal(capped.pendingCount, 2);
  assert.deepEqual(capped.actions.map((action) => action.args), [
    { classify: 1, lvl: 1 },
    { classify: 1, lvl: 4 },
  ]);
  const byDefault = summarizeLevelRewardStatus(sync, { config: makeConfig(), settings: BOTH_ON });
  assert.equal(byDefault.actions.length, DEFAULT_MAX_CLAIMS_PER_ROUND);
});

test("reward items always come from the active table, never from hard-coded currency", () => {
  const yuanbao = summarizeLevelRewardStatus(
    makeSync({ lvlRwds: [], recvMap: {} }),
    { config: makeConfig({ rewardItemId: 1, roadNodes: [[20001, 6, 956, 2]] }), maxPerRound: 1, settings: BOTH_ON },
  );
  assert.deepEqual(yuanbao.actions[0].items, [[1, 10]]);
  assert.equal(yuanbao.actions[0].itemsText, "元宝×10");

  // 新版 522.0.14 把 c_task_sys_lvl.rwdO 改成金币(11)：计划必须跟着表走。
  const coin = summarizeLevelRewardStatus(
    makeSync({ lvlRwds: [], recvMap: {} }),
    { config: makeConfig({ rewardItemId: 11, roadNodes: [[20001, 6, 956, 2]] }), maxPerRound: 1, settings: BOTH_ON },
  );
  assert.deepEqual(coin.actions[0].items, [[11, 10]]);
  assert.equal(coin.actions[0].itemsText, "金币×10");

  const soil = summarizeLevelRewardStatus(
    makeSync({ lvlRwds: [1, 4, 5, 10], recvMap: {}, roadLevel: 6 }),
    { config: makeConfig({ roadNodes: [[20001, 6, 956, 2]] }), maxPerRound: 5, settings: BOTH_ON },
  );
  assert.deepEqual(soil.actions[0].items, [[956, 2]]);
  assert.equal(soil.actions[0].itemsText, "随机土壤×2");
  assert.equal(describeLevelRewardItems([[123456, 3]]), "道具123456×3");
});

test("both switches default to off (pending live verification) and can be enabled per account", () => {
  // 2026-12-09 用户指令：没验证完的功能不得默认开启。
  assert.deepEqual(resolveLevelRewardSettings({}), {
    claimLevelSysReward: false,
    claimRoadGrowReward: false,
  });
  // 非布尔值一律按关闭处理（fail-closed），不能把 "true"/1 当成开启。
  for (const value of ["true", 1, 0, null, {}, []]) {
    assert.deepEqual(resolveLevelRewardSettings({ claimLevelSysReward: value }), {
      claimLevelSysReward: false,
      claimRoadGrowReward: false,
    });
  }
  assert.deepEqual(resolveLevelRewardSettings({ claimLevelSysReward: true }), {
    claimLevelSysReward: true,
    claimRoadGrowReward: false,
  });
  const disabled = summarizeLevelRewardStatus(
    makeSync({ lvlRwds: [], recvMap: {} }),
    { config: makeConfig(), maxPerRound: 20, settings: {} },
  );
  assert.equal(disabled.candidates.length, 0);
  assert.equal(disabled.pendingCount, 0);
  assert.equal(disabled.levelSys[0].reason, "setting-disabled");
  assert.equal(disabled.roadGrow[0].reason, "setting-disabled");

  // 只开等级任务侧 => 只发等级任务档位。
  const sysOnly = summarizeLevelRewardStatus(
    makeSync({ lvlRwds: [], recvMap: {} }),
    { config: makeConfig(), maxPerRound: 20, settings: { claimLevelSysReward: true } },
  );
  assert.equal(sysOnly.actions.every((action) => action.kind === "levelTaskSys"), true);
  assert.equal(sysOnly.roadGrow[0].reason, "setting-disabled");
});

test("a closed pair of switches sends zero requests and zero sync merges", async () => {
  const calls = [];
  const logs = [];
  const result = await runLevelRewardClaimRound({
    sync: makeSync({ lvlRwds: [], recvMap: {} }),
    config: makeConfig(),
    settings: {},
    request: async (iface, args) => {
      calls.push({ iface, args });
      return { value: { taskTot: { sysMap: { 1: { lvl: 99 } } } } };
    },
    mergeSync: () => {
      throw new Error("mergeSync must not be called when both switches are off");
    },
    log: (entry) => logs.push(entry),
    maxPerRound: 20,
  });
  assert.equal(calls.length, 0);
  assert.equal(result.claimedCount, 0);
  assert.equal(result.disabled, true);
  assert.equal(result.syncValue, result.status ? result.syncValue : null);
  assert.deepEqual(logs.map((entry) => entry.step), ["levelRewardPlan"]);
  assert.equal(logs[0].status, "disabled");
  assert.equal(logs[0].planCount, 0);
  assert.equal(logs[0].claimLevelSysReward, false);
  assert.equal(logs[0].claimRoadGrowReward, false);
});

test("claim helper reports success and failure without throwing", async () => {
  const action = { iface: LEVEL_REWARD_IFACES.roadGrowRecv, args: { id: 20001 } };
  const ok = await claimLevelRewardAction({
    action,
    request: async (iface, args) => ({ dsName: "G.ISyncData", value: { args } }),
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.result.dsName, "G.ISyncData");
  const failed = await claimLevelRewardAction({
    action,
    request: async () => { throw new Error("business reject"); },
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.message, "business reject");
  await assert.rejects(() => claimLevelRewardAction({ action }), /request function is required/);
});

test("claim round sends requests, logs steps, merges sync and applies a 10 minute cooldown", async () => {
  const config = makeConfig({ roadNodes: [] });
  const tracker = createLevelRewardClaimTracker();
  const calls = [];
  const logs = [];
  const request = async (iface, args) => {
    calls.push({ iface, args });
    if (args.lvl === 4) throw new Error("tier not ready");
    return { dsName: "G.ISyncData", value: { taskTot: { sysMap: { 1: { lvl: 10 } } } } };
  };
  const mergeSync = (base, update) => ({ ...base, ...update });
  const nowMs = 1_000_000;
  const first = await runLevelRewardClaimRound({
    sync: makeSync({ lvlRwds: [] }),
    config,
    settings: BOTH_ON,
    request,
    mergeSync,
    tracker,
    nowMs,
    maxPerRound: 2,
    cycle: 7,
    log: (entry) => logs.push(entry),
  });
  assert.deepEqual(calls.map((call) => call.args), [{ classify: 1, lvl: 1 }, { classify: 1, lvl: 4 }]);
  assert.equal(first.claimedCount, 1);
  assert.equal(first.failedCount, 1);
  assert.equal(first.syncValue.taskTot.sysMap[1].lvl, 10);
  assert.deepEqual(logs.map((entry) => entry.step), [
    "levelRewardPlan",
    "levelRewardClaim",
    "levelRewardClaimFailed",
  ]);
  assert.equal(logs[0].cycle, 7);
  assert.equal(logs[0].planCount, 2);
  assert.equal(logs[1].items, "元宝×10");
  assert.equal(logs[2].cooldownMs, LEVEL_REWARD_FAILURE_COOLDOWN_MS);
  assert.equal(tracker.claimed.has("levelTaskSys:1"), true);
  assert.equal(tracker.cooldownUntil.get("levelTaskSys:4"), nowMs + LEVEL_REWARD_FAILURE_COOLDOWN_MS);

  // 冷却内：tier 4 不再请求，tier 5 顶上（已领的 tier 1 也不会重复请求）。
  calls.length = 0;
  logs.length = 0;
  const second = await runLevelRewardClaimRound({
    sync: makeSync({ lvlRwds: [] }),
    config,
    settings: BOTH_ON,
    request,
    tracker,
    nowMs: nowMs + 60_000,
    maxPerRound: 2,
    log: (entry) => logs.push(entry),
  });
  assert.deepEqual(calls.map((call) => call.args), [{ classify: 1, lvl: 5 }, { classify: 1, lvl: 10 }]);
  assert.equal(second.claimedCount, 2);

  // 冷却结束后 tier 4 重新进入计划。
  calls.length = 0;
  const third = await runLevelRewardClaimRound({
    sync: makeSync({ lvlRwds: [] }),
    config,
    settings: BOTH_ON,
    request: async (iface, args) => {
      calls.push({ iface, args });
      return { dsName: "G.ISyncData", value: null };
    },
    tracker,
    nowMs: nowMs + LEVEL_REWARD_FAILURE_COOLDOWN_MS + 1,
    maxPerRound: 5,
    log: () => {},
  });
  assert.deepEqual(calls.map((call) => call.args), [{ classify: 1, lvl: 4 }]);
  assert.equal(third.claimedCount, 1);
});

test("claim round does nothing when progress is unknown", async () => {
  let requestCalls = 0;
  const result = await runLevelRewardClaimRound({
    sync: {},
    config: makeConfig(),
    settings: BOTH_ON,
    request: async () => { requestCalls += 1; return { value: null }; },
    log: () => {},
  });
  assert.equal(requestCalls, 0);
  assert.equal(result.claimedCount, 0);
  assert.equal(result.status.status, "unknown");
});

test("both interfaces are registered in the frozen contract with client IArg keys", () => {
  const byName = new Map(AUTOMATION_GAME_CONTRACT.interfaces.map((entry) => [entry.iface, entry]));
  const taskSys = byName.get(LEVEL_REWARD_IFACES.taskSysLevel);
  assert.equal(taskSys.domain, "level-reward");
  assert.deepEqual(taskSys.argKeys, ["classify", "lvl"]);
  assert.equal(taskSys.argSchema, "G.GS.TaskSysIface.IArg_RecvLvlRwd");
  const roadGrow = byName.get(LEVEL_REWARD_IFACES.roadGrowRecv);
  assert.deepEqual(roadGrow.argKeys, ["id"]);
  assert.equal(roadGrow.argSchema, "G.GS.roadGrowIface.IArg_recv");
});

test("level reward interfaces are classified as no-experience settlement points", () => {
  assert.equal(classifyExperienceInterface(LEVEL_REWARD_IFACES.taskSysLevel).kind, "none");
  assert.equal(classifyExperienceInterface(LEVEL_REWARD_IFACES.roadGrowRecv).kind, "none");
});

test("dryrun wiring keeps the module imported, defaults off (pending verification) and the guard bypass explicit", async () => {
  // 这条用例必须同时证明两件事，缺一条就白测：
  //   A. 等级奖励的两个开关默认关闭（fail-closed，只有显式 true 才开）；
  //   B. 主循环真的接线了等级奖励轮次，且两个接口被显式判为「无经验」。
  // 2026-12 拆分把这些内容分散到了多个模块（DI-3 把等级奖励轮次整体搬到 level-reward-line.mjs，
  // tracker 搬进 automation-state.mjs），所以「接线」按拆分后的真实落点分模块断言：
  //   · 主文件：import 轮次入口 + 每轮调用（带注入 state）；
  //   · level-reward-line.mjs：调 runLevelRewardClaimRound + 请求走 requestSync 网关；
  //   · automation-state.mjs：创建并持有 tracker（注入给上面那条线，进程内唯一一份）；
  //   「各层默认值」仍按具体模块精确读取 —— 不退化成「整包里出现过某字符串就算过」。
  const dryrunSource = readDryrunSourceBundle();
  const [
    settingsDefaults,
    settingsNormalize,
    guardLine,
    guardWs,
    levelRewardLine,
    automationStateSource,
  ] = await Promise.all([
    readFile("work/automation-settings-defaults.mjs", "utf8"),
    readFile("work/automation-settings-normalize.mjs", "utf8"),
    readFile("work/automation-experience-guard-line.mjs", "utf8"),
    readFile("work/automation-experience-guard-ws.mjs", "utf8"),
    readFile("work/level-reward-line.mjs", "utf8"),
    readFile("work/automation-state.mjs", "utf8"),
  ]);
  // 1) 接线：建了 tracker、每轮调等级奖励轮次、结果并入 sync，并且请求确实走经验保护包装。
  assert.match(dryrunSource, /import \{ claimLevelRewardsOnce \} from "\.\/level-reward-line\.mjs";/);
  // 2026-12-16 Batch 5：奖励段改成显式步骤表执行，声明由 const 改为作用域外的 let 赋值，
  // 断言口径同步改为「赋值 + 同样的实参」，仍然要求每轮调用且注入 state。
  assert.match(dryrunSource, /levelRewardResult = await claimLevelRewardsOnce\(ws, gsToken, syncValue, cycle, automationState\);/);
  assert.match(levelRewardLine, /import \{ runLevelRewardClaimRound \} from "\.\/level-reward-state\.mjs";/);
  assert.match(levelRewardLine, /return await runLevelRewardClaimRound\(\{/);
  assert.match(levelRewardLine, /import \{ requestSync \} from "\.\/game-protocol-gateway\.mjs";/);
  assert.match(levelRewardLine, /request: \(iface, args, message\) => requestSync\(ws, gsToken, iface, args, message\),/);
  assert.match(automationStateSource, /import \{ createLevelRewardClaimTracker \} from "\.\/level-reward-state\.mjs";/);
  assert.match(automationStateSource, /levelRewardClaimTracker: createLevelRewardClaimTracker\(\),/);
  assert.match(dryrunSource, /createExperienceGuardedWs,/);
  assert.match(dryrunSource, /\} from "\.\/automation-settings-defaults\.mjs";/);
  assert.match(dryrunSource, /\} from "\.\/automation-settings-normalize\.mjs";/);
  // 2) 默认值层：dryrun 用的默认值对象必须是「默认关闭」。
  assert.match(settingsDefaults, /claimLevelSysReward: false,\n  claimRoadGrowReward: false,/);
  // 3) 规范化层：只有显式 true 才开（fail-closed），默认与任何非 true 值都落到 false。
  //    只断言默认值是 false 不够：上一次视频奖励就栽在「设置层关了、规范化又翻回 true」。
  assert.match(settingsNormalize, /claimLevelSysReward: settings\?\.claimLevelSysReward === true,\n    claimRoadGrowReward: settings\?\.claimRoadGrowReward === true,/);
  // 4) 经验布防绕过：两个接口显式归类为「无经验」，否则会被经验保护判 unknown 而永久跳过。
  //    判定在 guard-line，由 guard-ws 注入到请求网关；两处同时成立，绕过才真的生效
  //    （只写注释不接线等于没做）。
  assert.match(guardLine, /iface === LEVEL_REWARD_IFACES\.taskSysLevel\s*\|\|\s*iface === LEVEL_REWARD_IFACES\.roadGrowRecv\s*\)\s*\{\s*return \{\s*kind: "none",\s*source: "level-reward-no-experience",/);
  assert.match(guardWs, /classifyAutomationExperienceInterface,/);
  // 5) 账号设置层（profile-store 拆分后的 defaults / merge 模块）也必须默认关闭。
  const profileSettingsDefaults = await readFile("work/system/profile-settings-defaults.mjs", "utf8");
  assert.match(profileSettingsDefaults, /claimLevelSysReward: false,\n  claimRoadGrowReward: false,/);
  const profileSettingsMerge = await readFile("work/system/profile-settings-merge.mjs", "utf8");
  assert.match(profileSettingsMerge, /claimLevelSysReward: settings\?\.claimLevelSysReward === true,\n    claimRoadGrowReward: settings\?\.claimRoadGrowReward === true,/);
  // 6) 模块层默认关闭。
  assert.deepEqual(resolveLevelRewardSettings({}), {
    claimLevelSysReward: false,
    claimRoadGrowReward: false,
  });
});

test("real active config table decodes the documented tiers and road grow nodes", () => {
  const config = loadLevelRewardConfig();
  assert.equal(config.available, true);
  assert.equal(config.classify, 1);
  assert.equal(config.rewardColumn, "rwdO");
  assert.equal(config.maxLvl, 10);
  assert.deepEqual(config.tiers.map((tier) => tier.tier), [1, 4, 5, 10, 11, 17]);
  for (const tier of config.tiers) {
    assert.equal(Array.isArray(tier.items) && tier.items.length > 0, true, String(tier.tier));
    assert.equal(tier.items[0][0] > 0, true);
    assert.equal(tier.items[0][1] > 0, true);
  }
  assert.deepEqual(config.nodes.map((node) => node.level), [6, 9, 12, 14, 16, 18, 20]);
  assert.deepEqual(config.nodes.map((node) => node.id), [
    20001, 20002, 20003, 20004, 20005, 20006, 20007,
  ]);
  const progress = getLevelRewardProgress({
    taskTot: { sysMap: { 1: { lvl: 8, lvlRwds: [1, 4] } } },
    roadGrow: { recvMap: { 20001: 1 }, progress: { 2: 7 } },
  });
  assert.equal(progress.sys.known, true);
  assert.deepEqual([...progress.sys.claimedTiers], [1, 4]);
  assert.equal(progress.sys.level, 8);
  assert.equal(progress.roadGrow.known, true);
  assert.equal(progress.roadGrow.currentLevel, 7);
  assert.equal(progress.roadGrow.levelSource, "roadGrow.progress[2]");
});
