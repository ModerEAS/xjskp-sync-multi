已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

# 在线资源深查：语义线索、缺失槽位与既有结论对照

- 共享任务：`task-250`；Timeline：`tree-4d8edd577e4b1db5` / `online-deep-content-audit-r78`。
- 性质：只读检查已经下载的公开静态材料，并把本轮观察写入本文件。未访问网络、未登录、未发业务请求、未启停程序、未读取实时账号状态、未改业务/默认/测试。
- 口径：文中“当前配置”只表示已下载的 active `541.0.24` / `f950a` 静态内容，“仅静态”不等于在期、已解锁、可领或到账。没有实时服务端资格结论。

## 1. 结论摘要

1. 库存不变：28,204 次尝试中成功 28,083 件、失败 121 件；成功字节 1,497,710,594。37 个 bundle script、37 raw config、37 expanded config、37 import pack 全部成功，native 成功 27,924；模块成功 48/62。
2. **最重要的纠正：14 个根模块的 404 是“直链下载槽失败”，不是本地没有代码。** active 公开包解出的 `game.js` 内嵌 61 个 `define(...)`，覆盖 `modules.json.main` 的 60 项；另两项以独立文件存在。14 个失败项全部可在本地 active 包找到（13 项内嵌，另 1 项独立文件，`game.json`/`game.js` 同时有独立文件）。详见 §4。
3. **最明确的新增细化是视频奖励 `shareId=24`。** active `c_share[24]` 为“折纸看视频”，`hasVideo=1`、`limitType=1`、`limit=1`，奖励为折纸×1＋水滴×10；客户端活动任务列表确实取 `c_share(24).award` 并显示 `paper_crane2`。work 只把它枚举为 `VIDEO_SHARE_IDS.activityTask`，不在默认启用的视频设置项里，也未在近期缺口文档查到 `shareId=24` 的专项核对。它仍是静态线索：活动5201是否在期、任务记录、服务端是否接受均未知，不能直接发请求。
4. 其余高词频的“福利”多数已有解释：七日/八日/十一日福利是不同活动签到控件标题；冬序铃歌、星辉映礼、新岁祈愿、田园奇趣等已在 12 月下旬缺口扫描/巡检中记为抽奖、好友互惠、付费或主线门槛未到。本轮把它们列为**已有线索复习/排除项**，不包装成新遗漏。渠道桌面/订阅文案仍只有静态依据，不能猜 API。
5. native 失败 107：102 个 resources 图片槽（14 个鲜花、27 个花艺品，共41个原始ID）、2 个花灵 spine 纹理、2 个 `dy_*` 渠道字体、1 个无路径匿名资源。102 个图片槽对应的资源在 active `c_item` 中都有定义并被花/花艺系统引用；其中 **3 个失败槽的 content hash 与已成功下载的其他资源相同**。有配置引用、有同内容副本，都不等于运行时自动能取到，亦不证明当前活动开放。
6. 可访问 native 中图片 23,305 个（PNG 22,031、JPEG 1,274，共1,332,004,954字节）；23,305 个文件头全部匹配对应 PNG/JPEG 签名。这里只做数量、目录与字节头静态清点，**没有逐图目视、没有图像内容理解、没有听音**。

## 2. 材料与可复核口径

- 下载账本：`runtime/online-game-resources/inventory-summary.json` 及 `download-modules.json`、`download-configs.json`、`download-configs-expanded.json`、`download-import-packs.json`、`native-<bundle>.json`。线上文本镜像保持在 `runtime/online-game-resources/by-host/`，本文只写仓库相对路径。
- active 服务端数据：`runtime/game-data/versions/f950a/g-data.f950a.text`，经 `work/flower-level-config.mjs` 的 `decodeConfigRows` 解出 369 表、46,557 行；active 资源配置展开文件为 `work/resources-config-aabc9.json`（与在线 expanded resources 同 sha256）。raw config 是 packed/压缩存储，不作为普通明文语义语料。
- 语言包：`resources` 内 `mo/zh/data/g-lang-text` 的下载副本，297,155 字节；JSON 为 `{ "$": {5712个键: 字符串值} }`，全部值为字符串。本文的短引均取自该包；文件名键就是客户端本地化 ID。
- 静态映射方法：把 37 份在线 bundle JS、37 份 expanded config、37 份 import pack 及本地 active `game.js` 内嵌模块切成 ASCII 标识符，再和 5,712 个语言键求交。5,712 键中有 4,521 个至少在所扫文本以完整标识符出现，1,191 个没有字面命中。**这是词形命中，不是调用图/可达性证据**：`free` 等短词会撞 JavaScript 关键字；字符串也可拼接、来自服务端模板或 JS 未覆盖的动态读取，所以“没命中”不能判死。
- 文本来源标签：`核心脚本`＝本地 active `game.js` 的 `common/game.js` 内嵌定义；`脚本子包`＝同文件内 `src/assets/scripts/game.js`；`imp:X`＝X 的 import pack；`cfg:X`＝X expanded config。import pack 里出现的是本地化键引用（ASCII键），不是已翻译的奖励句子；所以上轮“只抽中文串时 reward 关键词为0”不能推翻本轮命中。
- 证据层次：语言文案 < UI 控件引用 < active 配置奖励行＋代码分支。即使到第三层，仍未含实时服务端选项/账本；本轮对任何候选都没有做请求、录像、实机或到账验证。

## 3. 5712 键的语义盘点

### 3.1 词簇计数与主要归属

同一条可落多个簇，表中数不能相加。判定为键名或值含相应中文词；`归属`只列词形命中最多的几个来源，不是穷尽。

