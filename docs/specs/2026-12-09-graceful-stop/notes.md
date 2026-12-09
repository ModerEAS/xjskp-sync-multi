# 风险、不确定点与交接说明

## 1. 任务板 task-56 的行号已漂移（以现状为准）

| 任务板写的 | 现在实际位置 |
| --- | --- |
| `process-manager.mjs:1781 stopActiveRun` | `work/system/process-manager-stop.mjs:214-235` |
| `process-manager.mjs:230 gracefulStopMs` | `work/system/process-manager.mjs:82` |
| `inspect-garden-dryrun.mjs:1375 runAtAutomationRequestBoundary` | `work/automation-errors.mjs:108-152`（拆分时搬出，逻辑零改动） |
| `server.mjs:2150 shutdown` | `work/system/server.mjs:428-447`（关闭逻辑在 `server-lifecycle.mjs:107-147`，**已经** await runner.shutdown） |

结论：任务板里「控制台退出没有等待收尾」这一条**部分过时**——现在会等，但每个号最多等 2 秒就杀。
本任务把「等」做对（分阶段 + 可配），不是从零加。

## 2. 需要写权扩展（Draft 阶段先不动手）

task-56 的 write_scopes 目前是：`process-manager.mjs`、`server.mjs`、`process-manager.test.mjs`、
`system-server.test.mjs`、`runtime/tmp/dryrun-patch`。

实际还需要（拆分后代码位置变了）：

- `work/automation-errors.mjs`（请求边界，核心改动；已无其它 agent 在改）
- `work/automation-inflight.mjs`（新增模块）
- `work/automation-errors.test.mjs`、`work/automation-inflight.test.mjs`（新增测试）
- `work/system/process-manager-stop.mjs`、`work/system/process-manager-helpers.mjs`（拆分后的落点）
- `work/system/server-lifecycle.mjs`（关闭流程真实位置）

请 lead 在 Frozen 前把上述补进 task-56 write_scopes（或确认由我按本清单改）。

## 2.1 两个关键设计决定（评审重点）

1. **「动作后」不是「请求一返回就抛」，而是「下一个动作开始前抛」。**
   原因：`ws.request` 只返回原始回包，记账（写账本/合并同步包）在调用方 `await ws.request(...)` 之后。
   若在请求返回处抛错，调用方永远走不到记账 → 服务端做了、本地没记，问题原样保留。
   （spec §4.1 有图示；实现上= 删掉自动化错误模块里请求中途的 50ms 轮询 + 请求返回后那次停止检查。）
2. **在途记录放「统一请求层」而不是每个领取模块。**
   因为危险窗口是「发出→收包」这段时间，只有请求层看得见；各模块判据仍以服务端账本为准（task-54），
   本层只负责「留证据 + 下次启动保守提示」，不参与业务判定，避免重复实现。

## 2.2 dryrun 行号会漂移（重要）

`work/inspect-garden-dryrun.mjs` 正被 dryrun-integrator 改（`git status` 显示 M），
本文引用的 dryrun 行号是 2026-12-09 12:4x 的读数，**Frozen 后可能偏移**。
所以 T3 的补丁一律用**唯一代码锚点（BEFORE/AFTER 片段）**，不写行号；引用行号只用于本次评审定位。

## 3. 不确定点

1. **停止最长等待约 32 秒**是否可接受？默认值可调（`AUTO_GRACEFUL_STOP_MS`）。
   用户原话强调「保证操作执行完毕再停」，倾向于宁可多等；但控制台按钮会转圈很久，需提前告知。
2. **HTTP 引导请求**（`webgw` / `postJson` / `postForm`，dryrun:15426-15553）也走同一个边界函数，
   本方案对它们同样生效（等回包），但**不在途记录**（这些是登录引导，不产生服务端奖励副作用）。
   若认为也要记录，可后续在边界层加 label 参数，工作量 +30 行。
