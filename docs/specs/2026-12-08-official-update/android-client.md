# 安卓/移动端分支分析 + 「用安卓端做效果检测」可行方案

- 分析对象：支付宝小游戏《我的花园世界》客户端包
- 分析代理：android-client-analysis（只读侦察，未修改任何 `work/` 源码、未做 git 操作、未重启 43722 控制台）
- 平台分支与「领奖协议」相关结论**与本次版本升级无关**：522.0.8 → 522.0.14 中所有平台/广告/分享/登录块**逐字节一致**（见 §2.3）
- 兄弟文档：接口/代码 diff 见 `code-diff.md`，配置表 diff 见 `config-diff.md`；本文只覆盖安卓/移动端分支与检测方案，不重复它们的结论

---

## 0. 摘要（结论先行）

1. **支付宝渠道不存在"独立的安卓构建"**。`work/game-pkg-latest` 与 `runtime/tmp/official-522.0.14/extract` 都是同一个支付宝包（appid `2021004163668677`，`modosdk-adapter-hmzfbxyx` + `assets/zfb`）。PC 与安卓跑的是**同一份 game.js**，差异只来自运行时 `my.*` API 的返回值（`platform`、`pcPlatform`、`getOption`、基础库版本）。
2. **领奖协议 PC 与安卓完全等价**：都是 `gs.usr.share { shareId, ext }`。客户端里唯一可能出现的差异字段是 `ext.token`，但**支付宝适配器的 `playVideo` 成功回调被写死为单参数 `r(null)`**，永远不返回 token ⇒ 安卓和 PC 都拿不到 token ⇒ 两边发出去的请求体一致。
3. **PC 端"免广告直领"不是特例，而是同一段代码的必然结果**：PC 上 `has("share")` 因 `pcPlatform` 被关掉 ⇒ `isCanShare()` = false ⇒ `i.share()` 强制走视频分支 ⇒ `loadVideo`（支付宝是空实现直接成功）⇒ `playVideo` ⇒ 即刻回调 `r(null)`（无 token、无完播凭证）⇒ 立刻发 `gs.usr.share`。安卓走的是同一条流水线，只是中间真的播了广告、分享分支可能可用。
4. **服务端配置层面没有"平台"维度**：开放条件（`c_open` 的 cnd）只注册了 10 种（`lvl/vip/mainTask/monthCard/charm/cultivatedNum/fashionCoinNum/fashionUnitCount/flowershowLand/achPointHist`），**没有一种与平台/OS 相关**。所有平台差异都是客户端硬编码的 `isZfbPc()` / `"Browser"==` 判断，且这些判断**只关 UI 入口（分享面板/游戏圈/加桌面/客服/签到/复访/充值广告位），没有一处关掉 `gs.usr.share`**。
5. **安卓端可以用来验证 `gs.usr.share` 的 videoRwd 到账，但它不是最省事的方案**：最省事的是 PC 侧自证（`gs.usr.lazySync` + 增量 sync 读 `usr.dmd`/`usr.bag`，**零顶号**）。安卓只适合作为"独立第二观测点"做一次性人工核对，且**必须独占账号**——同账号任何第二处登录都会 `usr_kick` 顶掉第一处，且**切后台不算下线**（代码证据见 §5.3 R3）。

---

## 1. 版本与取证方式（可复核）

### 1.1 两个被分析的包

| 用途 | 路径 | appVersion | game.js 大小 |
| --- | --- | --- | --- |
| 基线（本地已解码） | `work/game-pkg-latest/tar/game.js` | **522.0.8** | 11,600,437 |
| 新版（交叉验证） | `runtime/tmp/official-522.0.14/extract/tar/game.js` | **522.0.14** | 11,605,242 |

两包 `Manifest.xml` 的 `uid` 均为 `2021004163668677`（支付宝小游戏 appid），`modules.json` 指向同一套 `modosdk-adapter-hmzfbxyx.min.js` / `assets/zfb`。

### 1.2 game.js 是 60 个模块扁平拼接，定位要用「行号 @绝对偏移」

`game.js` 只有 184 行（每个模块一行），因此本项目既有约定是 `行号 @绝对字符偏移`（见 `docs/specs/2026-12-07-video-browser-bridge/progress.md`）。本文额外给出**子模块名 + 模块内偏移**，便于在子模块视角下复核：

| 子模块（define 名） | 在扁平 game.js 中的行 | 绝对偏移区间 | 522.0.8 内相关逻辑 |
| --- | --- | --- | --- |
| `common/game.js` | L111 | 371087..6768059 | 游戏层分享/视频入口 `UT.share`、token 附加、错误码提示 |
| `modosdk-adapter-hmzfbxyx.min.js` | L134 | 6981315..7028301 | **支付宝渠道能力开关 `registerHas/register`（share/playVideo/支付/复访/加桌面/crossGuide）** |
| `myxyx_sdk_v4.8.js` | L137 | 7028367..7036565 | **`yxtClient`：`my.createRewardedAd`、`createVideoAd`、支付平台白名单** |
| `src/assets/scripts/game.js` | L146 | 7078264..9060797 | **平台工具 `UT.isZfb/isZfbPc`、登录 payload、`usr_kick`、`ShareMgr.netShare`、`usr` 数据模型** |
| `src/cocos-js/cc.0a9f4.js` | L158 | 9446965..11142766 | **`platform` → `cc.sys.os` → `isMobile` 映射** |