| 语义词簇（判定词） | 语言键 | 有词形命中 | 命中最多/代表来源 |
| --- | ---: | ---: | --- |
| 入口/活动（活动、福利、入口） | 162 | 128 | 核心脚本 44；导入:actDraw 30；导入:act 21；导入:sys 15；导入:base 9 |
| 福利字面（仅“福利”） | 16 | 12 | 导入:actDraw 6；核心脚本 2；导入:comm 2；导入:act 1；导入:welfare 1 |
| 奖励/领取（两词任一） | 433 | 349 | 核心脚本 125；导入:actDraw 70；导入:sys 41；导入:act 35；导入:actIP 29 |
| 免费/试用 | 31 | 25 | 导入:base 7；核心脚本 6；导入:act 4；导入:zoo 3；导入:sys 3 |
| 任务 | 78 | 62 | 核心脚本 34；导入:fml 16；脚本子包 6；导入:actDraw 5；导入:sys 5 |
| 签到/祈愿 | 14 | 12 | 导入:actDraw 6；核心脚本 3；导入:welfare 2；导入:sys 1 |
| 观看/视频/直播/预约 | 13 | 13 | 核心脚本 5；导入:base 2；导入:fml 2；导入:act 2；配置:resources 1 |
| 桌面/侧边栏/订阅/美团 | 49 | 45 | 核心脚本 29；导入:sys 8；导入:comm 5；导入:tt 5；导入:bl 5 |
| 抽奖/转盘/概率 | 132 | 102 | 核心脚本 32；导入:actDraw 28；导入:sys 14；导入:act 10；导入:actIP 7 |
| 邀请/回归/召回 | 111 | 100 | 核心脚本 56；导入:sys 19；导入:actDraw 16；导入:act 7；导入:actValentines 5 |
| 分享/赠送 | 56 | 44 | 核心脚本 12；导入:fml 10；导入:sys 8；导入:act 7；导入:actDraw 3 |
| 礼包/特惠/购买/商店 | 243 | 207 | 核心脚本 50；导入:draw 49；导入:actDraw 48；导入:sys 21；导入:act 21 |
| 收集/兑换 | 112 | 85 | 核心脚本 42；导入:sys 13；导入:actIP 11；导入:welfare 6；导入:act 5 |

补充计数：“奖励”单独305键、“领取”187、“活动”148、“任务”78、“免费”29、“福利”16、“观看”6、“视频”7、“签到”5、“试用”3。英文键中还找到抖音粉丝福利 `tt_follow_welfare1/2`（核心脚本）：`粉丝量达成%sW，持续7天后将关闭此活动！`、`活动将在…后关闭，请及时领取奖励！`；它们不落入上表“福利”中文词，旧报告已记录，资格仍未知。

### 3.2 语言短引如何落到 bundle / UI 控件

- `seven_day_welfare=七日福利`、`eight_day_benefit=八日福利`、`doublefes_3=十一日福利`的词形只落 `imp:actDraw`。在 actDraw 导入包实际是同一 `btn_sign` 类签到按钮的 `title`，分别伴随 `redCtrl=actSummer`、`actNational2025`、`actChristmas26`，`redKey`为相应 `sign.all` / `signAll`。所以“七日/八日/十一日”是具体活动签到标题，不是可无条件领七/八/十一日奖励；`actNational2025` 命名还是 2025 年旧内容，`doublefes_3` 对应 wgt title 与 `actChristmas26.signAll`。旧报告说主核心脚本无这些字面引用与本轮并不矛盾：它们在导入包 UI 数据里，由活动控制器状态驱动。
- `actLanternFes_txt1=灯会福利`、`actTeacherDay_8=七日福利`、`actAutumn26_9=每日福利`、`actChristmasSled26_2=十一日福利` 也是带活动前缀的标题；旧活动表与文案保留不能当本季新福利。
- `paper_crane2=看视频可领取`出现于 `cfg:resources`、`imp:resources` 和核心脚本；`paper_crane1`是解锁条件文案。与 active 行 `c_share[24]` 的合并证据见 §3.3。
- `wxDesktop_tips1..5`、`addDesktop_task_tip` 命中 `imp:comm`（部分还命中 `imp:tt`）：`添加到桌面`→`首次从桌面进入游戏`→`领取奖励`。`mt_tab_desktop`、`mt_title_desktop=桌面收藏`、`mt_tab_subscribe`、`mt_title_subscribe=订阅好礼`落核心脚本；`mt_get_reward`、`mt_floor2_subscribe_reward`、`desktopReward_enter_tip`落 `imp:sys`。详见 §3.3。
- `activityBenifits=活动福利`落 `imp:act`，实际是 `btn_gift` 的 title，带 `redCtrl=actGameMerge2`、`redKey=actGameMerge2.gift`、图标 `ico_game_merge2_hdfl`；不是通用福利页，指向田园奇趣。
- `dailySpecDiscount=每日特惠`落 `imp:sys` 的 `lbl` 标题，是促销字面；`officialLive_1=官方直播`/`officialLive_2=点击前往`落 `imp:sys`，只有直播入口；`official_welfare_act=官方福利活动`只命中 `imp:welfare` 的皮肤文本。三者均没有被证明为可领奖励。
- `freeTrial=免费试用`命中 `imp:comm`、`imp:welfare`，在 welfare 资源里邻近 `leftTime` 动态字段；`claim_free=免费领取`命中 `imp:base`（`btn_ad`／广告图标邻接）和 `imp:zoo`（`btn_ad` title）。只能确认是广告/试用/限时控件标签，无法从字面独立定位“哪个商品/哪次奖励”；旧报告列待人工核实，本轮仍不升格。

### 3.3 优先遗漏候选表（按可核查程度排序）

