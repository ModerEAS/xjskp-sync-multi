# 官方 522.0.8 → 522.0.14 代码/接口变化分析（只读侦察）

- 分析对象：`work/game-pkg-latest/tar/game.js`（522.0.8）与官方最新包解包产物 `runtime/tmp/official-522.0.14/extract/tar/game.js`（522.0.14）
- 分析方式：官方接口查询 + 包下载解包 + 结构化 diff（行级 → 字符级 hunk）+ 工程自带协议/兼容性审计
- 本次为**只读侦察**，未修改 work/ 下任何源码或配置，未 git add/commit，未重启 43722 控制台
- 证据产物（可复现）：`runtime/tmp/official-522.0.14-analysis/`（`protocol-audit.json`、`interfaces-diff.json`、`hunks.json`、`hunks-annotated.txt`、`significant-hunks.txt`、`modules-diff` 输出）

## 1. 结论（TL;DR）

| 结论 | 判定 | 依据 |
| --- | --- | --- |
| 是否需要改自动化代码 | **不需要** | 772 个 `gs.*.*` 接口名、出现次数、所在模块全部零变化；1546 个 DS schema 零新增/删除/字段变更 |
| 是否存在破坏性接口变化 | **没有** | 关键接口 IArg schema 逐字段一致；`api_permission` 文件 sha256 完全一致 |
| 是否需要立即跟进 | 不需要跟代码；只有"版本对齐流程"需要决策（见 §6 兼容门） | 兼容门 `auditGameCodeCompatibility` 的 3 条 failure reason 是 **pre-existing**（旧版自比同样存在） |

一句话：**522.0.14 是"版本号 + 资源 hash + 客户端联动活动(crossGuide/ipFlowerDance) + 少量客户端逻辑"的补丁包，DS 协议面（我们唯一依赖的部分）逐字节未变。**

## 2. 官方版本信息与包取证

`work/query-official-game-version.mjs`（profile 2088422287159905）查询结果：

```json
{
  "queriedAt": "2026-12-08T12:08:10.473Z",
  "source": "alipay-gamecenter-official",
  "gameId": "xjskp",
  "appId": "2021004163668677",
  "appName": "我的花园世界",
  "appVersion": "522.0.14",
  "packageUrl": "https://mdn.alipayobjects.com/gamecenteruprod_pkg/afts/file/l3VCRbq_ppQAAAAAgDAAAAgAegz7AQBr"
}
```

下载与解包（复用 `work/sync-latest-static-config.mjs` 的 `downloadAndExtractLatestGamePackage`，只写到 runtime/tmp）：

| 项 | 522.0.8（work/game-pkg-latest） | 522.0.14（runtime/tmp/official-522.0.14） |
| --- | --- | --- |
| 包字节 | 3,078,892（work/game-pkg-2021004163668677-latest.bin） | 3,079,017 |
| 包 sha256 | — | `6b8c1ba5b776776798ebe2daba4630e1e6c82565a507c04ed5e0496b5a2bb40f` |
| zip 条目 / tar 条目 | 4 / 14 | 4 / 14 |
| Manifest.xml `<appVersion>` | 522.0.8 | **522.0.14**（`<version>0.2.0</version>` 未变） |
| tar/game.js 字节 | 11,626,922 | 11,631,727（+4,805） |
| tar/game.js sha256 | `44f56ec29715bb74f5656defb4d6f894768e2554d40b906b0a726c10c20c450d` | `33163e3adf1c6956e41004f1df40778627d2d47deb4ed8dd5608bf3348c528b3` |
| CERT.json / SIGN.json | 595 / 754 字节 | 595 / 754 字节，**sha256 变化**（重新签名） |

tar 内 14 个文件逐个比对：**只有 `game.js` 与 `modules.json` 变化**，其余（`game.json`、`appConfig.json`、`api_permission`、`_fileList`、`src/settings.9d16b.json`、图片、wasm 等）sha256 完全一致。

> 注：`CERT.json`/`SIGN.json` 变化在工程内无任何消费方（`grep SIGN.json|CERT.json work/**/*.mjs` 无命中），不影响链路。

## 3. 证据 A：协议面零变化（核心结论来源）

### 3.1 `gs.*.*` 接口全量比对

正则 `\bgs\.[A-Za-z0-9_$]+\.[A-Za-z0-9_$]+\b` 全量提取：

