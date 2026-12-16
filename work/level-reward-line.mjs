// 到达型等级奖励补领线（默认开启）：任务系统等级档位 + 成长之路等级节点。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-3 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：领取记账本由调用方通过 state 参数注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
//    取状态那一行必须待在 try 外面 —— 原函数整个包在 try/catch 里，在 try 内部取会把
//    TypeError 吞成「记条日志、返回 null」，等于静默失败。
//
// 原文件注释（原样保留）：
// 数据来自登录同步包，不需要额外查询：
//   taskTot.sysMap[1].lvlRwds  -> 任务系统等级档位已领记录（缺失=未知=不领）
//   roadGrow.recvMap           -> 成长之路节点已领记录（当前等级取 roadGrow.progress[2]）
// 漏领判定见 work/level-reward-state.mjs；这里只做接线：账号设置（默认 true）+ 单轮上限 +
// 失败 10 分钟冷却。任何异常都只记日志，不阻塞主循环。

import { runLevelRewardClaimRound } from "./level-reward-state.mjs";
import { getLevelRewardClaimMaxPerRound } from "./automation-settings-readers.mjs";
import { readProfileAutomationSettings } from "./automation-settings-normalize.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export async function claimLevelRewardsOnce(ws, gsToken, syncValue, cycle, state) {
  // 取状态放在 try 外面：漏传 state 必须当场 TypeError，不能被下面的 catch 吞成「记条日志、返回 null」。
  const tracker = state.levelRewardClaimTracker;
  try {
    return await runLevelRewardClaimRound({
      sync: syncValue,
      cycle,
      settings: readProfileAutomationSettings(),
      tracker,
      maxPerRound: getLevelRewardClaimMaxPerRound(),
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      mergeSync: mergeLandSync,
      ledger: state.actionLedger,
      ledgerContext: { cycle, feature: "levelReward" },
      log: (entry) => console.log(JSON.stringify(entry)),
    });
  } catch (error) {
    console.warn(JSON.stringify({
      step: "levelRewardCycleFailed",
      cycle,
      message: String(error?.message || error),
    }));
    return null;
  }
}
