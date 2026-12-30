// 人工显式解除持续业务拒绝熔断的唯一入口；不会被 worker/loop/心跳自动调用。
// 只在运维已按 runbook 停止测试号并确认后运行；不登录、不发请求、不启停 worker。
import {
  resetRepeatedBusinessRejectionBreaker,
  resolveRepeatedBusinessRejectionBreakerStatePath,
} from "./repeated-business-rejection-breaker.mjs";

const statePath = resolveRepeatedBusinessRejectionBreakerStatePath({
  statePath: process.env.AUTO_BUSINESS_REJECTION_BREAKER_STATE_PATH || null,
  settingsPath: process.env.PROFILE_SETTINGS_PATH || null,
  profileId: process.env.PROFILE_ID || "default",
});
if (!statePath) {
  console.log(JSON.stringify({
    step: "businessRejectionBreakerManualReset",
    ok: false,
    changed: false,
    reason: "state-path-unavailable",
  }));
  process.exitCode = 1;
} else {
  const result = resetRepeatedBusinessRejectionBreaker({ statePath });
  console.log(JSON.stringify({
    step: "businessRejectionBreakerManualReset",
    ok: result.ok,
    changed: result.changed,
    reason: result.reason || (result.changed ? "manual-reset" : "already-closed-no-guard-file"),
    resetAtMs: Date.now(),
  }));
  if (!result.ok) process.exitCode = 1;
}
