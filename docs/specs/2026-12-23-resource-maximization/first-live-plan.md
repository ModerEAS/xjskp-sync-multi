# 测试号首轮「珍珠雇佣 / 采集」实机预检方案

- 归属：时间线树 `tree-4d8edd577e4b1db5`，任务 `task-137`（live-preflight）。
- 预检时点：2026-12-24 00:20–01:00（Asia/Shanghai；已跨过 2026-12-24 00:00 自然日）。文档目录沿用本轮需求目录名。
- 状态：**只读预检完成，方案 Draft；本文件只写方案，本轮没有执行任何实机动作**。未连接游戏、未改账号设置、未启动 once/worker、未启停 43722、未发游戏请求；只对 `127.0.0.1:43722` 做了本地 GET 只读查询，并读源码、本地状态快照与日志。
- 脱敏：全文只用「测试号」「主号」和字段名/计数。不写账号 id、昵称、pcUserId、serverText、token、cookie、settingsEpoch 实际值；原始快照路径一律写占位（`runtime/status/<测试号>/garden-status.json`）。

## 0. 一页结论

1. **控制台能读到的仍是 12-23 01:23:41 的旧快照，数值与资源总表一致**：等级 15、金币 2869、元宝 1397、水滴 604、珍珠 7000、雇佣书 82，`pearlHireItemReserveCount=100`、`canRecvDailyFree=false`、`canRecvNum=0`、空闲坑位 1、世界推荐 0（`docs/specs/2026-12-23-resource-maximization/resource-atlas.md:27-35`；原始快照 `runtime/status/<测试号>/garden-status.json:4564-4577`）。距离写入已 23 小时以上且跨了 00:00，**上次的「已领/是否成熟」不能直接当今天可用依据**：下一次登录会重新同步；`canRecvDailyFree` 由本地自然日计算（`work/pearl-state.mjs:379`），跨日后可能翻为 true，但必须以新回包为准。
2. **设置可以只改测试号，官方路径明确**：`POST /api/profiles/<测试号>/settings`，请求体是扁平 patch `{ "pearlHireItemReserveCount": 5 }`，必须带 `if-match: "<settingsEpoch>:<settingsRevision>"` 与新的事务 ID（`work/system/public/app-profile-settings.js:66-80`；`work/system/profile-settings-protocol.mjs:37-47,56-84`）。当前测试号 revision 17，成功预期 17→18，epoch 不变；主号 revision 13 必须仍是 13、值仍是 100。该步本身 0 个游戏请求。
3. **现有 `once` 只能整轮，不能只跑珍珠**：`once` 被映射成 `ACTION=auto-loop`、`MAX_CYCLES=1`（`work/system/process-manager-env.mjs:13-18,77`；`work/inspect-garden-dryrun.mjs:2635-2667`），没有 pearl-only 的 ACTION/环境变量；`ORDINARY_RESIDENT_ORDER_SINGLE_SAMPLE` 只服务居民订单且要求 `AUTO_HANDLE_PEARL=0`，不能复用（`work/automation-settings-readers.mjs:214-269`）。
4. **直接把 100 改成 5 再点一次 once，不是「1 hire + 1 recv」的干净实验**。上次完整 once 的请求队列快照是 `cycleSentCount=128`、`totalSentCount=131`、`minIntervalMs=0`、`maxRequestsPerCycle=0`（`runtime/status/<测试号>/garden-status.json:543-546`）；日志里该轮做了 28 次收获、6 次材料购买、6 笔普通居民订单、2 次视频分享成功 + 4 次失败等（`runtime/logs/<测试号>/auto-plant-20261223-012318.log:896,1870,1943-1953`）。即使保留 `AUTO_HANDLE_MATERIAL_SHOP=0`，其余默认开动作仍在。
5. **用现有环境变量/账号设置无法彻底关掉其它动作**：收获、立即补种没有有效总开关（`AUTO_HANDLE_GARDEN_LAND` 只在单样本 flag 清单里出现，业务代码没有任何读取点：`work/automation-settings-readers.mjs:260`）；一轮内 `harvestMatureLands` 会对全部成熟地逐块发请求（`work/garden-land-plant-line.mjs:783-788`），随后 `plantEmptyLandsImmediateFill` 会有逐块 `gs.usrLand.plant`（`work/garden-land-plant-line.mjs:117-124,156-163`；主循环 `work/inspect-garden-dryrun.mjs:1632`）。所以**必须先加一个最小隔离入口**（建议 `AUTO_ONLY=pearl` 的 env 门，见 §4.1）才是「珍珠单项验证」；否则只能按「整轮自动化」另做全量预算，不能记为珍珠净收益证据。
6. **已有安全旋钮可以出头一轮硬预算**：`AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000` 与 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=N` 已接入主入口的全局请求队列（`work/request-queue.mjs:161-179`；`work/inspect-garden-dryrun.mjs:2355-2367`；所有 `requestSync`/`rawRequest` 都进队列：`work/game-protocol-gateway.mjs:19-28,46-51`）；默认都是 0=不限。推荐带 `AUTO_ONLY=pearl` 时：第一轮 `PEARL_MAX_HIRES_PER_CYCLE=1`、`AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000`、`AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=12`；第二轮（约 2 小时后）上限改为 8。详见 §4–§5。

**给 lead 的两个决策点**：① 是否准许下一步只做「测试号设置 100→5」的设置修改（不发游戏请求）；② 是否准许先实现 `AUTO_ONLY=pearl` 的最小隔离入口并配环境变量（本预检未改代码）。**在②未完成前，不建议把下一次 `once` 称为珍珠单项验证。**

## 1. 只读控制台当前能拿到的资料

### 1.1 本轮实际使用的只读端点

| 端点（均为 GET） | 能拿到 | 注意 |
| --- | --- | --- |
| `/api/session` | 本机控制台会话 token（供后续请求头）与 settingsProtocolVersion=2 | **token 只放内存，不写回显/文档/日志** |
| `/api/runtime` | `desiredRuns`（每账号 desiredState、mode、recoveryStatus、lastReason、updatedAt、settingsEpoch 是否与 profile 一致、recoveryPending）；`activeTasks`、`runningCount`、`legacyProcesses`、`lastTaskExits`、`activeTask` | desiredState 在 `/api/runtime`，不在 profile 行里（入口 `work/system/server.mjs:371-394`） |
| `/api/profiles` | 两账号的 `settings`（含每个开关值）、`settingsEpoch`、`settingsRevision`、`settingsKeyRevisions`、`runtimeSyncStatus`、`updatedAt`、`lastValidatedAt`；以及 `settingAvailability` | 响应含 `id/label/pcUserId/serverText` 等真实标识，**不得原样打印**；下文以索引 0/1 代称 |
| `/api/profiles/<测试号>/settings` | 与上相同的设置快照字段（`settingsProtocolVersion`, `settingsEpoch`, `settingsRevision`, `settingsKeyRevisions`, `runtimeSyncStatus`） | GET 无 ETag 响应头；`If-Match` 由 epoch+revision 自行拼（见 §2） |
| `/api/profiles/<测试号>/status` | `summary`：`updatedAt`、`resources.*Text`、`accountLevel`、`land`、`orders`、`experienceGuard`、`risk`、`queue[17]` 等；以及 `projection.garden/order` | summary 的 `profileId` 不打印；`artifacts` 的本地绝对路径不写入 docs |
| `/api/profiles/<测试号>/logs`、`/action-log` | 日志文件清单/元信息、最近动作条目（含 kind、status、effectsText） | 明细可能带玩家名/账号信息，不进 docs；只用计数与 iface 名 |
| 本地 `runtime/status/<测试号>/garden-status.json` | 原始脱敏后的状态：`pearl.*`、`requestQueue.*`、`resources` 等（仅本地读，不写回） | 全文只引用字段与行号，不贴整份 JSON |

> 本轮只做上述只读 GET。没有 POST、没有启动/停止服务、没有请求游戏服务器。

### 1.2 账号识别（不靠 id/label 猜）

- `/api/profiles` 的列表索引 0 与「旧快照」签名逐项相同：`summary.updatedAt=2026-12-23 01:23:41`、`accountLevel.level=15`、`land.total=28`、`hireItemCountText=82`，因此本文称其为**测试号**；另一个（索引 1）称为**主号**。
- 主号只读对照：`settingsRevision=13`、`pearlHireItemReserveCount=100`、`settingsEpoch` 与自身 desiredRun 一致；`status.updatedAt=2026-12-21 18:29:01`、`level=39`、`risk.loginState=expired`（上次退出码 42）。**主号已经是登录失效状态，本计划任何步骤都不触碰它。**
- 两账号的 `/api/runtime.desiredRuns` 都是 `mode=loop, desiredState=stopped, recoveryStatus=stopped, lastReason=user-stopped`，测试号 `settingsEpochMatches=true`。

### 1.3 测试号只读基线（2026-12-24 00:20–01:00 读回）

| 项 | 只读值 | 与旧快照差 |
| --- | --- | --- |
| `summary.updatedAt` / 状态 | `2026-12-23 01:23:41`；`ok=true`、`reason=ok`、`cycle=1`、`step=cycleSummary` | 与 `resource-atlas.md:27` 完全相同；**已陈旧约 23h+** |
| `profile.updatedAt`（测试号） | `2026-12-22T17:23:02.927Z` = 12-23 01:23:02.927 +08；`settingsRevision=17`、`runtimeSyncStatus=synced` | 新增读到的元信息；不是状态时间 |
| 等级 | `level=15`，`currentExp=21637`，`requiredExp=36500` | 一致 |
| 资源（各 `*Text`） | 水 `604/65`、金币 `2869`、元宝 `1397`、珍珠 `7000`、花坊币 `599`、绸缎 `50`、建材 `0`、雇佣书 `82`、双倍金币剩余 `3小时59分44秒` | 一致（`resource-atlas.md:31-32`） |
| 土地 | `total=28, empty=0, growing=28, mature=0, nextMature=1分08秒` | 一致 |
| 订单 | 居民板完成 6；普通居民可交 0/总 6/完成 6；顾客待处理 0；已提交 6；主线 `490001` 进行中 0/1 | 一致（`resource-atlas.md:33-35`） |
| 经验保护 | `mode=follow`、`known=true`、`blocked=false`、`breached=false`、`level=15`、`remainingExp=14863`、`reason=action-level-check` | 与旧记录同模式；不是阻断 |
| 风险 | `hasAutomationRisk=false`、`loginState=normal`、`cycleErrorCount=0`、`experienceGuardBlocked=false`、`loopError` 空 | 仅反映最后一次同步 |
| 队列·珍珠采集 | `pending=0, state=idle`：`空闲坑位 1，世界推荐 0，雇佣卡 82` | 与旧记录一致 |
| 队列·材料商城 | `pending=0, state=idle`：`金币不足：需要25841，当前2869` | 新读到的当前禁令 |
| 设置（测试号） | `pearlHireItemReserveCount=100`、`settingsKeyRevisions.pearlHireItemReserveCount=0`；`autoSubmitOrdinaryResidentOrdersForLevelUp=true`、`autoSubmitCyclicStoryOrders=true`、`claimLevelSysReward=true`、`claimRoadGrowReward=true`、`experienceGuardMode=follow`；其它 `claim*` 布尔也全为 true；`autoHandleCyclicNote=false`、`flowerRackAutoSelectTargetArt=false`、`flowerRackTargetArtId` 空 | 100=旧值；**比代码默认多开了 4 项**（默认 false：普通居民订单、循环故事订单、等级/成长路奖励；默认 protect → follow） |
| `desiredState`（两账号） | `stopped`；`updatedAt=2026-12-23T14:00:55.494Z`（测试号，=22:00:55 +08）/ `.937Z`（主号）；`lastReason=user-stopped`、`recoveryPending=false` | 新读到的停机确认（在 01:23 快照之后） |
| 运行态 | `runningCount=0`、`activeTasks=[]`、`activeTask.exists=false`、`legacyProcesses=[]` | 无人运行中 |
| 测试号 last exit | `mode=once`、`exitCode=0`、`reason=completed`；started `2026-12-22T17:23:18.812Z`，exited `17:23:42.034Z`（约 23.2s） | 上次 once 正常退出；`desiredState` 仍为 stopped |
| 上次请求队列 | `minIntervalMs=0`、`maxRequestsPerCycle=0`、`cycleSentCount=128`、`totalSentCount=131` | **新证据：上次整轮通过队列发了 128 个请求；无间隔/无单轮硬限** |

原始快照里的珍珠字段（`runtime/status/<测试号>/garden-status.json`）：

- `hireItemCount=82`（`:4564`）；`recvDailyDate=2026-12-22T17:23:39.339Z`（`:4569`，12-23 01:23:39 +08）；`canRecvDailyFree=false`（`:4571`）；`canRecvNum=0`（`:4572`）；`freePlaceIds=[1]`（`:4573`）；`recommendCount=0`（`:4577`）。
- `placeRows` 共 4 个：placeId=1 为 `state=idle, canHire=true`；placeId=2/3/4 为 `locked`。**`placeRows` 内的 `laborUid`、`laborNickname`、`laborDisplayText` 可能是他人玩家标识，任何前后快照都不得写入 docs，也不要打印。**
- 配置上限：`$manyNum=100`、`$hireTime=7200`、`$hireItem=1003`（`docs/specs/2026-12-09-pearl-reserve/notes.md:31`）。100 是单次上限，不是收益承诺；本轮不把它当收益。

### 1.4 与旧快照的真实差距

1. **数值无差异**：上述资源/等级/队列/设置 100 都和资源总表一致；没有新版本快照。
2. **时间差是主要差距**：已 23h+，并跨了 00:00。服务端可能已刷新每日免费、日常/邮件/福利、土地成熟状态、订单状态；`canRecvDailyFree` 按本地自然日判定（`work/pearl-state.mjs:379`），旧快照为 false 不代表 12-24 仍 false。登录是否仍有效也只能到下一次同步才知道（旧 `loginState=normal` 只是 01:23 的值）。
3. **新增的只有控制台元信息**：`profile.updatedAt`、22:00 的 `desiredState=stopped`、请求队列计数（128/131）与 01:23 日志的明细。

## 2. 只改测试号 `pearlHireItemReserveCount` 100→5：官方路径

### 2.1 先确认前置条件与只读快照

1. `GET /api/runtime`：两账号 `desiredState=stopped`、`runningCount=0`、`activeTasks` 为空、`legacyProcesses` 为空、`recoveryPending=false`、测试号 `settingsEpochMatches=true`。任一不满足 → 停，不改设置。
2. `GET /api/profiles/<测试号>/settings`：记下 `settingsEpoch`（**只放内存，不写文档**）、`settingsRevision=17`、`settingsKeyRevisions`、完整 `settings` 的规范化哈希、`pearlHireItemReserveCount=100`。再读主号：`settingsRevision=13`、`pearlHireItemReserveCount=100`、完整 settings 哈希（主号对照）。
3. 记录改前状态：`GET /api/profiles/<测试号>/status` 的 `summary.updatedAt=2026-12-23 01:23:41` 与 §1.3 的脱敏计数。**记录只放内存或未跟踪的 runtime 临时文件**，不进 docs。

### 2.2 精确请求（仅在 lead 批准后；本节只是方案）

先 `GET /api/session` 取本地 token（仅内存）。再：

```http
POST http://127.0.0.1:43722/api/profiles/<测试号>/settings
content-type: application/json
x-xjskp-session-token: <本机会话 token，不记录>
if-match: "<settingsEpoch>:17"
x-xjskp-settings-transaction-id: <16–128 个 [A-Za-z0-9_-] 的新唯一值；例如新 randomUUID()>

