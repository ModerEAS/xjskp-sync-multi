# 状态存储评估：现在要不要把 JSON 换成 SQLite（2026-12-21）

Status: Draft（只读评估，不改业务代码、不改默认值、不迁数据）
任务：Task-118；执行：sqlite-eval；实测时间：2026-12-21 17:20–17:52（Asia/Shanghai）

> 说明：本文是方案与评估，不是已批准的改动。用户说的“全链路”在本文里按「完整自动化流程」来写。按 AGENTS §4.1，目标、统计方法、结论与依据（代码 / 配置 / 实测 / 仍缺）、步骤与数据来源、实机请求预算、待定项与风险均分开写。
> 脱敏：账号只写「测试号（9905）」「主号（4405）」；不写完整账号编号、本机绝对路径、凭据或原始日志内容。原始采样数据只留在未跟踪的 `runtime/tmp/sqlite-eval/`，不进 docs。

## 0. 一句话结论

**现在不做「把现有 JSON 全部换成 SQLite」的整体迁移；先做 JSON 自身的减负（去掉重复全量重写，预计能把写盘量降一个数量级）；SQLite 只建议作为「历史明细 + 以后新增的本地账本」的按账号小库试点，不替换配置、账号、状态快照和进程协调文件。**

- **是否**：不全量迁。当前真正需要跨重启保存、且会被拿来「判断」的状态很少、很小（每个账号几 KB 量级）；写盘量的大头（实测 240 秒 65.2 MB，约 0.98 GB/小时）来自给人看的状态快照和统计明细，而不是判断所必需的状态。
- **何时**：当下面任一条件成立，就值得把对应一类数据切进 SQLite：
  1. 「完整自动化流程」新增的本地账本达到 2 类以上，且需要跨天查询/汇总（例如每日订单计数、里程碑领取、培育分享、动作/冷却记录混在一起查）；
  2. 需要保留的测量/动作明细超过现有上限（当前只留最近 100 次收获、20 轮、7 天），或要靠历史数据做比较/仿真；
  3. 同一账号出现两个以上写方（循环 + 手工单轮 + 控制台写状态）需要事务或明确互斥；
  4. 需要「多发一次请求」级别的两阶段落盘跨多张记录保持原子（当前靠分散的 pending 文件/字段）。
  目前 1–3 都还没到硬门槛；4 只有少数领取路径在用，JSON 已能兜住。Task-115（培育成功分享）、Task-116（每日订单计数与里程碑）正在新增两类小账本，是最近一次适合决定「要不要顺手试点 SQLite」的窗口。
- **怎么迁（若批准试点/迁移）**：只把「追加型历史/新账本」放进 `runtime/state/<账号>.sqlite`（WAL、每账号一个库、单写者 + 控制台只读）；现有 `garden-status.json` / `order-status.json` 继续作为控制台读取的状态快照保留；旧小账本可后置迁移。分阶段方案见 §4。

## 1. 目标、统计方法与边界

### 1.1 目标

回答三个问题：① 现在状态实际放在哪里、有多大、写得多频繁；② 在本项目「零依赖、绿色包、单分支、无外部服务」的约束下，内置 `node:sqlite` 是否可用、有什么代价；③ 面对接下来「完整流程」还要新增的判断状态，JSON 会不会成为瓶颈，应该现在迁、先试点、还是先做别的。

### 1.2 统计方法（口径）

- **体积**：运行结束后文件的实际字节数；运行中的大小按采样时刻记录。
- **写入次数与写盘字节**：测试号循环运行期间，对它的状态文件每 20 ms 读一次文件大小与修改时间（只读 stat）；大小或修改时间变化记一次「写入」，该次新文件大小计入「写盘字节」。**没有计入**同目录临时文件、日志追加和操作系统缓存/落盘细节，因此写盘字节是「目标文件被重写的字节数」的近似下界；极短间隔内的多次写入可能被合并成一次，写入次数也是下界。
- **周期**：以日志中 `orderStatusParsed` 等带 `cycle` 的事件和落盘文件为准；一轮约 46 秒（见 §2.2）。
- **日志事件**：直接统计测试号 17:04:44 那一轮循环的日志文件（53,145 行）。
- **单文件重写耗时**：在 `runtime/tmp/sqlite-eval/` 内对当前文件副本做 10–15 次 JSON 序列化 + 写临时文件 + 改名，取平均；不是线上计时。
- **SQLite 探针**：在 `runtime/tmp/sqlite-eval/` 下建独立测试库，验证导入、WAL、并发读写、崩溃回滚、备份与类型解析；不碰线上数据。

### 1.3 边界（本次没做什么）

- 只读：**没有调用控制台 HTTP 接口、没有发游戏请求、没有写测试号状态文件、没有重启或停止任何服务**。测试号循环按原约定在 17:40:30 自行停止（我们只观察和读文件）；17:41 检查时只剩控制台服务进程。
- 没改业务代码、没装依赖、没建分支/工作树、没 commit/push。
- 没跑全量测试/门禁；只做了 `node:sqlite` 的独立类型解析探针。

## 2. 现状量化

### 2.1 状态放在哪里（两个账号对比）

先说清分类，避免把「展示快照」误当成「判断状态」：

- **判断/账本类**：会影响「发不发请求、还能不能领、今天领过没有」的状态。真正跨重启保存的只有下面几个小文件；大量冷却表、已领集合、动作流水（最近 50 条）仍在内存 `automationState` 里，重启即空，业务真相在游戏服务器。
- **展示/统计快照**：给人看、可重算的状态文档与统计明细，不是请求判定的输入。当前体积和写盘量主要在这里。
- **进程协调/运行态**：任务入队、心跳、锁、停止标记等，重启后由控制台/任务管理器重建。

