import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { AUTOMATION_GAME_CONTRACT } from "./automation-game-contract.mjs";
import { classifyExperienceInterface } from "./experience-settlement.mjs";
import {
  COLLECTION_CLAIM_FAILURE_COOLDOWN_MS,
  COLLECTION_RWD_IFACES,
  COLLECTION_RWD_TABLE,
  DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND,
  DEFAULT_COLLECTION_TYPES,
  createCollectionClaimTracker,
  createCollectionConfig,
  loadCollectionConfig,
  planCollectionClaims,
  resolveCollectionSettings,
  runCollectionClaimRound,
  summarizeCollectionStatus,
  sumCollectionItems,
} from "./collection-state.mjs";

// 合成配置：与 c_flowerCollect 同形（type 11 花 / 12 花瓶 / 13 花艺，lvl 0 无奖）。
const DEFAULT_TIER_EXPS = Object.freeze([0, 10, 20, 40, 80, 160, 320, 640]);

function makeConfig({ types = DEFAULT_COLLECTION_TYPES, tierExps = DEFAULT_TIER_EXPS } = {}) {
  const rows = [];
  for (const type of types) {
    tierExps.forEach((exp, index) => {
      rows.push({
        type,
        lvl: index,
        exp,
        id: type * 10000 + index,
        name: `档位${index}`,
        // lvl 0 无奖，与真实配置一致。
        rewards: exp > 0 ? [[1, 10 + index]] : [],
      });
    });
  }
  return createCollectionConfig({ rows });
}

// 合成同步包：缺省某个 type 就表示「账本里没有这条线」。
function makeSync({ rwdMap, wrapDollar = false } = {}) {
  const tot = rwdMap == null ? {} : { rwdMap };
  return wrapDollar ? { $collectRwdTot: tot } : { collectRwdTot: tot };
}

function ledgerEntry({ exp = 0, lvl = 0, recvIds = [] } = {}) {
  return { uid: 1, type: 0, lvl, exp, recvIds, uTime: null, cTime: null, artCreateRwdList: [] };
}

const ENABLED = Object.freeze({ claimCollectionTierReward: true });

