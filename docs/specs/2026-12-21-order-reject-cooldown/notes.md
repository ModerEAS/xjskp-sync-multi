# notes — 自动拒绝失败后的跨轮冷却（task-126）

- 日期：2026-12-21

## 原设计意图与取证（只读）

- 证据：`docs/specs/2026-12-21-main-account-log-mismatch/plan.md` §5.2 记录自动拒绝 `rejectOrder` 返回 `$dataErr`/数据有误后，同两单此前曾成功；失败分支只写本轮 `skippedCustomerNpcIds`，下一轮重新尝试。
- 代码：`work/customer-order-line.mjs` 原失败分支 `outcomeText` 为「暂时没货拒绝失败，订单保留且不更新历史审计记录」，只在本轮跳过；成功拒绝才移除订单；说明原意图是保守保留订单而非永久拒绝，缺的是跨轮失败冷却。
- 冷却风格参考：`work/automation-settings-defaults.mjs` 中 `DAILY_TASK_FAILURE_COOLDOWN_MS`、`BENEFIT_BOX_FAILURE_COOLDOWN_MS`、`MAIL_FAILURE_COOLDOWN_MS`、`ORDER_MILESTONE_FAILURE_COOLDOWN_MS` 均为 10 分钟；本任务采用硬编码 10 分钟，不新增设置键。

## 实现取舍

- 冷却持久化放入现有顾客订单账本 `customer-order-flower-currency-history.json` 的 `accounts[accountId].rejectFailureCooldowns[npcId]`，复用现有文件锁与原子写；不碰 `work/status-document-store.mjs`、`work/inspect-garden-dryrun.mjs`。
- 冷却键为账号 + NPC；不按订单 artId 区分（10 分钟后自然恢复；订单变化不会在冷却内重新触发请求；符合「账号+NPC 或订单标识」二选一）。
- 过滤只针对 `steps` 内含 `rejectCustomerOrder` 的动作；其它动作（如制作/提交）不受影响。`getAutoSubmitCustomerOrderActions` 的生成策略未改。
- 仅有冷却记录、尚无历史最高奖励的账号记录：`recordStatus` 保持 `missing-account`、`historicalMaxReward` 保持 null，避免错误地重置/解读阈值；之后成功写奖励时 `recordCompletedReward` 展开保留已有冷却字段（已有测试覆盖）。
- 写冷却时若账本已损坏（`damaged=true`）保守不覆盖，只用于本次内存跳过，返回 `history-damaged`；缺 `accountId` 返回 `account-id-missing`；缺 `historyPath` 返回 `history-path-missing`；写盘异常捕获后记日志 `customerOrderRejectCooldownRecordFailed`，不打断原有失败处理。这些降级情况下重启后冷却不持久，属已知退化边界。
- 失败原因优先取 `err.errMsg.code`（如 `$dataErr`），否则失败分类（如 `reject-submit-error`）；失败消息截断到 200 字符写入账本并输出日志。

## 风险与遗留

- **未实机验证**：本任务禁止实机；所有结论来自离线单测与静态门禁。
- **并发他人改动（过程中曾短暂红，最终已恢复）**：`check-all` 曾因并发中的 `work/system/privacy-redaction.mjs` 未补齐报错；`work/system-package-plan.test.mjs` 曾因并发 `cultivation-*` 未登记进打包计划报错。已按要求保留他人改动、未触碰其文件；并发方补齐后最终复跑 `check-all` 通过（689 文件语法通过、类型门禁 0 处）与打包相关 12 项测试全通过。
- 4 条 `inspect-garden-cycle.customer-order-*` 既有已知红（见 `known-red-baseline.md`）未在本任务处理。
- 未改动 `work/order-actions.mjs`：冷却过滤在 `work/customer-order-line.mjs` 与纯函数模块完成，降低对成功策略的影响面。
- 未改 `work/run-history.mjs` 的字段映射（不在允许范围）；失败动作新增的冷却字段存在于失败日志与账本，但状态文档的提交历史表不新增列；可观测性以账本字段 + 日志字段为主。