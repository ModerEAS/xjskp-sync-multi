# 优雅停止：动作级停止边界 + 分阶段超时强杀 + 在途请求恢复

Status: **Frozen**（2026-12-09 用户确认三个问题全部通过：①停止最坏等 32 秒可以接受 ②界面做「正在收尾」提示 ③批准写权：automation-errors.mjs / server-lifecycle.mjs / 新增 automation-inflight.mjs + 测试）
日期：2026-12-09
执行：子代理 graceful-stop（本阶段只读侦察 + 方案，未改任何业务代码）
任务板：task-56（in_progress）
授权：用户原话「是不是应该做个优雅停止？至少保证上面这种操作都执行完毕再停止？就可以减少一些意外关闭的情况了」

---

## 0. 结论摘要（人话版）

- 现在点「停止」，相当于**直接拔电源**：很可能正好拔在「请求已经发出去、回包还没回来」的那一刻。
  服务端已经照做（奖励发了、订单提交了），本地却没记下来。下一轮按本地账本一看「还没做过」，就可能**再发一次**——
  这正是用户担心的「被服务器当异常」。
- 改法：把停止检查从「请求进行中」挪到「动作之间」。
  **一个动作 = 发一次请求 + 处理回包 + 写账本**；停止请求到了，就让当前这个动作**做完再走**。
- 万一动作卡住（网络不回包），分三段等：**软停排空（默认最多 30 秒）→ 硬停（默认 2 秒）→ 强杀**，
  每一步都有日志，事后能看出走的是哪条路。
- 如果上次是被崩溃/强杀结束的，下次启动会发现「有个请求发出去了但没记结果」，
  记一条「上次结果未知、按已尝试处理、不重发」的证据，交给人看；**绝不自动补发**。
- 控制台退出（关窗口/重启控制台）也先等自动化收尾，超过总上限才走强杀，并把「没等完」写进记录。

**代价**：点停止后最坏要等约 32 秒（30 秒排空 + 2 秒硬停）才彻底停。收益是不再出现「服务端做了、本地没记」。
两个数字都能配（见 §4.2）。

---

## 1. 背景与现状（已核实的代码证据）

### 1.1 停止链路现状

| 环节 | 位置 | 现状 |
| --- | --- | --- |
| 控制台点停止 | `work/system/server-api-profile-actions.mjs:63-64` | `POST /api/profiles/:id/stop` 同步 `await runner.stop(profileId)` 后才回包 |
| 进程管理器停止入口 | `work/system/process-manager-stop.mjs:22-43`（stop）、`45-73`（stopProfile）、`166-212`（stopOne）、`214-235`（stopActiveRun） | 写停止标记 → 等一小段 → 还在就杀 |
| 优雅期默认值 | `work/system/process-manager.mjs:82` | `gracefulStopMs` 默认 **2000ms**（只有 2 秒） |
| 等退出 | `work/system/process-manager-helpers.mjs:70-84` `waitForGracefulExit` | 固定超时，到点即杀 |
| 强杀 | `work/system/process-manager-stop.mjs:200`、`234`；`work/system/process-manager-helpers.mjs:392-406` `defaultKillProcess` | Windows 上 `taskkill /PID x /T /F`（进程树直接打死） |
| 停止标记文件 | `work/automation-stop.mjs:8-24` 写、`26-55` 读 | 契约严格：只有 `reason / requestedAt / profileId` 三个字段（`work/automation-stop.test.mjs:43` 精确断言） |
| 请求边界 | `work/automation-errors.mjs:108-152` `runAtAutomationRequestBoundary` | **每一步请求都用 50ms 轮询停止文件，一旦发现立刻抛「用户停止」**（`129-141` 行），即使请求已经发出 |
| 停止时关连接 | `work/inspect-garden-dryrun.mjs:868-882` `createStopGuardedWs` | 边界一抛错就 `ws.close()`，把所有等回包的请求一起拒掉 |
| 游戏 WS 超时 | `work/inspect-garden-dryrun.mjs:1024-1028`、`1099-1125` | 单条请求默认 20 秒超时（`WS_REQUEST_TIMEOUT_MS`） |
| 控制台退出 | `work/system/server.mjs:428-447` → `work/system/server-lifecycle.mjs:107-147` | 已经 `await runner.shutdown()`（`130-136`），但每个号最多只等 2 秒就杀 |
| worker 停止信号 | `work/system/automation-worker.mjs:13-18` | 收到任何 `{type:"stop"}` 立刻 `abort()`，同样会打断在途请求 |
| 循环收尾 | `work/inspect-garden-dryrun.mjs:15709-15712`、`15768-15771` → `finalizeUserStopped`（`5850-5869`） | 停止后写状态文档并 flush 团队订单归档（收尾本身是对的，问题是它发生得太晚/太急） |

