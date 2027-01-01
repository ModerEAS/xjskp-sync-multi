import test from "node:test";
import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { auditGameDataCompatibility } from "./game-data-compatibility.mjs";

test("current production data passes all registered production loaders", () => {
  const configPath = path.resolve("work", "g-data.2f3f6.text");
  const result = auditGameDataCompatibility({
    baselinePath: configPath,
    candidatePath: configPath,
    dataVersion: "2f3f6",
  });
  assert.equal(result.status, "compatible");
  assert.equal(result.loaderAudit.loaderCount, 17);
  assert.equal(Object.keys(result.flowerNames).length > 0, true);
});

test("auditGameDataCompatibility accepts safe flower and flower-art additions", async (t) => {
  const { baselinePath, candidatePath } = await writePair(t, baseConfig(), (candidate) => {
    candidate.c_item.list[0].v[23002] = { name: "白玫瑰", bType: 2 };
    candidate.c_flower.list[0].v[23002] = { seedId: 12002, eliteId: 13002 };
    candidate.c_item.list[0].v[12002] = { name: "白玫瑰种子", bType: 1 };
    candidate.c_item.list[0].v[13002] = { name: "白玫瑰精华", bType: 1 };
    candidate.c_flowerArt.list[0].v[30002] = { flowers: [23001, 23002], vase: 40001 };
  });

  const result = auditGameDataCompatibility({
    baselinePath,
    candidatePath,
    dataVersion: "abc12",
    requiredTables: ["c_item", "c_flower", "c_flowerArt", "c_flowerVase"],
    businessLoaderAudit: passingLoaders,
  });

  assert.equal(result.status, "compatible");
  assert.equal(result.flowerNames[23002], "白玫瑰");
  assert.equal(result.diff.tables.c_flower.addedIds.includes(23002), true);
});

test("auditGameDataCompatibility blocks missing tables and dependent field type changes", async (t) => {
  const missing = await writePair(t, baseConfig(), (candidate) => delete candidate.c_flowerArt);
  assert.equal(audit(missing).status, "incompatible");
  assert.equal(audit(missing).reasons.includes("missing-table:c_flowerArt"), true);

  const changed = await writePair(t, baseConfig(), (candidate) => {
    candidate.c_flower.list[0].v[23001].seedId = { itemId: 12001 };
  });
  const changedResult = audit(changed);
  assert.equal(changedResult.status, "incompatible");
  assert.equal(changedResult.reasons.some((reason) => reason.includes("type-changed:c_flower.seedId")), true);
});

test("auditGameDataCompatibility verifies candidate filename, bytes, and sha256 evidence", async (t) => {
  const pair = await writePair(t, baseConfig(), () => {});
  const result = auditGameDataCompatibility({
    ...pair,
    dataVersion: "abc12",
    expectedBytes: 1,
    expectedSha256: "0".repeat(64),
    requiredTables: ["c_item", "c_flower", "c_flowerArt", "c_flowerVase"],
    businessLoaderAudit: passingLoaders,
  });
  assert.equal(result.status, "incompatible");
  assert.equal(result.reasons.some((reason) => reason.startsWith("file-size-mismatch:")), true);
  assert.equal(result.reasons.includes("file-hash-mismatch"), true);
});

test("auditGameDataCompatibility blocks broken flower, flower-art, and vase references", async (t) => {
  const pair = await writePair(t, baseConfig(), (candidate) => {
    candidate.c_flower.list[0].v[23001].seedId = 99999;
    candidate.c_flowerArt.list[0].v[30001].flowers = [88888];
    candidate.c_flowerArt.list[0].v[30001].vase = 77777;
  });
  const result = audit(pair);

  assert.equal(result.status, "incompatible");
  assert.equal(result.reasons.some((reason) => reason.includes("missing-item-reference:c_flower.seedId:99999")), true);
  assert.equal(result.reasons.some((reason) => reason.includes("missing-flower-reference:c_flowerArt.flowers:88888")), true);
  assert.equal(result.reasons.some((reason) => reason.includes("missing-vase-reference:c_flowerArt.vase:77777")), true);
});

