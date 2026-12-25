# AUTO_ONLY=roadgrow-box60 60 分 VIP 宝箱单次领取隔离门进度

- 日期：2026-12-24
- 任务：`tree-4d8edd577e4b1db5` / `roadgrow-gate` / 团队任务 `task-173`
- 依据：已实机验证的 `roadgrow-vip-box-progress.md`（idx=1 / 25 分档）；`roadgrow-recon.md` §2.4/§3；lead 2026-12-24 的后续扫描口径（测试号 `score=34`、`gradeRecord=[0,1]`，20 个达标未领候选合计 44 分，达到 60 分后领取第二张 VIP 卡）。
- 状态：代码、聚焦测试与门禁完成；**未实机**（未连接游戏、未跑 once、未启停控制台、未读取或修改 runtime 账号数据、未改配置/默认、未提交 Git、未建分支/worktree）。

## 1. 实现范围

新增默认关闭的 `AUTO_ONLY=roadgrow-box60` 单次隔离门：仅在 `ACTION=auto-loop` + `Number(MAX_CYCLES)=1` 的 once 路径启用。登录后只读本次登录回包的 `syncValue.roadGrow`（以及可选自带的 `gradeThresholds` / `gradeReward` 对照），严格满足全部条件后，才允许恰好一次 `gs.roadGrow.recvBox {idx:2}`。不调用 `gs.roadGrow.recv`、`lazySync`、土地刷新、心跳或任何其它业务接口，不进入常规整轮。

### 1.1 修改文件

- `work/roadgrow-box60-gate.mjs`（新增）：`planRoadGrowBox60Claim` 严格判定、回包摘要、独立状态文件读写、`runRoadGrowBox60OnlyClaim`。无模块级可变状态。
- `work/automation-settings-readers.mjs`：`assertAutoOnlyValueKnown` 白名单加入 `roadgrow-box60`；新增 `resolveRoadGrowBox60AutoLoop`（非 once 抛 `AUTO_ONLY_ROADGROW_BOX60_UNSAFE`）；`assertRegularGardenCycleAllowed` 新增 `AUTO_ONLY_ROADGROW_BOX60_REGULAR_CYCLE_FORBIDDEN`。
- `work/inspect-garden-dryrun.mjs`：新增 `runRoadGrowBox60AutoLoop`；`mainInternal` 在登录（`openGameWsSession` → `gs.index.login` 回包合并）之后、第一条 `gs.usr.lazySync` 之前路由；结束立即 `ws.close()` 并返回；补齐导出。
- `work/system/package-green.mjs`：`WORK_FILES` 加入 `roadgrow-box60-gate.mjs`。
- `work/inspect-garden-cycle.auto-only-roadgrow-box60.test.mjs`（新增）：10 条聚焦测试。
- 本文件。

未改：`automation-settings-defaults.mjs`、`system/profile-settings-defaults.mjs`、任何账号设置/默认值、激活配置；`automation-game-contract.mjs` 与 `experience-settlement*.mjs` 也不需要改——`gs.roadGrow.recvBox` 早已登记（domain `level-reward`、`argKeys:["idx"]`）且经验归类为 `none`。

## 2. 严格判定（任一不满足 → 零业务请求）

`planRoadGrowBox60Claim(syncValue, config)` 只有以下全部成立才返回 `action: "recvBox"` / `phase: "eligible"`：

1. 当前激活 `c_task_roadGrow` 配置可用（`config.available === true`）；`gradeThresholds[2] === 60`；`gradeRewards[2]` 精确等于 `[1008,1]`。缺失、门槛不符、奖励数量/物品不符分别记为 `box-config-unavailable` / `box-threshold-mismatch` / `box-reward-mismatch`。
2. `readRoadGrowObject(syncValue)` 状态为 `ok`（`roadGrow` 与 `$roadGrow` 冲突、缺失、非对象均阻断）。
3. `roadGrow.score` 必须是有限 number 且 `>= 60`；缺失/字符串/null → `score-unknown`，低于 60 → `score-below-threshold`（不能用旧扫描缓存中的 34 分代替本次登录值）。
4. `roadGrow.gradeRecord` 必须明确是数字数组（每个成员都是有限 number），且 **不包含 2**。缺失/非数组/成员非数字 → `grade-record-unknown`；明确包含 2 → `phase: "already-claimed"` / `action: "none"`。
5. 如果登录 `roadGrow` 自带 `gradeThresholds`：第 2 项必须为 60；若自带 `gradeReward`：第 2 项必须精确 `[1008,1]`；否则分别记 `sync-grade-threshold-mismatch` / `sync-grade-reward-mismatch`。这两个字段缺失时不要求必须存在。

