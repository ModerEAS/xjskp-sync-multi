# 日常循环实测记账（花精华掉率 / 收获经验 / 培育卡等）方案

- 日期：2026-12-17
- 状态：已完成（未 commit；仅本地验证，未实机）
- 关联：`docs/specs/2026-12-17-benefit-max/plan.md` §7.2 / §8（O1 花精华掉率等实测项）、`docs/specs/2026-12-17-benefit-max/code-audit.md` §3/§4/§5/§6/§10、`docs/specs/2026-12-09-project-slim-modules/`（§18.14–§18.21 规矩）

## 1. 目标与边界

把「配置里查不到、只能实测」的数据统计写进现有日常循环，以后每天跑循环自动累积；**只做本机记账**。

硬边界（不做任何一条都算违规）：

- **不增加任何游戏请求**；不改现有判定、默认值、请求顺序、请求间隔。
- 不改既有动作的返回值/字段语义；统计失败不得影响循环（记账异常只进状态或忽略，不抛出到主流程）。
- 不碰实机：不登录、不发请求、不启停控制台；测试只用假 ws 夹具。
- 不 `git add` / 不 commit；不建分支、不建 worktree（单分支 main）。
- 原始数据只落 `runtime/`（已被 `.gitignore` 忽略）；docs 只写脱敏口径与结论，不写完整账号编号、本机用户名、绝对路径；账号统一写「测试号」「主号」。

## 2. 为什么这些数据必须实测（代码里查不到）

依据 `code-audit.md` 与 `benefit-max/plan.md`：

| 数据 | 代码/配置现状 | 只能靠哪类观测 |
| --- | --- | --- |
| 花精华 22xxx 掉率 | 363 张表无掉率/权重；`c_drop` 只有金币/元宝/铜钱且客户端 `0` 引用；`c_flower.eliteId` 只给对应关系（23001→22001 等） | 每次收获前后 `bag[22xxx]` 变化，按花种/等级累计样本 |
| 收获经验 `harvestExp` 实际到账 | `c_flowerLvl.harvestExp` 是配置值；客户端对收获经验不计算 | 每次收获前后 `data.lvl/lvlExp` 原始值；升级时按 `c_lvl` 阈值换算总经验 |
| 收获花材/材料实际到账 | 收获回包 `$usrTot.itemAddChg`/`oi` 由服务端决定；`harvestExp` 与订单 `exp` 不同 | 每次收获前后 `bag[23xxx/24xxx]`、`bag[14xx]` 变化 |
| 金币实际到账 | 收获/订单/花架/水车等随机或服务端结算 | 每次收获前后 `data.gld`；每轮净变化另记 |
| 培育卡 1038 / 加速卡 1001 获得 | 1038 来源表全表查无；12-09 旧包无 1038；1001 在旧包已有；服务端活动/邮件/任务可能发放 | 每次观测到 `bag[1038]/bag[1001]` 比上次观测增加时记一次获得事件 |
| 元宝/水滴/花坊币/珍珠/公会币/花瓶等净变化 | 随机掉落、活动、邮件、升级等来源多且部分查不到 | 每轮开始/结束快照差；无法归因的一律标「本轮净变化」 |

> 诚实口径：掉率 = 收获动作中观察到该花精华增加的正增量累计；**不把「本轮净变化」中的精华变化算作收获掉落**。经验换算若缺 `c_lvl` 阈值，只保留原始前后值并标 `exact: false`。

## 3. 统计口径

### 3.1 每次收获动作（逐次）

触发点：`gs.usrLand.harvest`（逐块）与 `gs.fmlLand.harvest`（公会土地批量）；另 `harvestMatureLands` 也被心跳/花笺自然完成复用，统一在同一个函数内记账。

记录：

