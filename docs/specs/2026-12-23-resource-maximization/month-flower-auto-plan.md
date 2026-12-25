# 月花自动按时购买：实现计划（2026-12-25）

- 任务：`task-261`；第一阶自动购买基础已提交 `d5bf3cf`。**第二阶段（2026-12-26）：VIP 激活桥 `work/vip-activation-bridge.mjs` + 单测已提交 `4dd0825`，lead重跑72/72绿、check-all737/类型致命0；dryrun补丁仍未应用、未接运行中worker、未实机，仍非完整自动流程。**
- 目标：不再靠默认关闭或转交用户规避；按真实时点自动完成先买当期、换档后买新款。
- 依据：`work/vip-flower-timing.mjs` 安全窗 `[endTime-4h, endTime-30min]`；`work/month-flower-gate.mjs` 单次购买门与独立账本；`docs/specs/2026-12-23-resource-maximization/vip-timing-incident-and-fix-plan.md`。

## 方案

1. 纯规划 `work/month-flower-auto-plan.mjs`：输入新登录完整同步、`nowMs`、共享账本摘要、预算上限（默认 168）；输出白名单 durable plan（阶段/动作/目标/窗口/价格/原因）。
2. 阶段：`waiting-vip-window` → `vip-activation-window` → `buy-current` → `waiting-new` → `buy-new` → `done`；异常 `blocked`/`state-blocked`/`waiting-fresh-sync`。
3. 包装 `work/month-flower-auto.mjs`：验证期显式开关 `MONTH_FLOWER_AUTO_ENABLED=1`；未开零请求零写盘。开启时仅由 dryrun 在登录后首轮新鲜同步调用。
4. 复用账本/锁：购买委托 `runMonthFlowerOnlyBuy`（新增共享锁，手动 AUTO_ONLY 与自动互斥）；已有 confirmed 当前款不再买；非 confirmed 残留阻断。
5. 新鲜度：只认显式 `snapshotFresh:true` 的登录完整快照；旧合并值、过期/缺失/非有限字段零请求等待，不按本机零点猜换档。
6. 接线：`runtime/tmp/dryrun-patch/month-flower-auto.md` 交 dryrun-integrator；本次不改 dryrun 主文件。
7. 打包：`work/system/package-green.mjs` 登记三个新运行时模块：月花自动规划、月花自动包装、VIP激活桥；阶段二回归共72/72通过。
8. 阶段二仍未完成：dryrun接线待integrator；真实跨零点、真实奖励领取后fresh sync确认vipActive、失败/未知阻断与下一窗口恢复均未实机；手动roadgrow-box与自动桥并发跨进程锁仅记录为风险。运行中常驻worker保持原验证版，不在未验证时热接或重启。

## 第二阶段：VIP 激活桥（2026-12-26）
- `planVipActivationBridge` 只在 `snapshotFresh===true`、共享月花账本健康、`planMonthFlowerAuto` 阶段为 `vip-activation-window` 时行动；先重过 `vip-flower-timing` 硬门（已含在 box gate 规划）与 `roadgrow-box`/`roadgrow-box60` 1008 配置/阈值/资格/probe；按 idx1(25分)→idx2(60分) 选第一个 eligible，已领/无资格只等待不改道。
- 真实发送复用现有 `runRoadGrowBoxOnlyClaim` / `runRoadGrowBox60OnlyClaim` 与独立 `.box.json/.box60.json` 账本（pending→in-flight→confirmed 崩溃阻断不变）；共享月花账本用既有锁读改写只增 `vipActivation`，保留 `autoPlan/claims`，旧 `readMonthFlowerState` 兼容。
- 同一 `windowEndMs` 只允许一次激活尝试：调用 gate 前先预写 `vipActivation.phase=attempting`；失败/未知/state-blocked 不重试；下一窗口才允许。整段桥用月花账本锁串行化，并发调用只放行一个。
- 领取后返回 `awaitingFreshVipVerification`，不在同一旧快照买当期；下一次新登录完整同步若 `vipActive===true`，既有 `runMonthFlowerAutoCycle` 的 `buy-current` 才购买。activation-window 不会领取裸卡/其它奖励。
- 新增/修改：`work/vip-activation-bridge.mjs` + `work/vip-activation-bridge.test.mjs`、`work/system/package-green.mjs` 登记、`runtime/tmp/dryrun-patch/month-flower-auto.md` 追加第二阶段补丁；未直接写 dryrun、未改默认/UI。
- 未接清单：dryrun 正式接线待 lead 复核/仅测试号受控验证；跨零点新登录快照触发仍需实际重连/重登安排；手动 `AUTO_ONLY=roadgrow-box/box60` 与自动桥并发抢同一宝箱门未加跨进程锁（各自 runner 账本防重，风险另记）。

## 实机预算与待验证

- 本次未实机；后续用测试号 9905，先约定请求/元宝预算（最多 2 次 `gs.monthFlower.buy {}` 各 1 颗、价格≤168 元宝/颗）并记录前后状态。
- 验证点：验证开关默认零请求；窗口前/已激活/未知字段零请求；首颗 confirmed 后同款不再请求；新登录换档后只对新款一次确认。
- 风险：跨零点需测试号重新登录/重连取得新完整快照；验证期开关在实机通过后再转入正式自动化默认，不在本批修改默认/UI。
