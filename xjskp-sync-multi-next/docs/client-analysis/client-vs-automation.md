# 客户端事实与自动化实现的差异

## 比较规则

左列是版本 `370.0.22` 的静态事实，右列是当前副本的静态实现。两者不能互相证明：客户端请求名不证明自动化参数/结果正确；自动化已执行的分支也不改变客户端分类、生命周期或未分类状态。事实层版本锚点见 [客户端事实入口](../client-business/README.md)。

| 对照项 | 客户端事实 | 当前自动化实现 | 差异与后续输入 |
| --- | --- | --- | --- |
| 土地批量动作 | [花园与种植](../client-business/03-garden-and-cultivation/README.md) 可追溯 `plantBatch`、`water`、`harvest` 等名称，但不恢复参数、状态合并或重试。 | `work/inspect-garden-dryrun.mjs:5245-5271` 对批量种植失败回落单地；`:5904-6168` 分别处理批量/单地浇水。 | 自动化的回退顺序和本地状态判断是实现策略，不是客户端协议。后续包应先把“动作后刷新与最小状态不变量”独立验证。 |
| 免费水/水车 | 客户端只确认 `freeWater.recv` 与 `waterwheel.enter/recv/skip` 静态表面；广告、次数、奖励和 `skip` 语义未确认，见[花园文档](../client-business/03-garden-and-cultivation/README.md)。 | `work/free-water-state.mjs:11,174` 和 `work/waterwheel-state.mjs:9-17,154` 产生领取动作；`work/inspect-garden-dryrun.mjs:7503-7508` 明确不处理视频桶。 | 当前策略值得保留为安全默认值，但需要把“状态来源、动作前后校验、失败停止”做成可单测契约，不能把其视为客户端规则。 |
| 花艺与订单 | 客户端能确认 `flowerArt.makeFlowerArt`、客户/宫廷/团队订单请求名；不能确认配方、扣除、完成或奖励，见[花卉](../client-business/04-flower-and-flower-art/README.md)和[订单](../client-business/06-orders-and-fulfillment/README.md)。 | `work/flower-rack-state.mjs:398-423` 与 `work/order-state.mjs:1349-1449` 依据本地背包/配置生成制作、完成或拒绝动作。 | 本地配置和同步快照可能滞后。应拆出订单动作的“生成—执行—刷新—核验”契约；团队订单仍无对应动作。 |
| 主线任务 | 客户端仅确认 `gs.taskMain.recv` 静态入口，并有很多未覆盖的 `task*` 表面，见[任务文档](../client-business/07-tasks-and-achievements/README.md)。 | `work/main-task-state.mjs:321-329` 按本地进度构造领取；`work/inspect-garden-dryrun.mjs:4441-4483` 执行。 | 主线任务状态路径、配置字段及领取后的服务端状态均不是客户端事实。后续应限制在 `taskMain`，不要顺势扩展到日常/成就/活动任务。 |
| 珍珠和周期便签 | `Pearl` 与 `ActCyclicNote` 在事实层是未分类/跨域命名表面，不代表独立已确认流程，见[扩展玩法](../client-business/10-extended-gameplay-and-customization/README.md)和[活动](../client-business/12-activity-framework-and-instances/README.md)。 | `work/pearl-state.mjs:393-415`、`work/cyclic-note-state.mjs:451` 都可构造收益相关动作。 | 风险高于正式域动作：先补版本/接口白名单与授权开关；不可将自动化成功日志写回客户端事实文档。 |
| 商店与经济 | 客户端确认培养商店接口表面，但价格、货币和结果未确认；支付/充值等经济表面大多未分类，见[市场](../client-business/05-market-and-commerce/README.md)和[经济](../client-business/11-economy-and-monetization-surfaces/README.md)。 | 仅 `work/material-shop-state.mjs:12-15,197` 涉及培养商店动作；没有支付/充值动作构造。 | 购买动作需要显式预算与真实授权；支付、充值、广告和 VIP 维持禁区。 |

## 结论

后续工作应优先改善现有动作的可验证性、幂等性和版本漂移检测，而不是依据接口名称扩张覆盖面。每个实施包应只选择一个域/动作族，并保留客户端事实、自动化实现和真实账号验证三套相互独立的证据。
