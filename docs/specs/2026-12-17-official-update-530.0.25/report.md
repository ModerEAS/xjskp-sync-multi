# 每日游戏版本兼容性巡检记录（2026-12-17）

- 触发：定时任务（每日 01:10）
- 工作目录：`C:\Users\user\Apps\xjskp-sync-multi-next`
- 查询账号：9905（只读版本查询；实机只跑 1 次 once，未起 loop）
- 一句话：官方从 **530.0.16 升到 530.0.25**。这个版本就是 12-15 下午出现过、晚上又被换下的 **530.0.22 那条线重新发布**——游戏逻辑与 530.0.22 相同，广告 SDK 从 4.8.9 升到 4.8.10，数据也仍是 99ca4。相对 530.0.16 只新增 1 个接口 `gs.usr.createShareVideoOrder`（视频分享新版，先下广告订单、再播视频、凭广告凭证分享）和 5 个数据结构；四项真实包审计全部通过。**9905 实机 once 证明旧的直接分享请求服务端仍然接受**（珍珠视频、双倍金币、礼包元宝都成功），现有自动化不改代码也能用。本地基线、发布指针、界面版本状态已刷新到 530.0.25 / 数据 99ca4。

## 1. 今天的官方版本与包

01:10（北京时间）连续查 3 次，都是 530.0.25，包地址 `QdWqS4_MXno…`，包发布时间 **12-16 22:54:20**（GMT 14:54:20）。

| 项 | 530.0.16（旧基线） | 530.0.25（本次） |
| --- | --- | --- |
| appVersion | 530.0.16 | **530.0.25** |
| 包大小 / sha256 | 3,138,419 字节 / `ef634c8c…7da859` | 3,137,661 字节 / `827db892…8b9634` |
| game.js 大小 / sha256 | 11,872,507 字节 / `153a98a0…6d8b7` | 11,871,101 字节 / `5d06f993…4b784d` |
| 资源版本 token | `12fcf` | **`6d857`** |
| 数据版本 / 字节 / sha256 | `899f0` / 8,586,336 / `099e5f53…a07ed5` | **`99ca4`** / 8,584,723 / `bedb223f…3acdc1` |
| 配置表数 | 363 | 363 |

注意：530.0.25 的资源 token（`6d857`）和数据（`99ca4`）与 12-15 出现过的 530.0.22 **完全相同**（数据文件 sha256 一致）。

## 2. 530.0.25 与 530.0.22 的关系（为什么说它是同一条线重发）

- 接口集合完全一致：两者都是 783 个接口、1,567 个数据结构，**0 增 0 删 0 改**。
- 结构定义 0 条变化（逐条比对 `mo.DS.setSingle` 全部 schema，一条不差）。
- 方法级对比：游戏业务方法一个没改；只多了 6 个 SDK 本地存储方法（`initLocalStorege`、`setItem`、`key`、`_syncToNativeStorage`、`_saveToNativeStorage`、`_onNativeStorageSaved`），另 4 个方法（`init/clear/removeItem/getItem`）内部实现变化，都属于第三方 SDK 类。
- 字符串差异集中在 `myxyx_sdk_v4.8.9.js` → `myxyx_sdk_v4.8.10.js`、`modosdk-adapter-hmzfbxyx.min.js`、若干资源 hash 和版本号（`530.0.22`→`530.0.25`）。
- 数据文件与 530.0.22 逐字节相同（`99ca4`）。

结论：**530.0.25 = 530.0.22 的游戏逻辑 + 广告 SDK 升级到 4.8.10**。结合 12-15 的观察（530.0.22 下午出现、晚上被 530.0.16 换下），可以判断 530.0.22 当时是因为广告链路问题被撤回，修好 SDK 后以 530.0.25 重新发布；官方没有公告，这部分属于根据包内容做的推断。

## 3. 530.0.16 → 530.0.25 的差异与审计结论

### 3.1 代码面

