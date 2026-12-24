# AUTO_ONLY=roadgrow 单次探针门进度

- 日期：2026-12-24
- 任务：`tree-4d8edd577e4b1db5` / `roadgrow-gate`（团队任务 `task-157`）
- 依据：`docs/specs/2026-12-23-resource-maximization/roadgrow-recon.md` §2/§3/§6，以及 lead 2026-12-24 的最新口径
- 状态：代码与聚焦单测完成；**未实机**（未连接游戏、未跑 once、未启动/停止控制台、未读取或修改 runtime 账号数据、未改配置、未提交 Git）

## 1. 实现范围

只做默认关的 `AUTO_ONLY=roadgrow` 单次探针门：启动前环境判定、登录后只读 `roadGrow.progress` / `roadGrow.recvMap` 的条件判定、至多一次 `gs.roadGrow.recv {id:10000001}`、发送前 pending 落盘与失败/未知不重试。没有改任何账号配置、默认开关或现有 `AUTO_ONLY=pearl` / `flower-rack` 路径。

### 1.1 修改文件

- `work/automation-settings-readers.mjs`：新增 `resolveRoadGrowOnlyAutoLoop`；`assertAutoOnlyValueKnown` 非空白名单只加 `roadgrow`（未知值仍启动前 `AUTO_ONLY_UNKNOWN` 拒绝）；`assertRegularGardenCycleAllowed` 新增 roadgrow 反向拒绝（`AUTO_ONLY_ROADGROW_REGULAR_CYCLE_FORBIDDEN`）。旧 pearl / flower-rack 解析器返回形状与判定未改。
- `work/roadgrow-only-gate.mjs`（新增）：`planRoadGrowOnlyProbe` 纯判定、回包脱敏摘要、`resolveRoadGrowOnlyStatePath`、状态读取与原子写、`runRoadGrowOnlyProbe` 执行一次。无模块级可变状态。
- `work/inspect-garden-dryrun.mjs`：新增 `runRoadGrowOnlyAutoLoop` 适配器；`mainInternal` 在登录（`openGameWsSession` → `gs.index.login` 回包合并）之后、第一条 `gs.usr.lazySync` 之前路由 roadgrow，结束即关 WS 并返回；新增 `requestSync` 导入与导出。
- `work/inspect-garden-cycle.auto-only-roadgrow.test.mjs`（新增）：17 条聚焦测试。
- `work/system/package-green.mjs`：`WORK_FILES` 增加 `roadgrow-only-gate.mjs`。
- 本文件。

未改：`work/automation-game-contract.mjs`、`work/experience-settlement*.mjs`、`work/automation-settings-defaults.mjs`、`work/system/profile-settings-defaults.mjs`、任何配置/默认值、任何 runtime 账号数据。无新依赖、无分支/worktree、未 git add/commit/push。

## 2. 门的设计

### 2.1 启动前判定

- `assertAutoOnlyValueKnown`：`AUTO_ONLY` 未设置或空字符串保持旧行为；`pearl`、`flower-rack`、`roadgrow` 放行；其它任何非空值在 `mainInternal` 最前（读配置/登录前）`AUTO_ONLY_UNKNOWN` 拒绝。只改了白名单与错误提示文案。
- `resolveRoadGrowOnlyAutoLoop(env)`：只有 `AUTO_ONLY=roadgrow` + `ACTION=auto-loop` + `Number(MAX_CYCLES)=1` 返回 `{requested:true, enabled:true, reason:"roadgrow-only-single-cycle"}`；`AUTO_ONLY=roadgrow` 但非 once 抛 `AUTO_ONLY_ROADGROW_UNSAFE`（带 `reasons`）；其它 `AUTO_ONLY` 值返回未启用对象。
- `assertRegularGardenCycleAllowed(env)`：只要 `AUTO_ONLY=roadgrow`，`runGardenCycle` 在第一条周期请求前抛 `AUTO_ONLY_ROADGROW_REGULAR_CYCLE_FORBIDDEN`，不会退回整轮。

### 2.2 路由位置与请求预算

