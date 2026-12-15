# 9905 实机验证：15 轮完整循环 + 看视频/分享 9 入口（2026-12-15）

- 触发：用户要求「9905 测试一下是否所有的看视频领都能正常拿到了，以及跑十几轮完整循环测试一下效果如何，是不是游戏内的所有可以领的奖励都领了」。
- 账号：9905（`2088000000000001`）。**主号 `2088000000000002` 全程没碰**（desiredState 一直 stopped）。
- 结论先行：
  1. **15 轮 loop 跑通**：22:19:42 起 → 22:30:50 停，干净停在 cycle 15（537 秒），无崩溃、无会话过期。
  2. **看视频/分享 9 入口**：能拿到的都拿到了 —— 珍珠视频 1 次、礼包元宝 26 元宝 1 次、升级分享（第 12 轮升到 9 级）1 次，**成功 3 次、全成功**。
   3. **发现一个问题（已修，`eccc029`）**：被服务端拒绝的 4 个 shareId（9/10/13/14）**每 ~60 秒重试一次**，15 轮共发出 **39 次被拒的 `gs.usr.share` 请求**。
  4. **游戏内可领奖励没有全部领到**：一批领取线开关关着（见 §5）；另有若干线条件不满足正确跳过；**水车桶积压 60 个待收，只收了 1 个**（见 §4）。

## 1. 起停与状态恢复（与基线逐项一致）

| 项 | 起控制台前（22:18 基线） | 跑完后（22:31） |
| --- | --- | --- |
| 控制台 | 未运行 | 起于 22:18（pid 2744）→ 已关；残留 `server.lock.json` 已删；node 进程 0 |
| 9905 desiredState / recoveryStatus | stopped / stopped | stopped / stopped（reason=user-stopped） |
| 主号 desiredState / recoveryStatus | stopped / stopped | stopped / stopped（**没碰**，updatedAt 仍是 10:59） |
| 9905 settings 文件哈希 | `af7f1fbf…` | 未变（跑 loop 不改设置） |
| 状态文件 | 上轮 20:05 | 更新到 22:30（garden-status.json 324596 B / html 46161 / md 24542 / order-status 150843） |

基线存于 `runtime/tmp/verify-9905-loop/baseline.json`。

## 2. 15 轮怎么跑的

- 控制台起后核对两号 desiredState 与基线一致 → `POST /api/profiles/2088000000000001/start`（loop）。
- 轮间隔 30~58 秒随机（实测 30,33,34,35,35,36,37,38,40,52,53,54,55,55,56），每轮内约 25~35 秒动作。
- 第 15 轮 `loopSleep` 出现后调 `POST /stop` → 日志尾部 `loopWaitError cycle:15 "用户停止"` → 状态文档落盘 → desiredState 回 stopped。
- 日志：`runtime/logs/2088000000000001/auto-plant-20261215-221935.log`（10735 行 / 1.5 MB）。
- 期间发生：**第 12 轮升到 9 级**（8→9）；`cycleErrorCount` c1=1、c8=1、c15=1。

## 3. 看视频/分享 9 个入口逐项结果（15 轮）

| # | 入口（设置键） | shareId | 结果 | 说明 |
| --- | --- | --- | --- | --- |
| 1 | 水车视频（claimWaterwheelVideoReward） | 9 | ❌ 0 成功 / 8 次被拒 | 每次 2 轮重试，服务端回 `freeWater_tips1`「水滴已领取」 |
| 2 | 珍珠视频（claimPearlVideoReward） | 10 | ✅ **1 成功** / 7 次被拒 | 第 1 轮领到；之后重试回 `code 12` |
| 3 | 双倍金币（claimDoubleGoldVideo） | 11 | ⏭ 15 轮全跳过 | buff 剩余远大于续期提前量（`buff-remaining-above-renew-lead`）→ 不发 |
| 4 | 水滴补领（claimWaterSupplementVideo） | 13 | ❌ 0 成功 / 16 次被拒 | 1 次「水滴已领取」+ 15 次 `code 12`（每轮 2 个 id 变体都试） |
| 5 | 公会视频（claimGuildVideoReward） | 14 | ❌ 0 成功 / 8 次被拒 | 服务端回 `$fml_notJoined`「您还未加入任何公会」 |
| 6 | 礼包元宝（claimShopGiftbagYuanbaoVideo） | 8 | ✅ **1 成功** | 第 1 轮领 **26 元宝**；c2~c15 在 **2 小时进程内冷却**里（未再发）；每日上限 4 次 |
| 7 | 礼包水滴（claimShopGiftbagWaterVideo） | 15 | ⏭ 无候选 | 礼包计划里只有 shopId=1/shareId=8 一个候选，没有水滴礼包候选 |
| 8 | 升级弹窗分享（claimLevelUpShareReward） | 4 | ✅ **1 成功** | 第 12 轮 8→9 级触发：`levelUpShareRewardClaim ok:true awarded:true`（`{shareId:4, ext:{opType:1,id:9}}`）；其余 14 轮 `level-unchanged` 跳过 |
| 9 | 花艺首次分享（claimFlowerArtFirstShareReward） | 6 | ⏭ 15 轮全跳过 | `no-candidate`（`flowerArtTot.flowerArt.makeList` 里能领的都已领） |

