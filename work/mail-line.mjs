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
//   正常不需要额外发 gs.mail.getList。取不到列表时 fail-closed：一封都不领。
// 2026-12-16 实机补充：9905 的登录同步包不带 mailTot（客户端是打开邮件面板才拉列表），
//   因此这里补一次 gs.mail.getList；失败/仍读不到列表同样 fail-closed，且 10 分钟内不重试。
// 领取接口：只发 gs.mail.pick {msId, allId}（二选一非 0，见 impl-mail.md §1.1）。
// 永不发送：gs.mail.del / gs.mail.delOneKey（删除是破坏性操作）、gs.mail.read / oper（不影响领取）。
// 每轮上限默认 8 封，按过期时间升序（临期优先）；失败按 mailKey 记 10 分钟冷却。

import {
  MAIL_IFACES,
  extractMailList,
  getMailClaimActions,
  isMailAlreadyPickedError,
  loadMailConfig,
  planMailClaims,
} from "./mail-state.mjs";
import { createTerminalClaimStore } from "./claim-terminal-ledger.mjs";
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

// 补拉邮件列表的最小重试间隔：列表请求本身不领奖，但也不该每轮都发。
export const MAIL_LIST_RETRY_MS = 10 * 60 * 1000;
const MAIL_TERMINAL_LEDGER_DIR = "mail-terminal-claims";

/**
 * 会话准备：登录同步包不带 mailTot 时补拉一次邮件列表（客户端是打开邮件面板才拉）。
 * 放在 main() 的每轮开始前调用，**不进 runGardenCycle** —— 周期本身不多发请求，
 * 拉到的 mailTot 并入 syncValue 后，autoClaimMails 走原来的「读账本、够了才领」逻辑。
 * @param {object} ws
 * @param {string} gsToken
 * @param {object} syncValue
 * @param {number|null} [cycle]
 * @param {{nowMs?: number}} [options]
 * @param {{mailListAttemptAtMs?: number}} state
 * @returns {Promise<object>} 合并后的同步包（未补拉/失败时原样返回）
 */
export async function ensureMailList(ws, gsToken, syncValue, cycle = null, options = {}, state) {
  if (extractMailList(syncValue).ok) return syncValue;
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const attemptAt = Number(state.mailListAttemptAtMs) || 0;
  if (nowMs - attemptAt < MAIL_LIST_RETRY_MS) return syncValue;
  state.mailListAttemptAtMs = nowMs;
  try {
    const rsp = await requestSync(ws, gsToken, MAIL_IFACES.getList, {}, "Mail getList failed");
    const next = rsp.value ? mergeLandSync(syncValue, rsp.value) : syncValue;
    console.log(JSON.stringify({
      step: "mailListFetched",
      cycle,
      ok: extractMailList(next).ok,
    }));
    return next;
  } catch (err) {
    // 列表请求失败与领取失败同口径：致命错误上抛，其余只告警（本轮邮件不领）。
    if (isSessionExpiredError(err) || isWsRequestTimeoutError(err) || isExperienceGuardError(err)) throw err;
    console.warn(JSON.stringify({
      step: "mailListFetchFailed",
      cycle,
      message: String(err?.message || err),
      retryAfterMs: MAIL_LIST_RETRY_MS,
    }));
    return syncValue;
  }
}
export async function autoClaimMails(ws, gsToken, syncValue, cycle = null, options = {}, state) {
  const { mailFailureCooldown } = state;
  const settings = options.settings || readProfileAutomationSettings();
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  // 终态去重账本：只存哈希；缺失正常，损坏/不可写则回退原冷却语义（不阻断其他邮件）。
  const terminalStore = createTerminalClaimStore({
    statePath: options.statePath,
    settingsPath: options.settingsPath,
    profileId: options.profileId,
    dirName: MAIL_TERMINAL_LEDGER_DIR,
  });
  if (terminalStore.status !== "ready" && terminalStore.status !== "disabled") {
    console.log(JSON.stringify({ step: "mailTerminalLedgerUnavailable", cycle, reason: terminalStore.error }));
  }
  const config = loadMailConfig(options.configPath);
  // 经验布防快照：与其它模块同源（summarizeExperienceGuard 的 remainingToProtectionExp）。
  const planOptions = (sync) => ({
    config,
    nowMs,
    maxActionsPerCycle: getMailMaxActionsPerCycle(),
    respectExperienceGuard: settings.mailClaimRespectExperienceGuard !== false,
    experienceGuard: options.experienceGuard ?? summarizeExperienceGuard(sync, { nowMs }),
  });
  const sync = syncValue;
  const plan = planMailClaims(sync, planOptions(sync));
  const empty = {
    syncValue: sync,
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
    .filter((action) => !mailFailureCooldown.isBlocked(action.mailKey, nowMs))
    .filter((action) => !mailFailureCooldown.isTerminal?.(action.mailKey)
      && !terminalStore.has("mail:" + action.mailKey));
  if (!actions.length) {
    return { ...empty, deferredActions: plan.deferred };
  }
  let next = sync;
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
      const terminal = isMailAlreadyPickedError(err);
      let terminalPersisted = false;
      if (terminal) {
        // 确认已领：持久哈希去重（冷却到期/重启后也不再撞）；落盘失败仍用内存终态兜底，
        // 但必须如实标 persisted=false，不能假装已记录。
        const recorded = terminalStore.record("mail:" + action.mailKey);
        terminalPersisted = recorded.ok === true;
        mailFailureCooldown.markTerminal?.(action.mailKey);
        if (!terminalPersisted) {
          console.log(JSON.stringify({
            step: "mailTerminalClaimPersistFailed", cycle, reason: recorded.error || "unknown",
          }));
        }
      }
      mailFailureCooldown.markFailure(action.mailKey, Date.now());
      failedActions.push({
        ...action,
        message: err.message,
        ...(terminal ? { terminal: true, terminalPersisted } : {}),
      });
      console.log(JSON.stringify({
        step: "mailClaimFailed",
        cycle,
        mailKey: action.mailKey,
        tmpId: action.tmpId,
        args: action.args,
        cooldownMs: MAIL_FAILURE_COOLDOWN_MS,
        terminal,
        terminalPersisted,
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
