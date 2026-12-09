// 材料商店线：午夜免费刷新（默认关）+ 购买。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 7 批），逻辑零改动。
// ⚠️ 不含模块级可变状态（见 progress.md 第 3 批）。

import { readProfileAutomationSettings } from "./automation-settings-normalize.mjs";
import { MAX_MATERIAL_SHOP_REFRESH_ATTEMPTS_PER_CYCLE } from "./automation-settings-defaults.mjs";
import { rethrowGlobalAutomationError } from "./automation-session-ws.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { resolveResourceActionTime } from "./garden-action-time.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";
import {
  DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_END,
  DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_START,
  getMaterialShopMidnightRefreshPlan,
  HARD_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO,
  MATERIAL_SHOP_IFACES,
  MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS,
  summarizeMaterialShopStatus,
  verifyMaterialShopRefreshOutcome,
} from "./material-shop-state.mjs";

export function getMaterialShopMidnightRefreshOptions(env = process.env) {
  const settings = readProfileAutomationSettings();
  const rawMaxCostYuanbao = Number(env.MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO);
  const rawMaxCostExclusive = Number(env.MATERIAL_SHOP_REFRESH_MAX_COST_EXCLUSIVE);
  const legacyMaxCostYuanbao = MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS
    .filter((cost) => Number.isFinite(rawMaxCostExclusive) && cost < rawMaxCostExclusive)
    .at(-1);
  const maxCostYuanbao = Object.hasOwn(env, "MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO")
    && Number.isFinite(rawMaxCostYuanbao)
    && rawMaxCostYuanbao >= 0
    ? Math.min(rawMaxCostYuanbao, HARD_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO)
    : Object.hasOwn(env, "MATERIAL_SHOP_REFRESH_MAX_COST_EXCLUSIVE")
      && legacyMaxCostYuanbao != null
      ? legacyMaxCostYuanbao
      : settings.materialShopRefreshMaxCostYuanbao;
  return {
    enabled: Object.hasOwn(env, "AUTO_REFRESH_MATERIAL_SHOP_BEFORE_MIDNIGHT")
      ? env.AUTO_REFRESH_MATERIAL_SHOP_BEFORE_MIDNIGHT === "1"
      : settings.materialShopMidnightRefreshEnabled === true,
    windowStart: env.MATERIAL_SHOP_REFRESH_WINDOW_START
      || settings.materialShopRefreshWindowStart
      || DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_START,
    windowEnd: env.MATERIAL_SHOP_REFRESH_WINDOW_END
      || DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_END,
    maxCostYuanbao,
  };
}

