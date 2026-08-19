# Tasks

Status: Frozen

## Task 1：提交响应锁定模型

- 在账号命令网关中让官方 300ms 锁与提交后经验复核并行。
- `submitOrder` 和 `refreshOrder` 正常响应后等待两者中较慢者。
- runner 仅在网关未承担官方锁时保留原 300ms 等待。

## Task 2：回归测试

- 验证锁与经验复核并行启动。
- 验证生产网关锁不会被 runner 再次叠加。
- 验证未接入网关的 runner fixture 仍保留 300ms 行为。
- 验证 49/99 经验保护和异常恢复相关测试不回归。

## Task 3：文档与验证

- 更新 progress、acceptance、notes。
- 运行组团 runner、账号网关和相关周期测试。

