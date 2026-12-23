# AUTO_ONLY=pearl recv-only 阶段约束：进度与验收说明

- 日期：2026-12-24（Asia/Shanghai）
- 任务树：`tree-4d8edd577e4b1db5` / `pearl-recv-guard`（团队任务 `task-144`）
- 状态：**代码、聚焦测试与门禁完成；未实机验证**
- 边界：本轮只在单分支 `main` 上工作，未建 worktree；未 `git add/commit/push`；未启停控制台；未连接游戏、未运行 once；未读取原始日志（rawUID/昵称）；未触碰主号、账号设置或 `runtime` 账号数据。事故只引用 lead 给出的脱敏计数。

## 1. 事故背景与修复目标

2026-12-24 04:06，测试号在 `AUTO_ONLY=pearl` once 中执行 `gs.pearlPlace.recvOneKey` 成功后，同一次 `autoHandlePearl` 调用继续发出 `gs.pearl.getRecommendList` → `gs.pearl.getHireStateByUids` → `gs.pearlPlace.hire`，发生 1 次计划外雇佣。该轮请求队列 7 条（`lazySync` 2 + `usrLand.refresh` 1 + `recvOneKey` 1 + `recommend` 1 + `hireState` 1 + `hire` 1），预算 10 未超，但违背「只验证领取、不要 hire」的边界。结果（lead 脱敏计数）：珍珠 7500→7900（+400），`receivedCount=200`；雇佣书 83→80（-3）；产生新的 `laborEndTime`。仅限制 `PEARL_MAX_HIRES_PER_CYCLE=1` 无法阻止这一次雇佣，必须从代码上约束阶段。

目标：给 `AUTO_ONLY=pearl` 隔离门增加显式、失败关闭的 `recv-only` 阶段约束。启用后只允许一次 `gs.pearlPlace.recvOneKey`，成功或失败都立即结束，本轮绝不进入 recommend / getHireStateByUids / hire / dailyFree（也不调用 refresh）；阶段未设置时保持原行为。普通自动化、默认值与账号设置不改。

## 2. 接口设计（环境变量）

新增环境变量：`AUTO_ONLY_PEARL_STAGE`。

| `AUTO_ONLY_PEARL_STAGE` | `AUTO_ONLY` / 路径 | 行为 |
| --- | --- | --- |
| 未设置或空字符串 | 任意 | **保持旧行为**；`resolvePearlOnlyAutoLoop` 返回对象与改动前逐字段一致，不出现 `stage` 字段 |
| `recv-only` | `AUTO_ONLY=pearl` 且 `ACTION=auto-loop`、`MAX_CYCLES=1` | 隔离门启用并带 `stage: "recv-only"`，走 recv-only 专用分支 |
| `recv-only` | `AUTO_ONLY` 不是 `pearl` | 启动前失败关闭：`AUTO_ONLY_PEARL_STAGE_REQUIRES_AUTO_ONLY_PEARL`，不静默执行普通自动化 |
| 其它任意非空值（含 `recv`、`recv_only`、`RECV-ONLY`、带前后空格的写法） | 任意 | 启动前失败关闭：`AUTO_ONLY_PEARL_STAGE_UNKNOWN` |
| `recv-only` | `AUTO_ONLY=pearl` 但不在 once 路径 | 仍按原有隔离门拒绝：`AUTO_ONLY_PEARL_UNSAFE`（带 `reasons`） |

补充校验：直接调用 `autoHandlePearl` 时若传入未知的非空 `options.pearlStage`，抛 `PEARL_STAGE_UNKNOWN`（失败关闭）；`runPearlOnlyAutoLoop` 在 `options` 之后强制写入 `pearlStage: gate.stage`，调用方不能覆盖。

### 2.1 recv-only 阶段内的行为

1. `AUTO_HANDLE_PEARL=0`：沿用原有禁用短路（`pearlHandleSkip`），零请求。
2. 没有珍珠状态（`status.exists=false`）：记 `pearlReceiveSkip` / `reason=recv-only-no-pearl-state`，零请求直接结束；**不调用 `gs.pearl.refresh`**（即使 `PEARL_REFRESH_WHEN_MISSING` 非 0）。
3. `status.canRecvNum <= 0`（未成熟 / 无候选）：记 `pearlReceiveSkip` / `reason=recv-only-no-recv-candidate`，零请求直接结束；不发 recv、不发 `recvDailyFree`。
4. `status.canRecvNum > 0`：只调用一次 `gs.pearlPlace.recvOneKey`（参数 `{}`），合并回包，写 `pearlRecvOneKey` / `pearlRecvOnlyStop` 日志后立即返回，结果固定为 `actionCount: 1`、`receivedCount: 领取前 canRecvNum`、`hireCount: 0`、`dailyFreeCount: 0`。
5. `recvOneKey` 失败：`requestSync` 抛错直接向上冒泡（不捕获、不降级为继续雇佣、不重试）。
6. 本阶段禁止的接口：`gs.pearl.getRecommendList`、`gs.pearl.getHireStateByUids`、`gs.pearlPlace.hire`、`gs.pearl.recvDailyFree`、`gs.pearl.refresh`。它们不会被初始化、计划或调用。

