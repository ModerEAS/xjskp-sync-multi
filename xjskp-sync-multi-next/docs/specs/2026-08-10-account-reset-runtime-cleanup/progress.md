# 账号凭据重置与 runtime 一致清理进度

Status: Frozen
Stage: Accepted

## 2026-08-10 立项

- 已从 profile settings concurrency 风险中拆为独立正式发布前置。
- 已确认当前 PowerShell 脚本只删除 `runtime/accounts/*.json`，实际语义与“重置凭据”名称不一致。
- 已确认 UI reset 只清 profile credentials，不处理 active/recovery/runtime artifacts。
- 已完成当前 artifact 基线盘点：accounts、settings、desired-runs、active-task(s)、last-task-exit(s)、status、logs。
- Draft 推荐保留 profile/settings/epoch/revisions，清凭据并 fail closed 停止恢复；status/log 归档。
- 已补齐离线 `all` 范围：从全部 artifact store 取 canonical ID 并集，覆盖没有 account record 的孤儿 target；孤儿不创建 profile/epoch。
- 已补齐 alias collision 与 legacy owner 无法归属的零写入 fail-closed 规则。
- 用户已于 2026-08-10 确认 credentials-only、显式 stop、status/log 归档和 incomplete journal 屏障四项冻结决策。
- server singleton guard 接口及自动验收已稳定；其可见绿色包 E2E 后续已完成，见对应独立规格进度。
- T1 新增受控 `account-runtime-artifacts` registry 和只读 union inventory，覆盖 accounts/settings/desired/active/last-exit/status/logs、artifact-only 孤儿、canonical alias collision 与无主 legacy fail-closed。
- T1 隔离回归首次运行 3 passed / 2 failed：inventory 三项通过；离线脚本仍直接删除 accounts、在线 reset 对 active profile 返回 200 两项按预期失败。
- T1 fixture 只使用临时 runtime 与假凭据；未读取真实账号、未调用游戏接口。

## 2026-08-10 实施与自动验收

- T2 新增统一 `account-reset-service`：canonical union plan、operation journal、逐步原子 checkpoint、status/log archive、postcondition verify 与幂等 resume。
- credentials reset 保留 profile identity/settings 以及 epoch/revision 字段的 presence + value；legacy 缺字段保持缺失，重复 reset 不产生新版本。
- profile target 始终写 authoritative desired stopped；孤儿 desired 缺少可信 epoch 时进入 operation quarantine，不创建 profile/epoch。
- T3 在线 route 进入 profile Q；runner active、recovery/desired running 或持久化 active-task 未收敛时返回 409/零写入。incomplete journal 阻止 settings read、start，并通过同一 profile loader 阻止 recovery。
- T4 新增 Node reset CLI；PowerShell 只以前台方式转交。CLI 显示 canonical 全量计划、要求明确确认、取得 server 同源 singleton guard、复查 v1/v2 owner、相关 worker 与 active artifacts，执行后全量 verify。
- 确认后的 inventory 若变化则 `ACCOUNT_RESET_PLAN_CHANGED` 零写入退出；非交互缺少 `--confirm=RESET-CREDENTIALS` 时拒绝执行。
- Windows 真实 `Get-CimInstance` 进程预检首次验收发现命令拼接错误，修正后回归通过；不是仅靠源码正则判定。
- T5 已把 `runtime/system/account-reset` 加入绿色包 preserve，并修正 README 的 credentials-only 语义。
- 自动验收覆盖 online stopped/active/desired-running/404、offline 取消/非交互/多账号/孤儿/worker、每个 journal step 崩溃 resume、重复 reset、legacy 字段、package upgrade preserve。
- `npm run check`、全量 `npm test`、PowerShell parser 与 focused tests 均通过；fixture 仅使用临时 runtime 和假凭据，未启动真实账号、未调用游戏接口。
- 后续已在用户可见独立控制台完成正式和绿色包 `.cmd → .ps1 → Node` 链路；详见下节。

## 2026-08-10 两个现有账号隔离验收

- 从真实 runtime 只读复制账号 2088412652822060、2088802400753333 的 profile/settings/status/log 到隔离绿色包；没有复制 desired running/active-task，没有启动账号自动化或调用游戏接口。
- 绿色包显式确认 reset：operation completed，2 个 target 各 6 步完成，profile/settings 保留，secrets/validation 清空，desired stopped，status/log 归档。
- 物理正式目录结构首次暴露根级 `重置账号凭据.cmd` 把发布包文件名写成 `??????.cmd`；已改为代码页无关的 `%~nx0` 自引用，并增加失败回归。修复后正式中文入口确认、取消、resume 和 server-running 拒绝均通过。
- 中文正式入口可见取消显示 2 个目标与明确确认提示；输入 `CANCEL` 后 runtime 全文件哈希 0 新增、0 删除、0 变化。
- 非敏感 incomplete journal 从 verify 前恢复为 completed，lastError 清空、两个 target 均为 6 步；运行中 server 场景未创建 reset operation 且原 instanceId 保持健康。
- 测试结束后，绿色/正式临时副本的 secrets 容器均为空且 validation 已清空；真实账号仍各保留 4 个 secrets 字段和 validation，真实 v1 server/desired/active 状态未改变。

## 2026-08-10 风险复审补强

- 为可见 CMD 增加显式 `XJSKP_NO_PAUSE=1` 自动化模式，默认双击 pause 不变；解决自动化 `/c` 在 pause 处出现 `0xC000013A` 的问题。
- 真实复测进一步发现根级包装器会因括号内 `%ERRORLEVEL%` 提前展开而吞掉 release 子脚本失败码；已修正全部 6 个同模式根入口，并用临时子脚本逐一断言退出码 7 原样传回。
- 修正后的物理正式目录复测：server-running reset 返回 1、没有新增 operation、server 继续健康；stop 返回 0 并完成 owner/lock 清理。

## 下一步

1. 本规格已 Accepted，`profile-settings-concurrency-hardening` 的 account-reset 前置门槛已解除。
2. 并发规格仍须从 T1 开始实施；门槛解除不代表 settings protocol v2 已完成或可立即发布。
