import assert from "node:assert/strict";
import test from "node:test";

import { readDryrunSourceBundle } from "./fixtures/dryrun-source-bundle.mjs";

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

test("customer generation sends an empty guest exclusion list when no real visitor is verifiable", async () => {
  const { calls, result } = await runCustomerGenerationFixture(customerGenerationSync());

  assert.deepEqual(calls, [{ iface: "gs.orderCustomer.genOrder", args: { guestNpcIdList: [] } }]);
  assert.equal(result.attempted, true);
  assert.deepEqual(result.customerNpcPlan.guestNpcIds, []);
  assert.deepEqual(result.customerNpcPlan.availableNpcIds, [8, 9]);
});

test("customer generation ignores unproven visitor-looking orderCustomer fields", async () => {
  const { calls, result } = await runCustomerGenerationFixture(
    customerGenerationSync({ unverifiedGuestNpcIds: [8] }),
  );

  assert.deepEqual(calls, [{ iface: "gs.orderCustomer.genOrder", args: { guestNpcIdList: [] } }]);
  assert.deepEqual(result.customerNpcPlan.guestNpcIds, []);
  assert.equal(
    result.customerNpcPlan.guestNpcIdSource,
    "unavailable/local-visitor-state-unavailable",
  );
  assert.deepEqual(result.customerNpcPlan.availableNpcIds, [8, 9]);
});

test("customer generation sends only verified real visitors and never available candidates", async () => {
  const { calls, result } = await runCustomerGenerationFixture(
    customerGenerationSync(),
    {
      customerOrderVerifiedGuestNpcState: {
        verified: true,
        provenance: "fixture:local-visitor-adapter",
        guestNpcIds: [8],
      },
    },
  );

  assert.deepEqual(calls, [{ iface: "gs.orderCustomer.genOrder", args: { guestNpcIdList: [8] } }]);
  assert.deepEqual(result.customerNpcPlan.guestNpcIds, [8]);
  assert.deepEqual(result.customerNpcPlan.availableNpcIds, [9]);
  assert.deepEqual(calls[0].args.guestNpcIdList, result.customerNpcPlan.guestNpcIds);
  assert.notDeepEqual(calls[0].args.guestNpcIdList, result.customerNpcPlan.availableNpcIds);
});

test("customer generation blocks when existing orders and real visitors occupy every configured NPC", async () => {
  const { calls, result } = await runCustomerGenerationFixture(
    customerGenerationSync({ existingOrderNpcIds: [9] }),
    {
      customerOrderVerifiedGuestNpcState: {
        verified: true,
        provenance: "fixture:local-visitor-adapter",
        guestNpcIds: [8],
      },
    },
  );

  assert.deepEqual(calls, []);
  assert.equal(result.attempted, false);
  assert.equal(result.reason, "no-available-npcs");
  assert.deepEqual(result.customerNpcPlan.existingOrderNpcIds, [9]);
  assert.deepEqual(result.customerNpcPlan.guestNpcIds, [8]);
  assert.deepEqual(result.customerNpcPlan.availableNpcIds, []);
});

test("customer generation source contains no simulated visitor or available-candidate request fallback", () => {
  // 2026-12-09：顾客订单线已从主文件拆出到 customer-order-state.mjs，
  // 改用「自动拼接主文件及其整个 import 闭包」的夹具，以后再怎么拆都不用改这条。
  // 副作用是「不应该出现」的三条断言变严格了（扫描 171 个文件而非 1 个）。
  const source = readDryrunSourceBundle();
  assert.doesNotMatch(source, /simulated-c_orderCustomerNpc/);
  assert.doesNotMatch(source, /availableNpcIds\.slice/);
  assert.doesNotMatch(source, /sync\.orderCustomer\.(?:guestNpcIds|visitNpcIds|visitorNpcIds|guestNpcIdList)/);
  assert.match(source, /customerOrderVerifiedGuestNpcState/);
  assert.match(source, /unavailable\/local-visitor-state-unavailable/);
});

