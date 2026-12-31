import assert from "node:assert/strict";
import test from "node:test";

import {
  FLOWER_RACK_IFACES,
  summarizeFlowerRackStatus,
} from "./flower-rack-state.mjs";
import {
  EXPECTED_DEFAULT_RACK_ART_ID,
  makeNonDoubleGoldSync,
  matureRackMap,
} from "./flower-rack-state-test-support.mjs";

test("summarizeFlowerRackStatus blocks every mature rack collect while double gold is off", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = makeNonDoubleGoldSync({ rackMap: matureRackMap(nowMs, 6) });

  const status = summarizeFlowerRackStatus(sync, { nowMs, flowerArtConfig: { arts: {} } });

  // r128：金币在 recv 时按当时倍率结算；无 buff 时虽然 6 架都可收，但一条 recvSellMoney 都不生成。
  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.doubleGoldGate.active, false);
  assert.equal(status.collectableCount, 6);
  assert.equal(status.blockedCollectableCount, 6);
  assert.equal(status.receivedCount, 0);
  assert.equal(status.actionCount, 0);
  assert.deepEqual(status.actions, []);
  assert.match(status.reasonText, /双倍金币未开启/);
});

test("summarizeFlowerRackStatus collects healthy racks one by one when other racks are unusable", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const rackMap = {
    ...matureRackMap(nowMs, 4),
    // 5 号仍在售卖（不可收），6 号是空位（无 iid/sellStartTime，不可收）
    5: { rackId: 5, iid: 300101, num: 12, sellStartTime: new Date(nowMs - 5 * 60 * 1000).toISOString() },
    6: { rackId: 6 },
  };
  const sync = makeNonDoubleGoldSync({ rackMap });

  const status = summarizeFlowerRackStatus(sync, { nowMs, flowerArtConfig: { arts: {} } });

  // 无 buff：1~4 号逐件识别为可收但全被门挡住；仍不能把它们当空位。
  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.collectableCount, 4);
  assert.equal(status.blockedCollectableCount, 4);
  assert.equal(status.receivedCount, 0);
  assert.deepEqual(
    status.actions.filter((action) => action.type === "recvSellMoney").map((action) => action.args.rackId),
    [],
  );
  // 有有效 buff 时仍逐架收取、不因个别不可收架丢掉其它架。
  const buffed = summarizeFlowerRackStatus({
    ...sync,
    videoDouble: { eTime: new Date(nowMs + 5 * 60 * 1000).toISOString() },
  }, { nowMs, flowerArtConfig: { arts: {} } });
  assert.equal(buffed.doubleGoldGate.ready, true);
  assert.equal(buffed.receivedCount, 4);
  assert.deepEqual(
    buffed.actions.filter((action) => action.type === "recvSellMoney").map((action) => action.args.rackId),
    [1, 2, 3, 4],
  );
});

test("summarizeFlowerRackStatus still shelves into genuinely empty racks while double gold is off", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = makeNonDoubleGoldSync({
    targetArtCount: 72,
    rackMap: Object.fromEntries(Array.from({ length: 6 }, (_, index) => [index + 1, { rackId: index + 1 }])),
  });

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    targetArtId: EXPECTED_DEFAULT_RACK_ART_ID,
    flowerArtConfig: {
      arts: {
        [EXPECTED_DEFAULT_RACK_ART_ID]: {
          id: EXPECTED_DEFAULT_RACK_ART_ID,
          vaseId: 5001,
          flowerIds: [23001],
          sPrice: [11, 872],
        },
      },
    },
  });

  // 上架不产生金币结算，只是让花艺开始 240s/件售卖；等待期间真正空位仍可准备上架。
  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.targetArt.salePrice, 872);
  assert.equal(status.receivedCount, 0);
  assert.equal(status.blockedCollectableCount, 0);
  assert.equal(status.sellPlanCount, 6);
  const sell = status.actions.find((action) => action.type === "sell");
  assert.equal(sell.iface, FLOWER_RACK_IFACES.sellOneKey);
  assert.deepEqual(Object.keys(sell.args.sellMap).map(Number), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(sell.args.sellMap[1], [EXPECTED_DEFAULT_RACK_ART_ID, 12]);
  assert.match(status.reasonText, /双倍金币未开启/);
});