> 任务板 task-56 里的行号（process-manager.mjs:1781 / dryrun:1375 / :230）是拆分前的旧行号；
> 拆分后代码搬到了 `process-manager-stop.mjs` 与 `automation-errors.mjs`，逻辑没变。本文按**当前文件**为准。

### 1.2 真实缺口（按危害排序）

1. **在途请求被直接丢弃**：`automation-errors.mjs:129-141` 用 `wait(50)` 和请求赛跑，停止一到就抛错；
   此时请求可能已经到服务端。抛错后 `onStop` 还会 `ws.close()`（dryrun:868-882），连「等一个回包」的机会都没有。
   → 服务端可能已执行（奖励已发/订单已交），本地没有结果，**下一轮可能重发**。
2. **2 秒不够一个动作**：一个动作可能包含「1 条请求（超时 20 秒）+ 解析 + 写账本 + flush」，2 秒必然掐在中间。
3. **没有「做完再停」的概念**：`throwIfAutomationStopped` 是随叫随抛（`automation-errors.mjs:98-106`），
   只在「两条请求之间」用一次；请求进行中照样抛。
4. **没有在途记录**：崩溃/强杀后无法区分「请求发出了但没结果」和「根本没发」，无法做保守处理。

### 1.3 历史日志证据（如实说明）

- 已检索 `runtime/logs/**/*.log`：**没有找到**「点停止打断在途请求」的直接历史样本
  （现有日志里只有 1 条 `cycleError` 是会话过期，最后退出记录是 `completed`）。
- 所以本需求是**结构性风险**（代码路径能证明），不是「已经抓到事故」。不虚构日志证据。

---

## 2. 目标

1. **请求进行中不再因停止请求中断**：停止只影响「要不要开始下一个动作」。
2. **动作级边界**：检查点放在动作开始前（不开始新动作）；请求进行中与请求刚返回时都不抛错，
   保证调用方把回包处理完、账本写完，停止在「下一个动作前」生效。
3. **分阶段超时**：软停排空（默认上限 30 秒）→ 硬停（默认 2 秒）→ 强杀；日志能看出走了哪条、耗时多少。
4. **在途请求落盘与恢复**：请求发出前落盘、回包后更新；下次启动识别残留，按「已尝试、结果未知、不重发」处理。
5. **控制台退出先收尾**：`server.close()` 先 `await runner.shutdown()`（现在已有），增加总上限与「没等完」记录。
6. **零破坏**：停止标记文件契约不变、默认配置行为不变、不新增任何游戏请求。

---

## 3. 非目标

- 不改游戏协议、不新增接口调用、不做任何重试或补发；
- 不做「暂停/续跑」、不做进程内热重启；
- 不改 `work/inspect-garden-dryrun.mjs`（走 `runtime/tmp/dryrun-patch/graceful-stop.md`，由 dryrun-integrator 应用）；
- 不碰 `work/level-up-share-reward.mjs`（task-54 独占）、`work/video-reward.mjs`（task-52 已改）；
- 本轮不做控制台界面新卡片（先只出日志 + `/api/runtime` 数据字段；界面另开小任务）。

---

## 4. 方案