实现位置：`work/garden-pearl-line.mjs` 新增独立函数 `autoHandlePearlRecvOnly`，`autoHandlePearl` 在原有 `AUTO_HANDLE_PEARL=0` 判断后、旧完整流程之前直接分支进入；专用函数在 recv 后直接 return，不复用后续的每日免费、推荐或雇佣代码。

## 3. 修改文件

- `work/automation-settings-readers.mjs`：新增导出 `PEARL_ONLY_STAGE_ENV`（=`AUTO_ONLY_PEARL_STAGE`）、`PEARL_ONLY_RECV_ONLY_STAGE`（=`recv-only`）、纯函数 `resolvePearlOnlyStage(env)`；`resolvePearlOnlyAutoLoop(env)` 接入阶段校验与 `stage` 字段（仅显式设置时出现）。
- `work/garden-pearl-line.mjs`：新增 `autoHandlePearlRecvOnly`；`autoHandlePearl` 校验可选 `pearlStage` 并在 recv-only 时提前分支；旧路径代码未改。
- `work/inspect-garden-dryrun.mjs`：`runPearlOnlyAutoLoop` 把已解析的 `gate.stage` 以 `pearlStage` 传给 `autoHandlePearl`，并补充阶段注释；不进入 `runGardenCycle`。
- `work/inspect-garden-cycle.auto-only-pearl.test.mjs`：补充 `buildMaturePearlSync`、`buildHirableAfterRecvResponse`、`createRecvOnlyWs`、`createPearlWs` 的可选 `recvResponse`、`buildPearlSync` 的 `placeMap/recommendList` 覆盖；新增 5 条测试（8→13 条）。
- `docs/specs/2026-12-23-resource-maximization/pearl-recv-guard-progress.md`：本文件（新增）。
- 未修改：`docs/` 下已有文件、`work/system/`、账号设置/默认值、请求契约、`runtime/`。未新增游戏接口。

## 4. 测试与验收记录

### 4.1 先写测试（红灯）

先追加聚焦用例，再跑 `node --test work/inspect-garden-cycle.auto-only-pearl.test.mjs`：

- 结果：tests 12、pass 8、fail 4（exit 1）——其中 3 条是功能缺失导致的预期红灯；1 条（legacy 回归用例）是测试期望笔误（recv+hire 共 2 个动作，初写为 1），已改为 2 后随实现验证通过。
- 3 条功能红灯：
  - `pearl stage accepts only explicit recv-only under AUTO_ONLY=pearl and fails closed otherwise`：旧解析器不识别 `stage`。
  - `recv-only stage stops after one recvOneKey even when the place becomes hireable`：旧代码先发 `gs.pearl.recvDailyFree`（因为测试特意让每日免费可领），触发 `unexpected iface gs.pearl.recvDailyFree`。
  - `recv-only stage sends zero business requests when pearls are immature, missing, or disabled`：同上，旧代码会发 `gs.pearl.recvDailyFree`。

### 4.2 实现后最终验证命令与结果

所有命令在仓库根目录执行（Windows、pwsh）：

| 命令 | 结果 |
| --- | --- |
| `node --test work/inspect-garden-cycle.auto-only-pearl.test.mjs` | **13/13 通过**，fail 0，exit 0 |
| `node --test work/inspect-garden-cycle.auto-only-pearl.test.mjs work/inspect-garden-cycle.pearl-hire.test.mjs work/inspect-garden-cycle.pearl-and-harvest.test.mjs work/inspect-garden-cycle.pearl-sync-water.test.mjs work/pearl-state.test.mjs work/inspect-garden-cycle.auto-only-flower-rack.test.mjs` | 44 条：**pass 43 / fail 1**，exit 1。唯一失败 `runGardenCycle rechecks free speed-up after mid-cycle actions even without watering`（`work/inspect-garden-cycle.pearl-and-harvest.test.mjs`）是既有已知红（见 `docs/specs/2026-12-09-project-slim-modules/known-red-baseline.md`，另有历史基线记录）；该用例 `AUTO_HANDLE_PEARL=0` 且未设阶段，不在本次改动路径上，失败内容为缺少 `gs.shopCultivate.enter`，与珍珠/阶段无关。 |
| `node --test work/cyclic-note-flow.test.mjs work/cyclic-note-natural-completion.test.mjs` | **20/20 通过**，fail 0，exit 0（覆盖循环便签走 `autoHandlePearl` 的旧路径） |
| `npm run typecheck` | 通过，exit 0；致命（TS2304/TS2552/TS2307/TS2305/TS2724/TS2614）0 处 / 基线 0 |
| `npm run check`（`tools/check-all.mjs`） | 通过，exit 0；语法检查 699 文件通过；类型门禁通过（致命 0 / 基线 0） |

说明：`pearl-and-harvest` 的那条既有红在单独运行该文件时同样复现（4 条中 3 过 1 红），不是本次改动引入。

### 4.3 需求覆盖对照

