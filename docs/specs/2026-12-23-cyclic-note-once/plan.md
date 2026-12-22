# 花笺集芳测试号受控实机验证（2026-12-23）

Status: **未通过实机验证；阻断，默认关保持不变**
日期: 2026-12-23 01:14–01:36（Asia/Shanghai）
任务: 共享任务 task-16 / 树 tree-be4eeb3c4462956e
授权: 2026-12-21 长期授权；01:30 左右 lead 追加**仅 1 条 `gs.actCyclicNote.enter` 只读探测**的有限授权

> 脱敏说明：账号只用「测试号」「主号」。本文只写字段名、计数、布尔、接口名；不写账号编号、昵称、uid、token、cookie、本机绝对路径。原始探针脚本与结果只在 `runtime/tmp/daily-20261223/`。

## 0. 一页结论

| 问题 | 结果 |
| --- | --- |
| 今天能否推进到「实机验证通过并默认开启」？ | **不能**。未发起任何 `recvTaskRwd`，未观察到到账；保持 `autoHandleCyclicNote=false`，不改默认值、不改 `work/`。 |
| 第 0 轮默认关 once | 成功：`cyclicNoteSkip`，`reason=cyclic-note-automation-disabled`，`phase=2`，`timeTrusted=true`，`batchId=534`；`gs.actCyclicNote.*` **0 条**。 |
| 第 0 轮总请求数 | 同轮 requestQueue 快照：**周期内 128 条**（`cycleSentCount`），worker 累计 131 条（`totalSentCount`）；最新日志可证 `gs.actCyclicNote.*` 0 条。 |
| 自动间隔 | **不满足 ≥3 秒**：本轮实际 `requestQueue.minIntervalMs=0`；同轮 `lastRecords` 20 条中相邻最小间隔 32ms、最大 661ms，19/19 个间隔 <1 秒。 |
| 追加的 1 条手动 enter 只读探测 | 成功返回（无 errMsg，耗时 28ms）；`timeTrusted=true`、`batchId=534`、`phase=2`、`active=true`；但权威记录仍缺失：`snapshotError=missing-authoritative-task-record`、`taskSlots` 数 **0**、`canReceive===true` 数 **0**、`pendingReceiveActions` 数 0。 |
| 能否开 `autoHandleCyclicNote=true` | **不能**：没有取得 `canReceive≥1` 的权威槽位（得到的是 0 个槽位且记录缺失）；且自动请求间隔不满足 ≥3 秒。 |
| 测试号最终设置 | `autoHandleCyclicNote=false`（settingsRevision 17），`autoCompleteCyclicNoteHighestRewardTask=false`；主号未动。 |
| 控制台 | 127.0.0.1:43722，server pid 4492，全程同一进程未重启；结束时 `runningCount=0`、`activeTasks=0`、`active=null`。 |

## 1. 时间线与授权边界

1. 01:14 认领 task-16；只读查得控制台空闲、测试号与主号两份 profile。**测试号 `autoHandleCyclicNote` 起初是 true**（revision 16，`updatedAt=2026-12-21T10:54:51.784Z`，应为 12-21 遗留），不是本次改的。
2. 01:20 左右：在不重启、runtime 空闲（runningCount=0/activeTasks=0/active=null）时，**只把测试号** `autoHandleCyclicNote` 置 false：HTTP 200，`commitState=committed`、`applied=true`、revision 16→17；GET 复核 false。主号未做任何写操作。
3. 01:23:18–01:23:42：第 0 轮默认关 `POST /api/profiles/<测试号>/once`，25.9 秒，exitCode 0、reason=completed。
4. 01:27 左右向 lead 汇报两项阻断（canReceive 未知、minIntervalMs=0）；lead 先确认「不要打开开关」，随后有限授权：**仅允许手动发 1 次 `gs.actCyclicNote.enter({batchId:534})` 只读探测**。
5. 01:33:35–01:34:05：用一次性探针脚本登录测试号并只发那 1 条 enter；之后没有任何业务请求。探针结束已断开 WebSocket；未动控制台运行态。
6. 01:35–01:36：落盘并复核：设置仍为 false（revision 17），控制台仍空闲同进程。

**未做**：没有打开 `autoHandleCyclicNote`，没有发 `recvTaskRwd`，没有花元宝/刷新/直领/礼物/商店请求；未改默认值；未改 `work/`；未跑 loop/start/stop；未重启控制台；未读 `runtime/accounts` 原文、未打印凭据；未 commit/push；未建分支/worktree。