test("auditGameDataCompatibility blocks loader failures and routes encoding changes to manual review", async (t) => {
  const pair = await writePair(t, baseConfig(), (candidate) => {
    candidate.c_flower.f = true;
  });
  const manual = auditGameDataCompatibility({
    baselinePath: pair.baselinePath,
    candidatePath: pair.candidatePath,
    dataVersion: "abc12",
    requiredTables: ["c_item", "c_flower", "c_flowerArt", "c_flowerVase"],
    businessLoaderAudit: passingLoaders,
  });
  assert.equal(manual.status, "manual-review");
  assert.equal(manual.reasons.includes("encoding-changed:c_flower"), true);

  const failedLoader = auditGameDataCompatibility({
    baselinePath: pair.baselinePath,
    candidatePath: pair.candidatePath,
    dataVersion: "abc12",
    requiredTables: ["c_item", "c_flower", "c_flowerArt", "c_flowerVase"],
    businessLoaderAudit: () => ({
      compatible: false,
      loaderCount: 1,
      results: [{ name: "teamOrder", compatible: false, reasons: ["orders-empty"] }],
    }),
  });
  assert.equal(failedLoader.status, "incompatible");
  assert.equal(failedLoader.reasons.includes("loader-failed:teamOrder:orders-empty"), true);
});

test("auditGameDataCompatibility routes explicit team-order code coupling changes to manual review", async (t) => {
  const baseline = baseConfig();
  baseline.c_orderTeam = table({
    "-1": { $orderTeamTime: 50, $orderMax: 160, $orderMaxSecond: 4 },
    1: { flowerNum: 2, magnification: 1 },
  });
  const pair = await writePair(t, baseline, (candidate) => {
    candidate.c_orderTeam.list[0].v["-1"].$orderMaxSecond = 5;
  });
  const result = auditGameDataCompatibility({
    ...pair,
    dataVersion: "abc12",
    requiredTables: ["c_item", "c_flower", "c_flowerArt", "c_flowerVase", "c_orderTeam"],
    businessLoaderAudit: passingLoaders,
  });
  assert.equal(result.status, "manual-review");
  assert.equal(result.reasons.includes("code-coupling-changed:c_orderTeam.$orderMaxSecond"), true);
});

test("auditGameDataCompatibility records c_orderCustomerNpc npcMaxDay addition as compatible", async (t) => {
  const baseline = baseConfig();
  baseline.c_orderCustomerNpc = table({
    "-1": {
      "$npcId": [1, 2],
      "$createCd": [60, 120],
      "$createNum": [1, 2],
      "$npcMax": 2,
      "$firstNPC": 1,
    },
  });
  const pair = await writePair(t, baseline, (candidate) => {
    candidate.c_orderCustomerNpc.list[0].v["-1"].$npcMaxDay = 350;
    candidate.c_orderCustomerNpc.colMap.$npcMaxDay = "$npcMaxDay";
  });

  const result = auditGameDataCompatibility({
    ...pair,
    dataVersion: "abc12",
    requiredTables: ["c_item", "c_flower", "c_flowerArt", "c_flowerVase", "c_orderCustomerNpc"],
    businessLoaderAudit: passingLoaders,
  });

  assert.equal(result.status, "compatible");
  assert.deepEqual(result.diff.tables.c_orderCustomerNpc.changedFields, [
    { id: -1, fields: ["$npcMaxDay"] },
  ]);
});

