/**
 * 自动化日志分块解析与时间推断（纯函数，无副作用）。
 *
 * 日志由自动化子进程直接写到 auto-plant-*.log：
 * - 每行一个紧凑 JSON（大部分 step）
 * - 部分 step 使用 JSON.stringify(value, null, 2) 多行块，行首为 "{"
 * - 日志本身不带时间戳，时间只能从块内已知字段（ISO / 毫秒）推断，
 *   再用文件创建/最后写入时间做边界，块与锚点之间按序号线性插值。
 */

const EPOCH_KEYS = ["requestStartedAtMs", "responseAtMs", "decisionAtMs", "startedAtMs"];
const ISO_KEYS = ["readyAt", "checkedAt", "updatedAt"];
const NESTED_ISO_PATHS = [["checkEntry", "checkedAt"]];
const MIN_TIME_MS = Date.UTC(2020, 0, 1);
const MAX_TIME_MS = Date.UTC(2100, 0, 1);

/**
 * 把日志文本切成 JSON 块。行首 "{" 开始一个块，花括号配平后结束；
 * 解析失败的块（例如正在写入的残块）直接丢弃。
 */
export function parseLogBlocks(text) {
  const blocks = [];
  let buffer = null;
  let depth = 0;
  const lines = String(text ?? "").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (buffer === null) {
      if (!trimmed.startsWith("{")) continue;
      buffer = [];
      depth = 0;
    }
    buffer.push(line);
    for (const char of line) {
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
    }
    if (depth <= 0) {
      const value = tryParseJson(buffer.join("\n"));
      if (value) blocks.push({ index: blocks.length, value });
      buffer = null;
    }
  }
  return blocks;
}

/** 从单个日志块中提取可用的时间锚点（毫秒），取不到返回 null。 */
export function extractTimestampMs(value) {
  if (!value || typeof value !== "object") return null;
  for (const key of EPOCH_KEYS) {
    const ms = normalizeMs(value[key]);
    if (ms != null) return ms;
  }
  for (const key of ISO_KEYS) {
    const ms = typeof value[key] === "string" ? Date.parse(value[key]) : null;
    if (normalizeMs(ms) != null) return normalizeMs(ms);
  }
  for (const [parentKey, childKey] of NESTED_ISO_PATHS) {
    const nested = value[parentKey];
    if (!nested || typeof nested !== "object") continue;
    const ms = typeof nested[childKey] === "string" ? Date.parse(nested[childKey]) : null;
    if (normalizeMs(ms) != null) return normalizeMs(ms);
  }
  return null;
}

/**
 * 给每个块推断时间：块内锚点 + 文件起止时间，锚点之间按块序号线性插值。
 * 返回与 blocks 等长的毫秒数组；完全无锚点时全部为 null。
 */
export function inferBlockTimestamps(blocks, options = {}) {
  const count = Array.isArray(blocks) ? blocks.length : 0;
  if (!count) return [];
  const startMs = normalizeMs(options.startedAtMs);
  const endMs = normalizeMs(options.finishedAtMs);
  const nodes = buildTimeNodes(blocks, startMs, endMs);
  if (!nodes.length) return new Array(count).fill(null);
  const times = new Array(count).fill(null);
  for (let index = 0; index < count; index += 1) {
    times[index] = interpolateTimeAt(nodes, index);
  }
  return times;
}

/** 从 auto-plant-YYYYMMDD-HHMMSS[-NNN].log 文件名解析出文件创建时间（本地时间）。 */
export function parseLogFileNameMs(fileName) {
  const match = String(fileName ?? "").match(/auto-plant-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  const ms = new Date(year, month - 1, day, hour, minute, second, 0).getTime();
  return normalizeMs(ms);
}

function tryParseJson(raw) {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

function normalizeMs(value) {
  const ms = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(ms)) return null;
  if (ms < MIN_TIME_MS || ms > MAX_TIME_MS) return null;
  return Math.round(ms);
}

function buildTimeNodes(blocks, startMs, endMs) {
  const anchors = [];
  let previous = null;
  for (const block of blocks) {
    const ms = extractTimestampMs(block.value);
    if (ms == null) continue;
    if (previous != null && ms < previous) continue;
    if (anchors.length && anchors[anchors.length - 1].index === block.index) {
      anchors[anchors.length - 1] = { index: block.index, ms };
    } else {
      anchors.push({ index: block.index, ms });
    }
    previous = ms;
  }
  // 文件创建时间晚了（复制/迁移会重置 birthtime）时不能拿来当“最早”边界，
  // 否则所有块都会被压到同一个时间点上。
  const nodes = [];
  const firstAnchor = anchors[0] || null;
  if (startMs != null && (!firstAnchor || startMs <= firstAnchor.ms)) {
    nodes.push({ index: -1, ms: startMs });
  }
  for (const anchor of anchors) nodes.push(anchor);
  if (endMs != null) {
    const last = nodes[nodes.length - 1];
    if (!last || endMs >= last.ms) nodes.push({ index: blocks.length, ms: endMs });
  }
  return nodes;
}

function interpolateTimeAt(nodes, index) {
  let previous = null;
  let next = null;
  for (const node of nodes) {
    if (node.index < index) {
      previous = node;
      continue;
    }
    next = node;
    break;
  }
  if (next && next.index === index) return next.ms;
  if (!previous) return next ? next.ms : null;
  if (!next) return previous.ms;
  const span = next.index - previous.index;
  if (!(span > 0)) return next.ms;
  const ratio = (index - previous.index) / span;
  return Math.round(previous.ms + (next.ms - previous.ms) * ratio);
}
