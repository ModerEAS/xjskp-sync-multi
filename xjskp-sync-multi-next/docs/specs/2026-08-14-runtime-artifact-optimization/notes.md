# 决策、证据与风险备注

Status: Task 6 Partial / Performance Gate Pending

> 本文记录方案冻结时的证据边界。代码位置和生产快照用于证明现状，不替代后续 Task 的失败测试与验收。

## 0. 分支与提交基线

- 上一实施前基线：`master` / `6a1b0cd72665c5c709f762cd805108427e52921e`；
- 当前方案修订分支：`codex/runtime-artifact-optimization`；
- 该基线提交只包含 `xjskp-sync-multi-next` 的源码、测试和规格文档，排除了兄弟目录删除、`.codebuddy`、`.qoder` 和 `client-analysis` 本地产物；
- 基线提交前 `npm run check` 通过；`npm test` 在 182.7 秒工具上限内未完成并因终止产生 EPIPE，不得记录为全量测试通过；
- 前次方案审计结论为 Needs Revision；本轮已补齐 Pre-Task 0 文档规则，但在用户重新确认前仍不修改业务代码。

## 1. 代码证据

| 观察 | 当前证据 | 对方案的约束 |
| --- | --- | --- |
| 状态产物固定调度 | `inspect-garden-dryrun.mjs` 中缓存状态刷新默认约 5 秒；`writeStatusDocuments` 写 JSON、HTML、Markdown | 优先取消缓存投影的无变化固定写入，不能改变游戏同步节奏 |
| HTML 自身变化 | 生成页面脚本包含 1 秒 `tick` 定时器 | 停止后页面静止必须同时处理浏览器端定时器边界 |
| 异步写入完成语义不足 | Worker 退出前 flush；latest-wins writer 处理原子替换和清理，但不向调用方返回逐目标提交结果 | 首份“可读取完整状态”只能在必要文件确实提交成功后发布 |
| 控制台存在轻重两条读取链 | `app.js` 定时读取 `/api/runtime`，并在若干动作中读取完整 `/status` | 保留轻量运行态，完整状态只允许由 R-07 的五类触发点读取 |
| `/status` 是本地产物读取 | 服务端按磁盘文件生成 ETag 并读取、解析状态文件 | 手动刷新不得被描述成向游戏服务器同步 |
| 停止链等待 Worker | process manager 等待 Worker 退出，Worker 在 `finally` 中 flush | 停止成功返回前必须证明写入资格封口和必要 flush 完成 |

## 2. 生产快照证据

快照仅代表 2026-08-14 核查时点，不把历史存量推断成当前持续故障。

| 项目 | 只读观察 | 结论边界 |
| --- | --- | --- |
| `runtime/status` | 341 个文件，387,660,881 字节 | 当前状态目录体量较大，需要建立基线 |
| 临时文件 | 249 个，约 376.8 MiB；最新时间 2026-08-11 16:30 | 存在历史积压；当前 writer 已有清理逻辑，是否仍增长须用隔离测试证明 |
| `runtime/logs` | 471 个文件，约 1.720 GiB | 只记录，不修改，受 R-03 保护 |
| 活跃状态快照 | 约 10 秒内有 114 个字段变化 | 指纹不能简单覆盖全部序列化字段，必须先区分业务变化和时间/调度投影变化 |
| 退出后磁盘 | 多次采样的 mtime、长度、哈希不变 | 不支持“退出后 Worker 仍在写盘”的推断 |
| 退出后页面 | 倒计时在 2.2 秒内继续变化 | 直接支持 R-05 的页面静止验收 |
| `/status` 样本 | 响应约 62 KiB，首次约 99 ms；未变化时可返回 304 | ETag 已有复用价值，但单次样本不能作为性能目标 |

## 3. 已冻结的实现决策