| 优先级 | 候选与定位 | 已证到的原文/字段（短引） | 条件与成本 | work／旧审计对照 | 明确未知 |
| --- | --- | --- | --- | --- | --- |
| **P0 本轮吃透的旧线索** | **视频 `shareId=24`「折纸看视频」**；活动 `5201`/`c_actPaper`，语言 `paper_crane2`、`c_share[24]` | `c_share[24]`：`name=折纸看视频`，`tag=sharingActPaper`，`limitType=1`，`limit=1`，`hasVideo=1`，`award=[[1312,1],[7,10]]`，`openId=share_actPaper`；`c_item[1312]=折纸`、`[7]=水滴`。核心：`c_share(24).award`、`getTaskItemList(5201)` 与 `title=mo.getLangText("paper_crane2")`。语言：`paper_crane2=看视频可领取`；`c_act[5201]=折纸寄思`。 | 客户端标为视频型且限1；若按该行发奖，一次得折纸1＋水滴10，是活动道具不是现金。核心代码把 `a[-3]` 的记录状态用于第一条任务；是否必须完成播放/领 token、账号是否在活动期、该行的按日刷新语义与服务端额度均未实测。 | `work/video-reward.mjs` 仅 `activityTask: 24, // 活动任务`；默认 `VIDEO_REWARD_SETTING_ENTRIES` 是 `8/15/9/10/11/13/14`，没有24。`work/video-share-line.mjs` 可另读旧环境变量 `AUTO_CLAIM_SHARE_IDS`；默认未见24，不能把“存在枚举”写成已默认启用。旧缺口文档已记折纸需金币、概率池，未查到24专项；旧报告仅说待核。 | 5201 是否在期、当前服务端是否还实现24、奖励到账/套用 `limitType`、是否与广告凭证绑定、活动道具的实际价值。**结论：仅静态，优先只读核实，不直接请求。** |
| P1 渠道条件，非通用请求 | **微信小游戏添加桌面任务**：`wxDesktop_tips1..5`、`addDesktop_task_tip` | `wxDesktop_tips4=3.首次从桌面进入游戏`、`wxDesktop_tips5=4.领取奖励`；`addDesktop_task_tip=完成添加桌面任务，领取丰富奖励`；`addDesktop=添加桌面`。偏好包 `comm/tt`。 | 需OS允许添桌面快捷方式，并从桌面图标冷进入；是否首次才算、奖励何物均未证。成本是桌面操作/入口条件，不是可重放的普通任务按钮。 | work `.mjs/.md` 对 `wxDesktop_tips`、`collectToDesktop`、`desktopReward` 等检索0命中；旧在线报告只做“渠道文案待核”。 | 当前渠道/宿主是否支持、用户是否已完成、有无服务端任务账本和可调用接口。不能猜 gs 接口，不因文案写“可领取”就自动做。 |
| P1 渠道条件 | **美团桌面福利/订阅好礼/二楼进入**：`mt_tab_desktop`、`mt_tab_subscribe`、`mt_get_reward`、`mt_floor2_subscribe_reward`、`desktopReward_enter_tip` | `mt_tab_desktop=桌面福利`，核心分支出现 `sdk.isEnabled("collectToDesktop")`；`mt_get_reward=每日从美团首页下拉二楼进入游戏，可领取丰厚奖励`、`mt_floor2_subscribe_reward=美团二楼订阅成功后可领取奖励`（`imp:sys`）；`desktopReward_enter_tip=需要从手机桌面进入才可领取奖励`。 | 依赖美团渠道SDK启用状态、从指定首页路径/订阅状态进入；每日次数、奖励项目、服务端同步均未知。非普通本地签到。 | 核心可见 Panel/页签字符串，但 `work` 对上述键/`MtAddDesktopPanel`/`MtSubscribePanel`/`sys_addDesktop` 0命中；旧报告已列文案，未证实资格。 | 当前账号是否美团渠道、订阅任务是否属于当前账号、实际奖励；不得据说明文案推断可发通用 `gs.*`。 |
| P2 仅字面，勿升格 | **抖音侧边栏/桌面签到、粉丝福利**：`sidebarSign_dy`、`tableTopSign_dy`、`tt_follow_welfare1/2` | 语言值`侧边栏签到`、`桌面签到`；粉丝文案短引见§3.1。 | 签到依赖抖音宿主侧入口；粉丝福利依赖粉丝量阈值和活动持续期。奖励、是否仍开、阈值变量均未知。 | 两个签到键在源文件中无标识符字面命中（可能动态拼接），不能把无命中当不存在；粉丝福利仅核心脚本文本，旧报告已记。 | 无服务端实时证据；不适用于未知渠道，不根据 `dy_*` 包名猜绑定关系。 |

说明：P0 的“遗漏”指**默认自动流程中的遗漏线索**，不表示已证明有可领收益；P1/P2 属人工确认清单，不建议转成网络试探。

#### 3.3.1 P0 的静态推导链（便于复核）

1. `c_share` 解出101行；id=24 一行独立存在，字段不是从其他分享行外推。`c_item[1312]` 描述为“在折纸寄思活动中使用，可以折成纸鹤领取奖励”；`c_item[1313]` 为纸鹤。
2. 核心活动任务列表的静态片段：取活动模板 `5201` 的控制器和任务记录 `taskRcdMgr.getMb(0)`，用 `c_share(24).award` 组装 `rwdList`，首行标题取 `paper_crane2`，状态由记录映射 `_ = a[-3]` 决定。它证明 UI/奖励来自该行，不证明你已有记录或可领。
3. 旧手册 `docs/specs/2026-12-09-gameplay-handbook/activities.md:356` 起把折纸寄思描述为金币3500/个买折纸→折成纸鹤→概率池/档位；`docs/specs/2026-12-16-auto-claim-gap/inventory.md:179` 列“未实现”、24组加权池、生产需金币预算。那些是旧快速快照；本轮 active `c_actPaper` 仍有 `$reward`、`$costMultiple=[1,10,50]`、`$allTaskRwd=[[1309,1]]`，不重新把概率奖写成稳得。
4. 当前默认视频设置见 `work/video-reward.mjs:144` 起；24只出现在 `work/video-reward.mjs:28` 的 `VIDEO_SHARE_IDS` 注释表。环境中是否人为填过 `AUTO_CLAIM_SHARE_IDS` 本轮未读；不推断用户配置。故准确表述为“代码有枚举、无专用默认设置项”，不是“全仓库没有24”。

