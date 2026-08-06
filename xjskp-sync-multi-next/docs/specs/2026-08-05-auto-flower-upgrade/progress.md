# 收获后自动升级花朵进度

Status: Frozen

## 2026-08-05：用户确认方案，进入 Frozen

- 用户确认方案整体可接受，进入 Frozen。
- 决策：升级顺序为等级升序 + flowerId 升序；单轮不限量，但每朵花每轮最多尝试一次，成功后重新计算候选直至无候选。

## 2026-08-05：Draft 侦察完成

- 确认升级接口 `gs.cultivate.upgrade { flowerId }`（客户端 211768-211771 行）；客户端入口 `_tap_btn_up` 直接 `cultivateMgr.getMb(i).upgrade(...)` 调用，无额外 `enter`。
- 确认升级条件：金币（item 11）≥ `c_flowerLvlCfg[lvl].gldCost`，且精华（`c_flower[flowerId].eliteId`）数量 ≥ `c_flowerLvlCfg[lvl].lvlUpCost`。
- 解码验证服务端 `g-data.2f3f6.text`（391.0.25）：`c_flowerLvlCfg` 20 行，`lvlUpCost` 为纯数字（1→15000），`gldCost` 100→75000；`c_flowerLvl` meta `$lvlMax = 20`；`c_flower` 533 行含 `eliteId`。
- 确认本地状态：花朵等级 `cultivateTot.cultivateMap[flowerId].lvl`；金币 `getGardenResourceStatus(sync).gold.count`；道具 `getItemCount`；收获后 `mergeUsrTot` 合并 `itemAddChg.itemMap` 增量，精华数量本地可见。
- 确认主循环插入点：inspect-garden-dryrun.mjs 10178-10191 行收获块之后、订单处理之前；错误包装 `runCycleStep`；响应处理模式 `ws.request` → `washResponse` → `mergeLandSync(next, rsp.value)`。
- 确认开关规范：`AUTO_HANDLE_*` 系列默认开启（`!== "0"`）。
- 现有代码无任何 upgrade 类动作（全新功能）。
- 已创建本需求目录五件文档，状态 Draft，等待用户确认方案后进入 Frozen。

## 2026-08-05：Task 1 完成

- 解码 `c_flower` 表（eliteId / seedId），`createFlowerLevelConfig` 新增 `flowerById` Map 与 `maxLvl`（读 `c_flowerLvl` meta 行 `$lvlMax`，fallback 20）。
- 新增 `getFlowerUpgradeRequirement(flowerId, lvl, config)`，返回 `{ flowerId, lvl, maxLvl, eliteId, eliteCost, gldCost, upgradable }`。
- 探针验证真实配置：`c_flowerLvl` meta 行 `{"$lvlMax":20,"id":-1}`；Lv19 `gldCost:75000, lvlUpCost:15000`；Lv20 无成本字段；c_flower 23001 `seedId:21001, eliteId:22001`。
- flower-level-config.test.mjs 新增 4 个用例（fixture 解码、满级不可升级、真实配置 Lv19 成本、缺配置安全空值），9 项测试全部通过。

## 2026-08-05：Task 2 完成

- 新增 work/flower-upgrade-state.mjs：`getFlowerUpgradeCandidates`（遍历 cultivateMap，过滤未满级且金币/精华满足，按等级升序 + flowerId 升序输出）、`summarizeUpgradeStatus`（每朵明细与汇总，reason 区分 maxed/gold/elite/gold+elite/no-config/ok）。
- 依赖 garden-state.mjs 的 getGardenResourceStatus / getItemCount，无循环依赖。
- flower-upgrade-state.test.mjs 8 个用例全部通过；flower-level-config.test.mjs 9 项回归通过。

## 2026-08-05：Task 3 完成

- inspect-garden-dryrun.mjs 新增 `autoUpgradeFlowers(ws, gsToken, syncValue, options)`：开关 `AUTO_HANDLE_FLOWER_UPGRADE === "0"` 时打 `flowerUpgradeSkip(disabled)` 跳过；否则循环 `getFlowerUpgradeCandidates` → 未尝试过的候选 → `gs.cultivate.upgrade { flowerId }` → `washResponse` → errMsg 打 `flowerUpgradeError` 继续 → 成功 `mergeLandSync` 合并响应并重算候选；每朵每轮最多尝试一次（attemptedFlowerIds 集合）；结束打 `flowerUpgrade` 日志，返回 `{ syncValue, upgradedCount, actions }`。
- 主循环收获块之后（10191 行原 `}` 前）接入：`runCycleStep("flowerUpgradeError", syncValue, () => autoUpgradeFlowers(...).then(r => r.syncValue))`，位于收获+刷新之后、订单处理之前。
- 导出块新增 `autoUpgradeFlowers`；import 新增 `loadFlowerLevelConfig`（flower-level-config.mjs）与 `getFlowerUpgradeCandidates`（flower-upgrade-state.mjs）。
- inspect-garden-cycle.test.mjs 新增 5 个用例（等级升序调用 / 开关关闭跳过 / errMsg 继续 / 每朵每轮一次 / 升级后重算候选），全部通过；主循环相关回归 107 项通过；flower-upgrade-state 8 项、flower-level-config 9 项回归通过；`npm run check` 通过。

## 2026-08-05：经验保护登记修复（验证前置步骤）

- 用户确认「花朵升级不涉及经验门槛」；依据：`c_flowerLvlCfg` 表含 `harvestExp` 字段，经验在收获（`gs.usrLand.harvest`，已在 DIRECT 集合）时按花朵等级结算；升级动作本身只消耗 `gldCost` 金币 + `lvlUpCost` 精华，不产出账号经验。
- `experience-settlement.mjs` 的 `NO_DIRECT_EXPERIENCE_IFACES` 新增 `gs.cultivate.upgrade`（同类先例 `gs.shopCultivate.buy` / `gs.usrLand.plant`）；`experience-settlement.test.mjs` none 集合断言同步新增。
- 测试：experience-settlement.test.mjs 20/20 通过；inspect-garden-cycle.test.mjs autoUpgradeFlowers 5/5 通过；`node --check` 语法检查通过。
- 言若任务已于 18:12 被用户停止（`last-task-exit.json` reason:`user-stopped`，desiredState:`stopped`），服务已停止；按黑窗口规则需用户自行启动服务后重新启动言若任务（新 worker 才会加载新代码）观察真实升级响应。

## 下一步

- 用户重启服务并启动言若任务后，观察日志 `flowerUpgrade` / `flowerUpgradeError` 步骤与 `gs.cultivate.upgrade` 真实响应结构（验证是否含 `cultivateTot` / `$usrTot` 增量），完成人工验收。
