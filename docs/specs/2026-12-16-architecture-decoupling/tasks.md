# 阶段三任务清单（2026-12-16）

## Batch 0 — 文档立项（本次）
- [x] 新建 `docs/specs/2026-12-16-architecture-decoupling/`（spec/tasks/acceptance/notes）
- [x] 更新 `AGENTS.md` §18.12b：阶段三立项、指向本 spec

## Batch 1 — RQ-3 请求队列收尾
- [x] `work/inspect-garden-dryrun.mjs`：`main()` 读 env `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` / `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE`（默认 0）；循环每轮开头 `getActiveRequestQueue()?.beginCycle()`
- [x] `work/status-document-store.mjs`：状态 JSON 增 `requestQueue`（snapshot：minIntervalMs/maxRequestsPerCycle/cycleSentCount/totalSentCount/cycleIfacesCount/lastRecords）
- [x] 测试：request-queue（beginCycle/snapshot）、activation（每轮清零）、status-document-state（字段）、resolveRequestQueuePolicy 默认 0
- 验收：默认 0 下请求序列不变；全量回归红名不变；typecheck/check-all 0（✅ 已验收：24/24 目标测试、2328/29 全量与基线同名）

## Batch 2 — 动作执行器 + 4 个领取域 pilot
- [x] 新增 `work/action-executor.mjs`（createActionTracker + runActions）与 `work/action-executor.test.mjs`（9 条）
- [x] 迁移 `sign-claim.mjs`、`collection-state.mjs`、`level-reward-state.mjs`、`task-extra-state.mjs`（各自 runXxxRound 内部改 plan→runActions；导出/日志/返回结构不变）
- [x] 逐域验证：原测试断言不改全绿（36+15+18+32=101）；4 个 `*-line.test.mjs` 绿；全量回归红名不变（2337 / 29，红名逐条同名）
- [x] 新文件进 `work/system/package-green.mjs` WORK_FILES

## Batch 3 — 扩到自发送域
- [x] 执行器加动态动作循环 `runActionLoop`（每步现算动作）；迁移 `benefit-box-line.mjs`、`daily-task-line.mjs`、`order-milestone-line.mjs`（`act-yz-call-line.mjs` 是单发请求、无循环，不迁）
- [x] 每域提交 + 原测试断言不改全绿（执行器 13/13、三域与状态测试 56/56）

## Batch 4 — 统一动作日志 + 动作记录
- [x] `automation-state.mjs` 加 `actionLedger`（`createActionLedger` 在 action-executor.mjs）；状态文档增 `recentActions`（最近 20 条）
- [x] `action-log-rules.mjs` 加 `actionExecuted` / `actionFailed` 通用规则（按 step 精确匹配，老规则优先）
- [x] 测试：system-action-log.test.mjs 通用动作+老规则优先；状态文档 recentActions；执行器流水账 2 条

## Batch 5 — 奖励段步骤表
- [ ] 新增 `work/cycle-reward-steps.mjs`（或同文件表）：7 步有序表（mainTask→dailyTask→benefitBox→dailySign→orderMilestone→cyclicStory→cyclicNote）
- [ ] runGardenCycle 改为查表按序执行；顺序断言测试；inspect-garden-cycle.* 全绿（154/136/18 红名不变）

## 可选（未批准，不默认做）
- [ ] DBOS Transact（SQLite 模式）隔离 PoC：不接游戏协议、不碰 9905；验证 Windows 安装/无 server/无自动重试/与 JSON 日志共存

## 后续（登记）
- 订单段 / 资源段 / 土地水利段步骤表
- 状态宿主分域（automation-state 23 字段）
- 29 条既有红修复（等用户拍板）