### 3.4 已见但不应包装成新遗漏的福利/活动线索

| 线索 | active/静态证据短引 | 为什么不是新的必拿收益 | 旧证据与work对照 |
| --- | --- | --- | --- |
| 冬序铃歌（`5211`，活动季 `actChristmasBell26`） | `actChristmasBell26_12=铃歌进度达到指定值后，可领取鲜花“冬序铃歌”`；`actChristmasBell26_8=每次摇响冬铃都有概率获得以下一个奖励`；`c_item[1808]=霜华铃`描述“用于摇响冬铃领取奖励”，`[1809]=铃歌进度`。 | 要消耗铃/概率抽，不是无成本领取；即使另有活动视频 `c_share[100]` 给霜华铃1＋水滴10，也有活动入口/主线门槛。 | `docs/specs/2026-12-28-gameplay-gap-scan/systematic-sweep.md:69-74` 已逐条记 share100、在期日期及总入口 `act_christmas26` 未满足；不是本轮新发现，不重复立项。 |
| 星辉映礼/圣诞树互领（`5321`，语言前缀 `actChristmasSled26`） | `actChristmasSled26_44=无法领取自己分享的圣诞树上的奖励`（核心）；`输入他人分享码，参观圣诞树，领取礼物`；`每次映礼…必定获得`等抽奖字句。 | 好友共享/被领取、真实好友条件；同活动混抽奖（圣夜冰晶等）。不能由单号刷。 | `docs/specs/2026-12-28-gameplay-gap-scan/social-features-sweep.md:14-15,33-35` 已列红/仅提醒，work 0命中圣诞树相关；本轮仅补语言归包，不列可做。 |
| 新岁祈愿/花漾心愿（`actNewYearPray26`、`actFirstDay26`/召回） | `actNewYearPray26_3=点击祈愿获得奖励`、`_4=每次祈愿后，获得各项奖励的概率将会发生变化`、`_6=你用完所有祈愿次数`；active表有13行，元行 `$itemId=1800`（新岁祈愿抽奖道具）、`$probability=9000`；`c_item[1800]`不是通用货币。 | 随机抽奖且次数清空；旧缺口文档明确“付费抽奖，首抽免费，后3/6/8/12/18元”，所以不是免费领取遗漏。召回更只是旧活动返场机制。 | `docs/specs/2026-12-28-gameplay-gap-scan/daily-wish-animal.md:29` 与 `docs/specs/2026-12-24-official-update-541.0.21/config-diff.md:74-79` 已有价格核对；work 无 `NewYearPray` 命中。 |
| 田园奇趣（`6801`，`redCtrl=actGameMerge2`） | `activityBenifits=活动福利`控件确实指向它；`actMerge2_desc14=完成订单进度，可领取丰厚奖励`、`actMerge2_desc5=合成相同棋子，进行升级。点击打开宝箱。`；active有 `c_actMerge2Reward`91行、`c_actMerge2Order`18行。 | 要玩合成棋盘/完成订单进度，不是“活动福利”按钮一按即领；且旧巡检记总入口主线门槛未到。 | `docs/specs/2026-12-25-daily-inspection/report.md:46`、`2026-12-24-daily-inspection/report.md:44` 已记需主线 >800001、系二合棋盘小游戏；work无 `Merge2`。旧扫描已筛过，本轮不升级。 |
| 折纸寄思活动本体（`5201`/返场`5208`） | 见§3.3.1；`paper_fold_reward=每次折纸成功都有概率获得以下一个奖励`、`fold_paper_crane_reward=完成指令折成纸鹤, 即可获得奖励。`、`paper_crane_get_reward=纸鹤达到一定数量, 可以获得鹤寄星河！`、`origami_gift_pack=折纸礼包`。 | 本体是概率/达标活动，常规折纸要金币；不能把最高档奖或“礼包”字样当免费。只有本轮把`c_share[24]`单行与视频标题、默认未接的情况分清。 | 手册与旧缺口 inventory 已记；work无 paper/actPaper 实现命中。 |
| 七日/八日/十一日福利标题 | §3.2 的actDraw title、redCtrl、redKey。 | 都是某期签到/活动的标题；其中`actNational2025`明确旧年，其余需在期与账号记录，不能仅凭“七日”等词认作新七天登录。`doublefes_3`所挂 `actChristmas26`已属圣诞总活动，先受入口/在期条件及已有盘点。 | 旧报告:67-69仅记录字面；本轮补控件归属，未找到独立新奖励行。 |
| 抖音粉丝福利、通用免费/试用/特惠标签 | `tt_follow_welfare1/2`、`freeTrial`、`claim_free`、`dailySpecDiscount`等。 | 粉丝量/W/活动关闭时间均变量；免费试用无商品、免费领取无独立实体、每日特惠只是折扣文案，不能证明奖励或零成本。 | 旧报告:69；本轮查UI邻接仍不能升格。 |

## 4. 121 个未下载槽位追踪

### 4.1 14 个根模块：全部在本地 active 包有实体（关键更正）

可复核事实：