| 项 | 530.0.16 | 530.0.25 | 变化 |
| --- | --- | --- | --- |
| 接口去重数 | 782 | 783 | **+1，0 删除**：`gs.usr.createShareVideoOrder` |
| 接口出现次数变化 | — | — | 仅 `gs.usr.heartTick` 出现次数 4→5 |
| 数据结构数 | 1,562 | 1,567 | **+5，0 删除** |
| 既有结构的新增字段 | — | — | `G.IShareExt` 追加 `shareOrderId/ms/shareId/cipher/adRewardCipher`；`G.IOther` 追加 `shareVideoOrderCipher`（字段号 100） |

新增的 5 个结构：

```text
G.GS.usrIface.IArg_createShareVideoOrder = { ext: IShareExt }
G.IShareVideoOrder          = { shareId, ms, batchId, id }
G.IShareVideoRwdEvent       = { uid, msId, status, ext, msg, cTime, uTime }
G.IAdRewardOrderData        = { shareOrderId, shareId, ms, batchId, id }
G.IAdRewardInfo             = { orderData: IAdRewardOrderData, isReward }
```

审计结果：

| 审计 | 结果 |
| --- | --- |
| 契约审计（对 530.0.25 真实包） | **true，0 条原因** |
| 代码兼容审计（530.0.16 → 530.0.25） | **compatible，0 条原因**；动态拼接接口 `gs.actYzCall.dailyRecv` 按 composed 证据通过（12-16 的修复在真实升级里生效） |
| 代码兼容审计（530.0.25 自比） | compatible，0 条原因 |
| 数据审计（899f0 → 99ca4） | **compatible，0 条原因**；17/17 加载器通过，809 个花名 |
| 数据审计（99ca4 自比） | compatible |
| `work` 基线包与官方 530.0.25 game.js 逐字节比对 | 一致（sha256 `5d06f993…`） |

### 3.2 配置面（899f0 → 99ca4，只有 5 张表不同）

| 表 | 变化 | 影响 |
| --- | --- | --- |
| `c_flower` | 731 行，10 行去掉 `isBlockPic`（屏蔽图标记） | 不改数值，不用在自动化里 |
| `c_flowerArt` | 1,724 行，28 行去掉 `isBlockPic` | 同上 |
| `c_flowerVase` | 130 行，2 行去掉 `isBlockPic` | 同上 |
| `c_rchg` | 143→138 行（少 5 行），1 行改内容：720 号「抖音9.9元礼包」→「抖音28.5元礼包」，价格 9.9→28.5，vip 99→300 等 | 充值档位，与自动化无关 |
| `c_rchg_dy_shop` | 59→52 行（少 7 行），1 行改内容：1005 号「9.9元代钞」→「月卡」 | 同上 |

**没有变化的表**：`c_share`（仍是 100 行，原有 1–88 行一行未改）、`c_act`（162 行）、`c_open`（536 行）、`c_item`、`c_shop_giftbag`、`c_orderRwd`、`c_orderFlower`、`c_orderCustomerNpc`、`c_benefitBox`、`c_task_dly`、`c_waterwheel`、`c_sign`、`c_task_main` 全部与 530.0.16 相同。也就是说：**这次没有新增活动、没有新表、没有新奖励行**。

## 4. 新功能与活动评估

### 4.1 视频分享新版（`gs.usr.createShareVideoOrder`）——唯一新增接口

**接口与流程**（530.0.25 game.js，`G.UT.share`）：

```text
1) 支付宝账号（isZfb）或开关 sys_shareVideoOrder 打开时，视频类分享走新流程：
   gs.usr.createShareVideoOrder { ext: { opType, id?, batchId?, shareId, ... } }
   ← 返回 $other.shareVideoOrderCipher；客户端把值写进 ext.cipher
2) 通过广告 SDK 播视频（loadVideo → playVideo），拿到 rewardInfo
   → ext.adRewardCipher = rewardInfo
3) 最后调 gs.usr.share { shareId, ext: { ...原参数, shareId, cipher, adRewardCipher, token? } }
```

