import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { buildGraphData } from "./generate-flower-art-graph.mjs";
import { buildFlowerMaterialSearchData } from "./generate-flower-material-search.mjs";
import {
  getFlowerAcquisitionInfo,
  getFlowerCultivationCostInfo,
  loadFlowerSourceConfig,
} from "./flower-source-state.mjs";
import {
  flowerName,
  formatFlowerLabel,
  loadFlowerNameMap,
} from "./status-format.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

const DEFAULT_STATUS_PATH = "outputs/garden-status.json";
const DEFAULT_STATIC_OUT_PATH = "outputs/flower-search-static.html";
const DEFAULT_ACCOUNT_OUT_PATH = "outputs/flower-search-account.html";

function parseArgs(argv) {
  const args = { mode: "both" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--mode") args.mode = argv[++i];
    else if (arg === "--config") args.config = argv[++i];
    else if (arg === "--status") args.status = argv[++i];
    else if (arg === "--out") args.out = argv[++i];
    else if (arg === "--static-out") args.staticOut = argv[++i];
    else if (arg === "--account-out") args.accountOut = argv[++i];
  }
  return args;
}

function toNumber(value, fallback = 0) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeText(value) {
  return String(value ?? "").trim();
}

function searchText(parts) {
  return parts.map((part) => normalizeText(part).toLowerCase()).filter(Boolean).join(" ");
}

function uniqueNumbers(values) {
  return [...new Set(values.map((value) => toNumber(value, null)).filter((value) => value != null))];
}

function formatNumber(value, emptyText = "-") {
  const n = toNumber(value, null);
  return n == null ? emptyText : String(n);
}

function formatSellRange(value) {
  return Array.isArray(value) && value.length
    ? value.map((item) => formatNumber(item)).join(" / ")
    : "-";
}

function getSourceFlower(sourceConfig, flowerId) {
  return sourceConfig?.flowerById?.get(String(flowerId)) || {};
}

function getSourceItem(sourceConfig, itemId) {
  return sourceConfig?.itemById?.get(String(itemId)) || {};
}

function getFlowerDisplayName(flowerId, {
  graphNameByFlowerId,
  sourceConfig,
  flowerNameMap,
} = {}) {
  const sourceItem = getSourceItem(sourceConfig, flowerId);
  return graphNameByFlowerId.get(flowerId)
    || sourceItem.name
    || sourceItem.sname
    || sourceItem.name1
    || flowerName(flowerId, flowerNameMap);
}

function buildGraphIndexes(graphData) {
  const artByFlowerId = new Map();
  const graphNameByFlowerId = new Map();

  for (const art of graphData.arts || []) {
    for (const flower of art.flowers || []) {
      const flowerId = toNumber(flower.id, null);
      if (!flowerId) continue;
      if (!artByFlowerId.has(flowerId)) artByFlowerId.set(flowerId, []);
      if (flower.name) graphNameByFlowerId.set(flowerId, flower.name);
      artByFlowerId.get(flowerId).push({
        artId: art.id,
        artName: art.name,
        artLabel: art.label,
        salePrice: toNumber(art.salePrice, 0),
        saleText: art.saleText || "-",
        need: toNumber(flower.need, 1),
        vaseId: toNumber(art.vaseId, null),
        vaseName: art.vaseName || "-",
        vaseLabel: art.vaseLabel || "-",
      });
    }
  }

  for (const rows of artByFlowerId.values()) {
    rows.sort((a, b) => (b.salePrice - a.salePrice) || (a.artId - b.artId));
  }

  return { artByFlowerId, graphNameByFlowerId };
}

function knownFlowerIds({ graphData, sourceConfig, accountMaterialData }) {
  const ids = [];
  for (const art of graphData.arts || []) {
    for (const flower of art.flowers || []) ids.push(flower.id);
  }
  for (const id of sourceConfig?.flowerById?.keys?.() || []) ids.push(id);
  for (const row of accountMaterialData?.flowers || []) ids.push(row.flowerId);
  return uniqueNumbers(ids).sort((a, b) => a - b);
}

