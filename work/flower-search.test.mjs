import test from "node:test";
import assert from "node:assert/strict";

import {
  buildFlowerSearchData,
  buildFlowerSearchHtml,
} from "./generate-flower-search.mjs";

const sampleGraphData = {
  generatedAt: "2026-06-24T00:00:00.000Z",
  source: { configPath: "sample-config.json" },
  stats: { artCount: 2, flowerCount: 2, vaseCount: 2, edgeCount: 6, maxSalePrice: 200 },
  flowers: [],
  vases: [],
  arts: [
    {
      id: 300001,
      name: "晨光花篮",
      label: "晨光花篮 (300001)",
      vaseId: 400001,
      vaseName: "藤编花篮",
      vaseLabel: "藤编花篮 (400001)",
      salePrice: 200,
      saleText: "200 金币",
      flowers: [
        { id: 23001, name: "白百合", label: "白百合 (23001)", need: 2 },
        { id: 23002, name: "康乃馨", label: "康乃馨 (23002)", need: 1 },
      ],
    },
    {
      id: 300002,
      name: "暮色瓶花",
      label: "暮色瓶花 (300002)",
      vaseId: 400002,
      vaseName: "青瓷瓶",
      vaseLabel: "青瓷瓶 (400002)",
      salePrice: 120,
      saleText: "120 金币",
      flowers: [
        { id: 23001, name: "白百合", label: "白百合 (23001)", need: 1 },
      ],
    },
  ],
};

const sampleSourceConfig = {
  flowerById: new Map([
    ["23001", {
      id: 23001,
      gld: 18,
      sellRange: [36, 54, 86],
      seedId: 21001,
      culCost: [[1402, 3], [1422, 5]],
    }],
    ["23002", {
      id: 23002,
      gld: 20,
      sellRange: [40, 60, 90],
      seedId: 21002,
      culCost: [[1403, 2]],
    }],
  ]),
  itemById: new Map([
    ["1402", { id: 1402, name: "抑菌剂" }],
    ["1422", { id: 1422, name: "园土" }],
    ["1403", { id: 1403, name: "除螨液" }],
    ["21001", { id: 21001, name: "白百合种子", getWayText: "前往种植" }],
    ["21002", { id: 21002, name: "康乃馨种子", getWayText: "商店购买" }],
  ]),
};

const sampleAccountMaterialData = {
  updatedAt: "2026-06-24 14:47:51",
  summary: { total: 2, missing: 1, ready: 1, unknown: 0 },
  flowers: [
    {
      flowerId: 23001,
      flowerName: "白百合",
      flowerLabel: "白百合 (23001)",
      count: 10,
      lvl: 3,
      cultivated: true,
      cultivatedText: "已培育",
      materialStatus: "missing",
      materialStatusText: "缺少 2",
      totalMissing: 2,
      unknownMaterialCount: 0,
      materials: [
        {
          itemId: 1402,
          itemName: "抑菌剂",
          need: 3,
          have: 1,
          haveText: "1",
          missing: 2,
          missingText: "2",
          status: "missing",
        },
        {
          itemId: 1422,
          itemName: "园土",
          need: 5,
          have: 8,
          haveText: "8",
          missing: 0,
          missingText: "0",
          status: "ready",
        },
      ],
    },
  ],
};

test("static flower search links flowers to arts, vases, prices, and cultivation materials", () => {
  const data = buildFlowerSearchData({
    mode: "static",
    graphData: sampleGraphData,
    sourceConfig: sampleSourceConfig,
  });

  const flower = data.flowers.find((row) => row.flowerId === 23001);

  assert.equal(data.mode, "static");
  assert.equal(flower.flowerName, "白百合");
  assert.equal(flower.flowerGoldPrice, 18);
  assert.equal(flower.sellRangeText, "36 / 54 / 86");
  assert.equal(flower.artCount, 2);
  assert.equal(flower.vaseCount, 2);
  assert.equal(flower.maxArtSalePrice, 200);
  assert.deepEqual(flower.relatedArts.map((art) => art.artId), [300001, 300002]);
  assert.deepEqual(flower.relatedArts.map((art) => art.vaseId), [400001, 400002]);
  assert.deepEqual(flower.materials.map((item) => [item.itemId, item.need]), [[1402, 3], [1422, 5]]);
});