- **接口**：`gs.usr.createShareVideoOrder`（入参 `{ext: IShareExt}`，出参 `$other.shareVideoOrderCipher`）；`G.IShareExt` 追加 `shareOrderId/ms/shareId/cipher/adRewardCipher`；`G.IOther` 追加 `shareVideoOrderCipher`。
- **适用入口与奖励**（`c_share` 未变）：9 水车视频（水滴×30，上限 6/天）、10 珍珠视频（珍珠×500，2/天）、11 双倍金币（buff，999/天）、13 水滴补领（3/天）、14 公会建设（1/天）、8 礼包元宝（26 元宝，礼包表日 4 次）、15 礼包水滴、4 升级分享（水滴5+元宝5+金币1000，50/天）、6 花艺首分享（同奖励，999/天）；另有 100 冬序铃音看视频（铃铛抽奖道具×1 + 水滴×10，1/天，活动专属）。
- **次数/冷却**：`c_share` 的 limit 全部未变；控制台侧的 60 秒最小间隔、按日额度门控、失败冷却（当天/10 分钟）都不受影响。
- **可实现性**：新流程里的 `adRewardCipher` 来自真实广告播放回调，自动化无法也不应伪造。**但 9905 实机 once 表明：服务端目前仍接受旧的直接分享请求**（详见第 6 节：10、11、8 成功，9/13/14 是账号条件类业务拒绝，没有任何「广告凭证无效/缺少 cipher」类报错）。
- **结论**：**当前不需要改代码**；现有看视频/分享入口照旧工作。若日后服务端开始强制广告凭证，旧请求会被拒，此时这批入口属于「不可协议化」，只能停发/降级，不能伪造凭证。
- **工作量**：只加失败监控/长冷却 = 小；若要完整适配新流程 = 中～大，且关键凭证不可伪造。

### 4.2 广告 SDK 升级（4.8.9 → 4.8.10）与 modosdk 适配层

- 改动集中在广告 SDK：支付宝广告拉起/回调、超时处理、本地存储同步等；游戏业务逻辑未动。
- 对自动化：没有新接口、没有参数变化 → **无需适配**。

### 4.3 内容与充值类变化

- `c_flower/c_flowerArt/c_flowerVase` 去掉 `isBlockPic`（审核屏蔽标记清零，和 12-09 那次同类）：自动化代码不读这个字段，数值也不受影响 → **兼容**。
- `c_rchg/c_rchg_dy_shop` 删掉/调整抖音充值档位：付费内容，自动化不做 → **不涉及**。

### 4.4 530.0.16 已带入的活动（本次数据未变，沿用 12-15 结论）

- 巧理花庭（5605，6 个接口，开关关闭，需真玩收纳小游戏）→ 不做；蝴蝶兰联动（5112，抽奖，首抽免费仍是候选，需实机确认资格）；小动物百戏台（`zoo_stage`，需玩二合/梳丝）→ 不做；冬序铃歌/铃雪嘉年/绛雪铃音/新岁祈愿/雪橇寄礼/欢颂圣诞返场 等 → 抽奖不做；越南设计师三活动 → 开关关闭；花之舞联动 → SDK 跨游戏，不做；`orderPalace.refresh` → 兼容。
- 本次没有任何新增活动、新表或新奖励来源，**没有新的纯领取机会**。

## 5. 界面版本状态与发布指针（已刷新）

控制台这次**本来就在运行**（用户 12-16 20:21 启动，pid 19100，`--open`，带 03:00/15:00 自动检查），本次**没有重启、没有停止**，直接用它的接口完成检查和同步：

```text
检查前：local 530.0.16 = remote 530.0.16；数据 899f0 / latest
POST /api/system/game-version/check  → 200：remote 530.0.25，comparison = newer
POST /api/system/game-data/sync     → 200：compatible / latest，codeUpdated = true，loaderCount 17
  previous 899f0 / 530.0.16 → active 99ca4 / 530.0.25
  新发布指针：530.0.25-5d06f9931107--99ca4
  数据报告：runtime/game-data/candidates/mxqebwao-b2b61fbf-9856-4b3f-abd6-ad66e2326a57/compatibility-report.json
```