| 指标 | 522.0.8 | 522.0.14 |
| --- | --- | --- |
| 去重接口数 | 772 | 772 |
| 总出现次数 | 852 | 852 |
| 新增 / 删除 / 改名 | **0 / 0 / 0** |  |
| 出现次数变化 | **0 条** |  |
| 所在模块(define)分布变化 | **0 条**（838 次在 `src/assets/scripts/game.js`，14 次在 `common/game.js`） |  |

证据文件：`runtime/tmp/official-522.0.14-analysis/interfaces-diff.json`。

### 3.2 DS 数据 schema（`mo.DS.setSingle("G.*")`）全量比对

| 指标 | 522.0.8 | 522.0.14 |
| --- | --- | --- |
| schema 数量 | 1546 | 1546 |
| 新增 / 删除 schema | 0 / 0 |  |
| 字段增删改（含 index / type） | **0** |  |

即：`G.ISyncData`（119 个顶层字段，含 `shopGiftBag/waterwheel/benefitBoxTot/freeWater/videoDouble/...`）、`G.IUsrTot`、`G.IUsrLandTot`、`G.IOrderFlowerTot`、`G.ITaskTot`、`G.IShareExt` 等**逐字节一致**。

关键片段（两版完全相同）：

```
mo.DS.setSingle("G.IShareExt",{opType:0,token:1,id:100,batchId:101})
```

### 3.3 我们在用的关键接口参数（IArg）比对

全部 `equal=true`（证据：`protocol-audit.json` 的 `keyInterfaceSchemas`）：

| 接口 | IArg schema（两版一致） |
| --- | --- |
| `gs.usr.share` | `{shareId:0, ext:"1:IShareExt"}` |
| `gs.orderFlower.recvOrderRwd` | `{target:0}` |
| `gs.orderFlower.finishOrder` | `{boxId:0}` |
| `gs.shopGiftbag.enter` | `{}` |
| `gs.shopGiftbag.buy` | `{shopId:0, num:1}` |
| `gs.taskDly.recv` / `gs.taskDly.recvBox` | 无 IArg（literal 接口，两版均有字面量） |
| `gs.benefitBox.draw` | `{}` |
| `gs.usrLand.harvest` | `{landId:0}` |
| `gs.usrLand.plant` | `{landId:0, flowerId:1}` |
| `gs.usrLand.plantBatch` | `{landIds:0, flowerId:1}` |
| `gs.usrLand.water` / `waterBatch` | `{landId:0}` / `{landIds:0}` |
| `gs.waterwheel.enter` / `skip` / `recv` | `{}` / `{}` / `{}` |
| `gs.freeWater.recv` | `{idx:0}` |
| `gs.usr.lazySync` / `gs.usr.heartTick` | `{}` / `{}` |

### 3.4 接口权限清单

`tar/api_permission`（10,511 字节）两版 **sha256 完全一致** → 官方没有为本次版本新增/删除任何本地接口权限项。

### 3.5 工程自带审计结果

| 审计 | 522.0.8 | 522.0.14 |
| --- | --- | --- |
| `auditAutomationGameContract`（单版本对 contract 的全量校验） | compatible=false，reasons=`argument-schema-fields-changed:...IArg_finishOrder`、`...IArg_rejectOrder` | **完全相同** |
| `auditGameCodeCompatibility`（旧 vs 新） | reasons=`unverified-interface:gs.orderCustomer.enter`、`gs.orderCustomer.refreshOrder`、`gs.orderFlower.refreshOrder` | 同一份 reasons（old-vs-old、new-vs-new、old-vs-new 三者 reasons 集合**完全相同**） |
| 313 个响应 schema 闭包检查 | 全部 checked，无 missing / field-changed | 同左 |

**结论：审计层面的"不兼容"是幻觉——它是工程里既有的 contract 噪音（`reference:true` 的接口从不发送、包里本来就没有字面量），不是 522.0.14 引入的。**

## 4. 证据 B：真正变化了什么（按影响排序）

整体 diff 规模：184 行 vs 184 行，**173 行逐字节相同，11 行不同**；字符级 hunk 共 **118 个**，累计 1,885 字符 → 6,639 字符（净 +4,805 字节）。

### B1（影响最大：版本常量）522.0.8 → 522.0.14，共 6 处

