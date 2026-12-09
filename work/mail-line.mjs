// 邮件附件自动领取线：按过期时间升序领免费附件，失败按 mailKey 记 10 分钟冷却。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-3 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：失败冷却表由调用方通过 state 参数注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
//    冷却表是由 createMailFailureCooldown({cooldownMs}) 造出来的「带方法的对象」，
//    所以可以整只解构出来用（方法与闭包里的 Map 一起搬走），不需要写 state.mailFailureCooldown.xxx。
//
// 原文件注释（原样保留）：
// 列表来源：登录/心跳同步包里的 mailTot（IMailTot = {red, list:IMail[], tmpMap, mailAll}），
//   不需要额外发 gs.mail.getList。取不到列表时 fail-closed：一封都不领。
// 领取接口：只发 gs.mail.pick {msId, allId}（二选一非 0，见 impl-mail.md §1.1）。
// 永不发送：gs.mail.del / gs.mail.delOneKey（删除是破坏性操作）、gs.mail.read / oper（不影响领取）。
// 每轮上限默认 8 封，按过期时间升序（临期优先）；失败按 mailKey 记 10 分钟冷却。

import {
  MAIL_IFACES,
  getMailClaimActions,
  loadMailConfig,
  planMailClaims,
} from "./mail-state.mjs";
import { MAIL_FAILURE_COOLDOWN_MS } from "./automation-settings-defaults.mjs";
import { getMailMaxActionsPerCycle } from "./automation-settings-readers.mjs";
import { readProfileAutomationSettings } from "./automation-settings-normalize.mjs";
import { summarizeExperienceGuard } from "./automation-experience-guard-line.mjs";
import {
  isExperienceActionBlockedError,
  isExperienceGuardError,
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export async function autoClaimMails(ws, gsToken, syncValue, cycle = null, options = {}, state) {
  const { mailFailureCooldown } = state;
  const settings = options.settings || readProfileAutomationSettings();
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const config = loadMailConfig(options.configPath);
  const plan = planMailClaims(syncValue, {
    config,
    nowMs,
    maxActionsPerCycle: getMailMaxActionsPerCycle(),
    respectExperienceGuard: settings.mailClaimRespectExperienceGuard !== false,
    // 经验布防快照：与其它模块同源（summarizeExperienceGuard 的 remainingToProtectionExp）。
    experienceGuard: options.experienceGuard ?? summarizeExperienceGuard(syncValue, { nowMs }),
  });
  const empty = {
    syncValue,
    claimedCount: 0,
    claimedActions: [],
    failedActions: [],
    deferredActions: [],
    mailStatus: plan,
  };
  if (settings.claimMailRewards === false) {
    console.log(JSON.stringify({ step: "mailSkip", cycle, reason: "setting-disabled" }));
    return empty;
  }
  if (!plan.ok) {
    console.log(JSON.stringify({
      step: "mailPlan",
      cycle,
      ok: false,
      reason: plan.reason,
      reasonText: plan.reasonText,
      claimableCount: 0,
    }));
    return empty;
  }
  console.log(JSON.stringify({
    step: "mailPlan",
    cycle,
    ok: true,
    status: plan.status,
    statusText: plan.statusText,
    reasonText: plan.reasonText,
    claimableCount: plan.totals.claimable,
    expiringSoonCount: plan.totals.expiringSoonCount,
    claimableYuanbao: plan.totals.claimableYuanbao,
    claimableExperience: plan.totals.claimableExperience,
    deferredCount: plan.deferred.length,
    skippedCount: plan.skipped.length,
    skippedReasons: plan.skipped.reduce((acc, entry) => {
      acc[entry.reason] = (acc[entry.reason] || 0) + 1;
      return acc;
    }, {}),
    maxActionsPerCycle: plan.maxActionsPerCycle,
    respectExperienceGuard: settings.mailClaimRespectExperienceGuard !== false,
  }));
  const actions = getMailClaimActions(plan)
    .filter((action) => !mailFailureCooldown.isBlocked(action.mailKey, nowMs));
  if (!actions.length) {
    return { ...empty, deferredActions: plan.deferred };
  }
  let next = syncValue;
  const claimedActions = [];
  const failedActions = [];
  for (const action of actions) {
    try {
      const rsp = await requestSync(ws, gsToken, MAIL_IFACES.pick, action.args, "Mail pick failed");
      next = rsp.value ? mergeLandSync(next, rsp.value) : next;
      mailFailureCooldown.clear(action.mailKey);
      claimedActions.push(action);
      console.log(JSON.stringify({
        step: "mailClaim",
        cycle,
        mailKey: action.mailKey,
        tmpId: action.tmpId,
        args: action.args,
        reason: action.reason,
        estimatedExperience: action.estimatedExperience,
        estimatedYuanbao: action.estimatedYuanbao,
        estimatedPearl: action.estimatedPearl,
        expiringSoon: action.expiringSoon,
        dsName: rsp.dsName,
        err: null,
      }));
    } catch (err) {
      if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) throw err;
      if (isExperienceActionBlockedError(err)) {
        // 经验保护在请求前拦下：同一封延后到下一轮，不记失败冷却。
        failedActions.push({ ...action, message: err.message, blocked: true });
        break;
      }
      mailFailureCooldown.markFailure(action.mailKey, Date.now());
      failedActions.push({ ...action, message: err.message });
      console.log(JSON.stringify({
        step: "mailClaimFailed",
        cycle,
        mailKey: action.mailKey,
        tmpId: action.tmpId,
        args: action.args,
        cooldownMs: MAIL_FAILURE_COOLDOWN_MS,
        message: err.message,
      }));
    }
  }
  // 领取后重新同步，让状态文档显示最新的可领封数（与 benefitBox 的 lazySyncAfterDraw 一致）。
  if (claimedActions.length) {
    next = await refreshLazySync(ws, gsToken, next, "mailLazySyncAfterPick");
  }
  const refreshedPlan = claimedActions.length
    ? planMailClaims(next, {
      config,
      nowMs: Date.now(),
      maxActionsPerCycle: getMailMaxActionsPerCycle(),
      respectExperienceGuard: settings.mailClaimRespectExperienceGuard !== false,
      experienceGuard: options.experienceGuard ?? summarizeExperienceGuard(next),
    })
    : plan;
  return {
    syncValue: next,
    claimedCount: claimedActions.length,
    claimedActions,
    failedActions,
    deferredActions: refreshedPlan.deferred || [],
    mailStatus: refreshedPlan,
  };
}