- 目标：`targets[]`（`landId`、`flowerId`、`level`）；按 `flowerId + level` 归并。
- 目标花：`bag[flowerId]` 前后值与增量（23xxx/24xxx）。
- 对应花精华：由 `c_flower[flowerId].eliteId` 映射，记录 `bag[eliteId]` 前后值与增量；一次动作内多个目标映射到同一精华时不硬拆，标 `ambiguous`。
- 金币：`data.gld` 前后值与增量。
- 经验：`data.lvl`、`data.lvlExp`、`data.nextExp` 原始前后值；`delta` 计算规则：
  - 同级：`after.lvlExp - before.lvlExp`（`method: same-level-lvlExp-diff`，精确）。
  - 跨级（含跨多级）：用 `c_lvl[k].exp` 作为各级阈值，`totalExp(level, lvlExp) = Σ_{k=1}^{level-1} c_lvl[k].exp + lvlExp`，`delta = totalExp(after) - totalExp(before)`（`method: c_lvl-threshold-sum`）。若中间级别阈值缺失，则 `delta: null, exact: false, method: raw-only` 并注明无法精确换算。
  - 若服务端升级时丢弃溢出经验，跨级换算会偏小；记录原始前后值以便事后复核，这一点在状态里注明。
- 花材/材料库存变化：本次动作内 `bag[23xxx/24xxx]`、`bag[14xx]` 全部非零增量；另记 1038/1001/53、水滴、元宝、花坊币、珍珠、花瓶（vaseMap）本次的非零增量。
- 回包无同步数据：仍计 1 次收获动作但 `observed: false`，不伪造增量。

### 3.2 每轮开始/结束

「轮」= 一次 `runGardenCycle` 调用。

- 轮初快照（`beginRound`）：本轮进入时 `syncValue` 的关键资源库存。
- 轮末快照（`finishRound`）：本轮所有步骤结束后的 `syncValue`（正常返回与单样本早退路径都记）。
- 关键资源：元宝 1、金币 11、水滴 7、花坊币 1002、珍珠 1006；`bag` 中 14xx 培育材料、22xxx 花精华、1038/1001/53；`vaseTot.vaseMap`；另附 `lvl/lvlExp`。
- 本轮净变化 = 轮末快照 − 轮初快照；记录变化的资源与经验换算结果，统一标注「本轮净变化」，**不归因到具体动作**（例如轮中商店/订单/邮件等来源无法逐个归因）。

### 3.3 持续累计（跨轮/跨日/重启）

- 全量累计：收获动作数、收获地块数、来源分布、累计金币/经验增量（经验另记精确/未知次数）、各 22xxx 花精华正增量（掉落）、各花种+等级的次数/增量/均值、培育卡 1038 与加速卡 1001 获得次数与数量、观察天数、观察轮数、最近卡获得事件。
- 最近明细（控制文件大小）：最近 7 天按日聚合、最近 20 轮（含首尾快照与净变化）、最近 100 条收获动作、最近 50 条卡获得事件。
- 观察天数：按游戏自然日（上海时区 `YYYY-MM-DD`）去重；跨日保留累计总量。
- 卡获得检测：每次观测（轮初/轮末/收获后/循环步骤后/启动）比较 `bag[1038]/bag[1001]` 与上次观测值；首次只建基线不算获得；增加时记 `delta` 事件；减少只更新基线；重启后从文件中的上次观测值继续比较。
- 观察点：轮初、轮末、每次收获后、每个 `runCycleStep` 采纳新同步后（只读比较，不发请求）、启动状态写入前。

## 4. 模块与接线（最小改动）

### 4.1 新模块（职责单一、纯函数优先）

1. `work/loop-measurements.mjs`（纯口径与聚合）
   - 资源快照提取 `captureResourceSnapshot(syncValue)`；关键资源/花材/精华/材料/卡/花瓶分类。
   - `diffResourceSnapshots` / `computeExperienceDelta` / `buildHarvestRecord`：纯函数，便于单测。
   - `createEmptyLoopMeasurements` / `applyHarvestRecord` / `observeSnapshot` / `appendRound` / `pruneLoopMeasurements` / `normalizeLoopMeasurements` / `buildLoopMeasurementsStatusView`。
   - 模块内**无模块级可变状态**（配置读取只用既有只读缓存加载器）。
