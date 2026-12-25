# 月花自动按时购买：实现计划（2026-12-25）

- 任务：`task-261`；**阶段一/二代码已提交 `d5bf3cf`、`4dd0825`、`36f514b`。2026-12-26 01:07–01:19 测试号受控实机：新HEAD默认关零IO/零请求；仅测试号加 `MONTH_FLOWER_AUTO_ENABLED=1` 后，当前21713已confirmed/VIP active场景首登只写白名单 `autoPlan{phase:'done',action:'none'}`，0购买、0宝箱请求、0扣款；旧reader可读。常驻测试号现保持running且该验证开关开启。VIP领取桥的到点正例、跨零点新款购买自动重登及异常恢复未实机，仍非全流程验收。**
- 目标：不再靠默认关闭或转交用户规避；按真实时点自动完成先买当期、换档后买新款。
- 依据：`work/vip-flower-timing.mjs` 安全窗 `[endTime-4h, endTime-30min]`；`work/month-flower-gate.mjs` 单次购买门与独立账本；`docs/specs/2026-12-23-resource-maximization/vip-timing-incident-and-fix-plan.md`。

## 方案

1. 纯规划 `work/month-flower-auto-plan.mjs`：输入新登录完整同步、`nowMs`、共享账本摘要、预算上限（默认 168）；输出白名单 durable plan（阶段/动作/目标/窗口/价格/原因）。
2. 阶段：`waiting-vip-window` → `vip-activation-window` → `buy-current` → `waiting-new` → `buy-new` → `done`；异常 `blocked`/`state-blocked`/`waiting-fresh-sync`。
3. 包装 `work/month-flower-auto.mjs`：验证期显式开关 `MONTH_FLOWER_AUTO_ENABLED=1`；未开零请求零写盘。开启时仅由 dryrun 在登录后首轮新鲜同步调用。
4. 复用账本/锁：购买委托 `runMonthFlowerOnlyBuy`（新增共享锁，手动 AUTO_ONLY 与自动互斥）；已有 confirmed 当前款不再买；非 confirmed 残留阻断。
5. 新鲜度：只认显式 `snapshotFresh:true` 的登录完整快照；旧合并值、过期/缺失/非有限字段零请求等待，不按本机零点猜换档。
6. 接线：`runtime/tmp/dryrun-patch/month-flower-auto.md` 已交唯一获授权写 dryrun 的 integrator 应用（提交 `36f514b`，模块内显式验证开关仍默认关）。
7. 打包：`work/system/package-green.mjs` 登记三个新运行时模块：月花自动规划、月花自动包装、VIP激活桥；阶段二回归共72/72通过。
8. 阶段二仍未完成实机验收：dryrun已接线且lead80测试/门禁通过，但运行中常驻worker未加载新代码、验证开关未设置；真实窗口内两次领取/购买全链、fresh sync确认vipActive、失败/未知阻断与下一窗口恢复均未实机；手动roadgrow-box与自动桥并发跨进程锁仅记录为风险。不得为赶验收在动作中途硬停worker。

