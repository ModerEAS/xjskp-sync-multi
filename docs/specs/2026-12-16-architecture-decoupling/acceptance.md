# 阶段三验收记录（2026-12-16）

## 统一门禁（每批必须）
- `node tools/typecheck.mjs`：致命 0（基线 0）；
- `node tools/check-all.mjs`：语法+类型通过；
- 目标测试（各批列出）全绿；
- 全量回归 `runtime/tmp/p2-full-regression.mjs`：红名仍 ⊆ 既有 29 条（`runtime/tmp/p2-full-regression.reds.txt`），不得新增；
- 提交：单分支 main、只 add 本批文件、用仓库自带身份、不自动 push。

## 各批自动验收

| 批次 | 验收命令/依据 | 结果 |
| --- | --- | --- |
| B0 文档 | 4 份文档存在；AGENTS §18.12b 指向本目录 | 待填 |
| B1 RQ-3 | `work/request-queue.test.mjs`、`work/request-queue-activation.test.mjs`、`work/status-document-state.test.mjs`、策略纯函数测试；默认 0 下全量红名不变 | ✅ 目标测试 24/24 绿；typecheck 0 致命；check-all 通过；全量回归 2328 tests / pass 2299 / fail 29 —— 29 条红名与既有基线逐条同名（18 runGardenCycle + 9 未覆盖集 + 2 system-experience-guard-view），**无新增红** |
| B2 执行器+4 域 | `work/action-executor.test.mjs`；`sign-claim.test.mjs`(36) / `collection-state.test.mjs`(15) / `level-reward-state.test.mjs`(18) / `task-extra-state.test.mjs`(32) 断言不改全绿；4 个 line 测试；全量红名不变 | ✅ 执行器测试 9/9；4 域 101/101（断言一条没改）；连同 line 测试与动作日志共 153/153；typecheck 0 致命；check-all 通过；全量 2337 tests / pass 2308 / fail 29，红名与基线逐条同名，无新增 |
| B3 自发送域 | 目标域测试断言不改全绿；全量红名不变 | ✅ 执行器 13/13；三域与状态测试 56/56（断言未改）；typecheck 0 致命；check-all 通过；全量 2341 tests / pass 2312 / fail 29，红名仍全部落在既有 18+9+2 组内，无新增 |
| B4 日志/动作记录 | `work/system-action-log.test.mjs` 通用规则用例；状态文档 `recentActions`；全量红名不变 | ✅ 执行器流水账与状态文档用例全绿；相关集合 186/186；typecheck 0 致命；check-all 通过；全量两次分别 2345/30 与 2345/31，多出的 1–2 条均为 `system-process-manager` 已知偶发（单文件 15/15 绿），29 条基线红名两次都完整命中，无业务新增红 |
| B5 步骤表 | 顺序断言测试；`inspect-garden-cycle.*` 基线（154/136/18）；全量红名不变 | ✅ `cycle-reward-steps.test.mjs` 4/4（顺序常量、按表执行、乱序/缺步直接拒绝且一个不跑）；相关 cycle 测试 39/39；typecheck 0 致命；check-all 通过；全量 2349 tests / pass 2320 / fail 29，红名与基线逐条同名、无新增 |

## 人工验收
- 控制台状态 JSON 可见 `requestQueue`（B1）；`recentActions`（B4）；
- 新式动作的日志行出现在操作日志面板（B4，用测试夹具/合成日志验证，不实机发请求）。

## 未验证项
- 未做任何游戏实机请求（本计划为行为等价重构/可观测性新增，默认配置零行为变化）；如需真实每轮请求数观测，另行约定只碰 9905 的一次 once。