### 4.1 第一层：动作级停止边界（核心改动，改 `work/automation-errors.mjs`）

「动作」定义：**发一条请求 → 拿到回包/拿到失败 → 由调用方处理结果（写账本、合并同步包）结束**。
停止只在**动作之间**检查，请求进行中不检查。

```
现在（会在请求途中抛错）：
  检查停止 → 发请求 → 【每 50ms 检查一次停止，命中就抛】 → 抛错 + 关连接
  结果：服务端可能已执行，本地没记

改成（等当前动作做完再退）：
  检查停止（命中：不开始新动作，直接退）          ← 保留（第 109 行）
    → 发请求 → 等回包（最长等游戏 WS 自己的 20 秒超时）
    → 请求中不检查停止、请求后也不抛                ← 删除 50ms 轮询（129-137 行）与请求后抛错（139 行）
    → 调用方处理回包并写账本（照常执行）
    → 下一个动作开始前的检查命中 → 抛 user-stopped → 循环收尾（finalizeUserStopped）
```

**为什么「请求后也不抛」是必须的（容易做错的地方）**：
`ws.request` 只返回原始回包，真正的记账（写账本/合并同步包）在**调用方**、即 `await ws.request(...)` 之后。
如果我们在请求返回后立刻抛错，调用方就永远走不到记账那一步——服务端做了、本地还是没记，
等于把「拔电源」换了个位置，问题没解决。所以正确做法是：**请求后照常返回，停止由「下一个动作前的检查」生效**。
每个动作开始前都会过 `throwIfAutomationStopped`（各调用方 + 循环 + 等待函数都会检查），
所以停止最长只会延后「一个动作」的时间，不会无限拖。

**具体改动（`runAtAutomationRequestBoundary`）**：

- 保留请求**前**的 `throwIfAutomationStopped`（第 109 行，且在 try 外、不会触发 `onStop` 关连接）；
- **删除**请求等待期间对停止文件的 50ms 轮询（第 129-137 行的 `stopPath` 分支）；
- **删除**请求 settle 之后那次 `throwIfAutomationStopped`（第 139 行），让调用方拿到回包正常记账；
- 保留 `options.signal` 的赛跑分支——它只由**硬停/强杀**触发（§4.2），作为最后手段；
- 请求失败分类、超时判定逻辑一律不动（失败照样抛出，不会被当成停止）。

**防卡死兜底**：WS 请求本身有 20 秒超时（dryrun:1024-1028），HTTP 请求有各自超时；万一都不返回，
由 §4.2 硬停阶段 abort、再不行强杀。强杀后在途记录（§4.3）把这条请求兜底成「结果未知」。

### 4.2 第二层：分阶段超时强杀（改 `work/system/process-manager-stop.mjs`）

只改「等多久 / 什么时候杀」，停止标记文件格式**不动**（保持 `automation-stop.test.mjs:43` 精确契约通过）。

| 阶段 | 做什么 | 默认时长 | 什么时候结束 | 日志/证据 |
| --- | --- | --- | --- | --- |
| ① 软停期 | 写停止标记，等子进程在动作边界自己退出 | `gracefulStopMs` 默认 2000ms；**只要还检测到新鲜的在途记录，就继续等，总上限 `AUTO_GRACEFUL_STOP_MS` 默认 30000ms** | 子进程退出（立即）／超时／在途记录消失且基础等待已满 | `{"step":"stopPhase","phase":"graceful","profileId","waitedMs","inflight":true/false}` |
| ② 硬停期 | worker：`postMessage({type:"stop"})` 触发 abort（迟到信号，只打断等待）；进程模式：无信号可发，仅等待 | `AUTO_GRACEFUL_STOP_HARD_MS`，默认 `min(5000, 软停基础值)` = 2000ms | 子进程退出／超时 | `{"step":"stopPhase","phase":"hard",...}` |
| ③ 强杀期 | worker：`terminate()`；进程：`killProcessFn`（taskkill /T /F）。杀后等 exit 事件落账，最多再等 500ms | 固定 500ms | — | `{"step":"stopPhase","phase":"killed",...}` |

