// 状态文档格式化线：状态页/状态文档要用到的纯派生与纯格式化函数。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 13 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。
// ⚠️ 状态文档上下文缓存（statusDocumentContextCache）仍在主文件，
//    它三个读写函数（readStatusDocumentContext / rememberStatusDocumentContext /
//    clearStatusDocumentContextCache）与 readLastActionWaterDropFlow 也因此留在主文件。

import fs from "node:fs";
import path from "node:path";
import {
  getFlowerAcquisitionInfo,
  getFlowerCultivationCostInfo,
} from "./flower-source-state.mjs";
import { buildMissingCultivationCostInfo } from "./garden-land-refresh-line.mjs";
import {
  flowerName,
  formatDateTime,
  formatDuration,
} from "./status-format.mjs";
import {
  formatMaturitySeconds,
  formatPlainSeconds,
} from "./status-format-html.mjs";

export function decorateFlowerRows(rows, flowerNames, bag = {}) {
  return rows.map((item) => {
    const lvlNumber = Number(item.lvl);
    const hasLevel = Number.isFinite(lvlNumber);
    const cultivated = hasLevel && lvlNumber > 1;
    const acquisition = getFlowerAcquisitionInfo(item.flowerId);
    const cultivationCost = getFlowerCultivationCostInfo(item.flowerId);
    const missingCultivationCost = buildMissingCultivationCostInfo(cultivationCost, bag);
    return {
      flowerId: item.flowerId,
      flowerName: flowerName(item.flowerId, flowerNames),
      count: item.count,
      lvl: item.lvl || "-",
      rawLvl: item.lvl ?? "",
      cultivated,
      cultivatedText: cultivated ? "是" : hasLevel && lvlNumber === 1 ? "否（等级1）" : "否",
      seedId: acquisition.seedId,
      eliteId: acquisition.eliteId,
      acquisitionText: acquisition.sourceText,
      acquisition,
      cultivationCostText: cultivationCost.costText,
      cultivationCost,
      missingCultivationCostText: missingCultivationCost.costText,
      missingCultivationCost,
      maturitySeconds: item.maturitySeconds ?? null,
      maturityRawCd: item.maturityRawCd ?? null,
      maturityTimeStep: item.maturityTimeStep ?? null,
      maturityText: formatMaturitySeconds(item.maturitySeconds),
      baseMaturityText: formatMaturitySeconds(item.maturityRawCd),
      advanceHarvestIntervalReductionSeconds: item.advanceHarvestIntervalReductionSeconds ?? 0,
      advanceHarvestIntervalReductionText: formatPlainSeconds(item.advanceHarvestIntervalReductionSeconds ?? 0),
      advanceEffects: item.advanceEffects || {},
      advanceSlots: item.advanceSlots || [],
      maturitySource: item.maturitySource || "-",
      plantedCount: item.plantedCount ?? 0,
      cTimeText: formatDateTime(item.cTime),
    };
  });
}

export function sortStatusFlowerInventory(rows) {
  return [...rows].sort((a, b) => {
    if (a.cultivated !== b.cultivated) return a.cultivated ? -1 : 1;
    return Number(a.count || 0) - Number(b.count || 0) || Number(a.flowerId || 0) - Number(b.flowerId || 0);
  });
}

export function sortUncultivatedFlowerInventory(rows) {
  return [...rows].sort((a, b) => {
    const acquiredA = a.rawLvl !== "";
    const acquiredB = b.rawLvl !== "";
    if (acquiredA !== acquiredB) return acquiredA ? -1 : 1;
    return Number(a.count || 0) - Number(b.count || 0) || Number(a.flowerId || 0) - Number(b.flowerId || 0);
  });
}

export function getStatusMode(context = {}) {
  if (context.statusMode) return context.statusMode;
  if (context.step === "loopStatusRefresh") return "loop-refresh";
  if (String(context.step || "").includes("Error")) return "error";
  return "cycle-action";
}

export function getStatusPageLifecycle(context = {}) {
  const stopped = context.summary?.automationStopped?.stopped === true
    || Boolean(context.summary?.automationStopped?.reason);
  return {
    stopped,
    refreshEnabled: !stopped,
    countdownEnabled: !stopped,
  };
}

export function readStatusDocument(jsonPath) {
  try {
    if (!fs.existsSync(jsonPath)) return null;
    return JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  } catch {}
  return null;
}

export function cloneStatusContextValue(value) {
  if (value == null) return value;
  try {
    return structuredClone(value);
  } catch {
    return value;
  }
}

