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
import {
  REPEATED_BUSINESS_REJECTION_CIRCUIT_OPEN_REASON,
  isRepeatedBusinessRejectionCircuitOpenError,
} from "./repeated-business-rejection-breaker.mjs";

export function createCycleErrorRecorder({
  cycle,
  cycleErrors,
  moduleHealth,
  businessRejectionBreaker = null,
  getTimeAuthority = null,
}) {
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
    if (isRepeatedBusinessRejectionCircuitOpenError(err)) {
      const entry = {
        step,
        category: "request-blocked",
        skipped: true,
        reason: REPEATED_BUSINESS_REJECTION_CIRCUIT_OPEN_REASON,
        message: err.message,
        iface: err.iface || null,
      };
      cycleErrors.push(entry);
      moduleHealth?.failure?.(step, err, { cycle, fingerprint: entry.reason });
      console.log(JSON.stringify({
        step,
        cycle,
        category: entry.category,
        skipped: true,
        reason: entry.reason,
        iface: entry.iface,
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
    if (businessRejectionBreaker && typeof businessRejectionBreaker.observeBusinessRejection === "function") {
      let timeAuthority = null;
      try {
        timeAuthority = typeof getTimeAuthority === "function" ? getTimeAuthority() : null;
      } catch {}
      const verdict = businessRejectionBreaker.observeBusinessRejection({
        cycle,
        module: step,
        error: err,
        timeAuthority,
        nowMs: Date.now(),
      });
      if (verdict?.opened) {
        console.log(JSON.stringify({
          step: "businessRejectionBreakerOpened",
          cycle,
          ...verdict.snapshot,
          corroborated: verdict.snapshot?.heartbeat?.corroborated === true,
        }));
      }
    }
    return entry;
  };
}
