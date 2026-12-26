import assert from "node:assert/strict";
import test from "node:test";

import {
  mergeAuthoritativeWaterDropSync,
  markLocalWaterDropConsumed,
} from "./garden-waterdrop-authority.mjs";
import {
  getWaterDropAuthority,
  getWaterDropStatus,
  isActionableWaterDropAuthority,
} from "./garden-resource-status.mjs";
import { setWaterDropCount } from "./garden-state-time-status.mjs";
import { waterSeededLandGroup } from "./garden-land-plant-line.mjs";

// 定住时钟：以下都是同一进程内的离线序列，不连 ws、不发请求。
const T0 = Date.parse("2026-07-07T06:30:00.000Z");
const RESTORE_MS = 120000;
function at(nowMs, run) {
  const oldNow = Date.now;
  Date.now = () => nowMs;
  try { return run(); } finally { Date.now = oldNow; }
}
function waterExt(lems = T0) {
  return { lems, resetNum: 130, cd: RESTORE_MS, restoreNum: 1, limit: 130 };
}
function serverWaterSync(count, lems = T0) {
  return { $usrTot: { data: { bag: { 7: count }, itemExtMap: { 7: waterExt(lems) } } } };
}
function establishServerWater2(nowMs = T0) {
  return at(nowMs, () => mergeAuthoritativeWaterDropSync({}, serverWaterSync(2), "lazySync", {
    rawSourcePrefix: "lazySync",
    mergedSourcePrefix: "merged",
  }));
}
function sparseRefresh(sync, nowMs) {
  return at(nowMs, () => mergeAuthoritativeWaterDropSync(sync, { $usrTot: { data: { otherField: 1 } } }, "lazySync", {
    rawSourcePrefix: "lazySync",
    mergedSourcePrefix: "merged",
  }));
}
function assertNoAuthoritativeWater(sync, nowMs) {
  const authority = getWaterDropAuthority(sync);
  assert.notEqual(authority.trust, "authoritative");
  assert.equal(isActionableWaterDropAuthority(authority), false);
  assert.equal(authority.serverWaterDropCount, null);
  assert.equal(getWaterDropAuthority(sync).serverWaterDropCount, null);

  assert.ok(nowMs >= 0);
}

test("本地成功耗水2→0后，无water字段的稀疏refresh不得把自然恢复computed 2回升为authoritative", () => {
  const baseline = establishServerWater2();
  assert.equal(getWaterDropAuthority(baseline).trust, "authoritative");
  assert.equal(getWaterDropAuthority(baseline).serverWaterDropCount, 2);
  assert.equal(at(T0, () => getWaterDropStatus(baseline).count), 2);

  // 服务端成功回包不带 water count：业务只把本地水从2扣到0，并留下本地消费标记。
  let local = at(T0, () => setWaterDropCount(baseline, 0, T0));
  local = markLocalWaterDropConsumed(local, "waterSeededBeforePlant");
  assert.equal(at(T0, () => getWaterDropStatus(local).count), 0);
  assertNoAuthoritativeWater(local, T0);

  // 同轮 refresh：即使合并后 getWaterDropStatus 是0，也不能把本地推算出的0当服务端权威。
  const immediate = sparseRefresh(local, T0);
  assert.equal(at(T0, () => getWaterDropStatus(immediate).count), 0);
  assertNoAuthoritativeWater(immediate, T0);

  // 下一轮稀疏 refresh（没有任何服务端 water 字段）：自然恢复算出2，仍不得回升authoritative。
  const nextCycle = T0 + 2 * RESTORE_MS;
  const restored = sparseRefresh(immediate, nextCycle);
  assert.equal(at(nextCycle, () => getWaterDropStatus(restored).count), 2);
  assertNoAuthoritativeWater(restored, nextCycle);
  assert.notEqual(getWaterDropAuthority(restored).serverWaterDropCount, 2);

  // 继续多轮稀疏 refresh 不会绕回authoritative。
  let stillSparse = restored;
  for (let tick = 3; tick <= 5; tick += 1) {
    const nowMs = T0 + tick * RESTORE_MS;
    stillSparse = sparseRefresh(stillSparse, nowMs);
    assertNoAuthoritativeWater(stillSparse, nowMs);
  }
});

test("相邻合法路径：显式服务端 water 字段仍恢复authoritative，且之后computed基线语义不被破坏", () => {
  const restoredAt = T0 + 2 * RESTORE_MS;
  const local = markLocalWaterDropConsumed(at(T0, () => setWaterDropCount(establishServerWater2(), 0, T0)), "waterSeeded");
  const blocked = sparseRefresh(local, restoredAt);
  assertNoAuthoritativeWater(blocked, restoredAt);

  const explicit = at(restoredAt, () => mergeAuthoritativeWaterDropSync(blocked, serverWaterSync(3, restoredAt), "lazySync", {
    rawSourcePrefix: "lazySync",
    mergedSourcePrefix: "merged",
  }));
  const authority = getWaterDropAuthority(explicit);
  assert.equal(authority.trust, "authoritative");
  assert.equal(authority.serverWaterDropCount, 3);
  assert.equal(authority.serverWaterDropReason, "authoritative-water-drop");
  assert.equal(isActionableWaterDropAuthority(authority), true);
  assert.equal(at(restoredAt, () => getWaterDropStatus(explicit).count), 3);

  // 服务端重新给足额明确基线后，下一次没耗水的稀疏 refresh 保持既有恢复语义。
  const after = sparseRefresh(explicit, restoredAt + 1000);
  assert.equal(getWaterDropAuthority(after).trust, "authoritative");
  assert.equal(getWaterDropAuthority(after).serverWaterDropCount, 3);
});