**为什么默认值这样定（不是拍脑袋）**：

- 软停基础 2000ms 是老默认值，保持不变 → 现有测试夹具与日常「已经停了」场景不被拖慢；
- 真正需要等的是「一个动作还剩多久」，而动作里最长的是游戏 WS 的 20 秒超时（dryrun:1024-1028），
  所以排空上限取 **30000ms**（20 秒超时 + 结果处理/写盘余量）；
- 只有**看到在途记录**才延长等待，没在途动作时 2 秒就进下一步 ——
  这样「小朋友点停止」不会无谓等 30 秒，测试里的假 worker 也不会被拖慢；
- 「在途记录新鲜」判据：记录里 `startedAt` 距今 < 120000ms（防止上次残留的旧文件让停止永远等满）；
- **只有「用户停止 / 控制台关闭」走三阶段**。看门狗卡死（`process-manager-progress.mjs:169-225`）与启动失败清理
  （`abortSpawnedRun`，`process-manager-progress.mjs:21-45`）维持现在的「立即终止」——它们本来就是异常路径，
  多等只会让卡死更久；这一点现有代码已经区分（`stopActiveRun` 只对 `user-stopped`/`system-shutdown` 写停止标记并优雅等待）。

**对外结果**：`runner.stop()` 返回里增加 `stopPhases`（每阶段耗时与结局），不删旧字段。

### 4.3 第三层：在途请求记录与恢复（新增 `work/automation-inflight.mjs`）

**文件位置**（沿用现有 `runtime/system` 约定，`work/system/runtime-lock.mjs:24-26`）：

- 进行中：`runtime/system/inflight/<profileId>.json`
- 历史归档：`runtime/system/inflight/recovered/<profileId>-<时间戳>.json`

**记录内容**（**绝不写 token、绝不写请求参数原文**）：

```json
{
  "version": 1,
  "profileId": "2088422287159905",
  "iface": "gs.orderTeam.submitOrder",
  "argFingerprint": "sha256:…（只存指纹，便于对账，不泄露参数）",
  "pid": 12345,
  "startedAt": "2026-12-09T04:41:00.000Z",
  "phase": "sent"            // sent = 已发出等回包；settled = 已收到回包（可能还没落账本）
}
```

**写入时机**（全部在 dryrun 补丁里，唯一入口 `createStopGuardedWs.request`）：

1. 请求发出**前**：原子写 `phase:"sent"`（先落盘，再发请求——两阶段）；
2. 回包（成功或失败）后：更新 `phase:"settled"`、`settledAt`、`ok`；
3. 下一条请求发出前覆盖写（天然滚动的「最后一条请求」记录）；
4. 进程正常收尾（`finalizeUserStopped` / 正常 return / 出错退出前）删除文件。

**下次启动恢复**（dryrun 补丁，`main()` 一进来就做，早于任何请求）：

- 发现残留 → 移到 `recovered/` 归档 → 打一条
  `{"step":"inflightRecovered","profileId","iface","startedAt","ageMs","phase"}`；
- **不做任何自动补发**；各领取模块继续以**服务端账本**为准（task-54 的方向），
  本层只负责「留证据 + 告诉人上次可能没记全」；
- `/api/runtime`（`work/system/server.mjs`）增加 `inflightRecovery` 摘要（最近归档条数、最后一条 iface/时间），
  控制台以后可显示「上次停止：有 1 个请求结果未知（已按失败处理，未重发）」。

### 4.4 第四层：控制台退出先收尾（改 `work/system/server-lifecycle.mjs`）

- 现状已 `await runner.shutdown()`（`server-lifecycle.mjs:130-136`），保留；
- 增加**退出总上限** `AUTO_SHUTDOWN_DRAIN_TIMEOUT_MS`（默认 60000ms）：超时则不再等，继续关 HTTP 服务；
- 无论正常还是超时，写 `runtime/system/last-stop.json`：
  `{ at, scope:"all"|"profile", trigger:"user"|"shutdown", phases:[...], timedOut:true/false, pendingProfiles:[...] }`；
