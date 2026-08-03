# 花园与种植（370.0.22）

## 范围与结论强度

本文件只覆盖真实业务地图的 `garden` 一级域：111 个节点，含控制器、界面、接口、配置表和调用点五类静态证据。分类依据是该版本客户端产物，不以现有自动化模块或其行为划分。

以下“操作”均只表示客户端静态出现的请求名或界面标识；不据此推断请求参数、响应字段、资源扣除、冷却、服务器校验或操作后的本地状态更新。

## 入口、主要控制器与界面

- **用户土地**：`UsrLandCtrl` 是花园域中的用户土地控制器标识；`PFarmBaseDlg` 与 `PFarmPlantDlg` 是基础农场和种植界面标识。证据：[UsrLandCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/dd53e7a4e786db10.js)（原始 `game.js:[6109568, 6109583)`）、[PFarmBaseDlg](../../../client-analysis/versions/370.0.22/generated/snippets/ddc8e1ee726d8b75.js)（`[1301224, 1301240)`）、[PFarmPlantDlg](../../../client-analysis/versions/370.0.22/generated/snippets/bb417f4c4e9c20a5.js)（`[1288688, 1288703)`）。
- **`fmlLand` 相关土地表面**：`FmlLandCtrl` 是另一土地控制器标识；当前仅能确认其与 `fmlLand` 接口组共同出现，`fml` 的完整业务含义、权限模型及其是否对应“家族”均未在本任务证据内确认。证据：[FmlLandCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/00c20905987e73d6.js)（`[6137756, 6137771)`）、[gs.fmlLand.plant](../../../client-analysis/versions/370.0.22/generated/snippets/05ff0a81b34dec42.js)（`[6137485, 6137503)`）。
- **水相关入口**：`FreeWaterCtrl`、`WaterwheelCtrl` 和 `PWaterWheelDlg` 是独立的免费水/水车相关控制器或界面标识；它们不单独证明领取资格、广告条件或资源结果。证据：[FreeWaterCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/89447fd48678e477.js)（`[6113413, 6113430)`）、[WaterwheelCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/8c07dbcb6c513329.js)（`[6181998, 6182016)`）、[PWaterWheelDlg](../../../client-analysis/versions/370.0.22/generated/snippets/d3418d989925ce2b.js)（`[1622790, 1622808)`）。

## 配置与接口表面

`c_farmLand`、`c_fmlLand`、`c_fmlLandLvl` 与 `c_waterwheel` 进入本域配置表索引，证明客户端静态引用这些配置标识；索引未恢复字段、行数据或配置生效条件。证据：[c_farmLand](../../../client-analysis/versions/370.0.22/generated/snippets/7cbde942dfb136a6.js)（`[1257728, 1257740)`）、[c_fmlLand](../../../client-analysis/versions/370.0.22/generated/snippets/a3695cb4b8cb5470.js)（`[260334, 260345)`）、[c_fmlLandLvl](../../../client-analysis/versions/370.0.22/generated/snippets/4306fb39e3a4cece.js)（`[265764, 265778)`）、[c_waterwheel](../../../client-analysis/versions/370.0.22/generated/snippets/c47f76e65cd0f210.js)（`[1518040, 1518054)`）。

用户土地接口组包含解锁、种植、浇水、收获、清除、加速及刷新等静态请求名。其中 `unlockLand`、`plant`、`water`、`harvest` 与 `refresh` 均可独立回溯；批量和一键变体也出现在同一接口组。证据：[unlockLand](../../../client-analysis/versions/370.0.22/generated/snippets/f2af90d2bdf9322c.js)（`[6107986, 6108009)`）、[plant](../../../client-analysis/versions/370.0.22/generated/snippets/b3ec6530048acd83.js)（`[6108079, 6108097)`）、[water](../../../client-analysis/versions/370.0.22/generated/snippets/bbced8a783128ea1.js)（`[6108276, 6108294)`）、[harvest](../../../client-analysis/versions/370.0.22/generated/snippets/6ffbad9a7eae17fd.js)（`[6108534, 6108554)`）、[refresh](../../../client-analysis/versions/370.0.22/generated/snippets/f6a523254a0c414a.js)（`[6108452, 6108472)`）、[plantBatch](../../../client-analysis/versions/370.0.22/generated/snippets/767fd41f2c4cc808.js)（`[6109159, 6109182)`）与 [harvestOneKey](../../../client-analysis/versions/370.0.22/generated/snippets/3668aa73c2840c99.js)（`[6108630, 6108656)`）。