> 顺序说明：第一次检查是在同步**之前**做的（当时本地还是 530.0.16，所以返回 `newer`，`runtime/status/game-version-status.json` 也记成 local 530.0.16 / remote 530.0.25）。同步把本地升到 530.0.25 后，又调了一次检查（`lastSuccessfulCheckAt = 2026-12-16T17:28:28.457Z`），接口和状态文件才都变成 `same`。以后手动刷新时建议顺序：**先同步、再检查**（或者同步后再补一次检查）。

刷新后界面状态：

```json
{
  "localVersion": "530.0.25",
  "remoteVersion": "530.0.25",
  "comparison": "same",
  "lastSuccessfulCheckAt": "2026-12-16T17:28:28.457Z",
  "lastError": null,
  "code": { "comparison": "same", "analyzedVersion": "530.0.25", "reviewStatus": "current" },
  "data": {
    "activeVersion": "99ca4",
    "activeSourceCodeVersion": "530.0.25",
    "candidateVersion": "99ca4",
    "compatibilityStatus": "compatible",
    "syncStatus": "latest",
    "lastError": null
  }
}
```

## 6. 9905 实机验证（1 次 once）

- 方式：使用正在运行的控制台，`POST /api/profiles/2088000000000001/once`；**没有起 loop、没有改任何开关**；主号全程未碰。
- 结果：01:19:07 启动 → 01:19:31 结束（24.6 秒；等服务空闲共 29.8 秒），日志 `runtime/logs/2088000000000001/auto-plant-20261217-011907.log`（1,887 行、83 种步骤、1 个 cycle）；`cycleErrorCount = 1`（`gs.fml.enter` code 109「未加入公会」，账号条件）；**无 90000 / 会话过期 / 重连**。
- 视频/分享入口实测（全部是旧的直接请求 `gs.usr.share { shareId, ext }`，**没有带 `cipher`/`adRewardCipher`**）：

| 入口 | shareId | 结果 | 服务端返回 |
| --- | ---: | --- | --- |
| 珍珠视频（500 珍珠） | 10 | ✅ **成功** | `responseKeys: $usrTot, taskTot, shareTot` |
| 双倍金币 buff | 11 | ✅ **成功** | `responseKeys: taskTot, shareTot, videoDouble` |
| 礼包元宝（26 元宝） | 8 | ✅ **成功** | `freeGiftbagClaim ok:true` |
| 水车视频（水滴×30） | 9 | ❌ 业务拒绝 | `freeWater_tips1` 水滴已领取 → 冷却到零点 |
| 水滴补领 | 13 | ❌ 业务拒绝 | `freeWater_tips2` 不可补领尚未达到领取时间（id=0/1 两次）→ 冷却到零点 |
| 公会视频建设 | 14 | ❌ 业务拒绝 | `$fml_notJoined` 您还未加入任何公会 → 冷却到零点 |
| 升级分享 / 花艺首分享 | 4 / 6 | 跳过 | 等级未变（12 级）/ 无可领候选 |

- 关键结论：**没有出现任何与 `cipher`、广告订单或 `adRewardCipher` 有关的报错**；服务端对支付宝账号旧的直接分享请求仍然放行。
- 其它：为紫打call 每日领取成功（batchId 122，`dayKey=2026-12-17`，说明昨天的功能在新版服务端正常）；邮件 4 条返回 `$mail_hasPicked`「邮件附件已领取」（本地账本与服务器不同步导致的既有现象，10 分钟冷却，不是版本问题）；材料商店 `code 308` 为账号条件。
- 状态恢复：两个账号仍是 `desiredState=stopped / recoveryStatus=stopped / mode=loop / lastReason=user-stopped`；`runtime/settings` 两个文件 sha256 与起跑前一致（9905 与主号均未变）；无运行中任务；控制台保持运行（未干预）。

## 7. 测试与门禁

| 项目 | 结果 |
| --- | --- |
| `tools/check-all.mjs`（语法 + 类型） | 语法 **663 个文件通过**；类型门禁致命 **0** 处 / 基线 0 |
| 兼容性门禁 7 个测试文件 | **45 / 45 通过** |
| 版本链路 14 个测试文件 | **88 / 88 通过** |
| 业务回归 5 个测试文件（订单状态、订单文档、系统服务、看视频奖励、绿色打包） | **61 / 61 通过** |
| 同步发布相关 4 个测试文件（数据同步服务/锁、数据候选、发布候选） | **25 / 25 通过** |
| 真实包审计 | 契约 true；代码 530.0.16→530.0.25 compatible；自比 compatible；数据 compatible（17 加载器、809 花名） |

