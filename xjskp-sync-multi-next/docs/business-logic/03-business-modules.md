# 03 业务模块（business-modules）

> 对应文件：`work/*-state.mjs` 系列。这些模块是主循环各步骤的"大脑"：读取游戏状态、计算动作计划、输出摘要；主循环只负责调用接口与节流。

## 1. 通用资源与物品常量（garden-state.mjs）

物品 ID 常量 `ITEM_IDS`：

| 物品 | ID |
| --- | --- |
| 元宝 `YUANBAO` | 1 |
| 经验 `EXPERIENCE` | 2 |
| 水滴 `WATER_DROP` | 7 |
| 金币 `GOLD` | 11 |
| 花店金币 `FLOWER_SHOP_COIN` | 1002 |
| 珍珠 `PEARL` | 1006 |
| 绸缎 `SATIN_SILK` | 1106 |
| 建材 `BUILDING_MATERIAL` | 1340 |

- `GARDEN_RESOURCE_DEFS`：6 种花园资源定义；
- 水滴默认恢复规则：上限 65，每 120 秒 +1（`getWaterDropStatus` / `clampWaterDropCount` / `setWaterDropCount`）；
- 常用读取：`getState`（总状态）、`getBag`（背包）、`getItemCount`、`getFlowerInventory` / `getCultivatedFlowerInventory`（花库存）、`getDoubleGoldStatus`（双倍金币状态）、`getGardenResourceStatus`（资源状态）；
- 同步合并：`mergeGameSync`（= mergeLandSync）、`mergeExperienceSync`、`parseExperienceSettlementEvidence`（经验结算证据解析）；
- 订单相关：`removeCustomerOrder`（移除已提交客户订单）。

## 2. 订单模块（order-state.mjs，1645 行）

主循环步骤 6~9 的决策来源。四种订单：

| 订单类型 | 决策函数 | 说明 |
| --- | --- | --- |
| 特殊订单 | `getAutoSubmitOrderActions` | 特殊订单自动提交 |
| 普通居民订单 | `getAutoSubmitOrdinaryResidentOrderActions` / `markOrdinaryResidentOrderRefill` | 可由 Profile 设置 `autoSubmitOrdinaryResidentOrdersForLevelUp` 关闭；升级向提交 |
| 宫廷订单 | `getAutoSubmitPalaceOrderActions` | 宫廷订单；选花规则：缺口优先 → 库存升序 → 花 ID 升序 |
| 客户订单 | `getAutoSubmitCustomerOrderActions` | 客户订单（含 NPC 对话、花艺品交付） |

- 配置加载：`loadOrderFlowerConfig`（订单花种表）、`loadOrderCustomerNpcConfig`（客户 NPC 表）、`loadItemNameMap`（物品名映射）；
- 摘要输出：`summarizeOrderFlowerStatus` / `summarizeOrderPalaceStatus` / `summarizeOrderCustomerStatus` / `summarizeFlowerArtInventory`；
- 接口常量：`ORDER_CUSTOMER_IFACES`、`ORDER_PALACE_IFACES`。

## 3. 珍珠模块（pearl-state.mjs，424 行）

主循环步骤 12（autoHandlePearl）：

- `getAutoPearlActions`：珍珠抽取/雇佣动作计划（保底 `pearlHireItemReserveCount` 份库存，Profile 可配）；
- `summarizePearlStatus`：珍珠状态摘要；
- 接口常量：`PEARL_IFACES`。

## 4. 花架模块（flower-rack-state.mjs，451 行）

主循环步骤 11（autoHandleFlowerRack）：

- `summarizeFlowerRackStatus`：花架状态摘要；
- 目标花艺品校验：`isAllowedFlowerRackTargetArtId` / `normalizeFlowerRackTargetArtId`（Profile 设置 `flowerRackTargetArtId` 限定只做指定花艺品，防止消耗稀有花材）。

## 5. 材料商店模块（material-shop-state.mjs，426 行）

主循环步骤 13（autoHandleMaterialShop），包含**午夜刷新**策略：

