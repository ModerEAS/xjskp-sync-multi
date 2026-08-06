# 收获后自动升级花朵备注

Status: Frozen

## 不确定点 / 待实测

- 服务端 `gs.cultivate.upgrade` 响应结构未实测：预期与 `gs.usrLand.harvest` 同模式（响应 `value` 含 `cultivateTot` 与 `$usrTot` 增量，可被 `mergeLandSync` 处理）；若实测发现响应不含 `cultivateTot`，需要在升级后额外调用 `refreshLand` 或在 notes.md 记录替代方案。
- 已确认（2026-08-05）：花朵升级不涉及经验门槛——`c_flowerLvlCfg.harvestExp`（收获经验）在等级配置中，经验在收获（`gs.usrLand.harvest` / `gs.usrLand.harvestOneKey`，均在 DIRECT 集合）时按花朵等级结算；`gs.cultivate.upgrade` 只消耗 `gldCost` 金币 + `lvlUpCost` 精华，不产出账号经验，已登记 `NO_DIRECT_EXPERIENCE_IFACES`（`none`）。安全网：即便误判，`mergeSuccessfulResponse` 的 unexpected 检测（`none` 但 `actualExpDelta>0`）仍会触发 `ExperienceGuardStopError` 停止。
- 升级前是否需要 `gs.cultivate.enter`：客户端 `_tap_btn_up` 直接 `cultivateMgr.getMb(i).upgrade()` 无 enter，但服务端是否校验"培养界面状态"未知；失败仅记录错误不阻断循环，实测后补充结论。

## 已确认决策（2026-08-05 用户确认）

- 升级顺序：等级升序 + flowerId 升序（低等级先升，成本低、收益早）。
- 单轮不限量：每朵花每轮最多尝试一次（维护本轮已尝试集合），成功后重新计算候选直至无候选；资源不足时自然收敛，不会死循环。
- 开关命名：`AUTO_HANDLE_FLOWER_UPGRADE`，默认开启（`!== "0"`）。

## 风险点

- 升级消耗金币与精华：金币可能影响种植/订单所需，精华可能被任务提交等系统消耗；提供 `AUTO_HANDLE_FLOWER_UPGRADE=0` 关闭，并在日志中暴露本轮消耗。
- 服务端 `c_flowerLvlCfg.lvlUpCost` 是数字（精华数量），客户端本地表同名字段是数组 `[道具ID, 数量]`；本地判断严格以服务端为准，避免误读数组形态。
- 单轮不限量但每朵每轮只尝试一次；升级成功后按刷新后的资源状态重新计算候选，资源不足时自然收敛，不会死循环。

## 环境与约束

- 当前官方配置 `g-data.2f3f6.text`（391.0.25）已验证；如配置版本更新需重新核验 `c_flowerLvlCfg` / `c_flower` 字段形态。
- 工作区存在历史遗留未提交修改；实现只做定点增量，不覆盖既有改动。
- 离线测试均使用 fixture，不调用真实账号写接口；真实运行验收必须取得单独明确授权。

## Task 3 完成后的确认与遗留

- 已确认：主循环接入点位于收获 + 刷新之后、订单处理之前；错误经 `runCycleStep("flowerUpgradeError")` 包装，不影响后续步骤；升级成功后用响应合并刷新本地资源，候选自动收敛。
- 遗留：`AUTO_HANDLE_FLOWER_UPGRADE` 尚未加入 `resolveOrdinaryResidentSingleSampleValidation` 隔离环境的 unsafe override 检查列表（单样本验证模式下无法强制禁用升级）；因单样本模式仅跑一步且升级紧随收获，风险低，若后续强化单样本隔离可补充。
- 遗留：服务端 `gs.cultivate.upgrade` 真实响应结构仍未实测，需授权后验证响应含 `cultivateTot` / `$usrTot` 增量可被 `mergeLandSync` 正确合并。
