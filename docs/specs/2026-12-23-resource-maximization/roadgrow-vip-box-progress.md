# AUTO_ONLY=roadgrow-box 25 分 VIP 宝箱单次领取隔离门进度

- 日期：2026-12-24
- 任务：`tree-4d8edd577e4b1db5` / `roadgrow-gate` / 团队任务 `task-164`
- 依据：`docs/specs/2026-12-23-resource-maximization/roadgrow-recon.md` §2.4/§3；`roadgrow-gate-progress.md` §6 的只读扫描；lead 2026-12-24 提供的 scan 实机结果（测试号 `score=34`、`gradeRecord=[0]`，25 分档未领且可达）
- 状态：代码与聚焦测试完成；**未实机**（未连接游戏、未跑 once、未启停控制台、未改配置/默认、未读改 runtime 账号数据、未提交 Git、未建分支/worktree）

## 1. 实现范围

只新增 `AUTO_ONLY=roadgrow-box` 的一次性 25 分 VIP 宝箱领取门：仅 `ACTION=auto-loop` + `Number(MAX_CYCLES)=1` 的 once 路径，登录后只读 `syncValue.roadGrow` 的 `score` / `gradeRecord` 与当前激活配置 `c_task_roadGrow` 的 `$grade` / `$gradeReward`；严格确认后才允许恰好一次 `gs.roadGrow.recvBox {idx:1}`。不调用 `gs.roadGrow.recv`、不调用其它 idx、不调用 `lazySync` 或任何其它业务接口。

### 1.1 修改文件

- `work/automation-settings-readers.mjs`：`assertAutoOnlyValueKnown` 白名单新增 `roadgrow-box`；新增 `resolveRoadGrowBoxAutoLoop`（非 once 抛 `AUTO_ONLY_ROADGROW_BOX_UNSAFE`）；`assertRegularGardenCycleAllowed` 新增 `AUTO_ONLY_ROADGROW_BOX_REGULAR_CYCLE_FORBIDDEN`。
- `work/roadgrow-box-gate.mjs`（新增）：严格判定 `planRoadGrowBoxClaim`、回包摘要、独立 box 状态读写、`runRoadGrowBoxOnlyClaim`。
- `work/inspect-garden-dryrun.mjs`：`mainInternal` 在 `openGameWsSession`（`gs.index.login`）合并 `syncValue` 之后、第一条 `gs.usr.lazySync` 之前新增 `roadGrowBoxRoute` 分支；新增 `runRoadGrowBoxAutoLoop` 与导出。
- `work/system/package-green.mjs`：`WORK_FILES` 加 `roadgrow-box-gate.mjs`。
- `work/inspect-garden-cycle.auto-only-roadgrow-box.test.mjs`（新增）：10 条聚焦测试。
- `work/inspect-garden-cycle.auto-only-roadgrow.test.mjs`：未设 AUTO_ONLY 的回归补上 box 解析器（五门全关）。
- 本文件。

未改：`automation-settings-defaults.mjs`、`system/profile-settings-defaults.mjs`、任何账号设置/默认值；`automation-game-contract.mjs` 与 `experience-settlement*.mjs` 也未改，因为 `gs.roadGrow.recvBox` 早已登记且经验归类为 `none`（`argKeys:["idx"]`，domain `level-reward`）。

## 2. 严格判定（任一不满足 → 零业务请求）

`planRoadGrowBoxClaim(syncValue, config)` 的 `action=recvBox`（`phase=eligible`）只在以下全部成立时返回：

1. `syncValue.roadGrow`（或 `$roadGrow`）是有效 plain object；缺失/类型不对/两个别名同时存在且不一致（`roadgrow-conflict`）→ 零请求。
2. `roadGrow.score` 必须是**有限 number 且 >= 25**；缺失/字符串/null 都判 `score-unknown` → 零请求（不能按 0 猜）。
3. `roadGrow.gradeRecord` 必须是**数字数组**且**明确不包含 1**；缺失/非数组/含非数字 → `grade-record-unknown` → 零请求；包含 1（如 `[0,1]`）→ `already-claimed` → 零请求（不管 score 是否达标）。
4. `config.available=true` 且 `gradeThresholds[1] === 25` 且 `gradeRewards[1]` 精确为 `[1008, 1]`（1008 VIP 特权卡 1 张）；不满足分别报 `box-config-unavailable` / `box-threshold-mismatch` / `box-reward-mismatch` → 零请求。
5. 若登录 `roadGrow` 自身带了 `gradeThresholds` / `gradeReward`，其 idx1 也必须分别为 25 / `[1008,1]`；不一致报 `sync-grade-threshold-mismatch` / `sync-grade-reward-mismatch` → 零请求（字段不存在时不要求）。

