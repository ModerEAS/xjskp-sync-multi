# 组团订单特定花朵刷新保护任务

## 状态

- Status: Frozen
- 用户已确认按 T1 → T2 → T3 实施。

## T1：保护规则纯逻辑

- 先在 `team-order-state.test.mjs` 增加表驱动失败测试：
  - “曼珠沙华”命中保护。
  - “伯利恒之星”命中保护。
  - 普通花朵不命中保护。
  - 空花名不命中保护。
- 确认测试因保护规则尚不存在而失败。
- 在 `team-order-state.mjs` 增加最小保护名单和纯判断函数。
- 确认状态模块测试通过。

验收命令：

```powershell
node --test work/team-order-state.test.mjs
```

## T2：执行器只刷新、不提交

- 先在 `team-order-runner.test.mjs` 增加失败回归测试。
- 覆盖两种保护花朵在库存足够时请求序列不含 `submitOrder`、包含
  `refreshOrder`。
- 覆盖连续两次保护花朵时连续刷新，仍不提交。
- 覆盖普通花朵既有提交行为不变。
- 在 `team-order-runner.mjs` 的动作选择点接入保护判断，复用现有限速和请求路径。
- 保护刷新记录独立原因，不增加库存不足计数和错误计数。

验收命令：

```powershell
node --test work/team-order-state.test.mjs work/team-order-runner.test.mjs
```

## T3：回归与记录

- 运行相关组团订单回归。
- 运行项目静态检查。
- 更新 `acceptance.md`、`progress.md`，有遗留风险时更新 `notes.md`。
- 不启动账号，不调用真实 `gs.orderTeam.*`。

验收命令：

```powershell
npm.cmd run check
```

## T4：归档显示保护花跳过次数

- 用户于 2026-07-29 明确追加：单次组团订单归档汇总表显示“保护花跳过次数”。
- 先在 `team-order-archive.test.mjs` 增加失败回归测试，使用真实归档 HTML 验证
  `action=protected-flower`、`status=skipped` 事件被正确计数。
- 在既有归档汇总逻辑中增加最小统计和展示，不改接口、不启动账号。
- 没有保护花跳过事件时显示 `0`，保持旧归档兼容。

验收命令：

```powershell
node --test work/team-order-archive.test.mjs
npm.cmd run check
```

## 执行门禁

用户已于 2026-07-28 确认冻结并实施，执行门禁已满足。
T4 由用户于 2026-07-29 直接提出，实施授权已满足。