- 路由点在 `openGameWsSession` 完成 `gs.index.login` 并把回包合并成 `syncValue` 之后、`gs.usr.lazySync` / `gs.usrLand.refresh` / 启动经验布防同步 / 花架推荐附加 / 状态文档写入之前。进入后只做门内判定，结束即 `ws.close()` 并 `return`，不进入 `runGardenCycle`。
- 因此这次会话的业务 WS 请求只有既有登录 `gs.index.login` 1 次 + 条件成立时至多 1 次 `gs.roadGrow.recv`，符合 recon §6.2 的 ≤2 上限；不调用 `gs.usr.lazySync`、土地刷新、签到、心跳巡检、任务或其它业务接口。登录链原本的 HTTP 取服/认证前置照旧，没有另建第二个会话。
- 读取的是本次登录回包经现有 merge 得到的 `syncValue.roadGrow`（兼容 `$roadGrow`）；不存在另发一次只读同步请求。

### 2.3 判定表（`planRoadGrowOnlyProbe`）

| 条件 | 结果 |
| --- | --- |
| `roadGrow` / `$roadGrow` 都缺失，或值不是普通对象 | `preflight-blocked`（`roadgrow-missing` / `roadgrow-invalid`），零请求 |
| 两个别名同时存在且内容不一致 | `preflight-blocked`（`roadgrow-conflict`），零请求 |
| `progress` 缺失/类型不对；`progress[1000]` 不是有限 number 或缺失 | `preflight-blocked`，零请求 |
| `progress[1000] < 1` | `preflight-blocked`（`progress-below-threshold`），零请求 |
| `recvMap` 缺失 / 不是普通对象 | `preflight-blocked`（`ledger-missing` / `ledger-invalid`），零请求 |
| `recvMap[10000001]` 为真（truthy） | `already-claimed`，零请求 |
| `progress[1000] >= 1` 且 `recvMap[10000001]` 非真 | `eligible`，唯一允许 `gs.roadGrow.recv {id:10000001}` 一次 |

**与 recon §6.3 的差异（按 lead 最新口径，更保守）**：recon 曾提出“preflight 通过但 `recvMap` 仍缺时，发一次已知可完成的领取以带回账本”。本实现按要求把“账本缺失”也列为零领取请求：没有 `recvMap` 就不会发 `recv`。历史登录回包通常不带 `recvMap`，所以实机首跑很可能以 `ledger-missing` 零请求结束；这是本实现预期的安全结果，不是失败。

### 2.4 pending 状态与不重试

- 状态文件：`runtime/system/roadgrow-gate/<profileId>.json`（新目录），路径由 `PROFILE_SETTINGS_PATH` 的上两级目录 + `PROFILE_ID` 推导，可显式传入 `statePath` 覆盖。没有 `PROFILE_SETTINGS_PATH` 时 statePath 为空 → `preflight-blocked` 且 `state-path-unavailable`，零请求。
- 状态结构：`{version, profileId, probe, lastObservation, updatedAt}`。`probe` 非 null 代表这一次单次探测预算已经使用（或正在使用）。
- 发送前顺序：先原子写（临时文件 + fsync + rename）`probe.phase="prepared"`（含 `probeId`、`iface="gs.roadGrow.recv"`、`args={id:10000001}`、`budget:1`、`createdAt`），再更新为 `"in-flight"`，之后才调用 `requestSync`。任一步写盘失败 → 不发请求（`state-write-failed`）。
- 回包：`gs.roadGrow.recv` 成功且回包 `recvMap[10000001]` 为真 → `confirmed`；业务拒绝 → `rejected`；其余异常/超时/无回包/成功但无 `recvMap` 证据 → `delivery-unknown`。失败与未知都不会清掉 `probe`，后续运行看到任何 `probe` 一律 `state-blocked`、零请求。
- 状态文件损坏、JSON 不合法或版本不认识 → `state-blocked`、零请求。`prepared` 残留（上次崩溃）同样按已尝试处理，不重发。
- 只有“未发请求的观察”会写 `lastObservation`（`preflight-blocked` / `already-claimed` 等），此时 `probe` 保持 null，不消耗单次预算。

### 2.5 接口、契约、经验归类、队列

