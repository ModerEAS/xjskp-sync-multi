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
  parseShareTot,
  readShareDailyLimit,
  isShareQuotaExhausted,
  buildShareQuotaPlan,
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

// ───────────────── 每日额度门控：c_share.limit + shareTot.recvCnt ─────────────────
// 用户动机：「发过了就不要再发一次，不然就要被服务器当做异常处理了」。
// 实测配置（2026-12-09 实解 runtime/game-data/versions/35eb7/g-data.35eb7.text 的 c_share
// 全表 88 行，limitType 全为 1）：4→50、8→20、9→6、10→2、11→999、13→3、14→1、15→10。
const QUOTA_SHARE_ROWS = [
  { id: 4, limit: 50, limitType: 1 },
  { id: 8, limit: 20, limitType: 1, cd: 180 },
  { id: 9, limit: 6, limitType: 1 },
  { id: 10, limit: 2, limitType: 1 },
  { id: 11, limit: 999, limitType: 1 },
  { id: 13, limit: 3, limitType: 1 },
  { id: 14, limit: 1, limitType: 1 },
  { id: 15, limit: 10, limitType: 1, cd: 180 },
];
// 「现在」固定为 2026-12-09 12:00（本地时区），避免用真实时钟写出不稳定断言。
const QUOTA_NOW_MS = new Date(2026, 11, 9, 12, 0, 0).getTime();
const QUOTA_TODAY_UTIME_MS = new Date(2026, 11, 9, 9, 30, 0).getTime();
const QUOTA_YESTERDAY_UTIME_MS = new Date(2026, 11, 8, 23, 50, 0).getTime();

function makeShareRecord(overrides = {}) {
  return {
    tmpId: 9,
    shareCnt: 0,
    recvCnt: 0,
    recvTime: null,
    totCnt: 0,
    uTime: QUOTA_TODAY_UTIME_MS,
    ...overrides,
  };
}

function quotaOf(shareId, record, { shareTot, rows = QUOTA_SHARE_ROWS } = {}) {
  const tot = shareTot || parseShareTot({
    shareTot: { map: record ? { [shareId]: record } : {} },
  });
  return isShareQuotaExhausted(shareId, {
    shareTot: tot,
    limitInfo: readShareDailyLimit(shareId, { configRows: rows }),
    nowMs: QUOTA_NOW_MS,
  });
}

test("parseShareTot 读取 G.IShare 记录（map/list/扁平/迷你键位/JSON 字符串）", () => {
  // map 形状：{map: {shareId: record}}
  const map = parseShareTot({ shareTot: { map: { 9: makeShareRecord({ recvCnt: 3 }) } } });
  assert.deepEqual([map.present, map.parsable, map.source], [true, true, "map"]);
  assert.equal(map.byShareId.get(9).recvCnt, 3);
  assert.equal(map.byShareId.get(9).uTimeMs, QUOTA_TODAY_UTIME_MS);
  // list 形状：{list: [record...]}，shareId 由 tmpId 反推
  const list = parseShareTot({ shareTot: { list: [makeShareRecord({ tmpId: 10, recvCnt: 2 })] } });
  assert.deepEqual([list.source, list.byShareId.get(10).recvCnt], ["list", 2]);
  // 扁平形状：{shareId: record}
  const flat = parseShareTot({ shareTot: { 9: makeShareRecord({ shareCnt: 4 }) } });
  assert.deepEqual([flat.source, flat.byShareId.get(9).shareCnt], ["flat", 4]);
  // G.IShare 迷你键位（Mo.DS setSingle：tmpId:1, shareCnt:2, recvCnt:3, recvTime:4, totCnt:5, uTime:6）
  const mini = parseShareTot({ shareTot: { map: { 9: { 1: 9, 2: 4, 3: 3, 6: QUOTA_TODAY_UTIME_MS } } } });
  assert.deepEqual(
    [mini.byShareId.get(9).recvCnt, mini.byShareId.get(9).shareCnt, mini.byShareId.get(9).miniKeyed],
    [3, 4, true],
  );
  // 条目本身是 JSON 字符串（解码失败时的原样文本）
  const asString = parseShareTot({
    shareTot: { map: { 9: JSON.stringify(makeShareRecord({ recvCnt: 6 })) } },
  });
  assert.equal(asString.byShareId.get(9).recvCnt, 6);
  // 空 shareTot：服务端还没发过任何一次分享 => present 但 0 条记录
  const empty = parseShareTot({ shareTot: {} });
  assert.deepEqual([empty.present, empty.parsable, empty.byShareId.size], [true, true, 0]);
  // 同步包没有 shareTot => unknown（不抛）
  for (const input of [{}, null, undefined, 42]) {
    const parsed = parseShareTot(input);
    assert.deepEqual([parsed.present, parsed.parsable], [false, false]);
    assert.equal(parsed.byShareId.size, 0);
  }
});

