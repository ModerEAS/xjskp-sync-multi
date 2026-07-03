import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { buildGraphData } from "./generate-flower-art-graph.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

const DEFAULT_OUT_PATH = "outputs/flower-art-graph-3d.html";
const LAYER_X = {
  flower: -520,
  art: 0,
  vase: 520,
};
const TYPE_LABELS = {
  flower: "花朵",
  art: "花艺",
  vase: "花瓶",
};

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out") args.out = argv[++i];
    else if (arg === "--config") args.config = argv[++i];
  }
  return args;
}

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeText(value) {
  return String(value ?? "").trim();
}

function searchText(parts) {
  return parts.map((part) => normalizeText(part).toLowerCase()).filter(Boolean).join(" ");
}

function sortByMetricThenId(a, b) {
  return (toNumber(b.degree) - toNumber(a.degree))
    || (toNumber(b.salePrice) - toNumber(a.salePrice))
    || (toNumber(a.id) - toNumber(b.id));
}

function addOrMergeNode(map, node) {
  const existing = map.get(node.key);
  if (!existing) {
    map.set(node.key, { ...node });
    return map.get(node.key);
  }
  existing.degree += node.degree || 0;
  existing.salePrice = Math.max(existing.salePrice || 0, node.salePrice || 0);
  existing.weight = Math.max(existing.weight || 0, node.weight || 0);
  existing.searchText = searchText([existing.searchText, node.searchText]);
  return existing;
}

function assignLayerPositions(nodes, type) {
  const count = nodes.length;
  const cols = Math.max(1, Math.ceil(Math.sqrt(count * 1.35)));
  const rows = Math.max(1, Math.ceil(count / cols));
  const yGap = type === "art" ? 30 : 34;
  const zGap = type === "art" ? 34 : 38;
  const x = LAYER_X[type];

  nodes.sort(sortByMetricThenId);
  nodes.forEach((node, index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    node.x = x;
    node.y = (row - (rows - 1) / 2) * yGap;
    node.z = (col - (cols - 1) / 2) * zGap;
    node.radius = clamp(5 + Math.log1p(node.degree || 1) * 1.8, 5.5, type === "art" ? 16 : 14);
  });

  return { count, rows, cols, x, yGap, zGap };
}

