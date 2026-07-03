import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  getFlowerAcquisitionInfo,
  getFlowerCultivationCostInfo,
  loadFlowerSourceConfig,
} from "./flower-source-state.mjs";
import { flowerName, loadFlowerNameMap } from "./status-format.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

const DEFAULT_STATUS_PATH = "outputs/garden-status.json";
const DEFAULT_OUT_PATH = "outputs/flower-material-search.html";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--status") args.status = argv[++i];
    else if (arg === "--out") args.out = argv[++i];
    else if (arg === "--config") args.config = argv[++i];
  }
  return args;
}

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeText(value) {
  return String(value ?? "").trim();
}

function makeLabel(name, id) {
  return id ? `${name || `花-${id}`} (${id})` : name || "-";
}

function readJson(filePath, fallback = {}) {
  if (!fs.existsSync(filePath)) return fallback;
  const raw = fs.readFileSync(filePath, "utf8");
  return raw.trim() ? JSON.parse(raw) : fallback;
}

function itemKey(itemId) {
  return String(toNumber(itemId, null));
}

function buildInferredMaterialStock(statusRows = []) {
  const stocks = new Map();
  for (const row of statusRows) {
    for (const cost of row?.missingCultivationCost?.costs || []) {
      const id = toNumber(cost.itemId, null);
      const have = toNumber(cost.have, null);
      if (id != null && have != null) stocks.set(id, have);
    }
  }
  return stocks;
}

function knownFlowerIds(status, flowerNames, sourceConfig) {
  const ids = new Set();
  for (const id of Object.keys(flowerNames || {})) ids.add(toNumber(id, null));
  for (const row of status?.inventorySorted || []) ids.add(toNumber(row.flowerId, null));
  for (const id of sourceConfig?.flowerById?.keys?.() || []) ids.add(toNumber(id, null));
  return [...ids].filter((id) => id != null && id > 0).sort((a, b) => a - b);
}

function decorateMaterials(statusRow, cultivationCost, inferredStocks) {
  const missingByItemId = new Map(
    (statusRow?.missingCultivationCost?.costs || []).map((cost) => [itemKey(cost.itemId), cost]),
  );
  const inStatusSnapshot = Boolean(statusRow);

  const materials = (cultivationCost?.costs || []).map((cost) => {
    const id = toNumber(cost.itemId, null);
    const need = toNumber(cost.count, 0);
    const missingCost = missingByItemId.get(itemKey(id));
    if (missingCost) {
      const have = toNumber(missingCost.have, 0);
      const missing = Math.max(0, toNumber(missingCost.missing, 0));
      return {
        itemId: id,
        itemName: cost.itemName,
        need,
        have,
        haveText: String(have),
        missing,
        missingText: missing > 0 ? String(missing) : "0",
        status: missing > 0 ? "missing" : "ready",
        text: `${cost.itemName} (${id}) ${have}/${need}`,
      };
    }

    if (inStatusSnapshot) {
      return {
        itemId: id,
        itemName: cost.itemName,
        need,
        have: null,
        haveText: `>=${need}`,
        missing: 0,
        missingText: "0",
        status: "ready",
        text: `${cost.itemName} (${id}) >=${need}/${need}`,
      };
    }

    if (inferredStocks.has(id)) {
      const have = toNumber(inferredStocks.get(id), 0);
      const missing = Math.max(0, need - have);
      return {
        itemId: id,
        itemName: cost.itemName,
        need,
        have,
        haveText: String(have),
        missing,
        missingText: String(missing),
        status: missing > 0 ? "missing" : "ready",
        text: `${cost.itemName} (${id}) ${have}/${need}`,
      };
    }

    return {
      itemId: id,
      itemName: cost.itemName,
      need,
      have: null,
      haveText: "未知",
      missing: null,
      missingText: "待刷新确认",
      status: "unknown",
      text: `${cost.itemName} (${id}) 未知/${need}`,
    };
  });

  const missingMaterials = materials.filter((item) => item.status === "missing");
  const unknownMaterials = materials.filter((item) => item.status === "unknown");
  const totalMissing = missingMaterials.reduce((sum, item) => sum + toNumber(item.missing, 0), 0);
  const readyCount = materials.filter((item) => item.status === "ready").length;
  const status = unknownMaterials.length
    ? "unknown"
    : missingMaterials.length
      ? "missing"
      : "ready";

  return {
    materials,
    readyCount,
    missingMaterials,
    unknownMaterials,
    totalMissing,
    status,
    requiredText: materials.map((item) => `${item.itemName} (${item.itemId}) x${item.need}`).join("；") || "-",
    readyText: materials
      .filter((item) => item.status === "ready")
      .map((item) => `${item.itemName} (${item.itemId}) ${item.haveText}/${item.need}`)
      .join("；") || "-",
    missingText: missingMaterials
      .map((item) => `${item.itemName} (${item.itemId}) x${item.missing}`)
      .join("；") || (unknownMaterials.length ? "存在库存未知材料，需刷新状态确认" : "-"),
  };
}

