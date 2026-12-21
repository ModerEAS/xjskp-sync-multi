# 培育成功分享奖励（c_share[7]）notes

日期：2026-12-21；对应方案与步骤见同目录 `plan.md`。

## 1. 调查时的不确定点（已由实机回答）

- 历史已培育、非刚 recv 的花能否补领：能。18:06 对 23001 发 1 条 `gs.usr.share {shareId:7, ext:{opType:1,id:23001}}`，`awarded=true`，回包含 `$usrTot`、`shareTot`、`cultivateTot`；18:07 新 worker 同步后 23001 已是 `isRecvShareRwd=1`、`claimed=6`、`eligible=0`。
- 当前每花账本：23001 可领；23002–23006 已领；23007 为 `status=1`（成熟待 recv、`isRecvShareRwd=0`）、23008 起未培育。
- 重发已领花：本实现不会发（已领/已尝试被账本或本地 attempts 挡住）；未做故意重发的实机测试。
- 2026-12-21 18:01 默认关 once：`cultivationShareRewardSkip`、candidates=1、0 条 share(7) 请求；18:07 复验：`no-candidates`、0 条请求。

## 2. 已知风险

- 绕过平台分享/广告 SDK 的风控风险（与既有分享 4/6 相同）；仅自有账号、低频、保留控制台关闭按钮。
- 状态文件丢失时，已领花仍被服务端 `isRecvShareRwd` 挡住；若曾“受理未发奖”且删状态，理论上可能再发一次。实机状态文件应保留。
- 本模块只领分享奖励，不调用 `gs.cultivate.recv`；23007 仍待领取成果，主线 42 的 6/7 需要另补培育领取动作。
- `shareTot.map["7"]` 与每花 `isRecvShareRwd` 的长期一致性未做大样本验证；本次 23001 领后两处同步更新。

## 3. 收尾结果（主线，2026-12-21 18:10）

- 默认值已按实机结果改为开：`automation-settings-defaults.mjs`、`profile-settings-defaults.mjs`、normalize/merge（`!== false`）、`CULTIVATION_SHARE_DEFAULT_ENABLED=true`、`CULTIVATION_SHARE_REAL_MACHINE_VERIFIED=true`，模块测试已同步更新。
- 新键没有历史显式 `false`，缺省跟默认值即可，无需额外一次性迁移标记；`setting-availability` 说明已更新。
- `package-green.mjs` 已追加 2 个生产模块（`cultivation-share-state.mjs`、`cultivation-share-reward.mjs`）；测试文件不进绿色包。
- 尚未实机：23007 的 `gs.cultivate.recv`；因此本功能对 23007 的候选仍为“待 recv”，不在本次请求范围。
- 后续若把培育线（`gs.cultivate.cultivate/recv`）自动化，需另立 spec。
