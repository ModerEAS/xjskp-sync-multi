# 每日游戏版本兼容性巡检记录（2026-12-28）

已读手册：docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md

- 触发：定时任务（每日 01:10，本次运行 2026-12-28 01:10 CST 起）
- 查询账号：测试号（初查仅通过控制台做官方版本检查；未登录游戏、未发业务请求；19:07 受控维护窗口见 §8）
- 一句话：官方仍是 **541.0.24**，与 12-26 已升级的 `work` 基线（包、`game.js`、数据 `f950a`、资源 `aabc9`）一致；门禁 48/48、语法 754 个文件、类型致命 0、业务 75/75、同步/发布 29/29、真实包审计全部通过。**01:10 初查时界面仍未刷新**：显示本地 541.0.21、远程 541.0.24、`newer / pending-analysis`，数据 `223d0`；当时原因是其他会话的常驻 loop 正在用测试号运行（运行数 1、活动任务 1），数据同步要求运行空闲。初查时没有动循环或控制台，也没有发游戏请求。**该阻塞已于 19:07 解除**：按用户 19:00 的追问，短暂暂停当时运行的两个 loop，完成 `sync → check` 后已按原状态恢复，界面现为 541.0.24 / `same` / `current` / 数据 `f950a`；详见 §8。此前只记录“等空闲”而未安排受控维护窗口，是处置失误。

## 1. 版本与基线（未变）

- 官方版本 **541.0.24**（01:10 检查 `local = 541.0.21`、`remote = 541.0.24`、`comparison = newer`、`lastError = null`；`lastSuccessfulCheckAt` 刷新为 2026-12-27T17:10:36.874Z = 北京时间 12-28 01:10:36）；
- `work` 基线（12-26 升级）与官方一致：包 sha256 `cfa8c5a4…f1e0`、`game.js` sha256 `2d0f2e19…4213`（12,084,649 字节）、数据 `f950a` sha256 `28cf13d5…eb9a`（8,318,604 字节、369 表）、资源 `aabc9`；
- 官方 541.0.24 与 541.0.21 的差异上一轮已审计：接口字面量/并集/数据结构数量不变，只有圣诞弹窗与签到的小修复、资源与版本常量变化；配置仅 5 表变动，无新增免费领取项（见 `docs/specs/2026-12-26-official-update-541.0.24/`）。

## 2. 门禁、审计与回归（本次全部实跑）

| 项 | 结果 |
| --- | --- |
| 兼容性门禁 7 个测试文件 | **48 / 48 通过** |
| `tools/check-all.mjs` | 语法 **754 个文件**通过；类型致命 **0 / 基线 0**（3980 条诊断，非致命已忽略） |
| 业务回归 5 个文件 | **75 / 75 通过** |
| 同步/发布 4 个文件 | **29 / 29 通过** |
| 真实包审计（`runtime/tmp/official-541.0.24/audit-final.mjs`） | 契约 `true []`、代码自比 `compatible []`、数据自比 `compatible []`、17/17 加载器、812 种花；work 与官方哈希一致 |

## 3. 界面与运行状态（01:10 初查时仍未刷新；19:07 已解决，见 §8）

