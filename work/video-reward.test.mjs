import test from "node:test";
import assert from "node:assert/strict";
import {
  buildShareArgs,
  claimShareReward,
  parseShareIdList,
  isVideoShareEnabled,
  SHARE_IFACE,
  collectVideoOrderCandidates,
  claimOrderVideoReward,
  isVideoOrderRewardEnabled,
  ORDER_VIDEO_IFACES,
  isFreeGiftbag,
  collectFreeGiftbags,
  parseRecordMap,
  claimFreeGiftbag,
  buildShareExt,
  buildShareExtVariants,
  SHARE_EXT_REQUIREMENTS,
  VIDEO_REWARD_SETTING_ENTRIES,
  resolveVideoRewardEntryEnabled,
  resolveVideoRewardSettings,
} from "./video-reward.mjs";

test("buildShareArgs always sends opType 1 and keeps explicit ext", () => {
  assert.deepEqual(buildShareArgs(9), { shareId: 9, ext: { opType: 1 } });
  assert.deepEqual(buildShareArgs("11", { id: 3 }), { shareId: 11, ext: { opType: 1, id: 3 } });
  assert.deepEqual(buildShareArgs(5, { opType: 2 }), { shareId: 5, ext: { opType: 2 } });
});

test("buildShareArgs rejects invalid ids", () => {
  assert.throws(() => buildShareArgs(0));
  assert.throws(() => buildShareArgs("x"));
});

test("parseShareIdList ignores junk", () => {
  assert.deepEqual(parseShareIdList("9,11; 34 0 x"), [9, 11, 34]);
  assert.deepEqual(parseShareIdList(""), []);
  assert.deepEqual(parseShareIdList(undefined), []);
});

test("isVideoShareEnabled reads the env flag", () => {
  assert.equal(isVideoShareEnabled({ AUTO_CLAIM_VIDEO_SHARE: "1" }), true);
  assert.equal(isVideoShareEnabled({}), false);
});

test("claimShareReward calls gs.usr.share and reports success", async () => {
  const calls = [];
  const logs = [];
  const result = await claimShareReward({
    shareId: 9,
    request: async (iface, args, message) => {
      calls.push({ iface, args, message });
      return { value: { ok: 1 }, dsName: "gs.usr.share" };
    },
    log: (entry) => logs.push(entry),
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].iface, SHARE_IFACE);
  assert.deepEqual(calls[0].args, { shareId: 9, ext: { opType: 1 } });
  assert.equal(result.ok, true);
  assert.equal(logs[0].step, "videoShareClaim");
});

test("claimShareReward swallows errors and logs them", async () => {
  const logs = [];
  const result = await claimShareReward({
    shareId: 11,
    request: async () => { throw new Error("boom"); },
    log: (entry) => logs.push(entry),
  });
  assert.equal(result.ok, false);
  assert.equal(logs[0].step, "videoShareClaimFailed");
  assert.match(logs[0].message, /boom/);
});
test("buildShareExtVariants covers both receiveIdx slots for shareId 13 and pins shareId 14 to id 1", () => {
  // 13「中午/晚上水滴补领」：客户端 UT.share(13,{opType:1,id:receiveIdx})，receiveIdx 取 0/1。
  assert.deepEqual(buildShareExtVariants(13), [
    { ext: { opType: 1, id: 0 }, idSource: "default-candidate" },
    { ext: { opType: 1, id: 1 }, idSource: "default-candidate" },
  ]);
  // 14「公会视频建设」：客户端写死 id=1。
  assert.deepEqual(buildShareExtVariants(14), [
    { ext: { opType: 1, id: 1 }, idSource: "default-candidate" },
  ]);
  // 无 id 要求的入口保持单一 {opType:1}。
  for (const shareId of [9, 10, 11, 8, 15]) {
    assert.deepEqual(buildShareExtVariants(shareId), [
      { ext: { opType: 1 }, idSource: "none" },
    ]);
  }
  // 显式指定 id 时不做候选展开（覆盖客户端两档之外的自定义值）。
  assert.deepEqual(buildShareExtVariants(13, { id: 1 }), [
    { ext: { opType: 1, id: 1 }, idSource: "explicit" },
  ]);
});

