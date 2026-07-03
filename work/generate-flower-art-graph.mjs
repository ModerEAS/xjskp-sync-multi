import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  loadFlowerArtConfig,
  loadItemNameMap,
} from "./order-state.mjs";
import {
  flowerName,
  formatFlowerLabel,
  loadFlowerNameMap,
} from "./status-format.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

const DEFAULT_OUT_PATH = "outputs/flower-art-graph.html";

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

function normalizeCountPair(value) {
  if (Array.isArray(value)) {
    return {
      itemId: toNumber(value[0], null),
      count: toNumber(value[1], 0),
    };
  }
  if (value && typeof value === "object") {
    return {
      itemId: toNumber(value.itemId ?? value.iid ?? value.id, null),
      count: toNumber(value.count ?? value.num, 0),
    };
  }
  return { itemId: null, count: 0 };
}

function itemName(itemId, itemNameMap = {}) {
  if (!itemId) return "-";
  const key = String(itemId);
  return itemNameMap[key] || itemNameMap[itemId] || `物品-${key}`;
}

function formatItemLabel(itemId, itemNameMap = {}) {
  if (!itemId) return "-";
  return `${itemName(itemId, itemNameMap)} (${itemId})`;
}

function summarizeFlowerIdCounts(flowerIds = []) {
  const counts = new Map();
  for (const rawId of flowerIds || []) {
    const flowerId = toNumber(rawId, null);
    if (!flowerId) continue;
    counts.set(flowerId, (counts.get(flowerId) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([flowerId, need]) => ({ flowerId, need }))
    .sort((a, b) => a.flowerId - b.flowerId);
}

function composeFlowerArtName({ artId, vaseId, itemNameMap, vaseName, flowers }) {
  const rawArtName = itemName(artId, itemNameMap);
  const rawVaseName = vaseName || itemName(vaseId, itemNameMap);
  if (rawArtName && rawArtName !== rawVaseName && rawArtName !== `${rawVaseName}花艺品`) {
    return rawArtName;
  }

  const flowerPart = flowers
    .map((item) => item.need > 1 ? `${item.name}x${item.need}` : item.name)
    .join(" + ");
  return flowerPart ? `${rawVaseName}：${flowerPart}` : rawArtName;
}

export function buildGraphData(configPath) {
  const flowerArtConfig = loadFlowerArtConfig(configPath);
  const itemNameMap = loadItemNameMap(configPath);
  const flowerNameMap = loadFlowerNameMap();
  const arts = [];
  const flowers = new Map();
  const vases = new Map();

  for (const art of Object.values(flowerArtConfig.arts || {})) {
    const artId = toNumber(art.id, null);
    if (!artId) continue;

    const sale = normalizeCountPair(art.sPrice);
    const createCost = normalizeCountPair(art.cPrice);
    const vaseId = toNumber(art.vaseId, null);
    const vaseName = itemName(vaseId, itemNameMap);
    const flowerRows = summarizeFlowerIdCounts(art.flowerIds).map((item) => {
      const name = flowerName(item.flowerId, flowerNameMap);
      if (!flowers.has(item.flowerId)) {
        flowers.set(item.flowerId, {
          id: item.flowerId,
          name,
          label: formatFlowerLabel(item.flowerId, flowerNameMap),
          artCount: 0,
          totalNeed: 0,
          maxSalePrice: 0,
          vaseIds: new Set(),
        });
      }
      return {
        id: item.flowerId,
        name,
        label: formatFlowerLabel(item.flowerId, flowerNameMap),
        need: item.need,
      };
    });
    const artName = composeFlowerArtName({
      artId,
      vaseId,
      itemNameMap,
      vaseName,
      flowers: flowerRows,
    });
    const row = {
      id: artId,
      name: artName,
      label: `${artName} (${artId})`,
      level: toNumber(art.lvl, null),
      order: toNumber(art.cOrder, null),
      weight: toNumber(art.wgt, null),
      artExpAdd: toNumber(art.artExpAdd, null),
      vaseId,
      vaseName,
      vaseLabel: formatItemLabel(vaseId, itemNameMap),
      flowers: flowerRows,
      flowerText: flowerRows.map((item) => `${item.label} x${item.need}`).join("；"),
      saleItemId: sale.itemId,
      saleCurrencyName: itemName(sale.itemId, itemNameMap),
      salePrice: sale.count,
      saleText: sale.itemId ? `${sale.count} ${itemName(sale.itemId, itemNameMap)}` : "-",
      createCostItemId: createCost.itemId,
      createCostCurrencyName: itemName(createCost.itemId, itemNameMap),
      createCost: createCost.count,
      createCostText: createCost.itemId ? `${createCost.count} ${itemName(createCost.itemId, itemNameMap)}` : "-",
    };
    arts.push(row);

    if (vaseId && !vases.has(vaseId)) {
      vases.set(vaseId, {
        id: vaseId,
        name: vaseName,
        label: formatItemLabel(vaseId, itemNameMap),
        artCount: 0,
        maxSalePrice: 0,
        flowerIds: new Set(),
      });
    }
    const vase = vases.get(vaseId);
    if (vase) {
      vase.artCount += 1;
      vase.maxSalePrice = Math.max(vase.maxSalePrice, row.salePrice);
    }
    for (const flower of flowerRows) {
      const entry = flowers.get(flower.id);
      entry.artCount += 1;
      entry.totalNeed += flower.need;
      entry.maxSalePrice = Math.max(entry.maxSalePrice, row.salePrice);
      if (vaseId) entry.vaseIds.add(vaseId);
      if (vase) vase.flowerIds.add(flower.id);
    }
  }

  arts.sort((a, b) => (b.salePrice - a.salePrice) || (a.id - b.id));
  const flowerRows = [...flowers.values()]
    .map((item) => ({
      ...item,
      vaseCount: item.vaseIds.size,
      vaseIds: [...item.vaseIds].sort((a, b) => a - b),
    }))
    .sort((a, b) => (b.artCount - a.artCount) || (a.id - b.id));
  const vaseRows = [...vases.values()]
    .map((item) => ({
      ...item,
      flowerCount: item.flowerIds.size,
      flowerIds: [...item.flowerIds].sort((a, b) => a - b),
    }))
    .sort((a, b) => (b.artCount - a.artCount) || (a.id - b.id));

  return {
    generatedAt: new Date().toISOString(),
    source: {
      configPath,
      flowerArtTable: "c_flowerArt",
      itemTable: "c_item",
      flowerNamePath: "work/flower-names.json",
    },
    stats: {
      artCount: arts.length,
      flowerCount: flowerRows.length,
      vaseCount: vaseRows.length,
      edgeCount: arts.reduce((sum, art) => sum + art.flowers.length + (art.vaseId ? 1 : 0), 0),
      maxSalePrice: arts[0]?.salePrice || 0,
    },
    arts,
    flowers: flowerRows,
    vases: vaseRows,
  };
}

function htmlEscape(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function buildHtml(data) {
  const safeJson = JSON.stringify(data).replaceAll("<", "\\u003c");
  const generatedAt = new Date(data.generatedAt).toLocaleString("zh-CN", { hour12: false });
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>花与花艺关联图</title>
  <style>
    :root {
      --bg: #f6f8fb;
      --panel: #ffffff;
      --ink: #172033;
      --muted: #607089;
      --line: #d9e2ef;
      --soft: #edf3fb;
      --flower: #2f8f71;
      --flower-soft: #e7f5ee;
      --art: #315fba;
      --art-soft: #e9f0ff;
      --vase: #a45f17;
      --vase-soft: #fff0dd;
      --focus: #c43a31;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: "Microsoft YaHei", "Segoe UI", Arial, sans-serif;
      font-size: 14px;
      line-height: 1.45;
    }
    header {
      padding: 20px 24px 12px;
      border-bottom: 1px solid var(--line);
      background: #fff;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 26px;
      line-height: 1.2;
    }
    .meta {
      color: var(--muted);
      display: flex;
      flex-wrap: wrap;
      gap: 8px 18px;
    }
    main { padding: 16px 20px 32px; }
    .stats, .controls {
      display: grid;
      gap: 10px;
      margin-bottom: 14px;
    }
    .stats { grid-template-columns: repeat(5, minmax(140px, 1fr)); }
    .stat, .control, .section {
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 8px;
    }
    .stat { padding: 12px 14px; }
    .stat small { display: block; color: var(--muted); margin-bottom: 4px; }
    .stat b { font-size: 24px; }
    .controls {
      grid-template-columns: 2fr repeat(4, minmax(150px, 1fr));
      align-items: end;
    }
    .control { padding: 10px 12px; }
    label { display: block; color: var(--muted); font-size: 12px; margin-bottom: 5px; }
    input, select, button {
      width: 100%;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: #fff;
      color: var(--ink);
      padding: 8px 9px;
      font: inherit;
    }
    button {
      cursor: pointer;
      background: #17335f;
      color: #fff;
      border-color: #17335f;
    }
    button.secondary {
      background: #fff;
      color: #17335f;
    }
    .section {
      margin-top: 14px;
      padding: 14px;
    }
    .section h2 {
      margin: 0 0 8px;
      font-size: 18px;
    }
    .hint {
      color: var(--muted);
      margin: 0 0 12px;
    }
    .graph-wrap {
      border: 1px solid var(--line);
      border-radius: 8px;
      background: #fbfdff;
      overflow-x: auto;
    }
    svg {
      display: block;
      min-width: 1160px;
    }
    .lane-title {
      fill: var(--muted);
      font-size: 13px;
      font-weight: 700;
    }
    .edge {
      fill: none;
      stroke: #b7c7da;
      stroke-opacity: .55;
    }
    .edge.vase-edge { stroke: #cfb28d; }
    .edge.focused {
      stroke: var(--focus);
      stroke-opacity: .9;
      stroke-width: 2.2;
    }
    .node rect {
      stroke-width: 1;
      rx: 7;
    }
    .node text {
      fill: var(--ink);
      font-size: 12px;
      pointer-events: none;
    }
    .node .sub {
      fill: var(--muted);
      font-size: 10px;
    }
    .node.flower rect { fill: var(--flower-soft); stroke: #9acdb8; }
    .node.art rect { fill: var(--art-soft); stroke: #a8bbe9; }
    .node.vase rect { fill: var(--vase-soft); stroke: #e0bd8f; }
    .node.selected rect {
      stroke: var(--focus);
      stroke-width: 2;
    }
    .node { cursor: pointer; }
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 18px;
      color: var(--muted);
      margin: 4px 0 10px;
    }
    .swatch {
      display: inline-block;
      width: 12px;
      height: 12px;
      border-radius: 3px;
      margin-right: 5px;
      vertical-align: -1px;
    }
    .detail {
      display: grid;
      grid-template-columns: minmax(260px, 1fr) minmax(280px, 2fr);
      gap: 12px;
      margin-top: 12px;
    }
    .detail-card {
      background: #fff;
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 12px;
    }
    .detail-card h3 {
      margin: 0 0 8px;
      font-size: 16px;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .chip {
      border: 1px solid var(--line);
      background: var(--soft);
      border-radius: 999px;
      padding: 4px 8px;
      font-size: 12px;
      cursor: pointer;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      background: #fff;
      table-layout: fixed;
    }
    th, td {
      border: 1px solid var(--line);
      padding: 8px 9px;
      text-align: left;
      vertical-align: top;
      overflow-wrap: anywhere;
    }
    th {
      background: #eaf1f8;
      font-weight: 700;
    }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .empty {
      color: var(--muted);
      padding: 18px;
      text-align: center;
    }
    @media (max-width: 900px) {
      header { padding: 16px; }
      main { padding: 12px; }
      .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .controls { grid-template-columns: 1fr; }
      .detail { grid-template-columns: 1fr; }
      h1 { font-size: 22px; }
    }
  </style>
</head>
<body>
  <header>
    <h1>花与花艺关联图</h1>
    <div class="meta">
      <span>生成时间：${htmlEscape(generatedAt)}</span>
      <span>数据源：${htmlEscape(data.source.flowerArtTable)} / ${htmlEscape(data.source.itemTable)} / ${htmlEscape(data.source.flowerNamePath)}</span>
      <span>配置：${htmlEscape(data.source.configPath)}</span>
    </div>
  </header>

  <main>
    <section class="stats">
      <div class="stat"><small>花艺（当前/全量）</small><b id="statArts">${data.stats.artCount}/${data.stats.artCount}</b></div>
      <div class="stat"><small>花朵（当前/全量）</small><b id="statFlowers">${data.stats.flowerCount}/${data.stats.flowerCount}</b></div>
      <div class="stat"><small>花瓶（当前/全量）</small><b id="statVases">${data.stats.vaseCount}/${data.stats.vaseCount}</b></div>
      <div class="stat"><small>配方边（当前/全量）</small><b id="statEdges">${data.stats.edgeCount}/${data.stats.edgeCount}</b></div>
      <div class="stat"><small>最高售价</small><b>${data.stats.maxSalePrice}</b></div>
    </section>

    <section class="controls" aria-label="图谱筛选">
      <div class="control">
        <label for="search">搜索花艺、花、花瓶、ID</label>
        <input id="search" type="search" placeholder="例如：藤韵花篮、浅紫落新妇、305101、23135">
      </div>
      <div class="control">
        <label for="sort">排序</label>
        <select id="sort">
          <option value="saleDesc">售价从高到低</option>
          <option value="artId">花艺ID升序</option>
          <option value="vase">花瓶分组</option>
          <option value="flowerCount">配方花数</option>
        </select>
      </div>
      <div class="control">
        <label for="limit">图中显示花艺数</label>
        <select id="limit">
          <option value="80">80</option>
          <option value="150" selected>150</option>
          <option value="300">300</option>
          <option value="all">全部</option>
        </select>
      </div>
      <div class="control">
        <label for="minPrice">最低售价</label>
        <input id="minPrice" type="number" min="0" step="1" value="0">
      </div>
      <div class="control">
        <label>选择</label>
        <button id="clearSelection" class="secondary" type="button">清除选择</button>
      </div>
    </section>

    <section class="section">
      <h2>关联图</h2>
      <p class="hint" id="graphHint">默认显示 150 个花艺，可切换为全部；点击任意节点可只看它的一跳关系，线宽表示配方数量，花艺到花瓶固定为 1。</p>
      <div class="legend">
        <span><i class="swatch" style="background: var(--flower-soft); border: 1px solid #9acdb8"></i>花朵</span>
        <span><i class="swatch" style="background: var(--art-soft); border: 1px solid #a8bbe9"></i>花艺</span>
        <span><i class="swatch" style="background: var(--vase-soft); border: 1px solid #e0bd8f"></i>花瓶</span>
      </div>
      <div class="graph-wrap">
        <svg id="graph" role="img" aria-label="花、花艺和花瓶的三列关联图"></svg>
      </div>
      <div class="detail" id="detail"></div>
    </section>

    <section class="section">
      <h2>当前图中花艺配方</h2>
      <p class="hint">表格与图同步，适合核对具体花艺、花瓶和花朵用量。</p>
      <div id="table"></div>
    </section>
  </main>

  <script>
    const DATA = ${safeJson};

    const els = {
      graph: document.getElementById("graph"),
      search: document.getElementById("search"),
      sort: document.getElementById("sort"),
      limit: document.getElementById("limit"),
      minPrice: document.getElementById("minPrice"),
      clearSelection: document.getElementById("clearSelection"),
      detail: document.getElementById("detail"),
      table: document.getElementById("table"),
      graphHint: document.getElementById("graphHint"),
      statArts: document.getElementById("statArts"),
      statFlowers: document.getElementById("statFlowers"),
      statVases: document.getElementById("statVases"),
      statEdges: document.getElementById("statEdges"),
    };

    const byFlower = new Map(DATA.flowers.map((item) => [item.id, item]));
    const byVase = new Map(DATA.vases.map((item) => [item.id, item]));
    const byArt = new Map(DATA.arts.map((item) => [item.id, item]));
    let selected = null;

    function escapeHtml(value) {
      return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
    }

    function shortText(value, max = 24) {
      const text = String(value ?? "");
      return text.length > max ? text.slice(0, max - 1) + "…" : text;
    }

    function matchesSearch(art, query) {
      if (!query) return true;
      const haystack = [
        art.id, art.name, art.label,
        art.vaseId, art.vaseName, art.vaseLabel,
        ...art.flowers.flatMap((flower) => [flower.id, flower.name, flower.label]),
      ].join(" ").toLowerCase();
      return haystack.includes(query);
    }

    function matchesSelected(art) {
      if (!selected) return true;
      if (selected.type === "art") return art.id === selected.id;
      if (selected.type === "flower") return art.flowers.some((flower) => flower.id === selected.id);
      if (selected.type === "vase") return art.vaseId === selected.id;
      return true;
    }

    function getVisibleArts() {
      const query = els.search.value.trim().toLowerCase();
      const minPrice = Number(els.minPrice.value || 0);
      let rows = DATA.arts
        .filter((art) => matchesSearch(art, query))
        .filter((art) => matchesSelected(art))
        .filter((art) => art.salePrice >= minPrice);

      if (els.sort.value === "artId") rows = rows.sort((a, b) => a.id - b.id);
      else if (els.sort.value === "vase") rows = rows.sort((a, b) => (a.vaseId - b.vaseId) || (b.salePrice - a.salePrice) || (a.id - b.id));
      else if (els.sort.value === "flowerCount") rows = rows.sort((a, b) => (b.flowers.length - a.flowers.length) || (b.salePrice - a.salePrice) || (a.id - b.id));
      else rows = rows.sort((a, b) => (b.salePrice - a.salePrice) || (a.id - b.id));

      const limit = els.limit.value === "all" ? rows.length : Number(els.limit.value);
      return rows.slice(0, limit);
    }

    function makeNode(type, id, label, sub, x, y, width) {
      const selectedClass = selected && selected.type === type && selected.id === id ? " selected" : "";
      return \`
        <g class="node \${type}\${selectedClass}" data-type="\${type}" data-id="\${id}" transform="translate(\${x},\${y})">
          <title>\${escapeHtml(label)}\\n\${escapeHtml(sub)}</title>
          <rect width="\${width}" height="34"></rect>
          <text x="9" y="14">\${escapeHtml(shortText(label, type === "art" ? 34 : 24))}</text>
          <text class="sub" x="9" y="27">\${escapeHtml(shortText(sub, type === "art" ? 38 : 26))}</text>
        </g>\`;
    }

    function curvePath(x1, y1, x2, y2) {
      const mid = Math.max(80, Math.abs(x2 - x1) * 0.45);
      return \`M\${x1},\${y1} C\${x1 + mid},\${y1} \${x2 - mid},\${y2} \${x2},\${y2}\`;
    }

    function renderGraph() {
      const arts = getVisibleArts();
      const artY = new Map();
      const flowerLinks = new Map();
      const vaseLinks = new Map();
      const rowGap = 42;
      const top = 54;
      const artX = 460;
      const flowerX = 26;
      const vaseX = 870;
      const nodeW = 300;
      const sideW = 250;

      arts.forEach((art, index) => {
        const y = top + index * rowGap;
        artY.set(art.id, y);
        for (const flower of art.flowers) {
          if (!flowerLinks.has(flower.id)) flowerLinks.set(flower.id, []);
          flowerLinks.get(flower.id).push({ art, flower, y });
        }
        if (art.vaseId) {
          if (!vaseLinks.has(art.vaseId)) vaseLinks.set(art.vaseId, []);
          vaseLinks.get(art.vaseId).push({ art, y });
        }
      });

      const flowerRows = [...flowerLinks.entries()]
        .map(([id, links]) => {
          const meta = byFlower.get(Number(id)) || { id: Number(id), name: \`花 \${id}\`, artCount: 0 };
          return { ...meta, links, y: links.reduce((sum, link) => sum + link.y, 0) / links.length };
        })
        .sort((a, b) => a.y - b.y);
      const vaseRows = [...vaseLinks.entries()]
        .map(([id, links]) => {
          const meta = byVase.get(Number(id)) || { id: Number(id), name: \`花瓶 \${id}\`, artCount: 0 };
          return { ...meta, links, y: links.reduce((sum, link) => sum + link.y, 0) / links.length };
        })
        .sort((a, b) => a.y - b.y);

      const height = Math.max(260, top + Math.max(arts.length, 1) * rowGap + 40);
      const flowerY = new Map(flowerRows.map((row) => [row.id, row.y]));
      const vaseY = new Map(vaseRows.map((row) => [row.id, row.y]));
      const focusedArts = new Set(selected?.type === "art" ? [selected.id] : []);

      const edges = [];
      for (const art of arts) {
        const ay = artY.get(art.id) + 17;
        for (const flower of art.flowers) {
          const fy = (flowerY.get(flower.id) ?? ay) + 17;
          const focused = focusedArts.has(art.id) || (selected?.type === "flower" && selected.id === flower.id);
          edges.push(\`<path class="edge\${focused ? " focused" : ""}" d="\${curvePath(flowerX + sideW, fy, artX, ay)}" stroke-width="\${Math.min(3, 1 + flower.need * .45)}"><title>\${escapeHtml(flower.label)} x\${flower.need} → \${escapeHtml(art.label)}</title></path>\`);
        }
        if (art.vaseId) {
          const vy = (vaseY.get(art.vaseId) ?? ay) + 17;
          const focused = focusedArts.has(art.id) || (selected?.type === "vase" && selected.id === art.vaseId);
          edges.push(\`<path class="edge vase-edge\${focused ? " focused" : ""}" d="\${curvePath(artX + nodeW, ay, vaseX, vy)}" stroke-width="1.4"><title>\${escapeHtml(art.label)} → \${escapeHtml(art.vaseLabel)} x1</title></path>\`);
        }
      }

      const flowerNodes = flowerRows.map((row) => makeNode("flower", row.id, row.label || \`\${row.name} (\${row.id})\`, \`关联花艺 \${row.links.length} / 全量 \${row.artCount}\`, flowerX, row.y, sideW));
      const artNodes = arts.map((art) => makeNode("art", art.id, art.label, \`售价 \${art.saleText}；花瓶 \${art.vaseId || "-"}\`, artX, artY.get(art.id), nodeW));
      const vaseNodes = vaseRows.map((row) => makeNode("vase", row.id, row.label || \`\${row.name} (\${row.id})\`, \`关联花艺 \${row.links.length} / 全量 \${row.artCount}\`, vaseX, row.y, sideW));

      els.graph.setAttribute("viewBox", \`0 0 1150 \${height}\`);
      els.graph.setAttribute("height", height);
      els.graph.innerHTML = \`
        <text class="lane-title" x="\${flowerX}" y="24">花朵（\${flowerRows.length}）</text>
        <text class="lane-title" x="\${artX}" y="24">花艺（\${arts.length}）</text>
        <text class="lane-title" x="\${vaseX}" y="24">花瓶（\${vaseRows.length}）</text>
        <g class="edges">\${edges.join("")}</g>
        <g class="nodes">\${flowerNodes.join("")}\${artNodes.join("")}\${vaseNodes.join("")}</g>
      \`;
      els.graph.querySelectorAll(".node").forEach((node) => {
        node.addEventListener("click", () => {
          selected = {
            type: node.dataset.type,
            id: Number(node.dataset.id),
          };
          render();
        });
      });

      const edgeCount = arts.reduce((sum, art) => sum + art.flowers.length + (art.vaseId ? 1 : 0), 0);
      els.statArts.textContent = arts.length + "/" + DATA.stats.artCount;
      els.statFlowers.textContent = flowerRows.length + "/" + DATA.stats.flowerCount;
      els.statVases.textContent = vaseRows.length + "/" + DATA.stats.vaseCount;
      els.statEdges.textContent = edgeCount + "/" + DATA.stats.edgeCount;
      const selectedText = selected ? \`当前选择：\${selected.type} \${selected.id}；\` : "";
      els.graphHint.textContent = \`\${selectedText}当前图显示 \${arts.length}/\${DATA.stats.artCount} 个花艺、\${flowerRows.length}/\${DATA.stats.flowerCount} 种花、\${vaseRows.length}/\${DATA.stats.vaseCount} 个花瓶。点击节点可继续缩小关系，清除选择后回到筛选结果。\`;
      return arts;
    }

    function renderDetail(visibleArts) {
      if (!selected) {
        const topFlowers = [...DATA.flowers].slice(0, 20);
        const topVases = [...DATA.vases].slice(0, 16);
        els.detail.innerHTML = \`
          <div class="detail-card">
            <h3>高频花朵</h3>
            <div class="chips">\${topFlowers.map((item) => \`<span class="chip" data-type="flower" data-id="\${item.id}">\${escapeHtml(item.name)} · \${item.artCount}</span>\`).join("")}</div>
          </div>
          <div class="detail-card">
            <h3>高频花瓶</h3>
            <div class="chips">\${topVases.map((item) => \`<span class="chip" data-type="vase" data-id="\${item.id}">\${escapeHtml(item.name)} · \${item.artCount}</span>\`).join("")}</div>
          </div>\`;
      } else if (selected.type === "art") {
        const art = byArt.get(selected.id);
        els.detail.innerHTML = art ? \`
          <div class="detail-card">
            <h3>\${escapeHtml(art.name)} (\${art.id})</h3>
            <p>售价：<b>\${escapeHtml(art.saleText)}</b></p>
            <p>制作消耗：\${escapeHtml(art.createCostText)}</p>
            <p>花瓶：<span class="chip" data-type="vase" data-id="\${art.vaseId}">\${escapeHtml(art.vaseLabel)}</span></p>
          </div>
          <div class="detail-card">
            <h3>配方花朵</h3>
            <div class="chips">\${art.flowers.map((item) => \`<span class="chip" data-type="flower" data-id="\${item.id}">\${escapeHtml(item.label)} x\${item.need}</span>\`).join("")}</div>
          </div>\` : "";
      } else if (selected.type === "flower") {
        const flower = byFlower.get(selected.id);
        els.detail.innerHTML = \`
          <div class="detail-card">
            <h3>\${escapeHtml(flower?.name || "花朵")} (\${selected.id})</h3>
            <p>全量关联花艺：<b>\${flower?.artCount ?? 0}</b></p>
            <p>涉及花瓶：\${flower?.vaseCount ?? 0}</p>
            <p>最高关联售价：\${flower?.maxSalePrice ?? 0}</p>
          </div>
          <div class="detail-card">
            <h3>当前筛选中的花艺</h3>
            <div class="chips">\${visibleArts.slice(0, 80).map((art) => \`<span class="chip" data-type="art" data-id="\${art.id}">\${escapeHtml(art.name)} · \${art.salePrice}</span>\`).join("") || "无"}</div>
          </div>\`;
      } else if (selected.type === "vase") {
        const vase = byVase.get(selected.id);
        els.detail.innerHTML = \`
          <div class="detail-card">
            <h3>\${escapeHtml(vase?.name || "花瓶")} (\${selected.id})</h3>
            <p>全量关联花艺：<b>\${vase?.artCount ?? 0}</b></p>
            <p>涉及花朵：\${vase?.flowerCount ?? 0}</p>
            <p>最高关联售价：\${vase?.maxSalePrice ?? 0}</p>
          </div>
          <div class="detail-card">
            <h3>当前筛选中的花艺</h3>
            <div class="chips">\${visibleArts.slice(0, 80).map((art) => \`<span class="chip" data-type="art" data-id="\${art.id}">\${escapeHtml(art.name)} · \${art.salePrice}</span>\`).join("") || "无"}</div>
          </div>\`;
      }

      els.detail.querySelectorAll(".chip[data-type]").forEach((chip) => {
        chip.addEventListener("click", () => {
          selected = {
            type: chip.dataset.type,
            id: Number(chip.dataset.id),
          };
          render();
        });
      });
    }

    function renderTable(arts) {
      if (!arts.length) {
        els.table.innerHTML = '<div class="empty">没有匹配的花艺关系。</div>';
        return;
      }
      els.table.innerHTML = \`
        <table>
          <thead>
            <tr>
              <th style="width: 88px;">artId</th>
              <th>花艺</th>
              <th style="width: 110px;">售价</th>
              <th>花瓶</th>
              <th>花朵及数量</th>
            </tr>
          </thead>
          <tbody>
            \${arts.map((art) => \`
              <tr>
                <td class="num">\${art.id}</td>
                <td><button class="secondary row-select" data-type="art" data-id="\${art.id}" type="button">\${escapeHtml(art.name)}</button></td>
                <td class="num">\${escapeHtml(art.saleText)}</td>
                <td><span class="chip" data-type="vase" data-id="\${art.vaseId}">\${escapeHtml(art.vaseLabel)}</span></td>
                <td>\${art.flowers.map((flower) => \`<span class="chip" data-type="flower" data-id="\${flower.id}">\${escapeHtml(flower.label)} x\${flower.need}</span>\`).join(" ")}</td>
              </tr>\`).join("")}
          </tbody>
        </table>\`;
      els.table.querySelectorAll("[data-type][data-id]").forEach((node) => {
        node.addEventListener("click", () => {
          selected = {
            type: node.dataset.type,
            id: Number(node.dataset.id),
          };
          render();
        });
      });
    }

    function render() {
      const visibleArts = renderGraph();
      renderDetail(visibleArts);
      renderTable(visibleArts);
    }

    for (const el of [els.search, els.sort, els.limit, els.minPrice]) {
      el.addEventListener("input", () => {
        if (el === els.search) selected = null;
        render();
      });
      el.addEventListener("change", render);
    }
    els.clearSelection.addEventListener("click", () => {
      selected = null;
      render();
    });

    render();
  </script>
</body>
</html>`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const configPath = args.config || getDefaultStaticConfigPath();
  const outPath = args.out || DEFAULT_OUT_PATH;
  const data = buildGraphData(configPath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, buildHtml(data), "utf8");
  console.log(JSON.stringify({
    step: "flowerArtGraphGenerated",
    outPath,
    artCount: data.stats.artCount,
    flowerCount: data.stats.flowerCount,
    vaseCount: data.stats.vaseCount,
    edgeCount: data.stats.edgeCount,
  }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
