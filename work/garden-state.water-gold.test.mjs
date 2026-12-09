import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

import {
  getCultivatedFlowerInventory,
  getBag,
  getDoubleGoldStatus,
  getFlowerInventory,
  getGardenResourceStatus,
  getWaterDropCount,
  getWaterDropStatus,
  ITEM_IDS,
  mergeExperienceSync,
  mergeGameSync,
  parseExperienceSettlementEvidence,
  removeCustomerOrder,
  summarizeLand,
  summarizePlantCandidates,
} from "./garden-state.mjs";
import { createFlowerLevelConfig } from "./flower-level-config.mjs";
import { summarizeOrderPalaceStatus } from "./order-state.mjs";

test("getWaterDropCount reads water drops from item id 7 in the user bag", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          7: 1234,
        },
      },
    },
  };

  assert.equal(getWaterDropCount(sync), 1234);
});

test("getGardenResourceStatus reads top garden currencies from the user bag", () => {
  const sync = {
    $usrTot: {
      data: {
        bag: {
          [ITEM_IDS.PEARL]: 12,
          [ITEM_IDS.FLOWER_SHOP_COIN]: 34,
          [ITEM_IDS.SATIN_SILK]: 45,
          [ITEM_IDS.BUILDING_MATERIAL]: 67,
          [ITEM_IDS.YUANBAO]: 56,
          [ITEM_IDS.GOLD]: 7890,
        },
      },
    },
  };

  const status = getGardenResourceStatus(sync);

  assert.deepEqual(
    Object.fromEntries(Object.entries(status).map(([key, value]) => [key, value.count])),
    {
      pearl: 12,
      flowerShopCoin: 34,
      satinSilk: 45,
      buildingMaterial: 67,
      yuanbao: 56,
      gold: 7890,
    },
  );
  assert.equal(status.pearl.label, "珍珠");
  assert.equal(status.flowerShopCoin.label, "花坊币");
  assert.equal(status.satinSilk.label, "丝绸/绸缎");
  assert.equal(status.satinSilk.itemId, 1106);
  assert.equal(status.buildingMaterial.label, "建材");
  assert.equal(status.buildingMaterial.itemId, 1340);
  assert.equal(status.yuanbao.itemId, 1);
  assert.equal(status.gold.itemId, 11);
});

test("getGardenResourceStatus reads resource-backed currencies from user properties", () => {
  const sync = {
    $usrTot: {
      data: {
        dmd: 98,
        gld: 12345,
        bag: {
          [ITEM_IDS.PEARL]: 12,
          [ITEM_IDS.FLOWER_SHOP_COIN]: 34,
          [ITEM_IDS.SATIN_SILK]: 45,
          [ITEM_IDS.BUILDING_MATERIAL]: 67,
          [ITEM_IDS.YUANBAO]: 1,
          [ITEM_IDS.GOLD]: 2,
        },
      },
    },
  };

  const status = getGardenResourceStatus(sync);

  assert.equal(status.yuanbao.count, 98);
  assert.equal(status.yuanbao.sourcePath, "$usrTot.data.dmd");
  assert.equal(status.gold.count, 12345);
  assert.equal(status.gold.sourcePath, "$usrTot.data.gld");
  assert.equal(status.pearl.count, 12);
  assert.equal(status.flowerShopCoin.count, 34);
  assert.equal(status.satinSilk.count, 45);
  assert.equal(status.buildingMaterial.count, 67);
});

test("getGardenResourceStatus keeps bag-backed resources bag-backed", () => {
  const sync = {
    $usrTot: {
      data: {
        pearl: 999,
        flowerShopCoin: 888,
        satinSilk: 777,
        buildingMaterial: 666,
        bag: {
          [ITEM_IDS.PEARL]: 12,
          [ITEM_IDS.FLOWER_SHOP_COIN]: 34,
          [ITEM_IDS.SATIN_SILK]: 45,
          [ITEM_IDS.BUILDING_MATERIAL]: 67,
        },
      },
    },
  };

  const status = getGardenResourceStatus(sync);

  assert.equal(status.pearl.count, 12);
  assert.equal(status.pearl.sourcePath, "$usrTot.data.bag[1006]");
  assert.equal(status.flowerShopCoin.count, 34);
  assert.equal(status.flowerShopCoin.sourcePath, "$usrTot.data.bag[1002]");
  assert.equal(status.satinSilk.count, 45);
  assert.equal(status.satinSilk.sourcePath, "$usrTot.data.bag[1106]");
  assert.equal(status.buildingMaterial.count, 67);
  assert.equal(status.buildingMaterial.sourcePath, "$usrTot.data.bag[1340]");
});

