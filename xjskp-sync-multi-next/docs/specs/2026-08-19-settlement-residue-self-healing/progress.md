# 进度记录

Status: Implemented
Date: 2026-08-19

## 2026-08-19

### 定位

- 从日志确认 `experienceGuardActionSkip` 频繁触发，reason 全是 `experience-guard-settlement-unresolved`，剩余经验充足（非真保护）。
- 磁盘发现 `2088412652822060.json.settlement-pending.json` 残留（requestId exp-1-24，gs.usrLand.harvest）。
- 时间线还原：8/18 20:56 会话 `200609` cycle 64 中 `exp-64-1724`（finishOrder）后遭遇服务端"会话已过期"（type 90000）退出 → 残留产生 → 此后 `205915` 到 `231400` 所有会话启动即锁死 → 8/19 09:22 服务重启 → `092511` 恢复正常。
- 确认 `experience-guard-state.mjs` 已有过期清理逻辑（未提交），但依赖 `!hadPersistedState`（新实例首次读盘），同进程内无法自愈。

### 修复

- `readDisk` 移除 `!hadPersistedState`，每次读盘检查过期残留（保留 `!ownedSettlementRequestId` + `isStaleSettlementPending`）。

### 测试

- 新增失败优先测试：同进程 guard 已读盘后外部过期残留应清理。修复前 fail，修复后 pass。
- `experience-guard-state.test.mjs` 24/24；定向回归 183/183；precheck/check 通过。

### 结论

- 根因：收益请求被外部中断（会话过期/用户停止/WS 关闭）→ settlement-pending 残留 → unresolved 锁死收益动作。
- 修复后：同进程任何读盘发现过期残留即自动清理，账号自愈，无需重启或手动 rearm。
- 未重启服务/账号，真实运行自愈待下次账号启动观察。
