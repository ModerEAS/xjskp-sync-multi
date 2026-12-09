# 验收记录（2026-12-09 执行）

> 原则：已验证 / 未验证 / 失败 分开写，不把未验证的标通过。
> 执行环境：Windows，`bin\node\node.exe` v22.22.2；未 git add / 未 commit；未跑 once；未连账号。

## 1. 实际改动文件（与 spec §4.5 对照）

**修改现有文件 8 个**（与 spec 一致；测试文件后来按 AGENTS §7 拆分，见 §1.1）：

| # | 文件 | 内容 |
| --- | --- | --- |
| 1 | `work/automation-errors.mjs` | `runAtAutomationRequestBoundary` 改动作级边界：删掉请求中途 50ms 轮询 + 请求返回后的停止检查；保留请求前检查与硬停 signal 分支 |
| 2 | `work/system/process-manager-stop.mjs` | 软停/硬停/强杀三阶段 + `stopPhases` + 阶段日志 + 停止报告 |
| 3 | `work/system/process-manager-helpers.mjs` | `waitForDrain`（带在途延长）、停止报告 build/write/read |
| 4 | `work/system/process-manager.mjs` | `AUTO_GRACEFUL_STOP_MS` / `AUTO_GRACEFUL_STOP_HARD_MS` 参数、`stopPhaseLogger` 注入 |
| 5 | `work/system/server-lifecycle.mjs` | 退出收尾总上限 `AUTO_SHUTDOWN_DRAIN_TIMEOUT_MS`（默认 60s）+ 超时写 `last-stop.json` |
| 6 | `work/system/server.mjs` | `/api/runtime` 增加 `stop` 与 `inflightRecovery` 字段 |
| 7 | `work/system-process-manager.test.mjs` | 5 条既有停止用例按新时序/新消息字段微调；新增 3 条（软停正常退出、在途延长→硬停→强杀、关闭触发报告） |
| 8 | `work/system-server.test.mjs` | 新增 3 条（/api/runtime 证据字段、关闭先收尾、收尾超时写 timedOut） |

**新增代码文件 4 个**（spec 预估 3 个，多出的 1 个是把三阶段用例按 AGENTS §7 拆出去，见 §1.1）：

| # | 文件 | 内容 |
| --- | --- | --- |
| 9 | `work/automation-inflight.mjs` | 在途请求记录（只存接口名+参数指纹）、settle、clear、freshness、归档恢复、摘要 |
| 10 | `work/automation-errors.test.mjs` | 6 条：在途中不打断、下一动作前停、请求失败分类、硬停、正常返回、停止已存在不发请求 |
| 11 | `work/automation-inflight.test.mjs` | 10 条：路径约定、契约字段、不泄 token/参数、settle、滚动覆盖、坏文件容错、归档只报一次、新鲜度、恢复摘要 |
| 12 | `work/system-process-manager-stop-phases.test.mjs` | 6 条：waitForDrain 边界 3 条 + 软停正常退出、在途延长→硬停→强杀、关闭触发报告 |

### 1.1 为什么多拆了一个测试文件

`work/system-process-manager.test.mjs` 原有 509 行，加入三阶段用例后会到 740 行（AGENTS §7：测试文件建议 ≤400、超过 700 应拆分）。
所以把三阶段专项 3 条 + `waitForDrain` 边界 3 条移到新文件 `work/system-process-manager-stop-phases.test.mjs`。
额外好处：新文件**不 import 夹具/dryrun**，在别人拆分 dryrun 期间仍可独立跑（实测 6/6）。

**辅助交接文档 2 个**：`runtime/tmp/dryrun-patch/graceful-stop.md`、`runtime/tmp/pkg/graceful-stop.txt`。

**没有改**：`work/inspect-garden-dryrun.mjs`（走补丁）、`level-up-share-reward.mjs`/`video-reward.mjs`、`package.json`、`work/system/package-green.mjs`、`automation-stop.mjs`（停止标记文件契约保持原样）。

## 2. 自动验收（逐条，附原始数字）