test("account flower search decorates material stock and missing counts", () => {
  const data = buildFlowerSearchData({
    mode: "account",
    graphData: sampleGraphData,
    sourceConfig: sampleSourceConfig,
    accountMaterialData: sampleAccountMaterialData,
  });

  const flower = data.flowers.find((row) => row.flowerId === 23001);
  const material = flower.materials.find((item) => item.itemId === 1402);

  assert.equal(data.mode, "account");
  assert.equal(flower.account.count, 10);
  assert.equal(flower.account.lvl, 3);
  assert.equal(flower.account.materialStatus, "missing");
  assert.equal(material.have, 1);
  assert.equal(material.missing, 2);
  assert.equal(material.status, "missing");
});

test("static flower search does not emit account-only material fields", () => {
  const data = buildFlowerSearchData({
    mode: "static",
    graphData: sampleGraphData,
    sourceConfig: sampleSourceConfig,
  });

  const flower = data.flowers.find((row) => row.flowerId === 23001);

  assert.equal(flower.account, null);
  assert.equal(Object.hasOwn(flower.materials[0], "have"), false);
  assert.equal(Object.hasOwn(flower.materials[0], "missing"), false);
  assert.equal(Object.hasOwn(flower.materials[0], "status"), false);
});

test("flower search text covers flower art vase and material names and ids", () => {
  const data = buildFlowerSearchData({
    mode: "account",
    graphData: sampleGraphData,
    sourceConfig: sampleSourceConfig,
    accountMaterialData: sampleAccountMaterialData,
  });

  const flower = data.flowers.find((row) => row.flowerId === 23001);

  assert.match(flower.searchText, /白百合/);
  assert.match(flower.searchText, /23001/);
  assert.match(flower.searchText, /晨光花篮/);
  assert.match(flower.searchText, /300001/);
  assert.match(flower.searchText, /藤编花篮/);
  assert.match(flower.searchText, /400001/);
  assert.match(flower.searchText, /抑菌剂/);
  assert.match(flower.searchText, /1402/);
});

test("flower search html contains mode-specific account controls", () => {
  const staticData = buildFlowerSearchData({
    mode: "static",
    graphData: sampleGraphData,
    sourceConfig: sampleSourceConfig,
  });
  const accountData = buildFlowerSearchData({
    mode: "account",
    graphData: sampleGraphData,
    sourceConfig: sampleSourceConfig,
    accountMaterialData: sampleAccountMaterialData,
  });

  assert.doesNotMatch(buildFlowerSearchHtml(staticData), /materialFilter/);
  assert.match(buildFlowerSearchHtml(accountData), /materialFilter/);
});

test("generate-flower-material-search can be dynamically imported without argv path", async () => {
  const previousArgv = process.argv[1];
  delete process.argv[1];
  try {
    const mod = await import(`./generate-flower-material-search.mjs?import-test=${Date.now()}`);
    assert.equal(typeof mod.buildFlowerMaterialSearchData, "function");
  } finally {
    if (previousArgv === undefined) delete process.argv[1];
    else process.argv[1] = previousArgv;
  }
});

test("flower material search records the default static config path", async () => {
  const mod = await import(`./generate-flower-material-search.mjs?default-config-test=${Date.now()}`);
  const data = mod.buildFlowerMaterialSearchData({ statusPath: "outputs/does-not-exist.json" });

  assert.match(data.configPath, /work[\\/]g-data\.[0-9a-f]+\.text$/i);
});
