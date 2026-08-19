# 验收标准

Status: Implemented
Date: 2026-08-19

## 修复项

- [x] `experience-guard-state.mjs` `readDisk` 移除 `!hadPersistedState` 条件，每次读盘检查过期残留。
- [x] 保留 `!ownedSettlementRequestId`：在途请求不受清理影响。
- [x] 保留 `isStaleSettlementPending`：未过期残留保持 fail-closed。
- [x] 同实例 mark 后 unresolved 的 rearm 恢复链不变。

## 测试

- [x] 新增失败优先测试（同进程 guard 已读盘 + 外部过期残留 → 应清理），修复前失败、修复后通过。
- [x] `work/experience-guard-state.test.mjs` 24/24 通过（含既有 stale 清理、recent fail-closed、normal 无残留、rearm 恢复）。
- [x] 定向回归 183/183 通过（account-command-gateway、experience-guard-state、team-order-runner、automation-stop、package-plan、status-artifact-writer、status-page-stop）。
- [x] `npm run precheck`、`npm run check` 通过。

## 未执行

- 未重启服务/账号；真实运行自愈需在下次账号启动时观察（残留过期后应自动恢复，无需手动 rearm 或重启服务）。
- `system-experience-guard-view.test.mjs` 存在既有失败（工作树中 `experience-guard-view.js` 未提交修改新增 `settlementUncertain` 字段，测试未同步），与本次改动无关。