2. `work/loop-measurements-store.mjs`（落盘）
   - `resolveLoopMeasurementsStatePath`：显式 `LOOP_MEASUREMENTS_STATE_PATH` / `PROFILE_SETTINGS_PATH` 推导 `runtime/system/loop-measurements/<profileId>.json` / `STATUS_DOC_DIR` 兜底 `<状态目录>/loop-measurements.json` / 都没有则 `null`（仅内存，不写盘）。
   - `loadLoopMeasurements` / `saveLoopMeasurements`：原子写（临时文件 + rename）；损坏/缺失返回空统计并标状态；读写失败不抛到主流程。
3. `work/loop-measurements-runtime.mjs`（运行时适配）
   - `getOrCreateLoopMeasurementsRuntime(automationState)`：把运行时挂到状态宿主 `automationState.loopMeasurements`（新增字段），路径变化自动重载；提供 `observe` / `recordHarvestAction` / `beginRound` / `finishRound` / `getStatusView`。

### 4.2 接线点

- `work/automation-state.mjs`：新增 `loopMeasurements: null`（状态宿主字段，非模块级单例）。
- `work/inspect-garden-dryrun.mjs`（唯一写者，最小接线，不重排/不重构）：
  - `runGardenCycle` 入口：确保 runtime、`beginRound(syncValue)`；把 runtime 放进本次 `options.loopMeasurements`。
  - `adoptCycleStepSync`：采纳新同步后调用 `observe`（仅本地比较，无请求）。
  - `runGardenCycle` 正常 `printSummary` 前、单样本早退 `writeStatusDocuments` 前：`finishRound(syncValue)`。
  - `waitWithOnlineHeartTick`：确保 runtime 并把 runtime 放进本地 `options`，让等待期心跳收获也记账；状态写入经 `automationState` 自动带上统计。
  - `mainInternal` 启动状态写入前：确保 runtime 并 `observe` 一次（让重启后首屏状态带累计值，并检测停机期间的卡增加）。
- `work/garden-land-plant-line.mjs`：`harvestMatureLands` 每次 `gs.usrLand.harvest` 成功后调用 `options.loopMeasurements.recordHarvestAction`；`handleTimeCriticalGrowth` 透传 `loopMeasurements` 给收获。
- `work/heartbeat-line.mjs`：`autoHarvestFmlLand` 在 `gs.fmlLand.harvest` 成功后调用 `options.loopMeasurements.recordHarvestAction`（目标来自 `status.rows`）。
- `work/cyclic-note-line.mjs`：花笺自然完成的 harvest 路由只把 `options.loopMeasurements` 透传给 `harvestMatureLands`（其余选项保持原样，避免改变时间口径）。
- `work/status-document-store.mjs`：`statusJson` 顶层新增 `measurements`（紧凑视图：累计、按花种/等级、最近 7 天、最近轮摘要；完整明细在 runtime 文件）。不重排既有字段。

> 所有接线点只调用本地记账；不新增、不删除、不移动任何游戏请求；既有默认值/判定/顺序/间隔零改动。

## 5. 落盘位置与格式

- 主文件（正式循环，控制台托管账号）：`runtime/system/loop-measurements/<profileId>.json`（由 `PROFILE_SETTINGS_PATH` 上两级推 `runtimeDir`；不写进 docs/git）。
- 兜底（显式 `STATUS_DOC_DIR` 且无 settings 路径时）：`<状态目录>/loop-measurements.json`；单测传入临时目录，不碰真实 `runtime/`。
- 无任何路径配置：仅内存累计，不写盘，状态里标 `unconfigured`。
- 格式：JSON，单根对象（`schemaVersion: 1`、`kind: "loop-measurements"`、`createdAt`、`updatedAt`、`totals`、`byFlower`、`recentDays`、`recentRounds`、`recentHarvests`、`recentCardGains`、`observedDayKeys`、`lastObservedCards` 等）；原子写；损坏时新开统计并把加载状态标 `invalid`。
- 状态文档：`garden-status.json` 顶层 `measurements`（含 `storage`、`totals`、`byFlower`、`recentDays`、`lastRound`、`recentRounds` 摘要、`limits`、`note`）；不含绝对路径（只显示文件名与类型）。
- 大小控制：全量累计与按花种/等级聚合常驻；明细限最近 7 天 / 20 轮 / 100 次收获 / 50 条卡事件；`observedDayKeys` 只是去重日键。