- 游戏请求、心跳、自动同步、冷却、重试、业务判断和账号隔离逻辑全部保持不变。
- 系统运行日志整体保持不变，包括内容、级别、格式、写入时机、目录和保留策略。
- 先阻止无业务变化时的固定 JSON、HTML、Markdown 重写，不降低权威同步频率。
- 业务变化判定必须排除纯时间、倒计时和调度计数变化，同时必须覆盖所有会影响展示或业务判断的字段。
- 启动首份完整状态只有在最近一次成功同步对应的必要产物全部成功落盘后，才可对控制台声明可读取。
- 完整状态只允许在首次载入、账号切换、账号启动后首份成功落盘、用户手动刷新、浏览器连接恢复五类场景读取一次。
- 稳态只维护轻量运行状态；当前 `/api/runtime` 轮询可作为最小改造起点，具体周期是实现参数，不写成产品需求。
- 断线、会话失效、退出、启动、停止和恢复必须真实显示；具体采用轮询、长连接或其他机制，由 Task 4 的失败测试和现有架构共同决定。
- 停止成功后，服务端写入链和已打开页面都必须静止；不强制预设 `runId`、修订号或事件序号体系。
- 数据拆分不是当前需求。只有测量证明单文件结构阻碍达标且兼容性方案明确时，才能另行提出。
- 历史临时文件只允许先 dry-run 统计；任何清理都需要独立授权和可恢复边界。

## 4. 实施阶段必须用测试回答的问题

以下不是待用户补充需求，而是工程实现必须通过现有代码与测试确定的事实：

1. 首份完整状态的“必要文件集合”究竟包含哪些目标，以及部分失败时如何保持旧成功版本可读。
2. Worker 路径与 process fallback 路径分别以什么结构化状态作为运行态真值，如何避免解析普通日志作为唯一依据。
3. 哪些字段属于真正业务变化，哪些只是时间、倒计时、生成时间或调度投影；字段清单必须由 Task 1 基线和回归测试固化。
4. 浏览器连接恢复的判定、失败状态和一次性完整读取如何实现，且不得形成新的持续完整读取循环。
5. 停止响应、写入 flush、写入资格撤销和页面冻结之间的先后关系如何在竞态测试中证明。
6. 历史临时文件来自旧实现还是当前实现；只能通过隔离目录的增长测试判定，不能从存量数量反推。

## 5. 明确排除的旧方案假设

- 不把 SSE 或任何指定传输协议写成需求。
- 不把 `runId`、`completedSyncRevision`、`equivalentThroughSyncRevision` 或其他元数据名称写成必选设计。
- 不承诺固定 1 秒、2 秒、5 秒、10 秒刷新矩阵。
- 不承诺未经基线证明的 90% 降幅、固定内存阈值或固定文件数阈值。
- 不修改普通日志批量、缓冲、保留和清理策略。
- 不默认拆分账号 JSON，不删除或改变既有字段语义。
- 不把“页面文字变化”直接认定为“磁盘仍在写入”。

## 6. 风险与验证边界

- 业务指纹遗漏字段会漏写重要状态；包含纯时间字段又会退化成持续重写。
- 首份状态若在部分文件提交前发布，会让控制台读到跨版本或不完整数据。
- 停止链若先返回成功再封口，可能出现响应后的尾部写入。
- 轻量运行态若没有显式失败和恢复状态，控制台可能把陈旧缓存冒充实时状态。
- 只验证 Worker 路径会遗漏 process fallback 的行为差异。
- 真实多账号、停止和断线验收会影响运行账号，必须在另行授权后执行；离线测试通过不能代替该验收。

## 7. Pre-Task 0 阶段操作边界（历史记录）

- Pre-Task 0 阶段只冻结文档。
- 未修改业务代码，未执行产品测试。
- 未启动、停止、恢复或重启服务及账号。
- 未删除日志、状态文件或临时文件。

## 9. 2026-08-14 Task 1 离线护栏与基线夹具

### 9.1 新增内容

- `work/runtime-artifact-baseline.mjs`：只在内存中记录离线夹具指标，不读取正式 `runtime`，也不访问账号凭据。
- `work/runtime-artifact-baseline.test.mjs`：
  - 扫描生产 `.mjs`（排除测试与 `game-pkg`/`game-pkg-latest`），验证 55 个游戏接口引用与 `AUTOMATION_GAME_CONTRACT` 的 55 项完全一致；
  - 验证 `requestSync` 的接口/参数/token/context 转发、心跳调度和 WebSocket 错误分类源代码护栏；
  - 验证系统日志 tee 仍同时写入 `AUTO_PLANT_LOG_PATH` 并保留 console 原调用；
  - 验证产物、完整读取、生命周期、请求重试/失败和日志指标可重复记录。