test("video reward settings entries cover exactly the 7 audited share entries", () => {
  assert.deepEqual(Object.keys(VIDEO_REWARD_SETTING_ENTRIES), [
    "claimShopGiftbagYuanbaoVideo",
    "claimShopGiftbagWaterVideo",
    "claimWaterwheelVideoReward",
    "claimPearlVideoReward",
    "claimDoubleGoldVideo",
    "claimWaterSupplementVideo",
    "claimGuildVideoReward",
  ]);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(VIDEO_REWARD_SETTING_ENTRIES).map(([key, entry]) => [key, entry.shareId]),
    ),
    {
      claimShopGiftbagYuanbaoVideo: 8,
      claimShopGiftbagWaterVideo: 15,
      claimWaterwheelVideoReward: 9,
      claimPearlVideoReward: 10,
      claimDoubleGoldVideo: 11,
      claimWaterSupplementVideo: 13,
      claimGuildVideoReward: 14,
    },
  );
  assert.equal(
    Object.values(VIDEO_REWARD_SETTING_ENTRIES).filter((e) => e.kind === "giftbag").length,
    2,
  );
  assert.equal(
    Object.values(VIDEO_REWARD_SETTING_ENTRIES).filter((e) => e.kind === "share").length,
    5,
  );
});

test("video reward switches are on by default and profile settings win over env", () => {
  // 1) 默认：全开（2026-12-08 用户决定，控制台逐项关闭）。
  const defaults = resolveVideoRewardSettings({ settings: {}, env: {} });
  for (const [key, value] of Object.entries(defaults)) {
    assert.deepEqual(value, { enabled: true, source: "default" }, key);
  }
  assert.equal(
    Object.values(defaults).filter((value) => value.enabled).length,
    Object.keys(VIDEO_REWARD_SETTING_ENTRIES).length,
  );
  // 2) 账号设置显式开启 => 开启；显式关闭 => 关闭（即使 env 兜底为 1）。
  for (const key of Object.keys(VIDEO_REWARD_SETTING_ENTRIES)) {
    const envKey = VIDEO_REWARD_SETTING_ENTRIES[key].envKey;
    assert.deepEqual(
      resolveVideoRewardEntryEnabled(key, { settings: { [key]: true }, env: {} }),
      { enabled: true, source: "profile-setting" },
    );
    assert.deepEqual(
      resolveVideoRewardEntryEnabled(key, { settings: { [key]: false }, env: { [envKey]: "1" } }),
      { enabled: false, source: "profile-setting" },
    );
    // 3) 账号设置 undefined => env 兜底。
    assert.deepEqual(
      resolveVideoRewardEntryEnabled(key, { settings: {}, env: { [envKey]: "1" } }),
      { enabled: true, source: "env" },
    );
    // env 为 "0" 且账号设置缺省 => 走默认（开启）；env 只作为"打开"的兜底。
    assert.deepEqual(
      resolveVideoRewardEntryEnabled(key, { settings: {}, env: { [envKey]: "0" } }),
      { enabled: true, source: "default" },
    );
  }
});

test("collectVideoOrderCandidates picks only video orders with boxId", () => {
  const status = {
    ordinary: { orders: [
      { boxId: 101, isVideo: true, videoRwd: { a: 1 } },
      { boxId: 102, isVideo: false },
      { boxId: 101, isVideo: true },
      { isVideo: true },
      { boxId: 103, isVideo: true, status: "video" },
    ] },
    satin: { orders: [{ boxId: 201, isVideo: true }] },
    decorate: { orders: null },
  };
  const out = collectVideoOrderCandidates(status);
  assert.deepEqual(out.map((o) => o.target), [101, 103, 201]);
});

test("collectVideoOrderCandidates tolerates missing status", () => {
  assert.deepEqual(collectVideoOrderCandidates(undefined), []);
  assert.deepEqual(collectVideoOrderCandidates({}), []);
});

test("claimOrderVideoReward sends recvOrderRwd with target", async () => {
  const calls = [];
  const logs = [];
  const res = await claimOrderVideoReward({
    target: 101,
    request: async (iface, args) => { calls.push({ iface, args }); return { dsName: "gs.orderFlower.recvOrderRwd" }; },
    log: (e) => logs.push(e),
  });
  assert.equal(calls[0].iface, ORDER_VIDEO_IFACES.recvOrderRwd);
  assert.deepEqual(calls[0].args, { target: 101 });
  assert.equal(res.ok, true);
  assert.equal(logs[0].step, "videoOrderClaim");
});

