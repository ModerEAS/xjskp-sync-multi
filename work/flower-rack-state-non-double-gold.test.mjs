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

test("summarizeFlowerRackStatus collects every mature rack gold while double gold is off", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = makeNonDoubleGoldSync({ rackMap: matureRackMap(nowMs, 6) });

  const status = summarizeFlowerRackStatus(sync, { nowMs, flowerArtConfig: { arts: {} } });

  // 金币已经卖出，收取与倍率无关：非双倍期也必须逐件收取（修前 receivedCount = 0，整批丢掉）
  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.doubleGoldGate.active, false);
  assert.equal(status.collectableCount, 6);
  assert.equal(status.receivedCount, 6);
  assert.equal(status.actionCount, 6);
  assert.deepEqual(status.actions.map((action) => action.type), Array(6).fill("recvSellMoney"));
  assert.deepEqual(status.actions.map((action) => action.args.rackId), [1, 2, 3, 4, 5, 6]);
  assert.equal(status.actions[0].iface, FLOWER_RACK_IFACES.recvSellMoney);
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

  // 逐件判定：不可收的 5/6 号只影响它们自己，1~4 号照常各出一条收取动作（修前整批为 0 条）
  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.collectableCount, 4);
  assert.equal(status.receivedCount, 4);
  assert.deepEqual(
    status.actions.filter((action) => action.type === "recvSellMoney").map((action) => action.args.rackId),
    [1, 2, 3, 4],
  );
});

test("summarizeFlowerRackStatus shelves the configured art at current gold rate while double gold is off", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = makeNonDoubleGoldSync({
    targetArtCount: 72,
    rackMap: matureRackMap(nowMs, 6),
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

  // 上架不花金币，只是让花艺开始 240s/件售卖；等双倍 = 永远等不到（share 11 默认关）→ 不阻塞
  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.targetArt.salePrice, 872);
  assert.equal(status.receivedCount, 6);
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
      flowerRackMap: matureRackMap(nowMs, 6),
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
  // 制作只消耗花材/花瓶，与金币倍率无关；非双倍期也必须补齐（修前制作+上架都是 0 条）
  assert.deepEqual(status.actions.map((action) => action.type), [
    "recvSellMoney",
    "recvSellMoney",
    "recvSellMoney",
    "recvSellMoney",
    "recvSellMoney",
    "recvSellMoney",
    "makeFlowerArt",
    "sell",
  ]);
  assert.deepEqual(status.actions[6].args, {
    vaseId: 3001,
    flowersIds: [23001, 23002, 23003],
    num: 12,
  });
  assert.equal(status.actions[7].iface, FLOWER_RACK_IFACES.sellOneKey);
});


test("summarizeFlowerRackStatus collects at 2x while the ad-free card is active even without double gold", () => {
  // 客户端 getGldAdd() = isAdCard() || videoDoubleCtrl.isExist()；
  // isAdCard() = rchgCardMgr.isValid(6)，isValid = data.isMain || invalidTime > now（game.js @8291133 / @8240710）。
  // 免广告卡有效 = 永久 2 倍金币（不需要看视频、不需要 share 11）⇒ 这类账号「等双倍」毫无意义。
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
  assert.equal(status.collectGoldMultiplier, 2);
  assert.equal(status.receivedCount, 2);
  assert.deepEqual(
    status.actions.filter((action) => action.type === "recvSellMoney").map((action) => action.goldMultiplier),
    [2, 2],
  );
  assert.match(status.reasonText, /免广告卡生效中，收取按 2 倍结算/);
});

test("summarizeFlowerRackStatus collects at 1x and never waits when double gold is unavailable", () => {
  // 「拿不到双倍就 1 倍收，绝不留着挂在格子上」：
  // 客户端唯一上架入口 _fillSellData 只收 getRackState()==0 的花架（game.js @2054153），
  // 待收金币的格子不能上架 ⇒ 挂着等 = 停产（每格 12 件 × 240s = 48min 一批）。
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
  // 关键：拿不到 2 倍也必须立刻收，不允许出现「等待/延迟收取」
  assert.equal(status.collectableCount, 3);
  assert.equal(status.receivedCount, 3);
  assert.deepEqual(
    status.actions.filter((action) => action.type === "recvSellMoney").map((action) => action.goldMultiplier),
    [1, 1, 1],
  );
  // 断言只锁定「可验证事实」：未开启双倍 → 1 倍收取；收得到就逐件收。
  // 不断言「挂着等双倍一定亏」这类推算性结论（售出模型已验证为定额 48min，但措辞不应写进断言）。
  assert.match(status.reasonText, /双倍金币未开启，按 1 倍收取/);
  assert.doesNotMatch(status.reasonText, /绝不为等双倍/);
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