test("summarizeFlowerRackStatus crafts missing art while double gold is off", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = {
    $usrTot: {
      data: {
        bag: {
          300101: 60,
          3001: 12,
          23001: 12,
          23002: 12,
          23003: 12,
        },
      },
    },
    flowerRackTot: {
      flowerRackMap: Object.fromEntries(Array.from({ length: 6 }, (_, index) => [index + 1, { rackId: index + 1 }])),
    },
  };

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    targetArtId: 300101,
    flowerArtConfig: {
      arts: {
        300101: { id: 300101, vaseId: 3001, flowerIds: [23001, 23002, 23003], sPrice: [11, 321] },
      },
    },
  });

  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.targetArt.makeNeededCount, 12);
  assert.equal(status.sellPlanCount, 6);
  // 制作只消耗花材/花瓶，不产生金币结算；等待期间真实空位仍应先制作再上架，不生成任何 recv。
  assert.equal(status.receivedCount, 0);
  assert.equal(status.blockedCollectableCount, 0);
  assert.deepEqual(status.actions.map((action) => action.type), ["makeFlowerArt", "sell"]);
  assert.deepEqual(status.actions[0].args, {
    vaseId: 3001,
    flowersIds: [23001, 23002, 23003],
    num: 12,
  });
  assert.equal(status.actions[1].iface, FLOWER_RACK_IFACES.sellOneKey);
});


test("summarizeFlowerRackStatus does not let the ad-free card bypass the double gold gate", () => {
  // r128：客户端 getGldAdd() = isAdCard() || videoDoubleCtrl.isExist()，免广告卡仍算 2 倍金额；
  // 但用户明确要求做的是「双倍金币」buff，闸门只看 getDoubleGoldStatus，不用免广告卡替代。
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = {
    // 没有任何 videoDouble；只有 rchgTot.cardMap[6] 有效
    rchgTot: { cardMap: { 6: { type: 6, invalidTime: new Date(nowMs + 86_400_000).toISOString() } } },
    $usrTot: { data: { bag: { [EXPECTED_DEFAULT_RACK_ART_ID]: 72 } } },
    flowerRackTot: { flowerRackMap: matureRackMap(nowMs, 2) },
  };

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    targetArtId: EXPECTED_DEFAULT_RACK_ART_ID,
    flowerLevelConfig: { videoGoldAddRate: 1, flowerById: new Map(), flowerAdvanceSkillById: new Map() },
    flowerArtInventory: [],
  });

  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.doubleGoldGate.active, false);
  assert.equal(status.collectGoldMultiplier, 2);
  assert.equal(status.collectableCount, 2);
  assert.equal(status.blockedCollectableCount, 2);
  assert.equal(status.receivedCount, 0);
  assert.deepEqual(status.actions.filter((action) => action.type === "recvSellMoney"), []);
  assert.match(status.reasonText, /双倍金币未开启，等待双倍金币/);
});

test("summarizeFlowerRackStatus waits instead of settling at 1x when double gold is unavailable", () => {
  // r128：用户明确要求做双倍金币，旧「拿不到双倍就 1 倍收，绝不留着挂在格子上」被新需求取代。
  // 待收金币的格子仍不能上架（_fillSellData 只收 getRackState()==0）；等待会占用槽位，但不产生 1 倍入账。
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = {
    rchgTot: { cardMap: {} },
    $usrTot: { data: { bag: { [EXPECTED_DEFAULT_RACK_ART_ID]: 0 } } },
    flowerRackTot: { flowerRackMap: matureRackMap(nowMs, 3) },
  };

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    targetArtId: null,
    flowerLevelConfig: { videoGoldAddRate: 1, flowerById: new Map(), flowerAdvanceSkillById: new Map() },
  });

  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.collectGoldMultiplier, 1);
  // r128 关键：未开启双倍金币时 3 个到期架子全部暂缓收取，不得按 1 倍落袋。
  assert.equal(status.collectableCount, 3);
  assert.equal(status.blockedCollectableCount, 3);
  assert.equal(status.receivedCount, 0);
  assert.deepEqual(status.actions, []);
  assert.match(status.reasonText, /双倍金币未开启，等待双倍金币/);
  assert.doesNotMatch(status.reasonText, /按 1 倍收取/);
});