| 文件（测试号 9905，17:40:30 终值） | 大小 | 内容 / 字段证据 | 写入时机 |
| --- | ---: | --- | --- |
| `runtime/status/<测试号>/garden-status.json` | 690,864 B | 状态投影。`runHistory` 在 17:40 已占 292,405 B（82 条顾客检查 238,152 B + 26 条处理 54,253 B）；其余为 `inventorySorted`、`summary`、`measurements`、`specialOrders`、`moduleHealth`、`landRows` 等 | 每轮结束 `work/inspect-garden-dryrun.mjs:1202` + 等待期间每 30 秒权威快照刷新（`:686-699`，`work/automation-session-ws.mjs:306-313` 默认 30 秒）+ 启动/停止/异常 |
| `runtime/status/<测试号>/garden-status.html` / `.md` | 70,871 / 37,441 B | 同一次状态生成的页面/Markdown | 与 garden-status.json 同批写入 |
| `runtime/status/<测试号>/order-status.json` | 453,203 B | 订单状态投影；同样内嵌一份 `runHistory`（停止时 235,970 + 54,253 B） | 每次 `orderStatusParsed` 后写 `work/order-status-log.mjs:118-132,165`；一轮平均 8.6 次（最少 3、最多 17） |
| `runtime/status/<测试号>/yz-call-daily.json` | 85 B | 为紫打call 每日账本：`batchId/dayKey/ok/atMs` | 当天第一次尝试时写一次；`work/act-yz-call-line.mjs:49-60` 直接 `writeFile`（非原子、失败只告警） |
| `runtime/status/<测试号>/customer-order-flower-currency-history.json` | 221 B | 顾客订单花币历史最大奖励：`accounts.<账号>.historicalMaxReward` 等 | 值变化时写；`work/customer-order-flower-currency-history.mjs:177-191` 唯一临时文件 + 改名，`:193-230` 另有 `wx` 锁文件 + 进程存活判断 |
| `runtime/system/loop-measurements/<测试号>.json` | 315,080 B | 循环实测统计：`recentHarvests` 100 条 125,374 B、`recentRounds` 20 条 36,712 B、`byFlower` 4,906 B、`recentDays` 4 天 1,561 B、`recentCardGains` 854 B、`totals` 1,003 B（累计 4 天 700 次收获） | **每一次统计变化就整文件重写**：`work/loop-measurements-runtime.mjs:79-94`（`observe` 变化即 `persist`）、`:96-105`（每次收获 `recordHarvestAction` 必写）、轮初/轮末；上限见 `work/loop-measurements.mjs:18-22`（7 天 / 20 轮 / 100 次收获） |
| `runtime/system/level-up-share-rewards/<测试号>.json` | 1,134 B | 升级分享账本：`claims` 7 条、`pending:null`；请求前写 pending、成功后转 claims | 升级变化/领取时；`work/level-up-share-reward.mjs:161` 唯一临时文件 + 改名；两阶段设计见 `docs/specs/2026-12-09-claim-idempotency/spec.md:48-70` |
| `runtime/system/experience-guards/<测试号>.json` | 1,698 B | 经验保护状态：`armedLevel/ceilingLevel/breached/lastAuthoritativeLevel/...`；旁边 `.initialized.json` 101 B | 每次动作前刷新（日志 46 轮共 700 次 `experienceGuardRefreshBeforeAction`，240 秒采样 166 次写入）；另有 `.settlement-pending.json` 两阶段文件（`work/experience-guard-state-store.mjs:80-94`） |
| `runtime/system/waterwheel-buckets/<测试号>.json` | 224 B | 水车桶状态：桶数量、下次生成时间 | 水车刷新/收桶时；唯一临时文件 + 改名（`work/waterwheel-bucket-state-persist.mjs`） |
| 花艺首次分享账本（已实现；截至采样没有该目录/文件，未观察到写入） | — | 约定路径 `runtime/system/flower-art-share/<账号>.json`，含 pending 与尝试记录 | `work/flower-art-first-share-state.mjs`、`work/flower-art-first-share-reward.mjs`；请求前写 pending |

内存里的判断状态（`work/automation-state.mjs`，重启即空）：福利宝箱/每日任务/邮件/视频订单/视频分享/居民订单里程碑等失败冷却表、签到/等级奖励/任务宝箱/花艺达档等已领集合、最近 50 条动作流水、`runHistory`、状态文档上下文缓存。服务器同步包是业务真相；重启后靠重新同步和服务器账本兜底。

进程协调/其他文件（测试号）：`runtime/system/active-tasks/<测试号>.json` 2,080 B（运行中每 ~0.3 秒更新）、`inflight/<测试号>.json` 322 B（每次请求开始/结束写，4.2 次/秒）、`desired-runs` 312 B、`last-task-exits` 约 1 KB、`server.lock.json` 465 B、`last-stop.json` 457 B、`team-order-stop.json` 108 B。停止后 `active-tasks` 与 `inflight` 已被清理，未发现残留 pending/tmp。

**主号（4405）对照**：目前没有运行中的循环，状态文档停留在 12-07（协调文件 `desired-runs` 在 12-20 更新过）。它的 `garden-status.json` 有 **2,128,905 B**：`inventorySorted` 554,365 B、`uncultivatedInventorySorted` 453,796 B、`runHistory` 159,833 B、`cultivatedInventorySorted` 100,570 B、`plantCandidatesSorted` 20,295 B……；`runtime/status/<主号>/` 合计 3,138,767 B（含 12-04 的 `team-orders/` 约 36 万 B）。说明状态文档大小随账号库存增长，主号一跑循环，全量重写会按 2 MB 级计。文件数对照：测试号 `status` 7 个文件共 1,252,793 B、`system`（不含旧归档/发现备份）9 个文件约 320 KB（其中 loop-measurements 占 315 KB）；主号 `status` 11 个文件共 3,138,767 B，且没有 loop-measurements 文件。

其他目录（非状态，供理解体量）：`runtime/settings/<账号>.json` 各约 1.6 KB（用户可改的开关，绿色包保留）；`runtime/accounts/<账号>.json` 各约 6 KB（凭据相关，绿色包保留，本文不展开）；`runtime/logs` 98 个文件共 149.09 MB（当前这轮日志 5.97 MB / 53,145 行，约 10 MB/小时，追加写，由日志清理脚本按数量清理）；`runtime/game-data` 403 MB、`game-code` 79 MB 为静态数据；`runtime/system/account-reset` 14.3 MB 为 12-02 的旧归档；`runtime/tmp` 5.2 GB（3,488 个历史调试产物，不属生产状态，建议另找时间清理，不影响本评估）。

### 2.2 实测写入压力（关键证据，240 秒采样窗口）

采样窗口：2026-12-21 17:28:34–17:32:34（测试号循环运行中，晚些时候 17:40:30 自行停止）。原始数据：`runtime/tmp/sqlite-eval/watch-1797845314100.json`。