test("auditGameDataCompatibility accepts a closed whole-outfit to top-and-bottom migration", async (t) => {
  const baseline = baseConfig();
  baseline.c_item.list[0].v[12040065] = { name: "套装整套", bType: 0 };
  baseline.c_fashionUnit = table({
    12040065: { unit: 20, suitId: 10065, baseAdd: [[1, 25600]] },
  });
  baseline.c_fashionSuit = table({
    10065: { unitId: [12040065], suitNeed: [1] },
  });
  const pair = await writePair(t, baseline, (candidate) => {
    delete candidate.c_item.list[0].v[12040065];
    delete candidate.c_fashionUnit.list[0].v[12040065];
    candidate.c_item.list[0].v[12140065] = { name: "上衣", bType: 0 };
    candidate.c_item.list[0].v[12240065] = { name: "下衣", bType: 0 };
    candidate.c_fashionUnit.list[0].v[12140065] = { unit: 21, suitId: 10065, baseAdd: [[1, 12800]] };
    candidate.c_fashionUnit.list[0].v[12240065] = { unit: 22, suitId: 10065, baseAdd: [[1, 12000]] };
    candidate.c_fashionSuit.list[0].v[10065].unitId = [12140065, 12240065];
    candidate.c_fashionSuit.list[0].v[10065].suitNeed = [1, 2];
  });
  const result = auditGameDataCompatibility({
    ...pair,
    dataVersion: "abc12",
    requiredTables: ["c_item", "c_flower", "c_flowerArt", "c_flowerVase", "c_fashionSuit"],
    businessLoaderAudit: passingLoaders,
  });
  assert.equal(result.status, "compatible");
  assert.equal(result.reasons.includes("critical-id-removed:c_item:12040065"), false);
  assert.equal(
    result.diff.tables.c_fashionSuit.changedFields.some((row) => row.id === 10065 && row.fields.includes("unitId")),
    true,
  );
});

test("auditGameDataCompatibility rejects dangling fashion references and keeps ordinary removals manual", async (t) => {
  const baseline = baseConfig();
  baseline.c_item.list[0].v[10] = { name: "旧物品", bType: 0 };
  baseline.c_fashionSuit = table({ 1: { unitId: [10] } });
  const dangling = await writePair(t, baseline, (candidate) => delete candidate.c_item.list[0].v[10]);
  const danglingResult = auditGameDataCompatibility({
    ...dangling,
    dataVersion: "abc12",
    requiredTables: ["c_item", "c_flower", "c_flowerArt", "c_flowerVase", "c_fashionSuit"],
    businessLoaderAudit: passingLoaders,
  });
  assert.equal(danglingResult.status, "incompatible");
  assert.equal(danglingResult.reasons.includes("missing-item-reference:c_fashionSuit.unitId:10"), true);

  const ordinary = await writePair(t, baseConfig(), (candidate) => delete candidate.c_item.list[0].v[12001]);
  const ordinaryResult = audit(ordinary);
  assert.equal(ordinaryResult.status, "incompatible");
  assert.equal(ordinaryResult.reasons.includes("missing-item-reference:c_flower.seedId:12001"), true);
  assert.equal(ordinaryResult.reasons.includes("critical-id-removed:c_item:12001"), false);
});

test("auditGameDataCompatibility preserves explicitly declared source-critical item ids", async (t) => {
  const baseline = baseConfig();
  baseline.c_item.list[0].v[99] = { name: "源码硬依赖", bType: 0 };
  const pair = await writePair(t, baseline, (candidate) => delete candidate.c_item.list[0].v[99]);
  const result = auditGameDataCompatibility({
    ...pair,
    dataVersion: "abc12",
    requiredTables: ["c_item", "c_flower", "c_flowerArt", "c_flowerVase"],
    businessLoaderAudit: passingLoaders,
    codeCriticalIds: { c_item: [99] },
  });
  assert.equal(result.status, "incompatible");
  assert.equal(result.reasons.includes("critical-id-removed:c_item:99"), true);
});

test("auditGameDataCompatibility treats unreferenced getWay-only c_item stubs as reviewed safe removals", async (t) => {
  // 真实案例（1f288 -> 970f2）：c_item 200005~200008 只有获取途径字段、没有名称/类型，
  // 且全配置没有任何引用；它们是旧活动残留的占位行，移除不影响加载器或奖励。
  const baseline = baseConfig();
  baseline.c_item = table({
    12001: { name: "红玫瑰种子", bType: 1 },
    13001: { name: "红玫瑰精华", bType: 1 },
    23001: { name: "红玫瑰", bType: 2 },
    200005: { getWayText: "流芳花礼", getWays: [224], getWayIcon: [84] },
  });
  const pair = await writePair(t, baseline, (candidate) => {
    delete candidate.c_item.list[0].v[200005];
  });

  const result = audit(pair);
  assert.equal(result.status, "compatible");
  assert.deepEqual(result.diff.tables.c_item.removedIds, [200005]);
  assert.equal(result.reasons.includes("row-removed:c_item:200005"), false);
});

