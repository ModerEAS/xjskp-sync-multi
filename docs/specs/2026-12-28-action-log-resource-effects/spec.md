# 操作日志资源效果补全（现有日志字段）

Status: Frozen
授权：lead 在 task-256 中要求先只读确认数据源并尽快最小实现；随后明确批准仅使用现有可靠日志字段、不改业务日志生产端。冻结日期：2026-12-28。

已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

## 背景

用户指出网页「操作日志」只有经验，花坊币等实际到账却不显示增长，花架收款行显示「无可见资源变化」。只读核对后确认：

- 日志里没有通用的 `$usrTot` / `actTot` 前后快照可以逐动作归属；`cycleSummary` 只有轮末资源快照（且被静默），不能摊到单个动作。
- 部分动作另有可靠的逐笔前后值或结果字段，但当前解析引擎/规则表未使用，或统一落入「无可见资源变化」兜底。
- `无可见资源变化` 同时被用来表示「确认没变化」和「根本没有记录」，把未知说成了没变化。

## 目标

1. 只用日志中已有、可复核的字段，为动作条目补充资源变化文案；不编造、不摊派轮次净变化。
2. 没有可靠逐笔记录的动作统一写「资源变化未记录」；能确认没有资源变化的动作写「无资源变化」。
3. 不改自动化业务、请求、日志发送端、默认值、控制流，不读取/修改真实 runtime。

## 非目标

- 不给日志新增字段、不给请求加回包、不把 `$usrTot`/原始回包写进日志或网页。
- 不尝试回填旧日志里本来没有的数值。
- 不修 `flowerRackActionStepDone` 的金币数量缺口；那需要另立可观测性改动并评审。
- 不修改网页设置选择/隐私等其他在途改动。

## 数据来源与规则（仅现有字段）

| 动作 | 可靠来源 | 规则 |
| --- | --- | --- |
| 顾客订单完成/拒绝 | `customerOrderFlowerCurrencyHistoryUpdated.reward`（仅在 finalizesOrder 且非拒绝的成功动作后写入；1/2/3 为花坊币订单奖励） | 仅附到同一 cycle、同一 customerStep 的上一笔成功顾客订单响应条目，且只附一次；拒绝、失败、未发奖、无对应条目不附正面奖励。显示「花坊币 +N」。 |
| 花朵升级 | `flowerUpgradeGuardEvidence` 的 `beforeGold/afterGold`、`beforeEssence/afterEssence`（升级后只读回读实测） | 仅在随后 `flowerUpgrade` 成功条目上，且 `confirmed === true`、cycle/flowerId/lvl 匹配时，附实际差值（金币、花精华前后值与差值）；字段缺失或未确认不附。 |
| 免费水滴领取 | `freeWaterReceive.beforeWaterDropCount/afterWaterDropCount` 与 `syncState` | `syncState === "synced"`（或旧日志缺 syncState 但有前后数值且不相等）才显示「水滴 A→B（+N）」；`pending-water-sync` 显示等待同步确认且不附数值；`unchanged` 作为跳过折叠。 |
| 浇水、水车收桶、材料购买、经验、订单完成数、宝箱可领数 | 既有规则 | 不动；回归测试保护。 |

## 兜底文案

- 有 effects：照旧拼接。
- 无 effects 且规则确认无资源变化（`knownNoChange: true`）：`无资源变化`。首批只给「免费催熟」和「成功拒绝顾客订单」。
- 其余无 effects：`资源变化未记录`。不再把未知写成没变化。

## 隐私与边界

- 效果文案只包含资源名、前后数值、差值或奖励数值/倍率；不含 npcId、rackId、accountId、完整回包、接口原始返回或账号标识。
- 只新增/修改操作日志解析、规则、测试与文档；不改 `work/*.mjs` 业务生产端。

## 风险

- `reward` 是订单奖励值，不是钱包到账前后的实测差；若服务端另发加成，网页仍只显示订单奖励值，需以后用可观测性改动验证。
- 旧日志没有的字段保持「资源变化未记录」；已被用户收到的旧动作不会追溯补数。
- 花架金币、收获花艺/花朵入库、顾客订单制作与拒绝（除无收益结论外）仍无数值明细。