test("claimOrderVideoReward rejects invalid target", async () => {
  await assert.rejects(() => claimOrderVideoReward({ target: -1, request: async () => ({}) }));
});

test("isVideoOrderRewardEnabled reads env", () => {
  assert.equal(isVideoOrderRewardEnabled({ AUTO_CLAIM_VIDEO_ORDER: "1" }), true);
  assert.equal(isVideoOrderRewardEnabled({}), false);
});
test("isFreeGiftbag only accepts type 1 with shareId", () => {
  assert.equal(isFreeGiftbag({ type: 1, shareId: 8 }), true);
  assert.equal(isFreeGiftbag({ type: 2, shareId: 8 }), false);
  assert.equal(isFreeGiftbag({ type: 1, shareId: 0 }), false);
  assert.equal(isFreeGiftbag(null), false);
});

test("collectFreeGiftbags (legacy contentList) still works when no configRows", () => {
  const state = {
    shopGiftBag: {
      contentList: [
        { shopId: 1, status: 1, shopTmp: { id: 1, type: 1, shareId: 8, items: [[1, 5], [1, 6], [1, 7], [1, 8]], dLimit: ["4"], cd: 7200 } },
        { shopId: 2, status: 3, shopTmp: { id: 2, type: 1, shareId: 8, items: [[1, 5]] } },
        { shopId: 3, status: 1, shopTmp: { id: 3, type: 2, rchgId: 253, items: [[1, 600]] } },
      ],
    },
  };
  const out = collectFreeGiftbags(state);
  assert.equal(out.length, 1);
  assert.equal(out[0].shopId, 1);
  assert.equal(out[0].shareId, 8);
  assert.equal(out[0].yuanbao, 26);
  assert.equal(out[0].dailyLimit, 4);
  assert.equal(out[0].cdSeconds, 7200);
});

// 真实 c_shop_giftbag 的 type=1 行（从 runtime 静态配置解码得到）
function realGiftbagRow(overrides = {}) {
  return {
    type: 1,
    name: "免费元宝礼包",
    icon: "1",
    items: [[1, 5], [1, 6], [1, 7], [1, 8]],
    shareId: 8,
    dLimit: ["4"],
    cd: 7200,
    sort: 99,
    id: 1,
    ...overrides,
  };
}

function enterState(overrides = {}) {
  return {
    uid: 2088422287159905,
    dRecord: { 1: 0 },
    wRecord: {},
    mRecord: {},
    tRecord: {},
    buyTimeRecord: {},
    rTime: "2026-12-08 00:00:00",
    uTime: "2026-12-08 20:00:00",
    cTime: "2026-12-01 00:00:00",
    ...overrides,
  };
}

test("collectFreeGiftbags builds candidates from configRows and filters non-free rows", () => {
  const nowMs = Date.parse("2026-12-08T20:00:00+08:00");
  const configRows = [
    realGiftbagRow(),                                                     // 免费礼包
    realGiftbagRow({ id: 102, type: 2, rchgId: 253, shareId: undefined }), // 付费礼包
    realGiftbagRow({ id: 103, type: 1, shareId: 0 }),                      // type=1 但无 shareId
    realGiftbagRow({ id: 104, type: 1, shareId: 8, dLimit: ["0"] }),       // 当日上限 0 = 售罄
    realGiftbagRow({ id: 105, type: 1, shareId: 8 }),                      // 售罄的极限检查见下条
  ];
  // id=105 用「已领到上限」模拟售罄
  const state = enterState({ dRecord: { 1: 0, 105: 4 } });
  const out = collectFreeGiftbags(state, { configRows, nowMs });
  assert.deepEqual(out.map((bag) => bag.shopId), [1, 104, 105]);
  const byId = new Map(out.map((bag) => [bag.shopId, bag]));
  assert.equal(byId.get(1).yuanbao, 26);
  assert.equal(byId.get(1).shareId, 8);
  assert.equal(byId.get(1).dailyLimit, 4);
  assert.equal(byId.get(1).cdSeconds, 7200);
  assert.equal(byId.get(1).claimable, true);
  // dLimit=0 的行：没有计数规则 -> 剩余未知，但上限为 0 说明不可领
  assert.equal(byId.get(104).dailyLimit, 0);
  assert.equal(byId.get(104).remaining, 0);
  assert.equal(byId.get(104).claimable, false);
  // 已领 4/4 -> 不可领
  assert.equal(byId.get(105).claimedToday, 4);
  assert.equal(byId.get(105).remaining, 0);
  assert.equal(byId.get(105).claimable, false);
});