## 6. 验收与测试（TDD）

先写测试并确认失败，再实现：

1. `work/loop-measurements.test.mjs`（纯函数 + 落盘）
   - 快照提取：1/11/7/1002/1006、14xx、22xxx、1038/1001/53、23xxx/24xxx、`vaseTot.vaseMap`。
   - 经验换算：同级差值；跨 1 级与跨多级（合成 `c_lvl` 阈值）；缺阈值 → `raw-only`/`exact:false`；等级下降 → 原始值保留。
   - 收获记录：目标花/对应精华/金币/经验/材料/花材增量；多目标批量时金币经验不伪归因；同精华歧义不硬拆；`observed:false` 不伪造。
   - 累计聚合：按花种/等级次数/增量/均值、精华正增量掉落、卡获得检测（首次基线不算、增加记、减少更新基线不重复计、重复观测不重复计）。
   - 轮净变化：非收获来源变化（如心跳/其他步骤导致金币变化）计入「本轮净变化」且不进入收获累计。
   - 观察天数、最近 N 天/N 轮/N 次裁剪、全量累计保留；路径解析（settings 推导 / status dir / 显式 / 无）；落盘后重新加载一致；损坏文件降级。
2. `work/inspect-garden-cycle.loop-measurements.test.mjs`（走现有循环 + 假 ws）
   - 一轮收获：请求序列与基线一致（无新增 iface）、状态 JSON 有 `measurements`、runtime 文件有逐次收获明细、按花种/等级累计正确。
   - 两轮/重启（cache-bust 重新 import 主文件）：累计跨进程保留，不覆盖。
   - 跨日：不同 `Date.now` 日键，观察天数 +1，累计不丢。
   - 卡增加：`bag[1038]/[1001]` 增加时记录获得次数；下轮不重复计。
   - 轮净变化：非收获步骤造成的变化进入 `lastRound.net`，收获累计不虚增。
   - `writeStatusDocuments` 缺 runtime 时也不抛错。
3. 回归与门禁
   - 改前/改后跑：`npm run typecheck`、`node --check` 新增/修改文件、目标请求序列相关测试；只与改前红名/数量对比，不跑全量。

## 7. 未覆盖 / 风险 / 待定

- 未实机验证：本任务不允许实机；只跑假 ws 测试。首次真实循环需观察文件是否生成、是否零请求变化。
- 公会土地（`gs.fmlLand.harvest`）与花笺自然完成收获走同一记账函数，但测试用假回包覆盖有限；真实回包若不含 `$usrTot.data.bag` 会标 `observed:false` 或从合并后的 sync 计算。
- 经验换算假设 `c_lvl[k].exp` 为各级升级阈值且 `lvlExp` 为当前级内经验；若服务端升级丢溢出经验，跨级增量是下限（原始前后值已保留）。
- 卡获得检测是「两次观测之间数量增加」口径：若同一次观测间隔内先增后减到不高于基线，则看不到；轮末/轮初/每步/每次收获都会观测，日常循环下覆盖较好。
- 轮净变化无法归因到具体动作（按需求只标「本轮净变化」）；轮中跨日时轮记录归到结束日。
- 未改状态页 HTML/Markdown 渲染；`measurements` 先写入状态 JSON 与 runtime 独立文件。
- 直接 `run-auto-plant.ps1` 手工单账号入口若未设置 `PROFILE_SETTINGS_PATH`/`STATUS_DOC_DIR`/`LOOP_MEASUREMENTS_STATE_PATH`，统计只存在内存；控制台托管循环（设置上述 env）会持久化。可在需要时补 env 或显式路径。

## 8. TDD 与验证记录（2026-12-17）

### 8.1 先写失败测试（TDD 红）

- 先落盘 3 个测试文件：`work/loop-measurements.test.mjs`（16 例）、`work/loop-measurements-store.test.mjs`（4 例）、`work/inspect-garden-cycle.loop-measurements.test.mjs`（5 例）。
- 实现前运行：`node --test work/loop-measurements.test.mjs work/loop-measurements-store.test.mjs work/inspect-garden-cycle.loop-measurements.test.mjs`
  - 结果：红。缺失模块/字段（`ERR_MODULE_NOT_FOUND`、`state.loopMeasurements` 不存在、runtime 统计文件不存在、状态 JSON 无 `measurements`、跨进程/跨日断言失败）。
