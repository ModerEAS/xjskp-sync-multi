/**
 * 操作日志解析引擎：把日志块逐条翻译成“人话动作条目”（纯函数，无 IO）。
 *
 * 文案词典在 action-log-rules.mjs；这里只负责：
 * 1) 顺序扫描时维护上下文（当前轮次、经验审计、订单完成数、福利宝箱可领数）；
 * 2) 把能从日志里算出来的变化挂到对应动作上（经验、水滴、订单完成数…）；
 * 3) 组装前端直接可渲染的条目结构。
 */
import { formatDateTime, flowerName } from "../status-format.mjs";
import { customerOrderActionLabel, KIND_TEXT, resolveStepRule } from "./action-log-rules.mjs";
import { errorFromText, numberOrNull } from "./action-log-text.mjs";

const RAW_TEXT_MAX = 2000;
const AUDIT_BUFFER_MAX = 24;

export const ACTION_LOG_STATUS_TEXT = Object.freeze({
  ok: "成功",
  error: "失败",
  skipped: "跳过",
});

/**
 * 主入口：把已解析的日志块按顺序翻译成条目（同文件内保持时间正序）。
 * @param {{ blocks: Array<{index:number,value:object}>, timestamps: number[], flowerNames?: object, file?: string }} input
 */
export function buildActionLogEntries({ blocks, timestamps, flowerNames = {}, file = "" } = {}) {
  const list = Array.isArray(blocks) ? blocks : [];
  const times = Array.isArray(timestamps) ? timestamps : [];
  const names = flowerNames && typeof flowerNames === "object" ? flowerNames : {};
  const context = {
    cycle: null,
    audits: [],
    orderCounts: { satin: null, decorate: null },
    pendingSubmit: null,
    benefitBoxAvailable: null,
    pendingBenefitBox: null,
    lastCustomerEntry: null,
    lastCustomerStep: null,
    lastCustomerType: null,
    lastFlowerUpgradeEvidence: null,
    flowerLabel: (flowerId) => (flowerId == null ? "" : flowerName(flowerId, names)),
    takeFlowerUpgradeEvidence: (block) => takeFlowerUpgradeEvidence(context, block),
  };
  const entries = [];
  let lastBlock = null;
  for (const block of list) {
    const value = block?.value;
    if (!value || typeof value !== "object") continue;
    const step = value.step;
    if (typeof step !== "string" || !step) continue;
    if (typeof value.cycle === "number") context.cycle = value.cycle;
    if (step === "experienceSettlementAudit" || step === "experienceUnexpectedSettlement") {
      collectExperienceAudit(context, value);
      continue;
    }
    if (step === "orderStatusParsed") {
      applyOrderStatusEffects(context, value);
      continue;
    }
    if (step === "benefitBoxActionPlan") {
      applyBenefitBoxEffects(context, value);
      continue;
    }
    if (step === "flowerUpgradeGuardEvidence") {
      // 升级回读证据紧挨在 flowerUpgrade / flowerUpgradeError 之前，先暂存，
      // 只有成功的升级条目才通过 takeFlowerUpgradeEvidence 认领一次。
      context.lastFlowerUpgradeEvidence = value;
      continue;
    }
    if (step === "customerOrderFlowerCurrencyHistoryUpdated") {
      applyCustomerOrderFlowerCurrencyEffect(context, value);
      continue;
    }
    if (step === "customerOrderActionStepDone") {
      mergeCustomerOrderStepDone(context, value);
      continue;
    }
    const rule = resolveStepRule(step);
    if (!rule) continue;
    if (isDuplicateBlock(step, value, lastBlock)) {
      lastBlock = { step, value };
      continue;
    }
    lastBlock = { step, value };
    const entry = buildEntry({ step, value, index: block.index, times, context, rule, file });
    if (!entry) continue;
    if (step === "specialOrderSubmitted") context.pendingSubmit = { kind: value.kind, entry };
    if (step === "benefitBoxReceived") context.pendingBenefitBox = entry;
    if (step === "customerOrderActionResponse") {
      context.lastCustomerEntry = entry;
      context.lastCustomerStep = numberOrNull(value.customerStep);
      context.lastCustomerType = typeof value.type === "string" ? value.type : null;
    }
    entries.push(entry);
  }
  return entries;
}