- 唯一允许的请求：`gs.roadGrow.recv`，参数 `{id:10000001}`。不调用 `gs.roadGrow.recvBox`、不遍历其它任务 ID、不换 ID、不重试。
- 走现有 `requestSync` → 当前激活的请求队列；队列预算不足时 `ws.request` 不会被调用，本门记录 `delivery-unknown`（`errorCode=REQUEST_QUEUE_BUDGET_EXCEEDED`）且不重试。
- `gs.roadGrow.recv` 已在 `work/automation-game-contract.mjs` 登记（domain `level-reward`，`argKeys:["id"]`，`argSchema: G.GS.roadGrowIface.IArg_recv`），也已由 `classifyExperienceInterface` 归为 `none`（`c_task_roadGrow.rewards` 无经验道具）。因此无需改 contract / 经验归类；新增测试直接断言这两点。
- 新模块已加入 `work/system/package-green.mjs` 的 `WORK_FILES`；`npm run check` 的语法与类型门禁覆盖它。

## 3. 测试与验证

### 3.1 运行的命令

- `node --test work/inspect-garden-cycle.auto-only-roadgrow.test.mjs`：**17 pass / 0 fail**
- `node --test work/inspect-garden-cycle.auto-only-pearl.test.mjs work/inspect-garden-cycle.auto-only-flower-rack.test.mjs work/automation-game-contract.test.mjs work/level-reward-state.test.mjs`：**54 pass / 0 fail**
- `node --test work/system-check-script.test.mjs work/system-package-plan.test.mjs work/system-profile-t4-boundary.test.mjs`：**12 pass / 0 fail**
- `npm run check`：语法 701 文件通过；类型门禁致命（TS2304/TS2552/TS2307/TS2305/TS2724/TS2614）0 处 / 基线 0
- `npm run typecheck`：通过（0 致命）

### 3.2 需求覆盖（新增测试）

- 未设门不变：`without AUTO_ONLY all three gates stay off...`；旧 pearl / flower-rack 全量回归 54 pass。
- 非 once 拒绝：resolver 的非 once 组合、`AUTO_ONLY=roadgrow` 下 `runAutomationSession` 启动前 `AUTO_ONLY_ROADGROW_UNSAFE`、`runGardenCycle` 反向拒绝。
- 无账本零请求：`no ledger...`、planner 缺失/非法 `recvMap` 用例、`roadgrow-only runner refuses...`。
- 未达进度零请求：`progress[1000]=0/-3`、`progress`/bucket 缺失/类型未知。
- 已达且未领恰好一次：`eligible unclaimed target sends exactly one recv after pending write...` —— 请求日志精确为 1 条 `gs.roadGrow.recv {id:10000001}`；在请求回调内读盘确认 `probe.phase="in-flight"`、`args/budget` 正确；成功后 `probe.phase="confirmed"`；第二次运行零请求（`state-blocked`）。
- 已领零请求：`recvMap[10000001]` 为真时 `already-claimed`，请求日志为空。
- 失败不重试：业务拒绝 → `rejected` 且第二次零请求；传输异常/无回包 → `delivery-unknown` 且第二次零请求；成功但无 `recvMap` 证实 → `delivery-unknown` 且第二次零请求；`prepared` 残留 / 状态损坏 → 零请求。
- 发送前落盘：请求回调中读盘验证 `in-flight`；状态路径/目录断言 `runtime/system/roadgrow-gate/<profileId>.json`；写盘失败测试 0 请求。
- 队列复用：队列预算耗尽时 `ws.request` 未触达，`errorCode=REQUEST_QUEUE_BUDGET_EXCEEDED`；正常队列路径下请求确实经队列 `send` 发出。
- 接线顺序：源码断言路由在 `openGameWsSession` 之后、第一条 `gs.usr.lazySync` 之前。

## 4. 风险与未验证项

- **未实机**：真实登录回包是否仍带 `roadGrow.progress`、是否带（以及何时带）`recvMap`、`progress[1000]` 是否 ≥1、成功 `recv` 回包是否带 `recvMap`、资产是否 +10 元宝，全部未经实机确认。
- **最可能的首跑结果**：若登录回包没有 `recvMap`（历史抽样即如此），门按 lead 最新口径以 `ledger-missing` 零请求结束；不会走 recon §6.3 的“缺账本时试领一次以带回账本”的探测。要覆盖该路径需 lead 另批方案/授权，不能靠本门擅自发送。
- 本门不写 `garden-status.json` 摘要；可观测证据是 stdout 的 `roadGrowOnlyProbe` JSON 日志与 `runtime/system/roadgrow-gate/<profileId>.json`。
- 状态文件是“这一次不重试”的唯一记忆：若人工删除状态文件，就失去防重发依据；实机结束前不要动它。
- `roadGrow` 与 `$roadGrow` 同时存在但内容不等按冲突零请求；`recvMap` 非普通对象、`progress[1000]` 非 number 均按未知零请求。这些分支都无法从当前快照确认真实服务端是否会出现。
- 登录链原有 HTTP 前置（认证/取服等）不计入“业务 WS 请求 ≤2”的口径；真实运行的总网络请求仍需由 lead 实机时记录确认。
- 失败/未知由 `runRoadGrowOnlyProbe` 记录为终态并返回（不抛出覆盖原始错误）；日志只会带 `errorCategory` 与截断后的 `errorCode`，不贴原始错误消息。

