# 结算意图残留自愈修复

Status: Implemented
Date: 2026-08-19

## 背景

自动化账号反复出现"经验保护状态不可用（experience-guard-settlement-unresolved）"，导致种地、收获、订单等所有收益动作被跳过。经日志与磁盘文件定位，根因如下：

1. 收益请求发出前，`beginProtectedAction` 写 `settlement-pending.json` 记录结算意图。
2. 请求被**外部中断**（用户停止 / 服务端会话过期 type 90000 / WS 关闭 / 进程崩溃）打断时，`completeProtectedAction` 与 `markProtectedActionUncertain` 都未执行，`settlement-pending.json` 残留。
3. 残留文件存在 → `readDisk` 将状态标为 invalid（unresolved）→ 后续所有 `beginProtectedAction` 抛错 → 收益动作全部跳过，直到手动 rearm 或服务重启。

实际日志证据（`auto-plant-20260818-200609.log`）：cycle 64 中 `exp-64-1724`（`gs.orderCustomer.finishOrder`）后遭遇服务端 `{"type":90000,"msg":"会话已过期"}` 退出，残留产生；此后 `205915/211639/220906/230757/231400` 等所有会话启动即锁死，直到服务重启（`092511`）才恢复。

## 根因

`experience-guard-state.mjs` 的过期残留清理分支依赖 `!hadPersistedState`（仅"新实例首次读盘"）。该条件在以下场景不满足，导致过期残留无法自愈：

- 同一服务进程内，guard 实例已读过盘（`hadPersistedState` 已 true）后，外部会话残留过期 pending → 下次 readDisk 不清。
- 实际表现为"启动即锁死"持续到服务重启。

## 修复

`work/experience-guard-state.mjs` `readDisk`：**移除 `!hadPersistedState` 条件**，改为每次读盘都检查过期残留并清理。保留的保护条件：

- `!ownedSettlementRequestId`：当前实例仍有在途请求（begin 后未 complete）时不清理，避免误删有效意图。
- `isStaleSettlementPending`：残留 `startedAt` 距今超过 `staleSettlementMs`（默认 5 分钟）才清理；未过期残留保持 fail-closed（unresolved）。
- 同实例 `markProtectedActionUncertain` 后的 unresolved 由既有 rearm 恢复链处理，不在此清理（内存 invalid 状态不被清理分支覆盖）。

## 行为变化

- **修复前**：同进程内过期残留无法自愈，需服务重启或手动 rearm。
- **修复后**：同进程内任何一次 readDisk（权威同步/读状态）发现过期残留即自动清理，账号自愈，无需重启或 rearm。
- 正常收益请求不受影响：begin → complete 仅几秒，远小于 5 分钟阈值；在途请求由 `ownedSettlementRequestId` 保护。

## 验证

- 新增失败优先测试：`a stale residue from a previous session is cleared even after this guard already read disk`（模拟同进程 guard 已读盘后外部残留过期 → 应清理）。修复前失败，修复后通过。
- `work/experience-guard-state.test.mjs` 24/24 通过；`account-command-gateway` 等定向回归 183/183 通过。
- `npm run precheck`、`npm run check` 通过。