| 目标文件 | 240 秒写入次数 | 240 秒写盘量 | 单次大小范围 | 备注 |
| --- | ---: | ---: | ---: | --- |
| `loop-measurements/<测试号>.json` | **144** | **45,386,104 B（45.4 MB）** | 314,622–315,727 B | 占本轮采样写盘量 69.6%；中位间隔 377 ms |
| `order-status.json` | **32** | **10,315,765 B（10.3 MB）** | 308,531–346,767 B | 占 15.8%；单轮 3–17 次（全轮平均 8.6） |
| `garden-status.json` | 11 | 6,325,756 B（6.3 MB） | 554,235–600,732 B | 占 9.7%；约 27 秒一次 |
| `active-tasks/<测试号>.json` | **761** | 1,572,848 B（1.57 MB） | 2,030–2,085 B | 次数占 35.4%，每次约 2 KB；约 3.2 次/秒 |
| `garden-status.html` | 11 | 701,445 B（0.70 MB） | 61,685–66,142 B | 与 JSON 同批 |
| `garden-status.md` | 11 | 354,952 B（0.35 MB） | 31,021–33,664 B | 与 JSON 同批 |
| `inflight/<测试号>.json` | **1,011** | 287,551 B（0.29 MB） | 254–330 B | 次数占 47.0%；约 4.2 次/秒 |
| `experience-guards/<测试号>.json` | **166** | 278,230 B（0.28 MB） | 1,588–1,691 B | 另有 39 次 `.settlement-pending.json` 建/删 |
| `level-up-share-rewards/<测试号>.json` | 4 | 4,076 B | 1,019 B | — |
| **合计（目标文件）** | **2,151 次** | **65,226,727 B（62.21 MiB / 65.23 MB）** | — | 约 **8.96 次/秒**、**16.3 MB/分钟**、**≈0.98 GB/小时**（十进制；约 933 MiB/小时） |

**单文件写放大**：4 分钟内，loop-measurements 被重写 144 次、写量约是它自身体积的 144 倍；order-status 被重写 32 次、约 30 倍；garden-status.json 11 次、约 11 倍；active-tasks 被重写 761 次，但每次仅约 2 KB。

补充：

- 这 240 秒里还没算：同目录临时文件（每次写入都会先写一个临时文件再改名）、39 次结算 pending 文件创建/删除，以及日志追加（约 10 MB/小时）。
- 日志按数量计：整轮 35.8 分钟、46 轮、53,145 行、5.97 MB；`orderStatusParsed` 397 次（平均 8.6 次/轮，最少 3、最多 17）。
- **按每轮算**：本轮 46 轮共 700 次收获（其中今天 480 次，约 10.4 次/轮）；循环统计每次发生变化就重写 315 KB，是 45.4 MB/4 分钟的主要来源。
- **按整轮估算（不是精确总量，按 240 秒采样速率外推）**：35.8 分钟约写 0.58 GB 状态文件；如果一天跑 10 小时、一个月 20 天，约 200 GB/月/账号（外推值，仅用于判断量级）。
- **单次重写耗时不大**：在当前文件大小下，JSON 序列化 + 写临时文件 + 改名平均为：循环统计 2.91 ms（315,080 B）、garden-status 3.99 ms（690,864 B）、order-status 2.76 ms（453,203 B）；解析分别 2.26 / 1.80 / 1.09 ms。**所以 CPU 不是瓶颈；问题是「写盘字节多、文件小改也全量重写、重复数据越滚越大、历史留不住」。**

增长趋势（同一轮内）：`garden-status.json` 从 17:21:50 的 474,185 B 涨到 17:40:30 的 690,864 B；`order-status.json` 从 17:21:48 的 230,883 B 涨到 453,203 B。原因是 `runHistory` 越攒越大（顾客检查上限 200 条，见 `work/run-history.mjs:19-23,151`；`customerOrderSubmissions` 没有上限，见 `:214`；每条检查约 2.9 KB、每条处理约 2.1 KB），而且**同一份 runHistory 同时塞进 garden-status.json 和 order-status.json 两个文件**（`work/status-document-store.mjs:1540`、`work/order-status-log.mjs:120-130`、`work/order-status-document.mjs`）。到 200 条上限时，仅 runHistory 就约 58 万 B，加上处理记录会更大。

### 2.3 现有并发、崩溃一致性与备份方式

- **原子写**：多数文件用「唯一临时文件 + rename」：`runtime-lock.mjs:302-312`、`loop-measurements-store.mjs`、`experience-guard-paths.mjs:8-12`、`waterwheel-bucket-state-persist.mjs`、`level-up-share-reward.mjs:161`、`flower-art-first-share-state.mjs:121`；状态三件套用固定 `${path}.tmp` + 内容相同则跳过 + 重试改名（`status-artifact-writer.mjs:47-91`）。**都没有在改名前后做 fsync**，进程崩溃不会读到半截文件，但突然断电可能丢最后几次写。
- **两阶段 pending 是分散的**：经验保护是单独文件 `.settlement-pending.json`（`experience-guard-state-store.mjs:80-94`，240 秒实测 39 次建/删）；升级分享是同一 JSON 里的 `pending` 字段（`docs/specs/2026-12-09-claim-idempotency/spec.md:48-70`）；花艺首次分享也是独立 pending；`yz-call-daily` 则是直接 `writeFile`、非原子、失败只告警（`act-yz-call-line.mjs:49-60`）。没有跨文件的原子提交。
- **同账号写方默认只有一个**：控制台用 `server.lock.json` 保证单服务（`runtime-lock.mjs:85-110`）；同一账号启动循环/单轮都要过 `startAdmission.reserve`（`start-admission.mjs:15-32`，`process-manager-reconcile.mjs:141`），已在运行时拒绝重复启动；独立脚本 `run-auto-plant.ps1 -Loop` 会检测其他循环进程（`:54-63`，但 `-ForceLoop` 可绕过），独立 `once/orders` 默认写 `outputs/` 而不是 `runtime/status`。**没有文件级通用锁**：状态三件套用固定 `.tmp` 文件名，若两个进程同时写同一账号的 garden-status，会互相踩临时文件；其余 JSON 最后写者生效。只有顾客花币历史自己实现了 `wx` 锁文件（`customer-order-flower-currency-history.mjs:193-230`）。多账号并行时各账号文件独立，共享的只有服务端的 `server.lock.json`、`last-stop.json` 等。
- **控制台怎么读**：`GET /api/profiles/:id/status` 直接读 `garden-status.json` / `order-status.json`，用 revision/ETag 防重复传输（`server-api-profile-actions.mjs:255-290`）；操作日志是读日志文件解析出来的（`work/system/action-log-service.mjs:3-6`），不是另一份状态库。
- **备份与绿色包**：`.gitignore:2` 忽略 `/runtime/`，实测 `git check-ignore` 对 status/system/settings/accounts/logs/tmp 全部命中，所以状态文件不进 git。重新打包绿色包会 **整目录删除输出目录再重建**（`work/system/package-green.mjs:339-340`），只恢复 `RUNTIME_DIRS_TO_PRESERVE`（`:277-290`）：accounts、status、logs、settings、game-data、game-code、system/desired-runs、system/experience-guards、system/waterwheel-buckets、system/canonical-migration-backups、system/account-reset、system/account-delete。**现有缺口**：`system/loop-measurements`、`system/level-up-share-rewards`、`system/flower-art-share`、`active-tasks`、`inflight` 等都不在保留清单里，重新打包会丢累计统计和分享账本（目前只有 `README-RUN.txt` 笼统提醒升级时保留整个 `system`，与打包脚本不一致）。本次不修，但无论是否上 SQLite 都应补。