| 位置（旧偏移） | 旧值 | 新值 | 含义 |
| --- | --- | --- | --- |
| @6785564 | `path:"index-522.0.8.js"` | `path:"index-522.0.14.js"` | CCB 引擎入口 bundle 名 |
| @6931776 | `define("index-522.0.8.js",...)` | `define("index-522.0.14.js",...)` | 同上（模块定义） |
| @6935563 | `{... version:"522.0.8"}` | `version:"522.0.14"` | ccb index json 版本 |
| @6935583 | `{version:"522.0.8",platformMap:...}` | `version:"522.0.14"` | 同上 |
| @8066329 | `mo.VERSION.set("g-ds","522.0.8")` | `"g-ds","522.0.14"` | 客户端 DS 版本标识 |
| @11599910 | modules 列表中的 `index-522.0.8.js` | `index-522.0.14.js` | 内嵌 module 清单 |

这些常量是**客户端本地标识**，不参与 DS 请求报文；我们仓库里也没有任何代码引用它们（`grep "522\.0|index-522" work/*.mjs` 无命中）。

### B2（新功能）crossGuide 跨游戏联动 + ipFlowerDance(活动 7801)

- `common/game.js @781264`：**新增 1,138 字符**，注入一段 SDK 开关保护块：
  ```js
  if(e.sdk&&modosdk.TOOL&&1==Number(modosdk.TOOL.getOption("crossGuideSwitch"))){
    ... e.UT.reportCrossGuideTask("linkDance_user",1) ...
    i.on("Finish_Flower_Order",...) / i.on("FinishOrderNpcBi",...) / i.on("FlowerRackSellSuc",...)
    i.on("OrderPalaceFinishSuc",...) / i.on("FrdStealSuc",...) / i.on("RandomEventDoAffairSuc",...)
    i.on("UsrLandWaterSuc",...) / i.on("ShopCultivateBuySuc",...)
  }
  ```
- `common/game.js @825867`：**新增 666 字符**，三个 UT 方法走 SDK 通道（不是 gs 接口）：
  ```js
  i.queryIpFlowerDanceBind = ... i.sdkRun("crossGuideQueryBind",{},cb)
  i.jumpIpFlowerDance     = ... i.sdkRun("crossGuideJump",{},cb)
  i.reportCrossGuideTask  = ... i.sdkRun("crossGuideTaskReport",{taskId,value},cb)
  ```
- `common/game.js @852125`：新增活动开放判定 `logic_...ipFlowerDance = isZfb() && crossGuideSwitch==1 && checkSysOpen && checkActOpen(7801)`。
- `common/game.js @746645/@747049/@747984`：红点刷新重构为 `_syncBindAndRefreshRed(flag)`，红点 key 仍为 `ipFlowerDance.special / .dly / .box`。
- `common/game.js @4282402/@4282641`：活动面板新增 `ON_FOREGROUND` 回前台重绑 + 券飞行动效（`PFlowerCouponRecvDlg`）。
- `common/game.js @4116069`：新增 `helpId:"act_linkDance"` 帮助入口。

> 判定：全部是**客户端 UI/活动**侧改动，且被 `crossGuideSwitch`（服务端下发的 SDK 开关）门控；不涉及新的 `gs.*` 接口（活动控制器 `actIpFlowerDanceCtrl` 在旧版就已存在）。

### B3（新增客户端内部事件，供 B2 上报用）

| 事件名 | 挂载位置（旧偏移，`src/assets/scripts/game.js`） | 载荷 |
| --- | --- | --- |
| `UsrLandWaterSuc` | @8313500（`gs.cultivate.reduceByItem` 回调）、@8313590（`gs.cultivate.unlockSlot` 回调） | `{cnt}` |
| `OrderPalaceFinishSuc` | @8325402 | 无 |
| `FlowerRackSellSuc` | @8326754 | `{num}` |
| `FrdStealSuc` | @8371557、@8371769 | 无 |
| `ShopCultivateBuySuc` | @8373755、@8373843 | 无 |
| `RandomEventDoAffairSuc` | @8421972 | 无 |

⚠ 注意：`UsrLandWaterSuc` 被挂在 `cultivate.reduceByItem`/`unlockSlot` 的响应回调里（语义与名字不符，疑似官方复制粘贴）。纯客户端事件，**不改变任何请求/响应结构**。

### B4 SDK 错误归一化（`src/assets/scripts/game.js @7390510`）

```js
// 旧：o(n,a=a||{}
// 新：o(n,a=a||{},!n){var s=a&&a.error,c=a&&a.message;
//      "api disable"!=s&&"api disable"!=c||(n={message:"api disable"})}
```
新增 `api disable` 错误码透传，客户端提示层改动。

