# 账户、资产与成长（370.0.22）

## 范围与结论强度

本文件只覆盖真实业务地图的 `account` 域：145 个节点，证据类型包含控制器、界面、接口、配置表和调用点。它不以现有自动化模块划分业务，也不把名称相似性解释为完整数据模型或服务端规则。

资产部分仅记录本域直接出现的卡片、头像、勋章、薪酬等账户相关标识；背包、货币和物品的独立模型尚未被当前地图归入 `account`，不能在本文件中假定其字段、数量或结算方式。

## 业务入口与主要对象

- **账户控制器**：`UsrCtrl` 是本域的用户控制器标识。证据：[snippet](../../../client-analysis/versions/370.0.22/generated/snippets/dfec4105eedb2784.js)，原始 `game.js:[5975244, 5975255)`。
- **资料界面**：`UsrInfoDlg` 与 `UsrEditInfoDlg` 是用户信息与编辑相关界面标识。证据：[UsrInfoDlg](../../../client-analysis/versions/370.0.22/generated/snippets/a15fe1d608d90495.js)（`[682379, 682406)`）、[UsrEditInfoDlg](../../../client-analysis/versions/370.0.22/generated/snippets/0fb56d350aa8d6bb.js)（`[687050, 687081)`）。
- **用户配置**：`c_usr` 和 `c_usrName` 进入配置表索引，证明客户端静态引用这两个配置标识；字段结构不由该索引恢复。证据：[c_usr](../../../client-analysis/versions/370.0.22/generated/snippets/e35235634e6147f4.js)（`[539418, 539425)`）、[c_usrName](../../../client-analysis/versions/370.0.22/generated/snippets/351cb393daf64bf7.js)（`[5732529, 5736213)`）。

## 资料、展示与账户相关资产

客户端将资料修改操作编码为 `gs.usr` 接口名：`chgName`、`chgFace`、`chgIco`、`chgSign` 和 `chgSex`。这些名称能证明客户端存在对应请求入口，不能单独证明其参数格式、校验规则或成功后的状态刷新。证据：[chgName](../../../client-analysis/versions/370.0.22/generated/snippets/5c748b03f7d2aa82.js)（`[5973732, 5973748)`）、[chgFace](../../../client-analysis/versions/370.0.22/generated/snippets/17c0a4c7cad3ce60.js)（`[5974071, 5974087)`）、[chgSign](../../../client-analysis/versions/370.0.22/generated/snippets/52aee6a222aeee8f.js)（`[5973827, 5973843)`）。

卡片、头像和勋章相关操作可追溯到 `activeCard`、`activeHead`、`activeMedal`、`chgCard`、`refreshMedal` 与 `setMedalShow`；`UsrCardGetDlg` 是卡片获取界面标识。证据：[activeCard](../../../client-analysis/versions/370.0.22/generated/snippets/f40e6ebf3418da87.js)（`[6177558, 6177577)`）、[refreshMedal](../../../client-analysis/versions/370.0.22/generated/snippets/2b189c70c0e0dac8.js)（`[6179149, 6179170)`）、[UsrCardGetDlg](../../../client-analysis/versions/370.0.22/generated/snippets/ba0442556fbe8b6f.js)（`[507209, 507224)`）。

## 成长、奖励与状态维护

- **成长**：`UsrLvlUpDlg` 与 `gs.usr.upgrade` 同时存在，说明客户端有等级提升界面标识和升级请求名；等级条件、经验公式与奖励内容尚未从当前静态证据确认。证据：[UsrLvlUpDlg](../../../client-analysis/versions/370.0.22/generated/snippets/06e6db76075ae2a9.js)（`[497225, 497238)`）、[upgrade](../../../client-analysis/versions/370.0.22/generated/snippets/b9cb8dd9c25e3801.js)（`[5975015, 5975031)`）。
- **奖励/领取**：`gs.usr.getSalary` 与 `gs.usr.recvSignRwd` 为账户域中的领取类接口名；它们的奖励资产及领取前置条件未静态恢复。证据：[getSalary](../../../client-analysis/versions/370.0.22/generated/snippets/537c716d2d4fd956.js)（`[5975089, 5975107)`）、[recvSignRwd](../../../client-analysis/versions/370.0.22/generated/snippets/cfe93965bdc4f551.js)（`[6179254, 6179274)`）。
- **状态同步与事件**：`gs.usr.lazySync`、`updateUsrExt`、`updateUsrSet`、`triggerEvent` 和 `heartTick` 是客户端内出现的状态维护/事件相关接口名；当前索引无法恢复它们的调用顺序、定时周期、事件负载或本地缓存更新规则。证据：[lazySync](../../../client-analysis/versions/370.0.22/generated/snippets/8cc5cebad418e66c.js)（`[5944127, 5944144)`）、[updateUsrExt](../../../client-analysis/versions/370.0.22/generated/snippets/24f1a25b83bdb120.js)（`[5974733, 5974754)`）、[heartTick](../../../client-analysis/versions/370.0.22/generated/snippets/ce90108f18b28520.js)（`[5945470, 5945488)`）。

## 可确认的阶段与尚未确认的流程

| 阶段 | 当前静态证据 | 结论 |
| --- | --- | --- |
| 初始化/创建 | `gs.index.createUsr` | 仅确认存在创建用户接口名；无法确认启动条件或是否为首次注册。 |
| 进入 | `UsrCtrl`、`UsrInfoDlg` | 仅确认控制器/界面标识；无法确认路由和打开顺序。 |
| 刷新 | `lazySync`、`updateUsrExt`、`updateUsrSet` | 仅确认相关接口名；无法确认缓存、重试和响应处理。 |
| 操作 | 资料修改、卡片/头像/勋章、升级和领取接口 | 可追溯到具体 snippet；参数和服务端规则未确认。 |
| 退出 | 无独立静态退出证据 | 不推断退出、注销或会话清理流程。 |

创建用户接口证据：[gs.index.createUsr](../../../client-analysis/versions/370.0.22/generated/snippets/b27235b7e3d83279.js)（原始 `game.js:[5944613, 5944633)`）。

## 跨域依赖与后续工作

`UsrLandCtrl`、`UsrFlowerMarketCtrl` 等名称表明用户前缀会与花园、市场等域交叉出现；它们不应仅因含 `Usr` 被视为账户核心流程。后续 Task 8 应分别以花园、花卉/市场、订单/任务/剧情等地图域的证据独立建档。

本域的完整节点、调用边和未分类边界见 [business-map.json](../../../client-analysis/versions/370.0.22/generated/business-map.json)、[interfaces.json](../../../client-analysis/versions/370.0.22/generated/interfaces.json) 和 [call-sites.json](../../../client-analysis/versions/370.0.22/generated/call-sites.json)。
