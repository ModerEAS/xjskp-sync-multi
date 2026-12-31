import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

import {
  FLOWER_CURRENCY_ITEM_ID,
  getAutoSubmitCustomerOrderActions,
  getAutoSubmitOrderActions,
  getAutoSubmitPalaceOrderActions,
  summarizeOrderCustomerStatus,
  summarizeOrderFlowerStatus,
  summarizeOrderPalaceStatus,
} from "./order-state.mjs";
import {
  createTimeAuthority,
  getTimeAuthoritySnapshot,
} from "./time-authority.mjs";
import { createCustomerOrderScheduler } from "./customer-order-scheduler.mjs";
import {
  getCustomerOrderGenerationStatus,
  getCustomerOrderNpcPlan,
  getResourceActionNowMs,
  refreshCustomerOrders,
} from "./inspect-garden-dryrun.mjs?time-authority-order-actions";

import {
  LOCAL_FAST,
  LOCAL_SLOW,
  SERVER_NOW,
  T3_CUSTOMER_NPC_CONFIG,
  T3_FLOWER_ART_CONFIG,
  acceptedAuthority,
  customerArt,
  customerGenerationSync,
  runCustomerGenerationFixture,
  withEnvironment,
} from "./time-authority-order-actions-test-support.mjs";

// 本文件多处内联 sync 只写了「当日计数」`107: { type: 107, tdyCnt: 0 }`，缺 rTime。
// 缺 rTime 时 work/order-shared.mjs 的 getUsrCountInfo 判不出「这个 tdyCnt 是不是今天的」
// （countKnown=false）⇒ 顾客订单每日上限闸门直接拦下（daily-generation-state-unknown），
// 于是「应该发 gs.orderCustomer.genOrder」的用例全部卡在闸门前面。
// rTime 取同一个本地日（SERVER_NOW - 60s），与 work/time-authority-order-actions-test-support.mjs
// 的 customerGenerationSync 口径一致；待实机确认的「空当日记录该判 0 还是判未知」记在
// docs/specs/2026-12-09-project-slim-modules/notes.md。
test("trusted corrected time controls customer generation cooldown across a one-minute local skew", async () => {
  const sync = {
    $usrTot: {
      cntMap: {
        107: { type: 107, tdyCnt: 0, rTime: new Date(SERVER_NOW - 60_000).toISOString() },
      },
    },
    orderCustomerTot: {
      orderCustomer: {
        nextGenTime: new Date(SERVER_NOW - 2_000).toISOString(),
        guestNpcIdList: [8],
        orderMap: {},
      },
    },
  };
  const trustedAuthority = acceptedAuthority(LOCAL_SLOW);
  const calls = [];
  const ws = {
    async request(iface, args) {
      calls.push({ iface, args });
      return { v: {} };
    },
  };

  await withEnvironment("CUSTOMER_ORDER_GEN_BEFORE_ACTION", "1", async () => {
    await withEnvironment("CUSTOMER_ORDER_FORCE_GEN", "0", async () => {
      const trustedStatus = getCustomerOrderGenerationStatus(sync, {
        nowMs: LOCAL_SLOW,
        timeAuthority: trustedAuthority,
      });
      assert.equal(trustedStatus.nowMs, SERVER_NOW);
      assert.equal(trustedStatus.cooldownActive, false);

      await refreshCustomerOrders(ws, "token", sync, "trustedCustomerGeneration", {
        nowMs: LOCAL_SLOW,
        timeAuthority: trustedAuthority,
        flowerNames: {},
        orderCustomerNpcConfig: T3_CUSTOMER_NPC_CONFIG,
        flowerArtConfig: T3_FLOWER_ART_CONFIG,
      });
      assert.deepEqual(calls.map((call) => call.iface), ["gs.orderCustomer.genOrder"]);

      calls.length = 0;
      const missingStatus = getCustomerOrderGenerationStatus(sync, { nowMs: LOCAL_SLOW });
      assert.equal(missingStatus.nowMs, LOCAL_SLOW);
      assert.equal(missingStatus.cooldownActive, true);
      await refreshCustomerOrders(ws, "token", sync, "missingCustomerGeneration", {
        nowMs: LOCAL_SLOW,
        flowerNames: {},
      });
      assert.deepEqual(calls, []);

      calls.length = 0;
      const expiredAuthority = acceptedAuthority(LOCAL_SLOW, SERVER_NOW, 30_000);
      const expiredStatus = getCustomerOrderGenerationStatus(sync, {
        nowMs: LOCAL_SLOW + 31_000,
        timeAuthority: expiredAuthority,
      });
      assert.equal(expiredStatus.nowMs, LOCAL_SLOW + 31_000);
      assert.equal(expiredStatus.cooldownActive, true);
      await refreshCustomerOrders(ws, "token", sync, "expiredCustomerGeneration", {
        nowMs: LOCAL_SLOW + 31_000,
        timeAuthority: expiredAuthority,
        flowerNames: {},
      });
      assert.deepEqual(calls, []);
    });
  });
});