{"pearlHireItemReserveCount":5}
```

- 路由与写入流程：`work/system/server.mjs:418-429` → `work/system/server-api-profile-actions.mjs:27-47`（`prepareProfileSettingsMutationEnvelope` → `completeProfileSettingsMutation` → `mutatePrepared`）。
- **请求体是扁平 patch 本身，不是 `{settings:{...}}`**：前端 `body: JSON.stringify(effect.patch)` 与 `work/system/public/app-profile-settings.js:66-80`；后端的 `canonicalizeProfileSettingsPatch` 只接受非空对象、已知设置 key（`work/system/profile-settings-protocol.mjs:56-84`）。
- 只带 `pearlHireItemReserveCount` 一个 key。`5` 必须是 JSON number（非字符串）；校验为安全整数且 >=0（`work/system/profile-settings-merge.mjs:282-291`；读取规范化 `work/automation-settings-normalize.mjs:168-173`）。
- `if-match` 不是从响应头拿的 ETag，而是前端用 `"${settingsEpoch}:${settingsRevision}"`（带双引号）拼出：`work/system/public/profile-settings-transaction-queue.js:75`；解析规则见 `work/system/profile-settings-protocol.mjs:19,37-47`。必须用**刚刚 GET 的** revision 17；并发不一致则 409，不重试。
- transaction ID 规则：`^[A-Za-z0-9_-]{16,128}$`（`work/system/profile-settings-protocol.mjs:18,29-31`）；每次请求新生成，不要复用。

### 2.3 成功验证（只改测试号）

1. **POST 回包**：HTTP 200、`applied=true`、`commitState="committed"`、`runtimeSyncStatus="synced"`、`settings.pearlHireItemReserveCount=5`；`settingsEpoch` 与改前相同；`settingsRevision` 预期 17→18，`settingsKeyRevisions.pearlHireItemReserveCount` 预期 0→18。成功响应结构见 `work/system/profile-settings-protocol.mjs:106-116`；revision 同步递增的实现在 `work/system/profile-store.mjs:217-260`（以实际回包为准）。
2. **再 GET `/api/profiles/<测试号>/settings`**：值=5；将改前/改后 `settings` 做规范化 JSON 逐键 diff，**唯一差异必须是 `pearlHireItemReserveCount`**；其余开关/阈值/epoch 不变。
3. **GET `/api/profiles`**：测试号 `settingsRevision` 变为 18、`updatedAt` 变成当前时刻是预期的；**主号 `settingsRevision` 必须仍为 13、`settingsEpoch` 不变、`pearlHireItemReserveCount` 仍为 100、settings 哈希不变**。任一主号字段变化 → 立即停止并上报（不要用「再改回来」掩盖）。
4. **GET `/api/runtime`**：两账号仍 stopped、`runningCount=0`、测试号 `settingsEpochMatches=true`。
5. **GET status**：`summary.updatedAt` 应仍为 `2026-12-23 01:23:41`（设置写入不跑 worker，不刷新状态），资源计数也不应因设置改变；如果 status 或资产出现任何变化，先停并查清原因。
6. 把 settingsRevision 17→18 与 diff 结果记进未跟踪的验证记录；只把脱敏结论（如「仅测试号一项改变、主号未变」）写回进度文档。

### 2.4 冲突、未知结果、回滚

- **409 `PROFILE_SETTINGS_CONFLICT`**（`work/system/profile-settings-protocol.mjs:182-193`；条件比较在 `work/system/profile-settings-service.mjs:168-180`）：说明 epoch 或 revision 已变。**不自动重试**；重新 GET 当前设置后交 lead 决定；记录冲突。`401/403/400` 同样不改、不重试。
- **超时/连接中断**：先 GET settings 判是否已提交（`applied` / 5），**不得盲目重发**；读不清则停。
- **回滚**：仅当改后异常或 lead 决定撤回，才用**重新读取的** epoch/revision 作为新的 `If-Match`，发 `{"pearlHireItemReserveCount":100}`（原值）；再按 §2.3 验证只回滚测试号。不要用旧 If-Match，不要碰主号。**若验证成功，建议保留 5**（这是目标修正）；是否回滚由 lead 明确决定。
- **不改任何其它设置**：本步不改 `claim*`、不改材料商店参数、不改主号。若走 §4.1 的隔离入口失败、需临时关设置，必须另记清单并最终按原快照恢复。

## 3. 现有 runner/once 的真实范围：只能整轮

### 3.1 调用链（源码）

1. `POST /api/profiles/<id>/once` → `ctx.runProfileAutomation(profileId,"once")`（`work/system/server-api-profile-actions.mjs:68-70`）→ `profileStartCoordination.runManualOnce`（`work/system/profile-start-coordination.mjs:92-95`）。
2. `getActionForMode("once")` 返回 `auto-loop`（`work/system/process-manager-env.mjs:13-18`）；`buildAutomationEnv` 在 `mode==="once"` 时加 `MAX_CYCLES:"1"`（`:77`），并把 `baseEnv` 原样展开到 worker（`:46-48`）——**控制台启动时的环境变量就是 worker 里生效的开关**，不能在运行中的控制台里改。
3. 主入口 `while (!maxCycles || cycle < maxCycles)` 只跑 1 轮，但这一轮调 `runGardenCycle`；`runScheduledCycleStep` 在 `accountScheduler` 为新建实例（`nextRunAtMs=nowMs`）时全部视为到期（`work/account-scheduler.mjs:14-26`；`work/inspect-garden-dryrun.mjs:1024-1039,2640-2667`）。
4. `ACTION` 只有 `auto-loop / loop / watch / orders-status / plant-one / plant-empty / plant-all-empty` 这些分支（`work/inspect-garden-dryrun.mjs:2630-2635,2792-2804`）；**没有 pearl-only**。`ORDINARY_RESIDENT_ORDER_SINGLE_SAMPLE=1` 的专用隔离要求 `ACTION=auto-loop`、`MAX_CYCLES=1`、`ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE=1`、`AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS=1`，并要求 `AUTO_HANDLE_PEARL=0` 等（`work/automation-settings-readers.mjs:214-269`）——它是给居民订单用的，不能给珍珠复用。
5. **没有全局单轮预算**：`docs/specs/2026-12-09-request-queue/spec.md:24-26` 明确「requestSync 本身没有节流」「没有全局单轮预算，只有各模块自己上限」。RQ-3 后才多了两个默认 0 的环境旋钮（`work/request-queue.mjs:160-179`；主入口接线 `work/inspect-garden-dryrun.mjs:2352-2367`），需在控制台启动环境显式设置。

### 3.2 上次整轮的量级（只读证据）

- 请求队列快照：`cycleSentCount=128`、`totalSentCount=131`、`minIntervalMs=0`、`maxRequestsPerCycle=0`（`runtime/status/<测试号>/garden-status.json:543-546`）。即该次 `once` 通过队列发 128 个请求；没有任何自动 3 秒间隔。
- 日志步骤（`runtime/logs/<测试号>/auto-plant-20261223-012318.log`）：`harvestMature requestedCount=28 harvestedCount=28`（`:896`）；`pearlHireSkip reason=hire-item-reserved, hireItemCount=82, reserveCount=100, freePlaceIds=[1]`（`:1870`）；`materialShopBuyDone` 6 条（`:1943,1945,1947,1949,1951,1953`）；`ordinaryResidentOrderSubmitted` 6 条（`:1080,1211,1323,1416,1490,1545`）；`videoShareClaim` 2 条（`:26,28`）且有 4 条失败与冷却；`signClaim` 1 条（`:2003`）；`cultivationRecvSkip no-candidates`（`:21`）。
- **重要时间界限**：这次 01:23 的日志早于 22:00 控制台带 `AUTO_HANDLE_MATERIAL_SHOP=0` 重启（`desiredRuns.updatedAt=22:00:55`）；所以那 6 次材料购买是当时未隔离的历史证据，不代表当前一定还会买。反过来，**当前 `AUTO_HANDLE_MATERIAL_SHOP=0` 无法从只读 API 看到**，只来自交接说明；下一次运行必须看日志是否出现 `materialShopSkip reason=disabled`，且不应出现 `gs.shopCultivate.*`。
- 其余日志中 `flowerUpgrade upgradedCount=0` 等只是那一次的结果，不能说明以后不会升级。

### 3.3 当前测试号实际会发请求的其它动作（默认/账号设置）

> 下面「单轮上限」如果没有代码硬上限，就写「架构上可到」的路径；“当前开关”是 2026-12-24 只读设置 + 交接的环境变量。**代码默认 ≠ 测试号实际值**：测试号比默认多开了 `autoSubmitOrdinaryResidentOrdersForLevelUp`、`autoSubmitCyclicStoryOrders`、`claimLevelSysReward`、`claimRoadGrowReward` 四个 true（`work/automation-settings-defaults.mjs:25-103` 对照本次 /settings）。

| 类别 | 当前开关（测试号） | 单轮上限（源码） | 花费/后果 | 可用关闭方式 |
| --- | --- | --- | --- | --- |
| 花升级 `gs.cultivate.upgrade` | 默认开；无账号设置 | **无固定上限**：`while(true)` 逐候选每花一次直到无候选（`work/flower-upgrade-line.mjs:41-60`） | 每次花金币 + 花精华；只检查本次够不够，不保留后续资金（`work/flower-upgrade-state.mjs:44-45`） | `AUTO_HANDLE_FLOWER_UPGRADE=0`（`work/flower-upgrade-line.mjs:30-32`） |
| 材料商店 | 交接称控制台启动带 `AUTO_HANDLE_MATERIAL_SHOP=0`；**未由 API 证实** | 若未隔离：逐行购买（`canBuy` 且金币够本行）+ 刷新循环最多 16 次（`work/automation-settings-defaults.mjs:129`；`work/garden-material-shop-line.mjs:199`） | 花金币/元宝；能买多行直到余额不足；12-23 历史日志 6 笔 `shopCultivate.buy`（`priceNum=3547/笔`） | 保留 `AUTO_HANDLE_MATERIAL_SHOP=0`（`work/garden-material-shop-line.mjs:52`）；**重启后必须复查** |
| 视频/分享奖励 | 7 个看视频 + 3 个分享设置**全 true**，另有 2 个礼包视频入口 | 5 个 share 入口（9/10/11/13/14），share13 有 2 个 ext 变体（`work/video-reward.mjs:101-116`）；2 个礼包入口走 `gs.shopGiftbag.enter`/`gs.usr.share` 循环（`work/free-giftbag-line.mjs:124-146`）；无单轮总数硬上限 | 通常不直接花货币，但明示「绕过广告，可能被风控/封禁」（`work/video-share-line.mjs:11-12`）；上次 2 成功+4 失败尝试 | 账号设置 10 项逐项 false（`automation-settings-defaults.mjs:58-102`）；因账号设置显式为 true，env 兜底不生效 |
| 培育领取 `gs.cultivate.recv` | 默认开（env） | 单轮最多 1 次（`work/cultivation-recv-line.mjs:6`；主循环 `work/inspect-garden-dryrun.mjs:789`） | 0 直接货币；发奖/改变状态；上次 skip no-candidates（日志 `:21`） | `AUTO_CULTIVATION_RECV=0` |
| 培育成功分享 shareId=7 | `claimCultivationShareReward=true` | 单轮 1、当日 3（`work/automation-settings-defaults.mjs:95-98`） | 0 直接；奖励该花精华/元宝/金币；上次 skip no-candidates | `claimCultivationShareReward=false` |
| 收获 `gs.usrLand.harvest` | **无开关** | ≤全部成熟地数；当前 28 块（`work/garden-land-plant-line.mjs:783-788`；上次日志 `:896` 为 28） | 无直接金币；改变鲜花库存/经验 | **无有效 env/setting**（`AUTO_HANDLE_GARDEN_LAND` 无读取点） |
| 立即补种 `gs.usrLand.plant` | **无开关**；主循环在珍珠之后调用 | `plantEmptyLandsImmediateFill` 最多 2 pass（`...:158`），每 pass 逐块 `gs.usrLand.plant`（preferSingle 路径 `:117-124`）；28 地理论 ≤56，另可能有分组补种 | 消耗种子 + 后续需水滴；改变库存 | **无有效 env/setting** |
| 免费加速 `gs.usrLand.speedUpFree` | 默认开（env） | 单轮最多 2 次调用机会（`inspect-garden-dryrun.mjs:1105,1408`），有候选才发 1 次 | 无直接金币 | `AUTO_SPEEDUP_FREE=0`（`garden-land-plant-line.mjs:768`） |
| 浇水 | 默认开（env） | `waterSeededUntilBlocked` 每趟最多 land.total=28 轮（`inspect-garden-dryrun.mjs:1447-1449`），且一趟可调多次；不是小上限 | 消耗水滴 | `AUTO_WATER=0`（`garden-land-plant-line.mjs:419,514,686`） |
| 水车水桶 | `autoReceiveWaterwheelBuckets=true` | ≤8/轮（`work/automation-settings-readers.mjs:390-395`） | 若视频桶开还叠加 video share | `AUTO_HANDLE_WATERWHEEL=0`；设置 `autoReceiveWaterwheelBuckets=false` |
| 免费水滴、公会土地、团队订单、花架 | 默认开/账号设置 true；花架目标为空 | 见各自 env；花架当前队列说明「未设置上架花艺，不自动制作或上架」 | 花架无目标时无动作；其它见模块 | `AUTO_HANDLE_FREE_WATER=0`、`AUTO_HANDLE_FML_LAND=0`、`AUTO_HANDLE_TEAM_ORDERS=0`、`AUTO_HANDLE_FLOWER_RACK=0` |
| 主线任务 / 日常任务 / 福利宝箱 / 订单里程碑 | 默认开 | 最多 10 / 12 / 8 / 4 次每轮（`garden-palace-order-line.mjs:198`；`daily-task-line.mjs:95`；`benefit-box-line.mjs:42`；`automation-settings-defaults.mjs:141`） | 多为 0 直接花费；会增长经验/改状态 | 对应 `AUTO_SUBMIT_MAIN_TASKS=0` / `AUTO_DAILY_TASKS=0` / `AUTO_BENEFIT_BOX=0` / `AUTO_ORDER_MILESTONE=0` |
| 签到、累计签到、等级奖励、花艺收集、周活跃/成长路宝箱、邮件、应援、等级/成长路奖励 | 账号设置全 true | 签到 5、等级奖励 5、收集 5、任务额外 5、邮件 8 等（`sign-claim.mjs:35`；`level-reward-state.mjs:7`；`collection-config.mjs:31`；`task-extra-state.mjs:7`；`mail-state.mjs:24`）；应援每日 1；其余以模块为准 | 0 直接货币；会改库存/经验 | 相应 `claimXxx=false`；**不能用 env 代替** |
| 普通居民订单 | **实际 true（默认 false）** | `ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE` 默认 20 步（`ordinary-resident-order-line.mjs:149`）；上次一次 6 笔提交 | 提交/消耗花材和成品，可能换金币/经验 | `AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS=0` 或 `AUTO_SUBMIT_SPECIAL_ORDERS=0`（后者也会关普通居民订单，`automation-settings-readers.mjs:49-68`）。本轮不要动这个设置位 |
| 特殊/宫廷/顾客/视频订单 | 默认开（env） | 普通居民/顾客最多 20 步；其它各自循环（`customer-order-line.mjs:94`） | 消耗花材/成品；上次普通 6 笔+顾客 1 次生成/拒绝 | `AUTO_SUBMIT_SPECIAL_ORDERS=0`、`AUTO_SUBMIT_PALACE_ORDERS=0`、`AUTO_SUBMIT_CUSTOMER_ORDERS=0`、`AUTO_SUBMIT_VIDEO_ORDERS=0`；本轮不要动默认订单开关 |
| 珍珠 | 默认开（env）；`reserve=100` 当前卡住 | 若 reserve=5 且未限 hire：每日免费 1 次 + `lazySync` 1 次；`recvOneKey` 1 次；`getRecommendList` 1 次；`getHireStateByUids` 1 次；`hire` ≤ `PEARL_MAX_HIRES_PER_CYCLE`（默认 4，`work/automation-settings-readers.mjs:407-410`）；`gs.pearlPlace.recv` 自动线不发 | 每 hire 1 张雇佣书；需要 2h 才可收 | `AUTO_HANDLE_PEARL=0`；`PEARL_MAX_HIRES_PER_CYCLE=1` |
| 循环故事/循环便签 | `autoSubmitCyclicStoryOrders=true`、`autoHandleCyclicNote=false` | 上次 `cyclicStorySkip reason=unknown`（活动 ID 不可用）、`cyclicNoteSkip disabled` | 0 动作；**不能因为上次 skip 就假定以后一直 skip**——活动可用时可能恢复 | 需先把 `autoSubmitCyclicStoryOrders` 设 false（或保持 `autoHandleCyclicNote=false`；门控在模块内部） |

> 这些开关多由**每个模块自己**管理，没有总预算（`docs/specs/2026-12-09-request-queue/spec.md:26`）。`AUTO_HANDLE_GARDEN_LAND` 只在 `work/automation-settings-readers.mjs:260` 出现，不能当土地总开关。

## 4. 隔离方案

### 4.1 结论：现有开关做不到「只验证珍珠」

即便把 §3.3 能关的开关全部关掉（env 一长串 0 + 20 多个设置 false），`once` 仍必定经过：登录/启动同步 → 周期刷新 / 心跳 → 收获（无开关，当前最多 28 块）→ 珍珠 → 自动浇水/补种等（无有效总开关）→ 其它不可关的读取。**没有按功能裁剪的 ACTION，也没有 `AUTO_ONLY` 之类的通用过滤**（`work/inspect-garden-dryrun.mjs:2635-2667` 的整段是硬编码顺序）。

用 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 做「切在珍珠后」也只是把后面请求挡掉，但**前面已消耗的预算数量无法精确预知**（登录读次数、getRecommendList 是否返回、hire 是否成功都会变），既可能提前把珍珠挡住，也可能没挡住补种；因此不能作为可重复的单珍珠测试。

### 4.2 推荐的最小隔离设计（建议下一任务实现；本轮不改代码）

建议在 main 的 `auto-loop` 分支里加一个**只对 `once` 生效的环境门**：`AUTO_ONLY=pearl`。

- 位置：在启动同步成功后、调用 `runGardenCycle`（`work/inspect-garden-dryrun.mjs:2662`）之前（放在 `while` 里第 1 轮前）；若未设置或为其它值 → 行为完全不变。
- 行为：只调用现有的 `autoHandlePearl(ws, gsToken, syncValue, 1, options)`（`work/pearl-state.mjs:390-427`、`garden-pearl-line.mjs:60-342`），把结果写回 sync/写状态摘要，正常 exit 0；**不跑 `runGardenCycle` 的其它模块**，也不跑 `ensureMailList`。
- 门控检查应同时要求：`ACTION=auto-loop`、`MAX_CYCLES=1`、`AUTO_HANDLE_PEARL!=="0"`。加一个单元测试或假 gateway 测试，断言 `AUTO_ONLY=pearl` 时只产生珍珠路径调用；未设置时现有测试不变。
- 这是唯一能做到「只发珍珠动作请求」的现有代码结构的最小改动；其它替代（新 `pearl-once` 入口）要改控制台 mode→action 映射，改动面更大。

若采用：控制台启动环境建议（**下一次受控重启控制台时**一次性设置；本轮不启停 43722）：

```text
AUTO_HANDLE_MATERIAL_SHOP=0       # 保留原隔离
AUTO_HANDLE_PEARL 不设成 0        # 默认开
PEARL_MAX_HIRES_PER_CYCLE=1        # 单轮最多 1 次 hire（默认 4）
AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000
AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=12   # 第一轮；第二轮改 8
AUTO_ONLY=pearl                    # 新门（需要先实现）
```

> 不设 `AUTO_HANDLE_PEARL=0`；`PEARL_CHECK_HIRE_STATE` 保持默认（不为 "0"），所以有推荐时还会发 1 次 `getHireStateByUids`。这些 `AUTO_*` 变量不能被 `/settings` API 写入，只能随控制台进程环境启动时传入（`work/system/process-manager-env.mjs:46-48`）；本轮不能改。

### 4.3 若 `AUTO_ONLY=pearl` 可用：分两轮、严格请求预算

**第一轮（雇佣日，令其为 T0；选在本地白天、远离 00:00）**

| 顺序 | 请求 | 触发条件（以新同步状态为准） | 本轮最多 |
| --- | --- | --- | --- |
| 启动 | 登录/启动同步的队列请求（上次 totalSentCount−cycleSentCount=3；非硬保证） | 每次 worker 启动 | 按实测计，计入 cap |
| 1 | `gs.pearl.recvDailyFree` | `canRecvDailyFree=true`（跨日后很可能；旧快照 false 不可靠） | 1 |
| 2 | `gs.usr.lazySync` | 紧跟每日免费后的 `refreshPearlHireItemInventory`（`garden-pearl-line.mjs:96-107`） | 1 |
| 3 | `gs.pearl.recvOneKey` | 仅当 `canRecvNum>0`（旧快照=0，预测本轮 0） | ≤1 |
| 4 | `gs.pearl.getRecommendList` | 仅当 `recommendList` 为空（旧快照 recommendCount=0） | 1 |
| 5 | `gs.pearl.getHireStateByUids` | 仅当 `recommendList` 非空且 `PEARL_CHECK_HIRE_STATE!=="0"` | 1 |
| 6 | `gs.pearlPlace.hire` | 只有空闲坑位、推荐候选、`hireItemCount>5` 全满足；**上限 1 由 `PEARL_MAX_HIRES_PER_CYCLE=1` 保证** | **1** |
| 禁止 | `gs.pearl.refresh` / `gs.pearlPlace.recv` / 任何其它 `gs.*` | — | **0** |

- **合计上界**：珍珠动作 ≤6 个（dailyFree 1 + lazySync 1 + recvOneKey 1 + recommend 1 + hireState 1 + hire 1）；连同上次观察到的启动队列 3 个 = 9。设 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=12` 留 3 个余量；**`totalSentCount` 也必须 ≤12**（改后读回状态）。若队列超过 12，会抛 `REQUEST_QUEUE_BUDGET_EXCEEDED`（`work/request-queue.mjs:79-82`），本轮即失败，不重试。
- **本轮预计 `recvOneKey` 为 0 次**：旧快照 `canRecvNum=0`，且 hire 后需等 `hireTime=7200s` 才能产珍珠；同一轮不会产生即时 recv。若意外 `canRecvNum>0` 则不 hire/或按代码先 recvOneKey → 仍只允许 1 次，但要是“1 hire+1 recv”做归因需分开记录（旧快照看预计不发生）。
- **状态检查点**（同步后、hire 前都在同一次 worker 内）：`hireItemCount>5`；`freePlaceIds` 含 1；`recommendList` 可能为空 → 发 1 次 getRecommendList；如果返回后仍无候选 → 正常提前结束，**不重发、不换来源（不用 friend/otherHireMap）**。`PEARL_IFACES` 里虽有 `refresh`，本方案不发。
- **预期数值**：若本轮每日免费可领：82 →（+2）84 →（−1）83；若不可领：82→81。**只认实际状态**；`pearlText` 仍应 7000（本轮不 recv）。`freePlaceIds` 应不再含 1。`placeRows[placeId=1]` 的 `state` 从 `idle` 变为非 idle 且出现 labor（`canHire=false`；**只记 `hasLabor=true`、`laborEndTimeText`，不记 laborUid/laborNickname**）。

