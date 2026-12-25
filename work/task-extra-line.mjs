// 周活跃任务档位 + 成长之路宝箱领取线（默认关闭，待实机验证）。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-3 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：领取记账本由调用方通过 state 参数注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
//    取状态那一行必须待在 try 外面 —— 原函数整个包在 try/catch 里，在 try 内部取会把
//    TypeError 吞成「记条日志、返回 null」，等于静默失败。
//
// 原文件注释（原样保留）：
// 账本来自登录同步包，不需要额外查询：
//   taskTot.week.progress[3026] / recvMap / uTime  -> 周活跃度、已领档位、跨周重置
//   roadGrow.score / gradeRecord                   -> 成长积分、已领宝箱下标
// 顺序（同一轮内）：先领周活跃（gs.taskWeek.recv {id}），重新读账本后再领宝箱
// （gs.roadGrow.recvBox {idx}）—— 因为任务/节点领奖会抬高成长积分。
// 成长之路**节点**领取已由等级奖励轮次负责，这里不重复。

import { runTaskExtraClaimRound, TASK_WEEK_TERMINAL_LEDGER_DIR } from "./task-extra-state.mjs";
import { createTerminalClaimStore } from "./claim-terminal-ledger.mjs";
import { getTaskExtraClaimMaxPerRound } from "./automation-settings-readers.mjs";
import { readProfileAutomationSettings } from "./automation-settings-normalize.mjs";
import { isSessionExpiredError, isWsRequestTimeoutError } from "./automation-errors.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export async function claimTaskExtraRewardsOnce(ws, gsToken, syncValue, cycle, state, options = {}) {
  // 取状态放在 try 外面：漏传 state 必须当场 TypeError，不能被下面的 catch 吞成「记条日志、返回 null」。
  const tracker = state.taskExtraClaimTracker;
  try {
    const terminalStore = createTerminalClaimStore({
      statePath: options.statePath,
      settingsPath: options.settingsPath,
      profileId: options.profileId,
      dirName: TASK_WEEK_TERMINAL_LEDGER_DIR,
    });
    if (terminalStore.status !== "ready" && terminalStore.status !== "disabled") {
      console.log(JSON.stringify({ step: "taskWeekTerminalLedgerUnavailable", cycle, reason: terminalStore.error }));
    }
    return await runTaskExtraClaimRound({
      sync: syncValue,
      cycle,
      settings: readProfileAutomationSettings(),
      tracker,
      terminalStore,
      maxPerRound: getTaskExtraClaimMaxPerRound(),
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      mergeSync: mergeLandSync,
      ledger: state.actionLedger,
      ledgerContext: { cycle, feature: "taskExtra" },
      // 会话过期 / 请求超时不能被当成普通失败吞掉（否则主循环不会重连）。
      shouldThrow: (error) => isSessionExpiredError(error) || isWsRequestTimeoutError(error),
      log: (entry) => console.log(JSON.stringify(entry)),
    });
  } catch (error) {
    // 致命错误必须上抛，与邮件/其它模块一致。
    if (isSessionExpiredError(error) || isWsRequestTimeoutError(error)) throw error;
    console.warn(JSON.stringify({
      step: "taskExtraCycleFailed",
      cycle,
      message: String(error?.message || error),
    }));
    return null;
  }
}