本门按 task-173 的明确口径只检查目标档 idx=2 未领，不额外要求 `gradeRecord` 必须含 1（不依赖旧扫描缓存，也不把前档记录当作放行前提）。

## 3. 独立状态与请求保护

- 独立状态文件：`runtime/system/roadgrow-gate/<profileId>.box60.json`，与旧 `<profileId>.json`（roadgrow 探针）及 `<profileId>.box.json`（25 分门）完全隔离；不改写它们，也不把它们的 confirmed 当成本门的 block。
- 读取状态：不存在 → 可建新状态；JSON 损坏、版本不符、probe 形态非法 → `state-blocked` 零请求。任何已有 `probe`（`prepared` / `in-flight` / `confirmed` / `rejected` / `delivery-unknown`）→ `state-blocked` 零请求；永不复用、永不重发。
- 仅当判定为 eligible 且状态无 probe 时才写 `prepared`，再写 `in-flight`（临时文件 + fsync + rename 两次原子写盘均成功）后才发出唯一一次 `requestSync(ws, gsToken, "gs.roadGrow.recvBox", { idx: 2 })`。statePath 缺失、写盘失败 → 零请求。
- 成功回包要求 `response.value.roadGrow.gradeRecord` 是明确数字数组且包含 2 → `confirmed`；成功回包无该字段/不含 2 → `delivery-unknown`（带 `responseUnconfirmed: true`）；业务 `errMsg` → `rejected`；传输异常/超时 → `delivery-unknown`。所有终态之后再次运行一律 `state-blocked`，零请求。
- 未发送的判定（`preflight-blocked` / `already-claimed`）只写 `lastObservation`，不创建 `probe`，不消耗单次预算。
- 新模块中只有字面量接口 `gs.roadGrow.recvBox`，目标参数仅 `{idx:2}`；没有 `requestSync` 直接调用，也没有 `gs.roadGrow.recv` 或 `10000001` 字面量。

## 4. 路由与旧门保护

- `assertAutoOnlyValueKnown`：只有未设置/空串或已登记值（含新增 `roadgrow-box60`）放行，拼错值仍抛 `AUTO_ONLY_UNKNOWN`。
- `resolveRoadGrowBox60AutoLoop`：仅 `AUTO_ONLY=roadgrow-box60` + `ACTION=auto-loop` + `Number(MAX_CYCLES)===1` 返回启用；否则对别的 AUTO_ONLY 值返回未启用；`roadgrow-box60` 但非 once 在登录前抛 `AUTO_ONLY_ROADGROW_BOX60_UNSAFE`（带 `reasons`）。
- 主入口路由在 `roadgrow-box` 之后、`roadgrow-claim` 之前；只允许登录这一次业务同步，结束即关 WS 返回；不进入 `runGardenCycle`。若意外进入常规轮，`assertRegularGardenCycleAllowed` 在首条周期请求前抛 `AUTO_ONLY_ROADGROW_BOX60_REGULAR_CYCLE_FORBIDDEN`。
- 旧门不变：`AUTO_ONLY=roadgrow-box` / `roadgrow-claim` 的 resolver 对 `roadgrow-box60` 返回未启用；旧 25 分门与旧 roadgrow 探针状态文件不受影响。

## 5. 测试与验证（2026-12-24 本轮实跑）

- `node --test work/inspect-garden-cycle.auto-only-roadgrow-box60.test.mjs`：**10 pass / 0 fail**。
- 五套 roadgrow 门测试一起（probe 17 + scan 9 + box 10 + claim 13 + box60 10）：**59 pass / 0 fail**。
- 回归（auto-only-pearl / auto-only-flower-rack / automation-game-contract / level-reward-state / system-check-script / system-package-plan / system-profile-t4-boundary）：**66 pass / 0 fail**。
- `npm run check`：语法 **709** 个文件通过；类型门禁致命 **0** / 基线 **0**；退出 0。

聚焦覆盖：60 门 resolver/白名单/反向常规轮 guard；非 once 启动前拒绝且未发请求；score=60 合格、59 分/缺失/字符串/低于阈值、gradeRecord 缺失/非数组/坏成员/含 2 已领、配置缺失/索引 2 门槛不符/奖励不符、同步门槛/奖励不符均零请求；eligible 时仅在 `in-flight` pending 落盘后恰好一次 `recvBox {idx:2}`，成功回包 `gradeRecord` 含 2 → confirmed；二次重入零请求；既有 `.json` 与 `.box.json` confirmed 状态不阻塞 box60 且保持原样；业务拒绝、传输异常、成功但未确认 gradeRecord 含 2 均持久化且第二次零请求；`prepared` 残留、损坏状态、无 statePath 均零请求；契约/经验归类仅 `recvBox` / index2 断言；路由位置在登录后、首条 lazySync 前。