**第二轮（采集日：`T0 + ≥7200s`，仍选同一本地自然日，避免再次跨日领每日免费）**

| 请求 | 条件 | 上限 |
| --- | --- | --- |
| 启动队列（同上次~3） | 每次 worker 启动 | 计入 cap |
| `gs.pearl.recvOneKey` | `canRecvNum>0` 且已到产出时间；自动线唯一采集接口 | **1** |
| 其它所有 | — | 0 |

- 第二轮 `PEARL_MAX_HIRES_PER_CYCLE=1` 仍保留；hire 后 `freePlaceIds` 为空，`autoHandlePearl` 在 `canRecvNum` 分支后遇到 `!freePlaceIds.length` 直接返回（`work/garden-pearl-line.mjs:138-146`），不会再有 hire/recommend。
- 第二轮硬预算：`AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=8`；预期总队列（启动~3 + recv 1）≈4；若超过 8 → 失败停止。
- 若第二轮 `canRecvNum=0`（时间未到/产出不足）：正常返回，不刷新、不等待于同一进程、不重复跑；在 `laborEndTime` 已过后再安排下一窗口（或记录「未验证」）。
- **不要手动调 `gs.pearlPlace.recv`**：自动线从不调用它，只调用 `recvOneKey`（`work/garden-pearl-line.mjs:121-136`；接口清单 `work/pearl-state.mjs:11-19`）。若 lead 坚持单坑 `recv`，需另立最小脚本验证，不属于本方案。