function buildEntry({ step, value, index, times, context, rule, file }) {
  const described = rule.describe(value, context) || null;
  if (!described) return null;
  const status = ACTION_LOG_STATUS_TEXT[described.status] ? described.status : "skipped";
  const atMs = Number.isFinite(times[index]) ? times[index] : null;
  // 纯检查、以及“什么都没发生”的跳过，默认折叠；只有真正出过手的动作才默认可见。
  const check = rule.check || status === "skipped";
  const effects = [];
  if (!check) {
    for (const effect of described.effects || []) effects.push(effect);
    // 经验只能挂到“知道用了哪个接口”的真实收益动作上，
    // 否则系统错误这类条目会误领上一个动作的结算经验。
    const claimIfaces = rule.ifaces && rule.ifaces.length ? rule.ifaces : ifaceList(value);
    if (claimIfaces.length) {
      const experienceEffect = takeExperienceEffect(context, claimIfaces);
      if (experienceEffect) effects.push(experienceEffect);
    }
  }
  const kind = check ? "check" : rule.kind;
  return {
    key: file + "#" + index,
    file,
    index,
    atMs,
    at: atMs == null ? null : new Date(atMs).toISOString(),
    atText: atMs == null ? "-" : formatDateTime(atMs),
    timeText: atMs == null ? "-" : formatTime(atMs),
    cycle: typeof value.cycle === "number" ? value.cycle : context.cycle,
    kind,
    kindText: KIND_TEXT[kind] || KIND_TEXT.other,
    label: acceptedLabel(described.label),
    target: described.target || "",
    status,
    statusText: ACTION_LOG_STATUS_TEXT[status],
    check,
    effects,
    effectsText: check ? "" : formatEffectsText(effects, described.knownNoChange === true),
    error: described.error || null,
    raw: formatRaw(value),
    rawTruncated: rawIsTruncated(value),
  };
}

function collectExperienceAudit(context, value) {
  const delta = numberOrNull(value.actualExpDelta);
  if (delta == null || delta === 0) return;
  context.audits.push({
    iface: typeof value.iface === "string" ? value.iface : null,
    delta,
    beforeExp: numberOrNull(value.beforeExp),
    resolvedExp: numberOrNull(value.resolvedExp),
    consumed: false,
  });
  while (context.audits.length > AUDIT_BUFFER_MAX) context.audits.shift();
}

/**
 * 经验变化只能从日志里的经验结算审计拿到：
 * 审计块紧挨在动作之前，按 iface 认领，认领后不再复用。
 */
function takeExperienceEffect(context, ifaces) {
  const wanted = Array.isArray(ifaces) ? ifaces.filter(Boolean) : [];
  if (!wanted.length) return null;
  for (let index = context.audits.length - 1; index >= 0; index -= 1) {
    const audit = context.audits[index];
    if (audit.consumed) continue;
    if (!audit.iface || !wanted.includes(audit.iface)) continue;
    audit.consumed = true;
    return {
      label: "经验",
      from: audit.beforeExp,
      to: audit.resolvedExp,
      delta: audit.delta,
      text: "经验 " + (audit.delta > 0 ? "+" : "") + audit.delta,
    };
  }
  return null;
}

/** 订单提交成功后，用下一次订单状态里的完成数算出“完成数 11→12”。 */
function applyOrderStatusEffects(context, value) {
  const next = {
    satin: numberOrNull(value?.satin?.completedCount),
    decorate: numberOrNull(value?.decorate?.completedCount),
  };
  const pending = context.pendingSubmit;
  if (pending) {
    const previous = context.orderCounts[pending.kind];
    const current = next[pending.kind];
    if (previous != null && current != null && current !== previous) {
      const label = pending.kind === "decorate" ? "装饰单完成数" : "丝绸单完成数";
      pending.entry.effects.push({
        label: "订单完成数",
        from: previous,
        to: current,
        delta: current - previous,
        text: label + " " + previous + "→" + current,
      });
      pending.entry.effectsText = formatEffectsText(pending.entry.effects);
    }
    context.pendingSubmit = null;
  }
  context.orderCounts = next;
}

/** 领完福利宝箱后，用下一次计划里的可领数量算出“1/8→0/8”。 */
function applyBenefitBoxEffects(context, value) {
  const available = typeof value.availableText === "string" ? value.availableText : null;
  const pending = context.pendingBenefitBox;
  if (pending && available) {
    const before = context.benefitBoxAvailable || "未知";
    pending.effects.push({
      label: "可领宝箱",
      from: before,
      to: available,
      delta: null,
      text: "可领宝箱 " + before + "→" + available,
    });
    pending.effectsText = formatEffectsText(pending.effects);
    context.pendingBenefitBox = null;
  }
  if (available) context.benefitBoxAvailable = available;
}