## 8. 本次改动的文件

**没有改业务代码和测试**（现有接口全部兼容、旧分享请求服务端仍接受）。只升级了本地基线：

- `work/game-pkg-latest/*`（Manifest → 530.0.25、`tar/game.js`、`tar/modules.json`、CERT/SIGN、`2021004163668677.tar`）
- `work/game-pkg-2021004163668677-latest.bin`
- `work/latest-game-info.json`（appVersion 530.0.25、pkgUrl 换成当前官方）
- `work/g-data.99ca4.text`（新增）
- `work/resources-config-6d857.json`（新增）
- `docs/specs/2026-12-17-official-update-530.0.25/report.md`（本文件）

历史基线文件（`g-data.899f0.text`、`resources-config-12fcf.json` 等）保留不动。

## 9. 没做的事与理由

| 项 | 理由 |
| --- | --- |
| 改写分享代码去走 `createShareVideoOrder` | 实测服务端仍接受旧请求，改过去反而拿不到 `adRewardCipher`（必须真实看广告）；不伪造广告凭证 |
| 新活动接入 / 蝴蝶兰首抽免费 | 本次没有新增活动，数据未变；首抽免费仍需要实机确认在架与资格，且奖励很小，沿用候选结论 |
| 重启控制台 | 控制台已由用户启动并带自动检查；本次检查、同步、once 都直接走它，无需重启 |
| 处理 4 条 `$mail_hasPicked` 邮件失败 | 属于本地邮件账本与服务器已领状态不同步的既有问题，不在版本兼容范围，已记入日志与下方风险 |

## 10. 风险与遗留

- **服务端以后可能强制广告凭证**：新流程已写进 530.0.25 客户端；如果服务端后面要求视频分享必须带 `cipher/adRewardCipher`，现有 8/9/10/11/13/14/15 等看视频入口会被拒。自动化目前对这类失败按「未知错误 10 分钟冷却」处理，不会无限重试，但会反复试；建议出现此类报错时立刻把对应入口改成长冷却或停发，绝不伪造广告凭证。
- **版本可能再次来回切**：12-15 出现过 530.0.22 → 530.0.16 → 12-16 530.0.25；若官方再回退或再改，按同样流程重新审计即可，基线会随之调整。
- **`isBlockPic` 去掉的含义**未确认（推测审核屏蔽标记清零），不影响数值自动化；若以后有功能依赖该标记需复核。
- 邮件 4 条 `$mail_hasPicked` 与本地账本不一致的既有问题建议另开小任务核对（可能因为旧日志/旧状态文件里记录了未领取但服务器已领）。
- 本地有 13 个此前已提交未推送的提交（其他维护线 12-16 的工作），本次推送会一并推到远端。
- 远端 GitHub 连接时好时坏，推送后若 `ls-remote` 复核失败会如实说明。

## 11. 复核证据在哪

- `runtime/tmp/official-530.0.25/`：抓包脚本、`extract/`、`data/g-data.99ca4.text`、`out-table-diff.json`、`once-baseline.json`、`analyze.mjs`、`audit-self.mjs`、`share-context.mjs`、`diff-methods.mjs`
- `runtime/tmp/official-530.0.16/`、`runtime/tmp/official-530.0.22/`：旧基线与 530.0.22 对照包
- `runtime/logs/2088000000000001/auto-plant-20261217-011907.log`：9905 本次 once 日志
- `runtime/game-data/candidates/mxqebwao-b2b61fbf-9856-4b3f-abd6-ad66e2326a57/compatibility-report.json`：本次同步生成的兼容报告
- `runtime/status/game-release-active.json`、`runtime/status/game-version-status.json`、`runtime/status/game-data-status.json`：发布指针与界面状态
