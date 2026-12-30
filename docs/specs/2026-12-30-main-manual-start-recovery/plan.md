已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/safety.md、docs/guides/code-gates.md（开工前完整读取）。

# 主号手动启动恢复：调查方案（2026-12-30）

## 目标与判断标准

- 主号扫码重新登录并真实写回完整有效凭据后，旧的会话过期退出记录不再阻止同账号的手动启动；不改自动恢复、不自动启动账号、不放宽任何鉴权或其他凭据/服务器检查。
- 判断标准：同一 profile 的旧 `session-expired` 在内存视图与持久退出记录中同时消失；失败、取消、写别人或写回的档案仍不完整时记录保持；手动启动成功请求应覆盖 blocked 的期望运行状态。

## 已核实的代码事实

- `work/system/server-profile-service.mjs` 的 `applyCapturedAlipayCredentials` 在 `profileStore.importProfile` 成功后只重新读取投影，没有清理该 profile 的旧退出记录。
- `runProfileAutomation` 先调用 `assertRunnableSession`；后者读取 `runner.runtime()` 的 `lastTaskExits[profileId]` 或同 profile 的 `lastExit`，`reason === "session-expired"` 时返回 422 `SESSION_EXPIRED`。这发生在循环启动协调之前。
- `runner.runtime()` 由 `work/system/process-manager-startup.mjs` 组装：磁盘 `readLastTaskExits(runtimeDir)` 与内存 `recentExits` 合并，`recentExits` 覆盖磁盘同名项。
- `work/system/process-manager.mjs` 的 `spawnAutomation` 会在真正启动前 `recentExits.delete(profileId)` 并 `clearLastTaskExit(runtimeDir, profileId)`；但当前该清理发生在会话过期断言之后，无法帮助扫码后的首次手动启动。
- `clearLastTaskExit(runtimeDir, profileId)` 会删该 profile 的持久退出文件，并在全局 legacy 退出记录属于该 profile 时一并清理；不会删除其他 profile 的记录。
- `startManualLoop`/`beginManualLoop` 在启动前通过 `desiredRunStore.writeForProtocol` 写入 `desiredState: "running"`、`restartAttempt: 0`、`recoveryStatus: "starting"`，所以旧的 `blocked` 期望记录不是手动启动前门；启动确认后写 `running`。
- 已观察到主号在官方启动就绪后收到业务服务返回的会话过期，退出码 42、原因 `session-expired`；随后扫码会话未捕获或旧退出仍在，`profile.updatedAt` 仍旧。仅凭代码定位到写回后未清退出记录，不改写业务失效请求，也不尝试重放它。

## 决策：最小改动

1. 在 `createAutomationRunner` 增加显式窄接口 `confirmFreshLogin(profileId)`：只在调用方确认同一 profile 已成功写回完整新登录凭据后调用。
   - 先等待 `settlePendingExits()`，避免旧运行退出恰好尚在落盘。
   - 仅删除该 profile 的内存 `recentExits` 中 `reason === "session-expired"` 的项；仅当从磁盘读到的该 profile 退出记录（含 legacy 回退）也是 `session-expired` 时调用 `clearLastTaskExit(runtimeDir, profileId)`。不删其他原因、不删其他 profile。
   - 返回是否实际清除了至少一条旧记录；不自启循环、不改 `desiredRuns`。
2. `applyCapturedAlipayCredentials` 在 `runCanonical` 内、`importProfile` 与重新读取投影成功后，仅当投影 `hasCredentials === true` 且 `missingFields` 为空（完整凭据）时调用 `runner.confirmFreshLogin(profileId)`。写回部分凭据（即使接口返回成功并保留旧字段）不调用。失败、取消、扫码指向其他账号在到达这里之前就不会触发调用。
3. 复用 `clearLastTaskExit` 的持久清理和 `runtime()` 的即时合并语义，不新增缓存、不改 `assertRunnableSession` 的检查、不改自动恢复规则。

## 测试计划（先红后绿）

- `work/system-process-manager-recovery-flow.test.mjs`：真实 runner 单测。构造同 profile 的内存+持久 session-expired、另一 profile 的 session-expired 与另一原因退出，验证只清目标 session-expired、其他均保留；重复调用返回 false。
- `work/alipay-login.test.mjs`：真实 runner + 系统服务器端到端。完整扫码写回后旧记录从 runtime 视图与磁盘消失，手动 POST start 从 422 变为 200 并启动一次假 worker；扫码本身不自动启动；预置 blocked 的 desired 状态仍保留，直到手动启动覆盖为 running。另测部分凭据写回成功但 `missingFields` 非空时不会清旧记录且手动启动仍被旧阻塞拒绝。
- 相邻回归：profile/start coordination、server API runtime、process-manager lock/reconcile、privacy、check/typecheck、git diff --check。

## 实机预算与边界

- 本子任务不连接/启动/停止账号、不调用控制台端口、不跑 once/loop、不写 runtime/系统文件；不提交。仅运行本地 node:test（临时目录在系统临时区）与静态检查。
- 主号最终重新扫码、手动启动与今夜运行由父级在用户操作后执行，不在本次子任务范围。


## 追加发现与决策（2026-12-31 +08:00，按 lead 追加回报）

- 新证据：用户扫码后 `captured.json` 已有三项，但写回主号时 `applyCredentials` 抛 EPERM（Windows 瞬时占用导致 `fs.rename` 覆盖档案失败）；之后旧档案未损、无残留 tmp，经正式档案导入重试成功并已由父级通过正式手动启动运行到 ready。
- 决策：这是同一“扫码写回可靠完成”目标下的独立小故障，范围只在 `profileStore.writeJsonAtomic`。在 lead 明确要求评估并允许同任务处理的前提下实施最小重试：仅对 `EACCES`、`EBUSY`、`EPERM` 的覆盖 `rename`，复用同一 tmp，最多 4 次重试（0/25/100/250ms，总等待 375ms）；非这些错误立即抛；耗尽后抛最后一次原始错误，旧目标没有被成功替换就保持原样，`finally` 仍清掉 tmp。不放宽冲突校验、不改写入内容/队列/其他原子写模块。
- 回归：2 个新测试先红后绿；直接档案持久化测试 16/16，相邻 7 文件 94/94；门禁记录见 progress/acceptance。若评审认为应另立 spec，可把该单独小段拆到后续任务，不影响主修复。

## 待定与风险

- 新接口是 runner 上的显式确认，测试桩若成功走完整扫码写回必须提供；未走写回路径的旧桩无需改动。
- 清理失败会抛出，让扫码写回结果失败，避免出现“显示成功但不能手动启动”。实际凭据文件可能已先写入，属于罕见持久化半成功；不静默吞错。
- 若旧运行还活着并稍后产生新的 `session-expired`，那是新退出事件，本次确认不会也不应提前吞掉；本次仅清确认时已存在的旧记录。
- 未做实机验证（本子任务禁止启停/连接账号）；真实扫码与启动由父级完成。