export async function autoHandleMaterialShop(ws, gsToken, syncValue, cycle, options = {}) {
  if (process.env.AUTO_HANDLE_MATERIAL_SHOP === "0") {
    console.log(JSON.stringify({ step: "materialShopHandleSkip", reason: "disabled" }));
    return {
      syncValue,
      actionCount: 0,
      actions: [],
      boughtCount: 0,
      spentGold: 0,
      failedCount: 0,
      refreshActions: [],
      refreshCount: 0,
      freeRefreshCount: 0,
      paidRefreshCount: 0,
      spentYuanbao: 0,
      refreshFailedCount: 0,
      refreshStopReason: "material-shop-disabled",
    };
  }

  let next = syncValue;
  const actionTime = resolveResourceActionTime(syncValue, options);
  const summarizeMaterialShop = (value) => summarizeMaterialShopStatus(value, { nowMs: actionTime.nowMs });
  const actions = [];
  let boughtCount = 0;
  let spentGold = 0;
  let failedCount = 0;
  const refreshActions = [];
  let refreshCount = 0;
  let freeRefreshCount = 0;
  let paidRefreshCount = 0;
  let spentYuanbao = 0;
  let refreshFailedCount = 0;
  let refreshStopReason = null;

  const enterShop = async (label) => {
    const response = await requestSync(
      ws,
      gsToken,
      MATERIAL_SHOP_IFACES.enter,
      {},
      "Material shop enter failed",
    );
    next = response.value ? mergeLandSync(next, response.value) : next;
    return {
      label,
      response,
      status: summarizeMaterialShop(next),
    };
  };

  const buyCurrentVisibleMaterials = async ({ label, response, status: initialStatus }) => {
    let status = initialStatus;
    const failedBefore = failedCount;
    console.log(JSON.stringify({
      step: "materialShopActionPlan",
      cycle,
      label,
      iface: MATERIAL_SHOP_IFACES.enter,
      dsName: response.dsName,
      rowCount: status.rowCount,
      buyableCount: status.buyableCount,
      blockedCurrencyCount: status.blockedCurrencyCount,
      goldCount: status.goldCount,
      totalGoldCost: status.totalGoldCost,
      canBuyAll: status.canBuyAll,
      reasonText: status.reasonText,
      actions: status.actions.map((action) => ({
        iface: action.iface,
        args: action.args,
        itemName: action.itemName,
        itemNum: action.itemNum,
        priceNum: action.priceNum,
      })),
    }, null, 2));

    for (const action of status.actions) {
      try {
        const rsp = await requestSync(ws, gsToken, action.iface, action.args, "Material shop buy failed");
        next = rsp.value ? mergeLandSync(next, rsp.value) : next;
        boughtCount += 1;
        spentGold += Number(action.priceNum || 0);
        const recorded = {
          ...action,
          outcome: "bought",
          outcomeText: "已购买",
          dsName: rsp.dsName,
          err: null,
        };
        actions.push(recorded);
        console.log(JSON.stringify({
          step: "materialShopBuyDone",
          cycle,
          label,
          iface: action.iface,
          shopId: action.shopId,
          itemId: action.itemId,
          itemName: action.itemName,
          itemNum: action.itemNum,
          priceItemName: action.priceItemName,
          priceNum: action.priceNum,
          dsName: rsp.dsName,
          err: null,
        }));
      } catch (err) {
        rethrowGlobalAutomationError(err);
        failedCount += 1;
        actions.push({
          ...action,
          outcome: "failed",
          outcomeText: "购买失败",
          error: err.message,
        });
        console.log(JSON.stringify({
          step: "materialShopBuyFailed",
          cycle,
          label,
          iface: action.iface,
          shopId: action.shopId,
          itemId: action.itemId,
          itemName: action.itemName,
          message: err.message,
        }));
      }
    }

    status = summarizeMaterialShop(next);
    // B8 回滚（2026-12-08）：刷新很可能是「丢弃整篮未买商品」的不可逆操作，
    // 原设计「非金币行没买完就不刷新」是保守保护。getMaterialShopRefreshGate 暂列 experimental，
    // 在实机确认刷新语义前不接进刷新判定。
    const safeForRefresh = failedCount === failedBefore
      && status.buyableCount === 0
      && status.blockedCurrencyCount === 0;
    return { status, safeForRefresh };
  };

  let entered = await enterShop("initial");
  let purchase = await buyCurrentVisibleMaterials(entered);
  let status = purchase.status;
  const refreshOptions = getMaterialShopMidnightRefreshOptions();

  if (!purchase.safeForRefresh) {
    refreshStopReason = failedCount > 0
      ? "material-purchase-failed"
      : status.blockedCurrencyCount > 0
        ? "non-gold-material-present"
        : "material-purchase-not-confirmed";
  } else {
    for (let attempt = 0; attempt < MAX_MATERIAL_SHOP_REFRESH_ATTEMPTS_PER_CYCLE; attempt += 1) {
      const plan = getMaterialShopMidnightRefreshPlan(next, {
        ...refreshOptions,
        nowMs: actionTime.nowMs,
      });
      console.log(JSON.stringify({
        step: "materialShopRefreshPlan",
        cycle,
        attempt: attempt + 1,
        ...plan,
      }));
      if (!plan.shouldRefresh) {
        refreshStopReason = plan.reason;
        break;
      }

      const beforeRefresh = next;
      try {
        const refresh = await requestSync(
          ws,
          gsToken,
          MATERIAL_SHOP_IFACES.refresh,
          {},
          "Material shop refresh failed",
        );
        next = refresh.value ? mergeLandSync(next, refresh.value) : next;
        entered = await enterShop(`refresh-${attempt + 1}`);
        const verification = verifyMaterialShopRefreshOutcome({
          beforeSync: beforeRefresh,
          afterSync: next,
          refreshValue: refresh.value,
          enterValue: entered.response.value,
          expectedCostYuanbao: plan.nextRefreshCostYuanbao,
        });
        const recorded = {
          type: "refreshMaterialShop",
          iface: MATERIAL_SHOP_IFACES.refresh,
          args: {},
          attempt: attempt + 1,
          refreshKind: plan.refreshKind,
          expectedCostYuanbao: plan.nextRefreshCostYuanbao,
          ...verification,
          outcome: verification.confirmed ? "refreshed" : "unknown",
          outcomeText: verification.confirmed ? "刷新已确认" : "刷新结果不明，停止后续刷新",
        };
        refreshActions.push(recorded);
        console.log(JSON.stringify({
          step: verification.confirmed
            ? "materialShopRefreshDone"
            : "materialShopRefreshUnknown",
          cycle,
          ...recorded,
        }));
        if (!verification.confirmed) {
          refreshFailedCount += 1;
          refreshStopReason = verification.reason;
          status = entered.status;
          break;
        }

        refreshCount += 1;
        spentYuanbao += verification.actualSpentYuanbao;
        if (verification.charged) paidRefreshCount += 1;
        else freeRefreshCount += 1;

        purchase = await buyCurrentVisibleMaterials(entered);
        status = purchase.status;
        if (!purchase.safeForRefresh) {
          refreshStopReason = failedCount > 0
            ? "material-purchase-failed"
            : status.blockedCurrencyCount > 0
              ? "non-gold-material-present"
              : "material-purchase-not-confirmed";
          break;
        }
        if (attempt === MAX_MATERIAL_SHOP_REFRESH_ATTEMPTS_PER_CYCLE - 1) {
          refreshStopReason = "cycle-refresh-attempt-limit";
        }
      } catch (err) {
        rethrowGlobalAutomationError(err);
        refreshFailedCount += 1;
        refreshStopReason = "refresh-request-failed";
        refreshActions.push({
          type: "refreshMaterialShop",
          iface: MATERIAL_SHOP_IFACES.refresh,
          args: {},
          attempt: attempt + 1,
          refreshKind: plan.refreshKind,
          expectedCostYuanbao: plan.nextRefreshCostYuanbao,
          outcome: "failed",
          outcomeText: "刷新失败，停止后续刷新",
          error: err.message,
        });
        console.log(JSON.stringify({
          step: "materialShopRefreshFailed",
          cycle,
          attempt: attempt + 1,
          message: err.message,
        }));
        break;
      }
    }
  }

  console.log(JSON.stringify({
    step: "materialShopRefreshStopped",
    cycle,
    refreshCount,
    freeRefreshCount,
    paidRefreshCount,
    spentYuanbao,
    refreshFailedCount,
    reason: refreshStopReason,
  }));
  return {
    syncValue: next,
    actionCount: boughtCount,
    actions,
    boughtCount,
    spentGold,
    failedCount,
    status,
    refreshActions,
    refreshCount,
    freeRefreshCount,
    paidRefreshCount,
    spentYuanbao,
    refreshFailedCount,
    refreshStopReason,
  };
}