test("trusted corrected time controls resident cooldown and palace double-gold submission boundary", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          23001: 10,
          300101: 1,
          300102: 1,
        },
      },
      cntMap: {
        109: { tdyCnt: 120, rTime: new Date(SERVER_NOW).toISOString() },
        116: { tdyCnt: 120, rTime: new Date(SERVER_NOW).toISOString() },
      },
    },
    videoDouble: {
      eTime: new Date(SERVER_NOW + 90_000).toISOString(),
    },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: {
          flowers: [[23001, 1]],
          isVideo: 0,
          // 官方特殊单必带 finishCnt / cTime：summarizeSpecialOrder 走
          // validateResidentOrderAuthority（不允许缺字段），缺任一项就 known:false ⇒ status "invalid"，
          // 本用例要验的「冷却中」就永远看不到。补成真实订单形状，断言一个字没改。
          finishCnt: 0,
          cTime: new Date(SERVER_NOW - 60_000).toISOString(),
          cdTime: new Date(SERVER_NOW + 30_000).toISOString(),
        },
        orderDecorate: {
          flowers: [[23001, 1]],
          isVideo: 0,
          finishCnt: 0,
          cTime: new Date(SERVER_NOW - 60_000).toISOString(),
          cdTime: new Date(SERVER_NOW + 30_000).toISOString(),
        },
        orderMap: {
          1: {
            boxId: 1,
            flowers: [[23001, 1]],
            isVideo: 0,
            cdTime: new Date(SERVER_NOW + 30_000).toISOString(),
          },
        },
      },
    },
    orderPalaceTot: {
      orderPalace: {
        flowerId: 23001,
        num: 1,
        isFinish: false,
      },
    },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          8: { artId: 300101, num: 1 },
        },
        visitNpcIds: [9],
      },
    },
  };
  const flowerArtConfig = {
    arts: {
      300101: customerArt(300101, 2),
    },
  };
  const trustedAuthority = acceptedAuthority(LOCAL_FAST);
  const trustedNowMs = getResourceActionNowMs(sync, {
    nowMs: LOCAL_FAST,
    timeAuthority: trustedAuthority,
  });
  assert.equal(trustedNowMs, SERVER_NOW);

  // 本用例验的是「可信校正时间如何控制居民单冷却 / 宫廷双倍金币边界」。
  // 但居民板另有「日 200 单封顶」（2026-12-05 加入）：板总数 = cntMap[105] + (109-1) + (116-1)，
  // 而本夹具把 109/116 设成 120/121（验特殊单各自 120 的日上限）⇒ 板总数必然 238~240 > 200
  // ⇒ 日目标永远先满，交花动作一律返回 []，本用例的断言就测不到它想测的东西。
  // 因此这里显式关掉日目标（residentOrderDailyTarget: 0 = 关闭，work/resident-board.mjs），
  // 让「板日目标」这份正交功能不干扰本用例；断言一个字没改（日目标自己的用例在
  // work/inspect-garden-cycle.resident-order-daily-target.test.mjs）。
  const trustedFlower = summarizeOrderFlowerStatus(sync, {
    nowMs: trustedNowMs,
    residentOrderDailyTarget: 0,
  });
  assert.equal(trustedFlower.satin.status, "cooldown");
  assert.equal(trustedFlower.decorate.status, "cooldown");
  assert.equal(trustedFlower.ordinary.orders[0].status, "cooldown");
  assert.deepEqual(
    getAutoSubmitOrderActions(trustedFlower, { autoSubmitEnabled: true }),
    [],
  );

  // r128：原 sync 在 LOCAL_FAST 只剩 30s 双倍，普通单应等待；本断言只验冷却边界，故单独把 buff 延到余量足够。
  const fastLocalFlower = summarizeOrderFlowerStatus({
    ...sync,
    videoDouble: { eTime: new Date(LOCAL_FAST + 120_000).toISOString() },
  }, {
    nowMs: LOCAL_FAST,
    residentOrderDailyTarget: 0,
  });
  assert.equal(fastLocalFlower.satin.status, "ready");
  assert.equal(fastLocalFlower.decorate.status, "ready");
  assert.equal(fastLocalFlower.ordinary.orders[0].status, "ready");

  const ordinaryActionSync = {
    ...sync,
    // 同上：到 LOCAL_FAST 时原 eTime 只剩 30s；为了让「冷却结束→普通单可提交」仍被覆盖，单独延长这里的 buff。
    videoDouble: { eTime: new Date(LOCAL_FAST + 120_000).toISOString() },
    $usrTot: {
      ...sync.$usrTot,
      cntMap: {
        109: { tdyCnt: 121, rTime: new Date(SERVER_NOW).toISOString() },
        116: { tdyCnt: 121, rTime: new Date(SERVER_NOW).toISOString() },
      },
    },
  };
  const ordinaryTrusted = summarizeOrderFlowerStatus(ordinaryActionSync, {
    nowMs: trustedNowMs,
    residentOrderDailyTarget: 0,
  });
  assert.equal(ordinaryTrusted.ordinary.orders[0].status, "cooldown");
  assert.deepEqual(getAutoSubmitOrderActions(ordinaryTrusted, { autoSubmitEnabled: true }), []);
  const ordinaryFast = summarizeOrderFlowerStatus(ordinaryActionSync, {
    nowMs: LOCAL_FAST,
    residentOrderDailyTarget: 0,
  });
  assert.equal(ordinaryFast.ordinary.orders[0].status, "ready");
  assert.deepEqual(
    getAutoSubmitOrderActions(ordinaryFast, { autoSubmitEnabled: true }).map((action) => action.boxId),
    [1],
  );

  const trustedPalace = summarizeOrderPalaceStatus(sync, { nowMs: trustedNowMs });
  assert.equal(trustedPalace.doubleGoldGate.remainingMs, 90_000);
  assert.equal(trustedPalace.canFinish, true);
  assert.equal(getAutoSubmitPalaceOrderActions(trustedPalace).length, 1);

  const fastLocalPalace = summarizeOrderPalaceStatus(sync, { nowMs: LOCAL_FAST, ignoreDoubleGold: false });
  assert.equal(fastLocalPalace.doubleGoldGate.remainingMs, 30_000);
  assert.equal(fastLocalPalace.status, "waiting-double-gold");
  assert.deepEqual(getAutoSubmitPalaceOrderActions(fastLocalPalace), []);

  const trustedCustomer = summarizeOrderCustomerStatus(sync, {
    nowMs: trustedNowMs,
    flowerArtConfig,
  });
  assert.equal(trustedCustomer.doubleGoldGate.remainingMs, 90_000);
  const trustedCustomerActions = getAutoSubmitCustomerOrderActions(trustedCustomer);
  assert.deepEqual(
    trustedCustomer.orders.map((order) => order.npcId),
    [8],
  );
  assert.deepEqual(
    trustedCustomerActions.map((action) => action.npcId),
    [8],
  );

  const fastLocalCustomer = summarizeOrderCustomerStatus(sync, {
    nowMs: LOCAL_FAST,
    flowerArtConfig,
  });
  // r128：LOCAL_FAST 下双倍只剩 30s（<60s 余量），即使库存足够也必须等，不得按 1 倍完成。
  assert.equal(fastLocalCustomer.doubleGoldGate.remainingMs, 30_000);
  assert.equal(fastLocalCustomer.orders[0].status, "waiting-double-gold");
  assert.deepEqual(getAutoSubmitCustomerOrderActions(fastLocalCustomer), []);
});

