# 订单与履约命名表面（370.0.22）

## 范围与结论强度

本文件只覆盖真实 `business-map.json` 的 `order` 一级域：64 个节点，包含控制器、界面、接口、配置表和调用点五类静态证据。分类来自 `370.0.22` 客户端产物；未读取现有自动化模块，也不以自动化的行为或覆盖情况决定业务归类。

“订单”“履约”“生成”“提交”“完成”“领取”“奖励”“换算”等文字只转述客户端静态标识或请求名。它们不能单独证明订单已经提交、奖励已经结算、交付已经成功、价格、权限、请求参数、服务端校验、响应内容或本地状态更新。

## 入口与静态表面

- **三组控制器表面**：`OrderCustomerCtrl`、`OrderPalaceCtrl` 和 `OrderTeamCtrl` 是此一级域的控制器标识；它们只证明静态入口表面存在，不确认路由、打开顺序、前置条件或业务对象。证据：[OrderCustomerCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/b5522ecb46673da7.js)（原始 `game.js:[6119921, 6119942)`）、[OrderPalaceCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/092c676b3bd597f0.js)（`[6119191, 6119210)`）和 [OrderTeamCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/f4b3064deb24f548.js)（`[6118344, 6118361)`）。
- **界面命名表面**：`OrderCustomerDlg`、`OrderPalaceDlg`、`OrderPalaceRecordDlg`、`OrderTeamDlg`、`OrderTeamCheckDlg` 与 `OrderTeamFinishDlg` 都进入本域；`Finish`、`Check`、`Record` 等字样不证明校验通过、记录内容或任何订单结果。证据：[OrderCustomerDlg](../../../client-analysis/versions/370.0.22/generated/snippets/abc6f5aca92a4b89.js)（`[1575720, 1575757)`）、[OrderPalaceDlg](../../../client-analysis/versions/370.0.22/generated/snippets/fdd0bf5f2d3c0261.js)（`[1495359, 1495392)`）、[OrderPalaceRecordDlg](../../../client-analysis/versions/370.0.22/generated/snippets/f888031e5534ed77.js)（`[1559243, 1559282)`）、[OrderTeamDlg](../../../client-analysis/versions/370.0.22/generated/snippets/16736cfcc1b61e17.js)（`[501259, 501273)`）、[OrderTeamCheckDlg](../../../client-analysis/versions/370.0.22/generated/snippets/1abb2fd5d44233c4.js)（`[501149, 501168)`）和 [OrderTeamFinishDlg](../../../client-analysis/versions/370.0.22/generated/snippets/a79a61209ed9d836.js)（`[1658571, 1658606)`）。

## 数据与配置表面

`c_orderCustomerNpc`、`c_orderCustomerNpcPath`、`c_orderRwd`、`c_orderTeam` 和 `c_actMerge2Order` 被索引为本域配置表。这只能证明客户端静态引用这些配置标识；并未恢复字段、行数据、订单内容、NPC 路径含义、奖励发放、价格、资格、限制或加载顺序。证据：[c_orderCustomerNpc](../../../client-analysis/versions/370.0.22/generated/snippets/346a1e3c8a4e227d.js)（`[1563458, 1563478)`）、[c_orderCustomerNpcPath](../../../client-analysis/versions/370.0.22/generated/snippets/d458608390265c0b.js)（`[1567631, 1567655)`）、[c_orderRwd](../../../client-analysis/versions/370.0.22/generated/snippets/d451a0157a48b027.js)（`[1526386, 1526398)`）、[c_orderTeam](../../../client-analysis/versions/370.0.22/generated/snippets/f4fbb8926c5546c7.js)（`[1652674, 1652687)`）和 [c_actMerge2Order](../../../client-analysis/versions/370.0.22/generated/snippets/88ec36e433b5d708.js)（`[2915509, 2915527)`）。

## 接口与可确认操作入口