## 3. 技术可行性：内置 `node:sqlite`

### 3.1 Node 版本与实验警告（实测）

| 项 | 结果 |
| --- | --- |
| 绿色包使用的 Node（`bin\node\node.exe`） | **v22.22.2**，内置 SQLite **3.51.2** |
| 本机 PATH 的 Node | **v26.14.0**，内置 SQLite 3.54.1 |
| 是否要加 flag | **不用**。v22.22.2 直接 `import { DatabaseSync } from "node:sqlite"` 可用；`--help` 里只有 `--no-experimental-sqlite`（关掉）。Node 22.13 以前才需要 `--experimental-sqlite` |
| 警告 | v22.22.2 启动时会往 stderr 打一行 `ExperimentalWarning: SQLite is an experimental feature and might change at any time`；v26.14.0 没有。实测 `--disable-warning=ExperimentalWarning` 与 `NODE_OPTIONS=--disable-warning=ExperimentalWarning` 都能压掉（不压也不影响功能，但会进日志） |
| 子进程参数 | 控制台启动循环子进程是 `spawn(nodeExe, [nodeScriptPath], ...)`，stderr 直接写进日志（`work/system/process-manager.mjs:216-231`）。如果要用 SQLite，要么在 spawn/启动脚本加警告开关，要么接受每个进程日志多一行非 JSON 警告（是否影响日志解析未端到端验证） |
| 绿色包 | `package-system.ps1:38-76` 优先用仓库的 `bin\node\node.exe`，`package-green.mjs:329` 把它复制成包里的 `bin\node\node.exe`。所以当前打包产物就是 v22.22.2（带警告）；若在某台没有 `bin/` 的机器打包且 PATH 的 Node 低于 22.13，会缺 `node:sqlite` 或需要 flag。`engines` 现在写 `>=22`，若要依赖 SQLite 应评估是否收紧到 ≥22.13，或只认绿色包内置 Node |

### 3.2 零依赖、类型门禁与打包

- `node:sqlite` 是内置模块，不新增 npm 包，不违反零依赖和「不引入外部服务」；仍然是本机文件，不需要数据库服务进程。
- 类型：`node_modules/@types/node` 为 22.20.7，自带 `sqlite.d.ts`；实测 `tsc --noEmit` 探针（`runtime/tmp/sqlite-eval/ts-probe.mjs`）导入 `node:sqlite` 退出码 0。`npm run typecheck` 的 6 个致命错误码里不会因 `node:sqlite` 新增基线；类型门禁基线当前 0（本次没复跑全量门禁；`docs/specs/2026-12-21-daily-inspection/report.md` 记录 12-21 巡检为语法 669 文件、类型 0）。
- 打包：新增的运行时模块必须加入 `work/system/package-green.mjs` 的 WORK_FILES（§18.6 五件套同理）；SQLite 文件、`-wal`、`-shm` 都在 `runtime/` 下被 git 忽略；但 `runtime/state` 或存放 DB 的目录**必须加入 `RUNTIME_DIRS_TO_PRESERVE`**，否则重新打包会连库一起删掉。

### 3.3 WAL、并发、崩溃恢复与备份（测试库实测）

用测试号当时的文件结构另建测试库（`runtime/tmp/sqlite-eval/probe-cap`、`bench`），不碰线上数据：

| 项 | 实测结果 |
| --- | --- |
| 模块导出 | `DatabaseSync`、`StatementSync`、`backup`、`constants` |
| WAL 文件 | `PRAGMA journal_mode=WAL` 后出现 `.sqlite-wal`、`.sqlite-shm`（备份/复制时不能只拿主文件） |
| 读不阻塞写 | 子进程持写事务 1.5 秒期间，另一个连接读 `SELECT count(*)` 耗时 0 ms 成功；WAL 下控制台只读查询可与循环写并行 |
| 写互斥 | 写事务被占时，第二个写方在 `busy_timeout` 内等待，超时报 `ERR_SQLITE_ERROR`、`errcode: 5`（database is locked）；`busy_timeout=500` 实测等待约 628 ms 后报错。**不会像 JSON 那样静默覆盖，但需要调用方处理等待/报错** |
| 崩溃回滚 | 子进程 `BEGIN IMMEDIATE` 插入后直接 `process.exit(1)`、不提交；重开后 `PRAGMA integrity_check = ok`，未提交行 0 条 |
| 备份 | `sqlite.backup(db, 路径)` 可用（备份文件 8,192 B，校验行数一致）；`VACUUM INTO` 也可用。在线备份优先 `backup()`/`VACUUM INTO`；手拷文件要先停系统或先把 WAL 合并 |
| 写入耗时 | 单行提交（WAL、`synchronous=NORMAL`）平均 **0.02 ms**；5 万行一个事务 101.2 ms，库 5,111,808 B（每行约 100 B，含 120 B 左右 JSON 负载） |
| 持久性注意 | `synchronous=NORMAL` 在进程崩溃时安全，但断电可能丢最近提交。若用 SQLite 存「请求前必须先落盘的 pending」，该连接要么 `synchronous=FULL`（更慢，需复测），要么继续用现有 JSON pending |
| 并发前提 | 建议仍保持「每账号一个写进程」，控制台只读；WAL 能承受一读一写，但不是多写者并发系统。若出现手工 `once` 与循环同时写同账号，DB 会明确报忙，比 JSON 静默覆盖好，但仍需启动互斥或队列 |