test("parseShareTot 对脏数据容错：不抛、字段降级为 null、标记不可解析", () => {
  // 数字字段不可读 => null（未知），不编造 0
  const dirty = parseShareTot({ shareTot: { map: { 9: makeShareRecord({ recvCnt: "abc", uTime: "not-a-date" }) } } });
  assert.equal(dirty.byShareId.get(9).recvCnt, null);
  assert.equal(dirty.byShareId.get(9).uTimeMs, null);
  // 容器里有垃圾条目：可用条目照解析，垃圾计入 dirtyCount
  const mixed = parseShareTot({ shareTot: { map: { 9: makeShareRecord({ recvCnt: 1 }), x: "junk", 10: 42 } } });
  assert.equal(mixed.byShareId.get(9).recvCnt, 1);
  assert.equal(mixed.dirtyCount, 2);
  // 最外层是垃圾 => present 但不可解析
  for (const junk of ["<<garbage>>", 42, true, { map: "nope" }]) {
    const parsed = parseShareTot({ shareTot: junk });
    assert.equal(parsed.present, true);
    assert.equal(parsed.parsable, false);
    assert.equal(parsed.byShareId.size, 0);
  }
});

test("readShareDailyLimit 实解 c_share 上限，并对未知/脏值标注 unknownLimit", () => {
  const expected = { 4: 50, 8: 20, 9: 6, 10: 2, 11: 999, 13: 3, 14: 1, 15: 10 };
  for (const [id, limit] of Object.entries(expected)) {
    const info = readShareDailyLimit(Number(id), { configRows: QUOTA_SHARE_ROWS });
    assert.deepEqual(
      [info.found, info.limit, info.dailyReset, info.unknownLimit, info.reason],
      [true, limit, true, false, "ok"],
      id,
    );
  }
  // limitType 不是 1 => 不按天重置
  const weekly = readShareDailyLimit(9, { configRows: [{ id: 9, limit: 6, limitType: 3 }] });
  assert.deepEqual([weekly.dailyReset, weekly.limitType], [false, 3]);
  // limit = 0 视为不限次（客户端 shareOverRwd 对 0 返回 falsy）
  const unlimited = readShareDailyLimit(9, { configRows: [{ id: 9, limit: 0, limitType: 1 }] });
  assert.deepEqual([unlimited.limit, unlimited.unlimited, unlimited.unknownLimit], [0, true, false]);
  // 配置缺失 / 行缺失 / limit 脏值 / shareId 非法 => 一律 unknownLimit，不抛
  assert.equal(readShareDailyLimit(9, {}).reason, "config-missing");
  assert.equal(readShareDailyLimit(9, { configRows: [] }).reason, "config-missing");
  assert.equal(readShareDailyLimit(999, { configRows: QUOTA_SHARE_ROWS }).reason, "row-missing");
  assert.equal(
    readShareDailyLimit(9, { configRows: [{ id: 9, limit: "x", limitType: 1 }] }).reason,
    "limit-invalid",
  );
  assert.equal(readShareDailyLimit(0, { configRows: QUOTA_SHARE_ROWS }).reason, "share-id-invalid");
  assert.equal(readShareDailyLimit(999, { configRows: QUOTA_SHARE_ROWS }).unknownLimit, true);
});