function accountDefaultsForFlower(flowerId, flowerNameText) {
  return {
    flowerId,
    flowerName: flowerNameText,
    flowerLabel: `${flowerNameText} (${flowerId})`,
    count: 0,
    lvl: "-",
    cultivated: false,
    cultivatedText: "未培育",
    materialStatus: "unknown",
    materialStatusText: "库存待确认",
    totalMissing: 0,
    unknownMaterialCount: 0,
    materials: null,
  };
}

function decorateAccountMaterials(staticMaterials, accountRow) {
  if (Array.isArray(accountRow?.materials)) {
    return accountRow.materials.map((item) => ({
      itemId: toNumber(item.itemId, null),
      itemName: item.itemName,
      need: toNumber(item.need, 0),
      have: item.have ?? null,
      haveText: item.haveText ?? (item.have == null ? "未知" : String(item.have)),
      missing: item.missing ?? null,
      missingText: item.missingText ?? (item.missing == null ? "待刷新确认" : String(item.missing)),
      status: item.status || "unknown",
      text: item.text || `${item.itemName} (${item.itemId}) ${item.haveText ?? "未知"}/${item.need}`,
    }));
  }

  return staticMaterials.map((item) => ({
    ...item,
    have: null,
    haveText: "未知",
    missing: null,
    missingText: "待刷新确认",
    status: "unknown",
    text: `${item.itemName} (${item.itemId}) 未知/${item.need}`,
  }));
}

function summarizeMaterialsText(materials, mode) {
  if (mode === "account") {
    return materials.map((item) =>
      `${item.itemName} (${item.itemId}) 需要${item.need} 已有${item.haveText} 缺${item.missingText}`
    ).join("；") || "-";
  }
  return materials.map((item) => `${item.itemName} (${item.itemId}) x${item.need}`).join("；") || "-";
}

