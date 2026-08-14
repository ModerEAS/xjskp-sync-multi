# 02 自动化核心（automation-core）

> 主入口：`work/inspect-garden-dryrun.mjs`（12109 行）；状态文档转义和水滴展示/流转纯函数已分别迁移到 `status-format-html.mjs`、`water-drop-status.mjs`。

## 1. 架构角色划分

主循环文件内部分为三层：

1. **会话层**：登录认证、WebSocket 游戏会话、数据同步（`openGameWsSession`、`reopenGameWsSessionWithRetry`、`GameWs`）；
2. **循环层**：`runGardenCycle`（21 步经营动作编排）；
3. **动作层**：各业务动作函数（`autoHarvest*`、`autoSubmit*`、`autoHandle*`、`plant*` 等），决策逻辑大多委托给 `work/*-state.mjs` 模块（见 03 文档）。

导出符号：`runAutomationSession`（main）、`runGardenCycle`、`openGameWsSession`、`reopenGameWsSessionWithRetry`、`GameWs`、`createTeamOrderSessionRuntime`、`writeStatusArtifacts`、`classifyAutomationError` 等。

## 2. 登录认证流程（main → runAutomationSession）

登录链按顺序执行，任一环节失败即判定会话不可用：

```
validateConfig（校验 STATIC_CONFIG_PATH、ACTION 等）
  → webgw queryPcGameAuthInfo（获取 authCode）
  → pack/init（包初始化，PACKAGE_NAME=cn.hysj.zfb.minigame，版本 351.0.2）
  → h5sdk.hnycgames.cn Channel/login（yxtLogin，携带 PC_TOKEN/BABI_TOKEN/OPEN_ID）
  → game/login/mdcl/538/mdgid/163（gameLogin）
  → gwRequest("gw.index.login")（gwLogin）
  → gw.index.getGsInfoList（gsInfo：区服列表）
  → openGameWsSession（建立游戏 WebSocket 会话）
  → gs.usr.lazySync（懒同步基础数据）
  → gs.usrLand.refresh（刷新土地数据）
  → 按 ACTION 分支执行
```

关键点：

- 凭据字段：`CTOKEN`、`PC_USER_ID`、`PC_TOKEN`、`BABI_TOKEN`、`OPEN_ID`（由 Profile 体系注入环境变量）；
- WebSocket 会话封装在 `GameWs` 类：请求/响应匹配、心跳（心跳间隔约 25s）、超时重连；
- 断线后走 `reopenGameWsSessionWithRetry`：有限次数重连 + 指数退避；
- 登录成功后打印 `automationReady` JSON（worker 侧据此确认启动成功）。

## 3. 数据同步机制

- 同步消息格式：`$usrTot`（玩家数据）、`$gsTot`（游戏数据）、`$other`，内容以 `SPLIT="$#|#$"` 分隔拼接；
- 服务端推送经 `mergeGameSync`（= `mergeLandSync`）与 `mergeExperienceSync` 合并进本地状态；
- 本地主动操作后用 `gs.usrLand.refresh` / `gs.usr.lazySync` 拉取最新数据；
- 防覆盖机制：水滴数量由 `WATER_DROP_AUTHORITY_FIELD = "__xjskpWaterDropAuthority"` 标记权威来源，避免懒刷新用旧值覆盖本地已领取计数；
- 关键状态读取函数（garden-state.mjs）：`getState`（总状态）、`summarizeLand`（单块地）、`summarizePlantCandidates`（可种植候选）、`getWaterDropStatus`（水滴状态）、`mergeExperienceSync`（经验结算合并）。

## 4. runGardenCycle 主循环（21 步）

每轮约 30~58 秒（`LOOP_INTERVAL_MIN/MAX_SECONDS` 随机），按顺序执行以下步骤：

| 序号 | 步骤 | 说明 |
| --- | --- | --- |
| 1 | refreshLand | 刷新土地数据（cycleRefreshStart） |
| 2 | refreshOnlineState | 心跳保活 + 在线状态刷新 |
| 3 | handleTeamOrderCheckpoint | 团队订单检查点（startup 时触发一次） |
| 4 | speedUpNearMature | 免费加速临近成熟的作物（消耗免费加速次数） |
| 5 | harvestMatureLands | 收获成熟土地 |
| 6 | autoSubmitSpecialOrders | 特殊订单自动提交 |
| 7 | autoSubmitOrdinaryResidentOrders | 普通居民订单自动提交（可被 Profile 设置关闭） |
| 8 | autoSubmitPalaceOrders | 宫廷订单自动提交（优先花种：选花规则见 01 文档第 5 节） |
| 9 | autoSubmitCustomerOrders | 客户订单自动提交 |
| 10 | autoHarvestFmlLand | fml 土地收获（按 `getFmlLandScanIntervalMs` 节流扫描） |
| 11 | autoHandleFlowerRack | 花架制作/售卖（可配置目标花艺品 `flowerRackTargetArtId`） |
| 12 | autoHandlePearl | 珍珠抽取/雇佣（保留 `pearlHireItemReserveCount` 份库存） |
| 13 | autoHandleMaterialShop | 材料商店购买 + 午夜刷新（最多 16 次/轮，消耗上限可配） |
| 14 | autoReceiveWaterwheelBuckets | 水车收桶 |
| 15 | autoReceiveFreeWaterDrops | 领取免费水滴 |
| 16 | waterSeededUntilBlocked | 给已播种组浇水（maxPasses = 土地总数） |
| 17 | plantEmptyLands | 种植空土地（16 块/组，组间 60s 窗口） |
| 18 | autoSubmitMainTasks | 主线任务自动提交 |
| 19 | autoSubmitCyclicStoryOrders | 循环剧情订单自动提交（每轮上限 `CYCLIC_STORY_MAX_SUBMIT_PER_CYCLE`） |
| 20 | autoHandleCyclicNote | 循环笔记领取 |
| 21 | printSummary + writeStatusDocuments | 输出摘要 + 写状态产物（HTML/MD/JSON） |