- 控制台 `health = ready`（pid 15204，未由本轮重启）；`/api/runtime`：`runningCount=1`、`activeTasks=1`、`active=true`；
- 01:10 时点：其他会话从 12-26 起保留测试号的常驻运行：`desiredState=running`、`mode=loop`；主号 `stopped`。初查**没有停循环、没有重启控制台**（19:00 再查时已是两条 loop 同时运行，见 §8）；
- `runtime/status/game-version-status.json`：`localVersion=541.0.21`、`remoteVersion=541.0.24`、`comparison=newer`、`lastSuccessfulCheckAt=2026-12-27T17:10:36.874Z`；`game-data-status.json`：active `223d0`、来源代码 541.0.21、`compatible/latest`（上次成功同步仍是 12-23，因为 12-26 以来运行不是空闲）；
- 01:10 初查时为什么没同步：`work/system/game-data-sync-service.mjs` 的 `assertRuntimeQuiescent()` 在 `runner.runtime()` 有运行数或活动任务时抛出 409 `GAME_DATA_SYNC_RUNTIME_ACTIVE`，早于任何同步动作。当时把“等待运行空闲”当成了唯一能做的步骤，并写了“不能为了刷新界面去强停其他会话的常驻循环”；**这个判断过于绝对，现已更正**：控制台已有受控停止接口，按“先优雅停止 → 确认空闲 → 同步/检查 → 恢复原运行状态”的维护窗口即可刷新，不需要绕过保护检查或改业务代码，见 §8；
- 基线本身未动：`work` 已是 541.0.24；19:07 空闲窗口调用的结果与预期一致，界面已变为 `local=remote=541.0.24`、`same`、`current`、数据 `compatible/latest`（详见 §8）。

## 4. 测试号状态（只读状态文件，未发游戏请求）

- 最新状态文件 `updatedAt = 2026-12-28 01:12:44`：等级 **19**、金币 **404,650**、水滴 1、元宝 1,369、珍珠 17,240、花坊币 970、`unhealthyCount=0`；
- 主线仍是 `taskId=490001`、`taskIndex=49`（49.花坊累计兑1次花）；花之密令需 >590001（59 步）、花灵密令需 >680001（68 步），均未到；
- 精华计数（最新轮末）：22002 **495**（已超过升级安全闸门 V1 的 130 前提）、22001 743、22003 886、22004 851、22005 1090、22006 1245、22007 882。V1 的精华前提现已满足，但测试号正被常驻 loop 占用，升级安全闸门 V0–V2 实机仍不能抢占；
- 本轮没有做登录快照，因为测试号正在运行循环，同时登录可能踢下线；因此不报告新的在期活动列表。官方配置与 12-26 相同（`f950a`），没有新版本或新接口。

## 5. 请求计数与纪律

- 01:10 初查的游戏侧请求：**0 条**；只做了官方版本查询（控制台 `/api/system/game-version/check`，官方接口）与本地门禁/审计；
- 01:10 初查没有跑 once / loop、没有领取、没有修改设置或账号数据、没有启用 `AUTO_CLAIM_*`；该时点主号未动；
- 19:07 维护窗口（本轮新增操作）：通过控制台对当时运行的两个 loop 各发 1 次 stop（HTTP 200、`stopped=true`）、各发 1 次 start（HTTP 200），并调用 `POST /api/system/game-data/sync`、`POST /api/system/game-version/check` 各 1 次；这些是控制台操作，不是本轮新增的游戏请求。没有重启控制台（pid 15204 不变），工作区其他会话未提交的改动未触碰。两个既有 loop 在暂停前和恢复后按自己的节奏发游戏请求，不属于本轮新增操作；本轮未改任何设置、未登录游戏、未替主号操作。

## 6. 未完成 / 风险 / 复核日期

- **界面同步到 541.0.24：已完成（19:07）**。最终 `local=remote=541.0.24`、`comparison=same`、`codeReview=current`、`codeComparison=same`、`dataActive=f950a`、`dataSource=541.0.24`、`dataCompat=compatible`、`dataSync=latest`、`lastError=null`；`lastSuccessfulCheckAt=2026-12-28T11:07:30.147Z`（北京时间 19:07:30）。初查未能在定时任务内完成、只留下阻塞记录，是失误；
- 维护窗口风险：为满足同步的运行空闲条件，测试号与主号当时运行的 loop 各短暂暂停（覆盖一次空闲轮询与 `sync → check`）并立即恢复，启动前与恢复后的运行数均为 2、均为 `loop`。主号只涉及其既有 loop 的控制台调度暂停，未向主号发任何游戏请求、未改账号设置；
- 升级安全闸门 V0–V2 仍待实机（原先的 22002 精华门槛现已满足：495≥130）；本轮维护窗口只用于版本同步，未开展升级实机验证，仍待专门安排；
- 9203 城市邀请函按约定等 **12-31 09:00** 窗口再看；花之密令第 18 期已在 12-26 00:00 到期；
- 其他会话正持续进行资源增长实机（本轮观察等级 19、金币 404,650、`unhealthy=0`）；这些变化不归本轮巡检；
- 版本兼容无新风险；本次没有代码/配置适配改动。