test("getWaterDropStatus includes naturally restored top water drops", () => {
  const nowMs = Date.parse("2026-06-16T10:05:00.000Z");
  const sync = {
    $usrTot: {
      data: {
        cTime: "2026-06-16T09:00:00.000Z",
        bag: {
          7: 33,
        },
        itemExtMap: {
          7: {
            lems: Date.parse("2026-06-16T10:00:00.000Z"),
            cd: 120000,
            resetNum: 65,
          },
        },
      },
    },
  };

  const status = getWaterDropStatus(sync, nowMs);

  assert.equal(status.baseCount, 33);
  assert.equal(status.count, 35);
  assert.equal(status.restoredCount, 2);
  assert.equal(status.displayLimit, 65);
  assert.equal(status.nextRestoreInSeconds, 60);
  assert.equal(getWaterDropCount(sync, nowMs), 35);
});

test("getWaterDropStatus caps natural restoration at the top water limit", () => {
  const nowMs = Date.parse("2026-06-16T10:10:00.000Z");
  const sync = {
    $usrTot: {
      data: {
        cTime: "2026-06-16T09:00:00.000Z",
        bag: {
          7: 64,
        },
        itemExtMap: {
          7: {
            lems: Date.parse("2026-06-16T10:00:00.000Z"),
            cd: 120000,
            resetNum: 65,
          },
        },
      },
    },
  };

  const status = getWaterDropStatus(sync, nowMs);

  assert.equal(status.count, 65);
  assert.equal(status.restoredCount, 1);
});

test("getWaterDropStatus does not naturally grow water at or above the restore limit", () => {
  const nowMs = Date.parse("2026-06-16T10:10:00.000Z");
  const sync = {
    $usrTot: {
      data: {
        cTime: "2026-06-16T09:00:00.000Z",
        bag: {
          7: 122,
        },
        itemExtMap: {
          7: {
            lems: Date.parse("2026-06-16T10:00:00.000Z"),
            cd: 120000,
            resetNum: 65,
          },
        },
      },
    },
  };

  const status = getWaterDropStatus(sync, nowMs);

  assert.equal(status.count, 122);
  assert.equal(status.restoredCount, 0);
  assert.equal(status.nextRestoreInSeconds, null);
});

test("getDoubleGoldStatus reads active double gold end time", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = {
    videoDouble: {
      videoCnt: 2,
      eTime: "2026-06-16T02:30:00.000Z",
    },
  };

  const status = getDoubleGoldStatus(sync, nowMs);

  assert.equal(status.sourcePath, "videoDouble.eTime");
  assert.equal(status.exists, true);
  assert.equal(status.active, true);
  assert.equal(status.videoCnt, 2);
  assert.equal(status.eTime, "2026-06-16T02:30:00.000Z");
  assert.equal(status.remainingMs, 30 * 60 * 1000);
});

test("getDoubleGoldStatus reports inactive when missing or expired", () => {
  const nowMs = Date.parse("2026-06-16T03:00:00.000Z");

  assert.deepEqual(getDoubleGoldStatus({}, nowMs), {
    sourcePath: "videoDouble.eTime",
    exists: false,
    active: false,
    videoCnt: null,
    eTime: null,
    eTimeMs: null,
    remainingMs: 0,
  });

  assert.equal(getDoubleGoldStatus({ videoDouble: { eTime: "2026-06-16T02:30:00.000Z" } }, nowMs).active, false);
});