### B5 TT/快手小游戏回访逻辑（`common/game.js @808964 / @809952`）

- 条件由 `isTt() && isKsMg()` 改为 `(isTt() || isKsMg())`；
- 原 `handleTtRevisitLaunch` 整段（607 字符，含 `TT_REVISIT_CONTENT_ID_KEY` 深链处理）被移除并搬到别处。
- 附带 `quickInviteFrd` 处补了 `|| e.UT.isKsMg`（@1736732）。平台渠道逻辑，与我们 zfb 通道无关。

### B6 审核态（isAud）NPC 映射（`common/game.js @2010080 ~ @2025628`）

新增 `mo.PROJ.isAud` / `orderNpcMgr.getAudNpcId(id)`：`isAud && 4004==id → 4003`，并在顾客订单展示/状态计算处 4 处改用该映射。纯客户端展示，**不改 `gs.orderCustomer.*` 参数**（我们发 `{npcId}` 不变）。

### B7 AppAgree 适配（@2336957 / @2337000 / @8782435 / @8782466）

新增 `AppAgreeUT.isSdkOpened()`，判定改为 `isSdkOpened() ? ... : oldIsSdkOpened() && UT.sdkRun("agreeAppAgreement",...)`。启动/协议弹窗流程，与我们无关。

### B8 资源/模块 hash 更名（modules.json 61 项中 6 项）

| 旧 | 新 |
| --- | --- |
| `assets/dy_2004/index.57722.js` | `assets/dy_2004/index.20bc4.js` |
| `assets/resources/index.f80f3.js` | `assets/resources/index.7f59b.js` |
| `assets/spine/index.71c15.js` | `assets/spine/index.96b6f.js` |
| `assets/sys/index.4cd41.js` | `assets/sys/index.53e25.js` |
| `assets/welfare/index.3a1e5.js` | `assets/welfare/index.2710a.js` |
| `index-522.0.8.js` | `index-522.0.14.js` |

`modules.json` 1780 字节（旧 1779，仅版本名 +1 字符）；`game.js` 内嵌的同一份 module 清单（line 182）同步变化。另有 `gravityengine.mg.my.min.js` 内的埋点映射表同步更新（`act/*` 的 hash：`ceac2→0a78a`、`ea831→f0573`、`21548→30923` 等）。

### B9 开发服地址（`engine-adapter.fe5ed.js @6785570`）

`"http://192.168.3.4:5100/"` → `"http://10.8.0.77:5100/"`（isDevServer 分支，生产不走）。

### B10 压缩器噪声（无逻辑意义）

118 个 hunk 的机器分类：**13 个是资源 hash 更名**（如 `57722→20bc4`）、**25 个是 1–4 字符标识符重命名**（如 `function i(){...e...}` → `function o(){...i...}`）、**7 个是标点/单字符等价改写**，其余 73 个含实质语义改动（其中部分同时伴随重命名，例如 `l=null;function u` → `c=null;function l`）。逐条已确认重命名类无行为差异。

### B11 引导判定调整（`src/assets/scripts/game.js @8776016 / @8776430 / @8777158`）

一处 `isEnd` 判定函数被内联，并新增教程步骤白名单 `["1017_12","10170_12","10171_12"]`；改用 `GuideUT.isGuideOnSecEnd`。纯客户端新手引导。

## 5. 对自动化的影响判断（要不要改代码）

**不需要改任何代码。** 逐项判断：

| 关注点 | 判定 | 理由 |
| --- | --- | --- |
| `gs.*` 接口是否增删改名 | 否 | 772 个接口名/次数/所在模块 0 变化 |
| 关键接口参数/协议是否变化 | 否 | 所有相关 IArg schema 与 `G.IShareExt` 等完全一致 |
| 响应 `*Tot` 快照结构 | 否 | 1546 个 DS schema 零字段变化（含 index/type） |
| 版本/包号校验常量 | 只变客户端本地标识 | 6 处 522.0.x；我们发 DS 请求不带该字段，仓库也无引用 |
| 新增活动/联动 crossGuide | 与我们无关 | 走 modosdk SDK 通道 + `crossGuideSwitch` 门控，非 DS 接口 |
| 新增客户端事件 | 与我们无关 | 客户端内部 emitter，不发网络包 |
| 包签名 CERT/SIGN 变化 | 无影响 | 工程内无校验逻辑 |
| `modules.json`/`game.js` 资源 hash 变化 | 无影响 | 属静态资源，我们只读 `tar/game.js` 的协议字面量/schema |

