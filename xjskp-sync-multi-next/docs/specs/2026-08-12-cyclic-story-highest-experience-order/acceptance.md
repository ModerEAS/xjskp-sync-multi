# 验收记录

Status: Frozen

## 自动验收

- [x] `cyclic-story-state`：任一当前订单冷却中时最高经验策略不产生动作。
- [x] `cyclic-story-state`：三单全部结束冷却后按预计经验降序选择，经验相同按 `orderIdx` 升序。
- [x] `cyclic-story-state`：最高经验订单库存不足时不降级选择其他订单；经验未知时不产生动作。
- [x] `inspect-garden-cycle`：开启策略时单轮最多产生 1 个提交动作；关闭时保持最多 3 单。
- [x] `inspect-garden-cycle`：经验保护、库存不足、冷却中和非 phase 2 均不绕过现有规则。
- [x] Profile store/server/process manager：设置默认值、保存、读取和布尔校验通过（T1）。
- [x] UI：控件 id、checked/disabled/文案、保存事件和刷新回显通过。
- [x] `node --check`：`work/system/profile-store.mjs`、`work/inspect-garden-dryrun.mjs`、`work/cyclic-story-state.mjs`、`work/system/public/cyclic-story-view.js` 通过。

## 人工验收

- [x] 控制台选择账号后能看到“只做最高经验订单”开关。
- [x] 勾选/取消后刷新页面，开关状态保持正确（代码/UI 定点测试）。
- [x] 未选择账号时开关置灰（代码/UI 定点测试）。

## 明确未执行

- [ ] 未调用真实账号的 `gs.actCyclicStory.recvOrderRwd` 写接口。