test("auditGameDataCompatibility keeps referenced or named c_item removals in manual review", async (t) => {
  const stubBaseline = baseConfig();
  stubBaseline.c_item = table({
    12001: { name: "红玫瑰种子", bType: 1 },
    13001: { name: "红玫瑰精华", bType: 1 },
    23001: { name: "红玫瑰", bType: 2 },
    200006: { getWayText: "时光召回", getWays: [225], getWayIcon: [84] },
  });
  stubBaseline.c_share = table({ 1: { award: [[200006, 1]] } });
  const referenced = await writePair(t, stubBaseline, (candidate) => {
    delete candidate.c_item.list[0].v[200006];
  });
  const referencedResult = audit(referenced);
  assert.equal(referencedResult.status, "manual-review");
  assert.equal(referencedResult.reasons.includes("row-removed:c_item:200006"), true);

  const namedBaseline = baseConfig();
  namedBaseline.c_item = table({
    12001: { name: "红玫瑰种子", bType: 1 },
    13001: { name: "红玫瑰精华", bType: 1 },
    23001: { name: "红玫瑰", bType: 2 },
    77777: { name: "纪念道具", bType: 0 },
  });
  const named = await writePair(t, namedBaseline, (candidate) => {
    delete candidate.c_item.list[0].v[77777];
  });
  const namedResult = audit(named);
  assert.equal(namedResult.status, "manual-review");
  assert.equal(namedResult.reasons.includes("row-removed:c_item:77777"), true);
});

test("auditGameDataCompatibility treats an empty baseline string as absent when the candidate omits the field", async (t) => {
  // 真实案例（522.0.16 -> 530.0.22）：c_item 3110 在旧数据里 name1 为空串 ""，
  // 新数据给该物品补了正式 name 并直接省略空 name1。空串本来就等于"没有值"，
  // 不能因为字段被省略就判成"字段丢失"挡住整次升级。非空真值被删仍然必须报错。
  const withItemName1 = (name1) => {
    const baseline = baseConfig();
    baseline.c_item = table({
      12001: { name: "红玫瑰种子", bType: 1 },
      13001: { name: "红玫瑰精华", bType: 1 },
      23001: { name: "红玫瑰", bType: 2, name1 },
    });
    // 候选省略 name1 时，colMap 里仍有该列（真实数据即如此），解码结果里字段为空。
    return baseline;
  };
  const omitted = await writePair(t, withItemName1(""), (candidate) => {
    delete candidate.c_item.list[0].v[23001].name1;
  });
  const omittedResult = audit(omitted);
  assert.equal(omittedResult.status, "compatible");
  assert.equal(omittedResult.reasons.includes("missing-field:c_item.name1:23001"), false);

  const lost = await writePair(t, withItemName1("白玫瑰别名"), (candidate) => {
    delete candidate.c_item.list[0].v[23001].name1;
  });
  const lostResult = audit(lost);
  assert.equal(lostResult.status, "incompatible");
  assert.equal(lostResult.reasons.includes("missing-field:c_item.name1:23001"), true);
});

test("auditGameDataCompatibility accepts reviewed retirements of obsolete items but not unknown removals or dangling refs", async (t) => {
  const withRetiredItems = () => {
    const baseline = baseConfig();
    baseline.c_item.list[0].v[11030102] = { name: "套装10102发型", bType: 0, type: 2 };
    baseline.c_item.list[0].v[402009] = { name: "累充·驿站", type: 2 };
    baseline.c_item.list[0].v[1242] = { name: "豪华出师礼", type: 2, bType: 0 };
    return baseline;
  };
  const retired = await writePair(t, withRetiredItems(), (candidate) => {
    delete candidate.c_item.list[0].v[11030102];
    delete candidate.c_item.list[0].v[402009];
    delete candidate.c_item.list[0].v[1242];
  });
  const retiredResult = audit(retired);
  assert.equal(retiredResult.status, "compatible");
  assert.equal(retiredResult.reasons.includes("row-removed:c_item:11030102"), false);
  assert.equal(retiredResult.reasons.includes("row-removed:c_item:402009"), false);
  assert.equal(retiredResult.reasons.includes("row-removed:c_item:1242"), false);

  const dangling = baseConfig();
  dangling.c_item.list[0].v[11030102] = { name: "套装10102发型", bType: 0, type: 2 };
  dangling.c_fashionSuit = table({ 1001: { unitId: [11030102] } });
  const danglingPair = await writePair(t, dangling, (candidate) => {
    delete candidate.c_item.list[0].v[11030102];
  });
  const danglingResult = audit(danglingPair);
  assert.equal(danglingResult.status, "incompatible");
  assert.equal(danglingResult.reasons.includes("missing-item-reference:c_fashionSuit.unitId:11030102"), true);
});