### 9.2 夹具自检快照

同一离线固定时钟和固定输入的自检值：

| 指标 | 值 |
| --- | ---: |
| 产物构建次数 | 3 |
| 逻辑写入字节 | 195 |
| 实际替换次数 | 9 |
| 最大外围队列长度 | 1 |
| 完整读取次数/文件数/解析次数 | 1 / 2 / 2 |
| 完整读取响应字节/渲染次数 | 256 / 1 |
| 首次完整落盘事件到 DOM | 40 ms |

这些是夹具自检数值，不是正式 runtime 的 RSS、heap、磁盘或性能结果；Task 6 必须用同一夹具接入改造前后可比样本后再测量。

### 9.3 验证结果和边界

- `npm run check` 通过。
- Task 1 及既有直接护栏：35/35 通过。
- 心跳、权威快照、资产同步、状态刷新失败、重连重试和状态快照失败链：14/14 通过。
- 目标范围 `git diff --check` 通过。
- 完整 `inspect-garden-cycle.test.mjs` 曾因 120 秒工具上限超时并产生 EPIPE；未将其记录为通过，也未因该次超时修改测试。
- 没有启动/停止/重启正式服务，没有改变 active/desired 账号，没有清理真实状态、日志或临时文件。

### 9.4 Task 1 后续风险

- 当前新增的是稳定护栏和可复用的离线指标收集，不等于已经取得正式运行性能基线或达成性能目标。
- 生产接口引用集合护栏不替代每个业务分支的真实请求参数/响应语义测试；现有业务测试仍需在 Task 2～6 回归。
- Task 2 必须先解决 `latest-atomic-writer` 逐目标提交真值，再允许任何成功指纹驱动的写入抑制。

## 8. 2026-08-14 Pre-Task 0 复核快照

### 8.1 分支和代码身份

- 当前分支：`codex/runtime-artifact-optimization`。
- 当前 HEAD：`2a54b3f2528fbee0b1bcec44aca8cc616fdc6e14`。
- `git merge-base HEAD 6a1b0cd72665c5c709f762cd805108427e52921e`：`6a1b0cd72665c5c709f762cd805108427e52921e`。
- 冻结需求 `requirements.md` 未修改；本轮只修改 `spec.md`、`tasks.md`、`acceptance.md`、`progress.md`、`notes.md`。
- 相关源码 SHA-256（本轮文档审计读取时）：

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `work/inspect-garden-dryrun.mjs` | 486726 | `952ED2D4D1F20919D40F79A5631CFDBD642F6E733DDD44F065B6D9B838A89A49` |
| `work/status-artifact-writer.mjs` | 1556 | `EA8C875031D29EF638A43900106B094460D04DFBA80F21084AA2A5DC34723EF6` |
| `work/system/latest-atomic-writer.mjs` | 3131 | `85E285B49BADDD655B61CFC4BA7F42E782B39C00F458DAF6520B8DD378FC4650` |
| `work/system/automation-worker.mjs` | 5877 | `CDEA13713590CF58B42A2F6A352B4CDF4CC1906EF94BB55C67629681FC195404` |
| `work/system/process-manager.mjs` | 76280 | `1DC72BBC0D00372BD967837C17953A485C86E5DBE0C8150D3B7DBD190CDCB2B5` |
| `work/system/server.mjs` | 59854 | `7E73DEFCF3210C467BBDF43FC7F4F728339E6ACA61AF3C4B0A58198AE70A81C9` |
| `work/system/public/app.js` | 101509 | `2E983CFADB79AFAD0509F9FFCAEE758C2CF9CFDAFCE593476F140BFB6E4E0F3F` |
| `work/system/public/index.html` | 16126 | `8CB1453CD4E88B996F395D9E7742E73DE6F04D6ED80551891B3AD32DCA292575` |