### 4.4 每类动作请求预算上界（总结）

- **无隔离的当前 `once`（仅保留 AUTO_HANDLE_MATERIAL_SHOP=0）**：不能压到小预算。上次队列 `cycleSentCount=128` 已是实测；各模块可再叠加：收获 ≤28、补种 ≤56（2 pass × 28）、花升级无固定上限、视频/分享/订单/签到/任务等各至多数十次；**没有任何机制保证总请求 < N，除非先显式设置 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE`，但这只会先耗尽前面模块，不能保证珍珠跑到**。本方案不采用。
- **有 `AUTO_ONLY=pearl` 时**：见 §4.3：第一轮队列总上界 12（其中珍珠动作 ≤6），第二轮 8（其中 recv 1）。这是**队列覆盖面（requestSync/rawRequest）**的硬上限；登录 HTTP 握手（`pcAuth/gameLogin/gwLogin/...`）不走该队列，不能由该环境变量限制，但它们是每次登录固定发生，不计作动作。
- **间隔**：`AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000` 在队列 `execute` 内对 `requestSync`/`rawRequest` 两次发送之间强制等（`work/request-queue.mjs:83-85`；`request-queue.mjs:160-179`）。登录 HTTP 不在该队列，因此不能声称它对「全 HTTP」也生效；本方案把它作为「两个业务请求之间 ≥3 秒」的硬约束。

## 5. 推荐的执行顺序（等 lead 批准）

### 5.1 阶段 0：动作前只读核对（现在可重复）

- 用 §1.1 的 GET，以**最新** `/api/runtime`、`/api/profiles`、`/status`、`/settings` 为准，确认：两账号 `desiredState=stopped`、`runningCount=0`、`activeTasks=0`、`legacyProcesses=0`、`recoveryPending=false`，测试号 `settingsEpochMatches=true`。
- 再保存一份**脱敏**动作前快照（见 §5.4 字段）：`summary.updatedAt`、资源文本、等级、土地/订单计数、guard/risk、队列、设置 revision、`pearl.*` 关键字段、`requestQueue.*`。
- 确认控制台启动环境确实包含 `AUTO_HANDLE_MATERIAL_SHOP=0`。这一步 API 读不到，需由 lead 查看启动命令/日志；无法确认就**不启动 once**。
- 前置（新同步后必须仍满足）：`pearl.exists=true`；`hireItemCount>5`（至少 82 或 84）；`freePlaceIds` 含 1；`canRecvNum=0`；`recommendList` 为空（预测 getRecommendList 1 次）；`risk.loginState` 非 expired；`experienceGuard.blocked=false` 且 `breached=false`；若 `loginState=expired` → 停（不可用主号或改账号设置绕过）。

### 5.2 阶段 1：设置 100→5（0 游戏请求）

按 §2.2 发一次 POST，按 §2.3 验证；成功后**到此为止**。这一步不调用 `once`，不启动 worker，不改主号。记录改前/改后哈希与 revision 17→18。

### 5.3 阶段 2：受控实机（必须先有 §4.2 的 `AUTO_ONLY=pearl`，否则不做）

1. 由 lead 安排**受控重启 43722**，启动环境使用 §4.2 列出的环境变量（包括 `AUTO_HANDLE_MATERIAL_SHOP=0`、`PEARL_MAX_HIRES_PER_CYCLE=1`、`AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000`、`AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=12`、`AUTO_ONLY=pearl`）。**此步不属于本轮预检**。
2. 重启后重新查 `/api/runtime`：两账号仍 stopped、`runningCount=0`；若重启恢复改变了 `desiredState` 或出现运行中任务，不得继续。
3. `POST /api/profiles/<测试号>/once`（**不要 POST start**）。等待它退出；读 `lastTaskExits`：exitCode=0、reason completed。期间不要点击其它按钮。
4. 立即读回 `/api/profiles/<测试号>/status`、`/api/profiles/<测试号>/settings`、`/api/runtime`，保存 §5.4 脱敏计数，并核对 §5.5 的成功/失败判定。
5. 在 `T0 + 7200s` 之后（建议 `+5min` 容差），把第一轮的 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 调整为 8（需再受控重启一次控制台/worker 环境；其余 env 不变），再 `POST once` 一次。结束后读回并记录。
6. 无论成败，确认 `desiredState` 仍 stopped、`runningCount=0`；如果存在任何运行中的任务，只对测试号发 `POST .../stop`（别动主号）。不改 desiredState 为 running。
7. 若失败/异常：停止，不做第二次尝试。需要回滚则用 §2.4；若只是结果失败但设置成功，按决定保留 5 或改回 100，并记录。

### 5.4 实机前后必须保存的脱敏计数

所有值只写字段名+数字/布尔；**绝不写账号 id、profileId、label、pcUserId、serverText、token、cookie、settingsEpoch 原值、laborUid、laborNickname**。原始快照若需落盘，只放未跟踪的 `runtime/tmp/...`（不提交 docs）并同样先去标识。

| 来源 | 必记字段 |
| --- | --- |
| `summary` | `updatedAt`、`ok`、`reason`、`cycle`、`step` |
| `summary.resources` | `waterDropText`、`goldText`、`yuanbaoText`、`pearlText`、`flowerShopCoinText`、`satinSilkText`、`buildingMaterialText`、`hireItemCountText`、`doubleGoldRemainingText` |
| `summary.accountLevel` | `level`、`currentExp`、`requiredExp` |
| `summary.land` | `total`、`empty`、`growing`、`mature`、`nextMatureText` |
| `summary.orders` | `residentBoardCompletedCount`、`ordinaryReadyCount`、`ordinaryTotalCount`、`ordinaryCompletedCount`、`customerPendingCount`、`ordinarySubmittedCount`、`mainTaskProgressText` |
| `summary.experienceGuard` | `experienceGuardMode`、`thresholdPercent`、`known`、`blocked`、`breached`、`level`、`currentExp`、`requiredExp`、`remainingExp` |
| `summary.risk` | `cycleErrorCount`、`hasAutomationRisk`、`loginState`、`experienceGuardBlocked`、`loopError`（只记有无，不贴长文本） |
| `summary.queue` 的珍珠/材料/花升级相关 | 每项 `area/status`（如珍珠：`空闲坑位 1，世界推荐 0，雇佣卡 82`）、`pending`、`gateReason`、`state` |
| 原始 `garden-status.json` 的 `pearl` | `exists`、`hireItemId`、`hireItemCount`、`canRecvDailyFree`、`canRecvNum`、`recvDailyDate`（时间非个人）、`freePlaceIds`、`recommendCount`、`placeRows` 的 `placeId,state,canHire,canRecvNum,recvCnt,remainingText,restRemainingText`，以及「该 place 是否有 labor / laborEndTimeText」（**不记 laborUid/laborNickname**） |
| 原始 `garden-status.json` 的 `requestQueue` | `minIntervalMs`、`maxRequestsPerCycle`、`cycleSentCount`、`totalSentCount`、`cycleIfacesCount`；可另记 `lastRecords[].iface/ok`（不含消息全文） |
| `settings`（测试号/主号） | `settingsRevision`、`settingsKeyRevisions`、`settings.pearlHireItemReserveCount`；完整 settings 的 SHA-256（规范化 JSON）作对照，**不写 settingsEpoch 原值** |
| `/api/runtime` | 两账号的 desiredState、mode、recoveryStatus、lastReason、recoveryPending、settingsEpochMatches；`runningCount`、`activeTasks.length`、`legacyProcesses.length` |
| 日志（汇总） | 按 `step` / `iface` 计数（如 `pearlHireSkip`、`pearlHire`、`pearlRecvOneKey`、`pearlRecommendList`、`pearlDailyFreeReceived`、`requestQueueBudgetExceeded` 次数）；**不写原日志行**、不写 `dsName` 等可能带标识的字段 |

### 5.5 成功 / 未验证 / 负收益的判定

- **成功（分两段，缺一不可）**：
  1. 第一轮有恰好 1 次成功的 `gs.pearlPlace.hire`（≤1 尝试），`hireItemCount` 变化符合 `dailyFree（若有）+2` 与 `−1 hire` 的算术；`freePlaceIds` 去掉 1；place1 有 labor 且 `laborEndTime` 被写入（只记有无/文本时间）；无其它资产变动；无任何非允许 `gs.*`。
  2. 第二轮 `gs.pearl.recvOneKey` 恰好 1 次成功，且 **`pearlText` 增加量 == 该次 `pearlRecvOneKey` 日志/动作记录中的 `receivedCount`>0**；`canRecvNum` 回 0；`hireItemCount` 不再减少；没有第二次 hire/recv。
  两段都满足才记为「已实机验证到账」。**100 只是 `$manyNum` 上限，最终写观察到的珍珠数，不写 100 是收益。**
- **未验证**：只改了设置但未跑；或 hire 成功但尚未等到 2h/未执行第二批；或 `canRecvNum=0` 时没有发 recv；都只能记「未验证/待复测」，不能写完成。
- **失败即停（任一）**：`pearlHireSkip` 仍有 `hire-item-reserved`；或 `hire` 0 次/失败；或第一次 hire 就发了 >1 次；或 `hireItemCount` 变化不等于预期；或 `freePlaceIds` 未变/增多；或出现 `gs.pearl.refresh`、`gs.pearlPlace.recv`、`gs.shopCultivate.*`、`gs.cultivate.upgrade`、`gs.usr.share`、`gs.usrLand.harvest`、`gs.usrLand.plant` 等任何非允许 iface；或 `receivedCount` 0/与珍珠增量对不上；或出现任何金币/元宝/水滴/种子等非预期减少；或超队列 cap、出现 `requestQueueBudgetExceeded`、worker 非 0 退出、`loginState=expired`、experienceGuard 阻断。此时不再重试、不补发。
- **负收益**：消耗了 1 张雇佣书而到期后珍珠增量=0（或小于投入且无其它已确认价值）→ 记负收益并停止该路径；出现非预期其他资源下降 → 记「污染/负收益」并停。`manyNum=100` 的配置上限不能用来判正收益。

### 5.6 回滚与收尾

- 设置回滚（若需要）：按 §2.4，以**新的** epoch/revision 发 `{"pearlHireItemReserveCount":100}`；验证主号未动。若成功并 lead 同意，保留 `5` 作为持续目标；不要为了清理把已成功的目标改回去。
- 若采用了 §4.2 的 env 门：测试结束后由 lead 受控重启回原本环境（保留 `AUTO_HANDLE_MATERIAL_SHOP=0`，删除 `AUTO_ONLY`、`PEARL_MAX_HIRES_PER_CYCLE`、队列间隔/上限等测试专用 env）；**至少确认 desiredState 两账号仍 stopped、runningCount=0、没有恢复的 loop**。
- 未跟踪的前后快照、日志只在 runtime；docs 只写脱敏摘要/结论，不提交原始快照、不写绝对路径。

## 6. 未知项、阻塞与风险

1. **旧状态已 23h+ 且跨日**：`canRecvDailyFree`、土地是否成熟、登录是否仍有效、邮件/福利/日常/订单的当前值全部未知；必须下一次同步后重新判定（旧快照 false 不能用于本日）。
2. **`AUTO_HANDLE_MATERIAL_SHOP=0` 无法通过只读 API 验证**：仅来自 lead 交接。控制台重启若漏传，材料商店会恢复；下一轮启动前必须复查（并看启动后日志没有 `gs.shopCultivate.*`）。
3. **没有 `AUTO_ONLY=pearl`**：这是当前最大阻塞。不改代码、又不接受整轮，则本轮无法做干净的珍珠实机。本轮也不能擅自改代码/启动服务。
4. **`PEARL_MAX_HIRES_PER_CYCLE`、队列间隔/上限只能走控制台进程 env**，`/settings` API 改不了；应用 env 需要受控重启 43722（下一轮）。本轮不允许启停。
5. **推荐列表未知**：旧 `recommendCount=0`，下一轮会发 `getRecommendList`，返回可能是 0 → 无 hire。不能因无候选改用 friend/otherHireMap/随机来源；也不能改成 `gs.pearl.refresh` 硬刷（本方案禁止）。
6. **实际产出未知**：`hireTime=7200`、`manyNum=100` 是配置；实际 `canRecvNum`/到账需第二轮真实回包验证。到点后若 `canRecvNum=0` 只记未验证，不重复发。
7. **间隔旋钮只管队列内请求**：`AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` 的 3s 只作用于 `requestSync`/`rawRequest`（`work/request-queue.mjs:83-85`；`game-protocol-gateway.mjs:19-28,46-51`），登录 HTTP 握手不走该队列；若验收要求「所有 HTTP 也 ≥3s」，当前没有该旋钮的证据，需要另加或降低要求。
8. **`AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 超限不是优雅中止**：`queue.send` 抛 `REQUEST_QUEUE_BUDGET_EXCEEDED`（`work/request-queue.mjs:66-82`），模块的 `runCycleStep` 多数会捕获记错误后继续，所以不能以为「超限就自动停 worker」；读到超限/错误计数必须人工停止并判失败。
9. **`AUTO_HANDLE_GARDEN_LAND` 无效**：业务源码中只在 `work/automation-settings-readers.mjs:260` 的清单里出现、没有任何读取点，不是总开关；不能用它来阻止收获/补种。
10. **主号登录已过期且经验保护已 blocked**：只作为「绝不碰」的对照，不用主号做任何验证；任何设置 diff 发现主号 revision/epoch/值变了立即停。
11. **`settingsEpoch` 原值、本机 token 属于易被忽略的泄露点**：只放内存；docs 不写。原始快照中的 `laborUid/laborNickname` 是他人玩家标识，必须遮蔽。