### 1.3 复现脚本（只读）

已保存：`runtime/tmp/android-client-analysis/probe-platform-branches.mjs`

```
bin\node\node.exe runtime/tmp/android-client-analysis/probe-platform-branches.mjs
```

只读两个 `game.js`，输出 36 个锚点的「行号 @绝对偏移 + 所属子模块 + 522.0.14 对应偏移」以及 16 个关键块的 sha1 比对。
本次实际执行结果（exit 0）：36 个锚点全部命中，新旧两版偏移一一对应；16 个块全部 `字节一致`。

---

## 2. 平台判定分支（证据表）

### 2.1 平台判定的三层机制

| 层 | 变量 / 函数 | 取值来源 | 代码位置（522.0.8 / 522.0.14） |
| --- | --- | --- | --- |
| 渠道层 | `mo.SYS.mgPlatform` = `"ALIPAY_MINI_GAME"` → `UT.isZfb()` | cocos 适配器常量（`aW=aH.ALIPAY_MINI_GAME`，可被 `globalThis.__ccPlatform__` 覆盖） | `src/assets/scripts/game.js` L146 @8287085 / @8291012 |
| 客户端层 | `my.getSystemInfoSync().platform`（`Android` / `iOS` / `Harmony` / **`Browser`**） | 支付宝客户端运行时 | `UT.isZfbPc()` `src/assets/scripts/game.js` L146 @8287203 / @8291130；另有 **10 处 `"Browser"==` + 1 处 `"Browser"!=`（共 11 处）内联判断** |
| 设备层 | `cc.sys.os` = `mo.SYS.os`；`mo.SYS.isMobile` | 由 `platform` 映射 | `src/cocos-js/cc.0a9f4.js` L158 @9598660 / @9603464 |

**PC 判定的唯一权威标记是 `platform == "Browser"`**：

```js
r.isZfbPc = function () {
  var r = !1;
  if (e.UT.isZfb()) {
    var n = window.CCB && window.CCB.MG;
    n && n.getSystemInfoSync && "Browser" == n.getSystemInfoSync().platform && (r = !0);
  }
  return r;
};
```
（`src/assets/scripts/game.js` L146 @8287203，522.0.14 @8291130，字节一致）

### 2.2 与「广告 / 分享 / 登录」直接相关的分支（全部平台分支清单）

按"是否影响领奖协议"分三组。

#### A 组：会改变"领取路径形态"，但**不改变最终 RPC**

| # | 分支 | 位置（522.0.8 @ / 522.0.14 @） | 判定代码 | PC 行为 | 安卓行为 |
| --- | --- | --- | --- | --- | --- |
| A1 | `has("share")` 被 `pcPlatform` 关闭 | `modosdk-adapter` L134 @6990080 / @6993901 | `let{pcPlatform:o}=...; return !(!(r&&n&&s)||o)` | share 能力=false ⇒ `UT.isCanShare()`=false ⇒ `i.share()` 里 `m=0` 触发 `f=1`（强制视频分支） | 满足基础库版本 + `getOption("share")` 时 share 可用 ⇒ 可走 `my.showSharePanel` 真分享 |
| A2 | `has("playVideo")` 版本门（**与平台无关**） | `modosdk-adapter` L134 @6992115 / @6995936 | `version>=10.3.76 && getOption("video")` | 只看基础库版本与 `userParams.video` | 同判据（同一服务端开关） |
| A3 | `i.share` 分支选择 | `common/game.js` L111 @799907 / @801346 | `f=h.hasVideo; m=isCanShare(o); (shareChangeVideo\|\|harmony)&&(m=0); f\|\|!h.shareVideoConv\|\|m\|\|(f=1,n.opType??=1)` | 走视频分支 | 取决于 `c_share[shareId].hasVideo/shareVideoConv` 与 share 可用性 |
| A4 | 广告卡用户直领 | `common/game.js` L111 @800199 / @801638 | `if(UT.isAdCard()) return _(...) // 直接 netShare`；`checkBuyAdCard()` | 与平台无关（`isAdCard()=rchgCardMgr.isValid(6)`） | 同 |
| A5 | 伊克151 渠道白名单跳 `loadVideo` | `common/game.js` L111 @800297 / @801736 | `isWx\|\|isOPPOMiniGame\|\|isVivoMg\|\|isMt\|\|isJd\|\|isTap ? 直接 playVideo : loadVideo→playVideo` | 支付宝不在名单 ⇒ 走 `loadVideo`；支付宝 `loadVideo` 是**空实现直接成功**（`t.register("loadVideo",{default:(e,t,o)=>{o()}})`） | 同一条路 |
| A6 | `sdkId==99999` 时任何结果都算成功 | `common/game.js` L111 @800200 附近 | `var y=99999==e.sdkInitData.sdkId; ... if(!s\|\|y)` | 审核/测试 sdkId，非平台分支 | 同 |
| A7 | `playVideo` 适配器：**成功回调单参数** | `modosdk-adapter` L134 @6992779 / **@6996600** | `yxtClient.createVideoAd(t=>{ "0"===t.errorCode ? r(null) : r({code:9007,msg:t.errorMessage}) })` | `rsp`=undefined ⇒ 无 token | 同（**关键：安卓也没有 token**） |
| A8 | token 附加（对其他渠道的遗留分支） | `common/game.js` L111 @802015 / **@803454** | `c&&c.token&&(n||(n={}),n.token=c.token)` | 永不触发（因 A7） | 永不触发（因 A7） |
| A9 | 最终 RPC | `src/assets/scripts/game.js` L146 **@8176716** / @8180643（`gs.usr.share` 字符串在 @8176728） | `netShare(e,r,n,o,a){request2("gs.usr.share",{shareId:e,ext:r},n,o,a)}`；`netAfterShare` 同理（@8176812 / @8180739） | 同一 RPC | 同一 RPC |

