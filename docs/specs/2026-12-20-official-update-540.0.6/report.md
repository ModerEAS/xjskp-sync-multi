# 每日游戏版本兼容性巡检记录（2026-12-20）

- 触发：定时任务（每日 01:10）
- 查询账号：测试号（只读探测 + 1 次 once；主号未动）
- 一句话：官方从 **531.0.25 升到 540.0.6**（发布于 12-19 20:43:13）。协议面兼容：接口 783→785（+2，均非领取类；0 删除、0 改名），数据结构 1,567→1,569（+2 个新接口入参；4 个既有结构各加 1 个字段，全是加法），分享主流程逐字节相同；配置 25 张表变化 + 1 张新表（364 表、+39 行）。数据审计唯一拦路是 4 条旧活动遗留的获取途径占位行被移除（无名称/类型、全配置无引用），复核后加了通用安全判定，数据审计转为 compatible。本地基线、发布指针、界面状态已刷新到 **540.0.6 / 数据 970f2**；控制台因旧进程加载旧审计代码做了受控重启；测试号 8 次登录只读探测 + 1 次 once 通过。新增内容里**没有发现纯领取入口**：城市邀请函是买礼包 + 城市活动，冬至图鉴是随机抽取，巧理花庭未开且是小游戏，公会竞赛需公会。

## 1. 版本与包

01:10 查询：**540.0.6**；包地址 `…/poKgSqt2XxkAAAAAgDAAAAgAegz7AQBr`；发布时间 **2026-12-19 20:43:13**（北京时间；GMT 12:43:13）。

| 项 | 531.0.25（旧基线） | 540.0.6（本次） |
| --- | --- | --- |
| appVersion | 531.0.25 | **540.0.6** |
| 包大小 / sha256 | 3,141,129 字节 / `aad06bef…6e917` | **3,149,149 字节** / `639947e4…c65c` |
| game.js 大小 / sha256 | 11,890,720 字节 / `ffe5648d…c8b96` | **11,920,145 字节** / `01f8a05e…ea5d` |
| 资源版本 token | `487c5` | **`b7605`** |
| 数据版本 / 字节 / sha256 | `1f288` / 9,034,813 / `33950f26…80f0` | **`970f2`** / 8,261,944 / `a17d366a…c362` |
| 配置表数 / 总行数 | 363 / 46,110 | **364 / 46,149（+1 表，+39 行）** |

包内 18 个文件，只有 `game.js`、`modules.json`、`Manifest.xml`、`CERT.json`、`SIGN.json` 与整体 tar 变了；`tar/src/settings.69204.json`、`tar/api_permission`、`game.json`、`appConfig.json`、`_fileList` 与旧版相同。

## 2. 代码面：兼容，0 个新增领取入口

| 项 | 结果 |
| --- | --- |
| 接口去重数 | 783 → **785**（+2，0 删除，0 改名） |
| 新增接口 | `gs.actTidyRoom.testGameStart`（仅巧理花庭调试/测试按钮调用）；`gs.fmlRace.checkMbTakeTask`（公会竞赛查成员是否接新任务，需公会，不领奖） |
| 接口出现次数 | 仅 `gs.actAntMoving.enter` 1→2（客户端多调一次） |
| 数据结构 | 1,567 → **1,569**：两个新接口的 IArg；0 删除；4 个既有结构各 +1 字段（`IArg_giveUpTask +isKeep`、`IFmlRaceUsrInfo +keepTaskCnt`、`IActTidyRoomMap +totalGain`、`ICommonCfgContent +fhapiUrl`），无字段删除、无类型/序号变化 |
| 方法级 | 10,411 → 10,446（+38、−3、63 个改动）；集中在巧理花庭小游戏（拾取/飞入/暂存槽/引导/结算）、城市邀请函页面、公会竞赛保留任务 |
| 分享链路 | `G.UT.share` 函数（3,892 字符）与 `gs.usr.share` 调用上下文与 531.0.25 **逐字节相同** |
| 契约审计（对 540.0.6） | **true，0 条原因** |
| 代码升级审计（531→540） | **compatible，0 条原因** |
| 代码自比（work ↔ official） | compatible，0 条原因 |

