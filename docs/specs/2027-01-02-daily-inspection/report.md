# 每日游戏版本兼容性巡检记录（2027-01-02）

已读手册：docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md；并重读活动生命周期口径。

- 触发：每日 01:10 定时巡检（本次 2027-01-02 01:10 CST 启动）。
- 一句话：官方仍是 **550.0.14**，与 work 基线一致，界面已是 **same/current**、数据 **690eb**、`compatible/latest`；本轮无新版本新活动需要适配。门禁 50/50、语法 787 个文件、类型致命 0、真实包审计与相关回归全通过；补做了 9203 广州猎德邀请函到期窗口的静态复核（窗口已过，无新增自动化）。**今天未停主号、未重启控制台、未刷新活动登录快照。**

## 1. 版本与界面状态

- 控制台用测试号原始内部标识做官方检查：HTTP 200、`lastError=null`；`localVersion=remoteVersion=550.0.14`、`comparison=same`；`lastSuccessfulCheckAt` 刷新为 **2027-01-01T17:12:54.920Z（北京时间 2027-01-02 01:12:54）**。
- 界面：`codeReview=current`、`codeComparison=same`、`dataActive=690eb`、`dataSourceCodeVersion=550.0.14`、`dataCompat=compatible`、`dataSync=latest`、`lastError=null`；版本无需再 sync。
- 控制台 `health=ready`、pid 1940；`/api/runtime`：`runningCount=1`、`activeTasks=1`、`active=true`。当前在跑的一条 loop 匹配主号（desiredState=running）；测试号 desiredState=stopped。主号于 2027-01-01T15:17:25Z（23:17 CST）由其他会话启动；本轮未动任何账号任务。
- 基线哈希未变：包 3,261,522B `5dfecf1b…6036`、`game.js` 12,387,760B `6e3721c3…2399`、数据 8,436,875B `ccdc22f3…099b`（381 表、47,692 行）、资源 `f0fb0b68…db92`。

## 2. 门禁、审计与回归（本轮全部实跑）

| 项 | 结果 |
| --- | --- |
| 兼容门禁 7 个测试文件 | **50 / 50 通过**、0 失败、0 跳过 |
| `bin\node\node.exe tools\check-all.mjs` | 语法 **787 个文件通过**；类型诊断 4161 条中 4155 条既有非致命、6 条误报忽略；六类致命 **0 / 基线 0**，通过 |
| 真实包 `runtime/tmp/official-550.0.14/audit-final.mjs` | 契约 `true` 0 原因；代码自比 `compatible` 0 原因；数据自比 `compatible` 0 原因；加载器 **17/17**；包/game.js/数据哈希与官方一致 |
| 相关回归 `order-status-document`、`system-server`、`video-reward`、`system-package-plan` | **61 / 61 通过**、0 失败 |

既有噪音记录不变：契约中 reference 接口按既有设计排除；`IArg_finishOrder` / `IArg_rejectOrder` 的 `argument-schema-fields-changed` 仍为已知噪音。未改断言或放宽判定。

## 3. 新版本、活动与新功能复核

- 本轮官方版本仍 550.0.14，没有新包或新配置；`c_share`、奖励、次数、冷却与 01-01 审计一致，无需重复升级。
- 昨日已逐项判断的分发项没有新证据：苗岭花事、装饰补给仍是需活动账本/资格证明的协议化候选；苗锦织绣、苗寨寻芳、种花赢真花/贺卡加购、师徒、巧理花庭小游戏、累计充值保持**明确不做**；新 `c_share` 102–108 依赖师徒出师或社交分享，无当前可领独立奖励。本轮未打开任何开关、未新增请求。
- 其他会话已落地的 [2027-01-01-effective-limits](docs/specs/2027-01-01-effective-limits/spec.md)（顾客单有效上限 352、花架每组件 13，通过进程环境加载）不是版本配置改动；本巡检未重复修改其代码或环境。今日实测当前服务状态与昨日一致。
- **9203 广州猎德邀请函到期窗口补复核**：在 550.0.14 数据中 `c_act#9203` 仍存在，`c_medal#35027` 的 `rwdStartTime/rwdEndTime` 对应北京时间 2026-12-31 09:00 至 2027-01-01 09:00，现已过期；`c_open.actInvitation` 无 closed。此前只读快照连续未见实例，页面唯一已证交互是 `giftBuy` 买礼包，没有免费领取协议。**结论：窗口已过，维持不做、不新增自动化；该项不再每天追查。** 由于测试号已停止且主号在运行，本轮没有为它另开登录/实机请求，也没有补拍活动快照。

## 4. 请求计数与纪律

- 本轮由巡检发起：控制台官方版本检查 **1 次**（HTTP 200）。没有直接向游戏发业务请求、没有登录/扫码、没有跑 once/loop、没有领取；没有改设置、开关、账号、默认值。
- 只读状态文件（测试号最后更新 2026-12-31 23:14:38，未因本轮改变）：等级 22；金币 42,582、元宝 1,727、珍珠 27,356、花坊币 715、水滴 64；主线 600001 第 60 步进度 8/9；`unhealthyCount=8`、`cycleErrorCount=0`。该快照较旧，只作参考，不据此推断当前实时状态。
- 本轮未重启控制台、未停启 worker；控制台 pid 1940 为本轮开始前已有。

## 5. 风险与未完成

- 没有新版本兼容或界面阻塞。正在运行的主号 worker 是其他会话启动的，不归本轮操作；测试号保持用户停止。无测试号实机窗口，因此没有对候选新功能做实机验证，也没有把未验证功能写入默认开关。
- 测试号最后状态快照的 `moduleHealth.status=degraded`、`unhealthyCount=8`：`cycleRefreshStartError`、`speedUpFreeError`、`palaceOrderSubmitError`、`customerOrderSubmitError`、`waterwheelHandleError`、`freeWaterHandleError`、`cycleInventoryRefreshBeforePlantError`、`postWaterSpeedUpFreeError`，各项 `consecutiveFailures=1`，最后失败约 2026-12-31 21:08 CST，错误含业务码 5000。测试号已停止、快照可能已过时，本轮没有复现或修复；如后续启动测试号需先看这些模块是否恢复，不把它们当成本轮引入。
- 活动资格无法仅凭静态配置证明；`苗岭花事`、`装饰补给` 继续等真实活动账本/资格证据；9203 的窗口结论仅基于静态日期，不代表逐账号已确认已领或未领。

## 6. 本轮改动与提交

- 只新增本巡检报告；未修改业务代码、测试、配置、基线、账号或运行状态。
- 工作树中其他会话的提交（如 97a53a1、6f40914、e8138ae、d2c4c82）不是本轮改动，本轮未触碰其未提交文件；未跟踪 `%SystemDrive%/` 未触碰。
- 提交与推送结果见最终回复。
