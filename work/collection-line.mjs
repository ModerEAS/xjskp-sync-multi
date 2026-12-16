// 花艺三线达档奖励领取线（默认关闭，待实机验证）。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（DI-3 批），逻辑零改动。
// ⚠️ 本模块不含模块级可变状态：领取记账本由调用方通过 state 参数注入
//    （见 docs/specs/2026-12-09-dryrun-state-di/spec.md）。state 不给默认值，漏传当场 TypeError。
//    取状态那一行必须待在 try 外面 —— 原函数整个包在 try/catch 里，在 try 内部取会把
//    TypeError 吞成「记条日志、返回 null」，等于静默失败。
//
// 原文件注释（原样保留）：
// 数据来自登录同步包 collectRwdTot.rwdMap[type]（缺该键 => 账本未知 => 一个请求都不发）：
//   { uid, type, lvl, exp, recvIds, uTime, cTime, artCreateRwdList }
// 可领判定复刻客户端红点：exp >= 档位门槛 && 档位门槛 > 0 && 档位 id 不在 recvIds。
// 单轮上限按 type 各自截断（默认 5/型），失败 10 分钟冷却；领取后立刻用返回同步包核对账本，
// 核对不出结果就停发该 type（宁可漏一轮也不重发）。

import { runCollectionClaimRound } from "./collection-state.mjs";
import { getCollectionClaimMaxPerRound } from "./automation-settings-readers.mjs";
import { readProfileAutomationSettings } from "./automation-settings-normalize.mjs";
import { requestSync } from "./game-protocol-gateway.mjs";
import { mergeGameSync as mergeLandSync } from "./garden-state.mjs";

export async function claimCollectionTiersOnce(ws, gsToken, syncValue, cycle, state) {
  // 取状态放在 try 外面：漏传 state 必须当场 TypeError，不能被下面的 catch 吞成「记条日志、返回 null」。
  const tracker = state.collectionClaimTracker;
  try {
    return await runCollectionClaimRound({
      sync: syncValue,
      cycle,
      settings: readProfileAutomationSettings(),
      tracker,
      maxPerRound: getCollectionClaimMaxPerRound(),
      request: (iface, args, message) => requestSync(ws, gsToken, iface, args, message),
      mergeSync: mergeLandSync,
      ledger: state.actionLedger,
      ledgerContext: { cycle, feature: "collection" },
      log: (entry) => console.log(JSON.stringify(entry)),
    });
  } catch (error) {
    console.warn(JSON.stringify({
      step: "collectionCycleFailed",
      cycle,
      message: String(error?.message || error),
    }));
    return null;
  }
}