结论：**现有自动化代码不需要改**。两个新接口都不是我们要发的领取入口，因此没有加入 `automation-game-contract.mjs`（契约表只登记本工程会发送的接口）。

## 3. 配置面（25 张变化表 + 1 张新表）

完整逐表清单见 `plan.md` §4；按内容分：

1. **城市邀请函 / 城市游园会（广州猎德，活动 9203）**：新增 `c_actInvitation`（广州猎德一期两页）；`c_act +9203`；`c_open +actInvitation`（开放，lvl 1，主线 80001）；`c_jump +290/291`、`c_jumpCnd +200/201`、`c_mainIcon +6040/6041`；`c_medal 35027` 广州勋章改为 12-22 09:00～2027-01-01 09:00（线下 12-31～01-01），新增 `actArea=广州猎德` 与三档奖励；`c_flowerCollect +140007「旅及八景I」`（城市勋章收集 lvl 7，加速卡×50）。
2. **冬至·花灵图鉴 / 藏品盲盒（10006 期，12-22 00:00 起）**：`c_flowerElvesTime +10006`；`c_flowerElvesBook +13`（12 个冬至花灵 + 隐藏款）；`c_flowerElvesBookDraw +13`；`c_flower` 9 行、`c_fashionSuit 10092`、`c_flowerArt/Vase` 视觉与联动调整；`c_item` 新增 38 件冬至系列（12 花 + 12 花灵 + 12 经验 + 2 隐藏）；`c_flowerElvesPassTerm 18` 仅换图。
3. **巧理花庭 v2 数据准备**：`c_actTidyRoom` 124→64 行（−60、64 行改、+`mapId`、−`$boxRange`）；`c_sound +6`；`c_help` 更新玩法说明；`c_share` 94–99 的 `openId` 收拢为 `share_actTidyRoom1/2/3`；`c_jump 289` 场景改动与 `c_mainIcon 6039` 改名；`c_open act_tidyRoom` **仍 `closed:1`**。
4. **公会竞赛任务保留/放弃**：`c_fmlRaceTask` 10 行去掉 `fmlRace_newGiveTask` 字段；`c_help +sys_fmlRaceTask_save`；`c_msgCode 2553–2556`、`2520/2550` 文案；`c_share` 与自动化相关行未动。
5. **师徒 / 累充外观**：`c_item` 新增师徒 7 件（称号 7179–7182、头像框 8201、头像 8592、聊天框 9049）与累充 2 件（聊天框 9048、名帖 9509）；无新接口、无新表。
6. **其它**：`c_item` 共 +47/−4/114 行改（114 行主要是名称、描述、获取途径更新；−4 是下文占位行）；`c_open +sys_SmoothMode`（关，lvl 20，流畅模式）；`c_msgCode +2047/5240/5241`；`c_actDrawUIInfo` 3 行界面坐标；`c_card +9509`、`c_chatBubble +9048`；`c_fmlTitle` 等未动。

**与自动化直接相关且未变**：`c_shop_giftbag`、`c_orderRwd`、`c_orderFlower`、`c_orderCustomerNpc`、`c_benefitBox`、`c_task_dly`、`c_waterwheel`、`c_sign`、`c_flowerLvl`、`c_task_main`、`c_act` 原有行、`c_open` 原有行、`c_share` 8–15/100/101、`c_actDraw*` 数值与奖池。

## 4. 数据审计复核与代码修改

首次运行数据审计（1f288 → 970f2）：**manual-review**，唯一原因 4 条 `row-removed:c_item:200005/200006/200007/200008`；17/17 加载器通过、812 花名。