/**
 * 顾客订单花坊币奖励：只在成功动作之后、日志明确记为已发奖（rewritten history）时，
 * 挂到同一 cycle / customerStep 的上一笔成功顾客订单条目，且每笔只附一次。
 * reward 是订单奖励值（1/2/3），不是钱包余额前后实测差；日志没写就不猜。
 */
function applyCustomerOrderFlowerCurrencyEffect(context, value) {
  const entry = context.lastCustomerEntry;
  if (!entry || entry.status !== "ok") return;
  if (context.lastCustomerType === "rejectCustomerOrder") return;
  const cycle = numberOrNull(value?.cycle);
  if (cycle == null || entry.cycle !== cycle) return;
  const step = numberOrNull(value?.customerStep);
  if (step == null || context.lastCustomerStep == null || step !== context.lastCustomerStep) return;
  const reward = numberOrNull(value?.reward);
  if (reward == null || !Number.isSafeInteger(reward) || reward <= 0) return;
  if (entry.effects.some((effect) => effect.label === "花坊币")) return;
  entry.effects.push({
    label: "花坊币",
    from: null,
    to: null,
    delta: reward,
    text: "花坊币 +" + reward,
  });
  entry.effectsText = formatEffectsText(entry.effects);
}

/** 只把 confirmed 的相邻回读实测附到成功的升级条目；cycle/flowerId/lvl 缺一或不等都不认领。 */
function takeFlowerUpgradeEvidence(context, block) {
  const evidence = context.lastFlowerUpgradeEvidence;
  context.lastFlowerUpgradeEvidence = null;
  if (!evidence || evidence.confirmed !== true) return null;
  const cycle = numberOrNull(block?.cycle);
  const flowerId = numberOrNull(block?.flowerId);
  const lvl = numberOrNull(block?.lvl);
  if (cycle == null || flowerId == null || lvl == null) return null;
  if (cycle !== numberOrNull(evidence.cycle)) return null;
  if (flowerId !== numberOrNull(evidence.flowerId)) return null;
  if (lvl !== numberOrNull(evidence.lvl)) return null;
  return evidence;
}

/** 顾客订单动作的后续明细块：把“制作花艺，等待刷新后提交”这类结果补进上一行。 */
function mergeCustomerOrderStepDone(context, value) {
  const target = context.lastCustomerEntry;
  if (!target) return;
  const cycle = typeof value.cycle === "number" ? value.cycle : context.cycle;
  if (target.cycle !== cycle) return;
  // “完成订单”与动作句本身重复，不再追加括号说明。
  if (value.type === "finishCustomerOrder") return;
  const outcomeText = String(value.outcomeText ?? "").trim();
  if (!outcomeText) return;
  target.label = customerOrderActionLabel(value.type) + "（" + outcomeText + "）";
  if (value.err) {
    target.status = "error";
    target.statusText = ACTION_LOG_STATUS_TEXT.error;
    target.error = errorFromText(String(value.err));
  }
}

function formatEffectsText(effects, knownNoChange = false) {
  const list = (Array.isArray(effects) ? effects : [])
    .map((effect) => String(effect?.text || "").trim())
    .filter(Boolean);
  if (list.length) return list.join("，");
  return knownNoChange ? "无资源变化" : "资源变化未记录";
}

/** 同一个收获动作会被写两行日志（带/不带 blockedReason），这里按次合并。 */
function isDuplicateBlock(step, value, lastBlock) {
  if (!lastBlock || step !== "harvestMature" || lastBlock.step !== "harvestMature") return false;
  const previous = lastBlock.value || {};
  return previous.requestedCount === value.requestedCount
    && previous.harvestedCount === value.harvestedCount
    && previous.cycle === value.cycle;
}

function ifaceList(value) {
  return typeof value?.iface === "string" && value.iface ? [value.iface] : [];
}

function acceptedLabel(label) {
  const text = String(label ?? "").trim();
  return text || "操作";
}

function formatTime(ms) {
  const date = new Date(ms);
  const pad = (value) => String(value).padStart(2, "0");
  return pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
}

function formatRaw(value) {
  try {
    const text = JSON.stringify(value, null, 2);
    return text.length > RAW_TEXT_MAX ? text.slice(0, RAW_TEXT_MAX) + "\n…（已截断）" : text;
  } catch {
    return "";
  }
}

function rawIsTruncated(value) {
  try {
    return JSON.stringify(value, null, 2).length > RAW_TEXT_MAX;
  } catch {
    return false;
  }
}