## 6. 需要 Lead 决策的流程问题（非协议问题）

1) **兼容门会挡住自动升级（pre-existing，不是本次引入）**
`work/game-release-candidate-sync.mjs` 要求 `auditGameCodeCompatibility(...).status === "compatible"`，而 `AUTOMATION_GAME_CONTRACT.interfaces` 中 `reference:true` 的 `gs.orderCustomer.enter`、`gs.orderCustomer.refreshOrder`、`gs.orderFlower.refreshOrder` 在客户端包里既无字面量也无 IArg schema → 恒为 `unverified-interface` → status 恒为 `incompatible`。
已用三组对照验证 reasons 集合完全一致：old-vs-old、new-vs-new、old-vs-new。**即：无论升不升级，这条链路目前都过不去。**
可选处置（需要在 spec Frozen 前定方案）：
- (a) 走 gate 时把 `reference:true` 的接口排除（它们从不发送，`auditAutomationGameContract` 本身就跳过它们）；
- (b) 给 gate 增加 "允许 pre-existing reasons" 白名单/基线快照比对。

2) **本地基线仍是 522.0.8**
`work/game-pkg-latest`（game.js + Manifest 522.0.8）、`work/latest-game-info.json`（522.0.8）、`work/game-pkg-2021004163668677-latest.bin` 都是旧版；`runtime/status/game-release-active.json` 目前不存在（代码版本管线尚未激活过）。如果要真正落盘升级，需要按工程链路写 work/ 目录——**属于写操作，超出本子代理范围，留给 Lead 决定**。

3) 建议给管线用的事实数据（便于核对）
```
appVersion        = 522.0.14
packageSha256     = 6b8c1ba5b776776798ebe2daba4630e1e6c82565a507c04ed5e0496b5a2bb40f
gameJsSha256      = 33163e3adf1c6956e41004f1df40778627d2d47deb4ed8dd5608bf3348c528b3
bundleId(预演)    = 522.0.14-33163e3adf1c
```
（`commitCompatibleGameCodeBundle` 的 bundleId 规则为 `${appVersion}-${gameJsSha256.slice(0,12)}`，且要求 `expectedGameJsSha256` 一致、Manifest `<appVersion>` 与 `appVersion` 一致——新版 Manifest 已确认为 522.0.14，不会触发 `GAME_CODE_VERSION_MISMATCH`。）

4) 数据侧（`g-data` / resource-config version）是否同步变化，本报告未覆盖（属静态配置/数据版本范围），建议由数据侧任务单独确认。

## 7. 未验证项与风险

- 本分析是**静态文本级**结论；未运行客户端，也未做真实请求验证（只读范围内不发起业务请求）。
- 服务端行为（接口语义、活动开放、是否有隐形版本校验）无法从客户端包推出；若需彻底确认，建议用现有候选同步链路的 verify 阶段或人工登录验证。
- 我的 hunk 定位采用 k-gram 锚点 + LIS 的字符级 diff，对"移动的代码块"会表现为删除 + 新增两段（例如 B5 的 `handleTtRevisitLaunch` 搬运）；结论中已按语义归并，但**不保证每个 hunk 的字节边界是官方最小改动集**。
- 折叠信息：118 个 hunk 的完整明细见 `runtime/tmp/official-522.0.14-analysis/hunks-annotated.txt`（含每段上下文与模块名）。

## 8. 复现命令（全部只读）

```powershell
# 1) 官方版本
$env:XJSKP_QUERY_PROFILE_ID='2088422287159905'; .\bin\node\node.exe .\work\query-official-game-version.mjs

# 2) 下载并解包到 runtime/tmp（不触碰 work/）
$env:PKG_URL='<上一步返回的 packageUrl>'; .\bin\node\node.exe .\runtime\tmp\official-522.0.14-analysis\fetch-package.mjs

# 3) 接口全量比对 / 字符级 hunk / 协议审计
.\bin\node\node.exe .\runtime\tmp\official-522.0.14-analysis\iface-diff.mjs
.\bin\node\node.exe --max-old-space-size=4096 .\runtime\tmp\official-522.0.14-analysis\hunk-diff.mjs
.\bin\node\node.exe --max-old-space-size=6144 .\runtime\tmp\official-522.0.14-analysis\protocol-audit.mjs
```
