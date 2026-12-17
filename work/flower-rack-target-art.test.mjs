import assert from "node:assert/strict";
import test from "node:test";

import {
  FLOWER_RACK_TARGET_ART_AUTO_MIN_GROUPS,
  buildFlowerRackTargetArtCandidates,
  pickDefaultTargetArtId,
} from "./flower-rack-target-art.mjs";
import {
  buildFlowerRackTargetArtCandidatePool,
  resolveFlowerRackVaseOwnership,
} from "./flower-rack-target-art-cycle.mjs";

// 【候选表 / 自动选目标花艺】纯函数测试。
//
// 口径（来源已取证，见 flower-rack-target-art.mjs 头部注释）：
//   1) 售卖是服务端按时间定额售罄：每格 num × $sellTime(=240s) ⇒ 一组 12 件 = 48 分钟；
//   2) 每小时毛收入 = 售价 × 12 × (60/48) = 售价 × 15；
//   3) 花材机会成本 = 「不打花艺、直接把花卖了」能拿到的金币：
//      客户端 PBagSellFlowerDlg._chgPrice = Math.ceil(c_flower.gld × $sellGld/1e4)；
//      $sellGld = 4500 ⇒ 0.45 倍，故每个花材机会成本 = ceil(gld × 0.45)；
//   4) 净每小时 = 每小时毛收入 − 每小时成本（成本不随双倍金币倍率变化）。

function makeFixture() {
  const flowerArtConfig = {
    arts: {
      301000: { id: 301000, vaseId: 5001, flowerIds: [23001], sPrice: [11, 100] },
      301001: { id: 301001, vaseId: 5001, flowerIds: [23001, 23001], sPrice: [11, 200] },
      301002: { id: 301002, vaseId: 5001, flowerIds: [23002], sPrice: [11, 300] },
      301003: { id: 301003, vaseId: 5001, flowerIds: [23099], sPrice: [11, 999] },
      // 非金币币种（元宝 2）：不能上架换金币，必须排除
      301004: { id: 301004, vaseId: 5001, flowerIds: [23001], sPrice: [2, 500] },
      301005: { id: 301005, vaseId: 5001, flowerIds: [23001, 23002], sPrice: [11, 500] },
    },
  };
  const flowerLevelConfig = {
    flowerById: new Map([
      ["23001", { id: 23001, gld: 100 }],
      ["23002", { id: 23002, gld: 20 }],
      // 23099 故意不给 gld：costUnknown 分支
    ]),
    flowerAdvanceSkillById: new Map(),
  };
  return {
    flowerArtConfig,
    flowerLevelConfig,
    sellGldRate: 0.45,
    inventory: { 23001: 400, 23002: 40, 23099: 0 },
    // 花瓶在同步数据顶层 vaseTot.vaseMap（永久拥有），不在 bag。
    sync: { vaseTot: { vaseMap: { 5001: { vaseId: 5001 } } } },
    itemNameMap: { 5001: "天青瓶" },
    nameMap: { 23001: "红玫瑰", 23002: "黄百合" },
  };
}

function build(options = {}) {
  const fixture = makeFixture();
  return buildFlowerRackTargetArtCandidates({
    ...fixture,
    ...options,
  });
}

function byArtId(rows, artId) {
  return rows.find((row) => row.artId === artId);
}

test("candidate table computes exact per-item cost, hourly net gold and sustainable groups", () => {
  const rows = build();

  // 排除规则：非金币币种、缺配方的候选不进入候选表
  assert.deepEqual(
    rows.map((row) => row.artId).sort(),
    [301000, 301001, 301002, 301003, 301005],
  );

  const plain = byArtId(rows, 301000);
  // 售价 100，花材 23001 每个机会成本 ceil(100 × 0.45) = 45
  assert.equal(plain.salePrice, 100);
  assert.equal(plain.costPerArt, 45);
  assert.equal(plain.costUnknown, false);
  // 每小时：(100 − 45) × 12 × (60/48) = 55 × 15 = 825
  assert.equal(plain.grossGoldPerHour, 1500);
  assert.equal(plain.costFloatGoldPerHour, 675);
  assert.equal(plain.netGoldPerHour, 825);
  assert.equal(plain.groupSize, 12);
  assert.equal(plain.cycleMinutes, 48);
  assert.equal(plain.perItemGoldPerBatch, 1200);

  // 配方重复花材 ⇒ 消耗 2 个、成本翻倍
  const doubled = byArtId(rows, 301001);
  assert.equal(doubled.costPerArt, 90);
  assert.equal(doubled.netGoldPerHour, (200 - 90) * 15);
  assert.deepEqual(doubled.flowers, [
    { flowerId: 23001, need: 2, stock: 400, sellValue: 45 },
  ]);

  // 库存可持续组数 = floor(可制作件数 / 12)
  assert.equal(plain.craftableCount, 400);
  assert.equal(plain.sustainableGroups, 33);
  assert.equal(doubled.craftableCount, 200);
  assert.equal(doubled.sustainableGroups, 16);
  assert.equal(byArtId(rows, 301002).sustainableGroups, 3);
  // 库存一件都做不出：仍进候选表（供报告），但 sustainableGroups = 0
  assert.equal(byArtId(rows, 301003).sustainableGroups, 0);
});

