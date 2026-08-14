# 账号凭据重置与 runtime 一致清理任务拆分

Status: Frozen

> 本需求已于 2026-08-10 冻结。依赖 server singleton guard 的接口先稳定；按 T1 → T5 顺序实施。

## T1 固化语义与 artifact inventory

- 自动扫描源码中的 profileId/runtime path，建立 inventory 测试和受控 registry；全量 target 取所有 artifact store 的 canonical ID 并集，不只读取 accounts。
- 固化当前脚本删除整个 profile、遗留 runtime/desired/active/last-exit/status/log 的失败证据。
- 固化在线 `/reset` 对 active/recovering profile 未 fail closed 的失败场景。
- 固化只有 runtime artifacts、没有 account record 的孤儿 target，以及 canonical alias collision/legacy owner 无法归属的零写入失败场景。
- 所有 fixture 使用隔离 runtimeDir 和假凭据，不读取真实账号。

## T2 建立 reset plan/journal 纯 service

- 实现 canonical target union、collision/ambiguous-owner fail-closed、`profilePresent` plan、operation journal、幂等 step、resume 与 postcondition verify。
- 实现 profile credential atomic reset，断言 settings/epoch/revisions 的字段存在性和值完全不变，覆盖尚无 epoch/revision 的 legacy profile。
- 实现 desired stopped、runtime settings/active/last-exit cleanup，以及 status/log archive。
- 故障注入覆盖每一步崩溃/失败与恢复，不把 secrets 写入 journal/log。

## T3 接入在线单账号 reset

- route 进入 canonical profile Q。
- active/recovery/desired 非 quiescent 时返回 409/零写入。
- reset-in-progress 阻止 start/recovery；成功/503 schema 固定。
- UI 明确提示先 stop，再确认 reset；不改变其他账号。

## T4 重写离线批量脚本与 maintenance guard

- 新增 Node reset CLI 复用 T2 service，并取得 singleton maintenance guard。
- PowerShell 只负责可见交互、显式确认、调用 CLI 和显示 resume 指令。
- CLI 展示有 profile 与孤儿 target 的分组影响摘要；孤儿只做 control cleanup/archive，不创建 profile 或 epoch。
- server/worker/未解析 active state 存在时 fail closed，不自动强杀。
- 保留正式 `.cmd → .ps1 → Node` 链路。

## T5 绿色包、回归与发布门槛验收

- `package-green.mjs` preserve `runtime/system/account-reset` journal/archive。
- focused tests、PowerShell parser、`npm run check`、`npm test`、`git diff --check` 通过。
- 隔离 fixture 验收 online 单账号、offline 多账号、取消、重复、崩溃 resume、package upgrade preserve。
- 更新本目录 progress/notes；通过后才解除 settings concurrency 的 account-reset 发布门槛。
