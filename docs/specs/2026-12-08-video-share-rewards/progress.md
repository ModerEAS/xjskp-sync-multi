# 进度（激励视频/分享奖励合并）

## 2026-12-08

- 收到用户提供的四个文件（补丁两个变体 + 交接文档两份）
- 只读核对：补丁以 `-p2` 可应用（hunk 带 ~1085 行偏移），新模块为纯函数、IO 注入式
- 已确认的冲突：path B 的 `recvOrderRwd {target: boxId}` 与现有里程碑 `recvOrderRwd {target: tier}` 语义冲突 → 默认关闭
- 待办：T1–T8

## 2026-12-08 接线（T3 / T4 / T5 / T6 / T7）

本次只做接线，不改 `work/video-reward.mjs` / `work/video-reward.test.mjs` 的既有实现。

- `work/inspect-garden-dryrun.mjs`
  - A+ 水车视频桶：`receiveWaterwheelVideoBucketBase` 分支在 skip 请求**之前**插入受 `isVideoShareEnabled()` 控制的 `gs.usr.share`（`shareId = Number(status.bucketShareId) || VIDEO_SHARE_IDS.waterwheel`），结果写入 `action.videoShareClaim`；原 skip → recv 逻辑一行未动。
  - A 通用分享：新增 `claimConfiguredVideoShares`（`AUTO_CLAIM_VIDEO_SHARE=1` + `AUTO_CLAIM_SHARE_IDS`，同一 shareId 默认 60s 间隔）。
  - C 免费礼包：新增 `claimFreeGiftbagsOnce`（`AUTO_CLAIM_FREE_GIFTBAG=1`，`gs.shopGiftbag.enter` → `gs.usr.share`，按 cd/dLimit 限流，不调用 `gs.shopGiftbag.buy`）。
  - B 订单侧：`AUTO_CLAIM_VIDEO_ORDER` **不接线**（依据见 notes.md「path B 不接线的依据」），开启也只打印一次 `videoOrderPathBNotWired`，不发请求。
  - `runGardenCycle` 在 `ws.observeSync(...)` 之后按三个 env 开关调用上述三个函数；三个函数均自带 try/catch，失败只 `console.warn(JSON.stringify({ step, cycle, message }))`，不阻塞主循环。
  - 经验归类：`classifyAutomationExperienceInterface` 新增 `gs.shopGiftbag.enter` → `kind:"none"`（source `shop-giftbag-enter-readonly-no-experience`）；`gs.usr.share` 沿用 `order-video-share-no-experience`。
  - 文件头注释保留风险说明：绕过广告违反平台规则、可能封号。
- `work/automation-game-contract.mjs`：登记 `gs.shopGiftbag.enter`（IArg {}）、`gs.shopGiftbag.buy`（IArg {shopId,num}，付费分支仅记录不调用）、`gs.orderFlower.ressuieOrderRwd`（IArg {}，客户端原始拼写，仅记录不发送）。
- `work/system/package-green.mjs`：`WORK_FILES` 增加 `video-reward.mjs`。
- `package.json`：`check` 增加 `node --check work/video-reward.mjs`（JSON 已用 `JSON.parse` 校验）。

### 命令与结果（2026-12-08）

| 命令 | 结果 |
| --- | --- |
| `bin\node\node.exe --check work/inspect-garden-dryrun.mjs work/automation-game-contract.mjs work/video-reward.mjs` | exit 0（逐个 --check） |
| `node --test work/video-reward.test.mjs` | 15/15 |
| `node --test work/runtime-artifact-baseline.test.mjs` | 4/4 |
| `node --test work/system-package-plan.test.mjs` | 7/7 |
| `node --test work/order-state.test.mjs work/order-status-document.test.mjs` | 96/96 |
| `check` 脚本（逐条等价执行，69 条命令） | 0 失败 |
| 真实包审计 `auditAutomationGameContract(game-pkg-latest/tar/game.js)` | 3 个新 iface `present:true`（整体 incompatible 是既有的 orderCustomer schema 差异，与本次无关） |

- 剩余：M1/M2 实机冒烟需用户同意并独占账号；`inspect-garden-cycle.test.mjs` 全量回归见 acceptance.md 记录。


## 2026-12-08 「看视频领奖励」UI 化（video-ui-integration）

目标：把 7 个「看视频领奖励」入口从 env-only 改成「账号设置 + WebUI 开关」，同时修掉
「视频桶开关在界面上不存在、用户看不到任何相关选项」的体验问题。