结论：**技术上可用**，不需要新依赖或外部服务；主要新增成本是 Node 实验警告的处理、打包保留清单、测试/备份/回滚习惯，以及版本下限（22.13+）。

## 4. 需求判断与建议

### 4.1 接下来「完整流程」可能新增哪些状态？放哪里合适？

结合任务板正在做的 Task-115（培育成功分享）、Task-116（今日完成订单数与里程碑领取）、Task-117（资源决策仿真）：

| 可能新增/已有的状态 | 当前在哪 | 是否要本地持久化、量级估计 | 更适合 JSON（小账本/配置/快照）还是 SQLite |
| --- | --- | --- | --- |
| 每日订单完成/提交计数、里程碑领取进度 | 服务端同步字段（`residentBoard.dailyTarget` 等）为主；本地只有内存冷却 `orderMilestoneFailureUntil`；Task-116 若查明服务端不提供，可能新增本地每日计数 | 每账号每天 1–几条计数/待领记录，一年不到 1 MB | JSON 小文件够用；若同时要「每日计数 + 里程碑 pending + 动作记录」跨天查询，SQLite 更顺手 |
| 培育成功分享 / 首次花艺分享 / 升级分享 | 升级分享、首次花艺分享已是独立 JSON 账本（pending/claims）；培育分享待做 | 每次几行，每账号一年几百条～几 KB | 单个 JSON 小账本最省事，已有成熟模式；若共享统一领取账本/查询再进 SQLite |
| 动作历史/冷却 | 失败冷却表、动作流水（最近 50 条）在内存；重启即丢（服务器账本仍兜底）；日志里有大量动作但只用于展示 | 若要跨重启记住冷却/动作，可能是每天几百～几千条 | 冷却 key-value 很小，JSON 可以；动作流水偏追加、按时间查，SQLite 或追加日志更合适 |
| 测量明细（收获、轮次、每日汇总） | `loop-measurements` JSON，当前只留 100 次收获/20 轮/7 天；4 天累计 700 次收获，今天 46 轮 480 次 | 只留最近/汇总：JSON 315 KB 够；留全年全量：按每 36 分钟约 480 次收获、每次原记录约 1.2 KB 估算，若每天跑 10 小时，可达每天约 8,000 次、原样 JSON 约 10 MB/天（一年数 GB），SQLite 压缩后也需按天汇总/保留期 | 目前「只留最近」JSON 够；一旦要长历史/查询/仿真，SQLite 或追加文件明显更合适 |
| 配置、账号凭据 | `runtime/settings`、`runtime/accounts` | 小、要能人工改/核对、含敏感信息 | **留 JSON**；不要进 SQLite |
| 状态快照（garden/order/html/md） | `runtime/status` | 几百 KB～2 MB，控制台和 72 个测试文件依赖其格式 | **留 JSON**（SQLite 只做背后历史，不换快照） |
| 运行协调（锁、active-tasks、inflight、desired-runs、last-stop、pending 标记） | `runtime/system` | 极小、需可人工看懂/可直接删 | **留 JSON**（可加保留清单）；pending 若迁移需单独论证持久性 |

**对「JSON 会不会成为瓶颈」的判断**：

1. 对**判断状态本身**：不容易成瓶颈。每个账号的持久判断账本目前只有几个小文件（合计约 4 KB 级），即使完整流程再增加 5–10 个同类小账本，一年也就几 MB；专门为「种类多」上 SQLite 不划算。
2. 对**现有可观测/统计**：已经明显浪费，但还没到功能卡死。实测 65.2 MB/4 分钟、约 0.98 GB/小时，69.6% 来自循环统计的全量重写；`order-status`/`garden-status` 因 runHistory 重复内嵌、随轮次增长而放大了 15.8% + 11.3%。单次重写仅 2.8–4.0 ms，SSD 也能承受此带宽，但这是无意义的写放大，对 SSD 寿命、Windows 杀毒/索引、偶发改名重试都不友好。
3. 真正会逼出 SQLite 的是**以后要留长历史、跨天查询、事务化多记录**，而不是「JSON 字段多」。当前上限（100 次收获/20 轮/7 天）保住了 JSON 体积，但丢掉了历史；Task-117 之类仿真若需要更长的真实数据，就会碰到这个上限。

### 4.2 明确建议

**分三步，现在先做第 1 步，SQLite 作为第 2 步的小范围试点：**

1. **现在（不引入新存储）做 JSON 减负**：见 §4.3，预计把写入量从约 0.98 GB/小时降到 0.1–0.2 GB/小时量级（按分项乘加估算，未改代码验证），同时保留现有格式和控制台接口；顺手补绿色包保留清单。工作量小、风险低，先拿这部分收益。
2. **只在「历史明细 + 新账本」上小范围试点 SQLite**（默认关，按账号一个库，控制台只读）：首选 `loop-measurements` 历史/收获明细和 Task-116 若新增的每日订单计数/里程碑 pending；现有 JSON 状态快照、配置、账号、协调文件和 pending 不动。试点成功（写量下降、查询可用、备份/回滚跑通）后，再考虑把 yz-call-daily、顾客花币历史、分享账本等小文件纳入同一个库。
3. **不迁清单（长期保留 JSON）**：`runtime/settings`、`runtime/accounts`、`runtime/status` 下的状态快照/日志、`server.lock`/`desired-runs`/`active-tasks`/`inflight`/`last-stop`、日志文本（继续追加 + 现有清理）、`game-data`/`game-code`。**不做**「单一 store」式大改（也超出 §18.12b 阶段三已批准范围，本次只评估）。

### 4.3 替代方案：先用 JSON 自身减负（不改存储技术）

