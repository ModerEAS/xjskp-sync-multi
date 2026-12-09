// 客户订单生成与时间权威测试共用的夹具与 sync 构造。
import { FLOWER_CURRENCY_ITEM_ID } from "./order-state.mjs";
import { createTimeAuthority } from "./time-authority.mjs";
import {
  refreshCustomerOrders,
} from "./inspect-garden-dryrun.mjs?time-authority-order-actions";

export const SERVER_NOW = Date.parse("2026-08-22T15:50:30.000Z");
export const LOCAL_SLOW = SERVER_NOW - 60_000;
export const LOCAL_FAST = SERVER_NOW + 60_000;

export function acceptedAuthority(localNowMs, serverNowMs = SERVER_NOW, maxAgeMs = 300_000) {
  const authority = createTimeAuthority({
    maxAgeMs,
    nowFn: () => localNowMs,
  });
  authority.beginHeartbeat(localNowMs - 400);
  authority.recordHeartbeat({
    serverMs: serverNowMs - 200,
    responseAtMs: localNowMs,
  });
  return authority.getState();
}

export function withEnvironment(name, value, callback) {
  const previous = process.env[name];
  if (value == null) delete process.env[name];
  else process.env[name] = value;
  return Promise.resolve()
    .then(callback)
    .finally(() => {
      if (previous == null) delete process.env[name];
      else process.env[name] = previous;
    });
}

export function customerArt(id, reward) {
  return {
    id,
    vaseId: 3061,
    flowerIds: [23001],
    cPrice: [[FLOWER_CURRENCY_ITEM_ID, reward]],
  };
}

export const T3_CUSTOMER_NPC_CONFIG = {
  sourcePath: "fixture:c_orderCustomerNpc",
  npcIds: [8, 9],
  npcs: {
    8: { id: 8, maintaskId: 0 },
    9: { id: 9, maintaskId: 0 },
  },
  npcMaxDay: 350,
};

export const T3_FLOWER_ART_CONFIG = {
  sourcePath: "fixture:c_flowerArt",
  customerMax: 3,
  arts: {},
};

export function customerGenerationSync({ nowMs = SERVER_NOW, unverifiedGuestNpcIds, existingOrderNpcIds = [], dailyCount = 0 } = {}) {
  const orderCustomer = {
    nextGenTime: new Date(nowMs - 2_000).toISOString(),
    orderMap: Object.fromEntries(existingOrderNpcIds.map((npcId) => [npcId, { artId: 300101, num: 1 }])),
  };
    if (unverifiedGuestNpcIds !== undefined) {
      orderCustomer.guestNpcIds = unverifiedGuestNpcIds;
      orderCustomer.visitNpcIds = unverifiedGuestNpcIds;
      orderCustomer.visitorNpcIds = unverifiedGuestNpcIds;
      orderCustomer.guestNpcIdList = unverifiedGuestNpcIds;
    }
  return {
    // rTime = 官方「当日计数」面板里带的刷新时间。缺了它，getUsrCountInfo（work/order-shared.mjs）
    // 判不出「这个 tdyCnt 是不是今天的」⇒ countKnown=false ⇒ 顾客订单每日上限闸门直接拦下
    // （daily-generation-state-unknown），下面所有「应该发请求」的用例都会卡在闸门前面。
    $usrTot: {
      cntMap: {
        107: {
          type: 107,
          tdyCnt: dailyCount,
          rTime: new Date(nowMs - 60_000).toISOString(),
        },
      },
    },
    orderCustomerTot: { orderCustomer },
  };
}

export async function runCustomerGenerationFixture(sync, options = {}) {
  const calls = [];
  const ws = {
    async request(iface, args) {
      calls.push({ iface, args });
      return {
        v: {
          orderCustomerTot: {
            orderCustomer: {
              nextGenTime: new Date(SERVER_NOW + 30_000).toISOString(),
              orderMap: sync.orderCustomerTot.orderCustomer.orderMap,
            },
          },
        },
      };
    },
  };
  const result = await refreshCustomerOrders(ws, "token", sync, "t3CustomerGeneration", {
    nowMs: SERVER_NOW,
    timeAuthorityNowFn: () => SERVER_NOW,
    flowerNames: {},
    orderCustomerNpcConfig: T3_CUSTOMER_NPC_CONFIG,
    flowerArtConfig: T3_FLOWER_ART_CONFIG,
    returnGenerationResult: true,
    ...options,
  });
  return { calls, result };
}