| 验收项 | 期望 | 实测 | 证据 |
| --- | --- | --- | --- |
| 请求进行中写停止文件 | 请求不被打断、回包返回调用方、不触发 onStop | **通过** | `automation-errors.test.mjs` 第 1 条 |
| 停止已存在时再发请求 | 0 请求、抛 `user-stopped` | **通过** | 同上第 2 条 |
| 晚到停止 + 调用方记账 | 结果照常记入账本，下一动作才停 | **通过** | 同上第 3 条 |
| 请求失败分类 | 超时错误不被误判成用户停止 | **通过** | 同上第 4 条 |
| 硬停 signal | 仍能打断等待并触发 onStop（保底） | **通过** | 同上第 5 条 |
| 在途记录契约 | 发请求前落盘 `sent`、回包后 `settled`、滚动覆盖、正常删除、坏文件容错 | **通过** | `automation-inflight.test.mjs` 10 条 |
| 在途记录安全 | 文件里没有 token、没有参数原文（只有 sha256 指纹） | **通过** | 同上第 1、2 条断言原文 |
| 三阶段：软停正常退出 | 不等满基础期、不硬停、不强杀 | **通过** | `system-process-manager-stop-phases.test.mjs`「graceful stop exits inside the soft phase…」 |
| 三阶段：在途延长 → 硬停 → 强杀 | `stopPhases = [graceful(extended), hard, killed]`、只发一次中断、terminate 1 次 | **通过** | 同上「a fresh in-flight request extends…」 |
| 三阶段：持久化进程路径 | 标记→软停→强杀（无可发信号，跳过硬停期），阶段轨迹写入报告 | **通过** | `system-process-manager.test.mjs`「persisted stop writes the account marker…」（15 条用例中的 1 条） |
| waitForDrain 边界 | 基础期 0 立即返回、探针立即退出、在途消失即结束 | **通过** | `system-process-manager-stop-phases.test.mjs` 前 3 条 |
| 阶段组合因目标而异 | worker：`[graceful, hard, killed]`；进程/持久化任务：`[graceful, killed]` | **通过** | 三阶段专项 + 持久化用例；偏差原因见 notes §6.1-4 |
| 停止报告 | `runtime/system/last-stop.json`，trigger/forced/stopPhases/timedOut 齐全 | **通过** | 三阶段专项 3 条 + 主测试文件持久化用例 |
| 控制台关闭先收尾 | `close()` 先调用 `runner.shutdown()`（不调 stop） | **通过** | `system-server.test.mjs`「drains the automation runner before closing…」 |
| 关闭收尾超时 | 不挂死、写 `timedOut:true` + `pendingProfiles` | **通过** | 同上「records a timedOut stop report…」 |
| `/api/runtime` 暴露证据 | `stop` 与 `inflightRecovery` 字段可读 | **通过** | 同上「exposes the stop report and the inflight recovery summary」 |
| `node --check` | 11 个改动文件全部通过 | **通过** | 逐文件执行，无输出即通过 |
| `_missing2.mjs`（lead 要求） | 新模块没有「引用了不存在名字」的问题 | **通过（我的新模块 0 命中）** | 脚本输出：`checked 9 new modules; files with suspicious refs: 6`，6 个全部是其它代理的未跟踪新模块（`automation-session-ws.mjs` 等），`automation-inflight.mjs` 未命中 |
| `runtime-artifact-baseline.test.mjs`（lead 要求 4/4） | 4/4 | **通过** | `# tests 4 / # pass 4 / # fail 0` |

### 2.1 测试命令原始输出（关键几次）

```text
bin\node\node.exe --test work/automation-errors.test.mjs
  # tests 6  # pass 6  # fail 0

bin\node\node.exe --test work/automation-inflight.test.mjs
  # tests 10 # pass 10 # fail 0

bin\node\node.exe --test work/system-process-manager-stop-phases.test.mjs
  # tests 6  # pass 6  # fail 0   （duration_ms 6081）

bin\node\node.exe --test work/system-process-manager.test.mjs
  # tests 15 # pass 15 # fail 0   （拆分前含 3 条阶段用例时是 18/18；拆分后这 3 条在专项文件里）

bin\node\node.exe --test work/system-server.test.mjs
  # tests 15 # pass 15 # fail 0   （duration_ms 1590）

bin\node\node.exe --test work/runtime-artifact-baseline.test.mjs
  # tests 4  # pass 4  # fail 0

bin\node\node.exe --test work/automation-stop.test.mjs
  # tests 7  # pass 7  # fail 0   （停止标记文件契约未变）

# 最终联合回归（9 个 system-process-manager*.test.mjs + 3 个 automation-stop*.test.mjs
#                + automation-errors/inflight + system-server + runtime-artifact-baseline）：
# tests 143  # pass 143  # fail 0
```

### 2.2 回归过程中的插曲（如实记录，最终已全绿）

第一次批量回归时，8 个文件起不来，原因是**另一个代理正在拆分「经验保护线」**，
`inspect-garden-dryrun.mjs` 处于半成品状态：

```text
SyntaxError: The requested module './automation-experience-guard-line.mjs'
does not provide an export named 'createAutomationExperienceLevelGuard'
```

之后又短暂出现 `ReferenceError: buildExperienceSettlementAudit is not defined`
（`work/automation-experience-guard-ws.mjs`，同属他人未完成的新模块）。

对方把模块补好后，**最终联合回归 143/143 全绿**（见上）。所以这不是本改动的失败，
但如实记录：过程中的失败确实发生过，靠的是他人的修复而不是我的改动。

## 3. 人工验收（未执行）

需要 9905 测试号 + lead 安排，本任务按铁律**未连账号、未发任何游戏请求**：

1. **点停止时正好在领奖励**：日志里该请求应有回包 → 之后才出现 `stopPhase graceful` → 状态文档写入「用户停止」→ 无重复请求；
2. **请求卡住时点停止**：约 30 秒内停住，日志有 `graceful(extended)` → `hard` → `killed` 三段；
3. **强杀后重启**：状态/日志出现 `inflightRecovered`（含 iface、ageMs），且**没有**任何自动补发；
4. **界面**：「正在收尾」提示本轮未做（见 notes §5），本轮只能通过日志与 `/api/runtime` 数据观察。

## 4. 结论

- spec §5「自动」条目：**除「dryrun 接线后的真实链路」外全部通过**——联合回归 143/143、四项门禁（node --check / _missing2 / baseline 4/4 / 停止契约 7/7）通过。
- **未验证的一项**：在途记录要在真实自动化进程里「发请求前落盘、启动时 inflightRecovered」，
  依赖 `runtime/tmp/dryrun-patch/graceful-stop.md` 被 integrator 应用；本任务不能改 dryrun 源文件，
  所以这一条状态记为**未验证（等补丁应用）**。
- 人工验收（9905 实机三条）全部未执行，需 lead 安排。