#### B 组：只关「UI 入口 / 能力按钮」，不影响任何 `gs.` 请求体

| # | 分支 | 位置（522.0.8 / 522.0.14） | 判定 | PC 表现 |
| --- | --- | --- | --- | --- |
| B1 | 充值面板广告位 | `common/game.js` L111 @952506 / @954194 | `d=isZfb()&&"Browser"==platform; _canPlayAd:!d` | 不能"看广告换奖励" |
| B2 | 签到 type3 | `common/game.js` L111 @597418 | `isZfb()&&"Browser"==platform` ⇒ `_isOpen=false` | 该签到类型关闭 |
| B3 | 七日签到弹窗 | `common/game.js` L111 @1746859 | 同上 | 不弹 |
| B4 | 游戏圈 gameClub | `common/game.js` L111 @838686 / @1775581 | `"Browser"!=platform && isEnabled("gameClub")` | 隐藏入口 |
| B5 | 渠道任务 `_refreshZfbTask` | `common/game.js` L111 @4125155 | `_needChnTask:!i`（i=PC） | 不需要"PC登录"渠道任务 |
| B6 | 复访面板状态 | `common/game.js` L111 @4861737 / @4863844 | PC 强制 `_state=1`、不打点 | 视为未完成 |
| B7 | `isZfbPc()` 调用点（9 处） | `common/game.js` L111 @553271 / @553750 / @843203 / @844374 / @1771100 / @1828386 / @2238418 / @2334587 / @4585197 / @4585767 | `isZfb()&&!isZfbPc()` 等 | 签到、加桌面、加群、客服（弹 3512）、主界面图标全部不可用 |
| B8 | 支付平台白名单 | `myxyx_sdk` L137 @7030864 / @7034685 | `"Android"==e.platform\|\|"Harmony"==e.platform\|\|"Browser"==e.platform` 才用 `my.requestGamePayment` | PC 走 `requestGamePayment`（不是 token 通道，与本任务无关） |
| B9 | `canPay` 判定（原代码有 bug） | `modosdk-adapter` L134 @6993372 | `"android"==p&&"harmony"==p\|\|(n.can=!0)` → 恒为 true | 形同虚设 |
| B10 | `crossGuideJump`（**522.0.14 新增功能**） | `modosdk-adapter` L134 @7002955 / @7006776 | `l=!!getSystemInfo().pcPlatform` ⇒ PC 直接跳过 | PC 不弹跨游戏引导 |
| B11 | `has("addHomePage")` / `has("revisit")` | `modosdk-adapter` L134 @6993586 / @6997264 | 版本门 + `!pcPlatform` | PC 关闭 |
| B12 | 支付失败 909007 引导广告卡 | `common/game.js` L111 @802679 / @804118 | PC 弹 `AdCardCheckDlg`，安卓弹 2107 | 仅提示差异 |

#### C 组：登录协议里的平台字段（**服务端唯一能看到的平台差异**）

`src/assets/scripts/game.js` L146 @8142973 / @8146900：

```js
o.request2(e ? "gs.index.reLogin" : "gs.index.login", {
  aid, gsIdx,
  token: sdk.token, osType: (typeof mo.SYS.osType==="number"?mo.SYS.osType:0),
  isNative: mo.SYS.isNative, deviceId, isSimulator,
  deviceInfo: {
    osType: mo.SYS.os,            // ← "Android" / "iOS" / "WINDOWS" / "UNKNOWN"
    osVersion, brand, model, networkType, sysLanguage,
    screenWidthPx, screenHeightPx,
    deviceType: mo.SYS.isMobile ? "Phone" : "PC",   // ← 平台判定进入登录包
    appVersion
  },
  inviter?, shareExt?, version?
}, ...)
```

**重要推断（标 N1，未实机确认）**：`platform="Browser"` 在 `cc.sys.os` 映射里落到 `default` ⇒ `os=UNKNOWN` ⇒ `isMobile=true`（`isMobile` 的判定包含 `UNKNOWN`，见 L158 @9598954）。也就是说**支付宝 PC 客户端登录时 `deviceType` 很可能仍是 `"Phone"`、`osType` 是 `"UNKNOWN"`**，服务端只能靠 `osType`/`appVersion` 区分真机与 PC。若属实，则"PC 冒称手机"本身已是当前既成事实（自动化现在就是这么跑的），不构成新增风险；但**安卓真机会让 `osType` 从 `UNKNOWN` 变成 `Android`**，是服务端可见的设备变化。

