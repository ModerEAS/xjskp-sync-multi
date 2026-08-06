# 收获后自动升级花朵任务

Status: Frozen

## Task 1：配置层解码 c_flower 升级需求

- 目标：在 `work/flower-level-config.mjs` 中解码 `c_flower` 表（`decodeConfigRows(findConfigTable(config, "c_flower"), "c_flower")`，对齐 flower-source-state.mjs 先例），按 flowerId 提供 `eliteId` / `seedId`；并提供升级需求查询函数 `getFlowerUpgradeRequirement(flowerId, lvl, config)`，返回 `{ eliteId, eliteCost, gldCost, maxLvl }`。
- 验收：flower-level-config.test.mjs 增加用例——eliteId 解码正确；满级（lvl ≥ 20）返回不可升级；Lv19 返回 gldCost 75000 / eliteCost 15000；缺配置返回安全空值。
- 涉及文件：work/flower-level-config.mjs、work/flower-level-config.test.mjs。

## Task 2：升级候选计算纯函数

- 目标：新增 `work/flower-upgrade-state.mjs`，提供 `getFlowerUpgradeCandidates(sync, flowerLevelConfig)`——遍历 `cultivateTot.cultivateMap`，过滤未满级且金币 ≥ gldCost、精华 ≥ eliteCost 的花朵，按等级升序、flowerId 升序输出候选；另提供 `summarizeUpgradeStatus(sync, config)` 供状态展示。
- 验收：flower-upgrade-state.test.mjs 覆盖——满级跳过、金币不足跳过、精华不足跳过、两者满足入选、空 cultivateMap 空态、排序正确、等级字段 lvl/level/lv 兼容。
- 涉及文件：work/flower-upgrade-state.mjs（新增）、work/flower-upgrade-state.test.mjs（新增）。

## Task 3：主循环接入自动升级

- 目标：在 `work/inspect-garden-dryrun.mjs` 主循环收获块之后新增 `autoUpgradeFlowers(ws, gsToken, syncValue)` 步骤：
  - 开关 `AUTO_HANDLE_FLOWER_UPGRADE` 默认开启；
  - 计算候选后逐朵 `ws.request("gs.cultivate.upgrade", { flowerId }, gsToken)`，`washResponse` 检查 errMsg，成功后 `mergeLandSync` 并重新计算候选；每轮不限量但每朵最多尝试一次（维护本轮已尝试集合），直到无未尝试且满足条件的候选；
  - 步骤经 `runCycleStep("flowerUpgradeError", ...)` 包装，失败不阻断本轮；日志步骤名 `flowerUpgrade` / `flowerUpgradeSkip` / `flowerUpgradeError`。
- 验收：inspect-garden-cycle.test.mjs 增加场景——收获后存在可升级花朵时调用 upgrade；开关关闭（=0）不调用；upgrade 返回 errMsg 时记录错误并继续；同一朵花每轮只尝试一次（响应未合并等级时不重复请求）；升级成功后按刷新状态继续处理其余候选。
- 涉及文件：work/inspect-garden-dryrun.mjs、work/inspect-garden-cycle.test.mjs。

## Task 4：文档与验证收尾

- 目标：更新 progress.md / acceptance.md / notes.md；运行相关定向测试与 `npm run check`。
- 验收：相关测试全部通过；文档状态按实际推进；真实账号验证需单独授权。