test("missing or expired time authority falls back locally and never submits palace early", () => {
  const sync = {
    $usrTot: { data: { bag: { 23001: 1 } } },
    videoDouble: { eTime: new Date(SERVER_NOW + 90_000).toISOString() },
    orderPalaceTot: {
      orderPalace: { flowerId: 23001, num: 1, isFinish: false },
    },
  };

  const missingNowMs = getResourceActionNowMs(sync, { nowMs: LOCAL_FAST });
  assert.equal(missingNowMs, LOCAL_FAST);
  const missingStatus = summarizeOrderPalaceStatus(sync, { nowMs: missingNowMs, ignoreDoubleGold: false });
  assert.equal(missingStatus.status, "waiting-double-gold");
  assert.deepEqual(getAutoSubmitPalaceOrderActions(missingStatus), []);

  const expiredAuthority = acceptedAuthority(LOCAL_FAST, SERVER_NOW, 30_000);
  const expiredNowMs = getResourceActionNowMs(sync, {
    nowMs: LOCAL_FAST + 31_000,
    timeAuthority: expiredAuthority,
  });
  assert.equal(expiredNowMs, LOCAL_FAST + 31_000);
  const expiredStatus = summarizeOrderPalaceStatus(sync, { nowMs: expiredNowMs, ignoreDoubleGold: false });
  assert.equal(expiredStatus.status, "waiting-double-gold");
  assert.deepEqual(getAutoSubmitPalaceOrderActions(expiredStatus), []);
});