- 这 4 行在旧数据里只有 `getWayText/getWays/getWayIcon/id`（流芳花礼、时光召回 ×3），**没有名称、类型、描述**，不是可用道具；全配置（新旧 363/364 张表逐行解码）除自身外**没有任何引用**；
- 判定为旧活动残留的获取途径占位行，移除安全；
- 实现：`work/flower-level-config.mjs` 新增 `listConfigTables`；`work/game-data-compatibility.mjs` 新增通用规则——`c_item` 被移除行只含 `id/getWayText/getWays/getWayIcon` 且至少有一个 `getWay*` 字段，并且新旧配置都没有任何行引用它（不算自身 `id`）时，不进入人工复核；带名称/类型、或仍被任何表引用的移除**仍然** manual-review；
- 测试：`game-data-compatibility.test.mjs` 新增 2 条（安全移除 → compatible；被引用 / 带名称 → manual-review），先红后绿；
- 真实审计重跑：**compatible，0 条原因**，17/17 加载器，812 花名，耗时约 8.1 秒。

## 5. 新功能与活动评估

| 内容 | 接口 | 奖励 | 次数/冷却 | 可实现性 | 工作量 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 城市邀请函 / 城市游园会（9203，广州猎德） | 无新接口；页面来自 `c_actInvitation`，交互是活动控制器既有 `giftBuy(1,1)`（买礼包） | 静态表只有页面，无奖励；礼包在服务端活动实例 `gift`；关联广州勋章三档奖励与旅及八景 140007（加速卡×50） | 活动期 12-22 09:00～2027-01-01 09:00（线下 12-31～01-01）；礼包次数/价格服务端定；测试号 12-20 快照的 20 个在期活动里**没有 9203** | 低：买礼包需付费/资格，勋章/打卡需城市或线下活动；未发现免费领取入口；当前未开始 | 小～中（若将来有免费礼包） | **暂不接**，12-22 后若出现实例再评估 |
| 冬至·花灵图鉴 / 藏品盲盒（10006） | 既有花灵图鉴/抽卡接口（无新增） | 13 个图鉴条目、花灵/经验、花坊币等；随机抽取与养成 | 12-22 00:00 起；次数由道具与服务端账本定 | 低：随机抽取/收藏，不是到达即领（§18.1 不做） | 大（若做） | **不接** |
| 巧理花庭 v2 | 既有 `gs.actTidyRoom.*`；`testGameStart` 仅调试按钮 | 宝箱、积分（随机金币/元宝/珍珠/积分）；需玩收纳小游戏 | 活动未开（`act_tidyRoom` 仍 `closed:1`）；活动内分享 94–99 | 低：小游戏不能协议化 | 大 | **不接**，等开放 |
| 公会竞赛任务保留/放弃 | 既有 `giveUpTask` 加 `isKeep`；新增 `checkMbTakeTask`（查询，不领奖）；`IFmlRaceUsrInfo +keepTaskCnt` | 既有竞赛币/公会币/元宝；无新增纯领 | 保留次数受等级/培养影响；冷却随等级；需公会 | 不做：测试号无公会；属 PvP 竞赛操作 | 大 | **不接** |
| 师徒 / 累充外观 | 无新接口/新表 | 称号、头像、头像框、聊天框、名帖 | 不涉及 | 不涉及自动化：无领取接口，来源为社交/充值 | N/A | **记录，不接** |
| 流畅模式 `sys_SmoothMode` | 无新接口；game.js 未见实现 | 无 | 关闭，lvl 20 | 不涉及 | N/A | **忽略**（配置预留） |
| 花之密令 / 花灵密令（旧候选） | 既有 `gs.flowerPass.*` / `gs.flowerElvesPass.*` | 免费轨 40 级；花之密令含 160 元宝 | 花之密令 4501 至 12-26 00:00；花灵相关 4601 至 12-22 00:00；登录同步仍无进度 | 方案 Draft，待确认 | 中～大 | **待确认**，本次未实施 |