- 下载清单 `download-modules.json` 记48成功、14个404；`modules.json.main`共62项。
- `runtime/tmp/official-541.0.24/extract/tar/game.js` 为 12,084,649 字节，SHA-256 `2d0f2e199d6fb3cb68cf9dcbfb4b88b34707d634af2df649dcfca0c5851a4213`，与 `work/game-pkg-latest/tar/game.js` 相同。该文件不是“只做了壳”：顶层可枚举61个 `define("模块名", …)`，60个名字属于 `modules.json.main`，另1个为 `modules.json` 自身；其余2个清单项是独立文件。清单62/62均有实体。
- 14个失败模块中：`.mini-ide/project-ide.json`是独立存在的66字节JSON（只含IDE检查开关，不是玩法逻辑）；其余13个都能按顶层 `define("全路径名"` 找到内嵌定义。`game.js`、`game.json` 又各有独立打包文件。
- 因此不要再写“14个根模块缺失/只能靠未知CDN副本”。上轮报告把直链404记作下载失败没错；但本地tar只列14个外层文件、没展开内嵌定义，所以“本地只覆盖其中部分/缺顶层壳在线副本”的解释应被本轮覆盖：从可见 active 包看，业务脚本并未缺。
- 局限：本文没有在真实宿主加载这些模块，不能证明每个渠道适配器都实际执行；也没有重放在线 `index-541.0.24.js` 的加载路径。此纠正只断言本地内容存在与清单覆盖，不保证所有入口都能运行。

| 失败槽（相对包路径） | 本地 active 包内证据 | 角色判读与必要性 |
| --- | --- | --- |
| `.mini-ide/project-ide.json` | 独立tar文件，66字节；键为IDE的证书/域名检查开关 | IDE元数据，不参与奖励流程；无缺失 |
| `common/game.js` | 内嵌define，区间约6,922,115字符（在61定义中最大） | `game.json`声明的`common`分包根；游戏公共脚本，内容丰富。不是缺SDK |
| `engine-adapter.fe5ed.js` | 内嵌define，约14,683字符 | 引擎适配器；代码存在，是否当前平台走此分支未知 |
| `game.js` | 独立tar文件12,084,649字节；内含同名define约3,899字符 | 独立入口/引导层实体存在，不是404就没有 |
| `game.json` | 独立tar文件242字节；另有同名define约310字符 | 物理game.json声明两个subpackages：`jsplugins`根`src/assets/scripts/`，`common`根`common/`。清单/配置可读 |
| `gravityengine.mg.my.min.js` | 内嵌define，约111,658字符 | 重力引擎脚本；实体存在 |
| `index-541.0.24.js` | 内嵌define，约3,982字符；核心内还有引用/加载拼装 | 入口索引脚本；实体存在 |
| `main-ccb.js` | 内嵌define，约45,547字符 | 主CCB脚本；实体存在 |
| `modosdk-adapter-hmzfbxyx.min.js` | 内嵌define，约59,260字符 | 渠道SDK适配器；平台相关性未知，不能因名含SDK判非必需或可要求登录 |
| `myxyx_sdk_v4.8.10.js` | 内嵌define，约20,592字符 | 渠道SDK脚本；实体存在 |
| `pc_interactive_adapter.js` | 内嵌define，约238字符 | 很小的PC交互适配定义；未实跑，不凭短小判空实现 |
| `splash.min.js` | 内嵌define，约41,386字符 | 启动画面/启动流程脚本；实体存在 |
| `src/assets/scripts/game.js` | 内嵌define，约2,024,557字符 | `game.json`声明的`jsplugins`分包根脚本；实体存在 |
| `web-adapter.js` | 内嵌define，约71,512字符 | Web适配器；实体存在 |

注：字符数是按相邻顶层 `define` 边界度量（含包装段），用于证明非空实体，不等同压缩后文件字节或执行行数。两个未内嵌的清单项是 `.mini-ide/project-ide.json` 与 `src/settings.69204.json`，均在tar内；所以并非“所有模块都嵌在`game.js`”，而是62项全部可定位。

### 4.2 107 个 native：总表

| 来源/声明类型 | 数量 | 结果定位 | 能否判必需 |
| --- | ---: | --- | --- |
| `resources` · `cc.ImageAsset` | 102 | `mo/zh/dy/` 下 item_big、item、flower、sp；见§4.3 | 有active数据引用；运行是否走到对应显示未知 |
| `spine` · `cc.ImageAsset` | 2 | `mo/zh/spine/{23722,23726}/main` 的纹理槽；同路径atlas/bin已成功 | 同素材骨架已下载但缺纹理，若展示该素材则链不完整；是否当前活动必须用未知 |
| `dy_2002`、`dy_2004` · `cc.TTFFont` | 2 | 各自 `art/.../font_ui_cn`；只在这两个dy包脚本/配置/导入包引用 | 抖音/渠道包字体线索强；是否当前平台主流程必需未知 |
| `comm` · `<no-path>` 匿名 | 1 | uuid `b5475517-23b9-4873-bc1a-968d96616081`，hash `50145`，index200 | 无路径/无名、无业务字面定位；不能判是什么 |
| **合计** | **107** | 主/镜像探测清单均记404；失败记录只有路径、hash、uuid、type、tried，没有成功文件字节可哈希 | — |

### 4.3 102 个 resources 图片槽：全映射到 active c_item，并非孤儿

目录静态分桶（路径名来自 native 清单；后两处是不同目录，不是实际存在名为`flower/sp`的文件夹）：

| 槽目录/路径形态 | 失败数 | 对应原始ID |
| --- | ---: | --- |
| `mo/zh/dy/item_big/<id>` | 41 | 14个鲜花＋27个花艺品 |
| `mo/zh/dy/item/<id>` | 41 | 同上，各ID一张 |
| `mo/zh/dy/flower/<id>` 及 `_1` | 16 | 14个鲜花ID；其中`23719_1`、`23720_1`为额外变体 |
| `mo/zh/sp/<id>_2`、`<id>_3` | 4 | 仅`23722_2`、`23722_3`、`23726_2`、`23726_3` |
| **合计** | **102** | **41个唯一原始ID** |