- **客户订单命名空间**：`gs.orderCustomer.genOrder`、`finishOrder` 和 `rejectOrder` 均为静态请求名。名称只可证明这些接口表面存在，不能确认生成对象、提交、完成、拒绝结果或服务端状态。证据：[genOrder](../../../client-analysis/versions/370.0.22/generated/snippets/372039f3d5af34d0.js)（`[6119605, 6119632)`）、[finishOrder](../../../client-analysis/versions/370.0.22/generated/snippets/660506cb1b5e1f3a.js)（`[6119714, 6119744)`）和 [rejectOrder](../../../client-analysis/versions/370.0.22/generated/snippets/413ed539a80957a2.js)（`[6119815, 6119845)`）。
- **宫廷订单命名空间**：`gs.orderPalace.enter`、`finishOrder`、`refreshOrder` 和 `getOrderRcdList` 是当前可回溯的静态请求名；`enter` 不证明进入条件，`finishOrder` 不证明交付成功，`getOrderRcdList` 不证明记录已返回。证据：[enter](../../../client-analysis/versions/370.0.22/generated/snippets/5af0ffe0d9d7d1d5.js)（`[6118822, 6118844)`）、[finishOrder](../../../client-analysis/versions/370.0.22/generated/snippets/65cff9b9c679df95.js)（`[6118906, 6118934)`）、[refreshOrder](../../../client-analysis/versions/370.0.22/generated/snippets/25ad24a5e65aa2fd.js)（`[6118997, 6119026)`）和 [getOrderRcdList](../../../client-analysis/versions/370.0.22/generated/snippets/2e58ab5ab8483348.js)（`[6119092, 6119124)`）。
- **团队订单命名空间**：`gs.orderTeam.takeOrder`、`submitOrder`、`refreshOrder`、`recvRwd`、`storeOrder` 和 `takeStoredOrder` 为静态请求名。请求名不确认接取、提交、刷新、领取、保存或取回是否实际发生，也不确认价格、权限、奖励结算或服务端结果。证据：[takeOrder](../../../client-analysis/versions/370.0.22/generated/snippets/49ce4c7b49ac2503.js)（`[6117782, 6117806)`）、[submitOrder](../../../client-analysis/versions/370.0.22/generated/snippets/dc933cd659408f0f.js)（`[6117888, 6117914)`）、[refreshOrder](../../../client-analysis/versions/370.0.22/generated/snippets/bf3cbbea00bfc327.js)（`[6117977, 6118004)`）、[recvRwd](../../../client-analysis/versions/370.0.22/generated/snippets/ade7328985496ff4.js)（`[6118062, 6118084)`）、[storeOrder](../../../client-analysis/versions/370.0.22/generated/snippets/1f739e8db3aaa5cc.js)（`[6118145, 6118170)`）和 [takeStoredOrder](../../../client-analysis/versions/370.0.22/generated/snippets/524fd9002a46de34.js)（`[6118240, 6118270)`）。

## 初始化、进入、刷新、操作与退出

| 阶段 | 当前静态证据 | 结论 |
| --- | --- | --- |
| 初始化 | 无独立 `init`/创建调用边 | 未确认数据加载来源、缓存、初始化时机或数据所有权。 |
| 进入 | `gs.orderPalace.enter` | 仅确认这个静态请求名；不确认路由、前置条件或调用顺序。 |
| 刷新 | `gs.orderPalace.refreshOrder`、`gs.orderTeam.refreshOrder` | 仅确认静态请求名；不确认拉取范围、缓存合并、重试或展示更新。 |
| 操作 | `genOrder`、`finishOrder`、`rejectOrder`、`takeOrder`、`submitOrder`、`recvRwd`、`storeOrder`、`takeStoredOrder` | 可确认命名操作入口；不确认订单提交、奖励结算、交付成功、价格、权限或服务端结果。 |
| 退出 | 无独立退出调用边 | 不推断关闭界面、离开订单域或状态清理流程。 |