3. **进程模式（非 worker）没有优雅信号**：Windows 下 `taskkill` 就是打死，没有 SIGTERM 语义。
   所以硬停期对进程模式只能「等」；真正的强杀在阶段③。日志里会标 `no-signal`。
4. **多账号同时停止**：`stop(null)` 是串行循环（`process-manager-stop.mjs:22-43`），
   最坏 N×32 秒。控制台退出总上限 60 秒会截断并记录 `pendingProfiles`。
   如果账号多，建议后续改成并行停止（不在本轮）。
5. **与 task-54 的边界**：task-54 做「每个领取模块先落盘 pending 再发请求」；
   本任务做「统一请求层的在途兜底 + 停止不打断」。两者互补，不重复；本任务不改 task-54 独占文件。
6. **历史日志没有直接事故样本**（§1.3），本需求是结构性风险，验收时不要拿「以前没出过事」当反证。
7. **「哪些动作有『先发请求后落账』窗口」的逐模块清单不在本任务重复造**：
   task-54（幂等加固）正在做全仓审计，产出在 `docs/specs/2026-12-08-claim-idempotency/`。
   本任务是**统一请求层**兜底——不管哪个模块，只要走 `ws.request` 都会被记录，
   所以不依赖逐模块清单也能覆盖；两份文档互相引用即可，避免同一个表写两遍、以后两处不一致。

## 4. 测试影响面（Frozen 后要盯）

- `work/system-process-manager.test.mjs`（我的文件）：预期改 2 条既有用例的时序断言（worker 收到 stop 消息从「立即」变成「硬停期」），
  并新增 5 条；`gracefulStopMs` 保持不变仍生效。
- `work/system-process-manager-t4-coordination.test.mjs`（**不是我的文件**）：其中 `gracefulStopMs: 0` 的用例
  会走「软停 0 → 硬停 min(5000,0)=0 → terminate」，行为与现在一致，**预期不需要改**；Frozen 后我先跑它确认。
- `work/system-process-manager-recovery-flow.test.mjs`、`lock-reconcile.test.mjs` 等（不是我的文件）：
  默认 2000ms 软停 + 2000ms 硬停，比现在多约 2 秒/次；若超时或明显变慢，先跑确认再决定是否请 lead 调整夹具
  （**不擅自改别人的测试**）。

## 5. 交接

- dryrun 补丁：`runtime/tmp/dryrun-patch/graceful-stop.md`（T3 产出），交 dryrun-integrator 应用；
- 打包登记：`runtime/tmp/pkg/graceful-stop.txt` 写 `automation-inflight.mjs`（自动脚本会收）；
- 界面提示（「正在收尾」）不在本任务，另开前端小任务。
---

## 6. 实现阶段新增（Frozen 后）

### 6.1 与 spec 的两处落地差异（spec 是 Frozen，只在这里记录，不改 spec）

1. **默认时长策略**：spec §4.2 写「`gracefulStopMs` 2000 → 30000」。落地选择：
   - `gracefulStopMs` 仍默认 **2000ms**（软停**基础期**，保持老默认值）；
   - 新增 `AUTO_GRACEFUL_STOP_MS`（默认 **30000ms**）作为**排空总上限**，**只有检测到新鲜在途请求记录时才延长等待**；
   - 效果：有动作在途时最多等 30 秒，与 spec 等价；已经停住的普通停止仍 2 秒进下一步，
     不会让用户白等 30 秒，也不会让大量现成测试夹具变慢（这是测试可跑性的硬约束）。
2. **`createStopGuardedWs` 已不在 dryrun 里**：拆分把会话/ws 层搬到了
   `work/automation-session-ws.mjs`。补丁因此改为：Hunk 1-2 打 `automation-session-ws.mjs`，
   Hunk 3-4 打 `inspect-garden-dryrun.mjs`（导入 + `main` 外层包装）。
3. **新增文件比计划多 1 个**：三阶段用例拆成 `work/system-process-manager-stop-phases.test.mjs`（6 条），
   原因 `system-process-manager.test.mjs` 加进去会到 740 行（§7 建议测试文件 ≤400、>700 拆分）。
   副产品：该文件不 import 夹具/dryrun，在别人拆分 dryrun 期间仍能单独验证三阶段（实测 6/6）。