- 实现后同命令：**25 / 25 通过**（16 + 4 + 5）。

### 8.2 门禁

- `npm run typecheck`：通过；致命（TS2304/TS2552/TS2307/TS2305/TS2724/TS2614）**0 处 / 基线 0**（诊断 2639 条，均非致命）。
- `node --check`：新增 3 个模块 + 修改的 6 个模块全部通过（`loop-measurements.mjs`、`loop-measurements-store.mjs`、`loop-measurements-runtime.mjs`、`inspect-garden-dryrun.mjs`、`status-document-store.mjs`、`automation-state.mjs`、`garden-land-plant-line.mjs`、`heartbeat-line.mjs`、`cyclic-note-line.mjs`）。

### 8.3 改前/改后目标测试（只跑相关文件，未跑全量回归）

| 测试文件 | 改前（tests/pass/fail） | 改后（tests/pass/fail） | 说明 |
| --- | --- | --- | --- |
| `work/inspect-garden-cycle.pearl-and-harvest.test.mjs` | 4 / 3 / 1 | 4 / 3 / 1 | 红名相同：`runGardenCycle rechecks free speed-up after mid-cycle actions even without watering`（既有红，见 known-red-baseline） |
| `work/inspect-garden-cycle.heartbeat-mature-harvest.test.mjs` | 2 / 1 / 1 | 2 / 1 / 1 | 红名相同：`waitWithOnlineHeartTick stops a partial mature harvest at the experience boundary`（既有红） |
| `work/inspect-garden-cycle.pearl-hire.test.mjs` | 2 / 2 / 0 | 2 / 2 / 0 | 绿 |
| `work/inspect-garden-cycle.heartbeat-and-water.test.mjs` | 6 / 6 / 0 | 6 / 6 / 0 | 绿 |
| `work/cyclic-note-flow.test.mjs` | 11 / 11 / 0 | 11 / 11 / 0 | 绿 |
| `work/dryrun-callsite-arity.test.mjs` | 6 / 6 / 0 | 6 / 6 / 0 | 绿（state 形参规矩未被破坏） |
| `work/status-document-state.test.mjs` | 7 / 7 / 0 | 7 / 7 / 0 | 绿 |

补充目标文件（改后）：`work/loop-measurements.test.mjs` 16/16、`work/loop-measurements-store.test.mjs` 4/4、`work/inspect-garden-cycle.loop-measurements.test.mjs` 5/5、`work/dryrun-source-bundle.test.mjs` 4/4、`work/status-page-stop.test.mjs` 4/4、`work/inspect-garden-cycle.runtime-setting-resolvers.test.mjs` 7/7、`work/inspect-garden-cycle.gateway-sync-and-runtime-guards.test.mjs` 3/3、`work/status-artifact-fingerprint.test.mjs` 2/2、`work/status-doc-write.test.mjs` 8/8、`work/time-authority.test.mjs` 21/21。

### 8.4 请求序列取证

- 新集成用例对同一假 ws 夹具断言 `ifacesIgnoringLazySyncAndEnters(requestLog)` 精确等于 `["gs.usrLand.refresh", "gs.usr.heartTick", "gs.usrLand.harvest", "gs.usrLand.refresh"]`（改前用同一夹具探针实测同序列）；收获、跨进程重启、跨日、心跳净变化 4 条用例均逐字断言，无新增 iface。
- 另由既有请求序列相关测试（上表）改前/改后红绿不变佐证。

### 8.5 实现状态

- 未 `git add` / 未 commit；未建分支/worktree；未执行实机请求；未改任何游戏请求/判定/默认值/顺序/间隔。
- 本文件随实现更新；未单独新建 progress/acceptance/notes（按 lead 要求以本 plan.md 为唯一方案/验收记录，避免扩大文档范围）。

## 9. 更新记录

- 2026-12-17：初稿落盘（只读侦察后）；随后 TDD 实现并补验证记录（§8）；未 commit。