### 2.3 522.0.8 → 522.0.14：平台/广告/分享/登录块**逐字节一致**

用 sha1 对 16 个关键块做字节比对（脚本见 §1.3），结果全部一致：

| 块 | 522.0.8 | 522.0.14 | 结论 |
| --- | --- | --- | --- |
| 支付宝激励广告初始化 + `createVideoAd` | `e5f134eceb4a` | `e5f134eceb4a` | 字节一致 |
| `playVideo` 适配器注册块（`r(null)`） | `320dcf0e7750` | `320dcf0e7750` | 字节一致 |
| `registerHas("share")` + `pcPlatform` 门 | `dfbda214437e` | `dfbda214437e` | 字节一致 |
| `registerHas("playVideo")` 版本门 | `9fef8a95c889` | `9fef8a95c889` | 字节一致 |
| `i.share` 视频/分享分支 | `665a0fe3996f` | `665a0fe3996f` | 字节一致 |
| `w()` playVideo 回调 + token 附加 | `4cd32f1abf72` | `4cd32f1abf72` | 字节一致 |
| 错误码 `C()` | `cc8c73d1a890` | `cc8c73d1a890` | 字节一致 |
| `ShareMgr.netShare/afterShare` | `94f53a5d5b1d` | `94f53a5d5b1d` | 字节一致 |
| `usr_kick` 分发 | `bb9b9162ca07` | `bb9b9162ca07` | 字节一致 |
| `setUserKicked` | `5b1ba4d83bd7` | `5b1ba4d83bd7` | 字节一致 |
| 登录 payload（`_enter` deviceInfo） | `75f59258b662` | `75f59258b662` | 字节一致 |
| `UT isZfb/isZfbPc/isCanShare/isCanAd` | `0eda0d1f91a6` | `0eda0d1f91a6` | 字节一致 |
| cocos 支付宝 os/platform 映射 | `f21d733e4b06` | `f21d733e4b06` | 字节一致 |
| `getOption` 定义 | `f29e6e32f794` | `f29e6e32f794` | 字节一致 |
| `canPay` 平台判定 | `025e2cfb69cb` | `025e2cfb69cb` | 字节一致 |
| 支付平台白名单 | `ba262a1a82a5` | `ba262a1a82a5` | 字节一致 |

⇒ **本次升级不需要为"平台分支"做任何适配**；升级影响面见 `code-diff.md` / `config-diff.md`。

---

## 3. 安卓端广告与领奖路径（逐步拆解）

### 3.1 完整调用链（支付宝渠道，PC 与安卓同一条）

```
业务入口（水车/珍珠/金币/礼包/订单…）
  └─ UT.share(shareId, ext, cbOk, ctx, cbErr)            common/game.js L111 @799907
       ├─ h = mo.D.get("c_share", shareId)               ← 服务端下发的分享配置表
       ├─ f = h.hasVideo                                 ← 该入口是否"视频"型
       ├─ m = UT.isCanShare(shareId)
       │     = sdk.isEnabled("share") && checkShareOpen(id) && !shareOverRwd(id)
       │     └─ sdk.isEnabled("share") 在 PC 上=false（A1：pcPlatform 门）
       ├─ (isOpen("shareChangeVideo") || isHarmonyTtiniGame()) && (m=0)
       ├─ f || !h.shareVideoConv || m || (f=1, ext.opType??=1)   ← PC: m=0 ⇒ 强制 f=1
       │
       ├─ f=1（视频路径）
       │    ├─ UT.isAdCard()      → 直接 netShare（广告卡用户免看）     A4
       │    ├─ UT.checkBuyAdCard()→ 弹购卡引导
       │    ├─ (isWx|OPPO|vivo|Mt|Jd|Tap) ? playVideo() : loadVideo→playVideo()
       │    │                                  └─ 支付宝 loadVideo 是空实现直接成功  A5
       │    └─ w(): sdk.run("playVideo")
       │          → yxtClient.createVideoAd(cb)                       myxyx_sdk L137 @7033896
       │               my.createRewardedAd({adUnitId})                L137 @7033245
       │               onClose(isEnded) → cb({errorCode:"0"})
       │          → "0"===errorCode ? r(null)   ← ★单参数，无 token        A7
       │          → w() 内：c && c.token && (ext.token = c.token)  ← 永不成立  A8
       │          → netShare(shareId, ext)                            A9
       │
       └─ f=0（分享路径，PC 不可达）
            └─ sdk.run("share") → 服务端 isShare 配置 → my.showSharePanel
                 → _handleShareRet（真分享 realShare / 5 秒 / 概率回调）→ netShare
```

### 3.2 `ext` 字段实际构成

