# 验收（活动接入与归档约定）

Status: Frozen

## 自动验收

- [ ] 新接口已登记 work/automation-game-contract.mjs；runtime-artifact-baseline 4/4
- [ ] 新模块进入 package-green.mjs 的 WORK_FILES；npm run check 覆盖
- [ ] 新能力开关默认关闭（单测断言默认值）
- [ ] 相关回归：order-state / order-status-document / system-server / video-reward / system-package-plan

## 人工验收

- [ ] 状态文档能看到新功能面板与「已归档」标记
- [ ] 归档活动后不再产生请求（日志里 0 次该活动 iface）

约定类文档；具体功能各自的验收写在对应 docs/specs/<feature>/acceptance.md。
