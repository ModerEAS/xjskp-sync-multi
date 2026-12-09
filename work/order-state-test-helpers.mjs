// work/order-state-test-helpers.mjs — order-state 测试拆分后的共用夹具
// 原样搬自 work/order-state.test.mjs（NOW / customerArt / historicalCustomerOrderHistory / syncAtResidentTotal）。

import { FLOWER_CURRENCY_ITEM_ID } from "./order-state.mjs";

export const NOW = Date.parse("2026-06-16T02:00:00.000Z");

export function customerArt(id, currencyAmount, overrides = {}) {
  return {
    id,
    vaseId: 3061,
    flowerIds: [],
    cPrice: [[FLOWER_CURRENCY_ITEM_ID, currencyAmount]],
    ...overrides,
  };
}

export function historicalCustomerOrderHistory(accountId, historicalMaxReward = null) {
  return {
    available: true,
    accountId,
    minimumReward: 3,
    historicalMaxReward,
    threshold: Math.max(3, historicalMaxReward ?? 3),
    recordStatus: historicalMaxReward == null ? "missing-account" : "recorded",
    sourceStatus: "loaded",
    historyPath: "fixture:customer-order-history",
  };
}

export function syncAtResidentTotal(total, doubleGoldRemainingMs = null) {
  const sync = {
    $usrTot: {
      data: { bag: { 23001: 99 } },
      cntMap: {
        105: { type: 105, tdyCnt: total - 7, rTime: "2026-06-16T01:00:00.000Z" },
        109: { type: 109, tdyCnt: 4, rTime: "2026-06-16T01:00:00.000Z" },
        116: { type: 116, tdyCnt: 5, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { flowers: [[23001, 3]], finishCnt: 9, isVideo: 0, cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
        orderDecorate: { flowers: [[23001, 3]], finishCnt: 7, isVideo: 0, cTime: "2026-06-16T01:00:00.000Z", cdTime: "2026-06-16T01:00:00.000Z" },
      },
    },
  };
  if (doubleGoldRemainingMs != null) {
    sync.videoDouble = {
      eTime: new Date(NOW + doubleGoldRemainingMs).toISOString(),
    };
  }
  return sync;
}
