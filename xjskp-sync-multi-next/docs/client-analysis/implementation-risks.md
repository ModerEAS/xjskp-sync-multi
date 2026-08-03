# 后续实施风险与门槛

## 共通门槛

1. 客户端分类只由离线 `business-map.json` 和其证据链决定；自动化代码、日志、账号状态不能改变 `unclassified` 或正式域归属，见[限制说明](../client-business/12-business-catalog/limitations.md)。
2. 静态接口名只证明入口表面；不证明参数、响应、鉴权、冷却、奖励、扣发或服务端结果，见[交叉目录](../client-business/12-business-catalog/cross-reference.md)。
3. 后续每个 Draft 只允许一个动作族；先离线测试，再取得明确真实账号授权后做最小范围行为验收。

## 风险登记

| 风险 | 受影响位置 | 原因 | 实施前控制 | 是否需真实账号授权 |
| --- | --- | --- | --- | --- |
| 版本/接口漂移 | [客户端事实入口](../client-business/README.md)，`work/inspect-garden-dryrun.mjs:337-368` | 当前事实只适用于 `370.0.22`；接口存在不保证契约兼容。 | 先实施 D10-01，版本不匹配时只报告、不执行。 | 否（静态检查）；执行另计。 |
| 批量动作部分成功 | [花园与种植](../client-business/03-garden-and-cultivation/README.md)，`work/inspect-garden-dryrun.mjs:5245-5271,5904-6168` | 客户端事实没有恢复批量参数、返回和状态合并。 | D10-02 的刷新/不变量、单动作上限和失败停止。 | 是，最终烟测。 |
| 免费水/水车奖励误判 | [花园与种植](../client-business/03-garden-and-cultivation/README.md)，`work/free-water-state.mjs:174`、`work/waterwheel-state.mjs:154` | 奖励、广告、次数和 `skip` 语义未被静态事实确认。 | 保留视频桶不领取；只允许读状态和显式白名单动作。 | 是，任何领取验证。 |
| 订单拒绝或制作链不可逆 | [订单与履约](../client-business/06-orders-and-fulfillment/README.md)，`work/order-state.mjs:1406-1449` | `finishOrder`/`rejectOrder` 名称不证明结果，本地库存可能滞后。 | D10-04 分层、拒绝默认禁用、执行后刷新核验。 | 是。 |
| 购买/雇佣造成资产消耗 | [市场](../client-business/05-market-and-commerce/README.md)、[扩展玩法](../client-business/10-extended-gameplay-and-customization/README.md)，`work/material-shop-state.mjs:197`、`work/pearl-state.mjs:413-415` | 价格、货币、扣发和结果未被客户端事实恢复。 | D10-05 的逐次授权、预算/数量上限、默认拒绝。 | 是，逐次授权。 |
| 将未分类表面误当作流程 | [活动](../client-business/12-activity-framework-and-instances/README.md)，`work/cyclic-note-state.mjs:451` | `ActCyclicNote`、珍珠等仍非已确认独立业务流程。 | D10-06 只读证据包；不以自动化状态/日志重分类。 | 否。 |
| 重试导致重复收益动作 | [任务](../client-business/07-tasks-and-achievements/README.md)，`work/main-task-state.mjs:321-329`、`work/inspect-garden-dryrun.mjs:4441-4483` | 静态事实未恢复领取后的同步、事件或幂等语义。 | D10-03 收据、刷新确认、未知结果停止重试。 | 是，最终一致性验证。 |
| 支付、充值、广告与 VIP 扩张 | [经济](../client-business/11-economy-and-monetization-surfaces/README.md) | 这些表面大多未分类，且静态名称不足以确认外部 SDK 或扣费契约。 | 明确列为禁区：不自动化、不在 Task 10 候选中实施。 | 即使获得账号授权也需另行专项批准。 |

## 不可跨越的边界

任何后续包都不得读取或记录账号凭据、token、cookie；不得把真实运行日志写入客户端事实层；不得修改 `xjskp-sync-multi`。涉及收益、购买、拒绝、领取或网络执行的验收，必须有用户当次明确授权，且与离线文档验证分开记录。