## 第二阶段：VIP 激活桥（2026-12-26）
- `planVipActivationBridge` 只在 `snapshotFresh===true`、共享月花账本健康、`planMonthFlowerAuto` 阶段为 `vip-activation-window` 时行动；先重过 `vip-flower-timing` 硬门（已含在 box gate 规划）与 `roadgrow-box`/`roadgrow-box60` 1008 配置/阈值/资格/probe；按 idx1(25分)→idx2(60分) 选第一个 eligible，已领/无资格只等待不改道。
- 真实发送复用现有 `runRoadGrowBoxOnlyClaim` / `runRoadGrowBox60OnlyClaim` 与独立 `.box.json/.box60.json` 账本（pending→in-flight→confirmed 崩溃阻断不变）；共享月花账本用既有锁读改写只增 `vipActivation`，保留 `autoPlan/claims`，旧 `readMonthFlowerState` 兼容。
- 同一 `windowEndMs` 只允许一次激活尝试：调用 gate 前先预写 `vipActivation.phase=attempting`；失败/未知/state-blocked 不重试；下一窗口才允许。整段桥用月花账本锁串行化，并发调用只放行一个。
- 领取后返回 `awaitingFreshVipVerification`，不在同一旧快照买当期；下一次新登录完整同步若 `vipActive===true`，既有 `runMonthFlowerAutoCycle` 的 `buy-current` 才购买。activation-window 不会领取裸卡/其它奖励。
- 新增/修改：`work/vip-activation-bridge.mjs` + `work/vip-activation-bridge.test.mjs`、`work/system/package-green.mjs` 登记、`runtime/tmp/dryrun-patch/month-flower-auto.md` 追加第二阶段补丁；未直接写 dryrun、未改默认/UI。
- 已接线未加载清单：`36f514b` 只在 `mainInternal` 登录完整快照之后、首次 lazySync 之前调用两个模块，其他流程/default未改。验证仍需下次受控重启显式 `MONTH_FLOWER_AUTO_ENABLED=1`；跨零点新登录快照触发仍需实际重连/重登安排；手动 `AUTO_ONLY=roadgrow-box/box60` 与自动桥并发抢同一宝箱门未加跨进程锁（各自 runner 账本防重，风险另记）。运行中worker加载的是旧内存代码，文件改动不会热生效。

## 实机预算与待验证

- 本次未实机；后续用测试号 9905，先约定请求/元宝预算（最多 2 次 `gs.monthFlower.buy {}` 各 1 颗、价格≤168 元宝/颗）并记录前后状态。
- 验证点：验证开关默认零请求；窗口前/已激活/未知字段零请求；首颗 confirmed 后同款不再请求；新登录换档后只对新款一次确认。
- 风险：跨零点需测试号重新登录/重连取得新完整快照；验证期开关在实机通过后再转入正式自动化默认，不在本批修改默认/UI。


## 10. 测试号实机验收（2026-12-26 01:07–01:19）

- **默认关零IO**：HEAD `4a04512`（含新接线）加载新worker，未设 `MONTH_FLOWER_AUTO_ENABLED`；cycle1 summary健康、guard三false；日志monthFlowerAuto/vipActivationBridge/step-failed均0，业务审计 `gs.monthFlower.buy=0`、`gs.roadGrow.recvBox=0`；月花共享账本mtime/size/sha与停前一致，无autoPlan/vipActivation写入，两箱账本未动。
- **显式启用但当前已购**：仅测试号以同安全env+`MONTH_FLOWER_AUTO_ENABLED=1`重启，VIP active、当前21713已confirmed、两箱已领。首登只写共享账本 `autoPlan.phase='done'、action='none'、target=null、confirmedCurrent=true、confirmedCount=2、buyCount=1、yuanbao=1239`；日志仅1条monthFlowerAuto done/no-action，monthFlowerOnly/buy/recvBox全0，vipActivation无写入，claims仅21700/21713各confirmed budget1，非confirmed0。元宝首登到cycle5未降（1239，停前旧基线1232），无扣款。
- 最终仍仅测试号running、主号stopped，启用开关保留；读到01:18:54 cycle2 healthy、guard blocked/breached/uncertain全false、L16 exp37020、金币131348、元宝1247、水336、珍珠10152。
- **范围限制**：实机只证明默认关零IO与启用后已购场景安全不动；`vip-activation-window` 到点领取、重登后fresh vipActive购买当期/新款、失败/未知阻断后恢复及手动/自动跨进程并发锁均未实机，不得称完整全自动已完成。
- **操作事故**：验证后为取报告在所谓loopSleep窗口停worker，与夜间一样新harvest在stop退出前已开始，stopPhases仅graceful仍留下unknown；通过同一官方GET→recover-settlement→仅测试号start→权威refresh清invalid，未手改/清状态、未重发收益。以后不得把loopSleep日志当无在途保证；当前不再停worker。
