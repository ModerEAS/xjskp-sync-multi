// work/order-config.test.mjs — order-state 测试拆分：order-config 场景
// 每条测试原样搬自 work/order-state.test.mjs（断言未改）。

import test from "node:test";
import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  getAutoSubmitCustomerOrderActions,
  getCustomerOrderDailyLimitStatus,
  loadOrderCustomerNpcConfig,
  summarizeOrderCustomerStatus,
} from "./order-state.mjs";
import { NOW, customerArt } from "./order-state-test-helpers.mjs";

test("loadOrderCustomerNpcConfig decodes the optional global npcMaxDay field", async (t) => {
  const rootDir = await fsp.mkdtemp(path.join(os.tmpdir(), "xjskp-customer-npc-"));
  t.after(() => fsp.rm(rootDir, { recursive: true, force: true }));
  const configPath = path.join(rootDir, "g-data.fixture.text");
  await fsp.writeFile(configPath, JSON.stringify({
    c_orderCustomerNpc: {
      colMap: {
        "$": "id",
        "$npcId": "$npcId",
        "$createCd": "$createCd",
        "$createNum": "$createNum",
        "$npcMax": "$npcMax",
        "$firstNPC": "$firstNPC",
        "$npcMaxDay": "$npcMaxDay",
      },
      list: [{
        v: {
          "-1": {
            "$npcId": [1, 2],
            "$createCd": [60, 120],
            "$createNum": [1, 2],
            "$npcMax": 2,
            "$firstNPC": 1,
            "$npcMaxDay": 350,
          },
        },
      }],
    },
  }), "utf8");

  const loaded = loadOrderCustomerNpcConfig(configPath);

  assert.equal(loaded.npcMaxDay, 350);
  assert.deepEqual(loaded.npcIds, [1, 2]);
  assert.equal(loaded.npcMax, 2);
});

test("getCustomerOrderDailyLimitStatus exposes the official client generation boundary without inventing a finish limit", () => {
  const sync = {
    videoDouble: { eTime: new Date(NOW + 5 * 60 * 1000).toISOString() },
    $usrTot: {
      cntMap: {
        107: { tdyCnt: 349, rTime: "2026-06-16T01:00:00.000Z" },
      },
    },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          8: { artId: 300101, num: 1 },
        },
      },
    },
  };

  const status = getCustomerOrderDailyLimitStatus(sync, {
    nowMs: NOW,
    orderCustomerNpcConfig: {
      sourcePath: "fixture:c_orderCustomerNpc",
      npcMaxDay: 350,
    },
  });

  assert.equal(status.countType, 107);
  assert.equal(status.tdyCompletedCount, 349);
  assert.equal(status.pendingOrderCount, 1);
  assert.equal(status.clientGenerationLimitReached, true);
  assert.equal(status.finishSubmissionLimitKnown, false);
  assert.equal(status.behaviorBoundary, "generation-only-client-evidence");

  const readyStatus = summarizeOrderCustomerStatus({
    ...sync,
    $usrTot: {
      ...sync.$usrTot,
      data: { bag: { 300101: 1 } },
    },
  }, {
    nowMs: NOW,
    orderCustomerNpcConfig: {
      sourcePath: "fixture:c_orderCustomerNpc",
      npcMaxDay: 350,
    },
    flowerArtConfig: { arts: { 300101: customerArt(300101, 1) } },
  });
  assert.equal(readyStatus.dailyLimit.clientGenerationLimitReached, true);
  assert.equal(getAutoSubmitCustomerOrderActions(readyStatus).length, 1);
});

test("customer order daily count is unknown when the official count value is missing", () => {
  const status = getCustomerOrderDailyLimitStatus({
    $usrTot: { cntMap: { 107: { rTime: "2026-06-16T01:00:00.000Z" } } },
  }, {
    nowMs: NOW,
    orderCustomerNpcConfig: { npcMaxDay: 350 },
  });
  assert.equal(status.dailyCountKnown, false);
  assert.equal(status.tdyCompletedCount, null);
  assert.equal(status.clientGenerationLimitReached, false);
});

test("customer order daily count fails closed for malformed count records", () => {
  for (const sync of [
    { $usrTot: { cntMap: { 107: { tdyCnt: 349, rTime: "not-a-date" } } } },
    { $usrTot: { cntMap: { 107: null } } },
    { $usrTot: { cntMap: [] } },
  ]) {
    const status = getCustomerOrderDailyLimitStatus(sync, {
      nowMs: NOW,
      orderCustomerNpcConfig: { npcMaxDay: 350 },
    });
    assert.equal(status.dailyCountKnown, false);
    assert.equal(status.tdyCompletedCount, null);
    assert.equal(status.clientGenerationLimitReached, false);
  }
});

test("customer order daily count treats a missing official record as zero", () => {
  const status = getCustomerOrderDailyLimitStatus({
    $usrTot: { cntMap: {} },
  }, {
    nowMs: NOW,
    orderCustomerNpcConfig: { npcMaxDay: 350 },
  });
  assert.equal(status.userCount.countSource, "official-missing-record");
  assert.equal(status.tdyCompletedCount, 0);
  assert.equal(status.dailyCountKnown, true);
});

test("CUSTOMER_ORDER_DAILY_LIMIT accepts an explicit positive integer override for the effective customer cap", () => {
  const sync = { $usrTot: { cntMap: { 107: { tdyCnt: 351, rTime: "2026-06-16T01:00:00.000Z" } } } };
  const previous = process.env.CUSTOMER_ORDER_DAILY_LIMIT;
  try {
    process.env.CUSTOMER_ORDER_DAILY_LIMIT = "352";
    const at351 = getCustomerOrderDailyLimitStatus(sync, { nowMs: NOW, orderCustomerNpcConfig: { npcMaxDay: 350 } });
    assert.equal(at351.dailyLimit, 352);
    assert.equal(at351.clientGenerationLimitReached, false);
    process.env.CUSTOMER_ORDER_DAILY_LIMIT = "0";
    const invalid = getCustomerOrderDailyLimitStatus(sync, { nowMs: NOW, orderCustomerNpcConfig: { npcMaxDay: 350 } });
    assert.equal(invalid.dailyLimit, 350);
  } finally {
    if (previous === undefined) delete process.env.CUSTOMER_ORDER_DAILY_LIMIT;
    else process.env.CUSTOMER_ORDER_DAILY_LIMIT = previous;
  }
});