- **type 11鲜花14个（48个失败槽）**：`23710水蓝虎耳草、23719九霄鸣鹤、23720云梦游麟、23721云汀绮阁、23722花霓玉辇、23723日映流金、23726岁寒凌波、23729嫣紫蝉花、23730翠影蝙蝠草、23731绛红蝙蝠草、23732澄蓝蝙蝠草、23752灿金玉凤花、23755绿绮孔雀草、23758金绡初恋草`。active `c_item` 中14个全存在，`getWayText=前往种植`、`getWays=[7]`；并被 `c_flower`（14个均参与）及部分等级/花瓶/花艺表引用。`c_flower`的`isZooEvent1`/`isHide1`仅作属性，不据此声称是当前活动专用（这两标志在表内分布很广，不能当独占证据）。
- **type 12花艺品27个（54个失败槽）**：ID连续 `313501..313527`。active `c_item`名均为`琉璃映雪`，desc为`花瓶可以搭配的花艺品`，`getWayText=制作花艺`；它们同时出现在 `c_item` 与 `c_flowerArt`。共同同名不是可领取证据，可作静态配置内容池的物料；为何细图标成批404未定。
- **当前有效性的准确层次**：这些ID不是下载清单凭空多出来的UUID，而是active `f950a`的`c_item`正常行，并被`c_flower`/`c_flowerArt`等引用；因此“无对应配置的孤儿资源”不成立。只能推到“最新静态配置仍有这些物料定义”。不能证明当前在期活动正展示、当前账号已拥有/可制作、或运行时一定报缺图。
- **在线文本中的路径引用**：按完整路径名搜索已下载在线文本，102个名字只在 expanded `assets/resources/config.aabc9.json` 命中（raw config为压缩包不在明文命中口径内）；没有把未逐一搜索的本地二进制臆称为无引用。active数据表才是它们与玩法关联的更强证据。
- **至少3个槽有同content hash的成功副本**（只读发现，未做文件替换/URL改写）：

| 失败槽（均为cc.ImageAsset） | 失败槽hash | 已下载成功的同hash文件（相对在线资源根） | 可说的与不可说的 |
| --- | --- | --- | --- |
| `mo/zh/dy/item_big/313501` | `ec272` | `assets/resources/native/8d/8d7208ce-4e51-5b1d-9f73-28dd8a63e7b4.ec272.png`，路径`mo/zh/dy/vase/3135`，25,526字节 | 两成功同hash文件实算SHA-256相同；失败槽是否运行时能改绑该UUID未验证 |
| `mo/zh/dy/item/23755` | `7d2f9` | `assets/resources/native/83/839e28fb-5cf3-5448-a2a8-ec1968877f85.7d2f9.png`（`item_big/10032`）及 `assets/resources/native/f7/f7f0d268-1780-5fbc-8550-8a31241a99c8.7d2f9.png`（`clothes/10032`），各14,638字节 | 成功两文件SHA-256一致；同hash其他uuid不等于失败路径自动可用 |
| `mo/zh/dy/item/313520` | `36c59` | `assets/resources/native/52/52d88e72-ab1a-5cd2-aea4-1026df8c1c9e.36c59.png`，路径`mo/zh/dy/item/301916`，6,387字节 | 同上；仅同hash跨资源证据 |

所以102个失败槽中，**3槽有同hash已下载副本，99槽未在native成功项中找到同hash**。失败记录没有文件字节，无法对“失败槽本身”算SHA；同hash只说明同一内容在别处有成功副本，不能宣称缺失请求已恢复，也不能作为改业务资源的授权。其余102中无重复UUID还成功；两个失败字体虽共享`26d7f`，native成功项中无该hash，故不适用此缓解。

### 4.4 其余5个 native 槽逐项

1. **spine图集缺失2**：`23722花霓玉辇`的ImageAsset index6275、hash`fc302`、uuid `f3726baa-06cb-5f8b-87d7-8b147241fab8`；`23726岁寒凌波`的index6382、hash`7f0a0`、uuid `f7c9d5ff-279c-53f0-a228-787e8f14eb64`。同路径`mo/zh/spine/<id>/main`已有`cc.Asset`的`.atlas`（7,842/2,531字节）和`sp.SkeletonData`的`.bin`（88,701/66,898字节），缺的是ImageAsset纹理。`assets/spine/config.d3007.json`确有这些路径；可判“素材链缺纹理”，不能判整个游戏不可玩或当前一定使用。
2. **渠道字体缺2**：`dy_2002/art/fonts/font_ui_cn`（index35）与`dy_2004/art/hud/font_ui_cn`（index230），均`cc.TTFFont`、hash`26d7f`，清单对`.ttf/.otf/.woff/.fnt`均404。名字在两份dy `index`脚本及其expanded/raw配置、import pack中出现，本地内嵌定义只在`assets/dy_2002/index.5b28d.js`、`assets/dy_2004/index.80c30.js`各有1次字面。它不是通用核心字体命中；命名和包归属指向dy渠道/HUD，但两包内有无字体替代、是否非必需、实际应使用哪种扩展均未知。两个uuid不同而hash相同提示同内容；无成功文件可做SHA核对。
3. **comm匿名缺1**：native清单bundle=`comm`，index200，hash`50145`，uuid `b5475517-23b9-4873-bc1a-968d96616081`，type=`<no-path>`；尝试21种常见扩展全404。expanded comm的`uuids[200]`压缩串`b5R1UXI7lIc7walo2WYWCB`，同串还在 actDraw/base/index/sys/tt/welfare/zfb/zoo 等expanded配置的UUID表中出现（共享uuid只是弱引用线索）。`paths`无对应条目、无名、无可读奖励短引；不能把它强行算成某张图或某个玩法必需。