> `work/system/public/app.js` 的上表哈希必须以命令输出为准；录入时若发现字符错误，先修正文档再执行 Task 1。业务代码哈希不作为永久版本号，Task 1 开始前必须重新采集并保存。

### 8.2 当前运行实例只读快照

采集时间：2026-08-14 14:31（Asia/Shanghai）；只读 GET `http://127.0.0.1:43722/api/runtime`，没有启动、停止、重启、恢复或账号业务请求。

- `instanceId=81ec0a27-2abb-464b-9d3e-ef46d99f0445`，`pid=34576`，`port=43722`，lock `lifecycle=ready`，服务启动时间 `2026-08-13T09:50:41.605Z`。
- `runningCount=2`，`maxParallelTasks=3`，active tasks 为 `2088412652822060` 和 `2088802400753333`，均为 `worker`、`startupState=ready`。
- active/desired 快照：`2088412652822060` 为 `desiredState=stopped`、`recoveryStatus=blocked`、`lastReason=startup-not-ready`；`2088802400753333` 为 `desiredState=running`、`recoveryStatus=running`。该快照只记录并发现场，不据此推断因果，也不执行恢复。
- `runtime/status` 递归统计：347 个文件、387,672,781 字节；其中候选临时/残留文件 249 个、376,788,146 字节。
- `runtime/logs` 递归统计：477 个文件、1,732,229,383 字节。依据 R-03，本需求不改变日志。
- 以上是 14:31 的现场快照，不能与早先 341/387,660,881 的快照拼接成增长率，也不能把存量临时文件直接认定为当前持续泄漏；Task 1 必须用隔离目录测试确认。

### 8.3 审计结论和实施约束

- `writeStatusDocuments()` 以当前 `syncValue` 生成 garden 三文件，并由 `writeStatusArtifacts()` 顺序提交；`logOrderStatusParsed()` 单独提交 `order-status.json`。因此首份可读取状态必须按 garden/order 分链证明，不能只看一个 JSON 或统一 ETag。
- `latest-atomic-writer` 当前 `flush()` 等待队列完成但不向调用方返回逐目标提交结果；`automationReady` 可在 Worker 的异步队列最终提交之前发布。Task 2 必须先补提交真值，Task 3 再消费它发布首次完整落盘。
- `waitWithOnlineHeartTick()` 当前同时维护 `onlineHeartbeat`、`authoritativeSnapshot`、`assetSync`、`statusArtifact` 等调度模块；Task 2 只取消无业务变化的用户级投影构建，不得减少或改写心跳、权威同步、资产同步、订单生成等游戏/业务调度。
- 控制台 `refreshLive()` 当前并行请求 `/api/runtime` 与选中账号 `/status`；`refreshAll()`、账号动作和启动确认也会读取完整状态。Task 4 必须按 R-07 五类触发重划边界，并保留迟到响应代次保护。
- 独立 HTML 当前含 meta refresh 和 `setInterval(tick, 1000)`；控制台账号专属动态与独立 HTML 必须分别清理，不能只停止磁盘写入。

### 8.4 证据边界

- 本轮代码阅读和本地 GET 只能证明现有结构、现场快照和修改前护栏，不能证明任何优化已经实现，也不能证明真实账号或服务行为达标；Task 1 的离线护栏结果见第 9 节。
- 既有运行实例仍由用户控制；本轮没有重启或改变其状态。真实长时间性能、停止竞态和浏览器人工验收仍需另行授权。
- 文档审计当时不等于 A27 通过；用户已在本轮重新确认，A27 当前结果见 `acceptance.md`。

## 10. 2026-08-14 Task 2 提交真值与写入抑制

### 10.1 实现决策