test("land, water, and double-gold decisions accept a trusted corrected clock", () => {
  const serverNowMs = Date.parse("2026-06-16T10:00:00.000Z");
  const slowLocalNowMs = serverNowMs - 60_000;
  const fastLocalNowMs = serverNowMs + 60_000;
  const trustedClock = (localNowMs) => ({
    nowMs: localNowMs,
    timeAuthority: {
      trusted: true,
      correctedNowMs: serverNowMs,
    },
  });

  const slowLand = summarizeLand({
    usrLandTot: {
      usrLand: {
        landMap: {
          1001: {
            state: 2,
            flowerId: 23001,
            nextTime: new Date(serverNowMs - 30_000).toISOString(),
          },
        },
      },
    },
  }, trustedClock(slowLocalNowMs));
  assert.deepEqual(slowLand.mature.map((item) => item.landId), [1001]);
  assert.deepEqual(
    summarizeLand({
      usrLandTot: {
        usrLand: {
          landMap: {
            1001: {
              state: 2,
              flowerId: 23001,
              nextTime: new Date(serverNowMs - 30_000).toISOString(),
            },
          },
        },
      },
    }, slowLocalNowMs).mature,
    [],
  );

  const slowWater = getWaterDropStatus({
    $usrTot: {
      data: {
        cTime: new Date(serverNowMs - 3_600_000).toISOString(),
        bag: { 7: 10 },
        itemExtMap: {
          7: {
            lems: serverNowMs - 90_000,
            cd: 60_000,
            resetNum: 65,
          },
        },
      },
    },
  }, trustedClock(slowLocalNowMs));
  assert.equal(slowWater.count, 11);
  assert.equal(getWaterDropStatus({
    $usrTot: {
      data: {
        cTime: new Date(serverNowMs - 3_600_000).toISOString(),
        bag: { 7: 10 },
        itemExtMap: {
          7: { lems: serverNowMs - 90_000, cd: 60_000, resetNum: 65 },
        },
      },
    },
  }, slowLocalNowMs).count, 10);

  const slowDoubleGold = getDoubleGoldStatus({
    videoDouble: { eTime: new Date(serverNowMs - 30_000).toISOString() },
  }, trustedClock(slowLocalNowMs));
  assert.equal(slowDoubleGold.active, false);
  assert.equal(slowDoubleGold.remainingMs, 0);
  assert.equal(getDoubleGoldStatus({
    videoDouble: { eTime: new Date(serverNowMs - 30_000).toISOString() },
  }, slowLocalNowMs).active, true);

  const fastLandSync = {
    usrLandTot: {
      usrLand: {
        landMap: {
          1001: {
            state: 2,
            flowerId: 23001,
            nextTime: new Date(serverNowMs + 30_000).toISOString(),
          },
        },
      },
    },
  };
  assert.deepEqual(summarizeLand(fastLandSync, trustedClock(fastLocalNowMs)).growing.map((item) => item.landId), [1001]);
  assert.deepEqual(summarizeLand(fastLandSync, fastLocalNowMs).mature.map((item) => item.landId), [1001]);

  const fastWaterSync = {
    $usrTot: {
      data: {
        cTime: new Date(serverNowMs - 3_600_000).toISOString(),
        bag: { 7: 10 },
        itemExtMap: {
          7: { lems: serverNowMs + 30_000, cd: 20_000, resetNum: 65 },
        },
      },
    },
  };
  assert.equal(getWaterDropStatus(fastWaterSync, trustedClock(fastLocalNowMs)).count, 10);
  assert.equal(getWaterDropStatus(fastWaterSync, fastLocalNowMs).count, 11);

  const fastDoubleGoldSync = {
    videoDouble: { eTime: new Date(serverNowMs + 30_000).toISOString() },
  };
  assert.equal(getDoubleGoldStatus(fastDoubleGoldSync, trustedClock(fastLocalNowMs)).active, true);
  assert.equal(getDoubleGoldStatus(fastDoubleGoldSync, trustedClock(fastLocalNowMs)).remainingMs, 30_000);
  assert.equal(getDoubleGoldStatus(fastDoubleGoldSync, fastLocalNowMs).active, false);
});

test("missing or untrusted time authority keeps the explicit local clock", () => {
  const localNowMs = Date.parse("2026-06-16T10:00:00.000Z");
  const futureMs = localNowMs + 30_000;
  const sync = {
    usrLandTot: {
      usrLand: {
        landMap: {
          1001: { state: 2, nextTime: new Date(futureMs).toISOString() },
        },
      },
    },
    $usrTot: {
      data: {
        bag: { 7: 10 },
        itemExtMap: { 7: { lems: futureMs, cd: 60_000, resetNum: 65 } },
      },
    },
    videoDouble: { eTime: new Date(futureMs).toISOString() },
  };
  const localInput = {
    nowMs: localNowMs,
    timeAuthority: { trusted: false, correctedNowMs: localNowMs + 60_000 },
  };

  assert.deepEqual(summarizeLand(sync, localInput).growing.map((item) => item.landId), [1001]);
  assert.equal(getWaterDropStatus(sync, localInput).count, 10);
  assert.equal(getDoubleGoldStatus(sync, localInput).active, true);

  const expiredInput = {
    nowMs: localNowMs,
    timeAuthority: {
      trusted: true,
      correctedNowMs: localNowMs + 60_000,
      serverOffsetMs: 60_000,
      sampleMaxAgeMs: 1_000,
      lastAcceptedSample: {
        serverMs: localNowMs + 57_800,
        correctedServerMs: localNowMs + 58_000,
        requestStartedAtMs: localNowMs - 2_400,
        responseAtMs: localNowMs - 2_000,
        rttMs: 400,
        serverOffsetMs: 60_000,
        acceptedAtMs: localNowMs - 2_000,
      },
    },
  };
  assert.deepEqual(summarizeLand(sync, expiredInput).growing.map((item) => item.landId), [1001]);
  assert.equal(getWaterDropStatus(sync, expiredInput).count, 10);
  assert.equal(getDoubleGoldStatus(sync, expiredInput).active, true);
});

