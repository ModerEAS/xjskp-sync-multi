# 账号凭据重置与 runtime 一致清理审计备注

Status: Frozen
Document Type: Evidence Notes
Date: 2026-08-10

## 实施证据（2026-08-10）

- `work/system/account-runtime-artifacts.mjs`：7 类受控 registry，以 accounts/settings/desired/active/last-exit/status/logs 的 union 建立 target；alias collision、损坏或无主 legacy record 在写前 fail closed。
- `work/system/account-reset-service.mjs`：同一在线/离线路径使用 plan/journal/execute/resume/verify；步骤为 desired stopped、control cleanup、status/log archive、credential reset、verify。
- `work/system/account-reset-cli.mjs`：确认后取得与 server 同源 named-pipe guard，复查 server discovery、相关 Windows 进程和 active artifacts；计划变化、server/worker 存在均零写入退出。
- `work/reset-system-accounts.ps1`：已移除 accounts 直接删除，只解析参数并前台调用 Node CLI；`重置账号凭据.cmd` 继续传递参数。
- `work/system/server.mjs`：在线 reset 进入 canonical profile Q，检查 runner 与持久化 artifacts；incomplete journal 屏障覆盖 settings/start/recovery profile loader。
- `work/system/package-green.mjs`：preserve account-reset operations/archive，绿色包说明固定为保留账号卡与设置。
- 隔离测试证明：每个 journal step 注入崩溃后均可 resume；journal 不含 fixture secrets；legacy 字段 presence、重复 reset、孤儿 quarantine、在线/离线 fail-closed 和 package upgrade 均通过。
- 后续已完成正式目录与绿色包的用户可见 `.cmd → .ps1 → Node` E2E，覆盖取消零写入、确认、resume 和 server-running 拒绝。
- 风险复审新增无 pause 自动化契约，并修复根级包装器吞掉 release 子脚本失败码；物理正式目录已验证 reset 拒绝返回 1、stop 返回 0。

## T1 实施前源码证据

- `work/reset-system-accounts.ps1:1-13`
  - 只定位 `runtime/accounts` 并强制删除全部 JSON；没有 server/worker 检查、确认、journal 或 runtime cleanup。
- `work/system/profile-store.mjs:204-214`
  - `resetCredentials` 清 secrets/validation/server 字段并保留 profile/settings，是现有在线语义基线。
- `work/system/server.mjs:367-373`
  - 在线 reset 直接调用 store，没有 profile Q、active/recovery guard 或 artifact cleanup。
- `work/system/runtime-settings-store.mjs:12-40`
  - 每 profile 派生 settings 位于 `runtime/settings/<profileId>.json`。
- `work/system/automation-recovery.mjs:31-127`
  - desired-run 位于 `runtime/system/desired-runs`，running intent 可触发恢复。
- `work/system/runtime-lock.mjs:4-9,31-52,106-199`
  - active-task(s) 与 last-task-exit(s) 都包含 legacy 单文件和 per-profile 目录。
- `work/system/process-manager.mjs:535-560`
  - 每 profile 使用 `runtime/status/<id>`、`runtime/logs/<id>` 和 runtime settings；status 内含 stop/order markers。
- `work/system/package-green.mjs:73-79,216-235`
  - 绿色包当前保留 accounts/status/logs/settings/desired-runs，不保留未来 account-reset journal/archive。

## 关键判断

- 直接删除 account file 会把 credential reset 变成 profile recreation，并破坏已冻结的 settings epoch/revision 语义。
- 当前 legacy profile 可能尚无 epoch/revision 字段；credentials reset 只能保持字段 presence/value，不负责提前执行 settings schema 迁移。
- 只清 secrets 也不足：desired running、active/recovery 记录和旧状态仍可使账号继续运行或在重新导入后展示错误结论。
- 删除 active-task JSON 不能停止真实进程；必须先用 singleton/进程证据证明 quiescent。
- status/log 不是启动权威，但继续留在当前 profile 路径会污染 UI；归档比永久删除更可恢复。
- 只从 accounts 枚举批量目标会漏掉恰好需要治理的孤儿 artifacts；`all` 必须使用所有 artifact store 的 canonical ID 并集，并在 alias/owner 不唯一时零写入 fail closed。
- 孤儿 target 没有权威 profile：允许在 maintenance guard 下阻断恢复并清理/归档控制状态，但不得凭 artifact 反向创建 profile、settings epoch 或 revision。
- 跨文件 bulk reset 无法成为单一物理原子事务，因此需要无秘密 journal 和幂等 resume。

## 冻结记录

- 2026-08-10 用户确认把脚本修正为 credentials-only；如果未来需要“删除所有账号”，应另建带强确认和完整 purge 语义的需求。
- 同时确认运行中必须先 stop、status/log 默认归档、未完成 journal 阻止 start/recovery。

## T1 失败证据与 inventory 基线

- `account-runtime-artifacts.mjs` 建立 7 类受控 registry，并由源码 evidence pattern 测试防止路径新增后静默漏清。
- `all` inventory 从全部 store 取 canonical ID 并集；测试确认没有 account record 的 settings/desired/active/last-exit/status/log target 仍被发现。
- `Main` 与 `main` 跨 store alias 被标记 collision；损坏的 legacy `active-task.json` 返回 `ACCOUNT_RUNTIME_ARTIFACT_UNOWNED`，整体 `writable:false`。
- `node --test work/system-account-reset-runtime-cleanup.test.mjs` 首次有效运行：3 passed / 2 failed。失败项分别是 PowerShell 未委托 Node CLI，以及 active profile 在线 reset 实际返回 200 而不是 409。