## 5. 下一步

1. 等 lead 审核本实现与测试。
2. 审核后才做**受控实机**（只用测试号；主号零操作；先记录状态基线；只跑 once；跑完核对日志/状态/资产；不得在手机/浏览器同时登录）：设置 `AUTO_ONLY=roadgrow`、`ACTION=auto-loop`、`MAX_CYCLES=1` 及原有账号环境。
3. 若首跑为 `ledger-missing`，是否另行批准“缺账本时的一次试探”由 lead 决定；当前代码不会这样做。

---

## 6. task-162：只读扫描模式 `AUTO_ONLY=roadgrow-scan`（2026-12-24）

- 任务：`tree-4d8edd577e4b1db5` / `roadgrow-gate` / 团队任务 `task-162`。
- 前置事实：task-161 于 2026-12-24 10:06 实机成功（见 `iteration-log.md`）：`progress[1000]=24`，`recvMap` 14→15 key，`10000001` confirmed，状态文件唯一 probe 为 confirmed；但上一轮未记录 `score` / `gradeRecord` / 资产前后值。
- 本轮状态：**只加代码与聚焦测试，未实机、未改配置/默认、未读改 runtime 账号数据、未提交 Git、未建分支/worktree**。

### 6.1 模式与路由

- 新显式模式：`AUTO_ONLY=roadgrow-scan`，只允许 `ACTION=auto-loop` + `Number(MAX_CYCLES)=1`；其它组合启动前抛 `AUTO_ONLY_ROADGROW_SCAN_UNSAFE`（带 `reasons`）。
- `assertAutoOnlyValueKnown` 白名单新增 `roadgrow-scan`；未设置/空串与既有各门仍返回未启用；未知值仍启动前 `AUTO_ONLY_UNKNOWN` 拒绝。
- `resolveRoadGrowOnlyAutoLoop` 原逻辑不变（`roadgrow-scan` 对它返回未启用）；新增 `resolveRoadGrowScanAutoLoop`；`assertRegularGardenCycleAllowed` 新增 `AUTO_ONLY_ROADGROW_SCAN_REGULAR_CYCLE_FORBIDDEN`。
- 主入口仍在 `openGameWsSession`（`gs.index.login`）合并 `syncValue` 之后、第一条 `gs.usr.lazySync` 之前路由；scan 只跑一次登录，结束即 `ws.close()` + return，不进入 lazySync/土地刷新/经验同步/常规整轮，也不写状态文档/garden-status。
- `runRoadGrowOnlyScan` 没有 `request` 参数，模块不 import `requestSync`，不会调用 `gs.roadGrow.recv` / `recvBox` 或任何业务请求；只读登录回包。

### 6.2 白名单候选与聚合输出

