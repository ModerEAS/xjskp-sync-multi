// 订单状态解析 + 落盘：把同步包里的三类订单状态压成日志/文档用的形状。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-4a 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：运行历史（runHistory）由调用方通过 state 参数注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
//    这里是**唯一读取 runHistory 的解析入口**，三个订单线函数都经由它拿到同一份历史。

import fs from "node:fs";
import { logStructured } from "./automation-session-ws.mjs";
import { buildDoubleGoldSkipLog } from "./double-gold-gate-log.mjs";
import { getResidentOrderDailyTarget } from "./automation-settings-readers.mjs";
import {
  getCustomerOrderFlowerCurrencyRewardReleaseSetting,
  loadCustomerOrderFlowerCurrencyHistoryContext,
  normalizeExplicitCustomerOrderFlowerCurrencyRewardReleaseMask,
} from "./customer-order-state.mjs";
import {
  getPalaceReservedFlowerBag,
  summarizeOrderCustomerStatus,
  summarizeOrderFlowerStatus,
  summarizeOrderPalaceStatus,
} from "./order-state.mjs";
import { writeOrderStatusDocument } from "./order-status-document.mjs";
import { summarizeArtifactSubmission } from "./runtime-artifact-completion.mjs";
import { writeStatusArtifacts } from "./status-artifact-writer.mjs";
import { orderAutoSubmitText } from "./status-document-format.mjs";
import {
  flowerName,
  loadFlowerNameMap,
} from "./status-format.mjs";

export function compactFlowerOrderStatus(order) {
  if (!order) return null;
  return {
    status: order.status,
    statusText: order.statusText,
    canFinish: order.canFinish,
    canSubmit: order.canSubmit,
    autoSubmitText: orderAutoSubmitText(order),
    completedCount: order.completedCount,
    finishCnt: order.finishCnt,
    remainingText: order.remainingText,
    cdTimeText: order.cdTimeText,
    isVideo: order.isVideo,
    requirements: (order.requirements || []).map((item) => ({
      flowerId: item.flowerId,
      flowerName: item.flowerName,
      have: item.have,
      need: item.need,
      missing: item.missing,
      enough: item.enough,
    })),
    serverConfirmedOutOfStock: order.serverConfirmedOutOfStock === true,
    stockRejection: order.stockRejection || null,
  };
}