test("实际 water delta 不得被本地消费标记绕过，刷新显式快照后才恢复", () => {
  const local = markLocalWaterDropConsumed(at(T0, () => setWaterDropCount(establishServerWater2(), 0, T0)), "waterSeeded");
  const later = T0 + RESTORE_MS;
  const delta = at(later, () => mergeAuthoritativeWaterDropSync(local, { itemAddChg: { itemMap: { 7: 1 } } }, "lazySync", {
    rawSourcePrefix: "lazySync",
    mergedSourcePrefix: "merged",
  }));
  assertNoAuthoritativeWater(delta, later);

  const explicit = at(later, () => mergeAuthoritativeWaterDropSync(delta, serverWaterSync(1, later), "lazySync", {
    rawSourcePrefix: "lazySync",
    mergedSourcePrefix: "merged",
  }));
  assert.equal(getWaterDropAuthority(explicit).trust, "authoritative");
  assert.equal(getWaterDropAuthority(explicit).serverWaterDropCount, 1);
});

test("未耗水的客户端computed基线仍可建立，新消费标记不外溢到未消费状态", () => {
  // 登录包只有恢复元数据，没有明确 bag；未耗水时仍按既有规则建立 computed 基线。
  const computedLogin = { $usrTot: { data: { itemExtMap: { 7: waterExt(T0 - 2 * RESTORE_MS) } } } };
  const established = at(T0, () => mergeAuthoritativeWaterDropSync({}, computedLogin, "gsLogin", {
    rawSourcePrefix: "gsLogin",
    mergedSourcePrefix: "gsLogin",
  }));
  const authority = getWaterDropAuthority(established);
  assert.equal(authority.trust, "authoritative");
  assert.equal(authority.serverWaterDropCount, 2);
  assert.equal(authority.serverWaterDropReason, "client-computed-server-baseline");
  assert.equal(isActionableWaterDropAuthority(authority), true);

  // 未调用消费标记时，旧有“从computed基线继续refresh”的路径保持原语义。
  const refreshed = sparseRefresh(established, T0 + 1000);
  assert.equal(getWaterDropAuthority(refreshed).trust, "authoritative");
});

test("waterSeededLandGroup真实成功耗水后标失效：下一轮稀疏refresh过不了足额门且不再发water", async () => {
  const oldNow = Date.now;
  const oldAutoWater = process.env.AUTO_WATER;
  Date.now = () => T0;
  process.env.AUTO_WATER = "1";
  try {
    const sync = establishServerWater2();
    const waterCalls = [];
    let lazyCalls = 0;
    const ws = {
      request: async (iface, arg) => {
        if (iface === "gs.usr.lazySync") { lazyCalls += 1; return { value: {} }; }
        if (iface === "gs.usrLand.water") { waterCalls.push(arg.landId); return { value: {} }; }
        return { value: {} };
      },
    };
    const seededGroup = {
      groupKey: "test-group", groupIndex: 0, groupStartId: 1001, groupEndId: 1002,
      seededLandIds: [1001, 1002], requiredWaterCount: 2, actualGroupSize: 2, maxGroupSize: 2,
    };
    const first = await waterSeededLandGroup(ws, "test-token", sync, seededGroup, { phase: "testWater" });
    assert.equal(first.wateredCount, 2);
    assert.deepEqual(waterCalls, [1001, 1002]);
    assert.equal(getWaterDropStatus(first.syncValue, T0).count, 0);
    assertNoAuthoritativeWater(first.syncValue, T0);

    const restoredAt = T0 + 2 * RESTORE_MS;
    const refreshed = sparseRefresh(first.syncValue, restoredAt);
    assert.equal(getWaterDropStatus(refreshed, restoredAt).count, 2);
    assertNoAuthoritativeWater(refreshed, restoredAt);

    Date.now = () => restoredAt;
    const second = await waterSeededLandGroup(ws, "test-token", refreshed, seededGroup, { phase: "nextWater" });
    assert.equal(second.wateredCount, 0);
    assert.equal(second.stopped, true);
    assert.deepEqual(waterCalls, [1001, 1002], "恢复量未获服务端确认时不得通过water足额门再次请求");
    assert.ok(lazyCalls >= 2);
  } finally {
    Date.now = oldNow;
    if (oldAutoWater === undefined) delete process.env.AUTO_WATER; else process.env.AUTO_WATER = oldAutoWater;
  }
});
