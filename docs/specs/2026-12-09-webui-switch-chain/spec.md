# WebUI 开关连锁关系盘点 + 呈现重构方案

Status: Draft（只读侦察 + 方案；未修改任何业务代码）
日期: 2026-12-09
执行: 子代理 `webui-chain-audit`
范围: `work/system/public/*`（queue-dashboard-view.js / app.js / cyclic-story-view.js / queue-collections-view.js /
profile-settings-transaction-state.js）、`work/system/profile-store.mjs`、`work/inspect-garden-dryrun.mjs`、
`work/waterwheel-state.mjs`、`work/video-reward.mjs`、`work/experience-settlement.mjs`（经验接口白名单）、
`work/game-pkg-latest/tar/game.js`（客户端证据）
配置口径: 2026-12-08 全仓审计 `docs/specs/2026-12-08-default-skip-audit/spec.md`（c_waterwheel / c_share）
约束: 未改 `work/`、未 git 操作、未启停进程、未跑 once、未连接 43722 控制台

---

## 0. 一句话结论

UI 上「跳过视频桶」和「领取水车视频奖励」是**两个并列 checkbox**，看起来互斥；代码里它们既**不互斥**、也**不是同一个决策**：

- 「跳过视频桶」真正决定的是**视频桶要不要现在领掉**（领 ⇒ 只能拿基础 3–7；不领 ⇒ 整桶保留，并**连带卡住后面所有普通桶**）；
- 「领取水车视频奖励」真正干的是**走通用免视频直发去领 `gs.usr.share{shareId:9}` 的 30 水滴**，一天最多 6 次，**与桶无关**（通用分享循环每轮都试，和视频桶是否跳过没关系）；
- 更要紧的是：**关闭「跳过视频桶」在 22:30 之后仍会被强制跳过**（临期清零窗口 `forceReceive`），所以「不跳过」这个状态在自动化里几乎不存在，只有「白天停摆」这一种后果。

⇒ 用户问「视频桶到底是跳过还是不跳过」，正确答案是：**白天看开关（关了就停摆整条水车领取），夜间 22:30–24:00 无条件跳过**；而 30 水滴**跟这个选择无关**，是独立的日限 6 次分享奖励。

---

## 1. 背景

用户看「水车」卡片截图后反馈（原话）：

> 没觉得很拧巴？现在视频桶到底是跳过还是不跳过？要不要你整理一下 WebUI？至少每个功能之间的连锁要考虑清楚吧？

截图里三个开关同时为「开」：`autoReceiveWaterwheelBuckets`（领取水车水桶）、
`skipWaterwheelVideoBuckets`（跳过视频桶）、`claimWaterwheelVideoReward`（领取水车视频奖励）。
三元同时在开，界面上却看不出三者是一条链，也看不出「同时开」到底意味着每桶拿多少。

本 spec 做两件事：
1. **任务一（只读）**：把 `queue-dashboard-view.js` + `app.js` 里所有开关/卡片逐个查清「控制什么 → 在哪执行 → 和谁联动/互斥/前置 → 默认值 → 两处默认是否一致」；
2. **任务二（方案）**：给出按「一条收益链」重构呈现的方案，不写实现代码。

### 非目标

- 不改数据模型：**不新增、不删除、不改名任何设置键**（`profile-store.mjs` 的 31 个键保持原样）。
- 不改执行侧逻辑：不改 `inspect-garden-dryrun.mjs` / `waterwheel-state.mjs` / `video-reward.mjs` 的行为。
- 不引入前端框架、不引入构建步骤，沿用 vanilla JS + 现有卡片样式。
- 不评价「视频桶该不该跳过」这个业务策略本身（那是 2026-12-08 审计的结论，本 spec 只负责把连锁关系讲清并可选地呈现出来）。

---

## 2. 水车视频桶：最终真相

### 2.1 客户端原始逻辑是「二选一」（硬证据）

`work/game-pkg-latest/tar/game.js` 反混淆片段（`GBucketComp._removeBucket`，约 offset 2077598）：

```js
o.prototype._removeBucket = function (i) {
  /* …移除桶节点… */
  var c = e.waterwheelCtrl.d, l = c.count, p = c.advList,
      d = p && -1 != p.indexOf((l || 0) + 1);        // d = 「下一桶是视频桶」
  if (d) {
    var _ = o._shareCfg.limit, h = e.shareMgr.getMb(9).shareCnt;
    if (e.sdk.isEnabled("playVideo") && h < _)
      e.uiMgr.show("home/waterWheel/WaterWheelAdDlg"); // 分支①：能播广告 ⇒ 弹窗
    else
      e.waterwheelCtrl.skip(function () { o.recvWater(); }); // 分支②：skip 回调里 recv
  } else o.recvWater();                                // 普通桶 ⇒ 直接 recv
};
```

弹窗本体（`G.PWaterWheelAdDlg`，约 offset 2082400 起）把「二选一」摆得明明白白：

```js
_onEnter:  _adRewardNum   = c_share[$bucketShareId].award[0][1];  // = 30 水滴
           _normalRwdStr  = $bucketWaterNum 的区间（3~7）
_tap_btn_get = function () {                 // 按钮①「跳过视频，直接领」
  waterwheelCtrl.skip(function () {
    waterwheelCtrl.recv(function (o) { … i._isRecv = !0; i.close(); });  // skip → recv（3~7）
  }, …);
}
_tap_btn_ad  = function () {                 // 按钮②「看视频领 30」
  e.UT.share(9, { opType: 1 }, function () { … i._isRecv = !0; i.close(); });  // share(9) → 30
}
_onExit = function () { this._isRecv || (bucketMgr.onBucketClickEnd(), waterwheelCtrl.skip()); }
```