| 字段 | 来源 | PC | 安卓 |
| --- | --- | --- | --- |
| `opType` | 调用方传入；`1`=视频、`2`=分享；A3 中若被迫转视频会把 `2` 改成 `1` | 有 | 有 |
| `id` | 调用方传入（礼包 shopId、部分订单 boxId 等） | 有 | 有 |
| `batchId` | 由具体业务塞入（活动/批次） | 有 | 有 |
| `token` | **只可能来自 `sdk.run("playVideo")` 的 rsp** | **永不存在**（A7） | **永不存在**（A7） |
| 其他 | 各业务自定义（`antMovingData` 等） | 视业务 | 视业务 |

> `ext` 是**整体透传**给 `gs.usr.share` 的（`netShare(shareId, ext)` → `{shareId, ext}`），客户端不对 `ext` 做二次加工。

### 3.3 是否走 SSV（服务端验证）？

- 客户端**不实现 SSV**：没有服务端回调地址、没有签名、没有"完播凭证"上传。
- 广告 SDK 只在客户端返回 `{errorCode:"0", errorMessage:"视频播放完成"}`，且该结果只用于**决定是否发 `gs.usr.share`**，不参与请求体。
- 因此"是否到账"完全由服务端按 `c_share` 的 `limit`/`cd`/`openId` 判定 ⇒ **服务端没有"广告完播"这一证据源**，它只知道"谁在什么时候领了哪个 shareId"。
- 这也是 PC 端能直接领奖的根本原因：**服务端没有可校验的广告证据**。

---

## 4. 安卓端 vs PC 端：能力差异清单

### 4.1 只在移动端可用（PC 被客户端显式关闭，或依赖移动端 API）

| 能力 | 关闭方式 | 影响协议？ |
| --- | --- | --- |
| 原生分享面板 `my.showSharePanel`（真分享到支付宝） | `has("share")` 的 `pcPlatform` 门（A1） | 否（PC 自动改用视频路径，最终 RPC 相同） |
| 游戏圈 gameClub | B4 | 否 |
| 加桌面 / 加群 / 加桌标 | B7、B11 | 否 |
| 在线客服 `openCustService` | B7（PC 弹 3512） | 否 |
| 签到 type3 / 七日签到 / 渠道任务 / 复访面板 | B2、B3、B5、B6 | 否（这些入口的奖励仍走同一批 `gs.` 接口，只是 PC 不弹 UI、不自动领） |
| 充值广告位（看广告换奖励） | B1 | 否 |
| crossGuide 跨游戏跳转（522.0.14 新功能） | B10 | 否 |
| 触摸输入 / 陀螺仪 / 部分活动小游戏交互 | `pc_interactive_adapter.js` 提供鼠标适配，但部分玩法仍需触摸 | 否（自动化不发这些请求） |

### 4.2 完全一致（协议级，无平台分支）

- `gs.usr.share`、`gs.usr.afterShare`
- `gs.orderFlower.recvOrderRwd`（订单/里程碑）
- `gs.shopGiftbag.enter` / `gs.shopGiftbag.buy`
- 种植/收花/水车/珍珠/金币/仓库/商店/任务/活动等全部业务 `gs.*` 接口
- 登录链路 `gs.index.login` / `gs.index.reLogin` / `gs.usr.lazySync`（仅 `deviceInfo` 字段值不同，见 C 组）
- 同步通知 `notify.syncClient` / `bst` 包协议

### 4.3 环境差异（不改协议，但会影响"你看到的数据"）

| 差异 | 说明 |
| --- | --- |
| `getOption(...)` = 服务端 `userParams` 下发 | `video`/`share` 等能力开关由服务端配置决定，理论上可对 PC/安卓差异化下发（**客户端无法证实服务端是否这样做**） |
| 基础库版本 | `has("playVideo")` 要求 `version>=10.3.76`；PC 客户端与安卓支付宝版本不同 |
| 分辨率 / 竖屏布局 | 只影响 UI |
| `appVersion` | 522.0.8 vs 522.0.14 会写进登录包 |

---

## 5. 用安卓端做「效果检测」的可行方案

### 5.1 方案 A（**推荐**）：PC 侧自证——读服务端账本，零顶号

**核心思路**：`gs.usr.share` 的奖励必然反映在服务端账本里；自动化只要在提交前后各读一次账本，就能证明"是否真到账"。不需要第二端登录。

**数据来源（按优先级）**

| 来源 | 拿到什么 | 客户端依据 |
| --- | --- | --- |
| 登录响应 `$usrTot.data` | 全量 `usr`（含 `dmd`/`gld`/`bag`） | `gs.index.login/reLogin` 回调 L146 @8142973 |
| `gs.usr.lazySync` | 登录后补拉的全量用户数据（含 `bag` 补丁） | L146 @8143385，返回后触发 `UsrLazyCb` |
| sync 通知增量 | `usr.bag` / `usr` 属性补丁 | `_updateBag(r)` L146 @8167192；`updateTot` |

**字段映射（代码级已确认）** `src/assets/scripts/game.js` L146 @8067314：

```js
ITEM.__itemId2PropName = { 1:"dmd", 2:"lvlExp", 3:"vipExp", 11:"gld" };
// 取数量：p = itemId2PropName[iid] ? usr[p] : usr.bag[iid]
```