## 7. 本轮改动与提交

本轮新增本巡检记录（01:10 初查）。19:00 追问后更新本报告并单独提交；提交与推送结果见最终回复。

## 8. 19:00 追问后的处置（受控维护窗口，已完成）

- **背景与更正**：官方 12-26 更新到 541.0.24 后，`work` 基线与自动适配已更新，但控制台界面一直停在旧本地版本；12-26、12-27、12-28 01:10 的巡检都只记录了“常驻 loop 运行中、等空闲再同步”，没有主动安排。用户 12-28 19:00 指出“这个定时任务就是为了做这个的”。此前把运行占用当作不可动边界是错的：常驻循环本就需要暂停维护，控制台已有分阶段优雅停止接口；应当主动完成同步并恢复循环。
- **19:00 只读复核**：`/api/runtime` 为 `runningCount=2`、`activeTasks=2`、`active=true`，两条均为 `mode=loop`（测试号与另一账号各一条）；`/api/system/game-version` 仍为 `local=541.0.21`、`remote=541.0.24`、`comparison=newer`、`codeReview=pending-analysis`、`dataActive=223d0`、`dataSource=541.0.21`、`dataCompat=compatible`。
- **执行步骤**（使用未跟踪运维脚本 `runtime/tmp/daily-20261228/maintenance-sync.mjs`，不改业务代码、不改账号设置）：
  1. 对 `/api/runtime.activeTasks` 中的两个运行中账号各调用 1 次 `POST /api/profiles/<已脱敏>/stop`，均返回 HTTP 200、`stopped=true`（控制台的优雅停止流程会等在途动作收尾）；
  2. 轮询 `/api/runtime`，一次轮询后即 `runningCount=0`、`activeTasks=0`、`active=false`，确认运行空闲；
  3. 调用 `POST /api/system/game-data/sync`（请求体账号为测试号），HTTP 200：`previousVersion=223d0`、`previousCodeVersion=541.0.21`、`activeVersion=f950a`、`activeCodeVersion=541.0.24`、`activeSourceCodeVersion=541.0.24`、`compatibilityStatus=compatible`、`syncStatus=latest`、`phase=complete`、`lastError=null`、`codeUpdated=true`；
  4. 调用 `POST /api/system/game-version/check`（测试号），HTTP 200：`local=541.0.24`、`remote=541.0.24`、`comparison=same`、`lastSuccessfulCheckAt=2026-12-28T11:07:30.147Z`、`lastError=null`；
  5. 在 `finally` 中对启动前记录的两个账号各调用 1 次 `POST /api/profiles/<已脱敏>/start`，均返回 HTTP 200；随后轮询 `/api/runtime` 恢复为 `runningCount=2`、`activeTasks=2`、`active=true`，与启动前一致；
  6. 19:08 收尾只读复查：`/api/health` 为 `ready`、pid 15204 未变（未重启控制台）；`/api/runtime` 仍为 2 条运行；`/api/system/game-version` 仍为 `local=remote=541.0.24`、`same`、`codeReview=current`、`codeComparison=same`、`dataActive=f950a`、`dataSource=541.0.24`、`dataCompat=compatible`、`dataSync=latest`、`lastError=null`。
- **范围与风险**：本次只停控制台调度中的两条既有 loop，暂停窗口仅覆盖一次空闲轮询与 `sync → check`，同步完成即恢复，没有修改 `desiredState` 以外的设置或停止控制台；恢复后的运行状态与暂停前一致。没有发新游戏请求、没有登录游戏、没有修改业务代码或配置。此后界面刷新问题已关闭，不再作为阻塞项。
