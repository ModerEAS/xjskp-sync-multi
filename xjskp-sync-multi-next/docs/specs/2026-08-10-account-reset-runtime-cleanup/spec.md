# 账号凭据重置与 runtime 一致清理规格

Status: Frozen
Date: 2026-08-10
Frozen: 2026-08-10（用户确认）

> 本需求是 `2026-08-09-profile-settings-concurrency-hardening` 的正式发布前置，并依赖 `2026-08-10-server-singleton-lock` 提供的共享 maintenance guard。本文把“重置账号凭据”与“彻底删除账号”明确分开。

## 背景与现状

- `work/reset-system-accounts.ps1` 名称、输出和绿色包 README 都描述为“重置账号凭据”，实际却直接删除 `runtime/accounts/*.json`，连同 label、settings、未来 settings epoch/revisions 一起删除。
- 脚本不检查 server/worker、没有进入 profile Q，也不处理 runtime settings、desired-run、active-task、last-task-exit、status 或 logs。
- UI 的 `POST /api/profiles/:id/reset` 调用 `profileStore.resetCredentials`，会保留 profile/settings，但不会要求 active/recovery 已停止，也不会清理派生控制状态。
- profile settings concurrency 已冻结：credential reset 必须保留同一 profile incarnation 的 settingsEpoch/settingsRevision/settingsKeyRevisions，不能把凭据重置伪装成账号删除重建。

## 已冻结语义

“重置账号凭据”的推荐含义固定为：

- 保留 profile id、label、createdAt、settings、settingsEpoch、settingsRevision、settingsKeyRevisions；
- 清空 secrets、lastValidatedAt、serverIdx/serverText 等需要重新验证的凭据状态；
- 禁止该 profile 继续运行或自动恢复；
- 清理/失效会影响启动判断与当前 UI 的 runtime 控制状态；
- status/log 进入可恢复归档，不作为新凭据周期的当前状态展示。

彻底删除 profile、settings 和历史数据属于另一个显式 `purge account` 需求，不复用本脚本名称，也不在本需求中暗中实现。

这里的“保留”是逐字段、逐表示不变：legacy profile 若尚未持久化 epoch/revision 字段，reset 不得顺手创建或迁移它们；schema 初始化仍只能由 profile settings concurrency 的既定 committed accessor/Q 流程完成。

## 已确认的账号级 artifacts

| 类别 | 当前路径/来源 | 重置策略 |
| --- | --- | --- |
| profile record | `runtime/accounts/<id>.json` | 原子清空凭据/验证字段，保留 profile/settings/epoch/revisions |
| runtime settings | `runtime/settings/<id>.json` | 删除派生 snapshot；后续由权威 profile 重建 |
| desired intent | `runtime/system/desired-runs/<encoded-id>.json` | 写为 stopped，reason=`credentials-reset`；有 profile 时使用其权威 epoch，不沿用不匹配的旧 epoch |
| active task | `runtime/system/active-tasks/<id>.json` 与 legacy `active-task.json` | 只有确认无对应活进程后才清除 |
| last exit | `runtime/system/last-task-exits/<id>.json` 与 legacy `last-task-exit.json` | 清除，避免旧 session/runtime 结论污染重新导入后的账号 |
| current status | `runtime/status/<id>/` | 移入本次 reset archive，不作为当前状态 |
| current logs | `runtime/logs/<id>/` | 移入本次 reset archive，保留审计能力 |
| stop/team-order markers | status 子目录中的 `team-order-stop.json`、team-orders 等 | 随 status 归档 |

- 实施 T1 必须继续扫描所有 `profileId` 索引的 runtime artifact；本表是当前源码基线，不是允许忽略未来新增目录的静态白名单。
- system-wide settings、game-version cache、server singleton discovery 不属于单账号 reset。

## 统一 reset service

在线 API 与离线批量脚本必须复用一个纯 Node reset service，禁止 PowerShell 自行拼接路径删除文件。service 至少提供：

```text
inventoryTargets(requestedProfileIds | "all")
plan(targets)
validateQuiescent(plan)
execute(plan, operationId)
resume(operationId)
verify(operationId)
```

- `"all"` 的 target inventory 必须取 accounts、runtime settings、desired-runs、active-task(s)、last-task-exit(s)、status 和 logs 中 profileId 的并集，不能只枚举 `runtime/accounts/*.json`；encoded/legacy 记录从受控内容与 registry 解析 owner，不靠猜测文件名。
- 所有 profileId 先 canonicalize，路径必须通过已有 root containment/safe filename helper；同一 canonical ID 出现多个 alias source 或无法唯一归属的 legacy record 时，在任何写入前 fail closed 并报告 `PROFILE_ID_CANONICAL_COLLISION`/专用 inventory error，不自动选择候选。
- target 记录 `profilePresent`。只有孤儿 artifacts、没有 account record 的 target 仍进入离线计划以阻断 desired/recovery、清理控制状态并归档 status/log，但不得创建 profile、settings epoch/revision 或伪造 credential reset；在线单账号 route 遇到账号不存在仍返回 404、零写入。
- 孤儿 target 的现存 desired record 若结构有效则写 stopped 并保留其中的 epoch；若缺少可验证 epoch 或结构损坏，必须在 maintenance guard 下移入 operation archive/quarantine 并确保 current desired path 不再可恢复，不能捏造 epoch。
- 计划阶段记录 artifacts 是否存在、预期动作和非敏感 settings/epoch/revision 摘要；不得把 secrets 写入 journal、日志或响应。
- reset 对同一 profile 幂等；重复执行不会生成新 settings epoch/revision，也不会恢复 desired running。
- profile credential commit 前后必须对 settings 及 epoch/revision 字段做 presence + value 深比较；字段原本缺失时，reset 后仍缺失。

