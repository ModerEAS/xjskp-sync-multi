import assert from "node:assert/strict";
import test from "node:test";

import {
  buildOrderStatusDocumentPayload,
  writeOrderStatusDocument,
} from "./order-status-document.mjs";

function makeOrderStatus(overrides = {}) {
  return {
    satin: { exists: true, canFinish: true, isVideo: false, finishCnt: 1 },
    decorate: { exists: false, canFinish: false, isVideo: false },
    customer: {
      // 默认放行全部 1/2/3（mask 7），与 DEFAULT_PROFILE_SETTINGS 一致。
      flowerCurrencySelection: {
        status: "ready",
        reason: "customer-order-flower-currency-release-list",
        releaseMask: 7,
        releaseRewards: [1, 2, 3],
        unknownRewardOrderCount: 0,
        unknownRewardNpcIds: [],
        eligibleNpcIds: [7],
      },
      orders: [
        { npcId: 7, action: "submit", canSubmit: true, canFinish: true },
      ],
      ...overrides.customer,
    },
    palace: { exists: false, canFinish: false },
    ...overrides.orderStatus,
  };
}

test("order status payload exposes skipped unknown-reward customer orders", () => {
  // B1 的可观测性：收益未知的顾客单不再拖垮整批，但必须让用户看见「哪几个 NPC 被跳过」。
  const payload = buildOrderStatusDocumentPayload(makeOrderStatus({
    customer: {
      flowerCurrencySelection: {
        status: "ready",
        reason: "customer-order-flower-currency-release-list",
        releaseMask: 7,
        releaseRewards: [1, 2, 3],
        unknownRewardOrderCount: 2,
        unknownRewardNpcIds: [9, 12],
        eligibleNpcIds: [8],
      },
      orders: [
        { npcId: 8, flowerCurrencyReward: 3, flowerCurrencyDecision: "selected-reward", canFinish: true },
        {
          npcId: 9,
          flowerCurrencyReward: null,
          flowerCurrencyRewardKnown: false,
          flowerCurrencyRewardReason: "flower-currency-pair-missing",
          flowerCurrencyDecision: "fail-closed-unknown-reward",
          actionText: "跳过：花坊币收益未知，保持待处理",
        },
      ],
    },
  }), { runHistory: {}, now: new Date("2026-08-12T01:02:03.000Z") });

  assert.equal(payload.customerOrderRewardRelease.unknownRewardOrderCount, 2);
  assert.deepEqual(payload.customerOrderRewardRelease.unknownRewardNpcIds, [9, 12]);
  assert.equal(payload.customerOrderRewardRelease.status, "ready");
  assert.deepEqual(payload.customerOrderRewardRelease.unknownRewardOrders, [{
    npcId: 9,
    flowerCurrencyRewardReason: "flower-currency-pair-missing",
    flowerCurrencyRewardKnown: false,
    actionText: "跳过：花坊币收益未知，保持待处理",
  }]);
});

test("buildOrderStatusDocumentPayload preserves mappings, rules and injected history", () => {
  const runHistory = { startedAt: "2026-08-12T00:00:00.000Z", customerOrders: [] };
  const payload = buildOrderStatusDocumentPayload(makeOrderStatus(), {
    runHistory,
    now: new Date("2026-08-12T01:02:03.000Z"),
  });
  // 显式投影：花坊币放行状态必须能被用户在 order-status.json 里直接看到，
  // 不能只靠 ...orderStatus 的隐式透传（改上游字段名就静默消失）。
  assert.equal(payload.customerOrderRewardRelease.releaseMask, 7);
  assert.deepEqual(payload.customerOrderRewardRelease.releaseRewards, [1, 2, 3]);

  assert.equal(payload.updatedAt, "2026-08-12 09:02:03");
  assert.equal(payload.runHistory, runHistory);
  assert.deepEqual(payload.mapping, {
    satin: "orderFlowerTot.orderFlower.orderSatin",
    decorate: "orderFlowerTot.orderFlower.orderDecorate",
    customer: "orderCustomerTot.orderCustomer.orderMap",
    palace: "orderPalaceTot.orderPalace",
  });
  assert.match(payload.autoSubmitRule, /canFinish=true/);
  assert.match(payload.customerOrderRule, /temporary out of stock/);
  assert.match(payload.palaceOrderRule, /double gold/);
  assert.equal(Array.isArray(payload.pendingAutoSubmitActions), true);
  assert.equal(Array.isArray(payload.pendingCustomerOrderActions), true);
  assert.equal(Array.isArray(payload.pendingPalaceOrderActions), true);
  assert.equal(payload.satin.exists, true);
});

test("writeOrderStatusDocument keeps explicit path and structured logs", () => {
  const writes = [];
  const logs = [];
  const warnings = [];
  const mkdirs = [];
  const result = writeOrderStatusDocument(makeOrderStatus(), {
    env: {
      STATUS_DOC_DIR: "ignored",
      ORDER_STATUS_JSON_PATH: "custom/order-status.json",
    },
    fsModule: { mkdirSync: (...args) => mkdirs.push(args) },
    runHistory: { customerOrders: [] },
    now: new Date("2026-08-12T01:02:03.000Z"),
    writeStatusArtifacts(files) {
      writes.push(...files);
      return [{ path: files[0].path, ok: true, attempts: 1 }];
    },
    log: (line) => logs.push(JSON.parse(line)),
    warn: (line) => warnings.push(JSON.parse(line)),
  });

  assert.deepEqual(mkdirs, [["ignored", { recursive: true }]]);
  assert.equal(writes[0].path, "custom/order-status.json");
  assert.equal(JSON.parse(writes[0].content).updatedAt, "2026-08-12 09:02:03");
  assert.deepEqual(logs, [{ step: "orderStatusDocumentUpdated", jsonPath: "custom/order-status.json" }]);
  assert.deepEqual(warnings, []);
  assert.equal(result.jsonPath, "custom/order-status.json");
  assert.equal(result.writeResult.ok, true);
});

test("writeOrderStatusDocument reports atomic write failure and still emits updated log", () => {
  const logs = [];
  const warnings = [];
  writeOrderStatusDocument(makeOrderStatus(), {
    env: {},
    fsModule: { mkdirSync() {} },
    runHistory: {},
    now: new Date("2026-08-12T01:02:03.000Z"),
    writeStatusArtifacts(files) {
      return [{
        path: files[0].path,
        ok: false,
        attempts: 5,
        errorCode: "EPERM",
        errorMessage: "locked",
      }];
    },
    log: (line) => logs.push(JSON.parse(line)),
    warn: (line) => warnings.push(JSON.parse(line)),
  });

  assert.deepEqual(warnings, [{
    step: "orderStatusDocumentWriteError",
    path: "outputs/order-status.json",
    attempts: 5,
    errorCode: "EPERM",
    message: "locked",
  }]);
  assert.deepEqual(logs, [{ step: "orderStatusDocumentUpdated", jsonPath: "outputs/order-status.json" }]);
});

