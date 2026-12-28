# 七日登录受信时间离线重算核查（第81轮）

- 关联：`tree=tree-4d8edd577e4b1db5` / `tasks=sign-seven-trusted-time-offline-recheck-r81`；共享任务 `task-228`（rev130）。
- 已读手册：`docs/guides/workflow.md`、`docs/guides/automation.md`、`docs/guides/safety.md`、`docs/guides/code-gates.md`。
- 写入范围：只新增本文件；不改旧报告、业务代码、测试、设置或运行状态。
- **结论：不能离线重算。上轮没有保存原始只读快照，只保存了白名单摘要；本轮不登录、不发请求、不改代码，不重新制造快照。**

## 1. 授权与边界

本轮仅做本地只读检查。没有向游戏、平台或其他网络端点发请求，没有登录，没有调用 `sign_seven`，没有领取或普通签到写入，没有启停 worker/控制台/主号，也没有修改业务代码或设置。

目标本来是以现有 `buildSignScanReport(syncValue, { timeAuthority, nowMs })` 参数契约，用上轮原始 `syncValue`（包含签到账本 `lTime_seven`）和针对当前时刻、可证明同一测试号的时间权威在本地重新计算。离线重算的前置条件是两份原始材料同时存在。

## 2. 本地只读核查结果

### 2.1 上轮留下的只有派生白名单，没有原始数据

- 上一轮实际落盘的是 [trusted-time-result.md](trusted-time-result.md) 与旧报告；内容只有白名单字段、计数、`timeCheck`、判别、结果说明和脚本原文，没有原始登录回包、原始 `syncValue`、原始 `lazySync` 回包或原始 `lTime_seven`。
- 上轮一次性脚本确实在子进程内捕获过原始回包变量，但只用于当场计算白名单；脚本没有把原始回包写到文件或环境，所有原始控制台输出被抑制，最终只输出一行白名单 JSON。该一次性 Node 进程退出后，内存中的原始值已经消失，无法从 PTC 文本或落盘摘要恢复。
- 按上一轮结果文档首次写入时间取窗口（前 60 秒至后 45 分钟），只读枚举 `runtime` 新落盘文件共 10 个，均不含 `recordIdxOfSeven`、`signedSevenToday`、`lTime_seven`、`$timeAuthority` 或 `signOnlyScan` 任一字样；其名称均为运行状态/其他任务日志类，不是本轮保存的原始快照。工作区内其他 `r78` 名称的临时工件早于本任务结果文档，属于别的任务，不当作本轮快照。
- 上轮白名单只保留了派生字段：`recordIdxOfSeven=2`、`signedSevenToday=null`、`candidateCount=0` 等；其中 `signedSevenToday` 当时因无受信时间本就没有求值，白名单不含也不允许还原 `lTime_seven` 原值。不能从这几个派生标量反推出未保存的原始快照。

### 2.2 当前 garden-status 有新时间权威，但不等于旧原始快照

读取测试号当前 `runtime/status/.../garden-status.json` 可见 `timeAuthority.trusted=true`，样本来源为 `server-heartbeat-corrected`，说明重启后的运行状态确实已经产生受信时间样本。但该文档：

- 是当前 `loop-refresh` 运行过程的派生状态，读取时刚更新，不是上一轮只读登录/subsequent `gs.usr.lazySync` 的原始响应；
- 不含 `lTime_seven`、`recordIdxOfSeven`、`signedSevenToday` 或原始 `syncValue` 账本（仅有普通签到相关模块健康/调度记录等其他字段）；
- 其时间权威是当前时刻的样本，无法反向证明上轮旧结果，也不能拿来给不存在的旧账本配对。将当前可信时间与上轮白名单中的 `recordIdxOfSeven=2` 拼在一起，不是 `buildSignScanReport` 的原始输入契约，也不是可复核的重算。

因此没有执行本地重算：缺少必需的 `syncValue` 原始账本。时间样本是否过久、是否同一测试号、日期跨度是否过大等判断无需进行；即便当前状态时间可信，也不能消除“原始快照未保存”的前置缺口。

### 2.3 本轮白名单结论

| 项目 | 结果 |
| --- | --- |
| `recomputed` | `false`（未执行重算） |
| `signedSevenToday` | 仍为未知（上轮记录的 `null`，无新值） |
| `recordIdxOfSeven` | 仅上轮白名单历史值 `2`，本轮未重新验证 |
| `candidateCount` | 未生成、不可判定；上轮 `0` 不是本轮重算结果，不得当成新的 `1` |
| 今日七日是否已领的置信度 | 无（证据缺口，不偏向真/假） |
| “缺少原始快照、无法离线重算”结论的置信度 | 高：上轮仅落白名单，原始值只在进程内存；本轮只读核查未找到可归属的原始快照 |

**候选中止：本轮没有产生合格候选，不调用 `sign_seven`，也不把上轮白名单中的进度值当作当前可领或收益。** 后续若需判定，必须由授权流程先确认如何保存、归属和校验原始只读同步并使用满足 `timeAuthority/nowMs` 契约的新鲜时间；这已经超出本轮“不登录、不发请求、只用旧原始快照”的授权，本轮不做。

## 3. 风险与后续边界

- 未知仍是未知，不能因为当前 garden-status 有 `timeAuthority.trusted=true` 就把 `signedSevenToday` 强行设为 `false` 或 `true`。
- 当前运行中的状态与上一轮离线快照是不同时间点；普通签到等字段随时间变化，不应混入本轮七日判断。
- 本轮未做任何实机验证、代码修改或测试断言；交付物只是这份离线核查记录。
