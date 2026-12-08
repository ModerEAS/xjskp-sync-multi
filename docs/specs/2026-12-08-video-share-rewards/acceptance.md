# 验收标准（激励视频/分享奖励合并）

Status: Frozen

## 自动验收

- [x] A1 `node --test work/video-reward.test.mjs` → 15/15（补丁路径 + 礼包路径）——2026-12-08 实测 15/15
- [x] A2 `node --test work/runtime-artifact-baseline.test.mjs` → 4/4（契约与实际引用完全一致）——2026-12-08 实测 4/4
- [x] A3 `npm run check`（含新模块）→ exit 0——2026-12-08 逐条执行 check 脚本（Windows PowerShell 5.1 不支持 `&&`），69 条命令 0 失败
- [x] A4 `node --test work/system-package-plan.test.mjs` → 7/7（打包闭包）——2026-12-08 实测 7/7
- [ ] A5 关闭所有新开关跑既有回归：order-state / order-status-document / system-server 不回归
  - 已跑：`node --test work/order-state.test.mjs work/order-status-document.test.mjs` → 96/96；`inspect-garden-cycle.test.mjs` 全量回归见下方执行记录
  - 未跑：`system-server`（本次接线不涉及 server.mjs，交由 T4 集成验证覆盖）
- [x] A6 开启开关的纯函数/接线测试（mock request）：`videoShareClaim`、`freeGiftbagClaim` 日志字段正确——由 A1 的 15 例覆盖（`claimShareReward` / `claimFreeGiftbag` 的 step、shareId、ext/id、失败分支）

## 人工验收（需用户同意并独占账号）

- [ ] M1 `AUTO_CLAIM_VIDEO_SHARE=1` + `AUTO_CLAIM_SHARE_IDS=9` 跑 1 轮 → 日志 `videoShareClaim ok`，水滴 +30
- [ ] M2 `AUTO_CLAIM_FREE_GIFTBAG=1` 跑 1 轮 → `freeGiftbagClaim ok`，元宝 +5~8；连跑两轮第二次因 cd 跳过
- [ ] M3 观察 10 轮无重复领取异常、主循环不崩
- [ ] M4 关闭全部开关 → 行为与合并前一致

## 未验证/风险

- path B（`recvOrderRwd` 作视频单）与现有里程碑语义冲突，未实机确证；保持关闭
- PC 渠道 `c_share` 是否被 `sys_noAd` 关闭未验证
- 账户封禁风险见 spec §5

## 自动验收（「看视频领奖励」UI 化，2026-12-08）

- [x] U1 `node --test work/system-public-app.test.mjs` → 71/71（含新增「7 个开关映射 + change 补丁 + 卡片顺序」用例）
- [x] U2 `node --test work/system-profile-settings-protocol.test.mjs work/system-profile-settings-service.test.mjs work/system-profile-settings-client.test.mjs work/system-profile-settings-transaction-state.test.mjs work/system-profile-store.test.mjs` → 135/135
  （含客户端/服务端 canonical 键一一对应、7 项默认为 false、非布尔值 400 / normalize 回退 false）
- [x] U3 `node --test work/video-reward.test.mjs work/runtime-artifact-baseline.test.mjs` → 32/32
- [x] U4 `node --test --test-name-pattern 'video|giftbag' work/inspect-garden-cycle.test.mjs` → 13/13
  （账号设置 true/false、env 兜底、13 的 ext 试 0/1、14 固定 id=1）
- [x] U5 `package.json` 的 `check` 与 `precheck` → exit 0
- [x] U6 默认全关时行为不变：`resolveVideoRewardSettings({settings:{},env:{}})` 7 项全 false；`runGardenCycle` 三个分支在默认下都不发请求

## 人工验收（待控制台与 9905 空出）

- [ ] M5 WebUI「水车水滴」卡片出现「领取水车视频奖励」开关，默认未勾选，勾选后提示「下一轮自动化循环生效」
- [ ] M6 WebUI 出现「看视频奖励」卡片（水车之后、丝绸之前），6 个开关默认全部未勾选，每个显示次数与奖励说明
- [ ] M7 勾选一个入口后重启 worker，日志出现对应 `videoShareClaim`/`freeGiftbagClaim` 且伴随 `settingSource: "profile-setting"`
- [ ] M8 取消勾选后下一轮不再发该入口请求
- [ ] M9 7 项全关时跑 1 轮，确认没有 `gs.usr.share` / `gs.shopGiftbag.enter` 请求

