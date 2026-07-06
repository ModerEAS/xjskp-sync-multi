import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import {
  FLOWER_RACK_IFACES,
  TARGET_FLOWER_RACK_ART_ID,
  summarizeFlowerRackStatus,
} from "./flower-rack-state.mjs";

const EXPECTED_DEFAULT_RACK_ART_ID = 301722;

function makeSync({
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

function matureRackMap(nowMs, count = 6) {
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

test("summarizeFlowerRackStatus collects mature rack gold and shelves six groups of selected Danqing porcelain vase art", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = makeSync({
    nowMs,
    targetArtCount: 72,
    rackMap: matureRackMap(nowMs, 6),
  });

  const status = summarizeFlowerRackStatus(sync, { nowMs, targetArtId: EXPECTED_DEFAULT_RACK_ART_ID });

  assert.equal(status.doubleGoldGate.ready, true);
  assert.equal(TARGET_FLOWER_RACK_ART_ID, EXPECTED_DEFAULT_RACK_ART_ID);
  assert.equal(status.targetArt.artId, EXPECTED_DEFAULT_RACK_ART_ID);
  assert.equal(status.targetArt.name, "丹青瓷瓶：轻紫大花葱 + 蓝叶苏铁 + 粉鹤芋");
  assert.equal(status.targetArt.have, 72);
  assert.equal(status.collectableCount, 6);
  assert.equal(status.sellPlanCount, 6);
  assert.deepEqual(status.actions.map((action) => action.iface), [
    FLOWER_RACK_IFACES.recvSellMoney,
    FLOWER_RACK_IFACES.recvSellMoney,
    FLOWER_RACK_IFACES.recvSellMoney,
    FLOWER_RACK_IFACES.recvSellMoney,
    FLOWER_RACK_IFACES.recvSellMoney,
    FLOWER_RACK_IFACES.recvSellMoney,
    FLOWER_RACK_IFACES.sell,
    FLOWER_RACK_IFACES.sell,
    FLOWER_RACK_IFACES.sell,
    FLOWER_RACK_IFACES.sell,
    FLOWER_RACK_IFACES.sell,
    FLOWER_RACK_IFACES.sell,
  ]);
  assert.deepEqual(status.actions.slice(6).map((action) => action.args), [
    { rackId: 1, iid: EXPECTED_DEFAULT_RACK_ART_ID, num: 12 },
    { rackId: 2, iid: EXPECTED_DEFAULT_RACK_ART_ID, num: 12 },
    { rackId: 3, iid: EXPECTED_DEFAULT_RACK_ART_ID, num: 12 },
    { rackId: 4, iid: EXPECTED_DEFAULT_RACK_ART_ID, num: 12 },
    { rackId: 5, iid: EXPECTED_DEFAULT_RACK_ART_ID, num: 12 },
    { rackId: 6, iid: EXPECTED_DEFAULT_RACK_ART_ID, num: 12 },
  ]);
});

test("summarizeFlowerRackStatus only collects mature rack gold when no target art is configured", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = makeSync({
    nowMs,
    targetArtCount: 72,
    rackMap: matureRackMap(nowMs, 3),
  });

  const status = summarizeFlowerRackStatus(sync, { nowMs });

  assert.equal(status.targetArt.enabled, false);
  assert.equal(status.targetArt.artId, null);
  assert.equal(status.collectableCount, 3);
  assert.equal(status.sellPlanCount, 0);
  assert.deepEqual(status.actions.map((action) => action.type), [
    "recvSellMoney",
    "recvSellMoney",
    "recvSellMoney",
  ]);
});

test("summarizeFlowerRackStatus shelves the selected preset flower rack art", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  for (const artId of [305101, 301722, 302003]) {
    const sync = {
      videoDouble: {
        eTime: new Date(nowMs + 10 * 60 * 1000).toISOString(),
      },
      $usrTot: {
        data: {
          bag: {
            [artId]: 72,
          },
        },
      },
      flowerRackTot: {
        flowerRackMap: matureRackMap(nowMs, 1),
      },
    };

    const status = summarizeFlowerRackStatus(sync, { nowMs, targetArtId: artId });

    assert.equal(status.targetArt.artId, artId);
    assert.equal(status.sellPlanCount, 1);
    assert.equal(status.actions.find((action) => action.type === "sell").args.iid, artId);
  }
});

test("summarizeFlowerRackStatus reads selected flower rack art from runtime settings", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "xjskp-flower-rack-"));
  try {
    const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
    const settingsPath = path.join(dir, "profile.json");
    await writeFile(settingsPath, JSON.stringify({ flowerRackTargetArtId: 302003 }), "utf8");
    const sync = {
      videoDouble: {
        eTime: new Date(nowMs + 10 * 60 * 1000).toISOString(),
      },
      $usrTot: {
        data: {
          bag: {
            302003: 72,
          },
        },
      },
      flowerRackTot: {
        flowerRackMap: matureRackMap(nowMs, 1),
      },
    };

    const status = summarizeFlowerRackStatus(sync, { nowMs, settingsPath });

    assert.equal(status.targetArt.artId, 302003);
    assert.equal(status.actions.find((action) => action.type === "sell").args.iid, 302003);
  }
  finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("summarizeFlowerRackStatus does nothing when double gold has one minute or less", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = makeSync({
    nowMs,
    doubleGoldRemainingMs: 60 * 1000,
    targetArtCount: 72,
    rackMap: matureRackMap(nowMs, 6),
  });

  const status = summarizeFlowerRackStatus(sync, { nowMs, targetArtId: EXPECTED_DEFAULT_RACK_ART_ID });

  assert.equal(status.doubleGoldGate.ready, false);
  assert.equal(status.actionCount, 0);
  assert.match(status.reasonText, /双倍金币/);
});