export function logOrderStatusParsed(syncValue, context = {}, state) {
  const { runHistory } = state;
  const { flowerNames: providedFlowerNames, ...logContext } = context;
  const flowerNames = providedFlowerNames || loadFlowerNameMap();
  const customerOrderFlowerCurrencyHistory = context.customerOrderFlowerCurrencyHistory
    || loadCustomerOrderFlowerCurrencyHistoryContext(syncValue, context);
  const customerOrderRewardReleaseSetting = Object.hasOwn(
    context,
    "customerOrderFlowerCurrencyRewardReleaseMask",
  )
    ? {
      mask: normalizeExplicitCustomerOrderFlowerCurrencyRewardReleaseMask(
        context.customerOrderFlowerCurrencyRewardReleaseMask,
      ),
    }
    : getCustomerOrderFlowerCurrencyRewardReleaseSetting();
  const nowMs = Number.isFinite(context.nowMs)
    ? context.nowMs
    : (Number.isFinite(context.actionTime?.nowMs) ? context.actionTime.nowMs : undefined);
  const residentOrderDailyTarget = Number.isFinite(context.residentOrderDailyTarget)
    ? context.residentOrderDailyTarget
    : getResidentOrderDailyTarget();
  const orderTime = {
    ...(Number.isFinite(nowMs) ? { nowMs } : {}),
    residentOrderDailyTarget,
  };
  // 宫廷订单优先：未完成的宫廷订单还没凑够的花，先从普通/丝绸/装饰单的可用库存里扣掉，
  // 否则这些订单会持续吃掉攒给宫廷的花，宫廷单永远凑不齐。
  // r128：默认强制等双倍金币；仅 env=0 显式恢复旧「凑齐花就交」应急出口（=1 与未设都强制）。
  const palaceIgnoreDoubleGold = process.env.PALACE_ORDER_REQUIRE_DOUBLE_GOLD === "0";
  const palaceFlowerReservationEnabled = process.env.PALACE_ORDER_RESERVE_FLOWERS !== "0";
  const flowerOrderStatus = summarizeOrderFlowerStatus(syncValue, {
    nameMap: flowerNames,
    teamOrderCapability: context.teamOrderCapability,
    ...(palaceFlowerReservationEnabled
      ? { bag: getPalaceReservedFlowerBag(syncValue) }
      : {}),
    ...orderTime,
  });
  const customerStatus = summarizeOrderCustomerStatus(syncValue, {
    nameMap: flowerNames,
    customerOrderFlowerCurrencyHistory,
    customerOrderFlowerCurrencyRewardReleaseMask: customerOrderRewardReleaseSetting.mask,
    ...(Object.hasOwn(context, "flowerArtConfig")
      ? { flowerArtConfig: context.flowerArtConfig }
      : {}),
    ...(Object.hasOwn(context, "orderCustomerNpcConfig")
      ? { orderCustomerNpcConfig: context.orderCustomerNpcConfig }
      : {}),
    ...orderTime,
  });
  const palaceStatus = summarizeOrderPalaceStatus(syncValue, {
    nameMap: flowerNames,
    ignoreDoubleGold: palaceIgnoreDoubleGold,
    ...orderTime,
  });
  const customerDoubleGoldSkip = buildDoubleGoldSkipLog("customer", {
    cycle: context.cycle ?? null,
    gate: customerStatus.doubleGoldGate,
    skippedCount: customerStatus.waitingDoubleGoldCount || 0,
    extra: { phase: context.phase ?? null, waitingCount: customerStatus.waitingDoubleGoldCount || 0 },
  });
  if (customerDoubleGoldSkip) console.log(JSON.stringify(customerDoubleGoldSkip));
  const ordinaryWaiting = flowerOrderStatus.ordinary?.waitingDoubleGoldCount || 0;
  const ordinaryDoubleGoldSkip = buildDoubleGoldSkipLog("ordinaryResident", {
    cycle: context.cycle ?? null,
    gate: flowerOrderStatus.doubleGoldGate,
    skippedCount: ordinaryWaiting,
    extra: { phase: context.phase ?? null, waitingCount: ordinaryWaiting },
  });
  if (ordinaryDoubleGoldSkip) console.log(JSON.stringify(ordinaryDoubleGoldSkip));
  const orderStatus = {
    ...flowerOrderStatus,
    customer: customerStatus,
    palace: palaceStatus,
  };
  const parsed = {
    step: "orderStatusParsed",
    mapping: {
      satin: "orderFlowerTot.orderFlower.orderSatin",
      decorate: "orderFlowerTot.orderFlower.orderDecorate",
      customer: "orderCustomerTot.orderCustomer.orderMap",
      palace: "orderPalaceTot.orderPalace",
    },
    runHistory,
    customerOrderFlowerCurrencyHistory,
    customerOrderFlowerCurrencyRewardReleaseSetting: customerOrderRewardReleaseSetting,
    ...logContext,
    ...orderStatus,
  };
  logStructured(parsed, {
    step: "orderStatusParsed",
    cycle: context.cycle ?? null,
    mode: context.mode ?? null,
    phase: context.phase ?? null,
    iface: context.iface ?? null,
    satin: compactFlowerOrderStatus(orderStatus.satin),
    decorate: compactFlowerOrderStatus(orderStatus.decorate),
    customer: {
      total: customerStatus.total,
      readyCount: customerStatus.readyCount,
      makeArtReadyCount: customerStatus.makeArtReadyCount,
      temporaryOutOfStockCount: customerStatus.temporaryOutOfStockCount,
      inactiveArtCount: customerStatus.inactiveArtCount,
      pendingWaitCount: customerStatus.pendingWaitCount,
      flowerCurrencySelection: customerStatus.flowerCurrencySelection,
      customerOrderFlowerCurrencyHistory,
      dailyLimit: customerStatus.dailyLimit,
      doubleGoldReady: customerStatus.doubleGoldGate?.ready ?? false,
      doubleGoldReason: customerStatus.doubleGoldGate?.reasonText ?? null,
    },
    palace: {
      exists: palaceStatus.exists,
      status: palaceStatus.status,
      statusText: palaceStatus.statusText,
      canFinish: palaceStatus.canFinish,
      flowerId: palaceStatus.flowerId,
      have: palaceStatus.have,
      need: palaceStatus.need,
      missing: palaceStatus.missing,
      doubleGoldReady: palaceStatus.doubleGoldGate?.ready ?? false,
      doubleGoldReason: palaceStatus.doubleGoldGate?.reasonText ?? null,
    },
  });
  const orderDocument = writeOrderStatusDocument(orderStatus, {
    fsModule: fs,
    runHistory,
    writeStatusArtifacts,
  });
  Object.defineProperty(orderStatus, "artifactCompletion", {
    configurable: true,
    enumerable: false,
    value: summarizeArtifactSubmission("order", [orderDocument.writeResult], {
      requiredTargets: [orderDocument.jsonPath],
    }),
  });
  return orderStatus;
}