test("customer generation uses a legal local fallback when no time authority exists", async () => {
  const nowMs = SERVER_NOW;
  const sync = {
    $usrTot: {
      cntMap: {
        107: { type: 107, tdyCnt: 0, rTime: new Date(SERVER_NOW - 60_000).toISOString() },
      },
    },
    orderCustomerTot: {
      orderCustomer: {
        nextGenTime: new Date(nowMs - 2_000).toISOString(),
        guestNpcIdList: [8],
        orderMap: {},
      },
    },
  };
  const calls = [];
  const ws = {
    async request(iface, args) {
      calls.push({ iface, args });
      return {
        v: {
          $other: { ms: nowMs },
          orderCustomerTot: {
            orderCustomer: {
              nextGenTime: new Date(nowMs + 30_000).toISOString(),
              orderMap: {},
            },
          },
        },
      };
    },
  };

  const result = await refreshCustomerOrders(ws, "token", sync, "localFallbackCustomerGeneration", {
    nowMs,
    timeAuthorityNowFn: () => nowMs,
    flowerNames: {},
    orderCustomerNpcConfig: T3_CUSTOMER_NPC_CONFIG,
    flowerArtConfig: T3_FLOWER_ART_CONFIG,
    returnGenerationResult: true,
  });

  assert.deepEqual(calls.map((call) => call.iface), ["gs.orderCustomer.genOrder"]);
  assert.equal(result.attempted, true);
  assert.equal(result.syncValue.$timeAuthority.clockSource, "server-hard-sync");
});

