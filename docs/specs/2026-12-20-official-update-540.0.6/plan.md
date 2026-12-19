# 2026-12-20 官方 540.0.6 巡检与升级方案

- 日期：2026-12-20
- Status: **已实施并完成验收**（验收结果见 `acceptance.md`；过程见 `progress.md`；报告见 `report.md`）

## 1. 版本与包取证（已完成）

- 01:10 查询：`appVersion = 540.0.6`，包地址 `…/poKgSqt2XxkAAAAAgDAAAAgAegz7AQBr`；
- 包发布时间：**2026-12-19 20:43:13（北京时间；GMT 12:43:13）**；
- 下载：包 3,149,149 字节，sha256 `639947e41f7df5267aed6c5d687a193486d119f4f1e982536c09c37f5611c65c`；`Manifest.xml appVersion=540.0.6`；
- `tar/game.js` 11,920,145 字节，sha256 `01f8a05e0cbf536d26f2b30908aee61d0fcb36f94c6d9a71cbf5c0b1dec1ea5d`；
- 资源 token `b7605`；数据 `g-data.970f2.text`，8,261,944 字节，sha256 `a17d366a0042f335b081250acccef9b8c3a994124f7006220f92db9b18ccc362`，**364 表**；
- 包内 18 个文件，仅 `game.js`、`modules.json`、`Manifest.xml`、`CERT.json`、`SIGN.json` 与整体 tar 变化；`tar/src/settings.69204.json`、`tar/api_permission`、`game.json`、`appConfig.json`、`_fileList` 与 531.0.25 相同；
- 证据：`runtime/tmp/official-540.0.6/`（`fetch.mjs`、`analyze.mjs`、`audit-and-diff.mjs`、`diff-code.mjs`、`audit-work.mjs`、`out-table-diff.json`、`schema-diff.json`、`method-diff.json`、`pass-snapshot.json`、`extract/`、`data/`）。

## 2. 代码面结论

| 项 | 531.0.25 | 540.0.6 | 结论 |
| --- | ---: | ---: | --- |
| 接口去重数 | 783 | 785 | **+2，0 删除，0 改名** |
| 新增接口 | — | `gs.actTidyRoom.testGameStart`、`gs.fmlRace.checkMbTakeTask` | 都不是自动化要发送的领取类接口，见下 |
| 接口出现次数 | — | 仅 `gs.actAntMoving.enter` 1→2 | 客户端多调一次，协议无变化 |
| 数据结构数 | 1,567 | 1,569 | +2（两个新接口的 IArg）；0 删除 |
| 既有结构字段变化 | — | 4 个结构各加 1 个字段 | 全部为加法，见下 |
| 契约审计（对 540.0.6） | true [] | **true []** | 现有契约接口全部存在 |
| 代码兼容审计（531→540） | — | **compatible []** | 0 条原因 |
| 代码自比（work vs official） | — | compatible [] | — |

新增的两个接口：

- `gs.actTidyRoom.testGameStart { batchId, rate, mapId }`：只在巧理花庭测试面板的调试按钮 `_tap_btn_testBegin` 里调用（手动输入关卡号），不是给玩家的正常入口；
- `gs.fmlRace.checkMbTakeTask { dstUid }`：公会竞赛里查某成员是否接了“新成员任务”（used by `fmlRace_newGiveTask` 开关分支），需要公会；不是领取。

4 个追加字段（无删除、无类型/序号变更）：

- `G.GS.fmlRaceIface.IArg_giveUpTask`：+`isKeep`（放弃公会任务时是否保留任务）；
- `G.IFmlRaceUsrInfo`：+`keepTaskCnt`（保留任务次数）；
- `G.IActTidyRoomMap`：+`totalGain`（巧理花庭关卡总收益）；
- `G.ICommonCfgContent`：+`fhapiUrl`（通用配置字段，客户端功能用，不影响自动化）。

方法级对比：`prototype.*` 方法 10,411 → 10,446（+38 新增、−3 删除、63 个改变）；新增/改动集中在巧理花庭小游戏（引导、拾取、飞入、暂存槽、结算）、城市邀请函页面（`_refAct/_refFlowerIds/_refPoster/_applyImg` 等）、公会竞赛保留任务（`_giveUpTask`、`getKeepTaskLimit`、`checkMbTakeTask`）。