**成功的 3 次 `gs.usr.share` 全成功**；**被拒的 39 次**（见 §4）是 9/10/13/14 的重试。

## 4. 发现的问题：被拒入口每 ~60 秒重试一次（39 次无效请求）—— 已修 `eccc029`

| shareId | 成功 | 被拒 | 每次被拒的响应 | 重试轮次 |
| --- | ---: | ---: | --- | --- |
| 9 | 0 | 8 | `freeWater_tips1` 水滴已领取 | 1,2,4,6,8,10,12,14 |
| 10 | 1 | 7 | `code 12` | 1,2,4,6,8,10,12,14 |
| 13 | 0 | 16（每轮 2 个 id 变体） | 1 次「水滴已领取」+ 15 次 `code 12` | 1,2,4,6,8,10,12,14 |
| 14 | 0 | 8 | `$fml_notJoined` 未加入任何公会 | 1,2,4,6,8,10,12,14 |

- 机制：`videoShareClaimCache` 只做**最小间隔**（默认 60 秒）；失败的请求被记为「已尝试」，60 秒后又重发。
- 由于轮间隔 30~58 秒，表现为**隔 1 轮重试一次**：15 轮里 8 次尝试 × 4 入口 = 39 次被拒。
- 服务端明确说「已领取 / 未加入公会 / code 12」后，本地没有记「今日已领/长冷却」→ 违反 §18.3「发过了就不要再发一次」。
- 次要观察：`shareTot` 相关的每日额度门控没有拦住这些入口（`shareTot.recvCnt` 结构为空的迹象），所以全靠 60 秒间隔。
 - **已修（2026-12-15，commit `eccc029`）**：新增 `state.videoShareClaimCooldownUntil`（shareId → 冷却结束时间戳）+
   纯函数 `classifyVideoShareFailure` 按拒绝原因分类：
   「已领取 / 额度用尽（code 12）/ 不可补领」→ **冷却到当天零点**；「未加入公会」→ **当天零点**；未知错误 → **10 分钟**。
   `claimVideoShareWithThrottle` 冷却检查**优先于**最小间隔，冷却内不发请求并记 `videoShareCooldownSkip`。
   验证：新增 `work/video-share-cooldown.test.mjs` 7 条（含「冷却内请求次数不变」的硬指标），
   视频/分享相关 51 条测试全绿，类型门禁 0 致命。按此修复，15 轮里 39 次会压到每个入口 1 次。

## 5. 15 轮动作汇总（cycleSummary 累计）

| 业务线 | 次数 | 备注 |
| --- | ---: | --- |
| 收获 | **200** | 每轮都在收 |
| 种植 | **120** | 8/轮左右 |
| 浇水 | **120** | |
| 升级花（cultivate.upgrade） | **4** | c1×1、c8×1、c15×2 |
| 主线任务领取 | **2** | c1 两次（taskId 270001/280001） |
| 福利宝箱抽奖 | **2** | c1 两步都领了 |
| 每日任务领取 | **1** | c11（taskId 30140001） |
| 免费加速 | **8** | 其余 29 次因「无近熟地」跳过 |
| 水车收桶 | **1**（没收成） | 见下 |
| 顾客订单 | genOrder 3、rejectOrder 7 | 提交 0（都拒了）；有 cooldown |
| 其他 | 特殊订单/宫殿/普通居民/循环便签/循环故事/花架/珍珠/材料商店/公会土地/免费水：**0 动作** | 原因见 §6 |

**水车桶**：前 14 轮 `waterwheelReceiveSkip`——c1 `water-drop-not-low`（水滴 718 ≫ 阈值 16），c3 起 `no-empty-land`（没空地）。
第 15 轮进入 22:30 临期窗口（`waterwheelMidnightFlush before-daily-reset`，`remainingBucketCount: 60`、`storedBucketCount: 8`）→ 收了第 1 桶后 `waterwheelReceiveStop: water-drop-sync-pending`（水滴暂未同步，等下一轮）→ **只收了 1 桶（678→606），剩 59 桶没动**。