- `latest-atomic-writer` 的每次 `enqueue()` 都返回逐目标 ticket；终态包括 `committed`、`failed`、`superseded`、`unknown`，`flush()` 返回本轮结果集合。
- 只有原子替换成功，或读取目标后确认内容已相同，才返回 `committed` 并推进成功指纹。重命名失败、提交结果不明、队列中被最新内容替代时不推进指纹。
- garden 三文件和 order JSON 分别使用同一次业务投影的规范化指纹；剔除 `updatedAt`、调度计数、倒计时/剩余秒数字段，保留库存、订单、资源、状态文本、成熟/恢复边界和停止状态等业务字段。
- 同一指纹在同步 writer 与 Worker 异步 writer 都保留最终写入防线；Worker 通过临时文件指纹侧信道把业务指纹传入异步队列，不能因同步拦截返回就提前宣称提交完成。
- `waitWithOnlineHeartTick` 删除固定 `statusArtifact` 投影调度，保留心跳、权威快照、资产同步和订单生成等业务调度；业务刷新仍生成投影，最终 writer 再抑制无业务变化的替换。

### 10.2 证据和边界

- 定向测试、真实临时目录 hash/mtime/rename/逻辑写入计数和状态刷新场景已通过；未启动或操作正式服务、账号和真实运行产物。
- Task 2 证明的是离线/隔离 writer 语义和既有测试夹具中的行为，不证明首次完整落盘、停止后迟到写入、控制台完整读取边界或真实运行性能。
- 业务指纹的字段清单是当前产物结构的最小实现边界；若后续新增影响业务判断或展示的字段，必须同步补充指纹测试，不能默认依靠时间字段触发写入。
- 当前工作区仍有用户/外部流程已有的兄弟 checkout 删除、运行产物、分析目录和规格文档改动；本轮未恢复、清理或覆盖这些范围。

### 10.3 Task 3 门禁

- 下一步只做首次完整落盘真实性和停止写入封口；先写失败测试，再消费 Task 2 的逐目标结果。
- 在 Task 3 完成前，不得把 `automationReady`、运行中状态或单链成功当作 garden/order 两链均已完整落盘。

## 11. 2026-08-14 Task 3 首次完整落盘与停止封口

### 11.1 实现决策

- `runtime-artifact-completion.mjs` 只消费 Task 2 的逐目标结果，不引入特定元数据体系；garden 的必要集合是 `garden-status.json/html/md`，order 的必要集合是独立的 `order-status.json`。
- 每条链只有在本次结果中所有必要目标均为 `committed` 时才为 `complete`。`failed`、`superseded`、`unknown`、缺目标或旧文件存在均保持未就绪，并记录缺失/失败目标。
- Worker 不再把普通 `automationReady` 日志作为异步提交完成的唯一依据；它等待首个 garden 完整结果后才发布结构化 ready，否则发布 `automationArtifactNotReady`。active-task 同时记录 garden/order 分链结果和未就绪原因。
- Worker 退出时先 flush 当前排队写入，再关闭写入资格；停止后的 rename 明确返回 `superseded`，process fallback 只清理约定的状态临时文件，保留无关文件。

### 11.2 证据和边界

- 失败优先回归先证明了缺少 completion 汇总和 stopped rename 被误记为 committed 的现状；实现后 Task 3 定向回归 104/104 通过。
- `npm run precheck`、`npm run check` 和目标范围 `git diff --check` 通过；绿色包计划已纳入 `runtime-artifact-completion.mjs`。
- 这证明的是 Worker/进程 fallback、隔离 writer 和停止链的结构化语义，不证明正式服务、真实账号、浏览器页面或性能 Gate；`npm test` 本轮尝试但超过 240 秒工具上限未完成，未取得完整汇总。
- 现有 fake-worker 兼容测试仍可直接发送结构化 ready；真正的异步 Worker 路径已经改为等待完整 garden 提交。后续如要收紧所有测试入口，必须先补齐对应结构化提交夹具，不能靠删除兼容路径掩盖证据缺口。

### 11.3 Task 4 门禁

- Task 3 已完成；下一步只允许进入控制台轻量状态与五类完整读取。
- 不得把本次离线回归当作正式运行性能结论，也不得在未授权情况下启动、停止、恢复或重启服务/账号，或清理正式 runtime 文件。

## 12. 2026-08-14 Task 4 控制台轻量状态与五类完整读取

### 12.1 实现决策