**结论（客户端）**：同一个视频桶，要么 `skip → recv`（拿基础 3–7），要么 `share(9)`（拿 30），
**两条路径互斥**：`_tap_btn_ad` 成功分支**从不调用 `recv`**。
`gs.waterwheel.skip` / `gs.waterwheel.recv` 客户端都发空参数 `{}`，与本工程实现一致。

### 2.2 自动化的实际路径（两条，不是一条）

视频桶被处理时，自动化**分两处**碰 `share(9)`：

| 路径 | 位置 | 触发条件 | shareId | 是否受节流 |
|---|---|---|---|---|
| **A：通用分享循环** | `inspect-garden-dryrun.mjs:14798 claimConfiguredVideoShares`（循环里在 `:15085` 调用） | 账号设置 `claimWaterwheelVideoReward` 为开（缺省即开） | 9 | 是，`AUTO_CLAIM_SHARE_INTERVAL_MS` 默认 60s（`:14687 claimVideoShareWithThrottle`） |
| **A+：视频桶领桶前** | `inspect-garden-dryrun.mjs:4457-4473`（`receiveWaterwheelVideoBucketBase` 分支内） | ①`skipWaterwheelVideoBuckets=true` 且 ②下一桶确实是视频桶 且 ③`isWaterwheelVideoRewardEnabledForCycle()` | `status.bucketShareId`（=9） | 与 A **共用同一个缓存** `VIDEO_SHARE_CLAIM_CACHE`（`:14633`） |

A+ 之后的链路（`:4474-4519`）：

```
[若 A+ 的 share 成功] → requestSync(gs.waterwheel.skip) → requestSync(gs.waterwheel.recv)
                        ↑ 无论 share 成败都继续（源码注释：「不改动原逻辑一行」）
```

**两条路径的相对顺序**：`claimConfiguredVideoShares` 在循环里位于 `:15085`，
`autoReceiveWaterwheelBuckets` 在 `:15599` —— **A 每轮都先跑**，A+ 随后再调 `claimVideoShareWithThrottle`，
大概率被 60s 节流直接判 `skipped`（每轮 30~58s）。
⇒ **A+ 分支实际上只是「兜底重复尝试」**，真正发出 `share(9)` 的是 A。

### 2.3 「30 水滴」不是每桶 30，是每天最多 6 次

- `c_share[9].award = [[7,30]]`、`limit = 6`（配置依据见 `docs/specs/2026-12-08-default-skip-audit/spec.md` §2 #2、附录 A/C）。
- 因此「6 桶 × 33 水滴 ≈ 198」这个口径**只在恰好 6 个视频桶且每次 share 都成功的前提下成立**；
  A 路径是**每 60s 尝试一次**、跑到服务端拒绝为止，**没有本地日限计数、也没有「领满 6 次就停」的短路**
  （`VIDEO_SHARE_CLAIM_CACHE` 只做 60s 间隔，无当日次数），所以一天里会有大量**已被服务端拒绝的无效请求**。

### 2.4 四种开关组合的真实结果（这就是「拧巴」的根源）

| `skipWaterwheelVideoBuckets` | `claimWaterwheelVideoReward` | 自动化实际行为 | 每视频桶净得 | 副作用 |
|---|---|---|---|---|
| **开**（截图状态） | **开**（截图状态） | A 路径领 `share(9)`（≤6/日）→ 视频桶 `skip` + `recv` | 30（日限 6）+ 基础 3–7 | 客户端从不会这么做；A+ 与 A 抢同一节流缓存 |
| 开 | 关 | 视频桶 `skip` + `recv` | 基础 3–7 | 无 |
| **关** | 开 | 视频桶**整桶保留** → `getAutoWaterwheelActions` 返回空 → 领取循环 `break` | 0 基础 + 30（日限 6，走 A） | **整条水车领取停摆**（连后面的普通桶都领不了），只能等 22:30 临期窗口 |
| 关 | 关 | 同上，且 A 也不发 | 0 | 损失最大（审计估算 198~222 水滴/日） |

> 「关 + 开」这一格最反直觉：用户以为「只领视频奖励、不跳过」是更保守的选择，实际是**既拿不到基础水滴、又把整条领取链卡死**。

### 2.5 「跳过」其实躲不掉：临期清零窗口会强制跳过

`work/waterwheel-state.mjs:121-126`：

```js
// 临期清零：水桶每日 0 点重置……同一窗口内即使账号没开「跳过视频桶」，也按跳过处理
const forceReceive = options.forceReceive === true;
const configuredSkipVideoBucketsEnabled = options.skipVideoBuckets === true;
const skipVideoBucketsEnabled = autoReceiveEnabled && (configuredSkipVideoBucketsEnabled || forceReceive);
```

