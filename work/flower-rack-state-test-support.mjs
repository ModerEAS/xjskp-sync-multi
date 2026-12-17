// 花架状态测试共用的 sync / 花架夹具构造。
export const EXPECTED_DEFAULT_RACK_ART_ID = 301722;

export function makeSync({
  nowMs = Date.parse("2026-06-16T02:00:00.000Z"),
  doubleGoldRemainingMs = 10 * 60 * 1000,
  targetArtCount = 72,
  rackMap = {},
} = {}) {
  return {
    videoDouble: {
      eTime: new Date(nowMs + doubleGoldRemainingMs).toISOString(),
    },
    $usrTot: {
      data: {
        bag: {
          [EXPECTED_DEFAULT_RACK_ART_ID]: targetArtCount,
        },
      },
    },
    flowerRackTot: {
      flowerRackMap: rackMap,
    },
  };
}

export function matureRackMap(nowMs, count = 6) {
  const start = new Date(nowMs - (12 * 240 + 60) * 1000).toISOString();
  return Object.fromEntries(Array.from({ length: count }, (_, idx) => {
    const rackId = idx + 1;
    return [rackId, {
      rackId,
      iid: 300101,
      num: 12,
      sellStartTime: start,
    }];
  }));
}

export function recommendationFixture() {
  const flowerArtConfig = {
    arts: {
      301000: { id: 301000, vaseId: 5001, flowerIds: [23099], sPrice: [11, 1000] },
      301001: { id: 301001, vaseId: 5001, flowerIds: [23001], sPrice: [2, 999] },
      301002: { id: 301002, vaseId: 5001, flowerIds: [23001, 23003], sPrice: [11, 700] },
      301003: { id: 301003, vaseId: 5001, flowerIds: [23003, 23001], sPrice: [11, 700] },
      301004: { id: 301004, vaseId: 5001, flowerIds: [23002, 23004], sPrice: [11, 600] },
      301005: { id: 301005, vaseId: 5001, flowerIds: [23001, 23002], sPrice: [11, 500] },
      301006: { id: 301006, vaseId: 5001, flowerIds: [23001, 23001, 23002], sPrice: [11, 800] },
      301007: { id: 301007, vaseId: 5001, flowerIds: [23002, 23003], sPrice: [11, 400] },
    },
  };
  const itemNameMap = { 5001: "天青瓶" };
  const nameMap = {
    23001: "红玫瑰",
    23002: "黄百合",
    23003: "蓝星花",
    23004: "紫罗兰",
    23099: "未培育花",
  };
  const sync = {
    cultivateTot: {
      cultivateMap: {
        23001: { flowerId: 23001, lvl: 2 },
        23002: { flowerId: 23002, lvl: 3 },
        23003: { flowerId: 23003, lvl: 2 },
        23004: { flowerId: 23004, lvl: 4 },
        23099: { flowerId: 23099, lvl: 1 },
      },
    },
  };
  return { flowerArtConfig, itemNameMap, nameMap, sync };
}

export function makeNonDoubleGoldSync({ targetArtCount = 0, rackMap = {} } = {}) {
  return {
    $usrTot: {
      data: {
        bag: targetArtCount ? { [EXPECTED_DEFAULT_RACK_ART_ID]: targetArtCount } : {},
      },
    },
    flowerRackTot: {
      flowerRackMap: rackMap,
    },
  };
}

export function autoSelectFixture() {
  return {
    flowerArtConfig: {
      arts: {
        // 售价 200/件，花材 23001（gld 100 ⇒ 机会成本 45）⇒ 净 (200-45)×15 = 2325/小时
        301000: { id: 301000, vaseId: 3001, flowerIds: [23001], sPrice: [11, 200] },
        // 售价 100/件，花材 23002（gld 20 ⇒ 成本 9）⇒ 净 (100-9)×15 = 1365/小时
        301001: { id: 301001, vaseId: 3001, flowerIds: [23002], sPrice: [11, 100] },
      },
    },
    flowerLevelConfig: {
      flowerById: new Map([
        ["23001", { id: 23001, gld: 100 }],
        ["23002", { id: 23002, gld: 20 }],
      ]),
      flowerAdvanceSkillById: new Map(),
      videoGoldAddRate: 0,
    },
  };
}

export function autoSelectVaseTot() {
  return {
    vaseMap: {
      3001: { vaseId: 3001 },
      3002: { vaseId: 3002 },
    },
  };
}

export function autoSelectSync({
  nowMs,
  flowerStock = { 23001: 400, 23002: 400 },
  orderMap = {},
  customerOrderMap = {},
  vaseTot = autoSelectVaseTot(),
} = {}) {
  const sync = {
    videoDouble: { eTime: new Date(nowMs + 10 * 60 * 1000).toISOString() },
    // 花瓶在 vaseTot.vaseMap（永久拥有），不在 bag；bag 只放花材/成品等数量。
    $usrTot: { data: { bag: { ...flowerStock } } },
    flowerRackTot: { flowerRackMap: matureRackMap(nowMs, 6) },
  };
  if (vaseTot !== null) sync.vaseTot = vaseTot;
  if (Object.keys(orderMap).length) sync.orderFlowerTot = { orderFlower: { orderMap } };
  if (Object.keys(customerOrderMap).length) {
    sync.orderCustomerTot = { orderCustomer: { orderMap: customerOrderMap } };
  }
  return sync;
}