| 问题（实测） | 建议 | 预期收益（估算） | 风险 |
| --- | --- | --- | --- |
| 循环统计每次变化重写 315 KB，240 秒 144 次 / 45.4 MB | ① 只在轮末 + 每 5–10 秒（或每批收获后）落盘，中间只改内存；② 把收获明细改成追加文件（如 NDJSON，按月/天一个文件），主统计文件只留当日/最近汇总；③ 保留期与上限保持现有限制 | 写量：45.4 MB/4 分钟 → 约 0.5–2 MB/4 分钟（轮末写 + 追加明细）；代价是崩溃最多丢几秒统计（非判断数据，可接受） | 统计丢失窗口、读文件改动、测试断言（3 个测试文件） |
| runHistory 内嵌两份状态 JSON，且无上限增长 | ① 只保留一份（例如独立 `run-history.json` 或只放 order-status，garden-status 只放摘要/最近 N 条）；② 给 `customerOrderSubmissions` 加同检查一样的上限；③ 缩短单条文本（现在每条 2–3 KB 含长路径/描述） | 两份文件各去掉约 230–290 KB；order 从 453 KB 降到约 160 KB；garden 从 691 KB 降到约 400 KB；每次重写量明显下降；长期不再无界涨 | 控制台/72 个引用状态 JSON 的测试、HTML/MD 渲染、UI 显示；需同步改 `status-summary`/UI |
| 状态刷新偏频（等待期间每 30 秒权威快照就重写三件套） | 内容相同已会跳过（`status-artifact-writer` 有比较）；可把 HTML/MD 写频率低于 JSON（如每 N 次或轮末才写），或把 `ACCOUNT_SNAPSHOT_INTERVAL_SECONDS` 默认调大并在设置里暴露；先量后改 | garden 三件套约 7.4 MB/4 分钟 → 若 HTML/MD 降频可省约 1 MB/4 分钟；JSON 仍按需要写 | 控制台状态新鲜度、UI 显示延迟 |
| `active-tasks`（3.2 次/秒）、`inflight`（4.2 次/秒）小文件高频改名 | 合并进度写入（如 ≤1 秒一次）、`inflight` 只记录请求开始/结束的必要字段（或内存为主、落盘节流）；需先确认崩溃恢复是否真依赖每条 inflight | 次数从约 9 次/秒降到 1–2 次/秒；字节量本来就小（约 1.9 MB/4 分钟） | 崩溃恢复/控制台进度刷新、任务 56 的恢复语义 |
| 绿色包重新打包丢失累计统计/分享账本 | 把 `system/loop-measurements`、`system/level-up-share-rewards`、`system/flower-art-share` 等加入 `RUNTIME_DIRS_TO_PRESERVE`；或统一改到被保留的 `runtime/state` 目录；更新 README-RUN 的说明 | 避免升级丢失历史与领取记录 | 打包测试、旧包兼容 |

若不想上 SQLite，还可选「追加日志 + 定期汇总 JSON」：动作/收获流水写 NDJSON（本地追加、崩溃只丢最后一行），每日/轮次汇总写小 JSON；查询/仿真时用脚本扫 NDJSON 或离线导入 SQLite。它比 SQLite 更简单、可 `git`/文本工具看，但没有事务、跨文件原子与在线查询；适合只做统计、不需要强一致的场景。

### 4.4 若批准 SQLite 试点/迁移：分阶段方案

#### 边界（迁什么/不迁什么）

- **试点纳入**：`loop-measurements` 的收获/轮次明细与按天汇总；Task-116 若新增的本地每日订单计数、里程碑 pending/领取；可选把「动作流水/冷却」做成追加表。
- **暂不纳入**：settings、accounts、garden-status/order-status/html/md、server.lock/desired-runs/active-tasks/inflight/last-stop、日志文本、game-data/code。
- **存放**：`runtime/state/<账号>.sqlite`（每账号一个库），WAL 模式下同目录还有 `-wal`、`-shm`；`runtime/` 已被 git 忽略；**必须把 `state` 加入 `RUNTIME_DIRS_TO_PRESERVE`**（如果放 `runtime/system/state` 同样要加）。账号删除/重置时连同 `-wal/-shm` 和备份一起删，并保留旧 JSON 的清理规则。
- **开关**：默认保持现有 JSON 行为（如 `LOOP_MEASUREMENTS_STORAGE=json` 或设置项默认 `json`，名称待定），只有显式开启才写 DB；符合 §18.2「未实机验证默认关、fail-closed」。存储层不得新增任何游戏请求、不得改变发出顺序/间隔/判定。

#### schema 草案（第一版最小表；`PRAGMA user_version` 管升级）

```sql
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;          -- 历史/统计；pending 若进库单独用 FULL 或保留 JSON
PRAGMA busy_timeout=3000;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS harvest_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at_ms INTEGER NOT NULL,
  cycle INTEGER,
  flower_id INTEGER,
  flower_name TEXT,
  count INTEGER NOT NULL DEFAULT 1,
  water_delta INTEGER,
  exp_delta INTEGER,
  detail_json TEXT                    -- 需要复现的额外字段；常规统计尽量走列
);
CREATE INDEX IF NOT EXISTS idx_harvest_at ON harvest_events(at_ms);
CREATE TABLE IF NOT EXISTS round_summaries (
  cycle INTEGER PRIMARY KEY,
  started_at_ms INTEGER,
  ended_at_ms INTEGER,
  snapshot_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS daily_counters (          -- 每日订单数/领取计数等
  day_key TEXT NOT NULL,                            -- 沿用上海自然日 YYYY-MM-DD（与 yz 账本一致）
  kind TEXT NOT NULL,                               -- order_completed / order_submitted / milestone / ...
  count INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (day_key, kind)
);
CREATE TABLE IF NOT EXISTS claim_ledger (            -- 里程碑/分享/签到等领取账本
  domain TEXT NOT NULL,                             -- milestone / level_share / flower_first_share / cultivation_share / ...
  target_key TEXT NOT NULL,                         -- 档位/等级/artId/日期:分享ID 等
  status TEXT NOT NULL CHECK (status IN ('pending','claimed','failed')),
  attempted_at_ms INTEGER NOT NULL,
  settled_at_ms INTEGER,
  detail_json TEXT,
  PRIMARY KEY (domain, target_key)
);
CREATE TABLE IF NOT EXISTS action_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at_ms INTEGER NOT NULL,
  cycle INTEGER,
  step TEXT,
  iface TEXT,
  outcome TEXT,
  detail_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_action_at ON action_history(at_ms);
CREATE TABLE IF NOT EXISTS cooldowns (               -- 可选：要跨重启记住的冷却
  key TEXT PRIMARY KEY,
  until_ms INTEGER NOT NULL,
  reason TEXT,
  updated_at_ms INTEGER NOT NULL
);
```

（每账号一个库，所以表里不重复存 profile_id；若以后要跨账号查，可另建汇总库或加 `profile_id`。表名/字段是草案，实施前按 Task-115/116 最终字段再定。）

#### 分阶段步骤

