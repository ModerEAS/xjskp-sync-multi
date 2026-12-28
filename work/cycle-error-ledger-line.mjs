// 周期错误记账：错误分类、账本追加、健康失败与脱敏日志（由主循环每轮创建）。
// 只使用显式传入的 cycleErrors/moduleHealth/cycle；无模块级状态、无请求。
import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isUserStoppedError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import {
  customerOrderActionFailureCategory,
} from "./customer-order-state.mjs";

export function createCycleErrorRecorder({ cycle, cycleErrors, moduleHealth }) {
  return (step, err) => {
    if (isExperienceActionBlockedError(err)) {
      const entry = {
        step,
        category: "action-blocked",
        customerOrderFailureCategory: step === "customerOrderSubmitError"
          ? "experience-guard-blocked"
          : null,
        submitErrorCategory: step === "customerOrderSubmitError"
          ? "experience-guard-blocked"
          : null,
        skipped: true,
        reason: err.experienceGuard?.reason || err.reason,
        message: err.message,
        iface: err.iface || err.experienceGuard?.blockedIface || null,
        experienceEstimateSource: err.experienceGuard?.predictionSource ?? null,
        customerOrderNobleStateUnknown:
          err.experienceGuard?.predictionSource === "customer-order-noble-state-unknown",
        experienceGuard: err.experienceGuard || null,
      };
      cycleErrors.push(entry);
      moduleHealth?.failure?.(step, err, { cycle });
      console.log(JSON.stringify({
        step,
        cycle,
        category: entry.category,
        customerOrderFailureCategory: entry.customerOrderFailureCategory,
        submitErrorCategory: entry.submitErrorCategory,
        experienceEstimateSource: entry.experienceEstimateSource,
        reason: entry.reason,
        message: entry.message,
      }));
      return entry;
    }
    if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err) || isUserStoppedError(err)) throw err;
    const entry = {
      step,
      message: err?.message || String(err),
      customerOrderFailureCategory: step === "customerOrderSubmitError"
        ? customerOrderActionFailureCategory(err, { type: "finishCustomerOrder" })
        : null,
      submitErrorCategory: step === "customerOrderSubmitError"
        ? customerOrderActionFailureCategory(err, { type: "finishCustomerOrder" })
        : null,
      iface: err?.iface || null,
      experienceEstimateSource: err?.experienceGuard?.predictionSource ?? null,
    };
    cycleErrors.push(entry);
    moduleHealth?.failure?.(step, err, { cycle });
    console.log(JSON.stringify({
      step,
        cycle,
        message: entry.message,
        customerOrderFailureCategory: entry.customerOrderFailureCategory,
        submitErrorCategory: entry.submitErrorCategory,
        experienceEstimateSource: entry.experienceEstimateSource,
    }));
    return entry;
  };
}