- 控制台稳态 `refreshLive()` 只请求 `/api/runtime`；不再在 5 秒轻量轮询中读取选中账号 `/status`。
- 完整读取由五个显式触发值标记：`first-open`、`manual-refresh`、`account-switch`、`first-complete`、`browser-reconnect`。每次请求同时携带 `generation`，账号切换或刷新后的迟到响应不能覆盖当前选中账号。
- start 的运行确认只接受本次运行 garden 首次完整落盘后的 ready 语义；ready 前只刷新轻量/账号列表状态，完整投影在 `first-complete` 触发点读取一次。
- 轻量传输失败写入可见的 `runtimeTransport=offline`，页面显示“状态不再实时”；首次恢复先更新轻量状态，再为当前账号执行一次 `browser-reconnect` full read，后续成功轮询不再重复读取。
- 服务端 full status 保留完整 `gardenStatus/orderStatus/logs` 兼容字段，同时补充 `projection`、`revision` 和 `readMeta`；客户端使用 projection，来源通过 readMeta 展示。
- 完整读取失败清空当前账号的最新 projection，保留 trigger/generation/source/status=failed 元数据；这保证旧文件不会被显示为本次最新成功结果。

### 12.2 失败优先证据与验证

- 实现前新增回归按旧实现失败：稳态请求了 `/api/profiles/p1/status`；首次打开没有 `full=1`；传输失败显示“暂无状态”；普通动作额外读取 profile status；服务端 full 响应缺少 projection/read metadata。
- 实现后 `node --test work/system-public-app.test.mjs work/system-server.test.mjs` 为 85/85，通过稳态、五类触发、恢复去重、普通动作、启动后首次完整落盘、失败清理、账号切换、代次边界和服务端 full 兼容覆盖。
- `npm run precheck`、`npm run check`、目标范围 `git diff --check` 通过。未启动、停止、恢复或重启服务和真实账号，未清理正式 runtime 产物。

### 12.3 证据边界与下一步

- 当前结果证明离线 fake DOM/服务端夹具中的读取边界和可见失败语义，不证明浏览器真实页面、正式 runtime 延迟、性能 Gate 或真实账号行为；全量 `npm test` 仍未执行。
- Task 4 已完成；下一步只做 Task 5 的独立 HTML 与控制台账号专属倒计时/订阅停止，先写稳定失败测试，不进入 Task 6。

## 13. 2026-08-14 Task 5 页面静止与订阅清理

### 13.1 实现决策

- 页面生命周期由生成上下文决定：终止、会话失效或退出状态直接生成静态终止页，不输出 meta refresh、倒计时 DOM 查询或定时器脚本。
- 运行态独立 HTML 保留已有绝对时间倒计时和 meta refresh，但新增页面实例自己的 compact lifecycle status 读取：`/api/profiles/:id/status?full=0`。该读取只用于判断停止，不读取 `full=1` 或完整 JSON 来维持倒计时。
- 页面收到终止状态后清除倒计时 timer、生命周期 timer 和 meta refresh，并设置终止标记；生命周期读取失败不把未知状态猜测成已停止，也不启动完整轮询。
- 控制台不新增账号专属 timer；既有唯一 5 秒 `guardedRefreshLive` 只请求 `/api/runtime`，账号完整 projection 仍由 Task 4 的五类触发控制。一个账号的页面清理不触碰其他账号的全局链。

### 13.2 失败优先证据与验证

- `work/status-page-stop.test.mjs` 先在旧实现上因终止页仍含 `<meta http-equiv="refresh">`、`.countdown` 查询和 `setInterval(tick, 1000)` 失败；实现后 3/3 通过，覆盖终止生成页、运行页 compact 订阅和打开页面收到停止后的两类 timer 清理。
- `work/system-public-app.test.mjs` 新增唯一全局 timer/无 profile-local timer 护栏，整套 53/53 通过；`work/system-server.test.mjs` 33/33，`work/automation-stop.test.mjs` 15/15。
- `npm run precheck`、`npm run check`、`git diff --check` 通过。`inspect-garden-cycle.test.mjs` 本轮运行约 100 秒无 TAP 输出后主动终止，未计入通过。

### 13.3 Browser 和运行边界