- 候选条件（全部满足才列入 `candidateTaskIds`）：任务 id 映射桶 `Math.floor(id / 1e4)`（例 `35240001` 的 `type=3024` 但桶必须是 `3524`，不能用 `type` 代桶）；`progress[bucket]` 为有限 number 且 `>= value`；`type` 为有限 number 且 `!== 4`；`recvMap[id]` 非真（未领）。
- `type=4` 的 3 条消费任务（`40001`、`40002`、`30500001`）即使达标未领也排除，并计入 `excludedConsumptionReachedCount`。`type` 缺失/非数值、`value` 缺失、`progress[bucket]` 缺失或非 number 的任务均不列入候选（分别计数）。
- `recvMap` 缺失/非对象、`progress` 缺失/非对象、`roadGrow` 缺失/非对象、`roadGrow` 与 `$roadGrow` 冲突 → `phase=scan-blocked`、`candidateTaskIds=[]`（未知一律零候选）；旧 probe 对这些账本同样 `action=none`。
- 输出到 stdout `step=roadGrowOnlyScan` 与同一状态文件的 `lastObservation`（`runtime/system/roadgrow-gate/<profileId>.json`；已有 probe 原样保留，状态文件缺失则新建 `probe:null`）。字段白名单：
  - `mode=roadgrow-scan`、`phase`（`scan-observed`/`scan-blocked`）、`reasons`、`at`；
  - `progressKnown`、`progressRawKeyCount`、`progressBucketCount`、`progressBuckets`（仅配置白名单桶的 number 值，如 `{"1000":24}`）、`unknownProgressBucketCount`、`nonNumericProgressBucketCount`；
  - `recvMapKnown`、`recvMapKeyCount`、`claimedKeyCount`（真值 key 数）、`unclaimedKeyCount`（显式 falsy key 数，通常 0）、`unknownRecvMapKeyCount`（不是配置任务 id 的 key 数，仅计数，不输出 key 名）；
  - `configuredTaskCount`、`configuredConsumptionTaskCount`、`configuredClaimedTaskCount`、`unclaimedConfiguredTaskCount`；
  - `reachedConfiguredTaskCount`、`reachedClaimedTaskCount`、`excludedConsumptionReachedCount`、`unknownTypeTaskCount`、`unknownProgressTaskCount`、`invalidTaskConfigCount`；
  - `candidateTaskIds`、`candidateCount`、`candidateScoreKnown`、`candidateScoreSum`；
  - `score`、`scoreKnown`、`gradeRecord`、`gradeRecordKnown`、`claimedGradeIndexes`、`gradeThresholds`；
  - `configuredTotalScore`（当前激活配置 136）、`configuredNonConsumptionScore`（130）；
  - `vipCard`: `itemId`(1008)、`gradeIndex`(1)、`threshold`(25)、`rewardCount`(1)、`scoreKnown`、`gradeRecordKnown`、`alreadyClaimed`、`reachableNow`、`projectedScoreAfterCandidateClaims`、`reachableAfterCandidateClaims`、`shortfallNow`、`shortfallAfterCandidateClaims`。
- 不输出账号/昵称/uid/完整 progress 原对象/`recvMap` 原始 key 名；候选 id 仅来自白名单配置。测试在有 uid/nickname/`SENSITIVE_RECV_KEY` 标记的同步包上断言序列化结果不含这些字符串。
- `score` / `gradeRecord` 缺省语义与既有 `task-extra-progress` 一致：`roadGrow` 存在但字段缺失按 `0` / `[]`；类型不符才判未知（`scoreKnown=false` / `gradeRecordKnown=false`）。

### 6.3 成长积分 / 25 分宝箱 VIP 卡的判断

- 当前激活配置：`$grade=[10,25,60,100]`，`$gradeReward=[[11,10000],[1008,1],[1008,1],[21282,1]]`；25 分档是索引 1（不是 10），奖励 `1008 × 1`（1 天 VIP 卡）；60 分档索引 2 也是 VIP 卡，但这里只关心 25 分档。
- scan 直接输出 `roadGrow.score`、`gradeRecord` 以及 `vipCard` 可达性：`reachableNow` = `score>=25` 且 `gradeRecord` 不含 1；`reachableAfterCandidateClaims` = `score + candidateScoreSum >= 25` 且未领；差多少分看 `shortfallNow` / `shortfallAfterCandidateClaims`。
- **本轮仍不能断言 12/25 前是否拿得到**：上一轮实机没有记录 score/gradeRecord，不能从配置代替真实账本。配置无每日/期限重置字段（`$refreshTime=[0]`，累计制），所以“12/25 前”只在时间安排上相关，不改变 25 分门槛。
- 由已确证的 `progress[1000]=24` 可推：桶 1000 的 7 个登录任务中 `10000001` 已领，其余 `10000002..10000007` 6 个达标；若 `recvMap` 未含它们则均为候选（各 3 分，合计 18 分，配置口径）。若当前 `score+18 >= 25` 且 25 分档未领，则仅这批候选即可到 25；否则仍差 `shortfallAfterCandidateClaims`。
- 下一次 `AUTO_ONLY=roadgrow-scan` 后读取 `vipCard.reachableNow` / `reachableAfterCandidateClaims` / `shortfallAfterCandidateClaims` 与 `gradeRecord` 即可判定。领取 25 分宝箱需要 `gs.roadGrow.recvBox {idx:1}`，**不在 scan 权限内**，本轮不实现不调用。