## 7. 本轮只读操作记录（供复核）

- 仅 GET：`/api/session`、`/api/runtime`、`/api/profiles`、`/api/profiles/<测试号>/settings`、`/api/profiles/<测试号>/status`、`/api/profiles/<测试号>/logs`、`/api/profiles/<测试号>/action-log`（只读本地 127.0.0.1:43722）。
- 只读本地：`runtime/status/<测试号>/garden-status.json` 的 `pearl` 与 `requestQueue` 字段；`runtime/logs/<测试号>/auto-plant-20261223-012318.log` 的 step/iface 计数；以及上述源码。
- 没有发 POST、没有连接游戏、没有启停 43722、没有修改任何配置/账号设置/runtime 文件/业务代码。
- 另：本文件为本次唯一新增/修改的文档；未 git add/commit/push，未建分支/worktree。

## 8. 2026-12-24 01:20 执行记录（用户授权后）

- 只把测试号 `pearlHireItemReserveCount` 从 100 改为 5：HTTP 200、`applied=true`、`commitState=committed`、`runtimeSyncStatus=synced`；revision 17→18，`settingsKeyRevisions.pearlHireItemReserveCount` 0→18，epoch 不变。
- 再读比对：settings 仅该 key 变化；测试号状态快照未变；主号 profile/status 深度比较完全相同（revision 13、值 100 未变）；两账号仍 stopped、运行/活动任务 0。
- 首次脚本在发出 POST 前因本地 `crypto` 未定义报错（未发出请求）；只读确认原值后改用 `node:crypto.randomUUID()` 成功发送一次，无重试、无 409/401/超时。
- 未跑 once、未发游戏请求、未写代码；隔离门由 pearl-gate 继续实现中。