test("candidate table reads the flower direct-sale rate from config instead of hard-coding it", () => {
  // 客户端 PBagSellFlowerDlg._chgPrice = ceil(c_flower.gld × c_flower.$sellGld/1e4)；
  // 实测 $sellGld = 4500 ⇒ 0.45。配置里取不到时才回落到模块默认值，绝不写死。
  const fixture = makeFixture();
  // fixture 自带 sellGldRate，这里显式去掉，验证「只看配置里的 $sellGld」这条路径。
  const { sellGldRate: _ignored, ...withoutRate } = fixture;
  const rows = buildFlowerRackTargetArtCandidates({
    ...withoutRate,
    sellGld: 4500,
  });
  const plain = byArtId(rows, 301000);
  assert.equal(plain.costPerArt, Math.ceil(100 * 0.45));

  const doubledRate = buildFlowerRackTargetArtCandidates({
    ...withoutRate,
    sellGld: 9000,
  });
  assert.equal(byArtId(doubledRate, 301000).costPerArt, Math.ceil(100 * 0.9));
  // 倍率变了，净收益跟着变（售价 100、成本 90 ⇒ (100−90)×15 = 150/小时）
  assert.equal(byArtId(doubledRate, 301000).netGoldPerHour, (100 - 90) * 15);
});

test("candidate table marks unknown cost instead of subtracting a guessed cost", () => {
  const rows = build();
  const unknown = byArtId(rows, 301003);

  assert.equal(unknown.costUnknown, true);
  assert.equal(unknown.costPerArt, null);
  assert.equal(unknown.costFloatGoldPerHour, null);
  assert.equal(unknown.netGoldPerHour, null);
  assert.equal(unknown.grossGoldPerHour, 999 * 15);
});

test("pickDefaultTargetArtId prefers the highest net gold art whose stock supports at least three groups", () => {
  const fixture = makeFixture();
  const candidates = build();

  const picked = pickDefaultTargetArtId(candidates, fixture.inventory, {});

  // 301005：售价 500、成本 54、净 6690/小时，库存够 3 组 ⇒ 最高净收益
  assert.equal(picked.artId, 301005);
  assert.equal(picked.targetArtSource, "auto");
  assert.equal(picked.netGoldPerHour, (500 - 54) * 15);
  assert.equal(picked.sustainableGroups, 3);
  assert.equal(picked.matchedRule, "sustainable");
  assert.equal(
    picked.alternatives[0].artId,
    301002,
    "次选应是净收益第二高的候选",
  );
  assert.match(picked.reason, /库存够/);
});

test("pickDefaultTargetArtId falls back to the best single-group art when no stock supports three groups", () => {
  const fixture = makeFixture();
  // 库存：301000 做 1 组、301001 做 0 组、301002 做 2 组、301005 做 1 组 —— 没有候选够 3 组
  const inventory = { 23001: 15, 23002: 30, 23099: 0 };
  const candidates = build({ inventory });

  const picked = pickDefaultTargetArtId(candidates, inventory, {});

  // 第二优先 = 「能做出 ≥1 组里净收益最高」：301005 净 6690/小时 > 301002 净 4365/小时
  assert.equal(picked.artId, 301005);
  assert.equal(picked.matchedRule, "best-effort");
  assert.equal(picked.sustainableGroups, 1);
  assert.equal(picked.netGoldPerHour, (500 - 54) * 15);
  assert.match(picked.reason, /不足\s*3\s*组/);
});

test("pickDefaultTargetArtId returns null when no candidate can complete a single group", () => {
  const inventory = { 23001: 5, 23002: 3, 23099: 0 };
  const candidates = build({ inventory });

  const picked = pickDefaultTargetArtId(candidates, inventory, {});

  assert.equal(picked.artId, null);
  assert.equal(picked.netGoldPerHour, null);
  assert.equal(picked.sustainableGroups, 0);
  assert.equal(picked.targetArtSource, "none");
  assert.equal(picked.matchedRule, "none");
  assert.match(picked.reason, /一件都做不出|凑不满一组/);
  assert.deepEqual(picked.alternatives, []);
});