⇒ **元宝（iid 1）= `usr.dmd`**，**金币（iid 11）= `usr.gld`**，其余道具（水滴/丝绸/建材/珍珠/礼包内容等）= `usr.bag[iid]`。

**步骤**

1. 记录提交前快照：`usr.dmd`、`usr.gld`、`usr.bag` 中目标 iid、该 `shareId` 的剩余次数（`c_share[id].limit` 与服务端 recvCnt 呈现）
2. 发 `gs.usr.share { shareId, ext }`
3. 等 1 次 sync 通知（或主动 `gs.usr.lazySync`）
4. 断言：`dmd/gld/bag` 差值 = 预期奖励；`shareId` 次数 -1
5. 记录到日志（`actions[]` 里已能承载）

**优点**：零顶号、可脚本化、可重复、断言直接来自服务端；**缺点**：不是"独立第二端"，无法排除"服务端回执与落库不一致"这种极端情况（但这种情况用安卓端也基本查不出来，见 §6）。

### 5.2 方案 B：安卓端独立核对（一次性人工，必须独占账号）

**适用**：需要"第三方视角"确认（例如怀疑自动化读错了字段、或要确认 UI 上确实浮现了奖励、或要确认福利宝箱/订单这类聚合进度）。

**前置条件（缺一不可）**

- P1 自动化**已停止**且 ws 已断开（不是"暂停一轮"，是停进程/停实例；停完确认端口/日志无心跳）
- P2 明确"独占时段"（建议 5 分钟内完成，避开跨零点与签到结算）
- P3 知道 PC 端被顶号后的表现（便于区分"自己停的"与"被踢的"）

**步骤**

1. 停自动化；确认 PC 侧连接已关闭
2. 安卓支付宝打开小游戏，登录**同一账号**
3. **只做"看"，不点任何领取/签到/复访/加桌面按钮**（这些会在服务端产生额外写入，污染基线）
4. 记录最小核对清单（见 §5.4），逐项截图
5. **彻底退出小游戏**：结束支付宝内的游戏进程/退出小游戏页面
   —— **只切后台不算下线**（见 R3，`EVENT_HIDE` 只置 `isBackground=true`，不断开 ws）
6. 等 30~60 秒（等服务端把旧会话判死）
7. 重启 PC 自动化，重跑一轮登录 + `gs.usr.lazySync`，确认能正常进游戏

**优点**：真正独立的第二观测点，能看到 UI 呈现与聚合进度；**缺点**：顶号、移动端弹窗污染基线、设备切换可能触风控（见 §5.3）。

### 5.3 方案 C（折中）：只看"次数账本"，不看"数值账本"

如果只想确认"服务端受理了这次领取"，可在安卓端只看该入口的**剩余次数/已领标记**（`c_share[shareId].limit` 在 UI 上的呈现）。
- 判断：PC 领过 ⇒ 安卓端该入口显示已达上限/今日已领 ⇒ 服务端已受理
- 但"受理"≠"到账"，所以它只能作为方案 A 的旁证，不能替代数值断言

### 5.4 最小核对清单（对应界面位置 / 接口 / 字段）

| 核对项 | 服务端字段 / 接口 | 客户端读取点 | 界面位置 |
| --- | --- | --- | --- |
| 元宝（iid 1） | `usr.dmd` | `usrCtrl.getItemNum(1)` → `usr["dmd"]` | 主界面顶部货币栏；背包 `wgts/sys/bag/BagUI` |
| 金币（iid 11） | `usr.gld` | `getItemNum(11)` | 同上 |
| 水滴 / 丝绸 / 建材 / 珍珠 | `usr.bag[iid]` | `getItemNum(iid)` | 背包 `wgts/sys/bag/BagUI`（分类页签） |
| 分享/视频奖励次数 | `c_share[shareId].limit` + `ShareMgr.getMb(id).recvCnt` | `UT.shareOverRwd(id)` | 对应玩法入口的按钮文案 |
| 福利宝箱进度 | `rwdMgr.getStatus(5)` 等 | `gMgr.rwdMgr` | `wgts/welfare/benefitBox/BenefitBoxPanel` |
| 订单完成数 | `gs.orderFlower.*` 返回的 `orderStatus` | `orderStatus.{ordinary,satin,decorate}` | `wgts/home/orderCustomer/*` |
| 签到状态 | `signTypeMgr.getMb(N).d.status` | `gMgr.signTypeMgr` | `wgts/welfare/signDaily/SignDailyPanel` |
| 视频翻倍状态 | `videoDoubleCtrl` | `gMgr.videoDoubleCtrl.isExist()` | `wgts/welfare/videoDouble/VideoDoublePanel` |

> 道具 iid ↔ 中文名的完整对照需查配置文件 `c_item`（本次未解码该表，交给 `config-diff` 代理；本文只给出 iid 1/11 的代码级确认与其余项的读取机制）。

### 5.5 风险项（必须写在方案里）