`forceReceive` 由 `inspect-garden-dryrun.mjs:4214-4228 getWaterwheelMidnightFlushState()` 提供，
窗口 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES` **默认 90 分钟（22:30 起）**。

⇒ 「视频桶到底跳过还是不跳过」的完整答案：

1. `skip=开` ⇒ **跳过**（`skip` + `recv`，拿基础 3–7）；
2. `skip=关` 且不在临期窗口 ⇒ **不跳过，但也不是「播视频拿 30」**，而是**什么都不做并把整条领取链卡死**；
3. `skip=关` 但在 22:30–24:00 ⇒ **强制跳过**（拿基础 3–7，30 拿不到）。

### 2.6 水车领取还有一层 UI 完全看不见的前置

`work/waterwheel-state.mjs:178-183` + `inspect-garden-dryrun.mjs:4261、4388`：

```
领取只在「有需要补种的土地组（needsPlanting）且 种植前水滴 < 阈值」时进行；
isPlantWaterEnoughForRefill(...) 成立且不在临期窗口 ⇒ 整轮不领（logWaterEnoughNoReceive）。
```

这条前置只写在**状态文档**的 rule 里（`inspect-garden-dryrun.mjs:13296-13305`），
**WebUI 水车卡片完全没有体现**。用户看到「领取水车水桶=开启 · 状态=idle」时，
真实原因常常是「花园不需要浇水」，而不是功能坏了。

---

## 3. 全量开关连锁总表

> 口径说明
> - 「卡片」= `work/system/public/queue-dashboard-view.js` 里的 `createXxxCard` 容器（含 app.js 动态构建）；
> - 「执行位置」= 真正读这个设置键并产生协议请求的位置；
> - 「默认值」= `work/system/profile-store.mjs:29-100 DEFAULT_PROFILE_SETTINGS`；
> - 「一致」= 与 `work/inspect-garden-dryrun.mjs:286-335 + 494-573` 的第二处默认/归一化是否一致（本轮逐项核对，**31/31 一致**）；
> - 「可疑」标记：**★A** = 看起来互斥其实都生效；**★B** = 看着独立其实有前置/从属；**★C** = 开了等于没开；**★D** = UI 有开关但底层无动作。

### 3.1 开关总表（31 个设置键，按界面卡片分组）

| # | 卡片 | 开关文案 | 设置键 | 控制什么动作（接口） | 执行位置 | 联动 / 互斥 / 前置 | 默认 | 一致 | 可疑 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 水车水滴 | 领取水车水桶 | `autoReceiveWaterwheelBuckets` | `gs.waterwheel.recv` / 视频桶 `skip`+`recv` | dryrun:4225 起；状态机 waterwheel-state:117 | ★B 前置：`AUTO_HANDLE_WATERWHEEL≠0` **且**（需补种 且 水滴<阈值）**或** 22:30 后临期窗口；是 #2/#3 的父项 | true | ✓ | ★B |
| 2 | 水车水滴 | 跳过视频桶 | `skipWaterwheelVideoBuckets` | 视频桶「现在领（skip+recv）」还是「整桶保留」 | waterwheel-state:190-196；dryrun:4457-4518 | ★B 父项 #1（UI 已做禁用）；★B 临期窗口强制为 true；与 #3 共用 shareId 9 | false | ✓ | **★A** |
| 3 | 水车水滴 | 领取水车视频奖励 | `claimWaterwheelVideoReward` | `gs.usr.share{shareId:9}` 水滴×30 | A：dryrun:14798（:15085 调用）；A+：dryrun:4462 | ★B 无父项（A 路径独立于水车）；A+ 分支却要求 #2=开；与 #7/#6/#8/#9 共用 60s 节流缓存 | true | ✓ | **★A** |
| 4 | 看视频奖励 | 商城礼包看视频领元宝 | `claimShopGiftbagYuanbaoVideo` | `gs.usr.share{shareId:8, ext.id=shopId}` | dryrun:14890 claimFreeGiftbagsOnce | 受 `c_shop_giftbag.dLimit`/`cd` 约束；与 #5 同一函数 | true | ✓ | |
| 5 | 看视频奖励 | 商城礼包看视频领水滴 | `claimShopGiftbagWaterVideo` | `gs.usr.share{shareId:15}` | 同上 | ★C 配置只有 `id=1/shareId=8` 一行 ⇒ **无候选，开了不发请求**（UI 小字已注明） | true | ✓ | **★C** |
| 6 | 看视频奖励 | 观看视频领珍珠 | `claimPearlVideoReward` | `gs.usr.share{shareId:10}` 珍珠×500 | A 路径 | 与「珍珠采集」模块无耦合（直发分享，不用雇佣） | true | ✓ | |
| 7 | 看视频奖励 | 看视频双倍金币 | `claimDoubleGoldVideo` | `gs.usr.share{shareId:11}` → `videoDouble` buff | A 路径；dryrun:14782 `shouldClaimDoubleGoldVideo`（buff 剩余 <20min 才补） | ★B **是 #26/#27 花架的前提**（flower-rack-state:724 `doubleGoldReady`）；★B **是 #23 团队单 49/99 放行的前提**（app.js:3061 `triggerMode="forced"`） | true | ✓ | **★B** |
| 8 | 看视频奖励 | 中午/晚上水滴补领 | `claimWaterSupplementVideo` | `gs.usr.share{shareId:13, ext.id=0/1}` | A 路径（两档都试，video-reward:98-113） | ★A 与「水滴补领」模块的 `gs.freeWater.recv`（dryrun:4803，仅受 `AUTO_HANDLE_FREE_WATER` 控制、**无账号设置**）是**两条不同链路**，UI 同名易混 | true | ✓ | ★A |
| 9 | 看视频奖励 | 公会视频建设 | `claimGuildVideoReward` | `gs.usr.share{shareId:14, ext.id=1}` | A 路径 | 需已入公会，否则 $argErr/无奖励 | true | ✓ | |
| 10 | 看视频奖励 | 升级弹窗分享/看视频奖励 | `claimLevelUpShareReward` | `gs.usr.share{shareId:4}` | dryrun:14737 `maybeLevelUpShareRewardAction` | ★B 只有「观察到等级真的上涨」时触发一次（每天≤3），不补历史 | true | ✓ | ★B |
| 11 | 等级奖励补领 | 任务等级奖励（⚠待实机验证） | `claimLevelSysReward` | `gs.taskSys.<混淆方法>` | level-reward 链路 | 接口未实机验证 → 默认关 | false | ✓ | |
| 12 | 等级奖励补领 | 成长之路等级节点（⚠待实机验证） | `claimRoadGrowReward` | `gs.roadGrow.recv{id}` | 同上 | 同上 | false | ✓ | |
| 13 | 邮件 | 邮件附件自动领取 | `claimMailRewards` | `gs.mail.pick{msId,allId}` | dryrun:16282 `autoClaimMails` | 受 #14 影响；`gs.mail.pick` 属 **conditional 经验接口**（experience-settlement:120）⇒ 受 #15 约束 | false | ✓ | |
| 14 | 邮件 | 领取前检查经验保护 | `mailClaimRespectExperienceGuard` | 只影响 #13 的延后策略 | mail-state `estimateMailExperience` | ★B 父项 #13 —— `claimMailRewards=关` 时**完全无效**，UI 未标注从属 | true | ✓ | ★B |
| 15 | 经验保护 | 经验保护百分比 | `experienceGuardThresholdPercent` | 横切闸门，不直接发请求 | account-command-gateway + experience-settlement:96-165 | ★B 横切 **8 个 direct + 6 个 conditional** 经验接口：收获/一键收获、居民订单、丝绸、建材、顾客订单、宫廷订单、团队单 recvRwd、主线任务、每日任务、每日任务宝箱、花笺集芳、莳花纪闻、邮件 pick/pickOneKey | 0.5 | ✓ | **★B** |
| 16 | 普通居民订单 | 自动提交普通居民订单 | `autoSubmitOrdinaryResidentOrdersForLevelUp` | `gs.orderFlower.finishOrder`（**direct 经验**） | dryrun:732 `getOrdinaryResidentAutoSubmitSetting` | ★B 前置 `AUTO_SUBMIT_SPECIAL_ORDERS≠0` 且 `AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS≠0`；父项 #17；撞 #15；推高 49/99 计数（联动 #23） | false | ✓ | ★B |
| 17 | 普通居民订单 | 每日完成上限 | `residentOrderDailyTarget` | 提交上限（0=不限） | order-state | ★B 父项 #16（自动提交关着时无意义），UI 未标注 | 200 | ✓ | ★B |
| 18 | 莳花纪闻 | 自动提交莳花纪闻订单 | `autoSubmitCyclicStoryOrders` | `gs.actCyclicStory.recvOrderRwd`（conditional 经验） | dryrun:16551 | 父项 #19（**UI 已做从属禁用** ✓）；撞 #15 | false | ✓ | |
| 19 | 莳花纪闻 | （只交最高经验单） | `cyclicStoryOnlyHighestExperienceOrder` | 筛选策略 | cyclic-story-state | 父项 #18（UI 已禁用 ✓）；默认 false = **多领**（正确方向） | false | ✓ | |
| 20 | 花笺集芳 | 自动进行花笺集芳任务 | `autoHandleCyclicNote` | `gs.actCyclicNote.recvTaskRwd`（conditional 经验） | dryrun:9316 | 前置 `AUTO_HANDLE_CYCLIC_NOTE≠0`；父项 #21（**UI 已禁用** ✓）；撞 #15 | false | ✓ | |
| 21 | 花笺集芳 | 只做最高集芳笺任务 | `autoCompleteCyclicNoteHighestRewardTask` | 筛选策略 | cyclic-note-natural-completion | 父项 #20（UI 已禁用 ✓）；默认 false = 多领 | false | ✓ | |
| 22 | 顾客订单 | 花坊币收益放行 1/2/3 | `customerOrderFlowerCurrencyRewardReleaseMask` | 位掩码：放行哪些花坊币收益档 | order-state:1983-2098 | **★A 3 个 checkbox ↔ 1 个数字**（mask）；mask=0 ⇒ 全部订单待处理；受 #15 约束 | 7 | ✓ | **★A** |
| 23 | 团队订单 | 49/99 组团触发放行 | `teamOrderTriggerProtectionEnabled` | 是否允许跨过 49/99 触发组团 | order-state.mjs:464-477 + team-order-experience-history | ★B 真生效还需 **双倍金币 ready**（否则 UI 显示「已放行（仍强制保护）」）；★B 依赖 #7 | true | ✓ | **★B** |
| 24 | 团队订单 | 元宝续次数放行 | `teamOrderPaidRenewProtectionEnabled` | 是否花 60 元宝续开 | team-order-runner | ★B 从属于 #23（没触发就谈不上续开），UI 未标注 | true | ✓ | ★B |
| 25 | 团队订单 | 组团经验守卫倍数 | `teamOrderGuardMultiplier` | 经验预留 = 历史最高单次组团经验 × 倍数 | experience-settlement / team-order | ★B 只在团队单运行时才有意义；与 #15 互补（一个算空间、一个判放行） | 2 | ✓ | ★B |
| 26 | 花架金币 | 上架花艺 | `flowerRackTargetArtId` | 目标花艺 | flower-rack-state | ★B `null` ⇒ **不上架、制作也停**（审计口径 62784 金币/轮归零）；父项 #27；需 #7 双倍金币才收款 | null | ✓ | **★B** |
| 27 | 花架金币 | 未选择时自动挑一个 | `flowerRackAutoSelectTargetArt` | 自动挑净收益最高 | flower-rack-target-art | ★B 父项 #26 为 null 才生效；★ 文案自相矛盾（标签「默认开启」/ 状态文案「默认关闭」，见 §4.2 j） | false | ✓ | ★B |
| 28 | 珍珠采集 | 珍珠雇佣卡保留量 | `pearlHireItemReserveCount` | 雇佣阈值（保留 N 张才雇佣） | dryrun:13200 → pearl-state.mjs:389-407 | ★B **整张卡没有总开关**：珍珠链由 `AUTO_HANDLE_PEARL`（默认开）控制，UI 只能调这个数字；100 张 ⇒ 实际上长期不雇佣 | 100 | ✓ | **★B** |
| 29 | 材料商城 | 午夜前主动刷新 | `materialShopMidnightRefreshEnabled` | `gs.shopCultivate.refresh` | dryrun:6038 `getMaterialShopMidnightRefreshOptions` | 父项 #30/#31；★B **env 优先级高于账号设置**（`AUTO_REFRESH_MATERIAL_SHOP_BEFORE_MIDNIGHT`） | false | ✓ | ★B |
| 30 | 材料商城 | 开始时间 | `materialShopRefreshWindowStart` | 刷新窗口起点（至 24:00） | 同上 | ★B 父项 #29；env `MATERIAL_SHOP_REFRESH_WINDOW_START` 可静默覆盖，UI 未标注 | "23:50" | ✓ | ★B |
| 31 | 材料商城 | 单次元宝价格上限 | `materialShopRefreshMaxCostYuanbao` | 单次付费刷新上限 | 同上 | ★B 父项 #29；env `MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO` 可静默覆盖，UI 未标注 | 4 | ✓ | ★B |

### 3.2 卡片里「没有开关」但确实在跑的功能（反向缺口）

这些模块在 UI 上只有**状态**没有**开关**，全部由 `AUTO_*` env（默认开、只有 `"0"` 才关）控制，
且 **`work/system/public` 里 0 处出现这些 env 名**（grep 实测）——用户既看不到也改不了：

| 卡片/模块 | 控制 env（默认开） | 说明 |
|---|---|---|
| 丝绸建材（satin-material） | `AUTO_SUBMIT_SPECIAL_ORDERS` | 完成任务即提交，无独立开关 |
| 主线任务、每日任务、福利宝箱、订单里程碑 | `AUTO_SUBMIT_MAIN_TASKS` / `AUTO_DAILY_TASKS` / `AUTO_BENEFIT_BOX` / `AUTO_ORDER_MILESTONE` | 经验相关部分仍受 #15 约束 |
| 土地补种、浇水、免费加速 | `AUTO_WATER` / `AUTO_SPEEDUP_FREE` / `AUTO_HANDLE_FREE_WATER` | 潜在收益损失（免费水补领） |
| 花架、珍珠、材料商城、花升级、公会社地 | `AUTO_HANDLE_FLOWER_RACK` / `AUTO_HANDLE_PEARL` / `AUTO_HANDLE_MATERIAL_SHOP` / `AUTO_HANDLE_FLOWER_UPGRADE` / `AUTO_HANDLE_FML_LAND` | 见 #26/#28/#29 的「父项不可见」问题 |

> 共 26 个默认开的 env 级开关 + 11 个默认关的收益类 env 开关（清单见
> `docs/specs/2026-12-08-default-skip-audit/spec.md` 附录 A）。UI 一个都没暴露。
> 由于生产环境的 `run-auto-plant.ps1` / `start-system.ps1` **从不设置**这些 env（grep 实测 0 命中），
> 当前它们恒为默认值；但一旦有人用 env 覆盖，UI 会显示「开」而实际不生效——这是**潜在 D 类**。

### 3.3 可疑项优先清单

**★A 看起来互斥、实际都生效（最该改）**

1. **水车 #2 + #3**（本 spec §2.4）：界面一对互斥 checkbox，代码是「通用分享 + skip + recv」叠加。
2. **顾客订单 #22**：三个 checkbox 写同一个位掩码，用户以为可以「只放行收益 3 但保留收益 1、2」以外还有别的粒度，
   实际只有 8 种组合里 0..7 的位运算；且 mask=0 会让**整张卡 blocked**。

**★B 看着独立、其实有前置/从属**

3. #2 ← #1（UI 已禁用 ✓）；#14 ← #13（**未标注**）；#17 ← #16（**未标注**）；#24 ← #23（**未标注**）；
   #27 ← #26（**未标注**）；#30/#31 ← #29（**未标注**）；#19 ← #18（已禁用 ✓）；#21 ← #20（已禁用 ✓）。
4. **#7 双倍金币**是三处的前置：花架收款/上架、团队单 49/99 放行、以及自身 buff 续期；界面上它在「看视频奖励」卡里，与另外两处隔了三张卡。
5. **#15 经验保护**是横切的闸：它一 breached，收获/订单/任务/邮件/花笺/莳花**全部**停（无经验动作继续）。
   界面把它放在「经验保护」独立卡片，其它卡片没有任何「受它约束」的提示。
6. **#1 水车**还有「需补种且水滴低于阈值」这层前置，**只在状态文档里**，WebUI 完全看不到。

**★C 开了等于没开**

7. **#5 商城礼包看视频领水滴**：`c_shop_giftbag` 只有 `id=1 / shareId=8` 一行 ⇒ 无候选，请求不会发出。
   目前仅靠小字描述提示，建议加显式「⚠ 当前版本无可用目标」徽标。
8. **#14 经验保护前置检查**：当 #13 是关（默认就是关）时，这个开关开一天也没有任何作用。

**★D UI 有开关、底层无动作**

本轮实测**未发现**「UI 开关完全没接线」的实例（31 个键都在 dryrun 里被读取并进入决策）。
需要区分：`AUTO_CLAIM_VIDEO_ORDER`（订单侧视频奖励 path B）确实**不接线**，但它**不是 WebUI 开关**。

**★E 一致性隐患（关掉也挡不住）**

9. `isWaterwheelVideoRewardEnabledForCycle()`（dryrun:14664-14673）：账号设置显式 `false` 之后，
   **仍会回退到 env `AUTO_CLAIM_VIDEO_SHARE=1`**。也就是说用户在水车上把 #3 关掉，
   只要有人设了那个 env，A+ 分支照样会发 `share(9)` —— **fail-open**，与「用户显式关闭」语义冲突。
   （A 路径没有这个问题，它是严格读账号设置的。）
10. 材料商城三项（#29/#30/#31）都是 **env 优先于账号设置**（dryrun:6045-6059），是同类 fail-open 的另一处。

---

## 4. 默认值与一致性核对

### 4.1 代码层默认值：31/31 一致 ✓

逐项比对 `work/system/profile-store.mjs:29-100`（第一处）与
`work/inspect-garden-dryrun.mjs:286-335`（第二处）+ 两个 `normalizeProfileSettings`
（profile-store:660-744 / dryrun:494-573），结论：

| 类别 | 项数 | 默认值 | 归一化写法 | 一致 |
|---|---|---|---|---|
| 水车 | 2 | `autoReceive=true` / `skipVideo=false` | boolean?:默认 / =true | ✓ |
| 订单与任务 | 9 | 见总表 #16-#22 | `=== true` / `!== false` 混用但语义等价 | ✓ |
| 团队订单 | 3 | true / true / 2 | `!== false`（两处写法不同但等价） | ✓ |
| 花架 | 2 | null / false | `normalizeFlowerRackTargetArtId` / `=== true` | ✓ |
| 材料商城 | 3 | false / "23:50" / 4 | 正则+candidates | ✓ |
| 珍珠 | 1 | 100 | `normalizePearlHireItemReserveCount` | ✓ |
| 看视频奖励 | 7 | **全部 true** | `!== false`（两处一致） | ✓ |
| 等级奖励补领 | 2 | false | `=== true` | ✓ |
| 邮件 | 2 | false / true | `=== true` / `!== false` | ✓ |
| 升级分享 | 1 | true | `!== false` | ✓ |
| **合计** | **31** | — | — | **31/31 ✓** |

客户端第三处投影（`work/system/public/app.js` 的 `buildXxxQueueView`）读的是**服务端已归一化**的 settings，
因此显示也与前两处一致；但**写法脆**：`claimLevelUpShareReward === true`（app.js:2638）在 settings 未归一化时会把默认 true 显示成 false。
建议重构时统一成「服务端已归一化，客户端只做 `=== true` 展示」的单一约定并写注释。

### 4.2 注释 / 文案 / 旧文档漂移清单（10 处，全部是「说的和做的不一样」）

> 这一类正是本项目「已经踩过三次」的坑的同一形态：**代码是对的，描述是旧的**。
> 一旦用户按描述理解，就会得出和 §2.4 完全相反的预期。

| # | 位置 | 写的 | 实际 |
|---|---|---|---|
| a | `app.js:191` | 「看视频奖励」7 个开关（**默认全关**） | 默认**全开**（profile-store:59-69） |
| b | `app.js:201` | 到达型等级奖励补领 2 项（**默认开启**） | 默认**关闭**（profile-store:77-78） |
| c | `app.js:204` | 邮件附件自动领取 2 项（**默认开启**） | `claimMailRewards` 默认**关闭**（profile-store:88） |
| d | `profile-settings-transaction-state.js:21/29/32/36` | 四处注释「默认关闭 / 默认开启」 | 视频=开、等级补领=关、邮件=关、升级分享=开（与注释**全部相反**） |
| e | `profile-store.mjs:105-106` | 「7 个入口开关：默认全部关闭」 | 同文件 59-69 行默认 true（**自相矛盾**） |
| f | `profile-store.mjs:124` | 「邮件 2 项开关：默认 true」 | 同文件 88 行 `claimMailRewards: false`（**自相矛盾**） |
| g | `docs/specs/2026-12-08-default-skip-audit/spec.md` 附录 B | 视频 7 项 false、mask=4 | 已被 2026-12-08 之后的两轮改动推翻（视频全开、mask=7）→ **该表整体过期** |
| h | `queue-dashboard-view.js:855` vs `:882` | 标签「默认开启」 / 状态文案「已关闭自动选择（**默认关闭**，未实机验证）」 | 默认 false（profile-store:50）⇒ **标签那句是错的** |
| i | `inspect-garden-dryrun.mjs:14633-14645` | 「都没有 => 关闭（默认全关）」 | `video-reward.mjs:199-202` 实际「缺省即开启」 |
| j | `queue-dashboard-view.js:460-461` | 「跳过视频桶决定视频桶要不要保留；领取水车视频奖励决定要不要把该桶的视频奖励领掉」 | 半对半错：#3 走的是**通用分享循环**，与「该桶」无关；A+ 才是「该桶」，且被节流挡掉（§2.2） |

---

## 5. UI 重构方案

### 5.1 分组原则：按「一条收益链」而不是按技术模块

现状是 12 张卡片（丝绸/看视频奖励/等级奖励补领/邮件/水车/普通居民订单/顾客订单/经验保护/主线任务/花架/珍珠/材料商城）+ 1 个团队订单设置区 + 2 个独立视图（莳花纪闻、花笺集芳），全部按**技术模块**切，开关散落在各自卡片里，
前置关系只做了 3 处（`app.js:2344-2353`），其余全靠用户自己猜。

目标分 6 组。分组依据 = 「钱从哪个动作流进来」，每组顶部写一句「这一组一共每天约能拿多少」：

| 组 | 名称 | 含现有卡片 | 核心链路 |
|---|---|---|---|
| **A** | 水滴（水车链） | 水车水滴 | 需要补种 → 领普通桶 → 领视频桶（4 选 1）→ 30 水滴奖励 |
| **B** | 免视频奖励（分享直发） | 看视频奖励 + 水车里的第 3 个开关 | 7 个 share 入口 → 其中 share(11) 是 A 组与 C 组的前提 |
| **C** | 订单（金币 / 花坊币 / 经验） | 顾客订单、普通居民订单、丝绸建材、团队订单 | 花坊币放行 → 提交 → 49/99 触发放行 → 元宝续开 |
| **D** | 经验与保护（横切） | 经验保护 | 百分比阈值 → 8 direct + 6 conditional 接口全停/放行 |
| **E** | 生产与资源 | 花架金币、珍珠采集、材料商城、土地/浇水/加速（无开关） | 双倍金币 buff → 花架收款；珍珠保留量；材料刷新窗口 |
| **F** | 活动与邮件 | 莳花纪闻、花笺集芳、等级奖励补领、邮件 | 自动做 → 只挑最高收益（从属） |

### 5.2 交互规则：互斥用单选、联动用从属缩进

| 关系 | 控件 | 例 |
|---|---|---|
| 互斥（同一决策的几个选项） | **radio 单选组** | 视频桶怎么处理（4 选 1） |
| 从属（父关掉则子无意义） | **缩进 + 父关闭时禁用子** | 每日上限 ← 自动提交；开始时间 ← 午夜刷新 |
| 并列（互相独立） | checkbox | 7 个 share 入口 |
| 复合布尔（2 个键 = 1 个决策） | **单选组 = 键映射表** | `(skip, reward)` 的 4 种组合 |

**关键约束：单选组不新增字段**，只是把已有布尔映射成选项。写回时**一次提交两个键**
（`updateProfileSettings({ skipWaterwheelVideoBuckets, claimWaterwheelVideoReward })`），
避免出现两次事务、两次 toast、以及中间态（第一次写成功第二次失败）。

### 5.3 水车卡（A 组）重构示意

```
┌─ 水车水滴 ─────────────────────────────────────────── [状态徽标] ─┐
│ [✓] 领取水车水桶                                                │
│     前置：有需要补种的土地组，或 22:30 后临期清零窗口            │
│                                                                 │
│     视频桶怎么处理？（四选一，改这一处会同时改两个设置）          │
│     (•) 跳过视频，只拿基础水滴                                   │
│         每天约 6 桶 × 3–7 ≈ 18–42 水滴                           │
│     ( ) 跳过视频 + 另领视频奖励                                  │
│         基础 18–42 ＋ share(9) 30×≤6 = 约 198–222 水滴           │
│         ⚠ 会把 share(9) 与 skip+recv 连发（客户端从不这么做）    │
│     ( ) 保留视频桶，不领                                         │
│         ⚠ 视频桶会卡住后续所有普通桶领取，22:30 后自动跳过        │
│     ( ) 保留视频桶，但照领视频奖励                               │
│         只拿 share(9) 的 30×≤6，基础水滴 0                       │
│         ⚠ 同上会卡住领取链                                       │
│                                                                 │
│ 本轮预计：今日已领 3/60 桶　下一桶 #7（视频桶）　约 +33~37 水滴  │
│ 水滴 214/65 · 下一滴 12 秒 · 下一桶生成 4 分 12 秒               │
└─────────────────────────────────────────────────────────────────┘
```

要点：
- 单选组标题直接写「视频桶怎么处理」，**不再出现两个并列 checkbox**；
- 每个选项下方写**收益与该选项的副作用**，选项 2 的警告是 §2.4 那把火；
- 「本轮预计」纯前端推导（用已有 `nextBucketVideo` / `claimedToday` / `bucketWaterMin/Max` / `dailyRemaining`），
  **不新增接口、不新增设置**；数据缺失就显示 `-`，不猜；
- 「前置：有需要补种的土地组，或 22:30 后临期清零窗口」这句必须常驻——它解释了 90% 的「为什么没在领」。

### 5.4 B 组（免视频奖励）重构示意

```
┌─ 免视频奖励（绕过广告直接发请求）─────────────────────────────┐
│ ⚠ 违反平台规则与用户协议，账号可能被风控/封禁，请自行评估      │
│ 入口                          上限     每次     今日        │
│ [✓] 商城礼包·元宝              4/日    +5~8      -          │
│ [✓] 商城礼包·水滴              10/日   —         ⚠ 当前版本没有可领礼包 │
│ [✓] 珍珠                       2/日    +500      -          │
│ [✓] 双倍金币 buff             999/日   4 小时    -          │
│       └─ 花架收款/上架、团队单 49/99 放行 都依赖它（关掉=那两处停摆）│
│ [✓] 水滴补领（12:00 / 18:00）   3/日    +30       -          │
│ [✓] 公会建设                   1/日    +10 元宝  -          │
│ [✓] 升级弹窗分享               3/日    +5 元宝 +5 水滴 +1000 金币 │
└──────────────────────────────────────────────────────────────┘
```

要点：
- 水车的第 3 个开关（`claimWaterwheelVideoReward`）**从这里和水车卡里都消失**，改为 A 组单选组的选项 2/4；
- 「⚠ 当前版本没有可领礼包」= §3.3 ★C 的显式标注；
- 双倍金币的**从属提示**就地展开，不再让用户跨 3 张卡去猜。

### 5.5 C/D/E/F 组要点

**C 订单组**
- 顾客订单「花坊币收益放行」保持 3 个 checkbox，但标题改成「放行哪几档花坊币收益（当前=全放行）」，
  并在末尾显示等价 mask 与「放行 0 档会让整张卡 blocked」的警告；
- 普通居民订单：`自动提交` 为父，`每日完成上限` 缩进为其子；
- 团队订单：`49/99 触发放行` 为父；`元宝续次数放行` 缩进为子；
  `组团经验守卫倍数` 独立一行并显示公式（已有 `团队历史最高 × 倍数 = 预留经验`）；
  放行后若双倍金币不 ready，沿用现有「已放行（仍强制保护）」三态文案，但要在父行就地标出「依赖：双倍金币」。

**D 经验保护（横切）**
- 卡片保持独立，但**在每个受约束的开关旁加小徽标**「受经验保护约束」
  （顾客/居民/丝绸/建材/团队/主线/每日任务/福利宝箱/花笺/莳花/邮件，共 12 处）；
- 卡片顶部一句：「保护线一旦越过，上述所有涨经验动作都会暂停，无经验动作继续；需要点『重新布防』恢复」。

**E 生产与资源**
- 花架：`上架花艺` 为父；`未选择时自动挑一个` 缩进为子并修正文案（默认关闭）；
  父行旁提示「未设置花艺 ⇒ 不上架（≈62784 金币/轮潜力归零）」「收款需要双倍金币」；
- 珍珠：明确写「本卡没有总开关，只有保留量；保留 100 张 ⇒ 实际长期不雇佣」；
- 材料商城：`午夜前主动刷新` 为父，`开始时间`/`元宝上限` 缩进为子，并标注「env 覆盖优先于此处」。

**F 活动与邮件**
- 莳花纪闻 / 花笺集芳：父 + 缩进子（已有依赖禁用，只需补视觉层级）；
- 邮件：`自动领取` 为父，`领取前检查经验保护` 缩进为子并标注「父开关关闭时本项无效」；
- 等级奖励补领：保持 2 项，标题已带「⚠ 待实机验证」，再加「默认关闭」显式标注。

### 5.6 实现约束（不落代码，仅约束）

1. **不新增设置键、不改 `profile-store.mjs`**：单选组只做「选项 → 两个已有布尔」的映射。
2. **不引入框架**：沿用 `queue-dashboard-view.js` 的 `createElement/createControl/createTextLeaf` 与
   `.queue-switch` 样式；新增的只有 3 个 class（`.queue-switch-tree` 缩进 / `.queue-radio-group` 单选组 / `.queue-switch-warning` 警告徽标）。
3. **复合控件需要一张新映射表**：现有 `PROFILE_SETTINGS_CONTROL_IDS` 是 1 键 ↔ 1 控件，
   单选组是「1 控件 ↔ 2 键」，建议新增 `PROFILE_SETTINGS_COMPOSITE_CONTROLS` 并让
   `applyProfileSettingsControlStates`（app.js:2336-2369)按「任一键不可改则整组禁用」处理。
4. **「本轮预计」只做加法**：用已在 view 里的字段推导，缺数据一律显示 `-`；不新增后端接口、不写估算公式到 UI 之外。
5. **文案改动会红 3 个测试文件**（见 §6），必须同一提交内同步断言，不允许「先改 UI 后修测试」。

---

## 6. 受影响的文件与测试（供 Frozen 后排期）

| 文件 | 改动性质 | 说明 |
|---|---|---|
| `work/system/public/queue-dashboard-view.js` | 结构 | 水车卡改单选组、其余卡片加缩进/徽标；新增 `.queue-radio-group` 构建函数 |
| `work/system/public/app.js` | 逻辑 + 文案 | 复合控件映射、change 事件、`buildWaterwheelQueueView` 增加单选态与「本轮预计」字段、修 §4.2 的注释 |
| `work/system/public/styles.css` | 样式 | 3 个新 class（约 40 行，紧邻 `.waterwheel-video-bucket-skip-switch` 现址 1252 行） |
| `work/system/public/profile-settings-transaction-state.js` | 注释 | §4.2 d 的 4 处错误默认值注释 |
| `work/system/profile-store.mjs` | 注释 | §4.2 e/f 的自相矛盾注释（**不改任何逻辑**） |
| `work/system-queue-dashboard-view.test.mjs` | 断言 | 244/253/278/383/449/495/501/1037 行涉及水车开关与文案 |
| `work/system-public-app.test.mjs` | 断言 | 20/185/268/279 行 |
| `work/system-ui-copy.test.mjs` | 断言 | 文案表 |
| `work/waterwheel-state.test.mjs` | 断言 | 345 行（受 §2.5 forceReceive 语义影响，若 UI 要展示它需补断言） |

**建议先抽一个纯函数模块**（如 `work/system/public/switch-chain-model.js`）承载
「settings → 分组视图」「settings → 本轮预计」「settings → 冲突/未接线标注」，
再用 `node --test` 单独测它，避免把 31 个开关的关系网写进已 1136 行的 DOM 模块
（违反 AGENTS.md §7 单文件 300 行建议）。

---

## 7. 验收摘要（详见 acceptance.md）

- **自动**：新增 `work/system-switch-chain-model.test.mjs`（映射/预计/标注三类纯函数）；
  `node --test` 现有 4 个被影响测试全部通过；`node --check` 所有改动的 .js。
- **人工**：
  1. 水车卡只有 1 个单选组 + 1 个父开关，切换 4 个选项时「本轮预计」数字随之变化且**一次只弹 1 个 toast**；
  2. 父开关关闭时子项禁用（现有 3 组行为不回退）；
  3. 商城水滴礼包入口显示「⚠ 当前版本没有可领礼包」；
  4. 双倍金币行下方能看到「花架 / 团队单 49/99 依赖它」；
  5. 12 处「受经验保护约束」徽标可见；
  6. 页面无控制台报错，刷新后单选状态与账号设置一致。

---

## 8. 风险与非目标

| 风险 | 说明 | 缓解 |
|---|---|---|
| 单选组写两个键可能部分失败 | 两次键一起提交仍可能一方成功一方失败 | 走同一 `updateProfileSettings` patch；失败时重新读服务端设置并回显（现有事务层已支持 conflict/reconcile） |
| 「本轮预计」是估算 | 3–7 是配置区间，6 桶/日是按 `$bucketAdvRate` 推算 | 文案统一用「约 / ≈」，并在气泡里注明「按配置区间估算」 |
| 文案改动范围大 | 3 个测试文件锁死文案 | 同一提交内同步断言；先改模型层再改 DOM |
| 可能被误读为「鼓励开启绕过广告的入口」 | 7 个 share 入口有风控风险 | B 组保留现有风险声明，且**不改变任何默认值** |
| 非目标：不解决「策略该不该这么选」 | 本 spec 只呈现连锁，不改业务结论 | 策略调整需另开 spec（参考 2026-12-08-default-skip-audit） |