- **P0 离线验证（不改业务代码，0.5 天）**：把现有 `loop-measurements` JSON 与日志中的收获记录回放到测试库，量出写盘量、查询耗时、库大小、备份/还原时间；验收：同样数据下「写盘字节 < 现 JSON 路径的 1/10」且可按天花查询。本次已完成可行性探针，P0 只差按真实 schema 回放。
- **P1 JSON 减负（1 天，独立于 P0/P2）**：按 §4.3 做节流/去重/上限与保留清单修复；保留现有输出格式；跑 `npm test` 相关用例 + 9905 停机前后对比（0 新增请求）。若 P1 已把量降到可接受，P2 可以只做新账本，不必急于迁 loop-measurements。
- **P2 影子写 + 只读查询（默认关；1–2 天）**：新增 `work/state-db.mjs`（打开/建表/迁移/pragma/事务/关闭，路径可由环境变量覆盖，测试用临时目录）与 `loop-measurements` 的 sqlite 落盘适配；开启后**同时写 JSON（继续供状态文档和回退用）与 SQLite**，读路径仍走 JSON；控制台若要看历史，另加只读接口（失败回退 JSON/空）。验收：9905 停机后跑一轮/短循环，写盘量、状态文档字段不变，DB 条数与 JSON 一致。
- **P3 切主 + 回滚（1 天）**：先把旧数据一次性导入（幂等：`INSERT OR IGNORE`/按主键 upsert；先备份 `runtime/status`、`runtime/system/loop-measurements` 到 `runtime/backup/<日期>/`，记录条数/校验和），再把读路径切到 SQLite、JSON 改为降频导出/快照，观察 1 周；回滚 = 开关切回 `json` + 恢复备份文件 + 删/停用 DB（新库只增不删，回滚不丢旧数据）。
- **P4 后续账本迁入（视需要）**：Task-116 每日计数/里程碑、Task-115 培育分享按 `daily_counters` / `claim_ledger` 写入；两阶段 pending 在同一个 `BEGIN IMMEDIATE` 事务里写 `status='pending'` 再发请求（该连接用 `synchronous=FULL` 或保留 JSON pending），回包后 `UPDATE ... status='claimed'`；启动时把残留 `pending` 当作「已尝试、结果未知」，**绝不自动重发**。之后再评估 yz-call-daily、顾客花币历史、分享账本、水车桶是否并入。

#### 对现有测试、打包、控制台、备份的影响

- **测试**：`work` 下 290 个测试文件 + `work/system` 1 个；其中约 72 个测试文件引用 `garden-status.json` / `order-status.json`，3 个涉及 `loop-measurements`。P2 若保持 JSON 输出不变，这些应不受影响；新增测试至少覆盖：建表/迁移、WAL 打开与关闭、pending 两阶段与重启恢复、并发读/写忙错误、备份/恢复、条数校验、临时目录不污染 `%TEMP%/system`（参见 task-108/110 的测试污染教训）。测试若开 DB 必须 `close()`，否则 Windows 文件锁会导致清理失败。
- **打包**：新模块加入 `package-green.mjs` WORK_FILES；`runtime/state` 加入 `RUNTIME_DIRS_TO_PRESERVE`；Node 用内置 `bin\node\node.exe`（v22.22.2）；若要在子进程屏蔽警告，需同时改 `process-manager.mjs` 的 spawn 参数和独立启动脚本（或接受日志里每进程一行警告）。`package-green.mjs` 是本次任务禁止改动的文件，实施时按 §18.6 单独排任务。
- **控制台/UI**：现有 `GET /api/profiles/:id/status`、`status-summary`、action-log 都继续读原有 JSON/日志，**不因试点改变**。只有在 UI 要展示「历史查询/更多统计」时，才新增只读接口（打开 DB 只读连接或服务端内查询，返回失败时回退现有数据）。不要把控制台改为直连 DB 作为第一步。
- **备份/升级/迁移**：旧方式（停系统、拷 `runtime/status`、`runtime/system` 相关文件）仍有效；加 DB 后要连 `-wal/-shm` 一起（停系统后）或用 `backup()`/`VACUUM INTO` 在线备份；README-RUN 需补 `runtime/state` 与「先停系统再拷贝」；账号删除/重置需删 DB 与备份；重装/换机按现有说明保留 `runtime` 对应目录。

#### 风险与对策

| 风险 | 说明 | 对策 |
| --- | --- | --- |
| Node 实验 API 变动 | v22.22.2 的 `node:sqlite` 标为实验特性，未来 Node 升级可能改 API/行为 | 锁定绿色包内置 Node 版本；只用 `DatabaseSync`/`backup` 等基础能力；升级 Node 前跑试点回归；不把 DB 作为唯一副本（保留 JSON 导出） |
| 断电持久性 | WAL + `synchronous=NORMAL` 进程崩溃安全，但断电可能丢最近提交；pending 若进库更敏感 | 普通历史/统计可接受；pending 用 `FULL` 或保留现有 JSON pending；关键节点前手动 `wal_checkpoint`；定期备份 |
| 文件锁/杀毒/多写者 | Windows 下 DB 文件被占用/杀毒扫描可能出现 `SQLITE_BUSY`/改名失败（现有 JSON 已有 EPERM/EBUSY 重试） | `busy_timeout` + 写失败重试、写失败不影响主流程；保持单写者；控制台只读；测试严格关闭连接；不在 `runtime/tmp` 之外乱放 DB |
| 打包/升级丢库 | 现有打包只保留白名单目录，新库不在名单会被删 | 同时加 `RUNTIME_DIRS_TO_PRESERVE` 与 README 说明；打包测试断言 DB 保留；升级前备份 |
| 大改范围/优先级 | 全量迁会碰状态宿主（20 项 DI 边界）、72 个测试、控制台、打包；当前阶段三已批准范围不含存储替换 | 只做默认关的试点与新账本；现有 JSON 快照与配置不迁；全量迁移另立 spec 并经用户确认（§18.12b） |
| 旧数据/兼容 | 老版本不认 DB、新版本不认旧字段；重复导入导致重复计数 | 新库只增不删；导入幂等 + 校验和；先影子写并保留 JSON 导出；回滚开关 |

## 5. 待定项与仍缺的证据