test("isShareQuotaExhausted：未用尽放行、恰好用尽拦下、超出上限也拦", () => {
  // 额度充足：recvCnt 2 < 6
  const enough = quotaOf(9, makeShareRecord({ recvCnt: 2, shareCnt: 2 }));
  assert.deepEqual(
    [enough.exhausted, enough.reason, enough.usedCount, enough.remaining],
    [false, "ok", 2, 4],
  );
  // 恰好用尽：recvCnt 6 == limit 6（这正是用户说的「发过了就不要再发」）
  const full = quotaOf(9, makeShareRecord({ recvCnt: 6, shareCnt: 6 }));
  assert.deepEqual([full.exhausted, full.reason, full.usedCount, full.remaining], [true, "quota-exhausted", 6, 0]);
  // 超过上限（配置调小 / 服务端多记）同样拦
  const over = quotaOf(9, makeShareRecord({ recvCnt: 9, shareCnt: 9 }));
  assert.deepEqual([over.exhausted, over.usedCount], [true, 9]);
  // shareCnt 比 recvCnt 大：客户端水车/珍珠 UI 用 shareCnt 判，取两者最大值
  const shareCntLeads = quotaOf(9, makeShareRecord({ recvCnt: 1, shareCnt: 6 }));
  assert.deepEqual(
    [shareCntLeads.exhausted, shareCntLeads.usedCount, shareCntLeads.usedSource],
    [true, 6, "shareCnt"],
  );
  // 珍珠 shareId 10：limit 只有 2，领 2 次就停
  assert.equal(quotaOf(10, makeShareRecord({ tmpId: 10, recvCnt: 1 })).exhausted, false);
  assert.equal(quotaOf(10, makeShareRecord({ tmpId: 10, recvCnt: 2 })).exhausted, true);
});

test("isShareQuotaExhausted：limitType=1 跨天归零，uTime 未知则不清零", () => {
  // 昨天 23:50 领满 6 次 => 跨天归零，今天可以重新领
  const yesterday = quotaOf(9, makeShareRecord({ recvCnt: 6, shareCnt: 6, uTime: QUOTA_YESTERDAY_UTIME_MS }));
  assert.deepEqual(
    [yesterday.exhausted, yesterday.crossDayReset, yesterday.usedCount, yesterday.remaining],
    [false, true, 0, 6],
  );
  // uTime 读不到（未知）=> 不认为跨天，继续按 recvCnt 保守拦
  const noUtime = quotaOf(9, makeShareRecord({ recvCnt: 6, uTime: null }));
  assert.deepEqual([noUtime.exhausted, noUtime.crossDayReset], [true, false]);
  // limitType 不是按天重置 => 即使跨天也不清零
  const weekly = isShareQuotaExhausted(9, {
    shareTot: parseShareTot({ shareTot: { map: { 9: makeShareRecord({ recvCnt: 6, uTime: QUOTA_YESTERDAY_UTIME_MS }) } } }),
    limitInfo: readShareDailyLimit(9, { configRows: [{ id: 9, limit: 6, limitType: 3 }] }),
    nowMs: QUOTA_NOW_MS,
  });
  assert.deepEqual([weekly.exhausted, weekly.crossDayReset], [true, false]);
});

test("isShareQuotaExhausted：记录或上限未知时放行（fail-open）并标注原因", () => {
  // 同步包没有 shareTot => 已领次数未知 => 放行
  const noTot = isShareQuotaExhausted(9, {
    shareTot: parseShareTot({}),
    limitInfo: readShareDailyLimit(9, { configRows: QUOTA_SHARE_ROWS }),
    nowMs: QUOTA_NOW_MS,
  });
  assert.deepEqual([noTot.exhausted, noTot.reason, noTot.usageKnown], [false, "unknown-usage", false]);
  // 容器可读但没有该 shareId 的记录 => 客户端 getMb 返回 undefined，按已领 0 次
  const noRecord = isShareQuotaExhausted(9, {
    shareTot: parseShareTot({ shareTot: { map: {} } }),
    limitInfo: readShareDailyLimit(9, { configRows: QUOTA_SHARE_ROWS }),
    nowMs: QUOTA_NOW_MS,
  });
  assert.deepEqual([noRecord.exhausted, noRecord.usedCount, noRecord.usageKnown], [false, 0, true]);
  // 上限读不到 => 放行（不能因为配置缺失就把领取功能永久关死）
  const noLimit = isShareQuotaExhausted(9, {
    shareTot: parseShareTot({ shareTot: { map: { 9: makeShareRecord({ recvCnt: 6 }) } } }),
    nowMs: QUOTA_NOW_MS,
  });
  assert.deepEqual([noLimit.exhausted, noLimit.reason, noLimit.limitKnown], [false, "unknown-limit", false]);
  // limit = 0 => 不限次
  const unlimited = isShareQuotaExhausted(9, {
    shareTot: parseShareTot({ shareTot: { map: { 9: makeShareRecord({ recvCnt: 999 }) } } }),
    limitInfo: readShareDailyLimit(9, { configRows: [{ id: 9, limit: 0, limitType: 1 }] }),
    nowMs: QUOTA_NOW_MS,
  });
  assert.deepEqual([unlimited.exhausted, unlimited.reason], [false, "unlimited"]);
  // 记录存在但两个计数都读不出来 => 已领次数未知 => 放行并标注
  const dirtyRecord = quotaOf(9, makeShareRecord({ recvCnt: "abc", shareCnt: "abc" }));
  assert.deepEqual([dirtyRecord.exhausted, dirtyRecord.reason], [false, "unknown-usage"]);
});