export function buildLayered3dGraphData(graphData) {
  const nodeMap = new Map();
  const links = [];

  for (const art of graphData.arts || []) {
    const artId = toNumber(art.id, null);
    if (!artId) continue;
    const artKey = `art:${artId}`;
    addOrMergeNode(nodeMap, {
      key: artKey,
      type: "art",
      id: artId,
      name: art.name || art.label || `花艺 ${artId}`,
      label: art.label || `${art.name || "花艺"} (${artId})`,
      degree: (art.flowers?.length || 0) + (art.vaseId ? 1 : 0),
      salePrice: toNumber(art.salePrice, 0),
      saleText: art.saleText || "-",
      vaseId: toNumber(art.vaseId, null),
      vaseLabel: art.vaseLabel || "-",
      recipeText: (art.flowers || []).map((flower) => `${flower.label || flower.id} x${flower.need || 1}`).join("；"),
      searchText: searchText([art.id, art.name, art.label, art.vaseId, art.vaseLabel, art.saleText]),
    });

    for (const flower of art.flowers || []) {
      const flowerId = toNumber(flower.id, null);
      if (!flowerId) continue;
      const flowerKey = `flower:${flowerId}`;
      addOrMergeNode(nodeMap, {
        key: flowerKey,
        type: "flower",
        id: flowerId,
        name: flower.name || flower.label || `花朵 ${flowerId}`,
        label: flower.label || `${flower.name || "花朵"} (${flowerId})`,
        degree: 1,
        weight: toNumber(flower.need, 1),
        salePrice: toNumber(art.salePrice, 0),
        searchText: searchText([flower.id, flower.name, flower.label, art.name, art.label]),
      });
      links.push({
        key: `flower:${flowerId}->art:${artId}`,
        source: flowerKey,
        target: artKey,
        relation: "ingredient",
        weight: toNumber(flower.need, 1),
        artId,
        flowerId,
        label: `${flower.label || flowerId} x${flower.need || 1} -> ${art.label || artId}`,
      });
    }

    const vaseId = toNumber(art.vaseId, null);
    if (vaseId) {
      const vaseKey = `vase:${vaseId}`;
      addOrMergeNode(nodeMap, {
        key: vaseKey,
        type: "vase",
        id: vaseId,
        name: art.vaseName || art.vaseLabel || `花瓶 ${vaseId}`,
        label: art.vaseLabel || `${art.vaseName || "花瓶"} (${vaseId})`,
        degree: 1,
        weight: 1,
        salePrice: toNumber(art.salePrice, 0),
        searchText: searchText([vaseId, art.vaseName, art.vaseLabel, art.name, art.label]),
      });
      links.push({
        key: `art:${artId}->vase:${vaseId}`,
        source: artKey,
        target: vaseKey,
        relation: "vase",
        weight: 1,
        artId,
        vaseId,
        label: `${art.label || artId} -> ${art.vaseLabel || vaseId}`,
      });
    }
  }

  const nodes = [...nodeMap.values()];
  const flowers = nodes.filter((node) => node.type === "flower");
  const arts = nodes.filter((node) => node.type === "art");
  const vases = nodes.filter((node) => node.type === "vase");
  const layers = {
    flower: assignLayerPositions(flowers, "flower"),
    art: assignLayerPositions(arts, "art"),
    vase: assignLayerPositions(vases, "vase"),
  };

  return {
    generatedAt: graphData.generatedAt,
    source: graphData.source,
    stats: {
      ...graphData.stats,
      nodeCount: nodes.length,
      linkCount: links.length,
    },
    layerOrder: ["flower", "art", "vase"],
    layerLabels: TYPE_LABELS,
    layers,
    nodes: [...flowers, ...arts, ...vases],
    links,
  };
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function build3dGraphHtml(data) {
  const safeJson = JSON.stringify(data).replaceAll("<", "\\u003c");
  const generatedAt = new Date(data.generatedAt).toLocaleString("zh-CN", { hour12: false });
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>花与花艺三维分层图</title>
  <style>
    :root {
      --bg: #0f1117;
      --panel: rgba(18, 22, 30, .86);
      --panel-strong: rgba(23, 28, 38, .96);
      --line: rgba(219, 227, 238, .16);
      --ink: #f3f7fb;
      --muted: #aab5c3;
      --flower: #4ec18f;
      --art: #75a7ff;
      --vase: #f1b261;
      --focus: #f26457;
      --shadow: 0 18px 60px rgba(0, 0, 0, .34);
    }
    * { box-sizing: border-box; }
    html, body {
      width: 100%;
      height: 100%;
      margin: 0;
      overflow: hidden;
      background: var(--bg);
      color: var(--ink);
      font-family: "Microsoft YaHei", "Segoe UI", Arial, sans-serif;
      letter-spacing: 0;
    }
    body {
      min-width: 320px;
    }
    #scene-canvas {
      position: fixed;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
      background: #0f1117;
    }
    .topbar {
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      z-index: 4;
      display: grid;
      grid-template-columns: minmax(260px, 1fr) minmax(280px, 420px) auto;
      gap: 12px;
      align-items: center;
      padding: 12px 14px;
      background: linear-gradient(180deg, rgba(13, 16, 22, .94), rgba(13, 16, 22, .72));
      border-bottom: 1px solid var(--line);
      backdrop-filter: blur(16px);
    }
    .title h1 {
      margin: 0;
      font-size: 18px;
      line-height: 1.2;
      font-weight: 760;
    }
    .title p {
      margin: 4px 0 0;
      color: var(--muted);
      font-size: 12px;
      line-height: 1.35;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .search {
      position: relative;
    }
    .search input {
      width: 100%;
      height: 38px;
      border: 1px solid var(--line);
      border-radius: 7px;
      background: rgba(255, 255, 255, .08);
      color: var(--ink);
      padding: 0 11px;
      font: inherit;
      font-size: 13px;
      outline: none;
    }
    .search input:focus {
      border-color: rgba(117, 167, 255, .72);
      box-shadow: 0 0 0 3px rgba(117, 167, 255, .14);
    }
    .search-results {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      right: 0;
      max-height: 300px;
      overflow: auto;
      background: var(--panel-strong);
      border: 1px solid var(--line);
      border-radius: 8px;
      box-shadow: var(--shadow);
      display: none;
    }
    .search-results button {
      width: 100%;
      display: block;
      border: 0;
      border-bottom: 1px solid var(--line);
      background: transparent;
      color: var(--ink);
      text-align: left;
      padding: 9px 10px;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    .search-results button:last-child { border-bottom: 0; }
    .search-results button:hover { background: rgba(117, 167, 255, .16); }
    .toolbar {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    button, .toggle {
      height: 34px;
      border-radius: 7px;
      border: 1px solid var(--line);
      background: rgba(255, 255, 255, .08);
      color: var(--ink);
      padding: 0 10px;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    button:hover, .toggle:hover { background: rgba(255, 255, 255, .14); }
    .toggle.active[data-type="flower"] { border-color: rgba(78, 193, 143, .8); color: #bdf3d9; }
    .toggle.active[data-type="art"] { border-color: rgba(117, 167, 255, .8); color: #c9dcff; }
    .toggle.active[data-type="vase"] { border-color: rgba(241, 178, 97, .8); color: #ffe0b4; }
    .panel {
      position: fixed;
      z-index: 3;
      background: var(--panel);
      border: 1px solid var(--line);
      box-shadow: var(--shadow);
      backdrop-filter: blur(18px);
    }
    .stats {
      left: 14px;
      bottom: 14px;
      display: grid;
      grid-template-columns: repeat(4, minmax(82px, 1fr));
      gap: 1px;
      overflow: hidden;
      border-radius: 8px;
    }
    .stat {
      padding: 10px 12px;
      background: rgba(255, 255, 255, .045);
      min-width: 0;
    }
    .stat span {
      display: block;
      color: var(--muted);
      font-size: 11px;
      margin-bottom: 3px;
    }
    .stat b {
      display: block;
      font-size: 18px;
      line-height: 1.1;
      white-space: nowrap;
    }
    .inspector {
      top: 74px;
      right: 14px;
      bottom: 14px;
      width: min(390px, calc(100vw - 28px));
      border-radius: 8px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .inspector-header {
      padding: 14px;
      border-bottom: 1px solid var(--line);
      background: rgba(255, 255, 255, .035);
    }
    .inspector-header h2 {
      margin: 0;
      font-size: 16px;
      line-height: 1.25;
    }
    .inspector-header p {
      margin: 6px 0 0;
      color: var(--muted);
      font-size: 12px;
      line-height: 1.45;
    }
    .inspector-body {
      overflow: auto;
      padding: 14px;
    }
    .kv {
      display: grid;
      grid-template-columns: 88px 1fr;
      gap: 7px 10px;
      margin-bottom: 12px;
      font-size: 12px;
    }
    .kv dt { color: var(--muted); }
    .kv dd { margin: 0; overflow-wrap: anywhere; }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    .chip {
      border: 1px solid var(--line);
      border-radius: 999px;
      background: rgba(255, 255, 255, .075);
      color: var(--ink);
      padding: 5px 8px;
      font-size: 12px;
      cursor: pointer;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .chip:hover { background: rgba(117, 167, 255, .16); }
    .legend {
      position: fixed;
      left: 14px;
      top: 74px;
      z-index: 3;
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      max-width: min(620px, calc(100vw - 430px));
      color: var(--muted);
      font-size: 12px;
      pointer-events: none;
    }
    .legend-item {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: 1px solid var(--line);
      border-radius: 999px;
      padding: 6px 9px;
      background: rgba(15, 17, 23, .58);
      backdrop-filter: blur(14px);
    }
    .dot {
      width: 9px;
      height: 9px;
      border-radius: 999px;
      display: inline-block;
    }
    .tooltip {
      position: fixed;
      z-index: 8;
      max-width: 280px;
      pointer-events: none;
      display: none;
      background: rgba(8, 10, 14, .94);
      border: 1px solid var(--line);
      border-radius: 7px;
      padding: 8px 9px;
      box-shadow: var(--shadow);
      font-size: 12px;
      line-height: 1.4;
    }
    .tooltip b { display: block; margin-bottom: 3px; }
    .help {
      position: fixed;
      left: 14px;
      top: 118px;
      z-index: 2;
      max-width: min(520px, calc(100vw - 430px));
      color: rgba(243, 247, 251, .72);
      font-size: 12px;
      line-height: 1.45;
      pointer-events: none;
    }
    @media (max-width: 980px) {
      .topbar {
        grid-template-columns: 1fr;
        align-items: stretch;
      }
      .toolbar { justify-content: flex-start; }
      .inspector {
        top: auto;
        left: 10px;
        right: 10px;
        bottom: 84px;
        width: auto;
        max-height: 34vh;
      }
      .stats {
        left: 10px;
        right: 10px;
        bottom: 10px;
        grid-template-columns: repeat(4, 1fr);
      }
      .legend, .help { display: none; }
      .title p { white-space: normal; }
      .stat { padding: 8px; }
      .stat b { font-size: 15px; }
    }
  </style>
</head>
<body>
  <canvas id="scene-canvas"></canvas>
  <script id="flower-art-3d-data" type="application/json">${safeJson}</script>
  <script type="importmap">
    {
      "imports": {
        "three": "https://unpkg.com/three@0.164.1/build/three.module.js",
        "three/addons/": "https://unpkg.com/three@0.164.1/examples/jsm/"
      }
    }
  </script>

  <header class="topbar">
    <div class="title">
      <h1>花与花艺三维分层图</h1>
      <p>生成时间：${escapeHtml(generatedAt)} · 配置：${escapeHtml(data.source?.configPath || "-")}</p>
    </div>
    <div class="search">
      <input id="searchInput" type="search" autocomplete="off" placeholder="搜索花、花艺、花瓶或 ID，回车聚焦">
      <div id="searchResults" class="search-results"></div>
    </div>
    <div class="toolbar">
      <button class="toggle active" data-type="flower" type="button">花朵</button>
      <button class="toggle active" data-type="art" type="button">花艺</button>
      <button class="toggle active" data-type="vase" type="button">花瓶</button>
      <button id="clearSelection" type="button">清除</button>
      <button id="resetCamera" type="button">重置视角</button>
    </div>
  </header>

  <div class="legend">
    <span class="legend-item"><i class="dot" style="background: var(--flower)"></i>左层：花朵</span>
    <span class="legend-item"><i class="dot" style="background: var(--art)"></i>中层：花艺</span>
    <span class="legend-item"><i class="dot" style="background: var(--vase)"></i>右层：花瓶</span>
  </div>
  <div class="help">拖拽旋转，滚轮缩放，右键或双指平移。点击节点只高亮一跳关系，搜索可直接聚焦目标节点。</div>

  <aside class="panel inspector" aria-label="节点详情">
    <div class="inspector-header">
      <h2 id="inspectorTitle">全量三层网络</h2>
      <p id="inspectorSubtitle">花朵、花艺、花瓶分布在三个固定空间层，连线表达配方用量和花瓶关系。</p>
    </div>
    <div id="inspectorBody" class="inspector-body"></div>
  </aside>

  <section class="panel stats" aria-label="图谱统计">
    <div class="stat"><span>节点</span><b id="statNodes">${data.stats.nodeCount}</b></div>
    <div class="stat"><span>连线</span><b id="statLinks">${data.stats.linkCount}</b></div>
    <div class="stat"><span>花艺</span><b>${data.stats.artCount}</b></div>
    <div class="stat"><span>最高售价</span><b>${data.stats.maxSalePrice || 0}</b></div>
  </section>

  <div id="tooltip" class="tooltip"></div>

  <script type="module">
    import * as THREE from "three";
    import { OrbitControls } from "three/addons/controls/OrbitControls.js";

    const DATA = JSON.parse(document.getElementById("flower-art-3d-data").textContent);
    const canvas = document.getElementById("scene-canvas");
    const tooltip = document.getElementById("tooltip");
    const searchInput = document.getElementById("searchInput");
    const searchResults = document.getElementById("searchResults");
    const inspectorTitle = document.getElementById("inspectorTitle");
    const inspectorSubtitle = document.getElementById("inspectorSubtitle");
    const inspectorBody = document.getElementById("inspectorBody");
    const clearSelection = document.getElementById("clearSelection");
    const resetCamera = document.getElementById("resetCamera");
    const nodeByKey = new Map(DATA.nodes.map((node) => [node.key, node]));
    const linksByNode = new Map();
    const typeColors = {
      flower: new THREE.Color("#4ec18f"),
      art: new THREE.Color("#75a7ff"),
      vase: new THREE.Color("#f1b261"),
    };
    const dimColor = new THREE.Color("#28313d");
    const focusColor = new THREE.Color("#f26457");
    const dummy = new THREE.Object3D();
    const mouse = new THREE.Vector2();
    const raycaster = new THREE.Raycaster();
    const state = {
      selectedKey: null,
      hoverKey: null,
      visibleTypes: { flower: true, art: true, vase: true },
    };

    for (const link of DATA.links) {
      for (const key of [link.source, link.target]) {
        if (!linksByNode.has(key)) linksByNode.set(key, []);
        linksByNode.get(key).push(link);
      }
    }

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x0f1117, 1);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x0f1117, 1450, 2800);

    const camera = new THREE.PerspectiveCamera(44, 1, 1, 6000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 220;
    controls.maxDistance = 2400;

    const ambient = new THREE.AmbientLight(0xffffff, 0.64);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.6);
    keyLight.position.set(480, 820, 640);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0x9fc3ff, 0.7);
    fillLight.position.set(-720, -300, -520);
    scene.add(fillLight);

    const layerGroup = new THREE.Group();
    scene.add(layerGroup);
    for (const [type, x] of Object.entries({ flower: -520, art: 0, vase: 520 })) {
      const grid = new THREE.GridHelper(type === "art" ? 1180 : 880, type === "art" ? 28 : 22, typeColors[type], 0x2a3442);
      grid.rotation.z = Math.PI / 2;
      grid.position.set(x, 0, 0);
      grid.material.opacity = type === "art" ? 0.22 : 0.16;
      grid.material.transparent = true;
      layerGroup.add(grid);
    }

    const nodeMeshes = {};
    const nodeMeshList = [];
    const sphere = new THREE.SphereGeometry(1, 18, 12);
    for (const type of DATA.layerOrder) {
      const nodes = DATA.nodes.filter((node) => node.type === type);
      const mesh = new THREE.InstancedMesh(
        sphere,
        new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.48, metalness: 0.14 }),
        nodes.length,
      );
      mesh.userData.type = type;
      mesh.userData.nodes = nodes;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
      nodeMeshes[type] = mesh;
      nodeMeshList.push(mesh);
    }

    let linkLines = null;

    function escapeHtml(value) {
      return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
    }

    function shortText(value, max = 34) {
      const text = String(value ?? "");
      return text.length > max ? text.slice(0, max - 1) + "…" : text;
    }

    function relatedKeys(key) {
      const keys = new Set(key ? [key] : []);
      for (const link of linksByNode.get(key) || []) {
        keys.add(link.source);
        keys.add(link.target);
      }
      return keys;
    }

    function isTypeVisible(node) {
      return state.visibleTypes[node.type] !== false;
    }

    function applyNodeState() {
      const focus = relatedKeys(state.selectedKey);
      for (const mesh of nodeMeshList) {
        const nodes = mesh.userData.nodes;
        for (let i = 0; i < nodes.length; i += 1) {
          const node = nodes[i];
          const visible = isTypeVisible(node);
          const active = !state.selectedKey || focus.has(node.key);
          const hovered = state.hoverKey === node.key;
          const selected = state.selectedKey === node.key;
          const scale = !visible ? 0.001 : node.radius * (selected ? 1.75 : hovered ? 1.45 : active ? 1 : 0.38);
          dummy.position.set(node.x, node.y, node.z);
          dummy.scale.setScalar(scale);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          const color = selected ? focusColor : active ? typeColors[node.type] : dimColor;
          mesh.setColorAt(i, color);
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }

    function rebuildLinks() {
      if (linkLines) {
        scene.remove(linkLines);
        linkLines.geometry.dispose();
        linkLines.material.dispose();
      }
      const focus = relatedKeys(state.selectedKey);
      const positions = [];
      const colors = [];
      for (const link of DATA.links) {
        const source = nodeByKey.get(link.source);
        const target = nodeByKey.get(link.target);
        if (!source || !target || !isTypeVisible(source) || !isTypeVisible(target)) continue;
        const active = !state.selectedKey || focus.has(link.source) && focus.has(link.target);
        const relationColor = link.relation === "vase" ? typeColors.vase : typeColors.flower;
        const color = active ? relationColor : dimColor;
        positions.push(source.x, source.y, source.z, target.x, target.y, target.z);
        colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      linkLines = new THREE.LineSegments(
        geometry,
        new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: state.selectedKey ? 0.78 : 0.38 }),
      );
      scene.add(linkLines);
      document.getElementById("statLinks").textContent = String(positions.length / 6);
    }

    function nodeDetailHtml(node) {
      if (!node) {
        const topFlowers = DATA.nodes.filter((item) => item.type === "flower").slice(0, 12);
        const topVases = DATA.nodes.filter((item) => item.type === "vase").slice(0, 10);
        return \`
          <dl class="kv">
            <dt>花朵</dt><dd>\${DATA.stats.flowerCount}</dd>
            <dt>花艺</dt><dd>\${DATA.stats.artCount}</dd>
            <dt>花瓶</dt><dd>\${DATA.stats.vaseCount}</dd>
            <dt>配方边</dt><dd>\${DATA.stats.edgeCount}</dd>
          </dl>
          <p style="color: var(--muted); font-size: 12px; line-height: 1.45;">点击节点查看一跳关系；搜索框支持中文名和 ID。高频花朵与花瓶：</p>
          <div class="chips">\${[...topFlowers, ...topVases].map((item) => \`<button class="chip" data-key="\${item.key}">\${escapeHtml(item.name)} · \${item.degree}</button>\`).join("")}</div>
        \`;
      }
      const links = linksByNode.get(node.key) || [];
      const neighborKeys = [...new Set(links.flatMap((link) => [link.source, link.target]).filter((key) => key !== node.key))];
      return \`
        <dl class="kv">
          <dt>类型</dt><dd>\${escapeHtml(DATA.layerLabels[node.type] || node.type)}</dd>
          <dt>ID</dt><dd>\${node.id}</dd>
          <dt>关联数</dt><dd>\${node.degree}</dd>
          <dt>最高售价</dt><dd>\${node.salePrice || "-"}</dd>
          \${node.type === "art" ? \`<dt>售价</dt><dd>\${escapeHtml(node.saleText)}</dd><dt>花瓶</dt><dd>\${escapeHtml(node.vaseLabel)}</dd><dt>配方</dt><dd>\${escapeHtml(node.recipeText)}</dd>\` : ""}
        </dl>
        <p style="color: var(--muted); font-size: 12px; line-height: 1.45;">一跳相邻节点：</p>
        <div class="chips">\${neighborKeys.slice(0, 80).map((key) => {
          const item = nodeByKey.get(key);
          return item ? \`<button class="chip" data-key="\${item.key}">\${escapeHtml(shortText(item.name, 26))} · \${escapeHtml(DATA.layerLabels[item.type])}</button>\` : "";
        }).join("") || "无"}</div>
      \`;
    }

    function renderInspector() {
      const node = nodeByKey.get(state.selectedKey);
      inspectorTitle.textContent = node ? node.label : "全量三层网络";
      inspectorSubtitle.textContent = node
        ? \`\${DATA.layerLabels[node.type]} · 坐标层 x=\${node.x} · 点击下方节点继续追踪关系\`
        : "花朵、花艺、花瓶分布在三个固定空间层，连线表达配方用量和花瓶关系。";
      inspectorBody.innerHTML = nodeDetailHtml(node);
      inspectorBody.querySelectorAll("[data-key]").forEach((button) => {
        button.addEventListener("click", () => selectNode(button.dataset.key));
      });
    }

    function renderSearchResults() {
      const q = searchInput.value.trim().toLowerCase();
      if (!q) {
        searchResults.style.display = "none";
        searchResults.innerHTML = "";
        return [];
      }
      const matches = DATA.nodes
        .filter((node) => node.searchText.includes(q) || String(node.id).includes(q))
        .sort(sortSearchMatches)
        .slice(0, 14);
      searchResults.innerHTML = matches.map((node) => \`<button type="button" data-key="\${node.key}">\${escapeHtml(node.label)} · \${escapeHtml(DATA.layerLabels[node.type])}</button>\`).join("");
      searchResults.style.display = matches.length ? "block" : "none";
      searchResults.querySelectorAll("[data-key]").forEach((button) => {
        button.addEventListener("click", () => {
          selectNode(button.dataset.key);
          searchResults.style.display = "none";
        });
      });
      return matches;
    }

    function sortSearchMatches(a, b) {
      const q = searchInput.value.trim().toLowerCase();
      const score = (node) => {
        const label = node.label.toLowerCase();
        if (String(node.id) === q) return 0;
        if (label.startsWith(q)) return 1;
        if (label.includes(q)) return 2;
        return 3;
      };
      return score(a) - score(b) || sortByMetricThenId(a, b);
    }

    function sortByMetricThenId(a, b) {
      return (b.degree - a.degree) || ((b.salePrice || 0) - (a.salePrice || 0)) || (a.id - b.id);
    }

    function selectNode(key, focus = true) {
      if (!nodeByKey.has(key)) return;
      state.selectedKey = key;
      state.hoverKey = null;
      applyNodeState();
      rebuildLinks();
      renderInspector();
      if (focus) focusCamera(nodeByKey.get(key));
    }

    function clearNodeSelection() {
      state.selectedKey = null;
      state.hoverKey = null;
      applyNodeState();
      rebuildLinks();
      renderInspector();
    }

    function focusCamera(node) {
      if (!node) return;
      const target = new THREE.Vector3(node.x, node.y, node.z);
      controls.target.copy(target);
      const offset = node.type === "art" ? new THREE.Vector3(460, 220, 520) : new THREE.Vector3(560, 260, 580);
      camera.position.copy(target).add(offset);
      controls.update();
    }

    function resetCameraView() {
      camera.position.set(980, 560, 980);
      controls.target.set(0, 0, 0);
      controls.update();
    }

    function updateHover(event) {
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const hit = raycaster.intersectObjects(nodeMeshList, false)[0];
      if (!hit) {
        state.hoverKey = null;
        tooltip.style.display = "none";
        applyNodeState();
        return;
      }
      const node = hit.object.userData.nodes[hit.instanceId];
      if (!node || !isTypeVisible(node)) return;
      state.hoverKey = node.key;
      tooltip.innerHTML = \`<b>\${escapeHtml(node.label)}</b><span>\${escapeHtml(DATA.layerLabels[node.type])} · 关联 \${node.degree} · 最高售价 \${node.salePrice || "-"}</span>\`;
      tooltip.style.display = "block";
      tooltip.style.left = Math.min(event.clientX + 14, window.innerWidth - 300) + "px";
      tooltip.style.top = Math.min(event.clientY + 14, window.innerHeight - 110) + "px";
      applyNodeState();
    }

    function clickNode(event) {
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);
      const hit = raycaster.intersectObjects(nodeMeshList, false)[0];
      if (!hit) return;
      const node = hit.object.userData.nodes[hit.instanceId];
      if (node && isTypeVisible(node)) selectNode(node.key, false);
    }

    function resize() {
      const width = window.innerWidth;
      const height = window.innerHeight;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }

    document.querySelectorAll(".toggle[data-type]").forEach((button) => {
      button.addEventListener("click", () => {
        const type = button.dataset.type;
        state.visibleTypes[type] = !state.visibleTypes[type];
        button.classList.toggle("active", state.visibleTypes[type]);
        applyNodeState();
        rebuildLinks();
      });
    });
    clearSelection.addEventListener("click", clearNodeSelection);
    resetCamera.addEventListener("click", resetCameraView);
    searchInput.addEventListener("input", renderSearchResults);
    searchInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      const [first] = renderSearchResults();
      if (first) {
        selectNode(first.key);
        searchResults.style.display = "none";
      }
    });
    window.addEventListener("resize", resize);
    renderer.domElement.addEventListener("pointermove", updateHover);
    renderer.domElement.addEventListener("pointerleave", () => {
      state.hoverKey = null;
      tooltip.style.display = "none";
      applyNodeState();
    });
    renderer.domElement.addEventListener("click", clickNode);

    resize();
    resetCameraView();
    applyNodeState();
    rebuildLinks();
    renderInspector();

    function animate() {
      controls.update();
      renderer.render(scene, camera);
      requestAnimationFrame(animate);
    }
    animate();

    window.__flowerArt3dState = {
      nodeCount: DATA.nodes.length,
      linkCount: DATA.links.length,
      layerCount: Object.keys(DATA.layers || {}).length
    };
    window.__flowerArt3dReady = true;
  </script>
</body>
</html>`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const configPath = args.config || getDefaultStaticConfigPath();
  const outPath = args.out || DEFAULT_OUT_PATH;
  const graphData = buildGraphData(configPath);
  const data = buildLayered3dGraphData(graphData);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, build3dGraphHtml(data), "utf8");
  console.log(JSON.stringify({
    step: "flowerArtGraph3dGenerated",
    outPath,
    nodeCount: data.stats.nodeCount,
    linkCount: data.stats.linkCount,
    artCount: data.stats.artCount,
    flowerCount: data.stats.flowerCount,
    vaseCount: data.stats.vaseCount,
  }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
