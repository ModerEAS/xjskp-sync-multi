import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { readDryrunSourceBundle } from "./fixtures/dryrun-source-bundle.mjs";

// 本文件从 work/inspect-garden-cycle.test.mjs（17894 行）按业务域拆出：网关同步合并、WebSocket 重连、单样本校验守卫。
// 只搬位置：测试名、断言与夹具调用逐字未改（改测试名会让验收基准对不上）。
// 共用夹具在 work/fixtures/cycle-test-helpers.mjs。

test("mergeAccountGatewaySync preserves the gateway's newest resident-order state", async () => {
  const { mergeAccountGatewaySync } = await import(
    `./inspect-garden-dryrun.mjs?gateway-order-reconcile=${Date.now()}`,
  );
  const callerSync = {
    callerOnly: { marker: "retain" },
    $usrTot: { data: { lvl: 19, lvlExp: 90, nextExp: 100 } },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { finishCnt: 2, cTime: "old-satin", isVideo: 0 },
        orderDecorate: { finishCnt: 2, cTime: "old-decorate", isVideo: 0 },
      },
    },
    orderCustomerTot: {
      orderCustomer: { orderMap: {} },
    },
  };
  const gatewaySync = {
    $usrTot: { data: { lvl: 19, lvlExp: 95, nextExp: 100 } },
    orderFlowerTot: {
      orderFlower: {
        orderSatin: { finishCnt: 3, cTime: "new-satin", isVideo: 1 },
        orderDecorate: { finishCnt: 3, cTime: "new-decorate", isVideo: 1 },
      },
    },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: { 9: { npcId: 9, artId: 300101, num: 1 } },
      },
    },
    $experienceGuardState: { armedLevel: 19, breached: false },
  };

  const merged = mergeAccountGatewaySync(callerSync, gatewaySync);

  assert.equal(merged.callerOnly.marker, "retain");
  assert.equal(merged.orderFlowerTot.orderFlower.orderSatin.finishCnt, 3);
  assert.equal(merged.orderFlowerTot.orderFlower.orderSatin.cTime, "new-satin");
  assert.equal(merged.orderFlowerTot.orderFlower.orderDecorate.finishCnt, 3);
  assert.deepEqual(merged.orderCustomerTot.orderCustomer.orderMap, {});
  assert.deepEqual(merged.$experienceGuardState, gatewaySync.$experienceGuardState);
  assert.equal(merged.$usrTot.data.lvlExp, 95);
});

test("successful WebSocket reconnect resumes the loop without a fixed three-second delay", () => {
  // 重连代码正在按功能域拆出模块，所以读「dryrun + import 闭包」的拼接源：
  // 这是「不许再出现固定 3 秒等待」的否定断言，读的范围变大只会更严，不会放宽。
  const source = readDryrunSourceBundle();

  assert.doesNotMatch(
    source,
    /loopReconnectRetry", cycle, seconds: 3[\s\S]{0,120}waitForAutomationDelay\(3000, options\)/,
  );
});

test("ordinary resident single-sample validation requires an isolated one-cycle one-step runtime", async () => {
  const { resolveOrdinaryResidentSingleSampleValidation } = await import(
    `./inspect-garden-dryrun.mjs?ordinary-single-sample-validation=${Date.now()}`
  );
  const isolatedEnv = {
    ORDINARY_RESIDENT_ORDER_SINGLE_SAMPLE: "1",
    ACTION: "auto-loop",
    MAX_CYCLES: "1",
    AUTO_SUBMIT_SPECIAL_ORDERS: "0",
    AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS: "1",
    ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE: "1",
    AUTO_SUBMIT_CUSTOMER_ORDERS: "0",
    AUTO_SUBMIT_PALACE_ORDERS: "0",
    AUTO_SUBMIT_MAIN_TASKS: "0",
    AUTO_HANDLE_TEAM_ORDERS: "0",
    AUTO_HANDLE_GARDEN_LAND: "0",
    AUTO_HANDLE_FLOWER_RACK: "0",
    AUTO_HANDLE_PEARL: "0",
    AUTO_HANDLE_FML_LAND: "0",
    AUTO_HANDLE_FREE_WATER: "0",
    AUTO_HANDLE_WATERWHEEL: "0",
    AUTO_HANDLE_MATERIAL_SHOP: "0",
    AUTO_WATER: "0",
    AUTO_SPEEDUP_FREE: "0",
  };

  assert.equal(
    resolveOrdinaryResidentSingleSampleValidation({}).enabled,
    false,
  );
  assert.deepEqual(
    resolveOrdinaryResidentSingleSampleValidation(isolatedEnv),
    {
      requested: true,
      enabled: true,
      reason: "single-sample-validation",
      bypassSpecialOrderDailyLimit: true,
    },
  );
  for (const unsafeOverride of [
    { MAX_CYCLES: "2" },
    { ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE: "2" },
    { AUTO_SUBMIT_SPECIAL_ORDERS: "1" },
    { AUTO_SUBMIT_CUSTOMER_ORDERS: "1" },
    { AUTO_SUBMIT_PALACE_ORDERS: "1" },
    { AUTO_SUBMIT_MAIN_TASKS: "1" },
    { AUTO_HANDLE_TEAM_ORDERS: "1" },
    { AUTO_HANDLE_GARDEN_LAND: "1" },
    { AUTO_HANDLE_FLOWER_RACK: "1" },
    { AUTO_HANDLE_PEARL: "1" },
    { AUTO_HANDLE_FML_LAND: "1" },
    { AUTO_HANDLE_FREE_WATER: "1" },
    { AUTO_HANDLE_WATERWHEEL: "1" },
    { AUTO_HANDLE_MATERIAL_SHOP: "1" },
    { AUTO_WATER: "1" },
    { AUTO_SPEEDUP_FREE: "1" },
  ]) {
    assert.throws(
      () => resolveOrdinaryResidentSingleSampleValidation({
        ...isolatedEnv,
        ...unsafeOverride,
      }),
      { code: "ORDINARY_RESIDENT_SINGLE_SAMPLE_UNSAFE" },
    );
  }
});
