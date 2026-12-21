# 自动拒绝失败后的跨轮冷却（task-126）

- 日期：2026-12-21
- 状态：离线实现与目标验证完成（未实机；未发请求、未操作账号、未重启服务）
- 任务：task-126，由主线 reassign 给 reject-cooldown；单分支 main，未建分支/worktree，未 git add/commit/push
- 范围：`work/customer-order*.mjs`、`work/order-actions*.mjs`、相关测试、本目录 docs；经 lead 明确批准后仅在 `work/system/package-green.mjs` 的 `WORK_FILES` 加新模块一行。未触碰 `work/inspect-garden-dryrun.mjs`、`work/status-document-store.mjs`、`work/cultivation*`、`work/fixtures/**` 及其它越界文件。

## 1. 目标与口径

- 现象：主号 12-21 日志中 `gs.orderCustomer.rejectOrder` 对两个顾客订单（npcId 字段见原始日志，不在本文件复述）返回 `$dataErr`/数据有误；失败只把 NPC 加入本轮 `skippedCustomerNpcIds`，下一轮该集合重建为空，同一 NPC 再发拒绝请求，约 2 分钟 6 次请求。
- 原设计意图（AGENTS §18.4）：拒绝失败时订单保留、本轮跳过同一 NPC、不把失败记为完成奖励历史（`reject-failed-no-history-update`）；成功拒绝才移除本地订单。原实现只保证「同轮不重试」，没有跨轮冷却，属设计缺口，不是自动拒绝策略本身的问题。
- 修复目标：失败的自动拒绝进入跨轮冷却；冷却期内不再为该账号+NPC 生成/执行 `rejectOrder` 请求；冷却到期后可重试；成功拒绝路径完全不变；不新增账号设置键、不改接口参数/契约、不永久封死。
- 证据引用：`docs/specs/2026-12-21-main-account-log-mismatch/plan.md` §5.2（只读）；`work/customer-order-line.mjs` 原失败分支与成功分支；`work/automation-settings-defaults.mjs` 现有失败冷却时长风格（只读）。

## 2. 最小方案

- 冷却键：账号 + npcId（`accountId + npcId`），默认冷却 10 分钟（与项目现有里程碑/每日任务/邮件/福利宝箱失败冷却一致；硬编码常量，不新增设置键）。
- 持久化：复用顾客订单现有账本文件 `customer-order-flower-currency-history.json`（复用同一文件锁 + 临时文件原子写），在账号记录下新增 `rejectFailureCooldowns`（按 npcId 键）；不写历史最高奖励、不改 `historicalMaxReward` 口径（仅有冷却记录时仍按 `missing-account` 处理）。成功奖励写入时保留已有冷却字段。
- 记录字段：`npcId`、`failureReason`（服务端错误码优先，如 `$dataErr`；否则失败分类）、`failureMessage`（截断到 200 字符）、`failedAtMs`、`retryAfterMs`、`cooldownMs`。
- 动作过滤：`work/customer-order-line.mjs` 每轮读取账本冷却表，仅过滤处于冷却中的自动拒绝动作（`steps` 含 `rejectCustomerOrder`），并输出 `customerOrderRejectCooldownSkip` 日志（npcId、failureReason、failedAtMs、retryAfterMs、remainingMs、orderRetained）；`getAutoSubmitCustomerOrderActions` 的成功策略未改，`work/order-actions.mjs` 未改。
- 失败记录：`rejectCustomerOrder` 失败分支按本轮 `actionTime.nowMs` 写入冷却；失败日志 `customerOrderRejectFailed` 增加 `failureReason`、`failureMessage`、`rejectFailureAtMs`、`nextRejectRetryAtMs`、`rejectCooldownMs`、`rejectCooldownPersisted`、`rejectCooldownReason`；失败动作记录同步带 `customerOrderRejectFailureReason`、`customerOrderRejectFailureAtMs`、`customerOrderRejectCooldownUntilMs`、`customerOrderRejectCooldownMs`、`customerOrderRejectCooldownPersisted`、`customerOrderRejectCooldownReason`。
- 时钟：冷却判定与写入使用 `actionTime.nowMs`（`resolveResourceActionTime`），测试注入 `nowMs`；到期边界 `nowMs >= retryAfterMs` 视为可重试。
- 降级边界：缺 `accountId`（`account-id-missing`）、缺 `historyPath`（`history-path-missing`）、账本损坏（`history-damaged`，保守不覆盖原文件）或写盘异常时，仍在本轮/当次内存生效并记录日志，但重启后不保证冷却；不打断原有失败处理。

## 3. 实施结果

- 新增：`work/customer-order-reject-cooldown.mjs`（纯函数）、`work/customer-order-reject-cooldown.test.mjs`（3 条回归测试）。
- 修改：`work/customer-order-flower-currency-history.mjs`、`work/customer-order-line.mjs`、`work/customer-order-flower-currency-runtime.test.mjs`（既有失败拒绝断言从「不创建账本」更新为「不写历史最高奖励、仅记录冷却」）；经 lead 批准后 `work/system/package-green.mjs` 加清单一行。
- 详见 `progress.md`、`acceptance.md`、`notes.md`。

## 4. 验证摘要

- TDD：新增测试首次运行因缺新模块失败（`ERR_MODULE_NOT_FOUND`）；既有失败拒绝用例更新前先红（`true !== false`）；实现后转绿。
- `node --test work/customer-order*.test.mjs work/order-actions.test.mjs`：91 通过 / 0 失败（含新增 3 条）。
- `node --test work/inspect-garden-cycle.customer-order-*.test.mjs work/run-history.test.mjs work/automation-game-contract.test.mjs`：22 项中 18 通过 / 4 失败；4 条均为既有已知红（`customer-order-due` ×2、`customer-order-generation` ×2，见 `docs/specs/2026-12-09-project-slim-modules/known-red-baseline.md` 与 `source-assertion-audit.md`），非本次改动新增。
- `node --test work/system-check-script.test.mjs work/system-package-plan.test.mjs work/system-profile-t4-boundary.test.mjs`：最终复跑 12 项全部通过（中途曾因并发未完成的 cultivation 导入短暂 11/12，并发方补齐后已恢复）。
- `node tools/check-all.mjs`：最终复跑通过（语法检查 689 个文件；类型门禁 0 处 / 基线 0；中途曾因并发未完成的 privacy 文件短暂报错，并发方补齐后已恢复）。
- 未实机验证（任务约束：不发实机请求、不操作账号、不碰主号、不重启服务）。

## 5. 待主线索关注

- 本次改动范围内无已知未决项；4 条 `inspect-garden-cycle.customer-order-*` 既有已知红与本次无关（见基线文档）。
- 本任务对新模块清单的改动已获 lead 批准。
- 实机验证需由主线另行安排在允许的窗口执行（本任务禁止）。