- **未测**：没有调用控制台接口，所以控制台读取 690 KB/453 KB JSON 的实际响应耗时、ETag/revision 行为未测；未测杀毒/Defender 与实际磁盘吞吐；未测断电场景（只测了进程崩溃）；未测多写者长时间争用；未在真实绿色包启动流程里验证警告是否影响日志解析/操作日志页。
- **采样局限**：写入数据只覆盖测试号一个 240 秒窗口（17:28:34–17:32:34，运行中的 4 分钟），整轮 36 分钟和「一天 10 小时」都是按时长外推，不是精确总量；主号 4405 处于休眠，没采到它跑循环时的实时频率（只测了文件大小）。
- **口径/量级估算**：一年数据量按「每天跑 10 小时、每月 20 天、每次收获原始记录约 1.2 KB」粗估，实际取决于运行时长与用户要保留的明细粒度；SQLite 压缩后大小未按最终 schema 实测。
- **需求未定**：Task-115（培育分享）、Task-116（每日订单计数/里程碑）仍在进行，最终要持久化哪些字段、要不要跨天查询、Task-117 仿真需要多长历史，尚未定稿；这直接决定试点范围。
- **产品/优先级**：阶段三（架构解耦）正在推进；引入 SQLite 属于新的架构项，需要用户明确批准与单独的 Frozen spec；本次只写评估。
- **现有缺口**：绿色包保留清单漏掉 `loop-measurements`、`level-up-share-rewards`、`flower-art-share` 等，是当下就存在的升级丢数据风险；建议无论是否上 SQLite，先单独立小任务修。`runtime/tmp` 有 5.2 GB 历史调试产物，也建议另行清理。
- **实机请求预算**：本次 **0**（只读文件与本地测试库，未调用控制台、未发任何游戏请求、未改状态、未重启）。若后续做 P2/P3 验证：需要用户批准；只做存储层验证时建议在测试号停机后跑短循环，预计不增加游戏请求预算（存储层 0 请求），如需触发领取验证另按 §18.3 约定请求数。

## 6. 步骤、数据来源与证据索引

### 6.1 本次执行步骤

1. 读 AGENTS.md §4/§9/§10/§18.2/§18.3/§18.12b/§18.13 与拆分硬规矩附件（`docs/specs/2026-12-09-project-slim-modules/phase-one-batch-history.md` §18.14–18.21），确认只读边界与计划落盘要求。
2. 读任务板 task-118、相邻的 task-115/116/117 说明；只读查看 runtime 目录、状态文件、进程与端口（不调用端口）。
3. 用 `runtime/tmp/sqlite-eval/analyze-state.mjs` 统计目录体积、解析状态文件字段大小（`inspect-status.mjs`、`loop-view.mjs`、`final-stats.mjs`）。
4. 用 `watch-state.mjs` 对测试号状态文件做 240 秒只读采样（17:28:34–17:32:34），用 `analyze-watch.mjs`、`watch-totals.mjs` 汇总频率/字节/间隔；用 `count-log-steps.mjs` 统计整轮日志事件。
5. 读源码确认写入入口、pending、并发、打包保留、控制台读取路径；在测试库跑 `sqlite-probe.mjs`、`probe-capabilities.mjs`、`bench.mjs`、`ts-probe.mjs`；对照 PATH Node 与内置 Node。
6. 17:41 后只读确认测试号已自行停止（只剩控制台进程）并取终值；整理本文。未改业务代码、未改测试、未提交。

### 6.2 原始材料（均未跟踪，自带脱敏前数据）

- `runtime/tmp/sqlite-eval/watch-1797845314100.json`：240 秒采样原始变更记录。
- `runtime/tmp/sqlite-eval/sqlite-probe.mjs`、`probe-capabilities.mjs`、`bench.mjs`、`ts-probe.mjs`：SQLite 能力/并发/备份/耗时/类型探针。
- `runtime/tmp/sqlite-eval/analyze-state.mjs`、`inspect-status.mjs`、`loop-view.mjs`、`final-stats.mjs`、`count-log-steps.mjs`、`live-summary.mjs`、`small-shapes.mjs`：只读统计脚本。
- 测试库目录 `runtime/tmp/sqlite-eval/{db-*,probe-cap,bench}` 为探针生成，可删。

### 6.3 关键代码位置

- 运行状态宿主：`work/automation-state.mjs`（内存冷却/账本/流水/runHistory）。
- 状态文档写入：`work/status-document-store.mjs:206`（`writeStatusDocuments`）、`:1479-1540`（`runHistory` 进 garden-status）、`work/status-artifact-writer.mjs:47-91`、`work/order-status-document.mjs`、`work/order-status-log.mjs:118-165`。
- 循环统计：`work/loop-measurements.mjs:18-22`（上限）、`work/loop-measurements-runtime.mjs:79-105`（持久化触发）、`work/loop-measurements-store.mjs:33-48,95-137`（路径/原子写）；主循环调用点 `work/inspect-garden-dryrun.mjs:760,896,989,1201,2154,2597`。
- 频率来源：`work/inspect-garden-dryrun.mjs:688-699`（等待期快照刷新写状态）、`:1202`（轮末写）、`work/automation-session-ws.mjs:297-322`（快照默认 30 秒、资产同步默认 0）；`work/customer-order-line.mjs`（多次 `logOrderStatusParsed`）；`work/run-history.mjs:19-23,151,214`。
- 并发/锁/失败恢复：`work/system/runtime-lock.mjs:288-312`、`work/system/start-admission.mjs:15-32`、`work/system/process-manager-reconcile.mjs:141`、`work/run-auto-plant.ps1:39-63`、`work/customer-order-flower-currency-history.mjs:177-230`。
- 两阶段：`work/experience-guard-state-store.mjs:80-94`、`work/level-up-share-reward.mjs`、`work/flower-art-first-share-state.mjs`、`work/flower-art-first-share-reward.mjs`、`docs/specs/2026-12-09-claim-idempotency/spec.md:48-70`。
- 打包/保留：`work/system/package-green.mjs:277-290,329,333-364,434-471`、`work/package-system.ps1:38-76`、`work/system/process-manager.mjs:215-231`；`.gitignore:2`。
- 控制台读取：`work/system/server-api-profile-actions.mjs:255-290`、`work/system/action-log-service.mjs:3-6`、`work/system/process-manager-env.mjs:52-60`。

---

结论再收一遍：**现在不整体迁；先把 JSON 的重复全量重写（循环统计、runHistory、状态刷新、心跳）减下来并修绿色包保留清单；SQLite 值得在「历史明细/新账本」上按账号小库试点，默认关、保留 JSON 快照与回滚开关，等 Task-115/116 的需求定稿后再决定试点范围。**