## 2. 第 0 轮：默认关 once（01:23:18–01:23:42）

### 2.1 观测

- 响应：HTTP 200；`exitCode=0`、`reason=completed`、`category=normal`，耗时约 25.9 秒。
- 新日志（`runtime/logs/` 下测试号最新一份，mtime 2026-12-22T17:23:41.886Z）：含 1 条 `cyclicNoteSkip`：`cycle=1`、`reason=cyclic-note-automation-disabled`、`phase=2`、`timeTrusted=true`、`batchId=534`。
- 日志正则扫描：`gs.actCyclicNote.` 字面量 **0** 次；`cyclicNoteRecvTaskRwd` 步骤 **0** 条；`cyclicNoteSkip` **1** 条。`step=cyclicNoteActions` 等状态字段为空数组/null（相应计数字段 0）。
- 同轮新状态文档（01:23:41 写入）：`requestQueue.minIntervalMs=0`、`maxRequestsPerCycle=0`、`cycleSentCount=128`、`totalSentCount=131`、`cycleIfacesCount=128`。
- 同一 `requestQueue.lastRecords` 20 条：`startedAtMs` 相邻差最小 **32ms**、最大 **661ms**，19/19 个间隔 <1000ms。即这批请求实际近邻连续发出，不是日志时间粒度问题。
- 新状态 `timeAuthority.trusted=true`、`clockSource=server-heartbeat-local-validated`。
- 新状态 `cyclicNote`：`exists=true`、`active=true`、`phase=2`、`phaseSource=official-time`、`timeTrusted=true`、`clockSource=server-heartbeat-local-validated`、`batchId=534`、`tmpId=40025000`、`score=0`、`scoreLimit=265`、`taskSlots` 数 **0**、`pendingReceiveActions` 数 0、`executionSafe=false`、`snapshotError=missing-authoritative-task-record`、`reason=unknown`、`reasonText=等待官方数据`。

### 2.2 请求总数口径

- 最新日志不是逐请求审计日志（只写业务步骤事件），没有直接「请求条数」字段。因此以同一轮写入状态文档的 `requestQueue` 计数为准：**本轮周期发送 128 条；worker 累计 131 条**（多出的 3 条发生在 `beginCycle` 之前）。
- 可交叉核对：该 128 条周期请求中 `gs.actCyclicNote.*` **0 条**；控制台没有发出任何 start/stop/loop。
- 为保持诚实：日志中的登录链另有 8 个带计数的网络步骤（`pcAuth`/`packInit`/`yxtLogin`/`gameLogin`/`gw.index.login`/`gw.index.getGsInfoList`/`wsConnect`/`gs.index.login`），它们是否已含在 `totalSentCount=131` 不另做相加推断；本文件凡说「第 0 轮 128」均指 `cycleSentCount`。

## 3. 追加授权：手动 1 条 enter 只读探测（01:33:35–01:34:05）

### 3.1 合规说明

- 因第 0 轮默认关 once 只得到 `missing-authoritative-task-record`，无法在不发 enter 的情况下知道 `canReceive`；向 lead 汇报阻断后取得有限授权：绕过开关手动发 1 次 `enter`，不领奖、不 recv。
- 探针脚本：`runtime/tmp/daily-20261223/probe-enter.mjs`（基于 lead 当日只读登录探针 `probe.mjs` 改出，只改登录成功后的动作）。
- 登录链与分页读取：复用同款只读登录流程（`pcAuth` → `packInit` → `yxtLogin` → `gameLogin` → `gw.index.login` → `gw.index.getGsInfoList` → `wsConnect` → `gs.index.login`），仅在内存中用 profile-store 读取测试号登录所需字段，不打印、不落盘、不写改账号数据。
- 节流：探针每条网络步骤间隔 **≥3200ms**（`SPACING_MS=3200`）；`enter` 前一条 `gs.index.login` 结束到 `enter` 发出间隔约 3.2 秒。
- 业务请求仅 **1 条**：`gs.actCyclicNote.enter({ batchId: 534 })`，无其它业务请求；收到回包后即刻 `ws.close()` 断开。
- 本轮探针网络计数：8 个登录链步骤 + 1 条 `enter` = 9 条（其中业务请求仅 1 条）；脚本退出码 0，总耗时约 29.7 秒。
- 探针不修改开关（探测前后均 GET 确认 false）；不调用控制台 once/start/stop。