test("collectFreeGiftbags skips when today's claim count already reaches the limit", () => {
  const nowMs = Date.parse("2026-12-08T20:00:00+08:00");
  const configRows = [realGiftbagRow()];
  const state = enterState({ dRecord: { 1: 4 } });
  const out = collectFreeGiftbags(state, { configRows, nowMs });
  assert.equal(out.length, 1);
  assert.equal(out[0].claimedToday, 4);
  assert.equal(out[0].remaining, 0);
  assert.equal(out[0].claimable, false);
});

test("collectFreeGiftbags treats unparsable dRecord as unknown and stays conservative", () => {
  const nowMs = Date.parse("2026-12-08T20:00:00+08:00");
  const configRows = [realGiftbagRow()];
  const state = enterState({ dRecord: "不是记录表" });
  const out = collectFreeGiftbags(state, { configRows, nowMs });
  assert.equal(out.length, 1);
  assert.equal(out[0].claimedToday, null);
  assert.equal(out[0].remaining, null);
  assert.equal(out[0].remainingKnown, false);
  assert.equal(out[0].recordUnknown, true);
  assert.equal(out[0].recordSource, "unparsable");
  assert.equal(out[0].claimable, false);
});

test("collectFreeGiftbags treats a missing dRecord as absent (client counts 0) not unknown", () => {
  const nowMs = Date.parse("2026-12-08T20:00:00+08:00");
  const configRows = [realGiftbagRow()];
  // 线上实测：enter 返回体是空对象 {}，没有 dRecord 字段。
  // 客户端 (dRecord||{})[shopId]||0 => 0，因此可以领。
  const out = collectFreeGiftbags({}, { configRows, nowMs });
  assert.equal(out.length, 1);
  assert.equal(out[0].claimedToday, 0);
  assert.equal(out[0].remaining, 4);
  assert.equal(out[0].recordUnknown, false);
  assert.equal(out[0].recordSource, "absent");
  assert.equal(out[0].claimable, true);
  // state 为 null/undefined 同样按 absent 处理
  const nullState = collectFreeGiftbags(null, { configRows, nowMs });
  assert.equal(nullState[0].claimable, true);
  assert.equal(nullState[0].recordSource, "absent");
});

test("collectFreeGiftbags skips while the cd from buyTimeRecord has not elapsed", () => {
  const nowMs = Date.parse("2026-12-08T20:00:00+08:00");
  const configRows = [realGiftbagRow()];
  const state = enterState({
    dRecord: { 1: 1 },
    buyTimeRecord: { 1: "2026-12-08 19:00:00" },
    rTime: "2026-12-08 00:00:00",
  });
  const out = collectFreeGiftbags(state, { configRows, nowMs });
  assert.equal(out[0].cdRemainingSeconds, 3600);
  assert.equal(out[0].claimable, false);
  // cd 已过 -> 可领
  const laterMs = Date.parse("2026-12-08T21:30:00+08:00");
  const later = collectFreeGiftbags(state, { configRows, nowMs: laterMs });
  assert.equal(later[0].cdRemainingSeconds, 0);
  assert.equal(later[0].claimable, true);
});

test("collectFreeGiftbags resets today's count when rTime is not today", () => {
  const nowMs = Date.parse("2026-12-08T20:00:00+08:00");
  const configRows = [realGiftbagRow()];
  const state = enterState({ dRecord: { 1: 4 }, rTime: "2026-12-07 21:00:00" });
  const out = collectFreeGiftbags(state, { configRows, nowMs });
  assert.equal(out[0].claimedToday, 0);
  assert.equal(out[0].remaining, 4);
  assert.equal(out[0].claimable, true);
});