| # | 风险 | 证据 | 缓解 |
| --- | --- | --- | --- |
| **R1** | **顶号**：同账号任何第二处登录，旧连接会收到 `usr_kick`/`usr_kickAll`，客户端 `setUserKicked()` → 弹 `{type:90001, msg:91005(被服务端踢)/91006}` → `this.stop()` | `src/assets/scripts/game.js` L146 **@8147979**（分发）、L146 **@8118106**（`setUserKicked`，522.0.14 分别为 @8151906 / @8122033） | 核对前停自动化；约定独占时段；核对完再重登 PC |
| **R2** | **互踢循环**：若自动化带自动重连，安卓在线时会"重连→被踢→再重连"，表现为两端都反复掉线 | `_onForeground`/`_onNetErr` 的重连逻辑 L146 @8118648 | 核对期间必须**停进程**，不能只是"暂停任务" |
| **R3** | **切后台 ≠ 下线**：`EVENT_HIDE` 只置 `mo.isBackground=true`，**不断开 ws**；只有网络错误时才判断背景态是否重连 | `src/assets/scripts/game.js` L146 **@7319367**（`EVENT_HIDE`）/ @7323188（522.0.14） | 核对完必须**真正退出小游戏**，不能只切后台 |
| **R4** | **弹窗污染基线**：安卓登录会弹移动端专属入口（签到/复访/渠道任务/加桌面引导），误点会产生服务端写入 | B2~B7 | 只做只读查看；看到弹窗直接关闭 |
| **R5** | **设备/平台切换可能触风控**：服务端可见 `deviceInfo.osType` 由 `UNKNOWN`→`Android`、`deviceType`、`appVersion` 变化 | C 组（L146 @8142973） | 低频（每天至多 1 次）；不批量、不多账号 |
| **R6** | **本地每日标记被重置**：安卓端是另一个客户端实例，`gsStorage` 里的"今日已领"等本地标记与 PC 不同步，可能让 UI 显示"还能领"而服务端已到上限 | `gsStorage` / `gsMgr` 本地缓存 | 判断"到账"以服务端字段为准，不信 UI 按钮可点 |
| **R7** | **跨零点/签到结算**：核对若跨服务器日期切换，每日限次会重置，导致次数比对失真 | — | 避开 23:55–00:10 |
| **R8** | **版本不一致**：安卓端很可能已自动更新到 522.0.14，而 `work/` 包是 522.0.8 | Manifest 522.0.8 / 522.0.14 | 本次已证明平台/领奖块字节一致，不影响核对；但 UI 位置可能有微差 |
| **R9** | **stop() 后 PC 端不出现在线**：被踢后 `stop()` 不会自动恢复，需人工重登 | `setUserKicked` → `this.stop()` | 核对完由人工确认 PC 重登成功再开自动化 |

---

## 6. 专问：安卓端能否验证「`gs.usr.share` 的 videoRwd 是否真到账」？

**能，但要摆正它的定位：安卓端只能"看"，不能"证明"，而且它不是最省事的做法。**

### 6.1 为什么"能"

- 安卓端登录后必然收到全量 `$usrTot` + `gs.usr.lazySync`，`usr.dmd`/`usr.gld`/`usr.bag` 就是服务端账本的**另一份独立投影**；PC 端发的 `gs.usr.share` 若真落库，安卓端一定能看到。
- 这条链路与"PC 端自己读一份"在数据来源上是同一个接口，但**读取时机/客户端实例不同**，可以排除"PC 自动化读错字段/读缓存"这类自身 bug。

### 6.2 为什么"不是最省事"

- 任何安卓登录都会顶号（R1），而"看账本"这件事 PC 端自己就能做（方案 A）。
- 安卓登录还带来 R4/R5/R6 三个额外污染源。
- 因此：**默认用方案 A 自证；只有需要"跨客户端交叉验证"时才动用安卓**（比如首次验证某个新 shareId 的奖励内容、或怀疑服务端回执与落库不一致）。

### 6.3 最省事且最不易顶号的做法（推荐执行顺序）

```
① 【必做】方案 A：PC 侧 lazySync 前后差值断言          —— 零顶号，可自动化
② 【可选·仅首次/存疑时】方案 C：安卓端只看该入口剩余次数 —— 仍需独占，但停留时间最短
③ 【最后手段】方案 B：安卓端完整看背包并截图           —— 独占时段 + 全量清单 + 彻底退出
```

安卓端"最不易顶号"的具体操作要求（按重要性排序）：

1. **独占**：自动化进程已停（不是暂停），并确认 ws 断开
2. **短**：进去只看一眼该入口/背包，1~2 分钟内退出
3. **真退**：结束游戏进程（切后台无效，R3）
4. **等**：退出后 30~60s 再让 PC 重登，避免服务端会话判死竞态
5. **低频**：一天不超过 1 次，避免设备画像频繁跳变
6. **不领**：只读，不点任何领取/签到

---

## 7. 未验证项 / 遗留风险（不夸大，明确标注）