上表的进入、刷新和操作结论分别由 [orderPalace.enter](../../../client-analysis/versions/370.0.22/generated/snippets/5af0ffe0d9d7d1d5.js)（原始 `game.js:[6118822, 6118844)`）、[orderTeam.refreshOrder](../../../client-analysis/versions/370.0.22/generated/snippets/bf3cbbea00bfc327.js)（`[6117977, 6118004)`）及 [orderTeam.submitOrder](../../../client-analysis/versions/370.0.22/generated/snippets/dc933cd659408f0f.js)（`[6117888, 6117914)`）支持；初始化与退出是当前地图未发现相应调用边的限制记录，并非反向证明客户端从未存在这些过程。

## 事件、定时与跨域边界

当前业务地图没有给出本域可验证的定时器、心跳、事件处理器、推送订阅或事件负载控制流。`refreshOrder`、`removeOrderCd` 与 `recvOrderRwd` 都只是静态接口名称，不能替代计时、冷却、事件或奖励结算的证据。证据：[actCyclicStory.removeOrderCd](../../../client-analysis/versions/370.0.22/generated/snippets/4d9443927a8968be.js)（`[6226893, 6226926)`）、[actCyclicStory.recvOrderRwd](../../../client-analysis/versions/370.0.22/generated/snippets/d23fce474bffb7f1.js)（`[6226773, 6226805)`）和 [actMerge2.refreshOrder](../../../client-analysis/versions/370.0.22/generated/snippets/794317457b1261fc.js)（`[6248348, 6248375)`）。

`actCyclicStory` 和 `actMerge2` 命名空间被订单域静态引用；`reRandomOrder`、`recvOrderRwd`、`removeOrderCd`、`recvOrder` 与 `refreshOrder` 仅表明交叉命名表面，不能合并为已确认的剧情、活动、刷新或发放流程。证据：[reRandomOrder](../../../client-analysis/versions/370.0.22/generated/snippets/87abf5991213be9b.js)（`[6226653, 6226686)`）、[recvOrderRwd](../../../client-analysis/versions/370.0.22/generated/snippets/d23fce474bffb7f1.js)（`[6226773, 6226805)`）、[removeOrderCd](../../../client-analysis/versions/370.0.22/generated/snippets/4d9443927a8968be.js)（`[6226893, 6226926)`）、[actMerge2.recvOrder](../../../client-analysis/versions/370.0.22/generated/snippets/5152b140db25644a.js)（`[6248240, 6248264)`）和 [actMerge2.refreshOrder](../../../client-analysis/versions/370.0.22/generated/snippets/794317457b1261fc.js)（`[6248348, 6248375)`）。

`gs.customerOrderRqst.dkgkck`、`gs.teamOrderPopup.showT`、`gs.rchgOrderToMoney.convertMoney` 与 `gs.ttMoneyTask.genGldOrder` 也被地图归入本域，但本任务不展开缩写、兑换、货币、任务、弹窗或资格含义，更不据此推断价格、权限或服务端结果。证据：[customerOrderRqst.dkgkck](../../../client-analysis/versions/370.0.22/generated/snippets/28a5b281a6d80079.js)（`[6175964, 6175993)`）、[teamOrderPopup.showT](../../../client-analysis/versions/370.0.22/generated/snippets/71ec7f9ab869d88b.js)（`[6176203, 6176228)`）、[rchgOrderToMoney.convertMoney](../../../client-analysis/versions/370.0.22/generated/snippets/daa5a6640cefd7e2.js)（`[6290418, 6290452)`）和 [ttMoneyTask.genGldOrder](../../../client-analysis/versions/370.0.22/generated/snippets/d23c99119054bed6.js)（`[6191501, 6191529)`）。完整节点、调用边与分类边界见 [business-map.json](../../../client-analysis/versions/370.0.22/generated/business-map.json)、[interfaces.json](../../../client-analysis/versions/370.0.22/generated/interfaces.json) 与 [call-sites.json](../../../client-analysis/versions/370.0.22/generated/call-sites.json)。