test("summarizeFlowerRackStatus crafts only enough to fill whole groups and shelves them all", () => {
  // B7 主 case（修前 vs 修后收益数字）：
  //   库存 50 + 可制作 10 = 60 件，6 个空花架，sPrice=[11,872]（872 金币/件）。
  //   修前：要求「库存+可制作 ≥ 72」才肯动 ⇒ 制作 0 件 / 上架 0 组 / 0 金币（6 格全空转）。
  //   修后：制作 min(10, 22)=10 件 → 60 件 → 凑满 5 个整组 → 上架 5 组 = 60 件 = 60 × 872 = 52320 金币。
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = {
    videoDouble: { eTime: new Date(nowMs + 10 * 60 * 1000).toISOString() },
    $usrTot: {
      data: {
        bag: { 300101: 50, 3001: 50, 23001: 40, 23002: 40, 23003: 10 },
      },
    },
    flowerRackTot: {
      flowerRackMap: Object.fromEntries(
        Array.from({ length: 6 }, (_, idx) => [idx + 1, { rackId: idx + 1 }]),
      ),
    },
  };

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    targetArtId: 300101,
    flowerArtConfig: {
      arts: {
        300101: { id: 300101, vaseId: 3001, flowerIds: [23001, 23002, 23003], sPrice: [11, 872] },
      },
    },
  });

  assert.equal(status.targetArt.have, 50);
  assert.equal(status.targetArt.craftableCount, 10);
  assert.equal(status.targetArt.makeNeededCount, 10);
  assert.equal(status.targetArt.availableAfterMake, 60);
  assert.equal(status.targetArt.sellableGroups, 5);
  assert.equal(status.sellPlanCount, 5);
  assert.deepEqual(status.actions.map((action) => action.type), ["makeFlowerArt", "sell"]);
  assert.equal(status.actions[0].args.num, 10);
  assert.equal(status.actions[1].num, 60);
  assert.deepEqual(Object.keys(status.actions[1].args.sellMap).map(Number), [1, 2, 3, 4, 5]);
  assert.equal(status.targetArt.salePrice, 872);
  assert.match(status.reasonText, /计划上架/);
  assert.match(status.reasonText, /先制作10件/);
});

test("summarizeFlowerRackStatus never crafts when the craft cannot complete a single group", () => {
  // 「不做亏本制作」下限：库存 5 + 可制作 3 = 8 件 < 每组 12 件。
  // 此时做 3 件只会把花材/花瓶变成暂时卖不掉的库存，收益仍是 0 ⇒ 保持 0 制作、0 上架。
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = {
    videoDouble: { eTime: new Date(nowMs + 10 * 60 * 1000).toISOString() },
    $usrTot: {
      data: {
        bag: { 300101: 5, 3001: 50, 23001: 3, 23002: 3, 23003: 3 },
      },
    },
    flowerRackTot: {
      flowerRackMap: Object.fromEntries(
        Array.from({ length: 6 }, (_, idx) => [idx + 1, { rackId: idx + 1 }]),
      ),
    },
  };

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    targetArtId: 300101,
    flowerArtConfig: {
      arts: {
        300101: { id: 300101, vaseId: 3001, flowerIds: [23001, 23002, 23003], sPrice: [11, 872] },
      },
    },
  });

  assert.equal(status.targetArt.craftableCount, 3);
  assert.equal(status.targetArt.makeNeededCount, 0);
  assert.equal(status.targetArt.availableAfterMake, 5);
  assert.equal(status.targetArt.sellableGroups, 0);
  assert.equal(status.sellPlanCount, 0);
  assert.deepEqual(status.actions, []);
  assert.match(status.reasonText, /凑不满一组/);
});

// ── 自动选默认目标花艺（flowerRackAutoSelectTargetArt / targetArtSource）─────────────
//
// 背景：默认账号 flowerRackTargetArtId 是 null ⇒ 整条花架链不上架、收益 0。
// 接线后：null + flowerRackAutoSelectTargetArt === true ⇒ 用 pickDefaultTargetArtId 自动选（默认 false，未验证不进生产）；
// 用户显式设置 ⇒ 完全尊重（不覆盖）。targetArtSource 用于状态页区分来源。
