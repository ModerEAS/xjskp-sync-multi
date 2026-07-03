import test from "node:test";
import assert from "node:assert/strict";

import {
  build3dGraphHtml,
  buildLayered3dGraphData,
} from "./generate-flower-art-graph-3d.mjs";

const sampleGraph = {
  generatedAt: "2026-06-24T00:00:00.000Z",
  source: { configPath: "work/g-data.69b61.text" },
  stats: { artCount: 2, flowerCount: 3, vaseCount: 2, edgeCount: 6, maxSalePrice: 120 },
  flowers: [],
  vases: [],
  arts: [
    {
      id: 300001,
      name: "A",
      label: "A (300001)",
      vaseId: 400001,
      vaseLabel: "Vase A (400001)",
      salePrice: 120,
      saleText: "120 金币",
      flowers: [
        { id: 23001, label: "白百合 (23001)", name: "白百合", need: 2 },
        { id: 23002, label: "康乃馨 (23002)", name: "康乃馨", need: 1 },
      ],
    },
    {
      id: 300002,
      name: "B",
      label: "B (300002)",
      vaseId: 400002,
      vaseLabel: "Vase B (400002)",
      salePrice: 90,
      saleText: "90 金币",
      flowers: [
        { id: 23002, label: "康乃馨 (23002)", name: "康乃馨", need: 1 },
        { id: 23003, label: "铃兰 (23003)", name: "铃兰", need: 3 },
      ],
    },
  ],
};

test("buildLayered3dGraphData creates fixed flower art vase layers", () => {
  const data = buildLayered3dGraphData(sampleGraph);

  assert.equal(data.nodes.filter((node) => node.type === "flower").length, 3);
  assert.equal(data.nodes.filter((node) => node.type === "art").length, 2);
  assert.equal(data.nodes.filter((node) => node.type === "vase").length, 2);
  assert.equal(data.links.length, 6);
  assert.equal(data.nodes.find((node) => node.key === "flower:23001").x, -520);
  assert.equal(data.nodes.find((node) => node.key === "art:300001").x, 0);
  assert.equal(data.nodes.find((node) => node.key === "vase:400001").x, 520);
});

test("build3dGraphHtml emits a Three.js import map and embedded graph data", () => {
  const layered = buildLayered3dGraphData(sampleGraph);
  const html = build3dGraphHtml(layered);

  assert.match(html, /<title>花与花艺三维分层图<\/title>/);
  assert.match(html, /three\/addons\/controls\/OrbitControls\.js/);
  assert.match(html, /id="flower-art-3d-data"/);
  assert.match(html, /layerCount: Object\.keys\(DATA\.layers \|\| \{\}\)\.length/);
});