## 6. 风险与未验证边界

- **未实机**：测试号此刻是否已经达到 `score>=60`、真实登录回包的 `gradeRecord` 形态、`recvBox {idx:2}` 成功回包是否带包含 2 的 `gradeRecord`、第二张 VIP 卡是否到账/生效，均待 lead 复验。
- 若 `recvBox` 成功但回包不提供可确认的 `gradeRecord` 含 2，本门记 `delivery-unknown` 并永不重试；需要只读核对或人工处理，不能自动重发。
- 本门只在全新状态文件 `.box60.json` 下允许一次；此前实机尝试若留下任何 probe（含 prepared）都会永久 `state-blocked`。
- 不要求 `gradeRecord` 含 1 是按本次口径做的边界：若出现 score≥60、2 未领而 1 未领的异常账号，本门不会根据旧记录推断，会交给服务端判定；若服务端拒绝则记 `rejected` 且不重试。
- 未写状态文档/队列计数（沿用已有基线）；只能看 stdout 的 `roadGrowBox60OnlyClaim` 与独立 `.box60.json` 状态文件。
- 门槛/奖励严格等于 idx2 的 `60 → [1008,1]`；未来活动配置变化会零请求并记录 `box-threshold-mismatch` / `box-reward-mismatch`。

## 7. 下一步

等 lead 在测试号确认实时 `score>=60` 后再安排受控实机一次：`AUTO_ONLY=roadgrow-box60` + `ACTION=auto-loop` + `MAX_CYCLES=1`；先确认状态文件不存在且 gradeRecord 不含 2，观察是否恰好一次 `recvBox {idx:2}`、状态是否 prepared → in-flight → confirmed，再复跑确认零请求。主号不操作。

## 8. 窗口内实机完成（2026-12-25 20:12–20:20）

- **操作窗口**：20:02 后（已过 20:00），测试号从基础控制台（仅两个 `HANDLE=0`、两号 stopped、HEAD `b4ff02b`、revs[102,13]、auto=false/target=null）重启，env 仅五个：两个 `AUTO_HANDLE=0` + `AUTO_ONLY=roadgrow-box60`、`ACTION=auto-loop`、`MAX_CYCLES=1`；未改任何账号设置、未设普通模块开关。唯一一次 once：HTTP200/exitCode0/completed，worker 本地 20:12:17.873→20:12:20.852，约 5.9s。
- **前置**：score=78、scoreKnown=true、gradeRecordKnown=true、目标未领（gradeRecord 不含2）、门槛60、rewardItemId=1008/count=1/configKnown=true，reasons=[]。
- **领取确认**：gate 日志 in-flight→confirmed；实际仅 1 个逻辑动作 `gs.roadGrow.recvBox {idx:2}`；独立状态 `runtime/system/roadgrow-gate/<profileId>.box60.json` 新建 version=1、probe.phase=confirmed、budget=1、targetClaimed=true、responseTargetClaimed=true、responseGradeRecordKnown=true、errorCategory无；lastObservation eligible/reasons[] at20:12:20.546Z。未重试。该门只登录，不写通用 status/队列快照，故不能从队列计数声称精确 HTTP 间隔；只报告请求动作与状态实测。
- **只读核实 VIP 生效（task-246）**：20:18 用 `AUTO_ONLY=month-flower-scan` 固定一次登录、零业务（未购买/未recv/未额外同步）；新登录回包 **vipKnown=true、vipActive=true**。登录回包余额 **元宝 1315→1333（+18）**；该 scan 不返回水/金币/经验等，未追发探测，不能据此计算其它资产到账；未来需从完整同步再确认。VIP 到期/礼包自动领取计数本次无字段，不冒充实测；今日用卡/礼包自动化尝试未执行。
- **购买条件复核**：同一只读回包 `flowerId=21700` 仍 onSale、price 168 元宝、buyCount=1（已在12/24买过）；本期窗口 endAt=2026-12-25T16:00:00Z（Asia/Shanghai 12/26 00:00）。20:18 未再次购买；等窗口结束再先 scan 新花，不能重复买21700。当前元宝1333足以按≤168购买下期。
- **安全结束**：两次（领取门、只读扫描）后均停 worker 并以基础控制台 env（仅两个 `AUTO_HANDLE=0`）重启；两号 stopped、主号未改、revs[102,13]、auto=false、targets[null,300804]、git干净。第二张卡预计可覆盖 12/26 零点窗口（从20:12起约24h，实际到期字段未单独取得）。