test("collectFreeGiftbags understands mini-key (raw) enter payloads", () => {
  const nowMs = Date.parse("2026-12-08T20:00:00+08:00");
  const configRows = [realGiftbagRow()];
  // 未解码时的原始形状：dRecord 在迷你键 "1"，rTime 在 "6"
  const raw = {
    0: 2088422287159905,
    1: { 1: 4 },
    5: {},
    6: "2026-12-08 00:00:00",
  };
  const out = collectFreeGiftbags(raw, { configRows, nowMs });
  assert.equal(out[0].claimedToday, 4);
  assert.equal(out[0].claimable, false);
});

test("parseRecordMap accepts objects, JSON strings and rejects junk", () => {
  assert.deepEqual(parseRecordMap({ 1: 3 }), { 1: 3 });
  assert.deepEqual(parseRecordMap('{"1":3}'), { 1: 3 });
  assert.deepEqual(parseRecordMap(null), {});
  assert.equal(parseRecordMap("坏数据"), null);
  assert.equal(parseRecordMap([1, 2]), null);
});

test("claimFreeGiftbag sends gs.usr.share with ext id", async () => {
  const calls = [];
  const res = await claimFreeGiftbag({
    shopId: 1,
    shareId: 8,
    request: async (iface, args) => { calls.push({ iface, args }); return { dsName: "gs.usr.share" }; },
  });
  assert.equal(calls[0].iface, SHARE_IFACE);
  assert.deepEqual(calls[0].args, { shareId: 8, ext: { opType: 1, id: 1 } });
  assert.equal(res.ok, true);
});

test("claimFreeGiftbag rejects bad ids", async () => {
  await assert.rejects(() => claimFreeGiftbag({ shopId: 0, shareId: 8, request: async () => ({}) }));
  await assert.rejects(() => claimFreeGiftbag({ shopId: 1, shareId: 0, request: async () => ({}) }));
});
test("buildShareExt mirrors the client ext for shareIds that need an id", () => {
  // 9/10/11：客户端只发 { opType: 1 }
  assert.deepEqual(buildShareExt(9), { ext: { opType: 1 }, idSource: "none" });
  assert.deepEqual(buildShareExt(10), { ext: { opType: 1 }, idSource: "none" });
  assert.deepEqual(buildShareExt(11), { ext: { opType: 1 }, idSource: "none" });
  // 13：必须带 id（receiveIdx 0/1），默认取第一个候选
  assert.equal(SHARE_EXT_REQUIREMENTS[13].requiresId, true);
  assert.deepEqual(buildShareExt(13), { ext: { opType: 1, id: 0 }, idSource: "default-candidate" });
  assert.deepEqual(buildShareExt(13, { id: 1 }), { ext: { opType: 1, id: 1 }, idSource: "explicit" });
  // 14：必须带 id = 1
  assert.deepEqual(buildShareExt(14), { ext: { opType: 1, id: 1 }, idSource: "default-candidate" });
  // 显式 id 对其他 shareId 也生效（保持灵活性）
  assert.deepEqual(buildShareExt(9, { id: 3 }), { ext: { opType: 1, id: 3 }, idSource: "explicit" });
});

test("claimShareReward fills in the required ext.id automatically", async () => {
  const calls = [];
  await claimShareReward({
    shareId: 13,
    request: async (iface, args) => { calls.push({ iface, args }); return { dsName: "G.ISyncData" }; },
  });
  assert.deepEqual(calls[0].args, { shareId: 13, ext: { opType: 1, id: 0 } });
  await claimShareReward({
    shareId: 14,
    request: async (iface, args) => { calls.push({ iface, args }); return { dsName: "G.ISyncData" }; },
  });
  assert.deepEqual(calls[1].args, { shareId: 14, ext: { opType: 1, id: 1 } });
  // 显式 ext 时不得被覆盖
  await claimShareReward({
    shareId: 13,
    ext: { opType: 1, id: 7 },
    request: async (iface, args) => { calls.push({ iface, args }); return { dsName: "G.ISyncData" }; },
  });
  assert.deepEqual(calls[2].args, { shareId: 13, ext: { opType: 1, id: 7 } });
});
