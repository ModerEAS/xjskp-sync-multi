# 进度记录 — 2026-12-21 居民订单里程碑计数来源修复

- 日期：2026-12-21
- 任务：task-116 查明今日完成订单数真实来源并打通里程碑领取
- 当前状态：代码修复 + 单测 + 实机领取验证均完成（实机见文末补记）。

## 已完成
1. 只读调查：客户端新旧包、`c_orderRwd`/`c_orderFlower` 配置、测试号 17:04–17:40 状态与日志。
2. 确认客户端 `getOrderTdyNum(1/7/8)` = `getTdyCount(105)` / `max(getTdyCount(109)-1,0)` / `max(getTdyCount(116)-1,0)`；真实 key 是 105/109/116，原实现误读为 1/7/8。
3. 写 `docs/specs/2026-12-21-order-milestone-count/plan.md`（先落盘，含 §18.4 原设计意图）。
4. 先改测试（红）再修实现：
   - `work/order-constants.mjs`：`ORDER_MILESTONE_COUNT_TYPES=[105,109,116]`，新增 `ORDER_MILESTONE_COUNT_SOURCES`。
   - `work/order-milestone.mjs`：改用 `getOfficialOrderBoardCountInfo` 读 105/109/116 并应用 109/116 的 `-1` 下限 0；`missingCountTypes`/`unknownCountTypes`/`countsByType` 诊断字段清晰化；`cntMap` 空/缺失或记录格式无效仍 fail-closed。
   - `work/fixtures/cycle-test-helpers.mjs`：`makeOrderMilestoneSync` 改为写 105/109/116。
   - `work/order-milestone.test.mjs`、`work/inspect-garden-cycle.flower-upgrade-and-order-milestone.test.mjs`：更新为官方口径 + 测试号 135/201 单场景 + 空/过期/格式无效 fail-closed + 旧 1/7/8 不参与计算。
5. 目标测试通过 17/17；typecheck 通过；改动文件 `node --check` 通过。

## 已运行命令
- `npm run typecheck` → 通过（致命 0 处 / 基线 0）。
- `node --check` 5 个改动文件 → 通过。
- `node --test work/order-milestone.test.mjs work/order-milestone-line.test.mjs work/inspect-garden-cycle.flower-upgrade-and-order-milestone.test.mjs` → 17 pass / 0 fail。

## 实机验证（主线补记，2026-12-21 18:01–18:07）
- 18:01 once（默认最多 4 档）：`todayCount=201`、`known=true`；`gs.orderFlower.enter` 1 次 + `gs.orderFlower.recvOrderRwd` target 1/2/3/4 各 1 次；4 次均 `orderMilestoneReceived`、`dsName=G.ISyncData`、`err=null`。
- 领完后 `recvIds=[1,2,3,4]`、`receivedCount=4`、`receivedActions` 4 条；未出现服务端拒绝。
- 18:06、18:07 两次 once：里程碑只出现 `orderMilestoneStatus`，0 次领奖请求；`recvIds` 保持 `[1,2,3,4]`。
- 范围外文案补丁已由主线合入 `order-milestone-line.mjs`（1 处注释）与 `status-document-store.mjs`（2 处 autoReceiveRule 文案）。
- 未做：逐项核对四档奖励材料是否都进了背包（以服务端成功回包与 recvIds 为准；15 级四档合计 28 件）。
