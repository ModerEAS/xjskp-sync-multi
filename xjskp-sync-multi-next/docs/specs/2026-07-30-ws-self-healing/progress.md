# Progress

## 2026-07-30

当前 Task：T4 回归验证与文档收口，已完成。

已完成：

- 读取项目和子目录 `AGENTS.md`。
- 核对压缩包运行证据和当前源码实现。
- 确认当前工作区存在大量用户未提交改动，本任务将在现状上做最小补丁。
- 冻结 WebSocket 自愈、看门狗和期望运行状态规格。
- 为 `GameWs.request()` 增加 socket 状态校验、默认 20 秒请求超时和 pending 定时器清理。
- 等待期状态刷新遇到 WebSocket/会话/用户停止/经验保护错误时不再吞掉。
- WebSocket 会话重开改为最多五次、`0/2/5/10/30` 秒退避并带默认抖动。
- 完成 T1 失败测试、实现和定向回归。
- worker 将成功的结构化步骤转为 `automationProgress` 消息。
- 管理器持久化 `lastProgressAt/lastProgressStep/lastProgressCycle`。
- 新增默认每 30 秒检查、180 秒无进展判定的循环任务看门狗；一次性任务不参与判定。
- 完成 T2 失败测试、实现和全量进程管理器回归。
- 以无敏感信息的独立 JSON 持久化循环账号期望运行状态。
- worker 将网络、会话、经验保护等结构化退出分类上报给管理器。
- 网络/卡死按 `2/5/15/30/60` 秒起始退避自动恢复，长期失败最长 5 分钟重试。
- 人工停止、会话失效、经验保护及非临时配置错误取消恢复；控制端正常关闭保留恢复意图。
- 控制端启动时重新从 `profileStore` 加载最新资料并恢复期望运行账号。
- 恢复仍通过现有单账号锁和最大并发准入。
- 绿色包覆盖更新时保留 `runtime/system/desired-runs`，避免打包清掉恢复意图。
- `npm run check` 已纳入两个新增运行时模块。
- 完成完整语法检查、694 项测试和差异检查。
- 生成独立绿色测试包 `release/xjskp-sync-multi-next-ws-self-healing-test-20260730-1020`。
- 使用包内 Node.js 完成新增模块及服务脚本语法检查。
- 在独立端口 43840 完成控制端启动/运行状态/停止冒烟，测试包未自动启动账号。
- 验证测试包关闭后原 43722 控制端仍保持 1 个账号运行，未影响现有任务。
- 用户停止 43722 中的账号循环后，在 43840 独立测试包中启动同一账号完成真实会话基线。
- 通过仅存在于测试包副本的 `close-once` 故障注入关闭当前 WebSocket；同一 worker 完成 `wsReconnectStart`、`gsReconnectLogin` 和 `cycleRefreshAfterReconnect` 后继续上报进度。
- 通过测试包 `block` 故障注入保持 WebSocket 持续不可用；客户端五次重连耗尽后准确分类为 `network/ws-timeout`，管理器保持运行意图并进入退避重启。
- 持续故障期间观察到至少四次管理器恢复尝试；解除故障后新 worker 自动进入 `ready/running` 并完成第 1 轮循环。
- 对测试包执行人工停止，确认退出为 `operator/user-stopped`；等待 8 秒后保持停止且无恢复任务。
- 关闭 43840 测试服务并确认端口释放。
- 重载正式 43722 服务到当前已验证源码，恢复冯安雁账号循环；新 worker 已完成第 1 轮并进入等待期。
- 确认正式源码不包含 `XJSKP_TEST_WS_FAULT_FILE` 测试钩子。

已修改文件：

- `docs/specs/2026-07-30-ws-self-healing/spec.md`
- `docs/specs/2026-07-30-ws-self-healing/tasks.md`
- `docs/specs/2026-07-30-ws-self-healing/acceptance.md`
- `docs/specs/2026-07-30-ws-self-healing/progress.md`
- `docs/specs/2026-07-30-ws-self-healing/notes.md`
- `work/inspect-garden-dryrun.mjs`
- `work/inspect-garden-cycle.test.mjs`
- `work/system/automation-progress.mjs`
- `work/system/automation-recovery.mjs`
- `work/system/automation-worker.mjs`
- `work/system/process-manager.mjs`
- `work/system/server.mjs`
- `work/system-process-manager.test.mjs`
- `work/system/package-green.mjs`
- `work/system-package-plan.test.mjs`
- `package.json`

已运行命令：

- `node --check work/inspect-garden-dryrun.mjs`
- `node --check work/inspect-garden-cycle.test.mjs`
- `node --test --test-name-pattern "...T1 定向用例..." work/inspect-garden-cycle.test.mjs`
- `node --check work/system/automation-progress.mjs`
- `node --check work/system/automation-worker.mjs`
- `node --check work/system/process-manager.mjs`
- `node --test --test-name-pattern "...T2 定向用例..." work/system-process-manager.test.mjs`
- `node --test work/system-process-manager.test.mjs`
- `node --check work/system/automation-recovery.mjs`
- `node --check work/system/server.mjs`
- `node --test --test-name-pattern "...T3 定向用例..." work/system-process-manager.test.mjs`
- `node --test work/system-server.test.mjs`
- `node --test work/system-package-plan.test.mjs`
- `npm run check`
- `npm test`
- `git diff --check -- ...`
- `work/package-system.ps1 -OutputDir release/xjskp-sync-multi-next-ws-self-healing-test-20260730-1020`
- 测试包 `bin/node/node.exe --check ...`
- 测试包服务端口 43840 启动、`/api/health`、`/api/runtime` 与停止脚本验证
- 测试包真实账号 `close-once` / `block` WebSocket 故障注入及恢复状态轮询
- 测试包 `/api/profiles/<profileId>/stop` 与恢复周期后保持停止验证
- 正式 43722 服务停止、重载、账号启动与 `/api/runtime` 验证

测试结果：

- T1 核心定向用例 8/8 通过。
- T1 非连接类错误继续运行及网络错误分类用例 2/2 通过。
- T2 定向用例 3/3 通过。
- 进程管理器测试 46/46 通过。
- T3 定向用例 6/6 通过。
- 扩展后的进程管理器测试 52/52 通过。
- 系统服务测试 23/23 通过。
- 绿色包计划测试 5/5 通过。
- `npm run check` 通过。
- 完整测试 694/694 通过，0 失败、0 跳过。
- 目标差异 `git diff --check` 通过；仅出现仓库现有 CRLF 转换提示。
- 测试包启动根目录正确，`runningCount=0`、`desiredRuns=0`。
- 测试包停止后端口 43840 已关闭，原 43722 实例仍为 `runningCount=1`。
- 短时 WebSocket 关闭后同一 worker 自动重连成功，并继续产生业务进度。
- 长时 WebSocket 不可用时客户端重连耗尽，退出准确分类为 `network/ws-timeout`。
- 管理器保持 `desiredState=running`，连续安排退避恢复；解除故障后自动恢复并完成循环。
- 用户停止后 8 秒内未被重新拉起，`recoveryPending=false`。
- 最终 43840 已关闭；正式 43722 使用新服务进程，冯安雁账号为 `ready/running`，恢复次数为 0。

当前结论：

- 全部实现、自动验收、独立测试包真实会话故障验收和正式服务重载均已完成；03:00 同类连接故障具备请求超时、会话重连、卡死看门狗和进程级恢复四层保护。

下一步：

- 持续观察正式 43722 的进度时间与恢复状态；若游戏网关再次真实中断，应能直接从运行记录确认客户端重连或管理器退避恢复。