- `work/system/profile-store.mjs`：`DEFAULT_PROFILE_SETTINGS` 增加 7 个布尔项（默认全 false）
  —— `claimShopGiftbagYuanbaoVideo`(8) / `claimShopGiftbagWaterVideo`(15) /
  `claimWaterwheelVideoReward`(9) / `claimPearlVideoReward`(10) / `claimDoubleGoldVideo`(11) /
  `claimWaterSupplementVideo`(13) / `claimGuildVideoReward`(14)；导出
  `VIDEO_REWARD_SETTING_KEYS`；`PROFILE_SETTING_INPUT_KEYS` / `normalizeProfileSettings`（非布尔回退 false）/
  `mergeProfileSettings`（非布尔 400）同步。
- `work/system/public/profile-settings-transaction-state.js`：客户端 canonical 键 +7（顺序与服务端一致）。
- `work/system/public/queue-dashboard-view.js`：水车卡片新增「领取水车视频奖励」开关（水滴×30，每日 6）；
  新增「看视频奖励」卡片（水车卡片之后、丝绸卡片之前）含 6 个开关，每个带一行中文小字说明次数与奖励。
- `work/system/public/app.js`：`PROFILE_SETTINGS_CONTROL_IDS` +7、`VIDEO_REWARD_CONTROL_PROMPTS` 文案表、
  change 事件统一分支（成功文案写明「下一轮自动化循环生效」）、`buildVideoRewardQueueView` 与
  `buildWaterwheelQueueView.videoRewardEnabled/Disabled` 投影。
- `work/video-reward.mjs`：新增 `VIDEO_REWARD_SETTING_ENTRIES`（7 入口 → shareId/envKey/kind）、
  `resolveVideoRewardEntryEnabled`（账号设置优先、env 兜底）、`resolveVideoRewardSettings`、
  `buildShareExtVariants`（13 试 0/1 两档；14 固定 id=1）。
- `work/inspect-garden-dryrun.mjs`：`readVideoRewardAutomationSettings`（读**原始**账号设置 JSON，
  避免规范化把「未配置」变成 false 而吞掉 env 兜底）、`claimConfiguredVideoShares` 改为按账号设置逐入口领取、
  `claimFreeGiftbagsOnce` 按 shareId 8/15 分流过滤、`runGardenCycle` 三个分支改为账号设置驱动。
  D2 兜底：旧 env `AUTO_CLAIM_SHARE_IDS` 里的 5/19/34（order-state 已覆盖）被硬过滤并记日志。

### 命令与结果

| 命令 | 结果 |
| --- | --- |
| `--check`（app.js / queue-dashboard-view.js / profile-settings-transaction-state.js / profile-store.mjs / video-reward.mjs / inspect-garden-dryrun.mjs + 4 个测试文件） | exit 0 |
| `--test work/system-public-app.test.mjs` | 71/71 |
| `--test` 设置协议/服务/客户端/事务/存储 5 文件 | 135/135 |
| `--test work/video-reward.test.mjs work/runtime-artifact-baseline.test.mjs` | 32/32 |
| `--test --test-name-pattern 'video\|giftbag' work/inspect-garden-cycle.test.mjs` | 13/13 |
| `--test work/system-queue-dashboard-view.test.mjs` | 22/23（既有失败：缺 `docs/specs/2026-08-03-console-static-structure-incremental-updates/tasks.md`，与本次无关） |
| `--test work/system-ui-copy.test.mjs` | 23/23 |
| `--test` server / process-manager / runtime-settings-v2 / v2-store / canonical-migration / account-reset / start-coordination×2 / package-plan / t6-visible | 全绿 |
| `package.json` 的 `check` 与 `precheck`（PowerShell 改写 `&&` 后逐条执行） | 0 失败 |

### 未完成（受本次只做代码+单测的约束）

- 实机验证需控制台与 9905 账号空出来（另一子代理独占中）：本代理未重启控制台、未跑 once、
  未带 `AUTO_CLAIM_` 开关注入服务。

### 补充（A+ 与 A 共享节流，2026-12-08）

A+（水车视频桶「领桶前先领视频奖励」）原实现只看 env `AUTO_CLAIM_VIDEO_SHARE`。
本次统一为 `claimVideoShareWithThrottle`：账号设置 `claimWaterwheelVideoReward` 优先、
env 兜底，并与 A 路径共用同一 shareId 的最小间隔缓存，因此两条路径同时开启也不会在同一轮
对 shareId 9 重复扣额度。水车回归（`--test-name-pattern 'waterwheel'`）→ 19/19 通过。
