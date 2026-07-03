# 3D Flower Art Graph Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a separate 3D layered network artifact for flower, flower-art, and vase relationships while preserving the existing 2D graph.

**Architecture:** Keep the existing data parser as the source of truth. Export its `buildGraphData` function behind a main guard, then add a new 3D generator that converts the parsed graph into three fixed x-axis layers and renders it with Three.js, OrbitControls, search, type toggles, and one-hop highlighting.

**Tech Stack:** Node.js ESM, existing static config parser, Three.js via browser import map, Node test runner, local static HTTP verification.

---

### Task 1: Test the 3D graph data transform

**Files:**
- Create: `work/flower-art-graph-3d.test.mjs`
- Create: `work/generate-flower-art-graph-3d.mjs`

- [ ] **Step 1: Write the failing test**

```js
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
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test work/flower-art-graph-3d.test.mjs`

Expected: fails with missing module or missing exported function.

### Task 2: Implement the 3D generator

**Files:**
- Modify: `work/generate-flower-art-graph.mjs`
- Create: `work/generate-flower-art-graph-3d.mjs`
- Modify: `package.json`

- [ ] **Step 1: Export existing data builder**

Add `export` to `buildGraphData` and guard `main()` so imports do not regenerate the 2D graph.

- [ ] **Step 2: Build layered 3D data**

Create deterministic node/link output with flower layer at `x=-520`, art layer at `x=0`, vase layer at `x=520`, and generated grid positions on each layer.

- [ ] **Step 3: Build 3D HTML**

Generate `outputs/flower-art-graph-3d.html` with a full-viewport Three.js scene, OrbitControls, search, type toggles, hover tooltip, side inspector, and one-hop highlight.

- [ ] **Step 4: Add npm script**

Add `flower-art-graph-3d` and include both new files in `npm run check`.

### Task 3: Verify and render

**Files:**
- Output: `outputs/flower-art-graph-3d.html`

- [ ] **Step 1: Run unit tests**

Run: `node --test work/flower-art-graph-3d.test.mjs`

- [ ] **Step 2: Run full checks**

Run: `npm run check` and `npm test`.

- [ ] **Step 3: Generate the artifact**

Run: `npm run flower-art-graph-3d`.

- [ ] **Step 4: Browser verify**

Serve the workspace over localhost, open `outputs/flower-art-graph-3d.html`, check desktop and mobile screenshots, verify the canvas is nonblank, and exercise search/click interaction.
