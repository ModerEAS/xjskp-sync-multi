# 活动框架与实例静态表面（370.0.22）

## 范围、版本与结论强度

本文件是冻结 Task 9 的第 4 个且最后一个拆包，只读取真实 `370.0.22` 的版本化机器索引、snippet 和正式 `game.js` 输入；不读取自动化模块、账号资料、运行数据或凭据。它覆盖机器地图中的 `activity-framework` 通用框架、可辨认的 `Act*`/`PAct*`/`gs.act*` 静态实例命名簇，以及它们在本版本中的跨域归属。

这不是活动清单、开放状态或版本排期。本文出现的标识仅证明其在 `370.0.22` 静态输入中被索引；不把活动名称、`enter`、`recv`、`buy`、`giftBuy`、`get*`、`refresh*`、`sync*`、`move` 或其他 API 名解释为参与、奖励、开放时间、条件、结果、状态变化、参数、响应、缓存、重试或服务端规则。

## 通用活动框架

正式 `business-map.json` 的 `activity-framework` 域有 228 个节点，包含调用点、配置表、控制器、界面和接口五类静态证据。`ActCtrl`、`actCtrl`、`c_act` 与 12 个 `gs.act.*` 名称在该域中出现；这只说明当前索引将这些标识归到通用框架，不恢复对象字段、控制器创建时机、界面路由、数据所有权或调用关系。证据：[ActCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/48ab9bf60aee8ac3.js)（原始 `game.js:[6003494, 6003505)`）、[actCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/a8c2b2d3662a1830.js)（`[4201670, 4201679)`）、[c_act](../../../client-analysis/versions/370.0.22/generated/snippets/1f428bf5573b476d.js)（`[2603047, 2603054)`）、[act.recv](../../../client-analysis/versions/370.0.22/generated/snippets/0cb3d2ab001ee82f.js)（`[5997521, 5997534)`）与 [act.syncBatchInfo](../../../client-analysis/versions/370.0.22/generated/snippets/46e34dfc9636b678.js)（`[6006744, 6006766)`）。

`c_act` 只作为配置表标识被索引；当前产物没有恢复其字段、行数据、装载时机、关联关系或生效规则。通用 `gs.act.*` 名称同样只是静态接口与调用点表面，不构成通用流程的正向证明。

## 具体实例与现有归属

`ActFlowerBattleCtrl`/`gs.actFlowerBattle.enter`、`ActGame2048Ctrl`/`gs.actGame2048.enter`、`ActMerge2Ctrl`/`gs.actMerge2.enter`、`ActCallBackCtrl`/`gs.actCallBack.actCallBackEnter` 与 `ActCyclicNoteCtrl`/`gs.actCyclicNote.recv` 是可回溯的具体命名簇。它们只能作为本版本中彼此相近的标识实例，不能由词面恢复实例规则、参与对象、奖励、开放时间、资格、完成结果或服务端行为。

| 静态实例标识 | 当前机器地图归属 | 已确认的最小事实 |
| --- | --- | --- |
| `ActFlowerBattleCtrl`、`gs.actFlowerBattle.enter` | `flower` | 同一版本中分别存在一个控制器名和一个接口/调用点名。 |
| `ActGame2048Ctrl`、`gs.actGame2048.enter` | `unclassified` | 同一版本中分别存在一个控制器名和一个接口/调用点名。 |
| `ActMerge2Ctrl`、`gs.actMerge2.enter` | `unclassified` | 同一版本中分别存在一个控制器名和一个接口/调用点名。 |
| `ActCallBackCtrl`、`gs.actCallBack.actCallBackEnter`、`ActCyclicNoteCtrl`、`gs.actCyclicNote.recv` | `unclassified` | 索引保留这些名称；不因前缀迁入通用框架。 |

证据：[ActFlowerBattleCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/1a40e38d9c4460a7.js)（原始 `game.js:[6223903, 6223926)`）、[actFlowerBattle.enter](../../../client-analysis/versions/370.0.22/generated/snippets/7a9c816af91c7315.js)（`[6223063, 6223089)`）、[ActGame2048Ctrl](../../../client-analysis/versions/370.0.22/generated/snippets/bed1192497623053.js)（`[6235338, 6235357)`）、[actGame2048.enter](../../../client-analysis/versions/370.0.22/generated/snippets/a83899f3e7792d97.js)（`[6234530, 6234552)`）、[ActMerge2Ctrl](../../../client-analysis/versions/370.0.22/generated/snippets/827b1657dc02ea34.js)（`[6248792, 6248809)`）、[actMerge2.enter](../../../client-analysis/versions/370.0.22/generated/snippets/b3c8060c9cbf60c0.js)（`[6247087, 6247107)`）、[ActCallBackCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/206a072ba0b9c1b7.js)（`[6260736, 6260755)`）、[actCallBack.actCallBackEnter](../../../client-analysis/versions/370.0.22/generated/snippets/5cfa734b40f223f4.js)（`[6260439, 6260472)`）、[ActCyclicNoteCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/3d5b7b9a8650e72b.js)（`[6225981, 6226002)`）与 [actCyclicNote.recv](../../../client-analysis/versions/370.0.22/generated/snippets/0f089aabdbd53377.js)（`[6225281, 6225304)`）。