- Browser 只读基线已检查控制台身份、DOM、截图和 error/warn 日志，结果正常；首次 Browser webview attach 超时后重新创建 tab 成功，未使用 Playwright 兜底。
- 当前 loopback 服务有两个真实账号运行；未点击停止、未切换运行态、未重启服务。真实停止后的浏览器人工验收仍需要单独授权，离线 VM/HTML 回归不替代该验收。
- Task 5 证明页面脚本和控制台订阅边界，不证明正式 runtime 的停止延迟、长时间性能或 P2 性能目标。

### 13.4 下一步

Task 5 已完成；下一步进入 Task 6，使用 Task 1 同口径测量内存、临时文件、事件循环和整体回归。历史临时文件清理和真实账号操作仍不在默认授权内。

## 14. 2026-08-14 Task 6 离线测量与 dry-run

### 14.1 新增只读诊断夹具

- `work/runtime-artifact-task6.mjs` 提供三类能力：Task 1 同口径固定投影/优化后离线对比、显式 runtime 路径下的 `.tmp` 递归清单、RSS/heap/事件循环延迟采样。
- `work/runtime-artifact-task6.test.mjs` 覆盖业务/日志/完整读取指标保持一致、dry-run 不删除文件、资源指标结构完整。
- 新文件 SHA-256：`runtime-artifact-task6.mjs=6636501803DDB04D98C1CF6290E658161A29BC817675A561C7651486FE6C0D11`；`runtime-artifact-task6.test.mjs=8448CB72C3D8494251C1CD97D0719A7DAEC249195A8FAFF25B367436E411EAF7`。

### 14.2 同夹具前后结果

| 指标 | Task 1 固定投影基线 | Task 6 优化后稳态 | 解释 |
| --- | ---: | ---: | --- |
| 产物构建次数 | 3 | 0 | 无业务变化时不再由固定周期构建 |
| 逻辑写入字节 | 195 | 0 | 同一离线快照 |
| 实际替换次数 | 9 | 0 | 同一离线快照 |
| 完整读取 | 1 次/2 文件/2 解析 | 1 次/2 文件/2 解析 | 首次打开触发保持 |
| 首次完整落盘到 DOM | 40 ms | 40 ms | 夹具事件保持 |
| 游戏请求 | 1 次 `gs.usr.heartTick` | 1 次 `gs.usr.heartTick` | 不改变游戏链 |
| 系统日志 | 1 条/29 B | 1 条/29 B | 不改变日志链 |

以上是隔离夹具结果，不是正式服务的长时性能结果，也不构成 P2 达标结论。

### 14.3 当前 runtime 只读快照与临时文件 dry-run

- 采集时间：`2026-08-14T17:29:06.9781356+08:00` 附近；当前分支 `codex/runtime-artifact-optimization`，HEAD `2a54b3f2528fbee0b1bcec44aca8cc616fdc6e14`，共同祖先仍为 `6a1b0cd72665c5c709f762cd805108427e52921e`。
- 服务只读状态：`instanceId=81ec0a27-2abb-464b-9d3e-ef46d99f0445`，PID `34576`，端口 `43722`，`runningCount=1`；`2088412652822060` 为 running，`2088802400753333` 为 stopped。
- `runtime` 下 `.tmp` 共 251 个、376,788,399 B：`status` 249 个/376,788,146 B，`system` 2 个/253 B，`logs/accounts/settings/unknown` 均为 0。
- 所有候选均输出 `retain-until-authorized`；安全删除列表为 0，人工复核候选为 251。即使当前 mtime 均满足“超过 24 小时”的 likely-stale 启发式，也没有活动 writer、进程归属和停止后封口的独立证明，不能据此删除。
- dry-run 完成后复查目标文件仍存在；没有执行 `Remove-Item`、`fs.rm` 或任何清理动作。

### 14.4 同类入口覆盖清单