补充：两版 `c_actDraw*` 奖池与价格完全未变；`c_share` 101（圣诞树）仍无 `award`、100（冬序铃音）仍为活动内看视频，均维持 12-18 结论。

## 6. 控制台与界面状态（已刷新）

用户 12-16 启动的控制台进程加载的是 12-16 的代码（不含本次数据审计规则）；为让新规则生效并完成一次干净的实机验证，按「默认不重启、确需重启走受管后台任务」做了受控重启：

```text
重启前：/api/runtime 空闲（runningCount=0、activeTasks=0、active=null）
POST /api/system/stop → 200 {"stopped":true,"count":2}，端口关闭
受管后台任务启动：bin\node\node.exe work\system\server.mjs --port=43722（不加 --open；无 AUTO_CLAIM_*）
  → /api/health ready；/api/runtime 空闲
POST /api/system/game-version/check  → remote 540.0.6，comparison = newer
POST /api/system/game-data/sync     → 200：compatible / latest，codeUpdated = true，loaderCount 17
  previous 1f288 / 531.0.25 → active 970f2 / 540.0.6
  发布指针：540.0.6-01f8a05e0cbf--970f2
  数据报告：runtime/game-data/candidates/mxuoxbf0-c41ed8d2-1629-471f-b080-0454fb8bca62/compatibility-report.json
POST /api/system/game-version/check  → local = remote = 540.0.6，comparison = same
```

界面读取的状态（`/api/system/game-version` 与状态文件同源）：

```json
{
  "localVersion": "540.0.6",
  "remoteVersion": "540.0.6",
  "comparison": "same",
  "lastSuccessfulCheckAt": "2026-12-19T17:28:08.554Z",
  "code": { "localVersion": "540.0.6", "officialVersion": "540.0.6", "comparison": "same", "reviewStatus": "current" },
  "data": { "activeVersion": "970f2", "activeSourceCodeVersion": "540.0.6", "compatibilityStatus": "compatible", "syncStatus": "latest", "lastError": null }
}
```

发布指针（`runtime/status/game-release-active.json`）：`releaseId=540.0.6-01f8a05e0cbf--970f2`、`codeVersion=540.0.6`、`gameJsSha256=01f8a05e…ea5d`、`dataVersion=970f2`、`activatedAt=2026-12-19T17:28:08.497Z`。

> 说明：新控制台由本次会话的受管后台任务托管（`pwsh-02a4dd41ea3346f8`）；若会话结束后该任务被回收，用 `start-system.cmd` 重新拉起即可（与 12-09 先例相同，无数据丢失）。未做浏览器截图，界面与上述接口同源，刷新页面即可看到。

## 7. 测试号实机验证

### 7.1 只读登录探测（8 个请求，无业务请求）

- 8 个请求：`pcAuth` → `packInit` → `yxtLogin` → `gameLogin` → `gw.index.login` → `gw.index.getGsInfoList` → `wsConnect` → `gs.index.login`，全部成功，间隔 ≥3 秒；未调用任何领取/购买/分享接口；
- 快照（`runtime/tmp/official-540.0.6/pass-snapshot.json`，未跟踪）：`actTot` 共 **20 个在期活动**；**没有 9203**（城市邀请函）；
  - 4501（花之密令）：11-26 00:00～12-26 00:00；4601（花灵相关）：11-22 00:00～12-22 00:00；
  - 5604（蚂蚁搬家）至 12-20 21:00；7901–7903 至 12-26 23:59；
  - 登录同步仍无 `flowerPassTot`（null）与 `flowerElvesTot.passMap`；`flowerElvesTot` 只有 `placeMap/shopFlowerElves`；
- 结果用于评估 9203 与旧候选状态，并作为 once 前的基线。

### 7.2 一次 once（测试号，现有自动化标准流程）