| lead 的验收点 | 覆盖测试 | 观察到的结果 |
| --- | --- | --- |
| recv 后 place 变可雇仍不继续 hire | `recv-only stage stops after one recvOneKey even when the place becomes hireable` | `recvOneKey` 回包把 1 号地块变为空闲可雇：`freePlaceIds=[1]`、`recommendList.length=1`、仍报 `canRecvNum=12`；请求日志只有 `gs.pearlPlace.recvOneKey`，未出现 recommend / hireState / hire |
| 只有 recv 请求、无 recommend/hire | 同上 | 请求日志 `["gs.pearlPlace.recvOneKey"]`；每日免费虽可领（`recvDailyDate` 为前一天），`pearlDailyFreeCount=0`；`$usrTot` 雇佣书保持 99 不变 |
| 预算/资格/保留数不绕过 | 同上 + `recv-only stage sends zero business requests ...` + 既有用例 | recv-only 用例故意设 `PEARL_MAX_HIRES_PER_CYCLE=9`、`pearlHireItemReserveCount=0`、雇佣书 99 张（雇佣预算/保留数最宽松），仍只领取不雇佣；未成熟（`canRecvNum=0`）、无状态、`AUTO_HANDLE_PEARL=0` 时零请求；原有 reserve=100 阻止 hire 的用例仍通过 |
| 未启用阶段保持旧行为 | `without the stage env AUTO_ONLY=pearl keeps the legacy recv then hire behavior` + 原有 8 条用例 | 不设 `AUTO_ONLY_PEARL_STAGE` 时同一可领取场景仍依次 `recvOneKey → getHireStateByUids → hire`，`pearlHireCount=1`、`pearlReceivedCount=6`；原有 `AUTO_ONLY=pearl once ...` 仍 1 次 hire，全部旧断言未改 |
| 未达成熟/无候选不发 recv | `recv-only stage sends zero business requests when pearls are immature, missing, or disabled` | 刚开始工作 0 秒（`canRecvNum=0`）→ 零请求；缺 pearl 状态 → 零请求（不 refresh）；`AUTO_HANDLE_PEARL=0` → 零请求 |
| 非法/错位阶段 fail-closed | `pearl stage accepts only explicit recv-only ...`、`invalid or misplaced pearl stage fails closed at startup before config or login` | 6 种非法写法均 `AUTO_ONLY_PEARL_STAGE_UNKNOWN`；未配 `AUTO_ONLY=pearl` 时 `AUTO_ONLY_PEARL_STAGE_REQUIRES_AUTO_ONLY_PEARL`；`runAutomationSession` 在读取配置/登录前就拒绝，未创建缺失的配置文件 |

## 5. 未实机边界、风险与下一步

- **未实机**：本轮没有连接游戏、没有启停控制台、没有运行 once、没有读取原始日志或账号状态；只通过单元/集成测试与门禁验证。事故结论仅来自 lead 给出的脱敏计数。按仓库实机纪律，本次只能记为「代码与自动验证完成」，不能记为「已实机验证」。
- **下一步（由 lead 安排受控实机）**：测试号以 `AUTO_ONLY=pearl`、`ACTION=auto-loop`、`MAX_CYCLES=1`、`AUTO_ONLY_PEARL_STAGE=recv-only` 跑一次，先记录状态；预期队列只剩启动同步（`lazySync` / `usrLand.refresh` 等）加至多 1 条 `gs.pearlPlace.recvOneKey`，不得出现 `getRecommendList` / `getHireStateByUids` / `hire` / `recvDailyFree`。实机后用脱敏计数核对珍珠、`receivedCount`、雇佣书数量与 `laborEndTime` 未因雇佣变化。
- **已知取舍 / 风险**：
  1. recv-only 下若启动同步后没有珍珠状态，会零请求跳过而不调用 `gs.pearl.refresh`（为满足「无候选零业务请求」的失败关闭取舍）；如实机需要 refresh 才能拿到状态，应单独立项，不应放宽本阶段。
  2. `AUTO_ONLY_PEARL_STAGE` 是显式开关：只有设为 `recv-only` 才生效；未设置/空串保持旧行为。若误把阶段设给非 `AUTO_ONLY=pearl` 的普通自动化，会在启动前报错（失败关闭），不会静默退回可能雇佣的普通流程。
  3. 本次没有修改 `PEARL_MAX_HIRES_PER_CYCLE`、保留数、`AUTO_HANDLE_PEARL`、每日免费资格、默认值或账号设置；旧行为下雇佣仍按原有预算/保留数/资格规则运行。
  4. 相关套件唯一失败是既有已知红（`pearl-and-harvest` 的 `gs.shopCultivate.enter` 缺失），与本次触及的路径无关；未修改、未跳过该既有红。

## 6. 验收结论

- 自动验收：聚焦 13/13、循环便签回归 20/20、typecheck 与 check 通过；相关回归 43/44（1 条既有已知红，非本次引入）。
- 手动/实机验收：**未进行**，见第 5 节。任务交付状态为「代码与自动验证完成，待受控实机验证」。