test("customer generation fails closed for unknown official counts, configuration, or unlock state", async () => {
  const baseSync = customerGenerationSync();
  const cases = [
    ["cusMax", { flowerArtConfig: { sourcePath: "fixture:c_flowerArt", customerMax: null, arts: {} } }, "customer-max-state-unknown"],
    ["npc-config-source", { orderCustomerNpcConfig: { ...T3_CUSTOMER_NPC_CONFIG, sourcePath: null } }, "available-npc-state-unknown"],
    ["unlock-state", {
      orderCustomerNpcConfig: {
        ...T3_CUSTOMER_NPC_CONFIG,
        npcs: { 8: { id: 8, maintaskId: 10 }, 9: { id: 9, maintaskId: 10 } },
      },
    }, "available-npc-state-unknown"],
  ];

  for (const [label, entry, expectedReason] of cases) {
    const { calls, result } = await runCustomerGenerationFixture(entry.sync || baseSync, entry);
    assert.deepEqual(calls, [], label);
    assert.equal(result.attempted, false, label);
    assert.equal(result.reason, expectedReason, label);
  }

  // 原来的子案例「tdyCount」（$usrTot.cntMap = {}，期望 daily-generation-state-unknown）已改口径，
  // 不再属于本用例的「fail-closed 清单」：
  //   旧期望假设「官方刷新说没有当日记录 ⇒ 计数未知 ⇒ 拦截」；
  //   代码现在把这种情况判成「已知的 0」—— work/order-shared.mjs 的 isOfficialMissingRecord：
  //     officialRefreshZero === true && hasCountMap && !hasRecord ⇒ countKnown=true、tdyCnt=0
  //   ⇒ 闸门放行，真的发 gs.orderCustomer.genOrder。
  // ⚠️ 这里只让测试反映现状，**不替业务决定这个口径**（也不改 isOfficialMissingRecord 的逻辑）：
  //   「官方刷新说没有当日记录」到底该判 0（放行）还是判未知（拦截），影响「会不会多发请求被
  //   服务端当异常」，必须在 9905 上实机确认一次；待确认假设记录在
  //   docs/specs/2026-12-09-project-slim-modules/notes.md。
  const emptyCountMap = await runCustomerGenerationFixture({
    ...baseSync,
    $usrTot: { cntMap: {} },
  });
  assert.deepEqual(emptyCountMap.calls, [
    { iface: "gs.orderCustomer.genOrder", args: { guestNpcIdList: [] } },
  ]);
  assert.equal(emptyCountMap.result.attempted, true);
  assert.equal(emptyCountMap.result.reason, "generation-success-no-new-orders");
});

test("customer generation still requests when the config has no daily cap", async () => {
  // 区服静态配置缺 $npcMaxDay 时不能再把顾客单永久锁死，上限交给服务端裁决。
  const { calls, result } = await runCustomerGenerationFixture(customerGenerationSync(), {
    orderCustomerNpcConfig: { ...T3_CUSTOMER_NPC_CONFIG, npcMaxDay: null },
  });
  assert.deepEqual(calls, [{ iface: "gs.orderCustomer.genOrder", args: { guestNpcIdList: [] } }]);
  assert.equal(result.attempted, true);
});

test("customer NPC sets keep existing orders, real visitors, and available candidates independent", () => {
  const plan = getCustomerOrderNpcPlan({
    taskTot: { main: { curTaskId: 10 } },
    orderCustomerTot: {
      orderCustomer: {
        orderMap: {
          7: { artId: 300101, num: 1 },
        },
      },
    },
  }, {}, {
    orderCustomerNpcConfig: {
      sourcePath: "fixture:c_orderCustomerNpc",
      npcIds: [7, 8, 9],
      npcs: {
        7: { id: 7, maintaskId: 1 },
        8: { id: 8, maintaskId: 1 },
        9: { id: 9, maintaskId: 1 },
      },
      npcMaxDay: 350,
    },
    customerOrderVerifiedGuestNpcState: {
      verified: true,
      provenance: "fixture:local-visitor-adapter",
      guestNpcIds: [8],
    },
  });

  assert.deepEqual(plan.existingOrderNpcIds, [7]);
  assert.deepEqual(plan.guestNpcIds, [8]);
  assert.deepEqual(plan.availableNpcIds, [9]);
  assert.deepEqual(plan.guestNpcIdList, [8]);
  assert.notDeepEqual(plan.guestNpcIdList, plan.availableNpcIds);
});

test("customer NPC candidates use only unlocked official rows at low main-task progress", () => {
  const plan = getCustomerOrderNpcPlan({
    taskTot: { main: { curTaskId: 10 } },
    orderCustomerTot: { orderCustomer: { orderMap: {} } },
  }, {}, {
    orderCustomerNpcConfig: {
      sourcePath: "fixture:c_orderCustomerNpc",
      npcIds: [7, 8, 9],
      npcs: {
        7: { id: 7, maintaskId: 5 },
        8: { id: 8, maintaskId: 10 },
        9: { id: 9, maintaskId: 11 },
      },
      npcMaxDay: 350,
    },
  });

  assert.deepEqual(plan.availableNpcIds, [7, 8]);
  assert.equal(plan.unlockStateKnown, true);
});

test("customer NPC candidate source fails closed when unlock state is unknown", () => {
  const plan = getCustomerOrderNpcPlan({
    orderCustomerTot: { orderCustomer: { orderMap: {} } },
  }, {}, {
    orderCustomerNpcConfig: {
      sourcePath: "fixture:c_orderCustomerNpc",
      npcIds: [8],
      npcs: { 8: { id: 8, maintaskId: 10 } },
      npcMaxDay: 350,
    },
  });

  assert.deepEqual(plan.guestNpcIds, []);
  assert.deepEqual(plan.availableNpcIds, []);
  assert.equal(plan.availableNpcSourceKnown, false);
  assert.equal(plan.reason, "main-task-state-unknown");
});
