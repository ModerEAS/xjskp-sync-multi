# 验收标准与结果 — 2026-12-21 居民订单里程碑计数来源修复

## 自动验收（已执行）
- [x] `npm run typecheck` 通过：致命错误 0 / 基线 0（2026-12-21）。
- [x] 改动文件 `node --check` 全部通过：`order-milestone.mjs`、`order-constants.mjs`、`order-milestone.test.mjs`、`fixtures/cycle-test-helpers.mjs`、`inspect-garden-cycle.flower-upgrade-and-order-milestone.test.mjs`。
- [x] `node --test work/order-milestone.test.mjs work/order-milestone-line.test.mjs work/inspect-garden-cycle.flower-upgrade-and-order-milestone.test.mjs`：17 pass / 0 fail。
- [x] 回归用例覆盖：官方 105/109/116 映射与 `-1` 下限 0；decoy 1/7/8 不参与；空 cntMap / 过期 / 格式无效 fail-closed；缺失 109/116 按 0 且可领（复现测试号 135/201 单）；旧 1/7/8-only 不误判可领；进入面板后按 1→2→3→4 升序领取且每档一次；同轮不重复；失败冷却 10 分钟。

## 人工验收（2026-12-21 18:01–18:07 测试号实机，已执行）
- [x] once 第 1 轮（18:01，约 14 秒）：`todayCount=201`、`known=true`、`claimableTargets=[1,2,3,4]`；日志 `orderMilestoneEnter` 1 次、`orderMilestoneActionPlan` 4 次、`orderMilestoneReceived` 4 次（target 1/2/3/4，`dsName=G.ISyncData`，`err=null`）。
- [x] 服务端接受 `gs.orderFlower.recvOrderRwd {target}`：领完后状态 `recvIds=[1,2,3,4]`、`receivedCount=4`、`receivedActions` 4 条；后续轮次保持 `[1,2,3,4]`。
- [x] 不重复领取：第 2/3 轮 once（18:06、18:07）里程碑只记 `orderMilestoneStatus`，没有任何 `recvOrderRwd` 请求。
- [x] 没有出现服务端拒绝，不需要本地计数备选方案。
- 说明：奖励按等级查 `c_orderRwd`。测试号当时 15 级，四档 typeNum×itemNum 分别为 2×2、2×3、3×3、3×3，即 4/6/9/9（合计 28 件随机农场材料）；本次以服务端成功回包和 `recvIds` 持久化为准，没有逐项核对背包材料增量。3 次 once 均只碰测试号、单轮执行；主号未动，结束后两账号 desired 均为 stopped。

## 结论

自动验收与实机验收均通过。此前“服务端不下发今日单数”的结论是误读：客户端 `getOrderTdyNum(1/7/8)` 实际映射 `cntMap[105]` / `max(cntMap[109]-1,0)` / `max(cntMap[116]-1,0)`；测试号今日 201 单在实机确认，四档里程碑一次领完且不重复。