## 在线单账号 reset

1. route 继续使用 `POST /api/profiles/:id/reset`，但进入 canonical profile Q。
2. reset 前检查 runner active、scheduled/running recovery、desiredState 和持久化 active-task：
   - 任一仍可能运行时返回 `409 PROFILE_RESET_REQUIRES_STOP`；不自动 stop、不修改 profile/artifacts；
   - UI 提示用户先执行现有 stop，并在 stop 完成后重新确认 reset。
3. quiescent 后在同一 Q 内执行单账号 reset plan；settings epoch/revisions 保持完全不变。
4. 成功返回 `resetState:"credentials-cleared"`、profile summary、归档 operationId 和 artifact actions；不返回旧凭据或秘密路径内容。
5. 中途失败返回 `503 PROFILE_RESET_INCOMPLETE`、operationId、已完成步骤摘要；profile 保持 disabled/quiescent，不允许 start/recovery，用户可安全重试 resume。

## 离线批量脚本

- `reset-system-accounts.ps1` 保持用户可见终端入口，但只负责解析参数、确认和调用 Node reset CLI。
- 脚本先检查 server singleton/相关 worker；若任何 server、worker 或未解析 active task 存在，fail closed 并要求用户运行 `stop-system` 后重试，不自动强杀。
- Node reset CLI 必须取得与 server 相同 runtimeDir guard 的 maintenance ownership；guard acquire 后再次检查进程和 active/recovery artifacts，防止 check/start 竞态。
- 默认交互式显示 profile 数量和影响摘要，要求输入明确确认词；取消时零写入。非交互调用必须显式传入确认参数，不因重定向 stdin 自动继续。
- 批量 reset 使用全部 artifact store 的 canonical target 并集，不删除 profile 文件；有 profile 的 target 执行 credential reset，孤儿 target 只执行明确展示的 control cleanup/archive。
- CLI 完成后执行全量 postcondition verify，任一 profile 未完成时非零退出并打印 operationId/resume 命令。

## crash-safe journal 与归档

- journal 路径固定为：

```text
runtime/system/account-reset/operations/<operationId>.json
```

- status/log 归档路径固定为：

```text
runtime/system/account-reset/archive/<operationId>/<profileId>/status/
runtime/system/account-reset/archive/<operationId>/<profileId>/logs/
```

- operation record 只保存版本、operationId、targets（含 canonical profileId、profilePresent、artifact action）、每步状态、时间和错误摘要，不保存 secrets 或 account JSON 内容。
- 每个步骤完成后原子更新 journal。推荐顺序：确认 quiescent → desired stopped → 清 active/recovery/last-exit/runtime settings → 归档 status/log → 原子 reset profile credentials → verify。
- 该顺序优先阻断未来恢复；进程崩溃后 `resume(operationId)` 从首个未完成步骤继续。
- 不备份包含 secrets 的原 profile 文件；credential reset 本身不可撤销。status/log 归档可恢复。
- `package-green.mjs` 必须把 `runtime/system/account-reset` 纳入 runtime preserve 规则，避免更新绿色包时丢失 journal/归档。

## 并发与启动屏障

- 在线 reset 使用 canonical profile Q；start/recovery/settings committed accessor 必须识别该 profile 的 reset-in-progress journal/内存屏障，未完成时返回/记录 `PROFILE_RESET_INCOMPLETE`，不得启动。
- 离线 reset 持有全 runtimeDir maintenance guard，server 无法同时启动。
- reset 不修改 settings 内容或 revision；删除 runtime settings 后，下一次合法 committed accessor 从 profile 向前重建。
- import 新凭据更新同一 profile 时保留 epoch；只有显式 purge 后重建才产生新 epoch。

## status/log 策略

- status 与 logs 默认归档而非永久删除，避免凭据 reset 顺手删除诊断证据。
- 原 `runtime/status/<id>`、`runtime/logs/<id>` 在成功 reset 后必须不存在，防止 UI 把旧运行结果当作新凭据周期的当前状态。
- UI 可在未来提供归档查看，但不在本需求中新增浏览页面；归档路径和 operationId 足够人工恢复。

## 非目标

- 不实现彻底 purge account。
- 不自动停止或强杀正在运行的账号；用户必须先 stop。
- 不修改 profile settings 业务值、epoch 或 revisions。
- 不删除 system-wide settings、game cache 或其他账号数据源。
- 不调用游戏接口，不验证真实凭据。

## 验收摘要

- [x] reset 保留 profile/settings/epoch/revisions，只清凭据与验证状态。
- [x] active/recovering profile fail closed，零写入。
- [x] offline reset 与 server 使用同一 guard，不存在 check/start 窗口。
- [x] desired 不再 running；有 profile 时 stopped record 使用权威 profile epoch，runtime settings/control artifacts 不残留，status/log 已归档。
- [x] 离线全量 inventory 覆盖 artifact-only 孤儿 target；清理时不创建 profile/epoch，canonical collision/无法归属记录在零写入状态下 fail closed。
- [x] crash 后可通过 operationId 幂等 resume。
- [x] 绿色包更新保留 journal/归档。

以上自动验收以及正式/绿色包的用户可见 `.cmd → .ps1 → Node` E2E 均已完成；实际证据与隔离边界见 `acceptance.md`、`progress.md`。

## 已冻结决策

- 接受“重置账号凭据”保留 profile/settings，而不是删除账号。
- 接受运行中/恢复中的账号必须先显式 stop，reset 不自动强杀。
- 接受 status/log 默认移入可恢复归档，credential secrets 不做备份。
- 接受未完成 reset 通过 journal 阻止 start/recovery，直到 resume/verify 完成。