export function buildFlowerSearchData({
  mode = "static",
  configPath,
  statusPath = DEFAULT_STATUS_PATH,
  graphData,
  sourceConfig,
  accountMaterialData,
  flowerNameMap,
} = {}) {
  const normalizedMode = mode === "account" ? "account" : "static";
  const effectiveConfigPath = configPath || getDefaultStaticConfigPath();
  const effectiveGraphData = graphData || buildGraphData(effectiveConfigPath);
  const effectiveSourceConfig = sourceConfig || loadFlowerSourceConfig(effectiveConfigPath);
  const effectiveFlowerNameMap = flowerNameMap || loadFlowerNameMap();
  const effectiveAccountMaterialData = normalizedMode === "account"
    ? accountMaterialData || buildFlowerMaterialSearchData({ statusPath, configPath: effectiveConfigPath })
    : null;

  const { artByFlowerId, graphNameByFlowerId } = buildGraphIndexes(effectiveGraphData);
  const accountByFlowerId = new Map(
    (effectiveAccountMaterialData?.flowers || []).map((row) => [toNumber(row.flowerId, null), row]),
  );

  const flowers = knownFlowerIds({
    graphData: effectiveGraphData,
    sourceConfig: effectiveSourceConfig,
    accountMaterialData: effectiveAccountMaterialData,
  }).map((flowerId) => {
    const sourceFlower = getSourceFlower(effectiveSourceConfig, flowerId);
    const flowerNameText = getFlowerDisplayName(flowerId, {
      graphNameByFlowerId,
      sourceConfig: effectiveSourceConfig,
      flowerNameMap: effectiveFlowerNameMap,
    });
    const cultivationCost = getFlowerCultivationCostInfo(flowerId, effectiveSourceConfig);
    const acquisition = getFlowerAcquisitionInfo(flowerId, effectiveSourceConfig);
    const relatedArts = artByFlowerId.get(flowerId) || [];
    const vaseIds = new Set(relatedArts.map((art) => art.vaseId).filter(Boolean));
    const staticMaterials = (cultivationCost.costs || []).map((item) => ({
      itemId: item.itemId,
      itemName: item.itemName,
      need: item.count,
      text: item.text,
    }));
    const accountRow = normalizedMode === "account"
      ? accountByFlowerId.get(flowerId) || accountDefaultsForFlower(flowerId, flowerNameText)
      : null;
    const materials = normalizedMode === "account"
      ? decorateAccountMaterials(staticMaterials, accountRow)
      : staticMaterials;
    const maxArtSalePrice = relatedArts.reduce((max, art) => Math.max(max, art.salePrice), 0);
    const flowerGoldPrice = toNumber(sourceFlower.gld, null);
    const materialText = summarizeMaterialsText(materials, normalizedMode);
    const account = accountRow
      ? {
        count: toNumber(accountRow.count, 0),
        lvl: accountRow.lvl ?? "-",
        cultivated: Boolean(accountRow.cultivated),
        cultivatedText: accountRow.cultivatedText || (accountRow.cultivated ? "已培育" : "未培育"),
        materialStatus: accountRow.materialStatus || "unknown",
        materialStatusText: accountRow.materialStatusText || "库存待确认",
        totalMissing: toNumber(accountRow.totalMissing, 0),
        unknownMaterialCount: toNumber(accountRow.unknownMaterialCount, 0),
      }
      : null;

    return {
      flowerId,
      flowerName: flowerNameText,
      flowerLabel: formatFlowerLabel(flowerId, { [flowerId]: flowerNameText }),
      flowerGoldPrice,
      flowerGoldPriceText: flowerGoldPrice == null ? "-" : `${flowerGoldPrice} 金币`,
      sellRange: Array.isArray(sourceFlower.sellRange) ? sourceFlower.sellRange : [],
      sellRangeText: formatSellRange(sourceFlower.sellRange),
      acquisitionText: acquisition.sourceText || "-",
      materials,
      materialText,
      relatedArts,
      artCount: relatedArts.length,
      vaseCount: vaseIds.size,
      maxArtSalePrice,
      maxArtSaleText: maxArtSalePrice ? `${maxArtSalePrice} 金币` : "-",
      account,
      searchText: searchText([
        flowerId,
        flowerNameText,
        sourceFlower.gld,
        sourceFlower.sellRange,
        acquisition.sourceText,
        materialText,
        ...materials.flatMap((item) => [item.itemId, item.itemName]),
        ...relatedArts.flatMap((art) => [
          art.artId,
          art.artName,
          art.artLabel,
          art.saleText,
          art.vaseId,
          art.vaseName,
          art.vaseLabel,
        ]),
        account?.count,
        account?.lvl,
        account?.cultivatedText,
        account?.materialStatusText,
      ]),
    };
  });

  flowers.sort((a, b) => (b.artCount - a.artCount) || (a.flowerId - b.flowerId));
  const accountRows = flowers.filter((row) => row.account);
  const missingRows = accountRows.filter((row) => row.account.materialStatus === "missing");
  const unknownRows = accountRows.filter((row) => row.account.materialStatus === "unknown");

  return {
    mode: normalizedMode,
    accountEnabled: normalizedMode === "account",
    title: normalizedMode === "account" ? "综合花朵搜索（账号版）" : "综合花朵搜索（静态版）",
    generatedAt: new Date().toISOString(),
    updatedAt: effectiveAccountMaterialData?.updatedAt || "-",
    source: {
      configPath: effectiveConfigPath,
      statusPath: normalizedMode === "account" ? statusPath : null,
      flowerArtTable: "c_flowerArt",
      flowerTable: "c_flower",
      itemTable: "c_item",
    },
    summary: {
      total: flowers.length,
      withArt: flowers.filter((row) => row.artCount > 0).length,
      withoutArt: flowers.filter((row) => row.artCount === 0).length,
      artCount: effectiveGraphData.stats?.artCount ?? 0,
      vaseCount: effectiveGraphData.stats?.vaseCount ?? 0,
      accountRows: accountRows.length,
      cultivated: accountRows.filter((row) => row.account.cultivated).length,
      uncultivated: accountRows.filter((row) => !row.account.cultivated).length,
      missing: missingRows.length,
      ready: accountRows.filter((row) => row.account.materialStatus === "ready").length,
      unknown: unknownRows.length,
    },
    flowers,
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeScriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function formatGeneratedTime(value) {
  const ms = Date.parse(value);
  return Number.isFinite(ms)
    ? new Date(ms).toLocaleString("zh-CN", { hour12: false })
    : "-";
}

export function buildFlowerSearchHtml(data) {
  const safeJson = escapeScriptJson(data);
  const isAccount = data.mode === "account";
  const accountControls = isAccount
    ? `
      <select id="cultivatedFilter" aria-label="培育筛选">
        <option value="all">全部培育状态</option>
        <option value="cultivated">只看已培育</option>
        <option value="uncultivated">只看未培育</option>
      </select>
      <select id="materialFilter" aria-label="材料筛选">
        <option value="all">全部材料状态</option>
        <option value="missing">只看缺材料</option>
        <option value="ready">只看材料已满足</option>
        <option value="unknown">只看库存待确认</option>
      </select>`
    : "";
  const toolbarColumns = isAccount
    ? "minmax(280px, 1fr) 170px 170px 170px"
    : "minmax(280px, 1fr) 190px";
  const accountListenerScript = isAccount
    ? `
    document.getElementById("cultivatedFilter").addEventListener("change", (event) => {
      state.cultivated = event.target.value;
      render();
    });
    document.getElementById("materialFilter").addEventListener("change", (event) => {
      state.material = event.target.value;
      render();
    });`
    : "";

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="data:,">
  <title>${escapeHtml(data.title)}</title>
  <style>
    :root {
      --bg: #f5f7f1;
      --panel: #ffffff;
      --text: #243024;
      --muted: #667066;
      --line: #dce4d8;
      --line-strong: #c1cfbb;
      --green: #276749;
      --green-soft: #e8f4eb;
      --red: #a83f39;
      --red-soft: #fff0ec;
      --amber: #8a6519;
      --amber-soft: #fff7df;
      --blue: #285c93;
      --blue-soft: #edf5ff;
      --shadow: 0 12px 28px rgba(32, 45, 28, 0.08);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: linear-gradient(180deg, #fbfcf7 0, var(--bg) 280px);
      color: var(--text);
      font-family: "Microsoft YaHei", "PingFang SC", Arial, sans-serif;
      font-size: 14px;
      line-height: 1.45;
    }
    .shell {
      width: min(1480px, calc(100vw - 32px));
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
      grid-template-columns: repeat(${isAccount ? 7 : 5}, minmax(0, 1fr));
      gap: 10px;
      margin: 18px 0;
    }
    .stat {
      min-height: 74px;
      background: rgba(255, 255, 255, 0.9);
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 12px 14px;
      box-shadow: var(--shadow);
    }
    .stat span {
      display: block;
      color: var(--muted);
      font-size: 12px;
      margin-bottom: 7px;
    }
    .stat b {
      display: block;
      font-size: 23px;
      line-height: 1;
    }
    .toolbar {
      display: grid;
      grid-template-columns: ${toolbarColumns};
      gap: 10px;
      padding: 12px;
      background: rgba(255, 255, 255, 0.94);
      border: 1px solid var(--line);
      border-radius: 8px;
      box-shadow: var(--shadow);
      position: sticky;
      top: 0;
      z-index: 4;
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
      border-color: var(--green);
      box-shadow: 0 0 0 3px rgba(39, 103, 73, 0.13);
    }
    .result-info {
      margin: 14px 2px 10px;
      color: var(--muted);
      font-size: 13px;
    }
    .rows {
      display: grid;
      gap: 12px;
      margin-top: 12px;
    }
    .flower-row {
      background: rgba(255, 255, 255, 0.92);
      border: 1px solid var(--line);
      border-radius: 8px;
      box-shadow: var(--shadow);
      overflow: clip;
    }
    .row-main {
      display: grid;
      grid-template-columns: minmax(230px, 0.75fr) minmax(280px, 1fr) minmax(360px, 1.25fr) minmax(320px, 1.2fr);
      gap: 16px;
      padding: 15px 16px;
      align-items: start;
    }
    .flower-name {
      margin-bottom: 8px;
      font-size: 18px;
      font-weight: 700;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .meta-line, .chips, .materials, .arts {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .pill, .chip {
      display: inline-flex;
      align-items: center;
      min-height: 24px;
      border: 1px solid var(--line);
      border-radius: 999px;
      padding: 3px 8px;
      background: #fff;
      color: var(--muted);
      font-size: 12px;
      white-space: nowrap;
    }
    .pill.ready, .chip.ready { color: var(--green); border-color: #a9d2b5; background: var(--green-soft); }
    .pill.missing, .chip.missing { color: var(--red); border-color: #efb1a7; background: var(--red-soft); }
    .pill.unknown, .chip.unknown { color: var(--amber); border-color: #ead086; background: var(--amber-soft); }
    .pill.price { color: var(--blue); border-color: #b7cae2; background: var(--blue-soft); }
    .field-label {
      color: var(--muted);
      font-size: 12px;
      margin-bottom: 7px;
    }
    .field-value {
      font-size: 13px;
      line-height: 1.55;
      overflow-wrap: anywhere;
    }
    .material, .art {
      display: inline-flex;
      flex-direction: column;
      gap: 2px;
      min-width: 142px;
      max-width: 250px;
      border: 1px solid var(--line);
      border-radius: 7px;
      padding: 7px 8px;
      background: #fff;
    }
    .material.ready { border-color: #b9d9be; background: #f5fbf4; }
    .material.missing { border-color: #edb7ad; background: #fff6f2; }
    .material.unknown { border-color: #e5d08e; background: #fffaf0; }
    .material strong, .art strong {
      font-size: 12px;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .material span, .art span {
      color: var(--muted);
      font-size: 12px;
    }
    .empty {
      padding: 30px 16px;
      text-align: center;
      color: var(--muted);
      background: #fff;
      border: 1px solid var(--line);
      border-radius: 8px;
    }
    mark {
      background: #f4df8d;
      color: inherit;
      padding: 0 2px;
      border-radius: 3px;
    }
    @media (max-width: 1180px) {
      header { grid-template-columns: 1fr; }
      .summary { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .toolbar { grid-template-columns: 1fr 1fr; }
      .row-main { grid-template-columns: 1fr 1fr; }
    }
    @media (max-width: 720px) {
      .shell { width: min(100vw - 20px, 680px); padding-top: 16px; }
      h1 { font-size: 24px; }
      .summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .toolbar { grid-template-columns: 1fr; position: static; }
      .row-main { grid-template-columns: 1fr; gap: 12px; }
      .material, .art { max-width: none; width: 100%; }
    }
  </style>
</head>
<body>
  <main class="shell">
    <header>
      <div>
        <h1>${escapeHtml(data.title)}</h1>
        <div class="subtle">${isAccount
          ? `账号状态更新时间：${escapeHtml(data.updatedAt)}；材料缺口来自当前状态快照。`
          : "只使用静态配置，不读取账号库存、已有材料或缺口材料。"
        }</div>
      </div>
      <div class="subtle">配置：${escapeHtml(data.source.configPath)}<br>生成时间：${escapeHtml(formatGeneratedTime(data.generatedAt))}</div>
    </header>

    <section class="summary" id="summary"></section>

    <section class="toolbar" aria-label="搜索和筛选">
      <input id="search" type="search" placeholder="搜索花名、花ID、花艺、花瓶、材料名或材料ID">
      <select id="sortBy" aria-label="排序">
        <option value="${isAccount ? "missing" : "artCount"}">${isAccount ? "缺口优先" : "关联花艺数"}</option>
        <option value="maxArtPrice">最高花艺售价</option>
        <option value="flowerPrice">花朵价格</option>
        <option value="name">花名排序</option>
        <option value="id">flowerId 升序</option>
      </select>${accountControls}
    </section>

    <div class="result-info" id="resultInfo"></div>
    <section class="rows" id="rows"></section>
  </main>

  <script id="flower-search-data" type="application/json">${safeJson}</script>
  <script>
    const DATA = JSON.parse(document.getElementById("flower-search-data").textContent);
    const state = {
      query: "",
      sortBy: "${isAccount ? "missing" : "artCount"}",
      cultivated: "all",
      material: "all",
    };
    const isAccount = DATA.mode === "account";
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

    function filteredRows() {
      const q = state.query.trim().toLowerCase();
      const rows = DATA.flowers.filter((row) => {
        if (q && !row.searchText.includes(q)) return false;
        if (isAccount && state.cultivated === "cultivated" && !row.account?.cultivated) return false;
        if (isAccount && state.cultivated === "uncultivated" && row.account?.cultivated) return false;
        if (isAccount && state.material !== "all" && row.account?.materialStatus !== state.material) return false;
        return true;
      });
      return rows.sort((a, b) => {
        if (state.sortBy === "id") return a.flowerId - b.flowerId;
        if (state.sortBy === "name") return a.flowerName.localeCompare(b.flowerName, "zh-CN") || (a.flowerId - b.flowerId);
        if (state.sortBy === "flowerPrice") return (b.flowerGoldPrice || 0) - (a.flowerGoldPrice || 0) || (a.flowerId - b.flowerId);
        if (state.sortBy === "maxArtPrice") return b.maxArtSalePrice - a.maxArtSalePrice || (a.flowerId - b.flowerId);
        if (state.sortBy === "missing") {
          return (statusRank[a.account?.materialStatus] ?? 9) - (statusRank[b.account?.materialStatus] ?? 9)
            || (b.account?.totalMissing || 0) - (a.account?.totalMissing || 0)
            || (a.account?.count || 0) - (b.account?.count || 0)
            || (a.flowerId - b.flowerId);
        }
        return b.artCount - a.artCount || b.maxArtSalePrice - a.maxArtSalePrice || (a.flowerId - b.flowerId);
      });
    }

    function renderSummary(rows) {
      const cards = [
        ["匹配花朵", rows.length + " / " + DATA.summary.total],
        ["有关联花艺", rows.filter((row) => row.artCount > 0).length + " / " + DATA.summary.withArt],
        ["花艺总数", DATA.summary.artCount],
        ["花瓶总数", DATA.summary.vaseCount],
        ["最高花艺售价", Math.max(0, ...rows.map((row) => row.maxArtSalePrice))],
      ];
      if (isAccount) {
        cards.push(
          ["已培育", rows.filter((row) => row.account?.cultivated).length + " / " + DATA.summary.cultivated],
          ["缺材料", rows.filter((row) => row.account?.materialStatus === "missing").length + " / " + DATA.summary.missing],
        );
      }
      document.getElementById("summary").innerHTML = cards.map(([label, value]) =>
        "<div class=\\"stat\\"><span>" + escapeHtml(label) + "</span><b>" + escapeHtml(value) + "</b></div>"
      ).join("");
    }

    function materialHtml(item) {
      const status = isAccount ? item.status : "";
      const detail = isAccount
        ? "已有 " + escapeHtml(item.haveText) + " / 需要 " + escapeHtml(item.need) + "；缺少 " + escapeHtml(item.missingText)
        : "需要 " + escapeHtml(item.need);
      return "<span class=\\"material " + escapeHtml(status) + "\\">"
        + "<strong>" + highlight(item.itemName + " (" + item.itemId + ")") + "</strong>"
        + "<span>" + detail + "</span>"
        + "</span>";
    }

    function artHtml(art) {
      return "<span class=\\"art\\">"
        + "<strong>" + highlight(art.artName + " (" + art.artId + ")") + "</strong>"
        + "<span>售价 " + escapeHtml(art.saleText) + "；需本花 x" + escapeHtml(art.need) + "</span>"
        + "<span>花瓶 " + highlight(art.vaseLabel) + "</span>"
        + "</span>";
    }

    function rowHtml(row) {
      const account = row.account;
      const accountPills = isAccount
        ? "<span class=\\"pill\\">库存 " + escapeHtml(account?.count ?? 0) + "</span>"
          + "<span class=\\"pill\\">等级 " + escapeHtml(account?.lvl ?? "-") + "</span>"
          + "<span class=\\"pill " + (account?.cultivated ? "ready" : "") + "\\">" + escapeHtml(account?.cultivatedText ?? "未培育") + "</span>"
          + "<span class=\\"pill " + escapeHtml(account?.materialStatus ?? "unknown") + "\\">" + escapeHtml(account?.materialStatusText ?? "库存待确认") + "</span>"
        : "";
      const artList = row.relatedArts.length
        ? row.relatedArts.slice(0, 18).map(artHtml).join("")
        : "<span class=\\"pill unknown\\">暂无关联花艺</span>";
      const moreArts = row.relatedArts.length > 18
        ? "<div class=\\"field-value\\">另有 " + escapeHtml(row.relatedArts.length - 18) + " 个花艺，可用搜索缩小范围。</div>"
        : "";
      return "<article class=\\"flower-row\\">"
        + "<div class=\\"row-main\\">"
        + "<div>"
        + "<div class=\\"flower-name\\">" + highlight(row.flowerName) + "</div>"
        + "<div class=\\"meta-line\\">"
        + "<span class=\\"pill\\">ID " + highlight(row.flowerId) + "</span>"
        + "<span class=\\"pill price\\">花朵 " + escapeHtml(row.flowerGoldPriceText) + "</span>"
        + "<span class=\\"pill\\">范围 " + escapeHtml(row.sellRangeText) + "</span>"
        + accountPills
        + "</div>"
        + "</div>"
        + "<div>"
        + "<div class=\\"field-label\\">关联汇总</div>"
        + "<div class=\\"field-value\\">花艺 " + escapeHtml(row.artCount) + " 个；花瓶 " + escapeHtml(row.vaseCount) + " 个；最高花艺售价 " + escapeHtml(row.maxArtSaleText) + "</div>"
        + "<div class=\\"field-label\\" style=\\"margin-top:8px\\">获取途径</div>"
        + "<div class=\\"field-value\\">" + highlight(row.acquisitionText) + "</div>"
        + "</div>"
        + "<div>"
        + "<div class=\\"field-label\\">培育材料</div>"
        + "<div class=\\"materials\\">" + row.materials.map(materialHtml).join("") + "</div>"
        + "</div>"
        + "<div>"
        + "<div class=\\"field-label\\">关联花艺和花瓶</div>"
        + "<div class=\\"arts\\">" + artList + "</div>"
        + moreArts
        + "</div>"
        + "</div>"
        + "</article>";
    }

    function render() {
      const rows = filteredRows();
      renderSummary(rows);
      document.getElementById("resultInfo").textContent = "当前显示 " + rows.length + " / " + DATA.summary.total + " 个花朵";
      document.getElementById("rows").innerHTML = rows.length
        ? rows.map(rowHtml).join("")
        : "<div class=\\"empty\\">没有匹配的花朵</div>";
    }

    document.getElementById("search").addEventListener("input", (event) => {
      state.query = event.target.value;
      render();
    });
    document.getElementById("sortBy").addEventListener("change", (event) => {
      state.sortBy = event.target.value;
      render();
    });
${accountListenerScript}
    render();
  </script>
</body>
</html>`;
}

export function writeFlowerSearchHtml({
  mode = "static",
  configPath,
  statusPath = DEFAULT_STATUS_PATH,
  outPath,
} = {}) {
  const data = buildFlowerSearchData({ mode, configPath, statusPath });
  const targetPath = outPath || (mode === "account" ? DEFAULT_ACCOUNT_OUT_PATH : DEFAULT_STATIC_OUT_PATH);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, buildFlowerSearchHtml(data), "utf8");
  return { outPath: targetPath, data };
}

export function writeFlowerSearchOutputs(options = {}) {
  const mode = options.mode || "both";
  const outputs = [];
  if (mode === "static" || mode === "both") {
    outputs.push(writeFlowerSearchHtml({
      mode: "static",
      configPath: options.configPath,
      statusPath: options.statusPath,
      outPath: options.staticOutPath || (mode === "static" ? options.outPath : null),
    }));
  }
  if (mode === "account" || mode === "both") {
    outputs.push(writeFlowerSearchHtml({
      mode: "account",
      configPath: options.configPath,
      statusPath: options.statusPath,
      outPath: options.accountOutPath || (mode === "account" ? options.outPath : null),
    }));
  }
  return outputs;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2));
  const outputs = writeFlowerSearchOutputs({
    mode: args.mode,
    configPath: args.config,
    statusPath: args.status || DEFAULT_STATUS_PATH,
    outPath: args.out,
    staticOutPath: args.staticOut,
    accountOutPath: args.accountOut,
  });
  console.log(JSON.stringify({
    outputs: outputs.map((item) => ({
      mode: item.data.mode,
      outPath: item.outPath,
      total: item.data.summary.total,
      withArt: item.data.summary.withArt,
      missing: item.data.summary.missing,
      unknown: item.data.summary.unknown,
    })),
  }, null, 2));
}