4. **进程模式 / 持久化任务没有「硬停期」**：这类目标没有可发的控制信号（没有 worker postMessage，
   Windows 下也没有 SIGTERM 优雅语义），硬停期纯干等只会让用户多等 2 秒且没有任何收尾收益。
   所以它们走 `soft drain → 强杀`，报告是 `[graceful, killed]`（`killed.signal="none"`）。
   只有「当前控制台进程内的 worker」才有完整 `[graceful, hard, killed]` 三阶段。
   spec §4.2 表格里「进程模式硬停期仅等待」是草案时的假设，落地时按「不无谓拖延」修正。

### 6.2 行为变化清单（需要 lead/用户知道）

- worker 的停止消息从 `{type:"stop",reason}` 变成 `{type:"stop",reason,mode:"hard"}`，
  且**只在硬停期发送**（软停期靠停止标记文件，让子进程在动作边界自己退）。
  现有 worker 收到 message 仍按 `type` 处理，向后兼容；唯一受影响的是测试里对消息对象的精确断言（已更新）。
- `runner.stop()/shutdown()` 返回新增 `stopPhases` 字段；同时写 `runtime/system/last-stop.json`。
- `/api/runtime` 新增 `stop`、`inflightRecovery` 两个字段（只加不减）。
- 进程模式（非 worker）没有可发的优雅信号：硬停期只是等待（报告里标 `signal:"none"`），真正强杀在第三阶段。
- 停止之后新增一次本地文件读（`throwIfAutomationStopped` 本来每个请求都读一次），请求间隔 ≥3 秒，开销可忽略。

### 6.3 未完成与后续

- **dryrun 补丁未应用**：在应用前，「请求前落盘 / 启动恢复 / 退出清理」这条链路还不生效；
  已给出 4 个唯一锚点 Hunk 和自检命令（`runtime/tmp/dryrun-patch/graceful-stop.md`）。
- **界面「正在收尾」提示**：本轮按 lead 允许拆成后续小任务；建议读 `/api/runtime.stop`
  （有 `timedOut`、`profiles[].stopPhases`、`pendingProfiles`）显示「正在收尾，最多约 30 秒」。
- **批量回归复跑**：等他人在 dryrun 的拆分落地后跑
  `node --test work/system-process-manager*.test.mjs work/automation-stop*.test.mjs`。
- **9905 实机**：lead 安排；需覆盖 spec §5 的人工三条。

## 7. 补做「界面正在收尾提示」时的补充（子代理 stop-ui-hint）

- **提示位置**：放在「任务控制」面板工具栏正下方（和既有的「游戏数据同步反馈」同一块区域），
  因为它解释的正是那排按钮为什么一直灰着；没有新建面板或弹窗。
- **文案来源集中在 `app-messages.js`**（本次新增两个纯函数），渲染只在 `upper-dashboard-view.js`
  的 `renderTask` 里做节点级 patch；以后改文案只改一处。
- **为什么不加 30 秒定时器**：拆分后的前端模块按 AGENTS §18.12 不允许持有模块级可变状态
  （`let` 定时器就是），所以「超时翻文案」靠界面本来就有的 5 秒刷新完成，代价是最多晚 5 秒。
- **归档提示的边界**：`summarizeInflightRecovery()` 读的是 `runtime/system/inflight/recovered/`，
  归档文件目前没有清理机制，所以这行提示在事件后会一直显示（这是「让用户知道结果未知、不会重发」的
  刻意选择）；若日后觉得吵，可按归档时间只显示最近 N 天。
- **没改的东西**：`/api/runtime` 响应结构、停止阶段常量和停止逻辑、`work/inspect-garden-dryrun.mjs`
  （他人正在拆）、以及既有的两条红测试（`queue-dashboard-renderers` 缺 docs 文件、`ui-copy` 单行写法）。