加速、免费水和水车也有单独请求名：`speedUpFree`、`freeWater.recv`、`waterwheel.enter`、`waterwheel.recv` 与 `waterwheel.skip`。名称只能证明客户端请求入口存在，不可据此断言免费次数、跳过成本、广告流程或奖励数值。证据：[speedUpFree](../../../client-analysis/versions/370.0.22/generated/snippets/4daf2c04de8f1e42.js)（`[6109068, 6109092)`）、[freeWater.recv](../../../client-analysis/versions/370.0.22/generated/snippets/b139db4914c96c60.js)（`[6113324, 6113343)`）、[waterwheel.enter](../../../client-analysis/versions/370.0.22/generated/snippets/57d9377bff720bbc.js)（`[6181757, 6181778)`）、[waterwheel.recv](../../../client-analysis/versions/370.0.22/generated/snippets/1939a76a9b90e6a3.js)（`[6181833, 6181853)`）与 [waterwheel.skip](../../../client-analysis/versions/370.0.22/generated/snippets/a1820d5f3e64f281.js)（`[6181910, 6181930)`）。

## 可确认的阶段与尚未确认项

| 阶段 | 当前静态证据 | 结论 |
| --- | --- | --- |
| 初始化 | 无直接初始化/创建调用边 | 未确认土地数据的首次加载、缓存来源或创建时机。 |
| 进入 | `UsrLandCtrl`、农场界面、`WaterwheelCtrl` | 仅确认这些入口标识，未确认路由、打开顺序或前置条件。 |
| 刷新 | `gs.usrLand.refresh` | 仅确认请求名，不确认数据合并、失败重试或刷新周期。 |
| 操作 | 解锁、种植、浇水、收获、清除、加速及其批量/一键变体 | 静态操作入口可回溯；参数、资源和服务端规则未确认。 |
| 退出 | 无独立退出调用边 | 不推断关闭界面、离开土地或会话清理流程。 |

当前地图没有给出本域事件处理器、推送订阅或定时器的可验证控制流；`refresh`、水车和免费水接口名不能替代这些证据。相关生命周期只能标记为未确认。

## 跨域依赖与后续边界

`FmlLandCtrl`、`gs.fmlLand.unlock`、`gs.fmlLand.upgrade` 与 `gs.fmlForest.applyPlant` 说明花园域存在与 `fmlLand`/`fmlForest` 命名空间相连的静态表面；`fml` 的业务含义、权限和森林规则应在独立业务域取得更多证据后再解释。证据：[fmlLand.unlock](../../../client-analysis/versions/370.0.22/generated/snippets/dd2b57d6c7943a16.js)（`[6137310, 6137329)`）、[fmlLand.upgrade](../../../client-analysis/versions/370.0.22/generated/snippets/c94dcb919191647b.js)（`[6137397, 6137417)`）、[fmlForest.applyPlant](../../../client-analysis/versions/370.0.22/generated/snippets/1a755d1451d3e06a.js)（`[6151118, 6151143)`）。

花卉、市场、订单和账户域仍需以各自业务地图节点独立成文。本域完整节点与调用边可查阅 [business-map.json](../../../client-analysis/versions/370.0.22/generated/business-map.json)、[interfaces.json](../../../client-analysis/versions/370.0.22/generated/interfaces.json) 和 [call-sites.json](../../../client-analysis/versions/370.0.22/generated/call-sites.json)。