- 超时时在 `last-stop.json` 标 `timedOut:true`，下次启动据此提示「上次退出时有任务没收完」。
- 注：`server.mjs:428-447` 的信号处理不用改结构（它调用的 `server.close()` 已经会先收尾）。

### 4.5 最小改动清单

| # | 文件 | 动作 | 量级 |
| --- | --- | --- | --- |
| 1 | `work/automation-errors.mjs` | 改 `runAtAutomationRequestBoundary`：去掉请求中途轮询、去掉请求返回后的停止检查（核心） | -12/+6 |
| 2 | `work/automation-inflight.mjs` | **新增**：在途记录读写/归档/恢复（纯本地文件，无请求） | 约 150 行 |
| 3 | `work/system/process-manager-stop.mjs` | 分阶段停止 + `stopPhases` 返回 | +70/-20 |
| 4 | `work/system/process-manager-helpers.mjs` | 新增「等退出到截止/轮询在途」助手 + 停止报告构造 | +30 |
| 5 | `work/system/process-manager.mjs` | 新参数（环境变量）、把 stop 报告写进 runtime/system | +20 |
| 6 | `work/system/server-lifecycle.mjs` | 退出总上限 + `pendingShutdown` 记录 | +20 |
| 7 | `work/system/server.mjs` | `/api/runtime` 增加 `inflightRecovery` 摘要 | +10 |
| 8 | `work/automation-errors.test.mjs` | **新增**：请求中写停止文件 → 请求仍完成；下一个动作前退出 | 约 120 行 |
| 9 | `work/automation-inflight.test.mjs` | **新增**：落盘/覆盖/归档/恢复/坏文件容错/不泄 token | 约 160 行 |
| 10 | `work/system/process-manager.test.mjs` | 新增：三阶段/在途延长/强杀/超时记录；既有 5 条基准按新时序微调 | +90 |
| 11 | `work/system-server.test.mjs` | 新增：关闭先收尾、超时记录 | +50 |
| 12 | `runtime/tmp/dryrun-patch/graceful-stop.md` | **补丁文档**（dryrun-integrator 应用）：`createStopGuardedWs` 记录在途 + `main()` 启动恢复 | 约 120 行 |
| 13 | `runtime/tmp/pkg/graceful-stop.txt` | 登记新增模块名（喂给打包/check 自动脚本） | 1 行 |

规模核对（AGENTS.md §7）：
- **修改现有文件 8 个**：第 1、3、4、5、6、7 项（业务 6 个）+ 第 10、11 项（测试 2 个）——正好等于「修改文件建议不超过 8 个」的上限；
- **新增代码文件 3 个**：第 2、8、9 项（≤5 的上限）；
- 另有 2 个辅助文档（第 12、13 项，不进代码统计）。
若评审觉得偏大，可把 §4.4（第 6、7、11 项）拆成后续小任务单独做，主链路（1、2、3、4、8、9、10、12、13）不受影响。

### 4.6 dryrun 补丁要点（不直改源文件）

补丁只动 3 处，交给 `dryrun-integrator`：

1. `createStopGuardedWs.request`（dryrun:868-882）：请求前 `beginInflight`、回包后 `settleInflight`、失败也 `settleInflight({ok:false})`；
   文件路径从环境变量 `TEAM_ORDER_STOP_PATH`（statusDir/team-order-stop.json）反推 runtimeDir：
   `runtimeDir = dirname(dirname(dirname(stopPath)))`，profile 取 `PROFILE_ID`。
2. `main()` 开头（dryrun:15414-15415 之后、第一次请求之前）：`recoverInflight` + 日志 + 归档。
3. 收尾处（`finalizeUserStopped` 或 `main` 的 finally）：删除在途记录。
   注意：不能只包 try/finally 一层，异常退出（如会话过期）也必须删，否则每次启动都报「上次结果未知」。

