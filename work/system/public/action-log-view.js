/**
 * 控制台「操作日志」面板：把人话条目渲染成一条自动刷新、越滚越长的日志流。
 *
 * 只做渲染（纯函数 buildActionLogView + 增量 DOM 补丁），不做请求：
 * app.js 负责轮询 /api/profiles/:id/action-log 并把 entries 传进来。
 *
 * 需要的静态节点（阶段 2 接进 index.html）：
 *   actionLogPanel / actionLogCount / actionLogUpdatedAt / actionLogToggleChecks
 *   actionLogEmpty / actionLogError / actionLogLoading / actionLogList
 */
import {
  setAttributeIfChanged,
  setBooleanPropertyIfChanged,
  setTextIfChanged,
  toggleClassIfChanged,
} from "./dom-patch.js";

const MAX_RENDERED_ROWS = 200;
const ROW_STATUSES = ["ok", "error", "skipped"];
const NODE_IDS = [
  "actionLogPanel",
  "actionLogCount",
  "actionLogUpdatedAt",
  "actionLogToggleChecks",
  "actionLogEmpty",
  "actionLogError",
  "actionLogLoading",
  "actionLogList",
];

/** 纯视图：把接口返回变成可直接渲染的行数据。 */
export function buildActionLogView(options = {}) {
  const entries = Array.isArray(options.entries) ? options.entries : [];
  const includeChecks = options.includeChecks === true;
  const loading = options.loading === true;
  const errorText = String(options.error || "").trim();
  const profileId = String(options.profileId || "").trim();
  const limit = Number.isFinite(Number(options.limit)) ? Number(options.limit) : MAX_RENDERED_ROWS;
  const rows = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    if (entry.check === true && !includeChecks) continue;
    if (rows.length >= Math.min(limit, MAX_RENDERED_ROWS)) break;
    rows.push(buildRow(entry));
  }
  // 服务端会给出“过滤后的总数”；没给时按可见行数算，避免与折叠项对不上。
  const totalEntries = Number.isFinite(Number(options.totalEntries))
    ? Number(options.totalEntries)
    : rows.length;
  const hasProfile = Boolean(profileId);
  const emptyVisible = rows.length === 0 && !loading && !errorText;
  return {
    rows,
    countText: buildCountText({
      rows: rows.length,
      totalEntries,
      truncated: options.truncated === true,
    }),
    updatedAtText: formatUpdatedAt(options.generatedAt),
    toggleChecked: includeChecks,
    loading,
    loadingVisible: loading && rows.length === 0,
    emptyVisible,
    emptyText: hasProfile
      ? (includeChecks
        ? "日志里还没有可显示的动作记录。"
        : "暂时没有可显示的执行动作；勾选“包含检查/跳过”可以看到被跳过的动作。")
      : "先在左侧选择一个账号。",
    errorVisible: Boolean(errorText),
    errorText,
    hasProfile,
  };
}

function buildRow(entry) {
  const status = ROW_STATUSES.includes(entry.status) ? entry.status : "skipped";
  const cycle = Number.isFinite(Number(entry.cycle)) ? Number(entry.cycle) : null;
  const check = entry.check === true;
  const fallbackKey = String(entry.file || "") + "#" + String(entry.index ?? "");
  return {
    key: String(entry.key || fallbackKey),
    // 时间线要能跨天读懂：服务端已给出带年月日时分秒的 atText，旧字段 timeText 只作兼容回退。
    timeText: String(entry.atText || entry.timeText || "-"),
    cycleText: cycle != null && cycle > 0 ? "第 " + cycle + " 轮" : "",
    kindText: String(entry.kindText || ""),
    label: String(entry.label || ""),
    effectText: check ? "" : String(entry.effectsText || ""),
    status,
    statusText: String(entry.statusText || ""),
    check,
    errorText: entry.error && entry.error.text ? String(entry.error.text) : "",
    rawText: String(entry.raw || ""),
    rawVisible: Boolean(entry.raw),
  };
}

function buildCountText({ rows, totalEntries, truncated }) {
  if (!rows) return "暂无记录";
  if (truncated) return "显示最近 " + rows + " 条（本次扫描到 " + totalEntries + " 条）";
  if (totalEntries > rows) return "显示最近 " + rows + " 条（共 " + totalEntries + " 条）";
  return "共 " + rows + " 条";
}