分享链路：`G.UT.share` 函数（3,892 字符）与 531.0.25 **逐字节相同**；`gs.usr.share` 调用处上下文逐字节相同；分享主流程未改。

结论：**代码面兼容，不需要改现有自动化业务代码**；两个新接口都不是我们会用到的领取入口，故不加入 `automation-game-contract.mjs`（契约表含义是本工程会发送的接口，不是官方接口全集）。

## 3. 数据面结论与复核

- `auditGameDataCompatibility(1f288 → 970f2)` 首次结果：**manual-review**，唯一原因是 4 条 `row-removed:c_item:200005/200006/200007/200008`；`loaderAudit` 17/17 通过，花名 812；
- 复核这 4 行：在 1f288 中只有 `getWayText / getWays / getWayIcon / id`，**没有 name / name1 / sname / type / bType**（旧值：流芳花礼、时光召回 ×3；`getWays` 224–227，是获取途径编号）；它们不是可使用的道具定义；
- 全配置扫描（新旧各 364/363 张表逐行解码）：除自身行外，**没有任何表引用 200005–200008**；
- 判定：这 4 行是旧活动结束后遗留的「获取途径占位行」，移除不影响加载器、奖励、引用；属于已复核的安全移除；
- 处理（**新增通用规则，不是针对这 4 个 id 的特判**）：`c_item` 被移除行若满足「只含 `id/getWayText/getWays/getWayIcon` 且至少有一个 `getWay*` 字段」并且在全配置（新旧）中没有任何引用（排除自身行与 id 字段），则不进入人工复核；带名称/类型、或任何表仍引用该 id 的移除，仍走 manual-review；
- 实现位置：`work/flower-level-config.mjs`（新增导出 `listConfigTables`）、`work/game-data-compatibility.mjs`（新规则 + 全表引用扫描）；测试：`work/game-data-compatibility.test.mjs` 新增 2 条（安全移除 → compatible；被引用/带名称 → manual-review）；
- 重跑真实数据审计：**compatible，0 条原因**，17/17 加载器，812 花名；真实数据审计耗时约 8.1 秒（含 4 条移除的全表引用扫描）。

## 4. 配置变化（531.0.25 → 540.0.6）

- 表数 363 → **364**（新增 `c_actInvitation`）；总行数 46,110 → **46,149（+39）**；
- 25 张变化表 + 1 张新增表：

| 表 | 变化 | 说明 |
| --- | --- | --- |
| `c_actInvitation` | 新增 3 行 | 广州猎德一期两页（ld1 6 页 / ld2 3 页）+ 全局行；`res=9203` |
| `c_act` | +1 | 9203「广州猎德邀请函」 |
| `c_open` | +2 | `actInvitation`（开，lvl 1，主线 80001）；`sys_SmoothMode`（关，lvl 20） |
| `c_jump` | +2，改 1 | 290/291 城市邀请函/城市游园会 → `ActInvitationPanel`；289 场景 PWelfareScene→PActScene |
| `c_jumpCnd` | +2 | 200/201 绑定 `actInvitation`（actId 9203） |
| `c_mainIcon` | +2，改 1 | 6040 城市邀请函 / 6041 城市游园会（红点 `ldInvitation1/2.all`）；6039 文案 巧礼花庭→巧理花庭 |
| `c_medal` | 1 行改 | 35027 广州：活动期 12-22 09:00～2027-01-01 09:00（线下 12-31 09:00～01-01 09:00）；新增 `actArea=广州猎德` 与三档 `rwd`（金币/加速卡/花坊币/水滴） |
| `c_flowerCollect` | +1 | 140007「旅及八景I」（type 14 城市勋章收集，lvl 7，exp 7，奖励加速卡×50） |
| `c_flowerElvesTime` | +1 | 10006 期，2026-12-22 00:00 开始 |
| `c_flowerElvesBook` | +13 | 100205–100216 + 105018（冬至系列花灵图鉴，type 10006，series 2，主花 23738） |
| `c_flowerElvesBookDraw` | +13，改 3 | 222–234（periods 10006）；76–78 `noticeId` 1011→1064 |
| `c_flowerElvesPassTerm` | 1 行改 | 18 期仅视觉（bgImage/elvesScale/posX），无规则变化 |
| `c_flower` | 9 行改 | 23738–23740、23770–23775：属性/花灵/花田关联调整（对应冬至与玉律系列） |
| `c_fashionSuit` | 1 行改 | 10092：增加 `attrExt`、`flowerId`、`rate`、`specialValue`（时装属性/花灵联动） |
| `c_flowerArt` / `c_flowerVase` | 各 1 行改 | 313701 / 3137 显示坐标与比例调整（视觉） |
| `c_item` | +47，−4，114 行改 | +47：师徒 7（7179–7182 称号、8201 头像框、8592 头像、9049 聊天框）+ 累充 2（9048 聊天框、9509 名帖）+ 冬至系列 38（12 花 + 12 花灵 + 12 经验 + 2 隐藏）；−4：200005–200008 占位行；114 行改主要为获取途径/名称/描述（`getWays` 62、`name` 43、`desc` 35 等） |
| `c_actTidyRoom` | 124→64，64 行改 | 巧理花庭地图重做：-60 行、+`mapId`、−`$boxRange`，新增 27 个 mapId 数据 |
| `c_help` | +1，改 2 | +`sys_fmlRaceTask_save`（公会任务保留说明）；`actTidyRoom` / `actTidyRoom_box` 说明更新（巧理花庭新玩法） |
| `c_fmlRaceTask` | 10 行改 | 去掉 10 行的 `fmlRace_newGiveTask` 字段（昨日临时字段回退） |
| `c_msgCode` | +7，改 2 | +2047 雇佣文案、2553–2556（公会任务保留/退会/踢人）、5240/5241（流畅模式）；2520/2550 `%s`→`${sec}` |
| `c_share` | 6 行改 | 94–99 的 `openId` 收拢为 `share_actTidyRoom1/2/3`；其它 95 行（含 8–15、100、101）未动 |
| `c_sound` | +6 | 巧理花庭音效 504–509 |
| `c_actDrawUIInfo` | 3 行改 | 1006/1106/10006 界面坐标与公告号（无规则变化） |
| `c_card` / `c_chatBubble` | 各 +1 | 9509 累充名帖 / 9048 累充聊天框 |