test("customer genOrder hard-sync samples raw local time instead of corrected actionTime", async () => {
  const localNowMs = LOCAL_SLOW;
  const serverResponseMs = SERVER_NOW + 1_000;
  const existingAuthority = acceptedAuthority(localNowMs, SERVER_NOW);
  const sync = {
    $usrTot: {
      cntMap: {
        107: { type: 107, tdyCnt: 0, rTime: new Date(SERVER_NOW - 60_000).toISOString() },
      },
    },
    $timeAuthority: existingAuthority,
    orderCustomerTot: {
      orderCustomer: {
        nextGenTime: new Date(SERVER_NOW - 2_000).toISOString(),
        guestNpcIdList: [8],
        orderMap: {},
      },
    },
  };
  const previousDateNow = Date.now;
  Date.now = () => localNowMs;
  try {
    const ws = {
      async request(iface) {
        assert.equal(iface, "gs.orderCustomer.genOrder");
        return {
          v: {
            $other: { ms: serverResponseMs },
            orderCustomerTot: {
              orderCustomer: {
                nextGenTime: new Date(SERVER_NOW + 30_000).toISOString(),
                orderMap: {},
              },
            },
          },
        };
      },
    };

    const result = await refreshCustomerOrders(ws, "token", sync, "rawLocalHardSync", {
      nowMs: localNowMs,
      nowFn: () => SERVER_NOW,
      timeAuthority: existingAuthority,
      flowerNames: {},
      orderCustomerNpcConfig: T3_CUSTOMER_NPC_CONFIG,
      flowerArtConfig: T3_FLOWER_ART_CONFIG,
      timeAuthorityMaxAgeMs: 300_000,
      returnGenerationResult: true,
    });
    const hardSync = result.syncValue.$timeAuthority;
    const laterLocalNowMs = localNowMs + 1_000;
    const later = getTimeAuthoritySnapshot(hardSync, {
      nowMs: laterLocalNowMs,
      maxAgeMs: 300_000,
    });

    assert.equal(hardSync.clockSource, "server-hard-sync");
    assert.equal(hardSync.lastAcceptedSample.requestStartedAtMs, localNowMs);
    assert.equal(hardSync.lastAcceptedSample.responseAtMs, localNowMs);
    assert.equal(later.correctedNowMs, serverResponseMs + 1_000);
    assert.equal(later.correctedNowMs - laterLocalNowMs, serverResponseMs - localNowMs);
  } finally {
    Date.now = previousDateNow;
  }
});

test("customer generation preserves an injected actionTime through the order decision chain", () => {
  const sync = {
    orderCustomerTot: {
      orderCustomer: {
        nextGenTime: new Date(SERVER_NOW - 2_000).toISOString(),
        guestNpcIdList: [8],
        orderMap: {},
      },
    },
  };
  const actionTime = {
    localNowMs: LOCAL_SLOW,
    nowMs: SERVER_NOW,
    timeTrusted: true,
    clockSource: "server-hard-sync",
    timeAuthority: null,
  };
  const status = getCustomerOrderGenerationStatus(sync, {
    nowMs: LOCAL_SLOW,
    actionTime,
  });

  assert.equal(status.nowMs, SERVER_NOW);
  assert.equal(status.localNowMs, LOCAL_SLOW);
  assert.equal(status.clockSource, "server-hard-sync");
});

test("customer generation adopts a valid nextGenTime returned by the response", async () => {
  const nowMs = SERVER_NOW;
  const nextGenTime = new Date(nowMs - 2_000).toISOString();
  const sync = {
    $usrTot: {
      cntMap: {
        107: { type: 107, tdyCnt: 0 },
      },
    },
    orderCustomerTot: {
      orderCustomer: {
        nextGenTime,
        guestNpcIdList: [8],
        orderMap: {},
      },
    },
  };
  const scheduler = createCustomerOrderScheduler({ nowFn: () => nowMs });
  const ws = {
    async request() {
      return {
        v: {
          orderCustomerTot: {
            orderCustomer: {
              nextGenTime,
              orderMap: {},
            },
          },
        },
      };
    },
  };

  await refreshCustomerOrders(ws, "token", sync, "responseNextGenTime", {
    nowMs,
    flowerNames: {},
    orderCustomerNpcConfig: T3_CUSTOMER_NPC_CONFIG,
    flowerArtConfig: T3_FLOWER_ART_CONFIG,
    customerOrderScheduler: scheduler,
  });

  assert.equal(scheduler.snapshot().nextGenTimeMs, Date.parse(nextGenTime));
  assert.equal(scheduler.snapshot().awaitingNextGenTime, false);
});