- 常量：`MATERIAL_SHOP_IFACES`、刷新窗口 `DEFAULT_MATERIAL_SHOP_REFRESH_WINDOW_START=23:50` / `END`、单次刷新消耗上限 `DEFAULT_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO`（可选档位 `MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO_OPTIONS`：0/1/2/4/8/12/16）、硬上限 `HARD_MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO`；
- 开关与限额：`materialShopMidnightRefreshEnabled`（Profile 设置）、`materialShopRefreshMaxCostYuanbao`、`materialShopRefreshWindowStart`；
- `getMaterialShopMidnightRefreshPlan`：午夜窗口内刷新计划（每轮最多 16 次）；
- `verifyMaterialShopRefreshOutcome`：刷新结果校验（校验商店是否真的刷新，防止无效消耗）；
- `summarizeMaterialShopStatus`：状态摘要。

## 6. fml 土地模块（fml-land-state.mjs，185 行）

主循环步骤 10（autoHarvestFmlLand）：

- `getFmlLandHarvestPlan`：fml 土地收获计划；
- 节流：`shouldScanFmlLand` + `getFmlLandScanIntervalMs`（避免每轮都扫）；
- `summarizeFmlLandStatus`：摘要；
- 接口常量：`FML_LAND_IFACES`。

## 7. 免费水模块（free-water-state.mjs，224 行）

主循环步骤 15（autoReceiveFreeWaterDrops）：

- `DEFAULT_FREE_WATER_THRESHOLD`：领取阈值（低于阈值才领，避免溢出）；
- `summarizeFreeWaterStatus`：摘要；
- 接口常量：`FREE_WATER_IFACES`。

## 8. 水车模块（waterwheel-state.mjs，219 行）

主循环步骤 14（autoReceiveWaterwheelBuckets）：

- `getAutoWaterwheelActions`：收桶动作计划；
- `getWaterwheelReceiveSyncState`：收桶后同步状态；
- 校验：`isWaterwheelDeltaOutOfExpectedRange`（收桶前后差值超出预期范围告警，防数据异常）；
- `summarizeWaterwheelStatus`：摘要；
- 接口常量：`WATERWHEEL_IFACES`。

## 9. 花源与培育成本模块（flower-source-state.mjs，134 行）

- `getFlowerAcquisitionInfo`：花的获取途径信息（种植/商店等）；
- `getFlowerCultivationCostInfo`：花培育成本（时间、种子、水等），用于种植决策排序。

## 10. 主线任务模块（main-task-state.mjs，332 行）

主循环步骤 18（autoSubmitMainTasks）：

- `getAutoSubmitMainTaskActions`：主线任务自动提交动作计划；
- `summarizeMainTaskStatus`：摘要；
- 接口常量：`MAIN_TASK_IFACES`。

## 11. 循环剧情模块（cyclic-story-state.mjs，550 行）

主循环步骤 19（autoSubmitCyclicStoryOrders）：

- `CYCLIC_STORY_MAX_SUBMIT_PER_CYCLE`：每轮提交上限；
- `getAutoSubmitCyclicStoryActions`：循环剧情订单提交计划；
- `summarizeCyclicStoryStatus`：摘要；
- 接口常量：`CYCLIC_STORY_IFACES`。

## 12. 循环笔记模块（cyclic-note-state.mjs，464 行）

主循环步骤 20（autoHandleCyclicNote）：

- `getAutoReceiveCyclicNoteActions`：循环笔记领取计划；
- `summarizeCyclicNoteStatus`：摘要；
- 接口常量：`CYCLIC_NOTE_IFACES`。

## 13. 团队订单模块（team-order-state.mjs / team-order-runner.mjs / team-order-archive.mjs / team-order-experience-history.mjs）