- **与自动化直接相关且未变**：`c_shop_giftbag`、`c_orderRwd`、`c_orderFlower`、`c_orderCustomerNpc`、`c_benefitBox`、`c_task_dly`、`c_waterwheel`、`c_sign`、`c_flowerLvl`、`c_task_main`、`c_act` 原有行、`c_open` 原有行（`act_tidyRoom` 仍 `closed:1`）、`c_share` 8–15/100/101、`c_actDraw*` 数值与奖池。

## 5. 新功能/活动评估

| 内容 | 接口 | 奖励 | 次数/冷却 | 可实现性 | 工作量 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| **城市邀请函 / 城市游园会（9203，广州猎德）** | 无新增接口；页面 `c_actInvitation`，交互走活动控制器既有 `giftBuy(1,1)`（买礼包）；红点用既有活动 `giftRcd` | 静态表只有页面资源，没有奖励字段；礼包内容在服务端活动实例 `gift`；另有广州勋章 35027 三档奖励、旅及八景 140007（加速卡×50） | 活动期 12-22 09:00～2027-01-01 09:00；线下 12-31～01-01；礼包次数/价格由服务端定；测试号 12-20 快照 20 个在期活动里**没有 9203** | **低**：礼包是购买入口，勋章/打卡需城市活动或线下参与；未发现免费领取入口；当前活动未开始 | 小～中（若将来有免费礼包也要先确认资格） | **暂不接**；12-22 后若出现实例再评估 |
| **冬至·花灵图鉴 / 藏品盲盒（10006 期）** | 既有花灵图鉴/抽卡接口（无新增） | 13 个图鉴条目（12 冬至花灵 + 1 隐藏）、花灵经验、花坊币等；随机抽取/养成 | 12-22 00:00 起；抽取次数由道具与服务端账本定 | **低**：随机抽取/收藏，非「到达即领」，按 §18.1 不做 | 大（若做） | **不接** |
| **巧理花庭 v2 数据**（38/5605） | 既有 `gs.actTidyRoom.*`；`testGameStart` 仅调试按钮用 | 宝箱、积分（帮助说明：随机金币/元宝/珍珠/积分）；需玩收纳小游戏 | 活动未开（`act_tidyRoom` 仍 `closed:1`）；`c_share` 94–99 为活动内视频分享 | **低**：小游戏不能协议化 | 大 | **不接**；等开放后再看 |
| **公会竞赛任务保留/放弃改造** | 既有 `giveUpTask` 增 `isKeep`；新增 `checkMbTakeTask`（查询用，不领奖）；`IFmlRaceUsrInfo +keepTaskCnt` | 既有竞赛币/公会币/元宝；无新增纯领奖励 | 保留次数受等级/培养影响（帮助写明：30 级以下 3 次，30 级 10 次…）；冷却随等级；需公会 | 不做：测试号未入公会；属 PvP 竞赛操作 | 大 | **不接** |
| **师徒 / 累充外观**（师徒 7 件、累充 2 件） | 无新增接口/配置表；只新增物品与外观 | 称号、头像、头像框、聊天框、名帖 | 不涉及 | 不涉及自动化：无领取接口，来源是社交/充值 | N/A | **记录，不接** |
| **流畅模式**（`sys_SmoothMode`） | 无新接口；game.js 未见实现 | 无 | 开关关闭，lvl 20 | 不涉及 | N/A | **忽略**（配置预留） |
| **花之密令 / 花灵密令**（531 已评估） | 既有 `gs.flowerPass.*` / `gs.flowerElvesPass.*` | 免费轨 40 级；花之密令含 160 元宝 | 花之密令 4501 至 12-26 00:00；花灵相关 4601 至 12-22 00:00；登录同步仍无进度（需 `enter`） | 方案 Draft（`docs/specs/2026-12-18-flower-pass-claims/plan.md`） | 中～大 | **待确认**，本次未实施 |