- 01:29:30 开始，约 36 秒后空闲；日志 `runtime/logs/<测试号>/auto-plant-20261220-012930.log`（2,062 行、102 种步骤、1 个 cycle）；
- 主要动作：收获 40、种植 20、浇水 20；
- `cycleErrorCount = 2`：
  1. `gs.fml.enter` code 109「未加入公会」（账号条件，既有）；
  2. `flowerUpgradeError`：黄百合 23004 升 7 级返回 **code 301「道具不足」**（缺少黄百合精华 22004）。两版配置中该花/道具完全相同；历史日志（12-07/12-08）出现过同类 301；本轮 `failedCount=1`，没有重复重试 → **不是版本兼容问题**。
- 视频/分享入口（旧直接请求，不带 `cipher/adRewardCipher`）：10（500 珍珠）、11（双倍金币）、8（礼包 26 元宝）成功；9（水滴已领）、13（未到补领时间）、14（未入公会）业务拒绝；没有广告凭证类报错。
- 其它：签到成功（金币×20，`signDay=6`）；「为紫打call」成功（batchId 122，`dayKey=2026-12-20`）；邮件 3 条返回 `$mail_hasPicked`（既有账本不同步）。
- 前后核对：测试号与主号的设置文件 sha256 均未变；两账号仍 `desiredState=stopped / recoveryStatus=stopped / mode=loop / lastReason=user-stopped`；`/api/runtime` 空闲；控制台保持运行；主号未碰。

请求预算实际：官方下载/查询只读；探测 8 个登录请求；once 1 轮；**没有**调用 `gs.flowerPass.enter/recvOneKey`、没有调用任何新接口、没有开启 `AUTO_CLAIM_*`。

## 8. 测试与门禁

| 项目 | 结果 |
| --- | --- |
| 兼容性门禁 7 个测试文件 | **47 / 47 通过**（含新增 2 条数据审计测试） |
| `tools/check-all.mjs`（语法 + 类型） | 语法 **669 个文件通过**；类型致命 **0** / 基线 0 |
| 业务回归 5 个文件（`team-order-state`、`order-status-document`、`system-server`、`video-reward`、`system-package-plan`） | **75 / 75 通过** |
| 同步/发布 4 个文件（`system-game-data-sync-service`、`game-data-candidate-sync`、`game-release-candidate-sync`、`system-game-version-service`） | **29 / 29 通过** |
| 真实包审计 | 契约 true []；代码 531.0.25→540.0.6 compatible []；自比 compatible []；数据 1f288→970f2 compatible []（17 加载器、812 花名） |
| `work` 基线核对 | `tar/game.js` sha `01f8a05e…ea5d`、包 sha `639947e4…c65c`、数据 sha `a17d366a…c362` 均与官方一致 |
| 数据审计性能 | 真实数据 8.1 秒（含 4 条移除的全表引用扫描） |

## 9. 本次改动文件

**代码与测试**（提交 `e8511cd`）：

- `work/flower-level-config.mjs`：导出 `listConfigTables`；
- `work/game-data-compatibility.mjs`：获取途径占位行安全移除规则 + 全表引用扫描；
- `work/game-data-compatibility.test.mjs`：新增 2 条正反测试。

**基线**（提交 `164c24a`）：

- `work/game-pkg-latest/*`（Manifest → 540.0.6、`tar/game.js`、`tar/modules.json`、CERT/SIGN、`2021004163668677.tar`）；
- `work/game-pkg-2021004163668677-latest.bin`；
- `work/latest-game-info.json`（540.0.6、新包地址）；
- `work/g-data.970f2.text`（新增）；
- `work/resources-config-b7605.json`（新增）。

**文档**（本目录 + 12-18 密令方案补充）：