test("summarizeFlowerRackStatus still collects mature rack gold when default target stock is below 72", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = makeSync({
    nowMs,
    targetArtCount: 71,
    rackMap: matureRackMap(nowMs, 2),
  });

  const status = summarizeFlowerRackStatus(sync, { nowMs, targetArtId: EXPECTED_DEFAULT_RACK_ART_ID });

  assert.equal(status.targetArt.have, 71);
  assert.equal(status.collectableCount, 2);
  assert.equal(status.sellPlanCount, 0);
  assert.deepEqual(status.actions.map((action) => action.iface), [
    FLOWER_RACK_IFACES.recvSellMoney,
    FLOWER_RACK_IFACES.recvSellMoney,
  ]);
  assert.match(status.reasonText, /库存\+可制作不足/);
});

test("summarizeFlowerRackStatus plans dynamic target flower art crafting before shelving", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = {
    videoDouble: {
      eTime: new Date(nowMs + 10 * 60 * 1000).toISOString(),
    },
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

  const status = summarizeFlowerRackStatus(sync, { nowMs, targetArtId: 300101 });

  assert.equal(status.targetArt.artId, 300101);
  assert.equal(status.targetArt.have, 60);
  assert.equal(status.targetArt.craftableCount, 12);
  assert.equal(status.targetArt.makeNeededCount, 12);
  assert.equal(status.sellPlanCount, 6);
  assert.deepEqual(status.actions.map((action) => action.type), [
    "recvSellMoney",
    "recvSellMoney",
    "recvSellMoney",
    "recvSellMoney",
    "recvSellMoney",
    "recvSellMoney",
    "makeFlowerArt",
    "sell",
    "sell",
    "sell",
    "sell",
    "sell",
    "sell",
  ]);
  assert.deepEqual(status.actions[6].args, {
    vaseId: 3001,
    flowersIds: [23001, 23002, 23003],
    num: 12,
  });
  assert.deepEqual(status.actions.slice(7).map((action) => action.args.iid), [300101, 300101, 300101, 300101, 300101, 300101]);
});

test("summarizeFlowerRackStatus makes rack flower art when flowers are enough even if vase stock is not visible", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = {
    videoDouble: {
      eTime: new Date(nowMs + 10 * 60 * 1000).toISOString(),
    },
    $usrTot: {
      data: {
        bag: {
          300101: 27,
          3001: 0,
          23001: 45,
          23002: 45,
          23003: 45,
        },
      },
    },
    flowerRackTot: {
      flowerRackMap: Object.fromEntries(Array.from({ length: 6 }, (_, idx) => [idx + 1, { rackId: idx + 1 }])),
    },
  };

  const status = summarizeFlowerRackStatus(sync, {
    nowMs,
    targetArtId: 300101,
    flowerArtConfig: {
      arts: {
        300101: { id: 300101, vaseId: 3001, flowerIds: [23001, 23002, 23003] },
      },
    },
  });

  assert.equal(status.targetArt.have, 27);
  assert.equal(status.targetArt.craftableCount, 45);
  assert.equal(status.targetArt.makeNeededCount, 45);
  assert.equal(status.targetArt.availableAfterMake, 72);
  assert.equal(status.sellPlanCount, 6);
  assert.deepEqual(status.actions.map((action) => action.type), [
    "makeFlowerArt",
    "sell",
    "sell",
    "sell",
    "sell",
    "sell",
    "sell",
  ]);
  assert.deepEqual(status.actions[0].args, {
    vaseId: 3001,
    flowersIds: [23001, 23002, 23003],
    num: 45,
  });
});

test("summarizeFlowerRackStatus does not shelf when stock plus craftable count is below target", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const sync = {
    videoDouble: {
      eTime: new Date(nowMs + 10 * 60 * 1000).toISOString(),
    },
    $usrTot: {
      data: {
        bag: {
          300101: 60,
          3001: 0,
          23001: 12,
          23002: 12,
          23003: 11,
        },
      },
    },
    flowerRackTot: {
      flowerRackMap: matureRackMap(nowMs, 2),
    },
  };

  const status = summarizeFlowerRackStatus(sync, { nowMs, targetArtId: 300101 });

  assert.equal(status.targetArt.craftableCount, 11);
  assert.equal(status.targetArt.makeNeededCount, 0);
  assert.equal(status.sellPlanCount, 0);
  assert.deepEqual(status.actions.map((action) => action.type), ["recvSellMoney", "recvSellMoney"]);
  assert.match(status.reasonText, /库存\+可制作不足/);
});

test("summarizeFlowerRackStatus shelves only empty or collected rack slots without cancelling active racks", () => {
  const nowMs = Date.parse("2026-06-16T02:00:00.000Z");
  const rackMap = {
    ...matureRackMap(nowMs, 2),
    3: {
      rackId: 3,
      iid: 300101,
      num: 12,
      sellStartTime: new Date(nowMs - 5 * 60 * 1000).toISOString(),
    },
    4: {},
  };
  const sync = makeSync({
    nowMs,
    targetArtCount: 72,
    rackMap,
  });

  const status = summarizeFlowerRackStatus(sync, { nowMs, targetArtId: EXPECTED_DEFAULT_RACK_ART_ID });

  assert.equal(status.collectableCount, 2);
  assert.equal(status.sellPlanCount, 3);
  assert.deepEqual(status.actions.map((action) => action.args.rackId), [1, 2, 1, 2, 4]);
});