## 9. 2026-12-24 02:03 第一轮珍珠雇佣实机结果

- 测试号 only once：HTTP 200、exitCode 0、reason=completed；summary.updatedAt=2026-12-24 02:03:09，`autoOnly=pearl`，pearlActionCount=2、hireCount=1、dailyFreeCount=1、receivedCount=0、cycleErrorCount=0。
- 请求共 8 次（预算上限 12，实际最小间隔 3005ms）：lazySync×3、usrLand.refresh×1、pearl.recvDailyFree×1、getRecommendList×1、getHireStateByUids×1、pearlPlace.hire×1；无其它业务请求、无重试、无业务/超时错误。
- 珍珠：旧快照 7000 → 本轮同步后/动作前 7500 → 结束 7500（本轮净 0，500 是动作前同步看到的差额，不计本轮收益）；雇佣书 82 → 领每日免费 +2 到 84 → 雇佣 −1 到 83。
- 坑位 1：idle→working，laborEndTime=2026-12-24 04:03:10，freePlaceIds 由 [1] 变空，recommendCount=20，canRecvNum=0。采集/领取仍未验证，必须等 04:03:10 后再做第二轮 1 次 recvOneKey，不能把配置 manyNum=100 当收益。
- 结束已恢复控制台：只保留 AUTO_HANDLE_MATERIAL_SHOP=0，已移除 AUTO_ONLY 及队列/雇佣测试环境；两账号 desiredState=stopped、运行/活动任务 0；测试号 rev18/reserve5、主号 rev13/reserve100 均未变。
