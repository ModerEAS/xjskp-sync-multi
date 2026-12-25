# 月花自动按时购买：实现计划（2026-12-25）

- 任务：`task-261`；状态：自动购买阶段基础（纯规划/包装/共享锁/单测/dryrun 补丁）已提交 `d5bf3cf`，lead重跑66/66 pass、check-all735文件/类型致命0。**VIP领取未接入、未接运行中worker、未实机、未push**；不得称完整流程已交付。
- 目标：不再靠默认关闭或转交用户规避；按真实时点自动完成先买当期、换档后买新款。
- 依据：`work/vip-flower-timing.mjs` 安全窗 `[endTime-4h, endTime-30min]`；`work/month-flower-gate.mjs` 单次购买门与独立账本；`docs/specs/2026-12-23-resource-maximization/vip-timing-incident-and-fix-plan.md`。

## 方案

1. 纯规划 `work/month-flower-auto-plan.mjs`：输入新登录完整同步、`nowMs`、共享账本摘要、预算上限（默认 168）；输出白名单 durable plan（阶段/动作/目标/窗口/价格/原因）。
2. 阶段：`waiting-vip-window` → `vip-activation-window` → `buy-current` → `waiting-new` → `buy-new` → `done`；异常 `blocked`/`state-blocked`/`waiting-fresh-sync`。
3. 包装 `work/month-flower-auto.mjs`：验证期显式开关 `MONTH_FLOWER_AUTO_ENABLED=1`；未开零请求零写盘。开启时仅由 dryrun 在登录后首轮新鲜同步调用。
4. 复用账本/锁：购买委托 `runMonthFlowerOnlyBuy`（新增共享锁，手动 AUTO_ONLY 与自动互斥）；已有 confirmed 当前款不再买；非 confirmed 残留阻断。
5. 新鲜度：只认显式 `snapshotFresh:true` 的登录完整快照；旧合并值、过期/缺失/非有限字段零请求等待，不按本机零点猜换档。
6. 接线：`runtime/tmp/dryrun-patch/month-flower-auto.md` 交 dryrun-integrator；本次不改 dryrun 主文件。
7. 打包：`work/system/package-green.mjs` 登记两个新运行时模块。

## 实机预算与待验证

- 本次未实机；后续用测试号 9905，先约定请求/元宝预算（最多 2 次 `gs.monthFlower.buy {}` 各 1 颗、价格≤168 元宝/颗）并记录前后状态。
- 验证点：验证开关默认零请求；窗口前/已激活/未知字段零请求；首颗 confirmed 后同款不再请求；新登录换档后只对新款一次确认。
- 风险：跨零点需测试号重新登录/重连取得新完整快照；验证期开关在实机通过后再转入正式自动化默认，不在本批修改默认/UI。