test("customer generation keeps the local fallback cooldown and fails closed for invalid times", async () => {
  const nowMs = SERVER_NOW;
  const baseSync = {
    $usrTot: {
      cntMap: {
        107: { type: 107, tdyCnt: 0, rTime: new Date(SERVER_NOW - 60_000).toISOString() },
      },
    },
    orderCustomerTot: {
      orderCustomer: {
        nextGenTime: new Date(nowMs).toISOString(),
        guestNpcIdList: [8],
        orderMap: {},
      },
    },
  };
  const calls = [];
  const ws = {
    async request(iface, args) {
      calls.push({ iface, args });
      return { v: {} };
    },
  };
  const coolingStatus = getCustomerOrderGenerationStatus(baseSync, { nowMs });
  assert.equal(coolingStatus.clockSource, "local-fallback");
  assert.equal(coolingStatus.cooldownActive, true);
  const cooling = await refreshCustomerOrders(ws, "token", baseSync, "localFallbackCooldown", {
    nowMs,
    flowerNames: {},
    orderCustomerNpcConfig: T3_CUSTOMER_NPC_CONFIG,
    flowerArtConfig: T3_FLOWER_ART_CONFIG,
    returnGenerationResult: true,
  });
  assert.equal(cooling.reason, "next-generation-cooldown");
  assert.deepEqual(calls, []);

  const invalidClock = await refreshCustomerOrders(ws, "token", {
    ...baseSync,
    orderCustomerTot: {
      orderCustomer: {
        ...baseSync.orderCustomerTot.orderCustomer,
        nextGenTime: new Date(nowMs - 2_000).toISOString(),
      },
    },
  }, "invalidLocalClock", {
    nowMs: Number.NaN,
    timeAuthorityNowFn: () => Number.NaN,
    flowerNames: {},
    orderCustomerNpcConfig: T3_CUSTOMER_NPC_CONFIG,
    flowerArtConfig: T3_FLOWER_ART_CONFIG,
    returnGenerationResult: true,
  });
  assert.equal(invalidClock.reason, "invalid-clock");
  assert.deepEqual(calls, []);

  const invalidNext = await refreshCustomerOrders(ws, "token", {
    ...baseSync,
    orderCustomerTot: {
      orderCustomer: {
        ...baseSync.orderCustomerTot.orderCustomer,
        nextGenTime: "not-a-time",
      },
    },
  }, "invalidNextGenTime", {
    nowMs,
    flowerNames: {},
    orderCustomerNpcConfig: T3_CUSTOMER_NPC_CONFIG,
    flowerArtConfig: T3_FLOWER_ART_CONFIG,
    returnGenerationResult: true,
  });
  assert.equal(invalidNext.reason, "next-generation-time-invalid");
  assert.deepEqual(calls, []);
});

test("an expired accepted sample falls back to local time instead of blocking a due generation", async () => {
  const localNowMs = LOCAL_FAST + 31_000;
  const sync = {
    $usrTot: {
      cntMap: {
        107: { type: 107, tdyCnt: 0, rTime: new Date(SERVER_NOW - 60_000).toISOString() },
      },
    },
    orderCustomerTot: {
      orderCustomer: {
        nextGenTime: new Date(LOCAL_FAST + 28_000).toISOString(),
        guestNpcIdList: [8],
        orderMap: {},
      },
    },
  };
  const expiredAuthority = acceptedAuthority(LOCAL_FAST, SERVER_NOW, 30_000);
  const calls = [];
  const ws = {
    async request(iface) {
      calls.push(iface);
      return { v: {} };
    },
  };

  const result = await refreshCustomerOrders(ws, "token", sync, "expiredDueCustomerGeneration", {
    nowMs: localNowMs,
    timeAuthority: expiredAuthority,
    flowerNames: {},
    orderCustomerNpcConfig: T3_CUSTOMER_NPC_CONFIG,
    flowerArtConfig: T3_FLOWER_ART_CONFIG,
    returnGenerationResult: true,
  });

  assert.equal(getCustomerOrderGenerationStatus(sync, {
    nowMs: localNowMs,
    timeAuthority: expiredAuthority,
  }).clockSource, "local-fallback");
  assert.deepEqual(calls, ["gs.orderCustomer.genOrder"]);
  assert.equal(result.attempted, true);
});