- `docs/specs/2026-12-20-official-update-540.0.6/{report,spec,plan,acceptance,progress,notes}.md`；
- `docs/specs/2026-12-18-flower-pass-claims/plan.md`（补 12-20 实测：仍无进度，赛季时间）。

历史基线 `g-data.1f288.text`、`resources-config-487c5.json` 保留不动。

## 10. 没做的事与理由

| 项 | 理由 |
| --- | --- |
| 改现有自动化代码适配 540.0.6 | 接口只增 2 个非领取接口、既有 schema 只加字段、17 加载器通过、分享链路逐字节相同；实机核心链正常 |
| 接城市邀请函（9203） | 当前无在期实例；页面交互是买礼包（`giftBuy`），勋章/打卡需城市活动参与，未发现免费领取入口 |
| 接冬至图鉴/盲盒（10006） | 随机抽取/收藏，不是到达即领；按 §18.1 不做 |
| 接巧理花庭 v2 | 开关仍关闭；需玩收纳小游戏 |
| 接公会竞赛任务保留 | 测试号未入公会；属 PvP 竞赛操作，无新增纯领奖励 |
| 接师徒/累充外观、流畅模式 | 无领取接口/无奖励，社交与付费/设置类 |
| 实现花之密令自动领取 | 仍是 12-18 Draft 方案，等用户确认；本次仍无进度数据 |
| 打开 `AUTO_CLAIM_*` 或绕过广告 | 明确禁止；实机未使用任何此类开关 |
| 重启控制台以外的干预 | 仅按受控流程重启一次以加载新审计规则，并恢复干净空闲状态 |

## 11. 风险与遗留

- **控制台托管**：现由本次会话的受管后台任务运行；若会话结束任务被回收，用 `start-system.cmd` 重新拉起；无数据损失；
- **9203 尚未开始**：12-22 后若出现实例，需要再评估礼包是否含免费项；当前结论是「暂不接」而非「永远不做」；
- **换季节点**：12-22 00:00 花灵相关 4601 结束、冬至图鉴 10006 开始；12-26 00:00 花之密令 4501 结束；下次巡检留意；
- **花升级 301**：属既有道具不足/业务拒绝，不是兼容问题；若以后频繁出现可再看升级判断是否高估库存；
- 邮件 `$mail_hasPicked`、旧 `runtime/status/game-data-active.json` 停在 12-08：均为既有遗留，本次未处理；
- 远端推送网络可能波动；推送后用 `git ls-remote` 复核（结果见最终回复）。

## 12. 复核证据在哪

- `runtime/tmp/official-540.0.6/`：`fetch.mjs`、`analyze.mjs`、`audit-and-diff.mjs`、`diff-code.mjs`、`audit-work.mjs`、`out-table-diff.json`、`schema-diff.json`、`method-diff.json`、`compare-package.mjs`、`details*.mjs`、`pass-probe.mjs`、`pass-snapshot.json`、`run-once.mjs`、`once-baseline.json`、`once-result.json`、`extract/`、`data/`；
- `runtime/logs/<测试号>/auto-plant-20261220-012930.log`：本次 once 日志；
- `runtime/game-data/candidates/mxuoxbf0-c41ed8d2-1629-471f-b080-0454fb8bca62/compatibility-report.json`：本次数据兼容报告（status=compatible，reasons=[]）；
- `runtime/status/game-release-active.json`、`game-version-status.json`、`game-data-status.json`：发布指针与界面状态；
- 提交：`e8511cd`（数据审计规则 + 测试）、`164c24a`（基线 540.0.6）、`d0e0f72`（文档）；**推送成功**：01:37–01:42 多次尝试因 `github.com:443` 连接重置/超时失败后保留本地提交；01:43 网络恢复，`git push origin main` 推送 `3e74eec..d0e0f72` 成功，`git ls-remote origin main` = `d0e0f72d31478a9a34f94d6dda31baf25be32d4d`；随后仅补充本段推送记录并再次推送（最终远端 sha 见最终回复）。