`PActFlowerBattleGiftDlg`、`PActGame2048BookDlg`、`PActGameMerge2BagDlg`、`PActCallBackDlg` 与 `PActCyclicNoteGiftDlg` 等界面名被索引为 `activity-framework`；界面前缀不能改变上述控制器/API 的既有域归属，也不能说明展示内容、路由、可见性、数据或任何结果。证据：[PActFlowerBattleGiftDlg](../../../client-analysis/versions/370.0.22/generated/snippets/48d034ec70162ef0.js)（`[2530698, 2530725)`）、[PActGame2048BookDlg](../../../client-analysis/versions/370.0.22/generated/snippets/15321c37165165fb.js)（`[2750574, 2750597)`）、[PActGameMerge2BagDlg](../../../client-analysis/versions/370.0.22/generated/snippets/ad2a0ee834b7de5c.js)（`[2861328, 2861352)`）、[PActCallBackDlg](../../../client-analysis/versions/370.0.22/generated/snippets/83f859a67da8806a.js)（`[2759396, 2759415)`）与 [PActCyclicNoteGiftDlg](../../../client-analysis/versions/370.0.22/generated/snippets/0946d39a74697078.js)（`[2614391, 2614416)`）。

## 接口、生命周期、事件与跨域边界

| 维度 | 当前静态证据 | 限制 |
| --- | --- | --- |
| 初始化 | 没有可独立归属本拆包的初始化调用边 | 不确认加载来源、创建时机、数据所有权或缓存。 |
| 进入 | `gs.actFlowerBattle.enter`、`gs.actGame2048.enter`、`gs.actMerge2.enter` 等名称 | 仅确认请求名，不能确认路由、参与、前置条件、调用顺序或结果。 |
| 刷新 | `gs.act.refreshTask`、`gs.act.syncBatchInfo` 等名称 | 不确认刷新范围、频率、计时、缓存合并、重试或状态更新。 |
| 操作 | `gs.act.recv`、`gs.act.buy`、`gs.act.getStat`，及各实例的静态名称 | 不解释为领取、购买、统计、参与、奖励、扣发、结果或服务端处理。 |
| 退出 | 没有可独立归属本拆包的退出调用边 | 不推定关闭、离开、清理或状态回收。 |

当前机器索引没有恢复可独立归属本拆包的定时器、心跳、事件处理器、推送订阅、事件负载或跨域数据流控制流。`actCallBack`、`recv`、`refresh*`、`sync*` 和界面名不能替代该类证据。`ActFlowerBattle*` 仍与既有[花卉与花艺](../04-flower-and-flower-art/README.md)文档交叉；`ActGame2048*`、`ActMerge2*`、`ActCallBack*` 与 `ActCyclicNote*` 保持当前 `unclassified`，而不是被名称驱动地改分类。经济中的 `ActRchg*` 与 `ActSpringTotRchg*` 交叉表面仍受[经济与变现命名表面](../11-economy-and-monetization-surfaces/README.md)的边界限制。

## 版本限定与复核

以上框架、实例和归属只针对正式输入 `370.0.22`，SHA256 为 `7ea29d08cf3888970db5b3e35fa983317f3f9eb2f86c4077b2cb80795ebd2dec`。它们不能外推到其他客户端版本，也不能据此确认当前是否可见、可进入、可参与或产生任何业务结果。

每个上述重要引用均已对照当前 [snippets/index.json](../../../client-analysis/versions/370.0.22/generated/snippets/index.json)、对应 snippet 内容/SHA256 和正式 `game.js` 的 `Buffer.subarray(start, end)`；范围均为 UTF-8 半开区间。版本输入与统计锚点见 [manifest.json](../../../client-analysis/versions/370.0.22/manifest.json)，完整域归属、接口和调用点见 [business-map.json](../../../client-analysis/versions/370.0.22/generated/business-map.json)、[interfaces.json](../../../client-analysis/versions/370.0.22/generated/interfaces.json) 与 [call-sites.json](../../../client-analysis/versions/370.0.22/generated/call-sites.json)。