| # | 未验证内容 | 现状 | 如何验证 |
| --- | --- | --- | --- |
| N1 | 支付宝 PC 客户端 `my.getSystemInfoSync().platform` 的真实值 | 代码语义强烈指向 `"Browser"`（10 处 `"Browser"==` 判断 + `isZfbPc()`），但未实机读取 | PC 客户端 vConsole / 抓登录包看 `deviceInfo.osType`、`deviceType` |
| N2 | `Driver_hmzfbxyx.getSystemInfo().pcPlatform` 的来源 | 客户端**只读不写**（全文 6 处引用全是解构读取），字段由运行时注入 | 同上，读 `my.getSystemInfoSync()` 原始对象 |
| N3 | 服务端是否校验 `ext.token` | PC 端实测可直接领 ⇒ 支付宝渠道不校验；**无法证明其他渠道不校验**（本包不含其他渠道适配器） | 需要非支付宝渠道包 |
| N4 | 服务端是否有平台风控（同账号快速切换设备） | 客户端无此逻辑，纯服务端行为，不可知 | 只能靠低频、观察是否异常 |
| N5 | `usr.dmd` 的中文名是否就是"元宝" | `__itemId2PropName[1]="dmd"` 来自代码；名称映射需配置表 | 查 `c_item[1].name`（配置侧） |
| N6 | "切后台不断开 ws" 是否在所有支付宝版本成立 | 代码是 `EVENT_HIDE` 只置标志；但支付宝原生层可能主动挂起小游戏 | 实机观察后台 1 分钟后是否掉线 |
| N7 | 安卓端是否与 PC 端拿到**不同**的 `userParams`（`video`/`share` 开关） | 客户端无法自证，取决于服务端是否按 `system_info` 差异化下发 | 抓两端登录响应里的 `userParams` 对比 |
| N8 | 本次分析只覆盖 `game.js` 内嵌的 60 个模块；`assets/raw` 下的 wasm/资源未涉及 | 与平台分支无关 | — |

---

## 8. 对自动化的直接建议（不改代码，仅建议）

1. **不需要为本次升级做平台分支适配**（§2.3 字节一致）。
2. 把"到账自证"固化进自动化：每轮结束后比较 `gs.usr.share` 前后 `usr.dmd`/`usr.gld`/`usr.bag` 差值，失败只记日志（沿用现有 `console.warn` 风格）。
3. 若要做一次安卓端人工验收，按 §5.2 步骤写进 `acceptance.md` 的"人工验收"栏目，并明确标注"需独占账号、需真退游戏"。
4. 核对清单里的"订单完成数/福利宝箱"目前只能从 `orderStatus` 聚合字段间接读，不要新增接口。

---

## 附：关键证据速查（复制即用）

| 结论 | 位置（522.0.8 / 522.0.14） |
| --- | --- |
| `isZfb()` 定义 | `src/assets/scripts/game.js` L146 @8287085 / @8291012 |
| `isZfbPc()` 定义（`platform=="Browser"`） | L146 @8287203 / @8291130 |
| `isCanShare` 定义 | L146 **@8290698** / @8294625 |
| `isCanAd` 定义 | L146 **@8290779** / @8294706 |
| `gs.index.login/reLogin` + `deviceType` | L146 @8142973 / @8146900 |
| `gs.usr.lazySync` | L146 @8143385 / @8147312 |
| `usr_kick` 分发 | L146 @8147979 / @8151906 |
| `setUserKicked`（91005/91006/91002 → 90001 + stop） | L146 @8118106 / @8122033 |
| `ShareMgr.netShare` → `gs.usr.share` | L146 **@8176716** / @8180643（RPC 字符串 @8176728 / @8180655） |
| `ShareMgr.netAfterShare` → `gs.usr.afterShare` | L146 @8176812 / @8180739 |
| `ITEM.__itemId2PropName`（1→dmd, 11→gld） | L146 **@8067335** / @8071262 |
| `getItemNum` | L146 @8172621 / @8176548 |
| `i.share` 主分支 | `common/game.js` L111 @799907 / @801346 |
| token 附加（永不触发） | `common/game.js` L111 @802015 / @803454 |
| 错误码 `C()` + `"Browser"`→AdCard 引导 | `common/game.js` L111 @802679 / @804118 |
| `registerHas("share")` + `pcPlatform` | `modosdk-adapter` L134 @6990080 / @6993901 |
| `registerHas("playVideo")` 版本门 | `modosdk-adapter` L134 @6992115 / @6995936 |
| `playVideo` 适配器（`r(null)`） | `modosdk-adapter` L134 @6992779 / @6996600 |
| `loadVideo` 空实现 | `modosdk-adapter` L134 **@6993537** / @6997358 |
| `my.createRewardedAd` | `myxyx_sdk` L137 @7033245 / @7037066 |
| `createVideoAd` | `myxyx_sdk` L137 @7033896 / @7037717 |
| `my.showSharePanel` | `modosdk-adapter` L134 @7009272 / @7013093 |
| `platform`→`cc.sys.os`→`isMobile` 映射 | `src/cocos-js/cc.0a9f4.js` L158 @9598660 / @9603464 |
| `getOption` = 服务端 `userParams` | `src/assets/scripts/game.js` L146 @7383072 / @7386893 |

> 注：`registerHas("share")`/`registerHas("playVideo")`/`playVideo`/`register("share")` 均在 `modosdk-adapter-hmzfbxyx.min.js` 模块内，该模块本身打了一行版本横幅 `console.log("modosdk-adapter-hmzfbxyx.min.js202612011140")`——522.0.14 中该横幅**未变**，可作为一个快速版本探针。
