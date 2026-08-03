# 花卉与花艺（370.0.22）

## 范围与证据强度

本文件覆盖真实业务地图的 `flower` 一级域中可直接回溯的花卉与花艺表面。该域共有 305 个节点，证据类型为控制器、界面、接口、配置表与调用点；这里不把名称相近的市场、订单或活动表面拼接成一个已确认流程，也不以现有自动化模块划分业务。

“花艺”“派遣”“领取”等文字仅转述静态标识或接口名的字面表面；参数、响应、材料配方、消耗、概率、服务器校验和状态合并均未由当前证据恢复。

## 入口与主要界面

- **花艺入口**：`FlowerArtCtrl` 是花艺控制器标识，`FlowerArtDlg` 是花艺界面标识。二者可证明客户端存在相应控制器/界面表面，不能单独证明路由、打开顺序或前置条件。证据：[FlowerArtCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/aa8e93cdb924d321.js)（原始 `game.js:[6155749, 6155766)`）与 [FlowerArtDlg](../../../client-analysis/versions/370.0.22/generated/snippets/ff6a0bd7282224a6.js)（`[725740, 725771)`）。
- **花卉精灵相关入口**：`FlowerElvesPlaceCtrl` 是同一地图域的另一控制器标识。它与花艺入口同属 `flower` 域，但当前静态证据不足以把两者归原为同一数据流程。证据：[FlowerElvesPlaceCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/2ce2abcc2d688fc6.js)（`[6200659, 6200683)`）。

## 数据与配置表面

`c_flower`、`c_flowerArt` 与 `c_flowerLvl` 均在配置表索引中出现。这只能证明客户端静态引用花卉、花艺及花卉等级命名的配置标识；字段、行数据、解锁条件和生效顺序尚未由索引恢复。证据：[c_flower](../../../client-analysis/versions/370.0.22/generated/snippets/c32c24b75b2a6136.js)（`[242595, 242605)`）、[c_flowerArt](../../../client-analysis/versions/370.0.22/generated/snippets/d799f6d69d37b635.js)（`[677446, 677459)`）与 [c_flowerLvl](../../../client-analysis/versions/370.0.22/generated/snippets/afdd79e27bbfa502.js)（`[243430, 243443)`）。

## 接口与可确认操作

- **花艺操作**：`gs.flowerArt.makeFlowerArt` 同时作为接口和调用点进入地图，确认客户端存在该命名请求入口；它不证明合成公式、材料扣除或成功结果。证据：[makeFlowerArt](../../../client-analysis/versions/370.0.22/generated/snippets/d3785d14f433f504.js)（原始 `game.js:[6155629, 6155657)`）。
- **精灵场位表面**：`dispatch`、`recv`、`speedUp` 与 `unlock` 都出现在 `gs.flowerElvesPlace` 接口组。仅能确认客户端对该命名空间提供这些请求入口，不能把 `speedUp` 解释为计时器、冷却规则或付费规则。证据：[dispatch](../../../client-analysis/versions/370.0.22/generated/snippets/1fea3de95b1deab7.js)（`[6199627, 6199657)`）、[recv](../../../client-analysis/versions/370.0.22/generated/snippets/18046a258e4593bc.js)（`[6199772, 6199798)`）、[speedUp](../../../client-analysis/versions/370.0.22/generated/snippets/aec0410baffcab8b.js)（`[6199889, 6199918)`）与 [unlock](../../../client-analysis/versions/370.0.22/generated/snippets/f4831d9502c46aaf.js)（`[6201110, 6201138)`）。

## 初始化、进入、刷新、操作与退出

| 阶段 | 当前静态证据 | 结论 |
| --- | --- | --- |
| 初始化 | 无独立初始化/创建调用边 | 未确认花卉或花艺数据的加载来源、缓存及初始化时机。 |
| 进入 | `FlowerArtCtrl`、`FlowerArtDlg` | 仅确认入口标识，未确认路由、打开顺序或前置条件。 |
| 刷新 | 花艺本身未发现独立 `refresh` 调用点 | 不将其他子表面的刷新命名迁移为花艺刷新流程。 |
| 操作 | `gs.flowerArt.makeFlowerArt` | 可确认该请求入口静态存在；参数与结果未确认。 |
| 退出 | 无独立退出调用边 | 不推断关闭界面、返回上层或状态清理流程。 |

当前业务地图没有给出可验证的花艺事件处理器、推送订阅或计时器控制流；`speedUp` 仅是精灵场位接口名，不能替代这些证据。完整静态边界见 [business-map.json](../../../client-analysis/versions/370.0.22/generated/business-map.json)。

## 跨域表面与边界

`FlowerGiftCtrl` 与 `gs.flowerGift.recvBox` 显示本域中存在花卉礼盒命名的控制器和请求入口；奖励内容、资格与领取结果尚未确认。证据：[FlowerGiftCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/26ec295ed7d5661d.js)（`[6189780, 6189798)`）与 [recvBox](../../../client-analysis/versions/370.0.22/generated/snippets/16380d3f786286dd.js)（`[6189677, 6189700)`）。

`FmlFlowerShowCtrl`、`saveShow` 与 `switchMap` 是另一组花卉展示命名表面。它们证明控制器和请求入口的存在，但 `fml` 的完整含义、展示保存字段、地图切换规则和社交权限均未确认。证据：[FmlFlowerShowCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/3b781f32d1cef35c.js)（`[6139747, 6139768)`）、[saveShow](../../../client-analysis/versions/370.0.22/generated/snippets/ef537003f889a033.js)（`[6138731, 6138758)`）与 [switchMap](../../../client-analysis/versions/370.0.22/generated/snippets/e4505e283d3c8537.js)（`[6138940, 6138968)`）。

市场、订单和活动命名节点虽会与花卉名称交叉出现，但仍应以业务地图和各自独立证据建档，不能由本文件推定其交易、订单或活动规则。本域完整节点与调用边可查阅 [business-map.json](../../../client-analysis/versions/370.0.22/generated/business-map.json)、[interfaces.json](../../../client-analysis/versions/370.0.22/generated/interfaces.json) 和 [call-sites.json](../../../client-analysis/versions/370.0.22/generated/call-sites.json)。
