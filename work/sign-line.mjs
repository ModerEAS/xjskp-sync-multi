// 每日签到 + 累计签到档领取线（默认关闭，待实机验证）。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-3 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：领取记账本（claimed/cooldownUntil）由调用方通过 state 参数注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
//    记账本是「整体透传给下游 runSignClaimRound 的普通对象」，本来可以直接写 state.signClaimTracker；
//    这里先解构成局部量，是因为**取状态这一行必须待在 try 外面** —— 原函数整个包在 try/catch 里，
//    在 try 内部取 state 会把 TypeError 吞成「记条日志、返回 null」，等于静默失败。
//
// 原文件注释（原样保留）：
// 数据来自登录同步包 $usrTot.sign（G.ISign），不需要额外查询：
//   lTime                     -> 判「今天签过没」（本地自然日，口径同客户端 PSignDailyDlg）
//   doneCount + patches.length -> 累计天数，对比 c_sign.$grade=[7,14,21,28]
//   gradeRecord               -> 已领的累计档下标
// 入口门槛：c_open.sys_sign.cnd=[["$mainTask","320001"]]（主线第 32 步：累计培育 6 种花）。
// 同步包里没有签到账本时不判「未解锁」以外的任何事，**只读不发**（不拿 enterSign 试探）。
// 红线：付费补签（patchDay>0 扣元宝）在 sign-claim.mjs 里参数形状被钉死为 { patchDay: null }。

import { runSignClaimRound } from "./sign-claim.mjs";
import { getSignClaimMaxPerRound } from "./automation-settings-readers.mjs";
import { readProfileAutomationSettings } from "./automation-settings-normalize.mjs";
import {
  isExperienceGuardError,
  isSessionExpiredError,
  isWsRequestTimeoutError,
} from "./automation-errors.mjs";
import { refreshLazySync } from "./automation-sync-refresh.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export async function claimDailySignOnce(ws, gsToken, syncValue, cycle, state) {
  // 取状态放在 try 外面：漏传 state 必须当场 TypeError，不能被下面的 catch 吞成「记条日志、返回 null」。
  const { signClaimTracker } = state;
  try {
    const result = await runSignClaimRound({
      sync: syncValue,
      cycle,
      settings: readProfileAutomationSettings(),
      tracker: signClaimTracker,
      maxPerRound: getSignClaimMaxPerRound(),
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      mergeSync: mergeLandSync,
      ledger: state.actionLedger,
      ledgerContext: { cycle, feature: "dailySign" },
      // 会话过期 / 请求超时 / 经验保护停止必须上抛，不能吞（与其它模块一致）。
      shouldRethrow: (error) => isSessionExpiredError(error)
        || isWsRequestTimeoutError(error)
        || isExperienceGuardError(error),
      log: (entry) => console.log(JSON.stringify(entry)),
    });
    if (result.claimedCount) {
      // 领到东西后补一次 lazySync，让后续模块看到最新账本（与 level-reward 一致）。
      result.syncValue = await refreshLazySync(
        ws, gsToken, result.syncValue, "signClaimLazySyncAfterClaim",
      );
    }
    return result;
  } catch (error) {
    if (isSessionExpiredError(error)
      || isWsRequestTimeoutError(error)
      || isExperienceGuardError(error)) {
      throw error;
    }
    console.warn(JSON.stringify({
      step: "dailySignCycleFailed",
      cycle,
      message: String(error?.message || error),
    }));
    return null;
  }
}