候选/门槛来源：`score`、`gradeRecord` 直接读登录回包 `syncValue.roadGrow`；门槛与奖励由 `loadRoadGrowScanConfig()` 读取当前激活 `c_task_roadGrow` 的 `$grade=[10,25,60,100]`、`$gradeReward=[[11,10000],[1008,1],[1008,1],[21282,1]]`。

## 3. 状态机（独立状态文件，不碰 roadgrow probe 状态）

- 路径：`runtime/system/roadgrow-gate/<profileId>.box.json`（同目录独立文件；**不读/不因 `<profileId>.json` 的 confirmed probe 被 block**，也不改它）。
- 结构：`{version:1, profileId, probe, lastObservation, updatedAt}`；`probe` 初始 `null`。
- 发送前原子写（临时文件 + fsync + rename）：`probe.phase: prepared → in-flight` 两次落盘成功后才调用 `requestSync(ws, gsToken, "gs.roadGrow.recvBox", {idx:1})`。写盘失败/无状态路径 → 零请求。
- 任何已有 `probe`（prepared / in-flight / confirmed / rejected / delivery-unknown）或损坏状态 → `state-blocked` 零请求；永不复用、不重发。
- 成功回包：`response.value.roadGrow.gradeRecord` 含 1 → `confirmed`；成功但回包不能证实 `gradeRecord` 含 1 → `delivery-unknown`（不重试）。业务 `errMsg` → `rejected`；传输异常/超时 → `delivery-unknown`。之后第二次运行一律 `state-blocked` 零请求。
- 未触发发送的判定（blocked / already-claimed）只写 `lastObservation`，不创建 `probe`，不消耗单次预算；只有 `eligible` 的时间窗口才写 `prepared`。
- 只允许 `gs.roadGrow.recvBox {idx:1}`；`roadgrow-box-gate.mjs` 代码内没有任何 `requestSync` 调用、没有 `gs.roadGrow.recv` 字面量、没有 `10000001`。

## 4. 测试与验证（2026-12-24 本轮实跑）

- `node --test work/inspect-garden-cycle.auto-only-roadgrow-box.test.mjs`：**10 pass / 0 fail**。
- `node --test work/inspect-garden-cycle.auto-only-roadgrow.test.mjs work/inspect-garden-cycle.auto-only-roadgrow-scan.test.mjs work/inspect-garden-cycle.auto-only-roadgrow-box.test.mjs`：**36 pass / 0 fail**（17 + 9 + 10）。
- 回归：pearl / flower-rack / `automation-game-contract` / `level-reward-state` / 3 个系统打包测试全部通过。
- `npm run check`：语法 705 文件通过；类型门禁致命 0 / 基线 0。

聚焦覆盖：未设 AUTO_ONLY 五门全关且旧行为不变；box 非 once 启动前拒绝 + 常规轮反向拒绝 + 门未启 runner 拒绝；白名单只加 `roadgrow-box`；无 score/字符串 score/低于 25/无 gradeRecord/非数组 gradeRecord/含 1 已领/roadGrow 缺失或冲突/配置缺失或门槛奖励不符/同步门槛奖励不符均零请求；eligible 集成 fake ws 只在 `in-flight` pending 后恰好 1 次 `recvBox {idx:1}`、成功后 game state confirmed、二次重入零请求；已有 `<profileId>.json` 的 roadgrow confirmed probe 仍不影响 box 门（状态文件保持原样）；业务拒绝、传输异常、成功但未证实 gradeRecord 含 1 均持久化终态且二次零请求；`prepared` 残留、损坏状态、无 statePath 均零请求；`recvBox` 契约/经验归类断言。

## 5. 风险与未验证边界

- **未实机**：真实登录回包的 `score`/`gradeRecord` 形态、`recvBox` 成功回包是否带 `roadGrow.gradeRecord`、奖励是否到账、VIP 1 天卡是否即时生效，均待 lead 复验。
- 若成功回包不带 `gradeRecord`（或格式不同），本门会记 `delivery-unknown` 并永不重试；需人工/只读核对是否已领，不能自动重发。
- 本门只领取 idx=1 的 25 分档，不处理 10/60/100 档，也不调用 `gs.roadGrow.recv` 或其它任务。
- 门槛/奖励严格等于 `25 → [1008,1]` 才放行；若未来活动配置变化，门会零请求并由 `box-threshold-mismatch` / `box-reward-mismatch` 报出。
- 未写状态文档/队列计数（沿用 task-162 的边界）；只能看 stdout `roadGrowBoxOnlyClaim` 与 `runtime/system/roadgrow-gate/<profileId>.box.json`。
- 激活配置可能随版本变化；本轮测试的 25→1008×1 与 `$grade` 快照来自当前激活 `c_task_roadGrow`。
- 后续 60 分档（idx=2）见 `roadgrow-vip-box60-progress.md`（默认关闭 `AUTO_ONLY=roadgrow-box60`）。