- **状态与决策**（team-order-state.mjs，251 行）：`loadTeamOrderConfig`（配置）、`selectEarliestStoredOrder`（选最早存储订单）、`evaluateTeamOrderCapability`（能力评估）、`getTeamOrderNobleExpAdd`（贵族经验加成）、`shouldRefreshProtectedTeamOrderFlower`（受保护花种刷新判断）、`summarizeTeamOrder`（摘要）、`TEAM_ORDER_IFACES`；
- **执行器**（team-order-runner.mjs，2584 行）：`createTeamOrderRunner` 驱动订单 UI 流程；限制 `TEAM_ORDER_LIMITS`（maxRequests=400 / maxUnknownState=8）；UI 时序 `TEAM_ORDER_UI_TIMINGS`；日志脱敏；
- **归档**（team-order-archive.mjs，1102 行）：`createTeamOrderArchive` / `createTeamOrderRunId`，产出归档产物供控制台查看；
- **经验历史**（team-order-experience-history.mjs，176 行）：`evaluateTeamOrderTrigger`（触发评估）、`getAccountTeamOrderExperienceHistory` / `loadTeamOrderExperienceHistory` / `recordCompletedTeamOrderExperience` / `saveTeamOrderExperienceHistory`：跨会话累计团队订单经验，参与经验守卫计算。

## 14. 经验守卫模块（experience-settlement.mjs，981 行）

防止账号经验增长过快（防封/防异常）：

- `DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT`：默认阈值百分比；`isValidExperienceGuardThresholdPercent` 校验可配值；`calculateExperienceGuardThreshold` 计算阈值；
- `classifyExperienceInterface`：把游戏接口分类为经验收益接口；
- `estimateExperienceAction` / `evaluateExperienceAction`：估算/评估某动作的经验收益是否超限，超限则跳过该动作；
- `loadExperienceSettlementConfig`：加载经验结算配置。

## 15. 运行记录模块（run-history.mjs，157 行）

- `createRunHistory`：创建本次运行历史；
- `recordCustomerOrderCheck` / `recordCustomerOrderSubmission`：记录客户订单检查/提交；
- `describeCustomerOrderAction`：动作描述。

## 16. 配置与工具模块

| 模块 | 职责 |
| --- | --- |
| `flower-level-config.mjs`（350 行） | 解码游戏静态配置表（`decodeConfigRows` / `findConfigTable`），按客户端专属行/公式获取花等级和升级成本 |
| `static-config-path.mjs`（123 行） | 定位静态配置路径（`getDefaultStaticConfigPath`） |
| `status-format.mjs`（111 行） | 格式化输出：`flowerName`（花名）、`formatWanNumber`（万单位）、`formatDateTime` / `formatDuration`、`formatFlowerLabel`、`loadFlowerNameMap` |
| `status-format-html.mjs`（27 行） | HTML/Markdown 转义与成熟/普通秒数格式化纯函数 |
| `water-drop-status.mjs`（65 行） | 水滴状态文案、紧凑快照、动作流转和休眠快照纯函数 |
| `order-status-document.mjs`（71 行） | 构造并原子写入 `order-status.json`；运行历史和写入器由主入口显式注入 |
| `status-artifact-writer.mjs`（61 行） | 状态产物 `.tmp` 写入、同步 rename、瞬态错误重试和多目标失败隔离 |
| `loop-interval.mjs`（31 行） | 每轮间隔配置（`getLoopIntervalConfig` / `getLoopSleepSeconds`） |
| `automation-stop.mjs`（59 行） | 停机请求文件（`readAutomationStopRequest` / `writeAutomationStopRequest` / `clearAutomationStopRequest`），主循环每轮检查是否收到停止请求 |
| `log-retention.mjs`（78 行） | 日志保留策略（清理过期日志） |
| `extract-flower-names.mjs`（135 行） | 从静态配置提取花名 → `flower-names.json` |
| `official-game-info.mjs`（95 行）/ `query-official-game-version.mjs`（51 行） | 查询官方最新游戏版本 |
| `sync-latest-static-config.mjs`（1434 行） | 下载官方游戏包、解析 `game.js`、同步静态配置（供 STATIC_CONFIG_PATH 使用） |
| `experience-settlement.mjs` 中 `loadExperienceSettlementConfig` | 经验结算配置加载 |