test("buildShareQuotaPlan：多 shareId 混合时只拦已用尽的，并给出可落日志的清单", () => {
  const targets = [
    { shareId: 9, settingKey: "claimWaterwheelVideoReward", source: "default" },
    { shareId: 10, settingKey: "claimPearlVideoReward", source: "default" },
    { shareId: 13, settingKey: "claimWaterSupplementVideo", source: "default" },
    { shareId: 99, settingKey: null, source: "env" },
  ];
  const syncValue = {
    shareTot: {
      map: {
        9: makeShareRecord({ recvCnt: 6, shareCnt: 6 }),   // 水车用满 6 次
        10: makeShareRecord({ tmpId: 10, recvCnt: 5 }),    // 珍珠超过 2 次
        13: makeShareRecord({ tmpId: 13, recvCnt: 1 }),    // 水滴补领 1/3 还能领
      },
    },
  };
  const plan = buildShareQuotaPlan(targets, { syncValue, configRows: QUOTA_SHARE_ROWS, nowMs: QUOTA_NOW_MS });
  // 13 放行；99 没有 c_share 行 => 上限未知 => 放行
  assert.deepEqual(plan.allowed.map((item) => item.shareId), [13, 99]);
  assert.deepEqual(plan.blocked.map((item) => item.shareId), [9, 10]);
  assert.deepEqual(plan.blocked.map((item) => item.reason), ["quota-exhausted", "quota-exhausted"]);
  // 放行项带上额度快照，调用方仍可照旧解构 shareId/settingKey/source
  const allowed13 = plan.allowed[0];
  assert.deepEqual(
    [allowed13.quota.limit, allowed13.quota.usedCount, allowed13.quota.remaining, allowed13.settingKey],
    [3, 1, 2, "claimWaterSupplementVideo"],
  );
  // 日志：两条「额度用尽」+ 一条「上限未知」
  assert.deepEqual(
    plan.logs.map((entry) => entry.step),
    ["videoShareQuotaExhausted", "videoShareQuotaExhausted", "videoShareQuotaUnknown"],
  );
  assert.deepEqual(plan.logs.map((entry) => entry.shareId), [9, 10, 99]);
  assert.deepEqual(plan.logs[1].usedCount, 5);
  assert.equal(plan.logs[2].reason, "unknown-limit");
  assert.deepEqual(
    [plan.summary.checkedCount, plan.summary.blockedCount, plan.summary.unknownCount],
    [4, 2, 1],
  );
  // 同步包整体缺 shareTot：全部放行，并逐个打「已领次数未知」日志
  const noTotPlan = buildShareQuotaPlan(targets, { syncValue: {}, configRows: QUOTA_SHARE_ROWS, nowMs: QUOTA_NOW_MS });
  assert.equal(noTotPlan.allowed.length, 4);
  assert.equal(noTotPlan.blocked.length, 0);
  assert.deepEqual(
    noTotPlan.logs.map((entry) => entry.reason),
    ["unknown-usage", "unknown-usage", "unknown-usage", "unknown-limit"],
  );
  // 空 targets 不炸
  assert.deepEqual(buildShareQuotaPlan([], { syncValue: {} }).allowed, []);
});