## 6. 「游戏内所有可领奖励都领了」吗？—— 不是

### 6.1 开关关着（默认关，所以没领）

日志里的 plan/skip 都明确写了原因：

| 线 | 日志证据 | 关闭方式 |
| --- | --- | --- |
| 签到 | `signClaimPlan`：签到领取已关闭（默认关闭，待实机验证） | 设置 `claimDailySignReward=false` |
| 周活跃 + 成长宝箱 | `taskExtraPlan`：已关闭 | `claimTaskWeekReward=false` / `claimRoadGrowBoxReward=false` |
| 花艺三线达档 | `collectionPlan`：已关闭 | `claimCollectionTierReward=false` |
| 等级奖励（任务等级 + 成长之路） | `levelRewardPlan`：已关闭 | `claimLevelSysReward=false` / `claimRoadGrowReward=false` |
| 邮件附件 | `mailSkip: setting-disabled` ×15 | `claimMailRewards=false` |
| 循环便签 | `cyclicNoteSkip: cyclic-note-automation-disabled` ×5 | `autoHandleCyclicNote=false` |
| 循环故事 | `cyclicStorySkip: auto-submit-disabled` ×5 | `autoSubmitCyclicStoryOrders=false` |
| 普通居民订单 | `ordinaryResidentOrderSubmitSkip: ordinary-auto-submit-disabled-by-profile-setting` ×15 | `autoSubmitOrdinaryResidentOrdersForLevelUp=false` |

### 6.2 开着但条件不满足 → 正确跳过

- **免费水**：`freeWaterReceiveSkip` ×15 —— `plant-water-enough`（水量够）/ `no-empty-land`。
- **种植/浇水**：c3 起 `no-empty-land`（20 块地占满）→ 只收不种。
- **免费加速**：`speedUpFreeSkip` ×29 —— 无近熟地。
- **珍珠线**：`pearlHireSkip: hire-item-reserved` ×3 —— 保留 100 张雇佣书 > 持有 54 张 ⇒ 不雇（保留策略生效；该号 `pearlHireItemReserveCount` 仍是旧值 100）。
- **花艺首分享**：`no-candidate` ×15（该领的都领了）。
- **双倍金币**：buff 还在，没到续期时间（正确不重发）。
- **循环便签/故事**：除开关外 9905 活动也没在期（skip 只出现 5 次）。

### 6.3 服务端拒绝 / 不可用（不是「漏领」，是账号条件）

- **公会视频** `$fml_notJoined`（未加入公会）；`fmlLandScanError` code 109 ×1 + `fmlLandStatusRefreshError` ×20（公会土地进不去，有 900 秒冷却）。
- **材料商店** `materialShopHandleError`: `Material shop enter failed: {code:308}` ×3（该号不可用/未解锁）。
- **水车视频**「水滴已领取」；**水滴补领**「水滴已领取」/ code 12；**珍珠视频** code 12（第 1 轮已领过）。

## 7. 错误与健康

- 无崩溃、无 `90000` 会话过期、无重连；15 轮全部有 `cycleSummary`，日志尾干净（`loopWaitError: 用户停止` + 状态文档落盘）。
- `cycleErrorCount`：c1=1、c8=1、c15=1。错误类事件：`fmlLandStatusRefreshError` ×20（无公会）、`materialShopHandleError` ×3（code 308）、`fmlLandScanError` ×1（code 109）——都是账号条件不满足的既有表现，不是异常。
- 请求量（成功请求的审计统计）：`gs.usr.lazySync` 333、`gs.usrLand.harvest` 240、`plant` 120、`water` 120、`refresh` 82、`waterwheel.enter` 26、`shopGiftbag.enter` 15、`orderPalace.enter` 15、`heartTick` 11、`speedUpFree` 8、`rejectOrder` 7、`cultivate.upgrade` 4、`usr.share` 3、`genOrder` 3、`orderFlower.enter` 3、`taskMain.recv` 2、`benefitBox.draw` 2、`taskDly.recv` 1、`waterwheel.recv` 1；外加 39 次被拒的 share 请求。

## 8. 证据文件

- 日志：`runtime/logs/2088000000000001/auto-plant-20261215-221935.log`（15 轮，10735 行）
- 基线：`runtime/tmp/verify-9905-loop/baseline.json`；分析脚本 `runtime/tmp/verify-9905-loop/{analyze,share-events,summary,reasons,details}.mjs`
- 状态：`runtime/status/2088000000000001/`（22:30 更新）
- 上一轮 once 报告：`docs/specs/2026-12-15-verify-9905-once/report.md`