---

## 5. 验收标准（摘要）

**自动**
- 请求进行中写入停止文件：请求**仍然等到回包、结果照常返回调用方**（不抛错、不关连接）（新测试）；
- 动作前边界：停止已存在时**不发起**请求；上一次请求的回包已被调用方处理后，**下一个动作前**抛「用户停止」（新测试）；
- 请求失败（超时/业务拒绝）在停止期间仍按原逻辑分类，不被误判成「用户停止」（新测试）；
- 三阶段停止：软停（正常退出，不等满）、软停延长（有在途记录时等更久）、超时进硬停/强杀；
- 在途记录：发请求前已落盘、回包后为 settled、正常退出删除、坏文件容错、**文件里没有 token/参数原文**；
- 启动恢复：残留 → 归档 + `inflightRecovered` 日志 + 不重发；
- 控制台关闭：先等 runner 收尾；超时写 `last-stop.json` 且 `timedOut:true`；
- 回归：`automation-stop.test.mjs`（契约不变）、`system-process-manager*.test.mjs`、`system-server.test.mjs` 全绿；
- `bin\node\node.exe --check` 所有改过的文件。

**人工（不在本轮，需 lead 安排 9905）**
- 点停止时正在领奖励 → 日志能看到该请求完成 + 状态文档写入 + 无重复请求；
- 断网/卡住时点停止 → 能在 ~32 秒内停住，日志有 graceful/hard/killed 轨迹；
- 强杀后重启 → 状态/日志里有 `inflightRecovered` 且没有补发。

**明确不做**：不通过实机验证前，本改动不新增任何请求，因此不需要「默认关」开关；
但停止时长变化会影响使用手感，需在 notes 里记录并由用户确认。

---

## 6. 风险点

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 停止变慢：最坏约 32 秒 | 用户以为卡住 | 日志分阶段；UI 停止按钮提示「正在收尾」列为交接项；参数可调小 |
| 请求真卡死（连接挂起） | 软停等满 30 秒 | 硬停 abort + 强杀；在途记录兜底为「未知」 |
| 强杀仍可能丢结果 | 服务端做了、本地没记 | §4.3 在途记录 + 下次启动提示；账本以服务端为准（task-54） |
| 与 task-54 幂等加固重叠 | 重复实现 | 分工：task-54 管「每个模块的判据与两阶段」，本任务管「统一请求层的在途兜底」，不互相改文件 |
| 假 worker 测试变慢 | 测试时间 | 软停基础值保持 2000ms；只在有在途记录时延长；测试显式传小值 |
| 进程模式无优雅信号 | 硬停期只能干等 | 硬停期对进程模式只等待+记录；真正强杀在阶段③ |
| `server.close()` 被多号拖长 | 控制台退出慢 | 总上限 60 秒 + `last-stop.json` 记录 |

---

## 7. Draft → Frozen 前需要用户/lead 拍板的问题

1. **停止最坏约 32 秒**可接受吗？（默认：软停排空上限 30 秒 + 硬停 2 秒）
   想更快就把 `AUTO_GRACEFUL_STOP_MS` 调小（例如 15 秒），代价是动作平均更长时更容易被强杀。
2. 停止按钮的界面提示（「正在收尾，最多 30 秒」）本轮做不做？
   前端不在本任务写权内，建议本轮只出日志/数据，界面提示单独开小任务。
3. 写权确认：本任务需新增/修改 `work/automation-errors.mjs`、新增 `work/automation-inflight.mjs` 与两个新测试文件、
   改 `work/system/server-lifecycle.mjs`。请在任务板 task-56 的 write_scopes 里补上，避免和别的 agent 撞车。
4. dryrun 补丁由 dryrun-integrator 应用（我不直改 `inspect-garden-dryrun.mjs`）——确认这个交接方式。

确认后本文件改 `Status: Frozen`，再按 `tasks.md` 顺序做。