function formatUpdatedAt(value) {
  if (!value) return "-";
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return "-";
  const date = new Date(ms);
  const pad = (item) => String(item).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " "
    + pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
}

export function createActionLogRenderer(getNode) {
  const nodes = Object.fromEntries(NODE_IDS.map((id) => [id, getNode(id)]));
  const document = nodes.actionLogList.ownerDocument;
  const records = new Map();

  return {
    render(view = {}) {
      const safe = view && typeof view === "object" ? view : {};
      setTextIfChanged(nodes.actionLogCount, safe.countText ?? "暂无记录");
      setTextIfChanged(nodes.actionLogUpdatedAt, safe.updatedAtText ?? "-");
      setBooleanPropertyIfChanged(nodes.actionLogToggleChecks, "checked", safe.toggleChecked === true);
      setBooleanPropertyIfChanged(nodes.actionLogLoading, "hidden", safe.loadingVisible !== true);
      setBooleanPropertyIfChanged(nodes.actionLogEmpty, "hidden", safe.emptyVisible !== true);
      setTextIfChanged(nodes.actionLogEmpty, safe.emptyText ?? "");
      setBooleanPropertyIfChanged(nodes.actionLogError, "hidden", safe.errorVisible !== true);
      setTextIfChanged(nodes.actionLogError, safe.errorText ?? "");
      reconcileRows(nodes.actionLogList, document, records, Array.isArray(safe.rows) ? safe.rows : []);
    },
  };
}

function reconcileRows(host, document, records, rows) {
  const desiredKeys = new Set(rows.map((row) => row.key));
  for (const [key, record] of records) {
    if (desiredKeys.has(key)) continue;
    record.root.remove();
    records.delete(key);
  }
  let cursor = host.firstChild || null;
  for (const row of rows) {
    let record = records.get(row.key);
    if (!record) {
      record = createRowRecord(document);
      records.set(row.key, record);
      record.root.classList.add("is-new");
    } else {
      record.root.classList.remove("is-new");
    }
    patchRow(record, row);
    if (record.root === cursor) {
      cursor = cursor.nextSibling || null;
      continue;
    }
    host.insertBefore(record.root, cursor);
  }
}

function createRowRecord(document) {
  const root = document.createElement("details");
  root.className = "action-log-row";
  const summary = document.createElement("summary");
  const time = document.createElement("span");
  time.className = "action-log-time";
  const cycle = document.createElement("span");
  cycle.className = "action-log-cycle";
  const kind = document.createElement("span");
  kind.className = "action-log-kind";
  const text = document.createElement("span");
  text.className = "action-log-text";
  const effects = document.createElement("span");
  effects.className = "action-log-effects";
  const status = document.createElement("span");
  status.className = "action-log-status";
  summary.append(time, cycle, kind, text, effects, status);
  const raw = document.createElement("pre");
  raw.className = "action-log-raw";
  root.append(summary, raw);
  return { root, summary, time, cycle, kind, text, effects, status, raw };
}

function patchRow(record, row) {
  setTextIfChanged(record.time, row.timeText);
  setTextIfChanged(record.cycle, row.cycleText);
  setTextIfChanged(record.kind, row.kindText);
  setTextIfChanged(record.text, row.label);
  setTextIfChanged(record.effects, row.effectText ? "→ " + row.effectText : "");
  setTextIfChanged(record.status, row.statusText);
  setTextIfChanged(record.raw, row.rawText);
  setAttributeIfChanged(record.root, "data-status", row.status);
  setAttributeIfChanged(record.root, "data-check", row.check ? "1" : "0");
  setAttributeIfChanged(record.status, "title", row.errorText || row.statusText);
  setBooleanPropertyIfChanged(record.effects, "hidden", !row.effectText);
  setBooleanPropertyIfChanged(record.raw, "hidden", !row.rawVisible);
  patchExclusiveClass(record.root, ROW_STATUSES, row.status);
}

function patchExclusiveClass(node, classNames, activeClass) {
  for (const className of classNames) {
    toggleClassIfChanged(node, className, className === activeClass);
  }
}