- 账号/运行状态：`accounts`、`settings`、`system/desired-runs`、`active-tasks`、`last-task-exits`、`experience-guards`。
- 用户产物：每账号 `status`（garden JSON/HTML/Markdown、order JSON、team-orders）和 `logs`；系统日志行为按 R-03 保持不变。
- 页面/读取：独立 HTML 的倒计时和 compact lifecycle `status?full=0`；控制台唯一全局 `/api/runtime` 轻量 timer；完整 `/status` 只由五类 trigger 读取。
- 写入/队列：latest-wins writer、atomic rename/retry/flush、Worker 退出封口、process fallback 临时文件；本轮没有减少 Buffer 复制。
- 页面和控制台脚本、缓存、队列的扫描结果已由源代码护栏和定向回归覆盖；无文件拆分实施。

### 14.5 全量回归边界

- `npm run precheck`、`npm run check`、Task 6 定向回归 16/16、`git diff --check` 通过。
- 两次 `npm test` 完整执行均退出 1：一次 1433 项/1431 通过/2 失败，另一次 1433 项/1427 通过/6 失败。失败集合随并行共享夹具变化，`game-code-compatibility.test.mjs` 单独 5/5、process fallback 单独 1/1 通过。
- `system-ui-copy.test.mjs` 的 `console monitor maps queue aliases and shows waterwheel and satin material data` 单独失败，稳定断言 `app.js` 必须含 `remainingText`；当前实现已将相关展示模块化。该 UI 断言修复不属于 Task 6，保留为后续独立任务。

### 14.6 当前结论

Task 6 已完成离线测量、临时文件 dry-run 和同类入口清单，但全量测试门禁未通过；性能 P2、正式长时运行和真实浏览器停止流均未确认。保持 `Task 6 Partial / Full Regression Blocked`，不得将当前结果表述为全量回归或性能目标通过。

## 14.7 2026-08-14 Task 6 回归收口

- 修正 `work/system-ui-copy.test.mjs` 的过时断言：展示字段由 `work/system/public/special-order-view.js` 提供，因此测试改为验证该模块的 `remainingText`/`formatStatus`，并对齐队列视图实际使用的“丝绸状态/建材状态”标签；未改变生产代码。
- `work/system-ui-copy.test.mjs` 定向回归 20/20 通过；Task 6/基线/完成状态/指纹/停止页定向回归仍为 16/16 通过。
- `npm test -- --test-reporter=dot` 全量回归退出码 0；长耗时 `work/inspect-garden-cycle.test.mjs` 已完整运行约 383 秒并通过。之前的 300 秒超时是工具时限，不是测试失败。
- `npm run precheck`、`npm run check`、`git diff --check` 通过；2026-08-15 已按授权启动、采样并停止两个真实账号，未删除 runtime、日志或历史临时文件。
- 当前仍未执行真实浏览器停止流；稳态和停止已有现场证据，启动 17.3 秒是否满足“迅速”仍待用户确认，Task 6 保持 `Partial / Performance Gate Pending`。

## 14.8 2026-08-15 P2 现场采样与默认并发上限修复

- 用户明确 P2：所有自动任务无卡顿，启动循环和停止任务迅速响应；同时授权多账号长时采样，并指出默认账号在线上限不合理。
- 历史根因：`work/system/process-manager.mjs` 的默认 `DEFAULT_MAX_PARALLEL_TASKS=3`，由 `start-admission.mjs` 和 `server.mjs` 执行；打包 README 也宣传“默认最多 3 个账号”。
- 修复：未配置 `XJSKP_MAX_PARALLEL_TASKS` 时不设上限并以 `maxParallelTasks=null` 对外表达；显式正整数仍限流；批量启动改为并行等待，避免多账号启动串行叠加；重复启动、显式限流和 recovery 重试语义保留。
- 定向回归 106/106 通过；串行全量 `npm test -- --test-concurrency=1 --test-reporter=dot` 退出码 0。
- 正式现场实例 `804aefc1-f8ff-4c39-9f53-1abd75ad8ea1`、PID `23900`：两个已验证账号连续约 4 分钟均保持 `ready/running`，进度步骤和 `lastProgressAt` 持续变化；无退出、无 recovery、无运行数下降。
- 最终代码批量启动响应约 17.3 秒，批量停止响应约 2.5 秒；停止后两个账号 desired state 均为 stopped，服务保持运行。17.3 秒是否满足“迅速”保留给用户最终判定，不自设阈值。