test("pickDefaultTargetArtId refuses to craft at a loss", () => {
  const fixture = makeFixture();
  // 售价 100 的花艺，成本 45/件 ⇒ 赚；把售价压到 30 就变成亏钱制作
  const arts = structuredClone(fixture.flowerArtConfig.arts);
  arts[301000] = { ...arts[301000], sPrice: [11, 30] };
  arts[301001] = { ...arts[301001], sPrice: [11, 30] };
  arts[301002] = { ...arts[301002], sPrice: [11, 30] };
  arts[301005] = { ...arts[301005], sPrice: [11, 30] };
  const candidates = build({ flowerArtConfig: { arts } });

  const picked = pickDefaultTargetArtId(candidates, fixture.inventory, {});

  // 30 − 45 < 0 / 30 − 9 > 0 ⇒ 只有 301002/301005 有正收益？检查全部为负的情况
  const negative = build({
    flowerArtConfig: {
      arts: {
        301100: { id: 301100, vaseId: 5001, flowerIds: [23001, 23001], sPrice: [11, 30] },
      },
    },
  });
  const loss = pickDefaultTargetArtId(negative, fixture.inventory, {});
  assert.equal(loss.artId, null);
  assert.equal(loss.matchedRule, "none");
  assert.match(loss.reason, /亏本/);
});

test("pickDefaultTargetArtId steps down to the runner-up when the best art starves live orders", () => {
  const fixture = makeFixture();
  const candidates = build();
  // 未完成订单还差 390 个红玫瑰，库存 400 ⇒ 做完 1 组(12 个)只剩 388 < 390，会把订单饿死
  const inventory = { 23001: 400, 23002: 40, 23099: 0 };
  const orderPressure = { 23001: 390 };

  const picked = pickDefaultTargetArtId(candidates, inventory, { orderPressure });

  assert.equal(picked.artId, 301002, "301005 用红玫瑰+黄百合，被判严重冲突后退到 301002");
  assert.equal(picked.matchedRule, "sustainable");
  assert.equal(picked.conflictedArtIds.includes(301005), true);
  assert.match(picked.reason, /订单/);
});

test("pickDefaultTargetArtId discounts but keeps the best art under mild order pressure", () => {
  const fixture = makeFixture();
  const candidates = build();
  // 订单只要 100 个红玫瑰，库存 400：够订单 + 一组(12)，不算饿死订单
  const inventory = { 23001: 400, 23002: 40, 23099: 0 };
  const orderPressure = { 23001: 100 };

  const picked = pickDefaultTargetArtId(candidates, inventory, {
    orderPressure,
    orderConflictLimit: 0.6,
  });

  assert.equal(picked.artId, 301005);
  // 订单只要 100/库存 400 ⇒ 占用 25%，不足以饿死订单（400−12 ≥ 100）⇒ 不淘汰；
  // 净收益按折扣 1 − 0.5×25% = 0.875 打折：6690 × 0.875 = 5853.75 → 5854
  assert.equal(picked.conflictedArtIds.includes(301005), false);
  assert.equal(picked.orderPressure, 0.25);
  assert.equal(picked.netGoldPerHour, 5854);
  assert.equal(picked.netGoldPerHourRaw, (500 - 54) * 15);
});

test("pickDefaultTargetArtId honors an explicit user selection and never overrides it", () => {
  const fixture = makeFixture();
  const candidates = build();

  const picked = pickDefaultTargetArtId(candidates, fixture.inventory, { configuredArtId: 301000 });

  assert.equal(picked.artId, 301000);
  assert.equal(picked.targetArtSource, "profile");
  assert.equal(picked.matchedRule, "profile");
  assert.equal(picked.netGoldPerHour, 825);
});

test("pickDefaultTargetArtId respects minSustainableGroups and disabled auto selection", () => {
  const fixture = makeFixture();
  const candidates = build();

  const picked = pickDefaultTargetArtId(candidates, fixture.inventory, { minSustainableGroups: 20 });
  // 门槛拉到 20 组后，只有 301000（33 组）够格；301001 只有 16 组被挡掉
  assert.equal(picked.artId, 301000);
  assert.equal(picked.matchedRule, "sustainable");
  assert.equal(FLOWER_RACK_TARGET_ART_AUTO_MIN_GROUPS, 3);

  const disabled = pickDefaultTargetArtId(candidates, fixture.inventory, { autoSelect: false });
  assert.equal(disabled.artId, null);
  assert.equal(disabled.targetArtSource, "none");
  assert.equal(disabled.matchedRule, "disabled");
});


