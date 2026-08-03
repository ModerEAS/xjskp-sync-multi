# 元宝续次数订单独立归档与奖励结算修正任务

## 状态

- Status: Frozen
- 用户已明确回复“确认冻结并实施”。

## Task 1：归档轮次切分与奖励边界

状态：已完成（2026-08-02）。

目标：让付费续开后的新挑战在独立 Runner 归档轮次中执行，每轮保存自己的结算快照。

预计修改：

- `xjskp-sync-multi-next/work/team-order-runner.mjs`
- `xjskp-sync-multi-next/work/team-order-runner.test.mjs`
- `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs`
- `xjskp-sync-multi-next/work/inspect-garden-cycle.test.mjs`

TDD 验收：

- 先增加一次免费轮加一次付费续开轮的失败回归测试。
- 断言创建两个不同 `startTime` 的归档身份。
- 断言两条归档各自只有一轮操作与一份奖励。
- 断言两条归档不合并操作数、经验或金币。
- 断言普通轮 `paidRenew=false`，续开轮 `paidRenew=true`。
- 断言第二轮 `settlement-pending` 恢复后不覆盖第一轮付费确认。

## Task 2：归档读取与控制台回归

状态：已完成（2026-08-02）。

目标：确认现有归档列表能够展示两条独立记录，并保持旧归档兼容。

预计修改：

- 如读取契约无需变化，只补充现有定向测试。
- 若需要暴露续开来源，最小修改
  `xjskp-sync-multi-next/work/system/team-order-artifacts.mjs` 及其测试。

验收：

- 同一天显示两张独立卡片。
- 每张卡片展示本轮的提交、刷新、跳过、经验和金币。
- 每张卡片只标明本轮是否元宝续开，不展示跨记录合计。
- 单轮旧归档仍能正常读取和打开详情。

## Task 3：回归与文档收尾

状态：已完成（2026-08-02）。

目标：执行定向测试、项目检查和隔离控制台验收，更新验收记录。

验证：

- 运行 Runner、归档、列表和 UI 定向测试。
- 运行 `npm.cmd run check`。
- 使用隔离模拟数据验证控制台出现两条记录，不触发真实账号或游戏接口。
- 风险允许时运行 `npm.cmd test`；未运行时如实记录。