export function buildFlowerMaterialSearchData({
  statusPath = DEFAULT_STATUS_PATH,
  configPath,
} = {}) {
  const status = readJson(statusPath, {});
  const flowerNames = loadFlowerNameMap();
  const effectiveConfigPath = configPath || getDefaultStaticConfigPath();
  const sourceConfig = loadFlowerSourceConfig(effectiveConfigPath);
  const statusRows = status.inventorySorted || [];
  const statusByFlowerId = new Map(statusRows.map((row) => [toNumber(row.flowerId, null), row]));
  const inferredStocks = buildInferredMaterialStock(statusRows);

  const flowers = knownFlowerIds(status, flowerNames, sourceConfig).map((flowerId) => {
    const statusRow = statusByFlowerId.get(flowerId);
    const name = statusRow?.flowerName || flowerName(flowerId, flowerNames);
    const acquisition = statusRow?.acquisition || getFlowerAcquisitionInfo(flowerId, sourceConfig);
    const cultivationCost = statusRow?.cultivationCost || getFlowerCultivationCostInfo(flowerId, sourceConfig);
    const materialInfo = decorateMaterials(statusRow, cultivationCost, inferredStocks);
    const lvlNumber = toNumber(statusRow?.rawLvl ?? statusRow?.lvl, null);
    const cultivated = Boolean(statusRow?.cultivated);

    return {
      flowerId,
      flowerName: name,
      flowerLabel: makeLabel(name, flowerId),
      count: toNumber(statusRow?.count, 0),
      lvl: statusRow?.lvl ?? "-",
      rawLvl: statusRow?.rawLvl ?? "",
      cultivated,
      cultivatedText: cultivated ? "已培育" : lvlNumber === 1 ? "未培育（等级1）" : "未培育",
      inStatusSnapshot: Boolean(statusRow),
      acquisitionText: statusRow?.acquisitionText || acquisition.sourceText || "-",
      maturityText: statusRow?.maturityText || "-",
      plantedCount: toNumber(statusRow?.plantedCount, 0),
      materialStatus: materialInfo.status,
      materialStatusText: materialInfo.status === "ready"
        ? "材料已满足"
        : materialInfo.status === "missing"
          ? `缺少 ${materialInfo.totalMissing}`
          : "库存待确认",
      materials: materialInfo.materials,
      readyMaterialsText: materialInfo.readyText,
      missingMaterialsText: materialInfo.missingText,
      requiredMaterialsText: materialInfo.requiredText,
      totalMissing: materialInfo.totalMissing,
      unknownMaterialCount: materialInfo.unknownMaterials.length,
      searchText: [
        flowerId,
        name,
        cultivated ? "已培育" : "未培育",
        statusRow?.count,
        statusRow?.lvl,
        statusRow?.acquisitionText || acquisition.sourceText,
        materialInfo.requiredText,
        materialInfo.readyText,
        materialInfo.missingText,
      ].map(normalizeText).filter(Boolean).join(" ").toLowerCase(),
    };
  });

  const cultivatedCount = flowers.filter((row) => row.cultivated).length;
  const missingCount = flowers.filter((row) => row.materialStatus === "missing").length;
  const unknownCount = flowers.filter((row) => row.materialStatus === "unknown").length;

  return {
    updatedAt: status.updatedAt || "-",
    statusPath,
    configPath: effectiveConfigPath,
    generatedAt: new Date().toISOString(),
    summary: {
      total: flowers.length,
      cultivated: cultivatedCount,
      uncultivated: flowers.length - cultivatedCount,
      missing: missingCount,
      ready: flowers.length - missingCount - unknownCount,
      unknown: unknownCount,
      statusSnapshotRows: statusRows.length,
    },
    flowers,
  };
}

function escapeScriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function renderHtml(data) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="data:,">
  <title>花朵培育材料搜索</title>
  <style>
    :root {
      --bg: #f7f8f3;
      --panel: #ffffff;
      --text: #253025;
      --muted: #657066;
      --line: #dce4d7;
      --line-strong: #c2d2bd;
      --green: #276749;
      --green-soft: #e8f4eb;
      --red: #a83f39;
      --red-soft: #fff0ec;
      --amber: #8a6519;
      --amber-soft: #fff7df;
      --accent: #5b7f43;
      --shadow: 0 12px 28px rgba(32, 45, 28, 0.08);
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Microsoft YaHei", "PingFang SC", Arial, sans-serif;
      color: var(--text);
      background:
        radial-gradient(circle at top left, rgba(120, 158, 83, 0.16), transparent 32rem),
        linear-gradient(180deg, #fbfcf7 0, var(--bg) 20rem);
      min-height: 100vh;
    }

    .shell {
      width: min(1420px, calc(100vw - 32px));
      margin: 0 auto;
      padding: 26px 0 48px;
    }

    header {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 18px;
      align-items: end;
      margin-bottom: 18px;
    }

    h1 {
      margin: 0 0 8px;
      font-size: 30px;
      line-height: 1.18;
      letter-spacing: 0;
    }

    .subtle {
      color: var(--muted);
      font-size: 13px;
      line-height: 1.55;
    }

    .summary {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 10px;
      margin: 18px 0;
    }

    .stat {
      background: rgba(255, 255, 255, 0.88);
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 12px 14px;
      box-shadow: var(--shadow);
      min-height: 74px;
    }

    .stat span {
      display: block;
      color: var(--muted);
      font-size: 12px;
      margin-bottom: 7px;
    }

    .stat b {
      display: block;
      font-size: 24px;
      line-height: 1;
    }

    .toolbar {
      display: grid;
      grid-template-columns: minmax(280px, 1fr) 160px 160px 160px;
      gap: 10px;
      padding: 12px;
      background: rgba(255, 255, 255, 0.92);
      border: 1px solid var(--line);
      border-radius: 8px;
      box-shadow: var(--shadow);
      position: sticky;
      top: 0;
      z-index: 5;
    }

    input, select {
      width: 100%;
      height: 42px;
      border: 1px solid var(--line-strong);
      border-radius: 6px;
      padding: 0 12px;
      font: inherit;
      color: var(--text);
      background: #fff;
      outline: none;
    }

    input:focus, select:focus {
      border-color: var(--accent);
      box-shadow: 0 0 0 3px rgba(91, 127, 67, 0.14);
    }

    .sections {
      display: grid;
      gap: 18px;
      margin-top: 18px;
    }

    .section {
      background: rgba(255, 255, 255, 0.88);
      border: 1px solid var(--line);
      border-radius: 8px;
      box-shadow: var(--shadow);
      overflow: clip;
    }

    .section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 16px;
      border-bottom: 1px solid var(--line);
      background: #fbfdf8;
    }

    h2 {
      margin: 0;
      font-size: 18px;
      line-height: 1.2;
    }

    .section-count {
      color: var(--muted);
      font-size: 13px;
      white-space: nowrap;
    }

    .rows {
      display: grid;
      gap: 0;
    }

    .flower-row {
      display: grid;
      grid-template-columns: minmax(220px, 0.82fr) minmax(210px, 0.72fr) minmax(360px, 1.25fr) minmax(240px, 0.82fr);
      gap: 14px;
      padding: 14px 16px;
      border-bottom: 1px solid var(--line);
      align-items: start;
    }

    .flower-row:last-child { border-bottom: 0; }

    .flower-title {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
    }

    .flower-name {
      font-size: 17px;
      font-weight: 700;
      line-height: 1.28;
      overflow-wrap: anywhere;
    }

    .meta-line {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      color: var(--muted);
      font-size: 12px;
    }

    .pill {
      display: inline-flex;
      align-items: center;
      min-height: 24px;
      padding: 3px 8px;
      border-radius: 999px;
      border: 1px solid var(--line);
      background: #fff;
      font-size: 12px;
      color: var(--muted);
      white-space: nowrap;
    }

    .pill.cultivated { color: var(--green); border-color: #a9d2b5; background: var(--green-soft); }
    .pill.missing { color: var(--red); border-color: #efb1a7; background: var(--red-soft); }
    .pill.ready { color: var(--green); border-color: #a9d2b5; background: var(--green-soft); }
    .pill.unknown { color: var(--amber); border-color: #ead086; background: var(--amber-soft); }

    .field {
      min-width: 0;
    }

    .field-label {
      color: var(--muted);
      font-size: 12px;
      margin-bottom: 7px;
    }

    .field-value {
      font-size: 13px;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }

    .materials {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .material {
      display: inline-flex;
      flex-direction: column;
      gap: 2px;
      min-width: 132px;
      max-width: 210px;
      border: 1px solid var(--line);
      border-radius: 7px;
      padding: 7px 8px;
      background: #fff;
    }

    .material.ready { border-color: #b9d9be; background: #f5fbf4; }
    .material.missing { border-color: #edb7ad; background: #fff6f2; }
    .material.unknown { border-color: #e5d08e; background: #fffaf0; }

    .material strong {
      font-size: 12px;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }

    .material span {
      color: var(--muted);
      font-size: 12px;
    }

    .empty {
      padding: 28px 16px;
      text-align: center;
      color: var(--muted);
      font-size: 14px;
    }

    mark {
      background: #f4df8d;
      color: inherit;
      padding: 0 2px;
      border-radius: 3px;
    }

    @media (max-width: 1100px) {
      header { grid-template-columns: 1fr; }
      .summary { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .toolbar { grid-template-columns: 1fr 1fr; }
      .flower-row { grid-template-columns: 1fr 1fr; }
    }

    @media (max-width: 720px) {
      .shell { width: min(100vw - 20px, 680px); padding-top: 16px; }
      h1 { font-size: 24px; }
      .summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .toolbar { grid-template-columns: 1fr; position: static; }
      .flower-row { grid-template-columns: 1fr; gap: 12px; }
      .material { max-width: none; width: 100%; }
    }
  </style>
</head>
<body>
  <main class="shell">
    <header>
      <div>
        <h1>花朵培育材料搜索</h1>
        <div class="subtle">覆盖全部花名与静态配置花种；按当前状态快照区分已培育和未培育。状态更新时间：${data.updatedAt}</div>
      </div>
      <div class="subtle">来源：${data.statusPath}<br>生成时间：${data.generatedAt}</div>
    </header>

    <section class="summary" id="summary"></section>

    <section class="toolbar" aria-label="搜索和筛选">
      <input id="search" type="search" placeholder="搜索花名、flowerId、材料名或材料ID">
      <select id="groupFilter">
        <option value="all">全部花朵</option>
        <option value="cultivated">只看已培育</option>
        <option value="uncultivated">只看未培育</option>
      </select>
      <select id="materialFilter">
        <option value="all">全部材料状态</option>
        <option value="missing">只看缺材料</option>
        <option value="ready">只看材料已满足</option>
        <option value="unknown">只看待确认</option>
      </select>
      <select id="sortBy">
        <option value="missing">缺口优先</option>
        <option value="id">flowerId 升序</option>
        <option value="stock">库存从少到多</option>
        <option value="name">花名排序</option>
      </select>
    </section>

    <section class="sections">
      <div class="section">
        <div class="section-head">
          <h2>已培育</h2>
          <div class="section-count" id="cultivatedCount"></div>
        </div>
        <div class="rows" id="cultivatedRows"></div>
      </div>
      <div class="section">
        <div class="section-head">
          <h2>未培育</h2>
          <div class="section-count" id="uncultivatedCount"></div>
        </div>
        <div class="rows" id="uncultivatedRows"></div>
      </div>
    </section>
  </main>

  <script id="flower-data" type="application/json">${escapeScriptJson(data)}</script>
  <script>
    const DATA = JSON.parse(document.getElementById("flower-data").textContent);
    const state = {
      query: "",
      group: "all",
      material: "all",
      sortBy: "missing",
    };

    const statusRank = { missing: 0, unknown: 1, ready: 2 };

    function escapeHtml(value) {
      return String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[char]));
    }

    function highlight(value) {
      const text = escapeHtml(value);
      const q = state.query.trim();
      if (!q) return text;
      const escaped = q.replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, "\\\\$&");
      return text.replace(new RegExp(escaped, "ig"), (match) => "<mark>" + match + "</mark>");
    }

    function sortRows(rows) {
      return [...rows].sort((a, b) => {
        if (state.sortBy === "id") return a.flowerId - b.flowerId;
        if (state.sortBy === "stock") return (a.count - b.count) || (a.flowerId - b.flowerId);
        if (state.sortBy === "name") return a.flowerName.localeCompare(b.flowerName, "zh-CN") || (a.flowerId - b.flowerId);
        return (statusRank[a.materialStatus] - statusRank[b.materialStatus])
          || (b.totalMissing - a.totalMissing)
          || (a.count - b.count)
          || (a.flowerId - b.flowerId);
      });
    }

    function filteredRows() {
      const q = state.query.trim().toLowerCase();
      return sortRows(DATA.flowers.filter((row) => {
        if (state.group === "cultivated" && !row.cultivated) return false;
        if (state.group === "uncultivated" && row.cultivated) return false;
        if (state.material !== "all" && row.materialStatus !== state.material) return false;
        return !q || row.searchText.includes(q);
      }));
    }

    function materialHtml(item) {
      return "<span class=\\"material " + item.status + "\\">"
        + "<strong>" + highlight(item.itemName + " (" + item.itemId + ")") + "</strong>"
        + "<span>已有 " + escapeHtml(item.haveText) + " / 需要 " + escapeHtml(item.need) + "</span>"
        + "<span>缺少 " + escapeHtml(item.missingText) + "</span>"
        + "</span>";
    }

    function rowHtml(row) {
      return "<article class=\\"flower-row\\">"
        + "<div class=\\"flower-title\\">"
        + "<div class=\\"flower-name\\">" + highlight(row.flowerName) + "</div>"
        + "<div class=\\"meta-line\\">"
        + "<span class=\\"pill " + (row.cultivated ? "cultivated" : "") + "\\">" + escapeHtml(row.cultivatedText) + "</span>"
        + "<span class=\\"pill\\">ID " + highlight(row.flowerId) + "</span>"
        + "<span class=\\"pill\\">库存 " + escapeHtml(row.count) + "</span>"
        + "<span class=\\"pill\\">等级 " + escapeHtml(row.lvl) + "</span>"
        + "<span class=\\"pill " + row.materialStatus + "\\">" + escapeHtml(row.materialStatusText) + "</span>"
        + "</div>"
        + "</div>"
        + "<div class=\\"field\\">"
        + "<div class=\\"field-label\\">获取途径 / 成熟间隔</div>"
        + "<div class=\\"field-value\\">" + highlight(row.acquisitionText) + "<br>" + escapeHtml(row.maturityText) + "</div>"
        + "</div>"
        + "<div class=\\"field\\">"
        + "<div class=\\"field-label\\">已有材料与需求</div>"
        + "<div class=\\"materials\\">" + row.materials.map(materialHtml).join("") + "</div>"
        + "</div>"
        + "<div class=\\"field\\">"
        + "<div class=\\"field-label\\">缺少的材料</div>"
        + "<div class=\\"field-value\\">" + highlight(row.missingMaterialsText) + "</div>"
        + "</div>"
        + "</article>";
    }

    function renderRows(target, rows) {
      target.innerHTML = rows.length
        ? rows.map(rowHtml).join("")
        : "<div class=\\"empty\\">没有匹配的花朵</div>";
    }

    function renderSummary(rows) {
      const cultivated = rows.filter((row) => row.cultivated).length;
      const uncultivated = rows.length - cultivated;
      const missing = rows.filter((row) => row.materialStatus === "missing").length;
      const ready = rows.filter((row) => row.materialStatus === "ready").length;
      const unknown = rows.filter((row) => row.materialStatus === "unknown").length;
      const cards = [
        ["匹配花朵", rows.length + " / " + DATA.summary.total],
        ["已培育", cultivated + " / " + DATA.summary.cultivated],
        ["未培育", uncultivated + " / " + DATA.summary.uncultivated],
        ["缺材料", missing + " / " + DATA.summary.missing],
        ["材料已满足", ready + " / " + DATA.summary.ready],
        ["待确认", unknown + " / " + DATA.summary.unknown],
      ];
      document.getElementById("summary").innerHTML = cards.map(([label, value]) =>
        "<div class=\\"stat\\"><span>" + escapeHtml(label) + "</span><b>" + escapeHtml(value) + "</b></div>"
      ).join("");
    }

    function render() {
      const rows = filteredRows();
      const cultivated = rows.filter((row) => row.cultivated);
      const uncultivated = rows.filter((row) => !row.cultivated);
      renderSummary(rows);
      document.getElementById("cultivatedCount").textContent = cultivated.length + " 个";
      document.getElementById("uncultivatedCount").textContent = uncultivated.length + " 个";
      renderRows(document.getElementById("cultivatedRows"), cultivated);
      renderRows(document.getElementById("uncultivatedRows"), uncultivated);
    }

    document.getElementById("search").addEventListener("input", (event) => {
      state.query = event.target.value;
      render();
    });
    document.getElementById("groupFilter").addEventListener("change", (event) => {
      state.group = event.target.value;
      render();
    });
    document.getElementById("materialFilter").addEventListener("change", (event) => {
      state.material = event.target.value;
      render();
    });
    document.getElementById("sortBy").addEventListener("change", (event) => {
      state.sortBy = event.target.value;
      render();
    });

    render();
  </script>
</body>
</html>
`;
}

export function writeFlowerMaterialSearchHtml(options = {}) {
  const data = buildFlowerMaterialSearchData(options);
  const outPath = options.outPath || DEFAULT_OUT_PATH;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, renderHtml(data), "utf8");
  return { outPath, data };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2));
  const result = writeFlowerMaterialSearchHtml({
    statusPath: args.status || DEFAULT_STATUS_PATH,
    configPath: args.config,
    outPath: args.out || DEFAULT_OUT_PATH,
  });
  console.log(JSON.stringify({
    outPath: result.outPath,
    total: result.data.summary.total,
    cultivated: result.data.summary.cultivated,
    uncultivated: result.data.summary.uncultivated,
    missing: result.data.summary.missing,
    unknown: result.data.summary.unknown,
  }, null, 2));
}