## 6. 实施步骤与验证

1. 先补测试（2 条）并确认红：安全占位行移除应 compatible、被引用/带名称仍 manual-review；
2. 实现 `listConfigTables` + 审计规则，测试 14/14 通过；真实审计 8.1 秒通过；
3. 跑兼容门禁 7 文件 **47/47**、`tools/check-all.mjs`（语法 669、类型 0/0）、业务回归 5 文件 + 同步/发布 4 文件 **104/104**；
4. 更新 `work` 基线（game-pkg-latest / bin / latest-game-info / g-data.970f2.text / resources-config-b7605.json），与官方逐字节核对；重新跑门禁 47/47；
5. 控制台受控重启（用户 12-16 启动的旧进程加载的是旧审计代码，必须换新代码才能通过数据审计）：
   - 先确认 `/api/runtime` 空闲（`runningCount=0`、`activeTasks=0`、`active=null`）；
   - `POST /api/system/stop`（带 session token + instanceId）→ 200，`stopped=true`，端口关闭；
   - 受管后台任务启动 `bin\node\node.exe work\system\server.mjs --port=43722`（不加 `--open`，不带任何 `AUTO_CLAIM_*`）→ `/api/health` ready；
6. 通过控制台执行 `check` → `sync` → `recheck`：remote 540.0.6 → 数据 970f2 激活 → same；
7. 测试号实机：登录只读探测（8 请求）+ once 1 次；前后比对设置/状态；
8. 写报告、提交、推送、`git ls-remote` 复核。

## 7. 请求预算（实际）

- 官方包/数据/资源下载：只读，无账号业务请求；
- 版本查询/控制台 sync：使用测试号凭据走官方只读接口与本地审计；
- 实机只读探测：**8 个登录/同步请求**，无业务请求；
- 实机 once：**1 轮**（既有标准巡检流程，未加任何新接口、未改开关）；
- 测试号/主号设置文件前后 sha256 一致；主号未碰；无 `AUTO_CLAIM_*`。

## 8. 风险与待定

- 控制台现由本次会话创建的受管后台任务托管（`pwsh-02a4dd41ea3346f8`）；若会话结束后该任务被回收，用 `start-system.cmd` 重新拉起即可（无数据损失）；
- 城市邀请函活动 9203 当前无在期实例；12-22 后要看是否有礼包/免费资格；
- 冬至图鉴 10006 于 12-22 00:00 开始、花灵相关 4601 于 12-22 00:00 结束；随后花之密令 4501 于 12-26 00:00 结束；下次巡检注意换季；
- `flowerUpgradeError`（黄百合 23004 升 7 级，code 301 道具不足，黄百合精华 22004）：两版配置相同、历史日志出现过同类 301，非版本问题；自动化仅 1 次失败即停；
- 邮件 `$mail_hasPicked` 既有本地账本不同步；旧 `game-data-active.json` 遗留（低优先级）；
- 远端网络可能不稳定；推送后 `git ls-remote` 复核。