test("auditGameDataCompatibility allows 550.0.7 omission of optional c_flowerVase.coordinate but still flags other missing vase fields", async (t) => {
  // 真实案例（541.0.24 -> 550.0.7）：c_flowerVase 3144 旧值 coordinate=[0,20]，新数据省略该字段；
  // 新加入的若干花瓶同样没有 coordinate，它是可选外观坐标，生产加载器不读取它。
  // 只允许这一个外观字段被省略，其它字段缺失（如 scale）或真值丢失仍必须报 missing-field。
  const withVase = () => {
    const baseline = baseConfig();
    baseline.c_flowerVase = table({ 40001: { flowers: [23001], coordinate: [0, 20], scale: 1 } });
    return baseline;
  };
  const omitted = await writePair(t, withVase(), (candidate) => {
    delete candidate.c_flowerVase.list[0].v[40001].coordinate;
  });
  const omittedResult = audit(omitted);
  assert.equal(omittedResult.status, "compatible");
  assert.equal(omittedResult.reasons.includes("missing-field:c_flowerVase.coordinate:40001"), false);

  const lostScale = await writePair(t, withVase(), (candidate) => {
    delete candidate.c_flowerVase.list[0].v[40001].scale;
  });
  const lostScaleResult = audit(lostScale);
  assert.equal(lostScaleResult.status, "incompatible");
  assert.equal(lostScaleResult.reasons.includes("missing-field:c_flowerVase.scale:40001"), true);
});

function audit(pair) {
  return auditGameDataCompatibility({
    ...pair,
    dataVersion: "abc12",
    requiredTables: ["c_item", "c_flower", "c_flowerArt", "c_flowerVase"],
    businessLoaderAudit: passingLoaders,
  });
}

function passingLoaders() {
  return { compatible: true, loaderCount: 2, results: [
    { name: "flower", compatible: true, reasons: [] },
    { name: "orders", compatible: true, reasons: [] },
  ] };
}

async function writePair(t, baseline, mutate) {
  const rootDir = await fsp.mkdtemp(path.join(os.tmpdir(), "xjskp-compat-"));
  t.after(() => fsp.rm(rootDir, { recursive: true, force: true }));
  const candidate = structuredClone(baseline);
  mutate(candidate);
  const baselinePath = path.join(rootDir, "g-data.aaa11.text");
  const candidatePath = path.join(rootDir, "g-data.abc12.text");
  await fsp.writeFile(baselinePath, JSON.stringify(baseline), "utf8");
  await fsp.writeFile(candidatePath, JSON.stringify(candidate), "utf8");
  return { baselinePath, candidatePath };
}

function baseConfig() {
  return {
    c_item: table({
      12001: { name: "红玫瑰种子", bType: 1 },
      13001: { name: "红玫瑰精华", bType: 1 },
      23001: { name: "红玫瑰", bType: 2 },
    }),
    c_flower: table({ 23001: { seedId: 12001, eliteId: 13001 } }),
    c_flowerArt: table({ 30001: { flowers: [23001], vase: 40001 } }),
    c_flowerVase: table({ 40001: { flowers: [23001] } }),
  };
}

function table(rows) {
  const fields = new Set(Object.values(rows).flatMap(Object.keys));
  return {
    colMap: Object.fromEntries([["$", "id"], ...[...fields].map((field) => [field, field])]),
    list: [{ v: rows }],
  };
}
