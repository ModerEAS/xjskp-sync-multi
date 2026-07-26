import fs from "node:fs";
import {
  decodeConfigRows,
  findConfigTable,
} from "./flower-level-config.mjs";
import { getBag } from "./garden-state.mjs";
import { getDefaultStaticConfigPath } from "./static-config-path.mjs";

export const TEAM_ORDER_IFACES = Object.freeze({
  takeOrder: "gs.orderTeam.takeOrder",
  submitOrder: "gs.orderTeam.submitOrder",
  refreshOrder: "gs.orderTeam.refreshOrder",
  recvRwd: "gs.orderTeam.recvRwd",
  storeOrder: "gs.orderTeam.storeOrder",
  takeStoredOrder: "gs.orderTeam.takeStoredOrder",
});

export const TEAM_ORDER_SCHEMA_NAMES = Object.freeze({
  takeOrder: "G.GS.orderTeamIface.IArg_takeOrder",
  submitOrder: "G.GS.orderTeamIface.IArg_submitOrder",
  refreshOrder: "G.GS.orderTeamIface.IArg_refreshOrder",
  recvRwd: "G.GS.orderTeamIface.IArg_recvRwd",
  storeOrder: "G.GS.orderTeamIface.IArg_storeOrder",
  takeStoredOrder: "G.GS.orderTeamIface.IArg_takeStoredOrder",
});

function toNumber(value, fallback = 0) {
  if (value == null || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function toTimeMs(value) {
  if (value == null || value === "") return null;
  if (value instanceof Date) {
    const timeMs = value.getTime();
    return Number.isFinite(timeMs) ? timeMs : null;
  }

  const numeric = typeof value === "number"
    ? value
    : typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value.trim())
      ? Number(value)
      : null;
  if (Number.isFinite(numeric)) {
    // Current Unix timestamps in seconds are 10 digits; short test values remain milliseconds.
    return Math.abs(numeric) >= 1_000_000_000 && Math.abs(numeric) < 100_000_000_000
      ? numeric * 1000
      : numeric;
  }

  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function getStoredOrderExpireTime(order) {
  return order?.expireTime ?? order?.eTime ?? order?.endTime ?? null;
}

export function loadTeamOrderConfig(filePath = getDefaultStaticConfigPath()) {
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const rows = decodeConfigRows(findConfigTable(raw, "c_orderTeam"), "c_orderTeam");
  const globals = rows.find((row) => Number(row.id) === -1);
  const orders = new Map(
    rows
      .filter((row) => Number(row.id) > 0)
      .map((row) => [Number(row.id), {
        orderNum: Number(row.id),
        flowerNum: Number(row.flowerNum),
        magnification: Number(row.magnification),
        magnificationShow: row.magnificationShow || null,
      }]),
  );

  return {
    sourcePath: filePath,
    triggerCounts: globals.$orderNeed.map(Number),
    durationSeconds: Number(globals.$orderTeamTime),
    maxOrderNum: Number(globals.$orderMax),
    refreshPerSecond: Number(globals.$orderMaxSecond),
    storeSeconds: Number(globals.$storeTime),
    paidRenewCost: globals.$orderTeamBuyCost,
    rewardBase: globals.$orderRwdBase,
    orders,
  };
}

export function summarizeTeamOrder(syncValue, options = {}) {
  const config = options.config || loadTeamOrderConfig(options.configPath);
  const nowMs = options.nowMs ?? Date.now();
  const order = syncValue?.orderTeamTot?.orderTeam || null;
  const rawStatus = order ? toNumber(order.status, 0) : null;
  const startTimeMs = toTimeMs(order?.startTime);
  const durationMs = Math.max(0, toNumber(config?.durationSeconds) * 1000);
  const expiresAtMs = startTimeMs != null && durationMs ? startTimeMs + durationMs : null;
  const expiredByServerTime = rawStatus === 2
    && expiresAtMs != null
    && nowMs >= expiresAtMs;
  const effectiveStatus = expiredByServerTime ? 3 : rawStatus;
  const orderNum = toNumber(order?.orderNum, null);
  const flowerId = toNumber(order?.flowerId, null);
  const orderConfig = orderNum == null ? null : config?.orders?.get(orderNum) || null;
  const flowerNames = options.flowerNames || options.nameMap || {};
  const bag = getBag(syncValue);
  const have = flowerId == null ? null : toNumber(bag[flowerId] ?? bag[String(flowerId)]);
  const need = orderConfig?.flowerNum ?? null;

  return {
    kind: "team-order",
    sourcePath: "orderTeamTot.orderTeam",
    exists: Boolean(order),
    status: rawStatus,
    effectiveStatus,
    expiredByServerTime,
    startTime: order?.startTime ?? null,
    startTimeMs,
    expiresAtMs,
    expiresAt: expiresAtMs == null ? null : new Date(expiresAtMs).toISOString(),
    remainingMs: expiresAtMs == null ? null : Math.max(0, expiresAtMs - nowMs),
    orderNum,
    flowerId,
    flowerName: flowerId == null ? null : flowerNames[flowerId] ?? flowerNames[String(flowerId)] ?? null,
    need,
    have,
    missing: need == null || have == null ? null : Math.max(0, need - have),
    canSubmit: effectiveStatus === 2 && need != null && have >= need,
  };
}

export function selectEarliestStoredOrder(storedOrders, nowMs = Date.now()) {
  const validRows = (Array.isArray(storedOrders) ? storedOrders : Object.values(storedOrders || {}))
    .map((order) => ({ order, expiresAtMs: toTimeMs(getStoredOrderExpireTime(order)) }))
    .filter(({ expiresAtMs }) => expiresAtMs > nowMs)
    .sort((left, right) => left.expiresAtMs - right.expiresAtMs);
  return validRows[0]?.order || null;
}

export function evaluateTeamOrderCapability(syncValue, config, options = {}) {
  const schemas = options.schemas || {};
  const order = syncValue?.orderTeamTot?.orderTeam;
  const configReady = config?.orders instanceof Map
    && config.orders.size === 160
    && config.durationSeconds === 50
    && config.maxOrderNum === 160
    && config.refreshPerSecond === 4;
  const statusReady = order == null
    || [0, 1, 2, 3].includes(Number(order.status || 0));
  const activeFieldsReady = Number(order?.status) !== 2
    || (Number(order.orderNum) > 0 && Number(order.flowerId) > 0 && order.startTime != null);
  const interfacesReady = Object.values(TEAM_ORDER_SCHEMA_NAMES)
    .every((name) => Object.hasOwn(schemas, name));
  const takeOrderSchema = schemas[TEAM_ORDER_SCHEMA_NAMES.takeOrder] || {};
  const takeStoredOrderSchema = schemas[TEAM_ORDER_SCHEMA_NAMES.takeStoredOrder] || {};
  const argsReady = Object.hasOwn(takeOrderSchema, "isAgree")
    && Object.hasOwn(takeOrderSchema, "isCost")
    && Object.hasOwn(takeStoredOrderSchema, "npcId");

  return {
    ready: Boolean(configReady && statusReady && activeFieldsReady && interfacesReady && argsReady),
    realValidated: false,
    configReady,
    statusReady,
    activeFieldsReady,
    interfacesReady,
    argsReady,
  };
}
