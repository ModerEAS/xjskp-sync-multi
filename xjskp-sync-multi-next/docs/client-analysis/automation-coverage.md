# 自动化覆盖对照（冻结 Task 10）

## 边界与读法

本文件是 `370.0.22` 客户端事实层之后的开发分析输入，不是客户端业务目录。客户端的八个正式域、`unclassified` 状态与解释限制完全以 [正式业务目录](../client-business/12-business-catalog/README.md) 和 [限制说明](../client-business/12-business-catalog/limitations.md) 为准；下面的“覆盖”仅表示当前副本自动化源码中出现了对应的接口常量、动作构造或执行位置，不证明请求成功、参数正确、奖励到账或服务端允许。

自动化位置均为 `xjskp-sync-multi-next` 的静态源码位置；本次没有启动账号、服务、控制台或自动化循环，也没有读取凭据。

## 覆盖矩阵

| 客户端事实域/表面 | 客户端事实依据 | 自动化静态位置 | 当前对照结论 |
| --- | --- | --- | --- |
| `garden`：用户土地种植、浇水、收获、免费加速 | [花园与种植](../client-business/03-garden-and-cultivation/README.md) 已记录 `gs.usrLand.plant`、`water`、`harvest`、`speedUpFree`，并明确参数和结果未确认。 | `work/inspect-garden-dryrun.mjs:5245-5271`（种植）、`:5904-6168`（浇水）、`:6241-6258`（免费加速/收获）。 | 有动作实现；客户端事实只证明接口表面，不能把实现视为参数或结果的客户端证明。 |
| `garden`：免费水与水车 | [花园与种植](../client-business/03-garden-and-cultivation/README.md) 的 `FreeWaterCtrl`、`WaterwheelCtrl`、`freeWater.recv`、`waterwheel.enter/recv/skip`。 | `work/free-water-state.mjs:11,174`，`work/waterwheel-state.mjs:9-17,154`，`work/inspect-garden-dryrun.mjs:7503-7508`。 | 覆盖 `recv` 的动作建议及“视频桶不领取”策略；没有把 `skip` 变成已支持动作。 |
| `flower`：花艺制作与花架售卖 | [花卉与花艺](../client-business/04-flower-and-flower-art/README.md) 的 `gs.flowerArt.makeFlowerArt`；花艺本身没有独立刷新控制流证据。 | `work/flower-rack-state.mjs:18-22,398-423`。 | 覆盖制作、售卖、收款动作构造；配方、扣除、成功结果仍是自动化本地假设，不能倒灌为客户端事实。 |
| `market`：培养商店 | [市场与商业](../client-business/05-market-and-commerce/README.md) 的 `gs.shopCultivate.enter/refresh/buy/buyOneKey`，并限定价格、货币和结果未确认。 | `work/material-shop-state.mjs:12-15,197`，`work/inspect-garden-dryrun.mjs:3648-3713`。 | 只覆盖培养商店子表面；通用商店、礼包、`fml` 商店和支付表面不应据此标记为覆盖。 |
| `order`：花卉、客户、宫廷订单 | [订单与履约命名表面](../client-business/06-orders-and-fulfillment/README.md) 的 `orderCustomer`、`orderPalace`、`orderTeam` 静态接口。 | `work/order-state.mjs:18-42,941-946,1294-1449`，`work/inspect-garden-dryrun.mjs:4021-4406,4969-5086`。 | 花卉/客户/宫廷动作有实现；客户端还存在团队订单表面，当前源码未见 `orderTeam.*` 动作构造。 |
| `task`：主线任务与活动任务命名表面 | [任务与成就命名表面](../client-business/07-tasks-and-achievements/README.md) 的 `gs.taskMain.recv` 及其他 `task*` 接口。 | `work/main-task-state.mjs:8-9,321-329`，`work/inspect-garden-dryrun.mjs:4441-4483`。 | 只覆盖 `taskMain.recv` 的条件动作；日常、成就、邀请、系统、周常及 `fmlRace` 等不应标作已覆盖。 |
| `story` | [story 与叙事命名表面](../client-business/08-story-and-narrative/README.md) 的 `storyMain.*` 与 `actCyclicStory.*`。 | 未发现 `storyMain.*` 或 `actCyclicStory.*` 动作构造。 | 无覆盖。`actCyclicNote` 不能因名称相近视为剧情覆盖。 |
| 扩展玩法：珍珠 | [扩展玩法与个性化](../client-business/10-extended-gameplay-and-customization/README.md) 保留 `Pearl` 的未分类/跨域边界。 | `work/pearl-state.mjs:12-18,393-415`，`work/inspect-garden-dryrun.mjs:3072-3266`。 | 有珍珠动作实现；它不改变客户端的未分类状态，也不证明抽取/雇佣结果。 |
| 社交、动物园、时装/装扮、经济/支付 | [社交](../client-business/09-social-family-and-sharing/README.md)、[扩展玩法](../client-business/10-extended-gameplay-and-customization/README.md)、[经济](../client-business/11-economy-and-monetization-surfaces/README.md)。 | 本轮静态扫描未发现这些表面的动作构造。 | 无覆盖；特别是支付、充值、广告、VIP 均不在候选自动化范围内。 |
| 通用活动与 `actCyclicNote` | [活动框架与实例](../client-business/12-activity-framework-and-instances/README.md) 说明 `ActCyclicNote` 仍有 `unclassified` 表面。 | `work/cyclic-note-state.mjs:9-10,451`，`work/inspect-garden-dryrun.mjs:4603-4631`。 | 仅对一个未分类实例有动作；不等于覆盖通用活动框架或确认活动规则。 |

## 未覆盖不等于缺失

“无覆盖”只描述当前自动化源码未观察到相应动作构造。它不表示客户端无功能、不可运行或无需处理。后续开发必须从对应客户端事实文档、版本化 snippet 和接口/调用点索引重新建立证据链，而不是补齐名称相似的自动化分支。