> 浇水与种植都带"组窗口"节流：种植 16 块一组、组间等待 60s，避免对游戏服务造成压力。

## 5. ACTION 模式分支

主函数读取 `ACTION` 环境变量分流：

| ACTION | 行为 |
| --- | --- |
| `auto-loop` / `loop` / `watch` | 主循环：反复执行 runGardenCycle，受 `MAX_CYCLES` 限制 |
| `orders-status` | 只查询订单状态并输出，不执行经营动作 |
| `plant-one` | 只种植单块指定土地（`FLOWER_ID` + `LAND_ID`） |
| `plant-empty` / `plant-all-empty` | 只种植空土地（plantBatch 回退 plant），不执行其他动作 |

辅助开关：

- `SUMMARY_ONLY=1`：dryRun 模式，只输出摘要不真正调用动作接口；
- `PROFILE_SETTINGS_PATH`：加载 Profile 设置（`autoSubmitOrdinaryResidentOrdersForLevelUp`、`experienceGuardThresholdPercent`、`materialShopMidnightRefreshEnabled`、`pearlHireItemReserveCount`、`teamOrderTriggerProtectionEnabled`、`teamOrderPaidRenewProtectionEnabled`、`flowerRackTargetArtId` 等）。

## 6. 错误分类与退出

- `classifyAutomationError(err)`：把运行时错误归类为 `session-expired` / `experience-guard` / `runtime` 等；
- 会话过期（42）：打印"检测到账号在其他设备登录或会话已失效"，停止循环；
- 经验保护（43）：`evaluateExperienceAction` / `estimateExperienceAction` 判定收益动作是否超过 `experienceGuardThresholdPercent` 阈值（默认见 `DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT`），超限则跳过并最终退出循环；
- worker 模式退出码由 `automation-worker.mjs` 透传（见 04 文档）。

## 7. 团队订单会话（createTeamOrderSessionRuntime）

- 主循环内的团队订单动作由 `createTeamOrderSessionRuntime` 提供会话内运行环境（进入订单 UI 对话框流程）；
- 决策来自 `team-order-state.mjs`（`selectEarliestStoredOrder`、`evaluateTeamOrderCapability`）；
- 执行由 `team-order-runner.mjs`（`createTeamOrderRunner`）驱动，带安全限制：
  - `TEAM_ORDER_LIMITS`：maxRequests=400、maxUnknownState=8（防死循环）；
  - UI 时序常量 `TEAM_ORDER_UI_TIMINGS`（对话框就绪 200ms、奖励就绪 1300ms 等）；
  - 日志脱敏 `SENSITIVE_TEXT_PATTERN`（token/cookie/password 等关键字替换为 `[REDACTED]`）；
  - 归档调用超时 2s、最多重试 2 次（防归档阻塞主循环）。
- 团队订单完成经验写入 `team-order-experience-history.mjs` 持久化历史，并参与经验结算。

## 8. 状态产物写入

每轮结束调用 `writeStatusArtifacts` / `writeStatusDocuments` 输出：

- `garden-status.html`（可视化报表）
- `garden-status.md`（Markdown 摘要）
- `garden-status.json`（结构化状态）
- `order-status.json`（订单状态）

路径由环境变量 `STATUS_DOC_DIR` / `STATUS_HTML_PATH` / `STATUS_MD_PATH` / `STATUS_JSON_PATH` / `ORDER_STATUS_JSON_PATH` 指定；在 worker 模式下这些写入会被 `automation-worker.mjs` 拦截为**异步原子写**（.tmp + rename 串行队列），避免阻塞主循环。

## 9. 命令行 vs 控制台模式

| 模式 | 入口 | 特点 |
| --- | --- | --- |
| 命令行直跑 | `work/run-auto-plant.ps1` → `node inspect-garden-dryrun.mjs` | 单账号、环境变量直接控制；日志写 `AUTO_PLANT_LOG_PATH`（默认 `outputs/auto-plant-*.log`，保留 10 个） |
| 控制台托管 | `start-system.ps1` → server → process-manager → worker | 多账号、Profile 体系、启停/恢复/看板全自动；日志归 `runtime/logs/<profileId>/` |