### 3.2 结果（只写计数/布尔）

| 字段 | 值 |
| --- | --- |
| `iface` | `gs.actCyclicNote.enter` |
| 回包 `dsName` | `G.ISyncData` |
| errMsg | 无（`ok=true`、`errMsgPresent=false`） |
| `durationMs` | **28ms** |
| `timeTrusted` | **true**（`clockSource=server-hard-sync`，由 enter 回包服务器时间 + 本机发送/接收时间用 `work/time-authority.mjs` 同一逻辑构造） |
| `batchId` | **534** |
| `phase` / `active` / `exists` | 2 / true / true |
| `executionSafe` | false |
| `snapshotError` | `missing-authoritative-task-record` |
| `taskSlots` 数 | **0** |
| `canReceive===true` 的槽数 | **0**（`canReceiveBySlot=[]`） |
| `received===true` 的槽数 | 0 |
| `pendingReceiveActions` 数 | 0 |
| `reason` / `reasonText` | unknown / 等待官方数据 |

汇总方式与现行代码一致：把登录同步包与 enter 增量回包按 `work/garden-state.mjs` 的 `mergeGameSync` 合并，再由 `work/time-authority.mjs` 的 `attachHardSyncState` 与 `work/automation-experience-guard-line.mjs` 的 `summarizeCyclicNoteWithResourceActionTime` 产出摘要。

### 3.3 解读

- enter 本身成功（无 errMsg），`timeTrusted=true`、`batchId=534`、`phase=2` 都成立；但 enter 后**仍缺权威任务记录**（`missing-authoritative-task-record`），没有拿到可显示/可领取的槽位。
- 因此按数量口径：`taskSlots=0`、`canReceive=true` 的槽 **0 个**。这不是「完整三槽里恰好 0 个可领」，而是「记录缺失，连槽位都读不到」；两种口径都**不满足**「先确认 `canReceive≥1` 才能开」。
- 按 lead 指示的「若 0：进入后无可领槽位，不能开（会走自然推进）」以及更严格的原约束：**不打开开关**。若此时打开，`autoHandleCyclicNote` 会再次进入 `enter` 读取路径，且一旦得到任务记录而可领数为 0，就会进入自然推进分支（种/收/浇/订单/珍珠等），超出本次预算与授权；同时自动间隔仍为 0。

## 4. 未到账 / 元宝 / 1107 计数

- 因为从未打开开关、没有调用 `recvTaskRwd`，**没有发生任何领取**；故没有「到账计数」可以报告，也不能给出「元宝不减少」的验证结论。
- 第 0 轮默认关 once 仍照常跑了其它既有自动化（少量领取/提交发生在其它模块，非本功能）；所以其前后资源变化不能当成本功能的元宝证据。新状态 `resources.yuanbaoCount=1397` 仅作后续对照，不作为「不变」证据。
- 集芳笺 `1107` 的持有数不在当前 status 摘要字段里（`scoreItemId=1107` 只是 ID）；本轮没有领取，也没有可复核的 1107 数量变化。

## 5. 为什么自动间隔不达标，以及能否不重启控制台调小/调大

- 实测：第 0 轮新状态 `requestQueue.minIntervalMs=0`；`lastRecords` 里 20 条请求最小相邻间隔 32ms、最大 661ms。
- 代码：`work/request-queue.mjs:10` 默认 `minIntervalMs = 0`；`:161-178` 仅从环境变量 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` 解析；`work/inspect-garden-dryrun.mjs:2356-2367` 在每轮 worker 启动时调用 `resolveRequestQueuePolicy()`；`work/system/process-manager-env.mjs:46-48` 把控制台 server 的 `process.env` 透传给 worker；`work/cyclic-note-line.mjs:222-248` 的 `recvTaskRwd` 与紧随的核验 `enter` 之间没有 sleep；`work/game-protocol-gateway.mjs:19-28` 只把请求交给队列。
- **结论：在「不重启控制台、不改代码」的前提下，无法把 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` 调成 3000。** 当前已运行 server pid 4492 的环境变量不能由控制台设置接口热改；控制台没有「请求最小间隔」这类设置项（已 grep `work/system`：除该 env 外没有别处消费或设置）。要满足 ≥3 秒自动间隔，需要二选一：重启控制台时在进程环境里设该变量（本轮禁止、未做），或最小代码改动在花笺 recv→enter 间加等待（需测试、评审，本轮未做）。

## 6. 请求预算与花费结算

