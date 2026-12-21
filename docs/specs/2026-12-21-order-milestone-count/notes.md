# 备注与风险 — 2026-12-21 居民订单里程碑计数来源修复

## 关键事实
- 客户端 `getOrderTdyNum(1/7/8)` 实际读 `cntMap[105/109/116]`（109/116 先减 1 再下限 0）；`1/7/8` 只是旧编号参数，不是 cntMap key。
- 测试号 17:40 停止时 `homePopupCompletedCount=201`、`cntMap[105]` 为当日有效记录、109/116 记录缺失（按客户端语义为 0）；`recvIds=[]`，故 4 档 (15/30/45/60) 全可领。
- 奖励按等级取 `c_orderRwd` 行；测试号 15 级时四档为 4/6/9/9 件（合计 28 件随机农场材料），不是低等级行的每档 2 件。
- 服务端 `recvOrderRwd` 校验逻辑不可见；客户端只在 `$$canRwd && !$$isRwd` 时发请求，请求体 `{target:1..4}`。

## 风险 / 待办
1. ~~实机未验证~~ 已排除：三轮 once 通过，服务端接受并回传 `recvIds`。
2. 范围外文案已由主线合入（`order-milestone-line.mjs` 1 处注释、`status-document-store.mjs` 2 处 `autoReceiveRule`）。
3. **历史文档误读**：`docs/specs/2026-12-17-benefit-max/plan.md` 与 `docs/specs/2026-12-16-auto-claim-gap/inventory.md` 中「cntMap[1/7/8] 缺失」是旧误读，未改历史正文，以本 plan 和 2026-12-21 的更正为准。
4. **本地计数备选**：未实现；实机已证明官方字段可用，本地计数反而要多处理跨天、失败重试与视频单口径。
5. **109/116 缺失按 0**：只会少算不会多算；若当天实际做过丝绸/建材单但服务端漏发记录，下一轮同步到后自动恢复。

## 实机补记（主线，2026-12-21 18:10）
- 18:01 once：`todayCount=201`、`known=true`；`recvOrderRwd` target 1/2/3/4 各 1 次，全部 `orderMilestoneReceived`（`G.ISyncData`、`err=null`）；领完后 `recvIds=[1,2,3,4]`。
- 18:06、18:07 两次 once：里程碑只有 `orderMilestoneStatus`，0 次领奖请求，确认不重复。
- 四档实际奖励件数按 15 级配置为 4/6/9/9；未逐件核对背包，以服务端成功回包和账本为准。