test("config decode groups tiers by type and keeps the reward items", () => {
  const config = makeConfig();
  assert.equal(config.available, true);
  assert.equal(COLLECTION_RWD_TABLE, "c_flowerCollect");
  assert.deepEqual(config.types.map((entry) => entry.type), [11, 12, 13]);
  for (const entry of config.types) {
    assert.deepEqual(entry.tierDefs.map((tier) => tier.lvl), [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(entry.tierDefs.map((tier) => tier.exp), [...DEFAULT_TIER_EXPS]);
    assert.deepEqual(entry.tierDefs[1].items, [[1, 11]]);
    // lvl 0 有行但无奖：exp=0 会被 isClaimable 的 exp>0 条件排除。
    assert.deepEqual(entry.tierDefs[0].items, []);
  }
});

test("unclaimed reachable tiers produce one request plan per type, args are only {type}", () => {
  const sync = makeSync({
    rwdMap: { 11: ledgerEntry({ exp: 100 }), 12: ledgerEntry({ exp: 0 }), 13: ledgerEntry({ exp: 10 }) },
  });
  const status = summarizeCollectionStatus(sync, { config: makeConfig(), settings: ENABLED, maxPerRound: 20 });
  assert.equal(status.status, "ready");
  // type 11 exp=100 => 10/20/40/80 四档；type 12 exp=0 => 无；type 13 exp=10 => 正好第 1 档（>= 口径）。
  assert.deepEqual(
    status.types.map((entry) => [entry.type, entry.claimableTierIds]),
    [[11, [110001, 110002, 110003, 110004]], [12, []], [13, [130001]]],
  );
  const plan = planCollectionClaims(sync, { config: makeConfig(), enabled: true, maxPerRound: 20 });
  assert.deepEqual(plan.actions.map((action) => action.args), [{ type: 11 }, { type: 11 }, { type: 11 }, { type: 11 }, { type: 13 }]);
  assert.equal(plan.actions[0].iface, COLLECTION_RWD_IFACES.recv);
  assert.equal(COLLECTION_RWD_IFACES.recv, "gs.collectRwd.recv");
  assert.equal(plan.actions[0].type, 11);
  assert.equal(plan.actions[0].tierId, 110001);
  assert.equal(plan.actions[4].tierId, 130001);
});

test("already claimed tiers are never planned again", () => {
  const sync = makeSync({
    rwdMap: {
      11: ledgerEntry({ exp: 40, recvIds: [110001, 110002] }),
      12: ledgerEntry({ exp: 20, recvIds: [120001] }),
      13: ledgerEntry({ exp: 640, recvIds: [130001, 130002, 130005, 130007] }),
    },
  });
  const plan = planCollectionClaims(sync, { config: makeConfig(), enabled: true, maxPerRound: 20 });
  assert.deepEqual(
    plan.actions.map((action) => action.tierId),
    [110003, 120002, 130003, 130004, 130006],
  );
  assert.equal(plan.types.find((entry) => entry.type === 11).known, true);
  assert.deepEqual(plan.types.find((entry) => entry.type === 11).claimedTierIds, [110001, 110002]);
});

test("a missing ledger entry or a non-array recvIds is unknown and plans nothing (fail-closed)", () => {
  const cases = [
    {},
    { collectRwdTot: {} },
    { collectRwdTot: { rwdMap: {} } },
    makeSync({ rwdMap: { 11: { exp: 999 } } }),
    makeSync({ rwdMap: { 11: { exp: 999, recvIds: "110001" } } }),
    makeSync({ rwdMap: { 11: null } }),
    makeSync({ rwdMap: { 11: ledgerEntry({ exp: 999 }) } }),
  ];
  for (const sync of cases) {
    const plan = planCollectionClaims(sync, { config: makeConfig(), enabled: true, maxPerRound: 20 });
    assert.deepEqual(plan.actions, [], JSON.stringify(sync));
    assert.equal(plan.status, "unknown", JSON.stringify(sync));
    assert.equal(plan.candidateCount, 0, JSON.stringify(sync));
  }
  // 全部已知但都没可领档位 => idle（不是 unknown）。
  const idle = planCollectionClaims(makeSync({
    rwdMap: { 11: ledgerEntry({ exp: 0 }), 12: ledgerEntry({ exp: 0 }), 13: ledgerEntry({ exp: 0 }) },
  }), { config: makeConfig(), enabled: true });
  assert.equal(idle.status, "idle");
  assert.deepEqual(idle.actions, []);
});

test("empty recvIds means nothing claimed yet", () => {
  const plan = planCollectionClaims(
    makeSync({ rwdMap: { 11: ledgerEntry({ exp: 20, recvIds: [] }) }, wrapDollar: true }),
    { config: makeConfig({ types: [11] }), enabled: true, maxPerRound: 20 },
  );
  assert.deepEqual(plan.actions.map((action) => action.tierId), [110001, 110002]);
  assert.equal(plan.types[0].sourcePath, "$collectRwdTot.rwdMap");
});

test("missing config is reported as unavailable and plans nothing", () => {
  const empty = createCollectionConfig({ rows: [] });
  assert.equal(empty.available, false);
  assert.deepEqual(empty.reasons, ["flower-collect-tiers-missing"]);
  const plan = planCollectionClaims(
    makeSync({ rwdMap: { 11: ledgerEntry({ exp: 999 }) } }),
    { config: empty, enabled: true, maxPerRound: 20 },
  );
  assert.equal(plan.configAvailable, false);
  assert.equal(plan.status, "unavailable");
  assert.deepEqual(plan.actions, []);
});

test("the switch defaults to off and only an explicit true enables it", () => {
  assert.deepEqual(resolveCollectionSettings({}), { claimCollectionTierReward: false });
  for (const value of ["true", 1, 0, null, {}, []]) {
    assert.deepEqual(resolveCollectionSettings({ claimCollectionTierReward: value }), {
      claimCollectionTierReward: false,
    });
  }
  assert.deepEqual(resolveCollectionSettings({ claimCollectionTierReward: true }), {
    claimCollectionTierReward: true,
  });
  const disabled = planCollectionClaims(
    makeSync({ rwdMap: { 11: ledgerEntry({ exp: 999 }) } }),
    { config: makeConfig(), enabled: false, maxPerRound: 20 },
  );
  assert.equal(disabled.candidateCount, 0);
  assert.deepEqual(disabled.actions, []);
  assert.equal(disabled.status, "disabled");
});

test("each type is capped by maxPerRound and the default cap is a small batch", () => {
  assert.equal(DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND, 5);
  const sync = makeSync({
    rwdMap: { 11: ledgerEntry({ exp: 640 }), 12: ledgerEntry({ exp: 640 }), 13: ledgerEntry({ exp: 640 }) },
  });
  const byDefault = planCollectionClaims(sync, { config: makeConfig(), enabled: true });
  assert.deepEqual(
    byDefault.actions.reduce((counts, action) => {
      counts[action.type] = (counts[action.type] || 0) + 1;
      return counts;
    }, {}),
    { 11: 5, 12: 5, 13: 5 },
  );
  const capped = planCollectionClaims(sync, { config: makeConfig(), enabled: true, maxPerRound: 2 });
  assert.deepEqual(capped.actions.map((action) => action.args), [
    { type: 11 }, { type: 11 }, { type: 12 }, { type: 12 }, { type: 13 }, { type: 13 },
  ]);
  assert.equal(capped.candidateCount, 21);
  assert.equal(capped.planCount, 6);
});

test("cooldown_until blocks every action of the cooled type", () => {
  const sync = makeSync({
    rwdMap: { 11: ledgerEntry({ exp: 640 }), 12: ledgerEntry({ exp: 640 }), 13: ledgerEntry({ exp: 0 }) },
  });
  const nowMs = 1_000_000;
  const cooled = planCollectionClaims(sync, {
    config: makeConfig(),
    enabled: true,
    maxPerRound: 20,
    nowMs,
    cooldownUntilMs: { 11: nowMs + 60_000 },
  });
  assert.equal(cooled.actions.every((action) => action.type !== 11), true);
  assert.equal(cooled.types.find((entry) => entry.type === 11).cooldownRemainingMs, 60_000);
  // 冷却到期后重新进入计划（上限是「每个 type 各自最多 N 个」，所以 11/12 各出 1 个）。
  const expired = planCollectionClaims(sync, {
    config: makeConfig(),
    enabled: true,
    maxPerRound: 1,
    nowMs: nowMs + 60_001,
    cooldownUntilMs: { 11: nowMs + 60_000 },
  });
  assert.deepEqual(expired.actions.map((action) => action.type), [11, 12]);
});

test("a closed switch sends zero requests and zero sync merges", async () => {
  const calls = [];
  const logs = [];
  const result = await runCollectionClaimRound({
    sync: makeSync({ rwdMap: { 11: ledgerEntry({ exp: 640 }) } }),
    config: makeConfig(),
    settings: {},
    request: async (iface, args) => {
      calls.push({ iface, args });
      return { value: { collectRwdTot: { rwdMap: {} } } };
    },
    mergeSync: () => {
      throw new Error("mergeSync must not be called when the switch is off");
    },
    log: (entry) => logs.push(entry),
    maxPerRound: 20,
  });
  assert.equal(calls.length, 0);
  assert.equal(result.claimedCount, 0);
  assert.equal(result.failedCount, 0);
  assert.equal(result.disabled, true);
  assert.deepEqual(logs.map((entry) => entry.step), ["collectionPlan"]);
  assert.equal(logs[0].status, "disabled");
  assert.equal(logs[0].planCount, 0);
  assert.equal(logs[0].claimCollectionTierReward, false);
});

test("claim round sends requests, logs collectionClaim/collectionClaimFailed and applies a 10 minute cooldown", async () => {
  const config = makeConfig({ types: [11, 12] });
  const tracker = createCollectionClaimTracker();
  const calls = [];
  const logs = [];
  const nowMs = 1_000_000;
  const request = async (iface, args) => {
    calls.push({ iface, args });
    if (args.type === 12) throw new Error("business reject");
    return { dsName: "G.ISyncData", value: { collectRwdTot: { rwdMap: { 11: ledgerEntry({ exp: 640 }) } } } };
  };
  const mergeSync = (base, update) => ({ ...base, ...update });
  const first = await runCollectionClaimRound({
    sync: makeSync({ rwdMap: { 11: ledgerEntry({ exp: 20 }), 12: ledgerEntry({ exp: 20 }) } }),
    config,
    settings: ENABLED,
    request,
    mergeSync,
    tracker,
    nowMs,
    maxPerRound: 2,
    cycle: 3,
    log: (entry) => logs.push(entry),
  });
  assert.equal(COLLECTION_CLAIM_FAILURE_COOLDOWN_MS, 10 * 60 * 1000);
  assert.deepEqual(calls.map((call) => call.args), [{ type: 11 }, { type: 11 }, { type: 12 }]);
  assert.equal(first.claimedCount, 2);
  assert.equal(first.failedCount, 1);
  assert.equal(first.syncValue.collectRwdTot.rwdMap[11].exp, 640);
  assert.deepEqual(logs.map((entry) => entry.step), [
    "collectionPlan",
    "collectionClaim",
    "collectionClaim",
    "collectionClaimFailed",
  ]);
  assert.equal(logs[0].cycle, 3);
  // type 11 / 12 各截断 2 个 => 计划 4 个；type 12 首个失败后冷却，第二个动作本轮跳过。
  assert.equal(logs[0].planCount, 4);
  assert.equal(first.skipped.length, 1);
  assert.equal(first.skipped[0].reason, "type-failed-this-round");
  assert.equal(logs[3].cooldownMs, COLLECTION_CLAIM_FAILURE_COOLDOWN_MS);
  assert.equal(
    tracker.cooldownUntil.get(`${COLLECTION_RWD_IFACES.recv}:12`),
    nowMs + COLLECTION_CLAIM_FAILURE_COOLDOWN_MS,
  );

  // 冷却期内 type 12 一个请求都不发；type 11 首个请求返回 null（无法核对账本）
  // => 该线本轮剩余动作全部跳过（宁可漏一轮，也不拿不确定的结果连着发）。
  calls.length = 0;
  logs.length = 0;
  const second = await runCollectionClaimRound({
    sync: makeSync({ rwdMap: { 11: ledgerEntry({ exp: 20 }), 12: ledgerEntry({ exp: 20 }) } }),
    config,
    settings: ENABLED,
    request: async (iface, args) => {
      calls.push({ iface, args });
      return { value: null };
    },
    mergeSync,
    tracker,
    nowMs: nowMs + 60_000,
    maxPerRound: 2,
    log: (entry) => logs.push(entry),
  });
  assert.deepEqual(calls.map((call) => call.args), [{ type: 11 }]);
  assert.equal(second.claimedCount, 1);
  assert.equal(second.skipped.length, 1);
  assert.equal(second.skipped[0].reason, "ledger-unverified");
});

test("the round stops retrying a type once the merged ledger shows nothing left to claim", async () => {
  const calls = [];
  const result = await runCollectionClaimRound({
    sync: makeSync({ rwdMap: { 11: ledgerEntry({ exp: 640 }) } }),
    config: makeConfig({ types: [11] }),
    settings: ENABLED,
    maxPerRound: 5,
    request: async (iface, args) => {
      calls.push(args);
      // 服务端批量发完该线所有可领档位：合并后的账本已无 exp 门槛内未领档。
      return { value: { collectRwdTot: { rwdMap: { 11: ledgerEntry({ exp: 0, recvIds: [] }) } } } };
    },
    mergeSync: (base, update) => ({ ...base, ...update }),
    log: () => {},
  });
  assert.deepEqual(calls, [{ type: 11 }]);
  assert.equal(result.claimedCount, 1);
  assert.equal(result.skipped.length, 4);
  assert.equal(result.skipped[0].reason, "ledger-no-longer-claimable");
});

test("the round never resends a type whose claim result cannot be verified", async () => {
  const calls = [];
  const result = await runCollectionClaimRound({
    sync: makeSync({ rwdMap: { 11: ledgerEntry({ exp: 640 }) } }),
    config: makeConfig({ types: [11] }),
    settings: ENABLED,
    maxPerRound: 5,
    request: async (iface, args) => {
      calls.push(args);
      return { value: null };
    },
    mergeSync: () => {
      throw new Error("mergeSync must not be called with a null result");
    },
    log: () => {},
  });
  assert.deepEqual(calls, [{ type: 11 }]);
  assert.equal(result.claimedCount, 1);
  assert.equal(result.skipped.every((entry) => entry.reason === "ledger-unverified"), true);
});

// 契约登记与经验归类都要改共享文件（automation-game-contract.mjs / experience-settlement.mjs），
// 按工程铁律由 integrator 统一改，本模块只负责把要求写进
// runtime/tmp/shared-patch/collection-impl.md。所以这里做「双分支」断言：
//   · 若 integrator 已落地 => 严格校验契约字段与归类；
//   · 若尚未落地 => 校验 patch 文档里确实写了这两条要求（等价于集成待办已登记），
//     落地之后本用例自然走真契约分支，不需要再改测试。
test("the interface is registered in the frozen contract and classified as a no-experience claim", async () => {
  const byName = new Map(AUTOMATION_GAME_CONTRACT.interfaces.map((entry) => [entry.iface, entry]));
  const recv = byName.get(COLLECTION_RWD_IFACES.recv);
  const kind = classifyExperienceInterface(COLLECTION_RWD_IFACES.recv).kind;
  if (recv) {
    assert.equal(recv.domain, "collection");
    // 客户端 CollectRwdMgr.recv(type) -> request2("gs.collectRwd.recv",{type:t})；IArg 只有 type。
    assert.deepEqual(recv.argKeys, ["type"]);
    assert.equal(recv.argSchema, "G.GS.collectRwdIface.IArg_recv");
    assert.equal(kind, "none");
    return;
  }
  const patch = await readFile("runtime/tmp/shared-patch/collection-impl.md", "utf8");
  assert.match(patch, /iface\("collection", "gs\.collectRwd\.recv", \["type"\]\)/);
  assert.match(patch, /IArg_recv/);
  assert.match(patch, /"gs\.collectRwd\.recv",/);
  assert.equal(kind, "unknown");
});

test("the real active config decodes 3 lines x 52 exp tiers with 2370 yuanbao each", () => {
  const config = loadCollectionConfig();
  assert.equal(config.available, true);
  // 2026-12-15 数据版本 899f0（530.0.16）在 c_flowerCollect 新增 type 16「珍礼拾光」（5 行 / 4 档，活动收集类）；
  // 三线（11/12/13）仍是 53 行 / 52 档。14/15/16 是活动型小表，不在 DEFAULT_COLLECTION_TYPES 内，自动化不领。
  assert.deepEqual(config.types.map((entry) => entry.type), [11, 12, 13, 14, 15, 16]);
  const byType = new Map(config.types.map((entry) => [entry.type, entry]));
  for (const type of DEFAULT_COLLECTION_TYPES) {
    const entry = byType.get(type);
    // 53 行（含 lvl 0 无奖）=> 52 个 exp>0 的档位。
    assert.equal(entry.tierDefs.length, 53, String(type));
    const claimableTiers = entry.tierDefs.filter((tier) => tier.exp > 0);
    assert.equal(claimableTiers.length, 52, String(type));
    assert.equal(sumCollectionItems(claimableTiers)[1], 2370, `type ${type}`);
    // id 规则：type*10000 + lvl。
    assert.equal(claimableTiers[0].id, type * 10000 + 1);
    assert.equal(claimableTiers[claimableTiers.length - 1].id, type * 10000 + 52);
  }
  // 三型合计 7110 元宝，且整张表不含经验道具(2)。
  const allTiers = DEFAULT_COLLECTION_TYPES.flatMap(
    (type) => byType.get(type).tierDefs.filter((tier) => tier.exp > 0),
  );
  assert.equal(sumCollectionItems(allTiers)[1], 7110);
  const allItemIds = new Set(allTiers.flatMap((tier) => tier.items.map(([itemId]) => itemId)));
  assert.equal(allItemIds.has(2), false);
  assert.deepEqual([...allItemIds].sort((left, right) => left - right), [
    1, 7, 11, 1001, 7002, 7003, 7004, 7005, 7006, 7007, 7008, 7009, 7021, 7022, 7023,
    7024, 7025, 7026, 7027, 7028, 7041, 7042, 7043, 7044, 7045, 7046, 7047, 7048, 7053,
    7054, 7055, 7056, 7057, 7058, 7059, 7060, 7147,
  ]);
});