| 项目 | 预算 | 实际 | 是否守约 |
| --- | --- | --- | --- |
| 第 0 轮默认关 once | 1 次控制台 once；花笺请求预期 0 | 1 次 once；花笺 `gs.actCyclicNote.*` **0 条**；同轮其它自动化共周期 128 条（累计 131） | 是（花笺 0；其它为既有循环正常请求） |
| 手动只读 enter | 追加 +1 条 `gs.actCyclicNote.enter` | **1 条**（成功，28ms）；同次探针另有登录链 8 个网络步骤（3.2s 间隔），无其它业务请求 | 是（业务请求 1 条） |
| `recvTaskRwd` | 0（未开开关） | 0 | 是 |
| 元宝付费刷新/直领/礼物/商店 | 0 | 0 | 是 |

## 7. 最终状态 / 恢复核对

- 测试号设置：`autoHandleCyclicNote=false`，`autoCompleteCyclicNoteHighestRewardTask=false`，`settingsRevision=17`；与第 0 轮前区别只是把测试号遗留的 true 改回默认 false。
- 主号：未读未改未操作。
- 控制台：server pid 4492、端口 43722 仍监听；`GET /api/runtime`：`runningCount=0`、`activeTasks=0`、`active=null`，`desiredState=stopped`（两个账号）。未重启、未 start/stop/loop。
- `work/` 与默认值：未改；`work/cyclic-note-*` 未改；无业务代码变更、无测试改动。
- 新增/更新的跟踪文件：仅 `docs/specs/2026-12-23-cyclic-note-once/plan.md`。
- 临时（未跟踪）：`runtime/tmp/daily-20261223/probe-enter.mjs`、`runtime/tmp/daily-20261223/cyclic-note-enter-probe-result.json`。
- task-16 置 complete；timeline 工具本代理不可用，请 lead 代更新。

## 8. 进度摘要（progress）

- 01:14–01:20 只读核查 + 只把测试号设置 false（rev16→17）。
- 01:23 第 0 轮 once（25.9s）：skip reason 已确认，刷新状态与 requestQueue 快照。
- 01:27 报阻断；01:33–01:34 按追加授权做 1 条 enter 只读探测（28ms，登录链 8 步 3.2s 间隔）。
- 01:35–01:36 复核恢复状态、落盘本文件、完成 task-16。

## 9. 验收摘要（acceptance）

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| 默认关 once 出现 `cyclicNoteSkip` 且 reason 正确 | ✅ | 2.1：`cyclic-note-automation-disabled`，phase=2，timeTrusted=true，batchId=534 |
| 默认关花笺请求 0 条 | ✅ | 2.1 日志字面量 0；requestQueue 无该 iface；状态 taskSlots 缺失（未 enter） |
| 打开前确认 `canReceive≥1` | ❌ 未满足 | 第 0 轮无记录；追加 enter 后仍 `missing-authoritative-task-record`，taskSlots=0、canReceive=true 数=0 |
| 打开开关并领到实物、元宝不减少 | ⛔ 未执行（按约束停止） | 未改开关、未发 recvTaskRwd；无到账/元宝证据 |
| 自动请求间隔 ≥3 秒 | ❌ | `minIntervalMs=0`，实测最小相邻间隔 32ms；不改代码/不重启无法调 |
| 恢复测试号 `autoHandleCyclicNote=false` | ✅ | GET 设置 false，revision 17；runtime 空闲，同进程 4492 |
| 默认值/work 改动 | ✅ 未动（不应动） | 仅新增本文件与 runtime 临时探针 |

## 10. 下一步建议（未做）

1. 先解决「自动请求间隔 ≥3 秒」的可配置方式：建议由 lead 决定是允许以 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000` 启动控制台（需要可控重启窗口），还是做最小代码改动在 `recvTaskRwd→enter` 间等待（需补充测试与门禁）。
2. 查清「`enter` 成功但 `missing-authoritative-task-record`」：对照客户端对 `gs.actCyclicNote.enter` 回包的处理/是否需追加同步或其它参数（本轮只按现行代码 `{batchId}` 发了 1 条，未再试探）。在这个问题查清并取得 `canReceive≥1` 的权威快照前，不得打开开关。
3. 之后若再实机：仍只碰测试号，预算另行确认；带 3 秒限流后查 `canReceive≥1`，再考虑打开；验证到账（1107 计数）、元宝不变、领过不再重发，然后恢复 false。