export function projectStatusDocumentContext(status = {}) {
  const summary = status?.summary && typeof status.summary === "object"
    ? status.summary
    : {};
  return {
    statusMode: status?.statusMode ?? null,
    lastActionWaterDropFlow: cloneStatusContextValue(status?.lastActionWaterDropFlow ?? null),
    resources: {
      waterDropFlow: cloneStatusContextValue(status?.resources?.waterDropFlow ?? null),
    },
    moduleHealth: cloneStatusContextValue(status?.moduleHealth ?? null),
    accountScheduler: cloneStatusContextValue(status?.accountScheduler ?? null),
    customerOrderScheduler: cloneStatusContextValue(status?.customerOrderScheduler ?? null),
    summary: {
      cycleErrors: cloneStatusContextValue(summary.cycleErrors ?? null),
      accountScheduler: cloneStatusContextValue(summary.accountScheduler ?? null),
      customerOrderScheduler: cloneStatusContextValue(summary.customerOrderScheduler ?? null),
    },
  };
}

export function getStatusDocumentContextCacheKey(jsonPath) {
  return path.resolve(String(jsonPath));
}

export function getNextMatureTime(land) {
  const times = land.rows
    .map((row) => row.nextTime ? Date.parse(row.nextTime) : 0)
    .filter((time) => time && time > Date.now())
    .sort((a, b) => a - b);
  return times[0] ? new Date(times[0]).toISOString() : null;
}

export function getNextMatureInSeconds(land) {
  const times = land.rows
    .map((row) => row.nextTime ? Date.parse(row.nextTime) : 0)
    .filter((time) => time && time > Date.now())
    .sort((a, b) => a - b);
  return times[0] ? Math.max(0, Math.ceil((times[0] - Date.now()) / 1000)) : null;
}

export function decorateDoubleGoldStatus(status) {
  return {
    ...status,
    remainingText: status?.active ? formatDuration(status.remainingMs) : "未开启",
    eTimeText: formatDateTime(status?.eTime),
  };
}

export function landStatusText(row) {
  if (row.empty) return "空地";
  if (row.mature) return "可收获";
  if (row.state === 1) return "已种植/待浇水";
  if (row.state === 2) return "成长中";
  if (row.state === 3) return "可收获";
  return `状态${row.state}`;
}

export function formatOrderRequirements(requirements = []) {
  if (!requirements.length) return "-";
  return requirements
    .map((item) => `${item.name} ${item.have}/${item.need}${item.missing ? ` 缺${item.missing}` : ""}`)
    .join("；");
}

export function formatCustomerRequirements(requirements = []) {
  if (!requirements.length) return "-";
  return requirements
    .map((item) => `${item.name} ${item.have}/${item.need}${item.missing ? ` 缺${item.missing}` : ""}`)
    .join("；");
}

export function orderAutoSubmitText(order) {
  if (order.canFinish) return "会提交";
  if (order.isVideo) return "跳过：视频/广告";
  return "不会提交";
}

export function formatCompletedCount(order) {
  return order?.completedCount ?? "-";
}

export function formatNullableCount(value) {
  return value ?? "-";
}

export function formatHistoryCustomerRequirement(requirements = []) {
  if (!requirements.length) return "-";
  return formatCustomerRequirements(requirements);
}

export function formatCustomerCheckOrders(orders = []) {
  if (!orders.length) return "-";
  return orders
    .map((order) => {
      const req = formatHistoryCustomerRequirement(order.flowerRequirements);
      return `NPC${order.npcId ?? "-"} ${order.statusText ?? "-"} ${order.artLabel ?? "-"} ${req}`;
    })
    .join("；");
}

export const CUSTOMER_ORDER_STATUS_RULE_TEXT = "不限制双倍金币时间；花坊币收益按官方 item 1002 与 cPrice×order.num 计算；按账号独立的花坊币收益放行列表精确选择 1/2/3，多选值均在满足既有库存/制作规则时制作或提交；已知但未选中的收益按官方按钮拒绝顾客订单，不更新历史审计记录；收益未知、订单/配置数据不足或放行列表为空时保持待处理并 fail-closed；历史最高收益仅作为审计数据，不参与当前放行决策；只有最终完成后才更新历史审计记录";
export const CUSTOMER_ORDER_ACTION_RULE_TEXT = "derive flower-shop coin from official item id 1002 and cPrice multiplied by order num; the account-scoped exact release list for rewards 1/2/3 decides which known orders may use the existing make/finish flow; confirmed insufficient recipe-flower stock or an inactive flower art takes priority and uses the official gs.orderCustomer.rejectOrder button; known rewards outside the selected list use the same official reject button; unknown reward, recipe/order data, or an empty release list remains pending and fail closed; historical maximum is audit-only and never gates the current decision, while history updates only after final completion";