### 6.4 修改文件

- `work/automation-settings-readers.mjs`：白名单加 `roadgrow-scan`；新增 `resolveRoadGrowScanAutoLoop`；常规轮 guard 加 scan 反向拒绝。
- `work/roadgrow-only-gate.mjs`：导出 `readRoadGrowObject`、`writeRoadGrowObservation`（返回是否写盘成功，保留 probe；原 probe 行为不变）。
- `work/roadgrow-scan.mjs`（新增）：配置读取/归一化、纯扫描报告、`runRoadGrowOnlyScan`。
- `work/inspect-garden-dryrun.mjs`：import、`runRoadGrowScanAutoLoop`、`mainInternal` 的 login 后 scan 路由与导出。
- `work/system/package-green.mjs`：`WORK_FILES` 加 `roadgrow-scan.mjs`。
- `work/inspect-garden-cycle.auto-only-roadgrow-scan.test.mjs`（新增）：9 条聚焦测试；`work/inspect-garden-cycle.auto-only-roadgrow.test.mjs`：把“未设 AUTO_ONLY 各门全关”与白名单测试补上 scan。
- 本文件。

### 6.5 测试与验证（2026-12-24 本轮实跑）

- `node --test work/inspect-garden-cycle.auto-only-roadgrow.test.mjs work/inspect-garden-cycle.auto-only-roadgrow-scan.test.mjs`：**26 pass / 0 fail**（旧 17 + 新 9）。
- `node --test work/inspect-garden-cycle.auto-only-pearl.test.mjs work/inspect-garden-cycle.auto-only-flower-rack.test.mjs work/automation-game-contract.test.mjs work/level-reward-state.test.mjs work/system-check-script.test.mjs work/system-package-plan.test.mjs work/system-profile-t4-boundary.test.mjs`：**66 pass / 0 fail**（2026-12-24 复跑核准）。
- `npm run check`：语法检查 **703 文件**通过；类型门禁致命（TS2304/TS2552/TS2307/TS2305/TS2724/TS2614）0 处 / 基线 0。
- 新测试覆盖：未设 AUTO_ONLY 四门全关且旧行为不变；scan 非 once 启动前拒绝 + `runGardenCycle` 反向拒绝 + 门未启用的 runner 拒绝；scan 集成测试 fake ws 请求数 0 且写 `lastObservation`（`probe:null`、候选过滤、`score`/`gradeRecord`/`vipCard` 聚合）；已 confirmed 的 probe 经 scan 后原样保留，随后 `AUTO_ONLY=roadgrow` 再跑仍 `state-blocked` 零请求；未知账本/缺失 progress/冲突零候选；`type=4` 排除与桶 `floor(id/1e4)` 证明；隐私标记不泄漏；激活配置加载 64 任务/39 桶/3 条 type=4/136 分/130 非消费分/25 分 VIP 档。

### 6.6 风险与未验证边界

- **未实机**：scan 尚未对真实登录回包运行；真实 `score`、`gradeRecord`、全部桶进度、其余 49 个左右未在 `recvMap` 中的任务是否已满足、25 分是否可达，均待下一次受控实机 scan。
- 仍不由本门领取任何任务或宝箱；只输出可复核候选。即使 `reachableNow=true`，也需另行走既有/经批准的领取入口（特别 `recvBox` 未实现）。
- 活跃配置若未来更新（`$grade`/任务表变动），白名单候选与分数口径会随配置变化；9 条测试里的“64 任务/39 桶/136 分/130 非消费分”是当前激活配置的快照断言，配置更新时需同步复核。
- scan 只写同一状态文件的 `lastObservation`。若状态文件损坏/版本不符，`writeRoadGrowObservation` 返回 false（`stateWritten:false`），不会覆盖原文件；日志仍输出扫描结果。若状态文件不存在，会新建 `{probe:null}`，之后 `AUTO_ONLY=roadgrow` 仍可正常进入单次探针判定。
- 未改状态文档输出（`garden-status.json`/队列计数）；需要后续单独设计。

---

后续 task-164 新增了 25 分 VIP 宝箱的单次领取门，见 `docs/specs/2026-12-23-resource-maximization/roadgrow-vip-box-progress.md`。