### 4.5 “缺失”的归因边界

- 14根模块：主因是探测路径/打包形态（定义内嵌于`game.js`），本地包已有；不是内容缺口。
- 102 resources图：清单对应的是具体UUID的内容寻址文件，不是有配置行就应可直接GET；至少3槽已有同hash副本，剩余未下载原因未知（文件名/扩展/未发布/版本差/被裁剪均未证实）。
- 2 spine、2字体、1匿名：类别不同，不能用一个“CDN404”解释。同一运行期是否必需、是否平台差异或命名差异，没有实时启动证据；不得猜新域名/扩展再去试。
- 反向限制：这里只能认定“公开清单下这些URL没有成功副本”；不等于官方从无该内容，也不等于已证明全环境运行崩溃。

## 5. 可访问 native 的静态清点

### 5.1 扩展/字节类型

成功27,924件都来自native清单（另有模块/配置/导入包成功项不在此表）。

| 扩展 | 件数 | 字节 | 声明类型 |
| --- | ---: | ---: | --- |
| `.png` | 22,031 | 1,152,022,346 | cc.ImageAsset 22,024＋匿名7 |
| `.jpg` | 1,274 | 179,982,608 | cc.ImageAsset 1,274 |
| `.mp3` | 488 | 61,718,280 | cc.AudioClip 488 |
| `.bin` | 2,046 | 53,803,543 | sp.SkeletonData 2,046 |
| `.text` | 12 | 12,977,506 | cc.Asset 12 |
| `.atlas` | 2,070 | 9,984,377 | cc.Asset 2,070 |
| `.wasm` | 1 | 19,541 | cc.Asset 1 |
| `.plist` | 2 | 6,888 | 匿名2 |
| **合计** | **27,924** | **1,470,515,089** | — |

图片口径：`.png`22,031＋`.jpg`1,274＝**23,305**件，字节**1,332,004,954**（PNG1,152,022,346＋JPEG179,982,608）。逐文件只读首12字节：PNG八字节签名`89504e470d0a1a0a`全部22,031命中，JPEG前三字节`ffd8ff`全部1,274命中，读取错误0、错签名0。未解码全部像素，未逐张查看画面、未OCR、未做图像内容/版权判断。`.mp3`488件、61,718,280字节，只计文件，不存在听音结论；`.bin`2,046与`.atlas`2,070也只是下载计数，未判断每套素材质量。

### 5.2 按目录族静态分布

`路径前缀`是native清单的公开资源逻辑路径，不是本机目录；空路径是清单的匿名条目。

| 路径族 | 成功文件 | 其中图片 | 类型补充（件） |
| --- | ---: | ---: | --- |
| `mo/zh/*` | 27,138 | 22,555 | mp3 465；bin 2046 |
| `dy_2001/*` | 56 | 44 | mp3 7；bin 0；data等其余 |
| `dy_2002/*` | 48 | 43 | mp3 4；bin 0；data等其余 |
| `dy_2003/*` | 144 | 137 | mp3 6；bin 0；data等其余 |
| `dy_2004/*` | 344 | 341 | mp3 3；bin 0；data等其余 |
| `dy_2005/*` | 121 | 118 | mp3 3；bin 0；data等其余 |
| `fonts/*`、`effects/*`、`particles/*`、`textures/*`等根资源 | 60 | 60 | — |
| `wx_1001..1003/data` | 3 | 0 | `.text` 3件，各39字节 |
| `wasm/*` | 1 | 0 | wasm 1 |
| `<空>`（匿名） | 9 | 7 | png 7、plist 2 |

分项校验：`mo/zh`含27,138件（22,555图片），字节1,393,721,951；五个dy渠道目录合计713件（683图片），字节75,503,385；根字体/合成/粒子/纹理60件（60图片）1,258,276字节；匿名9件（7图片、2 plist）11,819字节；wx 3件117字节；wasm1件19,541字节。各分组合计=27,924件、图片23,305、总字节1,470,515,089。资源目录的静态计数不代表每张图都适合使用或应发布；未进行视觉质量、版权或全部像素解码审查。

### 5.3 逐bundle下载与结构总表

由分项manifest直接汇总；bytes是落盘实际字节，空值以0显示；“原生失败”即§4的107槽。脚本只有37个bundle index，不含另11个模块/引擎或完整内嵌核心。