test("resolveFlowerRackVaseOwnership normalizes object, Map, array, and case-insensitive sync shapes", () => {
  const fromObject = resolveFlowerRackVaseOwnership({
    sync: { vaseTot: { vaseMap: { "3001": { vaseId: 3001 }, 3002: { vaseId: 3002 } } } },
  });
  assert.equal(fromObject.known, true);
  assert.deepEqual(fromObject.ownedVaseIdList, [3001, 3002]);
  assert.equal(fromObject.ownedVaseIds.has(3002), true);

  const fromMap = resolveFlowerRackVaseOwnership({
    sync: { vaseTot: { vaseMap: new Map([["3003", { vaseId: 3003 }], [3004, { VaseId: 3004 }]]) } },
  });
  assert.deepEqual(fromMap.ownedVaseIdList, [3003, 3004]);

  const fromArray = resolveFlowerRackVaseOwnership({
    sync: { vaseTot: { vaseMap: [{ vaseId: 3005 }, { id: 3006 }, 3007] } },
  });
  assert.deepEqual(fromArray.ownedVaseIdList, [3005, 3006, 3007]);

  const fromCaseInsensitive = resolveFlowerRackVaseOwnership({
    sync: { VaseTot: { VaseMap: { "3008": { VASEID: 3008 } } } },
  });
  assert.equal(fromCaseInsensitive.known, true);
  assert.deepEqual(fromCaseInsensitive.ownedVaseIdList, [3008]);

  const fromOwnedIds = resolveFlowerRackVaseOwnership({ ownedVaseIds: new Set([3010]) });
  assert.deepEqual(fromOwnedIds.ownedVaseIdList, [3010]);

  // 明确标记未拥有 / 空值的不算拥有；只有存在且无否定标记的记录才算拥有。
  const filtered = resolveFlowerRackVaseOwnership({
    sync: {
      vaseTot: {
        vaseMap: {
          3011: null,
          3012: false,
          3013: { vaseId: 3013, owned: false },
          3014: { vaseId: 3014 },
        },
      },
    },
  });
  assert.deepEqual(filtered.ownedVaseIdList, [3014]);
});

test("resolveFlowerRackVaseOwnership fails closed when vaseTot or vaseMap is missing", () => {
  for (const sync of [{}, { $usrTot: { data: { bag: {} } } }, { vaseTot: {} }, { vaseTot: { vaseMap: null } }]) {
    const ownership = resolveFlowerRackVaseOwnership({ sync });
    assert.equal(ownership.known, false);
    assert.deepEqual(ownership.ownedVaseIdList, []);
  }
  const empty = resolveFlowerRackVaseOwnership({ sync: { vaseTot: { vaseMap: {} } } });
  assert.equal(empty.known, true);
  assert.deepEqual(empty.ownedVaseIdList, []);
});

test("candidate pool excludes unowned-vase recipes and reports excluded reasons and availability", () => {
  const fixture = makeFixture();
  const pool = buildFlowerRackTargetArtCandidatePool({
    ...fixture,
    flowerArtConfig: {
      arts: {
        301000: { ...fixture.flowerArtConfig.arts[301000], vaseId: 3008 },
        301001: { ...fixture.flowerArtConfig.arts[301001], vaseId: 5001 },
      },
    },
  });

  assert.deepEqual(pool.candidates.map((row) => row.artId), [301001]);
  assert.equal(pool.candidates[0].vaseOwned, true);
  assert.equal(pool.candidates[0].vaseOwnershipKnown, true);
  assert.deepEqual(pool.excludedReasons, [{
    artId: 301000,
    vaseId: 3008,
    code: "vase-not-owned",
    reason: "配方所需花瓶 3008 未拥有（vaseTot.vaseMap 无记录）",
    sustainableGroups: 33,
  }]);
  assert.equal(pool.availability.vaseOwnershipKnown, true);
  assert.equal(pool.availability.excludedByVaseCount, 1);
  assert.equal(pool.availability.craftableExcludedByVaseCount, 1);
  assert.deepEqual(pool.availability.missingVaseIds, [3008]);
});

test("candidate table and pickDefaultTargetArtId fail closed when vase ownership cannot be confirmed", () => {
  const fixture = makeFixture();
  assert.deepEqual(
    buildFlowerRackTargetArtCandidates({ ...fixture, sync: {} }),
    [],
  );
  assert.deepEqual(
    buildFlowerRackTargetArtCandidates({ ...fixture, sync: { vaseTot: { vaseMap: {} } } }),
    [],
  );

  const picked = pickDefaultTargetArtId(
    [{
      artId: 301000,
      vaseId: 3008,
      salePrice: 100,
      costPerArt: 45,
      costUnknown: false,
      grossGoldPerHour: 1500,
      netGoldPerHour: 825,
      flowers: [{ flowerId: 23001, need: 1, stock: 400, sellValue: 45 }],
      craftableCount: 400,
      sustainableGroups: 33,
    }],
    fixture.inventory,
    {},
  );

  assert.equal(picked.artId, null);
  assert.equal(picked.matchedRule, "none");
  assert.match(picked.reason, /花瓶/);
  assert.equal(picked.availability?.vaseOwnershipKnown, false);
  assert.equal(picked.excludedReasons?.[0]?.code, "vase-ownership-unknown");
});