| bundle | index脚本B | raw-config B | expanded-config B | import pack B | native成功 | native失败 | native成功B |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| dy_2002 | 75747 | 5506 | 11787 | 157818 | 48 | 1 | 2012747 |
| main | 74033 | 704 | 660 | 20101 | 0 | 0 | 0 |
| dy_2004 | 34958 | 36041 | 91457 | 496670 | 344 | 1 | 40162387 |
| dy_2005 | 29622 | 12933 | 29341 | 91936 | 121 | 0 | 4321498 |
| resources | 609 | 1002830 | 1753097 | 67006 | 20566 | 102 | 920810160 |
| dy_2003 | 20252 | 14571 | 33773 | 153027 | 144 | 0 | 27916890 |
| dy_2001 | 16753 | 6505 | 15616 | 488596 | 59 | 0 | 1093109 |
| internal | 8287 | 1433 | 1932 | 158554 | 0 | 0 | 0 |
| spine | 597 | 369536 | 902322 | 5753254 | 6572 | 2 | 472911791 |
| miniGame_wx | 4493 | 2069 | 2515 | 67050 | 3 | 0 | 117 |
| raw | 587 | 10536 | 19325 | 297868 | 64 | 0 | 1286144 |
| actLightSpeakers | 626 | 9043 | 13164 | 299813 | 0 | 0 | 0 |
| actValentines | 617 | 2051 | 2420 | 107506 | 0 | 0 | 0 |
| miniGame_com | 614 | 991 | 1029 | 15423 | 0 | 0 | 0 |
| actBigHeart | 611 | 6106 | 8371 | 236380 | 0 | 0 | 0 |
| actDunHuang | 611 | 4535 | 6098 | 254624 | 0 | 0 | 0 |
| actAnniv | 602 | 9625 | 13426 | 434437 | 0 | 0 | 0 |
| npcTrade | 602 | 2411 | 2998 | 106068 | 0 | 0 | 0 |
| actDraw | 599 | 46047 | 73984 | 2096065 | 0 | 0 | 0 |
| welfare | 599 | 7763 | 10967 | 322076 | 0 | 0 | 0 |
| actIP | 593 | 14797 | 20708 | 558378 | 0 | 0 | 0 |
| debug | 593 | 1255 | 1403 | 35990 | 0 | 0 | 0 |
| index | 593 | 1167 | 1372 | 34024 | 0 | 0 | 0 |
| base | 590 | 37117 | 54807 | 1675720 | 0 | 0 | 0 |
| comm | 590 | 14936 | 21800 | 458892 | 0 | 1 | 0 |
| draw | 590 | 3803 | 5012 | 329707 | 0 | 0 | 0 |
| fast | 590 | 1147 | 1388 | 32447 | 0 | 0 | 0 |
| act | 587 | 30054 | 43929 | 1339465 | 1 | 0 | 82 |
| sdk | 587 | 661 | 713 | 17441 | 1 | 0 | 82 |
| zoo | 587 | 15416 | 21454 | 594765 | 1 | 0 | 82 |
| fml | 587 | 17218 | 23765 | 739367 | 0 | 0 | 0 |
| npc | 587 | 2741 | 3236 | 88058 | 0 | 0 | 0 |
| sys | 587 | 39900 | 60415 | 1836758 | 0 | 0 | 0 |
| zfb | 587 | 1498 | 1627 | 32332 | 0 | 0 | 0 |
| bl | 584 | 674 | 649 | 7631 | 0 | 0 | 0 |
| tt | 584 | 1498 | 1643 | 23920 | 0 | 0 | 0 |
| wx | 584 | 788 | 846 | 11900 | 0 | 0 | 0 |
| **37项合计** | 281419 | 1735906 | 3259049 | 19441067 | 27924 | 107 | 1470515089 |

读表注意：native条目只集中在 resources20,668（成功20,566/失败102）、spine6,574（成功6,572/失败2）、dy_2001 59、dy_2002 49（失败1字体）、dy_2003 144、dy_2004 345（失败1字体）、dy_2005 121、raw64、comm1（失败匿名）、act/sdk/zoo各1、miniGame_wx3；其余bundle没有native条目，不等于未下载，只是清单无该项。脚本总量281,419B，主要28万仍集中dy_2002/main/dy_2004等；多数活动bundle index只有约600B的注册壳，不能据此判断活动无玩法：真正的公共逻辑在本地tar内嵌的`common/game.js`（约6.92M字符）等，导入包也可能只为UI数据。

## 6. 与旧结论的衔接及边界

1. **保留旧下载账本**：28,204尝试/28,083成功/121失败与总字节1,497,710,594不变；本轮没有新下载、未重算全量sha、未修改旧报告或清单。
2. **更正根模块解释**：`docs/specs/2026-12-28-online-resource-inventory/report.md`已正确记录14个直链404；但它基于“本地tar仅14外层文件”的历史判断不完整。active tar的`game.js`内嵌所有13个其他定义，62/62清单有实体，故“缺顶层/引导壳的在线副本”不能继续表述为本地内容缺失。原始404仍保留，不需要重试网络。
3. **语义扫描的进步与不足**：上轮是按字符串/中文值粗看，本轮按5712个语言键与脚本/展开配置/导入包/内嵌模块做词形索引，因此能定位“同一个签到按钮/活动福利按钮的redCtrl和redKey”以及具体share行。它不是完整执行追踪：4521键有词形命中包含变量名碰撞、1191键未命中可能由拼接/变量键产生；没有逐调用图证明可达。
4. **为何没有把26k文件逐一读**：native中约99.5%是媒体字节；本轮对23,305图片只作头签名/计数，对音频只计数；只读文本型JS/展开配置/导入包和内嵌核心所涉语义词。未OCR、未视觉逐图、未听音、未检查每个资源实际使用。
5. **资格证据分层**：本轮没有新的实时账号/服务端回包，不能把任何候选写成“当前可领”。引用旧文档仅是历史静态/旧巡检证据：冬序铃歌share100/圣诞/新年祈愿/田园奇趣等均有旧记录，资格条件未因本次离线分析改变。P0只多证了active行和默认设置缺口，仍需以后获授权的只读快照确认在期及门槛。

## 7. 结论与未做

- 已完成：37 bundle脚本/展开配置/导入包的结构、大小与语言键词形对照；5712键13个重叠语义词簇；优先候选与旧文档/work逐项去重；121失败的逐类追踪；native目录与23,305图片头校验。
- 优先新增可复核线索只有一项明显升格：**active `c_share[24]`「折纸看视频」=折纸1＋水滴10，已接入视频入口枚举但不在默认七项设置，且未证在期/可领**。它值得下一次只读资格核查，不值得直接发请求试探。
- 渠道桌面/订阅线索继续只作条件待核；圣诞/祈愿/田园奇趣/折纸活动本体均不是本轮新遗漏。所有“免费/福利/领取/奖励”字面都不等于可领。
- 本轮未做：联网、重新下载、账号或状态读取、登录、发请求、启动/停止任何自动化、实机、改业务/默认/测试、执行Git写操作。只写了本报告。根因、平台环境与资格未知项见各表，不填猜测。

<!-- 报告结束：task-250；只读深查产物。 -->