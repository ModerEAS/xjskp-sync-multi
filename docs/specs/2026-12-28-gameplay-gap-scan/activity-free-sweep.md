已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

# 活动中心 / 限时免费收益遗漏扫描（activity-free-sweep）

- 日期：2026-12-28（Asia/Shanghai）
- 角色：activity-reward-scout；共享任务 task-250（revision 6 已 claim）。
- Status：Draft，只读侦察；本次未运行游戏、浏览器、账号连接或网络请求，未启停控制台、未改代码/设置/默认/日志，未执行 Git 写操作。仅写本文件。
- 口径：中文名和数值来自最新可读静态配置与客户端源码；服务端模板或实际账本未知时明确写「未知」，不把可能值写成收益。下文只出现相对路径、配置行、接口名、函数名、计数和字符偏移。

> **后续更正（同日 `ledger-followup.md`）**：本报告第15/18/48/55/68行的等级40、主线4260001记录属于主号账本，不是测试号；经只读账本核对，测试号为 L20/520001，尚未到 590001/680001 门槛，花之密令、花灵密令、花开有券的「已过门槛」结论作废。有效活动数据指针经现有 resolver 核为 code 541.0.24 / data f950a；旧 `game-data-active.json` 的 522.0.8 属遗留冲突。以下只保留静态配置与接口线索，资格以 `ledger-followup.md` 为准。

## 1. 本次证据基线

- **最新静态配置**：`runtime/game-data/versions/f950a/g-data.f950a.text`（manifest：sourceCodeVersion 541.0.24、registeredAt 2026-12-28T11:07:30Z、compatible）。由 `work/flower-level-config.mjs` 的 `decodeConfigRows` 在内存中解码：**369 表、46,557 行**（`c_shop_giftbag` 0 行解码，不计入可得）；其中 `c_act` **177 行**。
- **最新客户端**：`runtime/game-code/versions/541.0.24-2d0f2e199d6f/tar/game.js`，12,084,649 字节、12,058,366 个 UTF-16 字符；以下 `game.js@数字` 为对该文件实测的 0-based 字符偏移。最新完整 tar 在 `runtime/tmp/official-541.0.24/extract/tar/`，仅 14 个文件。
- **在期实例快照**：`runtime/tmp/daily-20261225/pass-snapshot.json`，`capturedAt=2026-12-24T17:12:15.697Z`（北京 12-25 01:12），共 33 个 `actTot.tmpMap` 实例；这是仓库内最新可读的完整活动快照，**不代表 12-28 20:xx 的在期状态**（12-28 巡检明确因常驻运行未登录）。
- **最新运行摘要**：只按白名单读取最新 `runtime/status/<账号>/garden-status.json` 的 `updatedAt/accountLevel/mainTasks/cyclicNote`，不回显账号目录或原始对象：`updatedAt=2026-12-28 20:33:46`，等级 40，主线 `taskId=4260001/taskIndex=426`；`cyclicNote.phase=2、score=281、scoreLimit=265、naturalCompletion.enabled=false、receivedCount=0、pendingReceiveActions=0`。
- **当前实现去重依据**：`work/automation-game-contract.mjs` 的 94 个已登记接口，以及 `work/` 仅按候选接口名过滤的命中计数。

**结论先行**：旧《自动领取缺口盘点》点过部分入口，但当时没有证实战令映射；本次在最新客户端确认两条**已过解锁门槛、待按账本核对可领且完全未接入**的免费轨：**花之密令、花灵密令**（内部仅调用 `recvOneKey`，不买等级）。另外确认**花笺集芳的进度档 `recv` 未实现**（任务领取目前也未开）。花开有券等仍是已知但未做的季节性缺口；多个 welfare 图标对应的入口在最新 `c_open` 中 `closed:1`，只能列为待确认，不能报成可领。

## 2. 追加优先问题：动态加载 / 远程 bundle 静态拆解

### 2.1 本地包实际有什么

最新 tar 共 14 文件：`game.js`（≈12.08 MB）、`src/settings.69204.json`、`appConfig.json`、`modules.json`、`game.json`、`api_permission`、`_fileList`、`.mini-ide/project-ide.json`、一个 wasm、一个 spine 内存 bin，以及 4 张加载图 `image/bar0.png`、`bar1.png`、`bar3.png`、`bg.jpg`。**没有 index.html、没有业务 bundle、没有活动预制体/精灵图/图集本体**。

`src/settings.69204.json` 为 Cocos 3.8.6 构建；列了 37 个 `projectBundles`：`internal/main/resources/raw/comm/base/fast/index/act/actAnniv/actBigHeart/actDunHuang/actIP/actLightSpeakers/actValentines/draw/dy_2001..dy_2005/fml/miniGame_com/miniGame_wx/npc/npcTrade/sdk/welfare/zoo/actDraw/bl/sys/tt/wx/zfb/debug/spine`。其**打包默认值**是 `remoteBundles: []`、`server: ""`，`preloadBundles` 为 main/resources；但该 JSON 不含全部运行时覆盖值，不能据此断言运行期没有远程 bundle。

### 2.2 下载逻辑、路径模式和调用链

1. **项目配置**：`mo.PROJ.load`（`game.js@约7527190`）请求 `/project.json?version=<入口版本>`，若返回 `my` 则再加载自定义的 `my-project.json`（路径由前者给出）；从页面 URL 读 `srcUrlParam` 作环境覆盖。`remoteCfgEnabled/remoteCfgRoot` 的动态值不在本地包；运行时对象可能含环境/大区/OS 覆盖与加密字符串，**未回显任何值或主机**。
2. **bundle 解析/下载**：`cc.assetManager.loadBundle` 及 downloader（`game.js@约7199431`）有三支：通常 `assets/<bundle>/config.<bundleConfigVers||bundleVers>.json` + `assets/<bundle>/index.<bundleVers>.js`；若 runtime `remoteBundles` 命中则根改为 `<remoteServerAddress>remote/<bundle>`，config 与 `src/bundle-scripts/<bundle>/index.<bundleVers>.js` 随之远程取；subpackage 分支为 `subpackages/<bundle>/config...json`。仅 XHR 拉 config、downloadFile 拉资产；`loadBundle` 16、`loadRemote` 6、`preloadBundle` 3 次。
3. **嵌入的版本表**：`game.js@约7326033` 有 37 项 `bundleVers`、37 项 `bundleConfigVers`、37 项 `bundleJscVers`。例如 `resources: JS aabc9 / config d621c`，`act: b4e13 / c55da`，`actDraw: 36acb / 20b3a`，`welfare: 22ff3 / 84e06`，`draw: 2b2c1 / 730af`，`spine: d3007 / 76aa0`。这些是缓存版本哈希，不是会话凭据。
4. **启动资源数据**：`mo.R.fmtCfgPath`（`game.js@8048578`）把逻辑名加 json/bin/text 扩展；预加载器（`game.js@8054245` 附近）建 `langTextUrl=g-lang-text` 和 `dataUrlList=[g-data,g-data-dlg-main,g-data-dlg-evt]`。`mo.D.load`（`game.js@7735494`）在 `remoteCfgEnabled` 为真时给路径加 `remoteCfgRoot`，按 `zh` 语言、zone 改路径并取资源；否则也由资源加载器从网络/缓存读取。**这解释为什么只解出 tar/game.js 不会包含任何活动文案、g-data、图片**；`work/resources-config-aabc9.json` 只是已取回的 `resources` bundle 清单（20,668 条路径、20,668 个唯一路径名、20,669 个 uuid，未附位图），能读名称不能看图案。
5. **是否有 HTML/AJAX 页面**：静态命中 `iframe=0`、`EventSource=0`；`document.createElement` 24 次（可归类的 22 次：canvas 11、div 3、script 3、input 2、textarea 1、a 1、img 1），`innerHTML` 4 次（SDK 弹窗、字体探针、SystemJS），`document.write` 1 次只在 zlib 报错文案。主界面是引擎加载 prefab 后在 canvas/WebGL 渲染，不是远端 HTML 整页由 AJAX 插入；本地无入口 HTML，由宿主壳提供。动态 DOM 多属 SDK 提示/字体/调试/复制框，脚本加载器 `loadScript` 4、`createElement("script")` 字样 4。
6. **网络原语计数**：`XMLHttpRequest` 15（bundle/config/下载、HTTP 请求封装、项目配置、SDK 适配等）；`fetch(` 7（分享图、wasm、SystemJS import map）；`WebSocket` 19（集中在同一套 `WebSocket/WebSocketNet` 业务通道封装及相关定义，非 19 个地址）；`sendBeacon` 1（SDK/上报类代码）；`import(` 9（Cocos/SystemJS 引擎模块、wasm/spine 加载，不是业务 HTML 拉取）。未连接、未解析任何真实请求头/cookie/query。

**缺图的实际影响**：活动入口图标/面板底图/道具图标/页签/按钮（如 `mo/zh/ui/ui_act_redpacket`、`ui_act_actjycall`、`bg_act_actjycall_jiaye` 等；准确清单以 `work/resources-config-aabc9.json` 为准）都在这些未下载 bundle 中；本地看不到像素，只能按路径名和源码里的 `uiMgr.register/资源键`反查。故「文本未命中」只算未证实，绝不作不存在结论。

## 3. 已实现 / 已排除（不重复立项）

includes：签到 `gs.sign.*`；每日任务 `gs.taskDly.*`；福利宝箱 `gs.benefitBox.draw`；主线/周活跃/成就/成长之路/花艺三线；10 个既有视频/分享默认开关（含 `gs.shopGiftbag` 视频礼包）；为紫打call 每日免费 `gs.actYzCall.dailyRecv`（`work/act-yz-call-line.mjs`）；栈内已登记的 `actCyclicNote.enter/recvTaskRwd`、`actCyclicStory.enter/recvOrderRwd`。以上按契约只作去重，不代表所有分支都实机验证。

易误报的非候选：`4401 花灵双倍`（`PFlowerElvesDoubleRwdPanel` 只展示生效花灵和倒计时，无领取按钮/接口，是自动增益）；`share_ShopFreeDmd/Water` 等看视频礼包已在常规视频/分享范围；`c_antiFraudQA` 等下文列为 off 状态线索，不算已证实可领。

## 4. 遗漏候选（11 项）

### A1（P0，当前最优先）花之密令第19期·免费轨
- **证据**：`c_act[4501]`；在期快照 `tmpMap["45015000"]`，名称「花之密令第19期」、`ext.termId=19`、实例 `desc` 写「12.26-1.24」；`c_open.sys_flowerPass.cnd=[["$mainTask","590001"]]`、不 closed。最新状态等级40、主线4260001，已超过旧门槛。`c_flowerPass` `time=19` 40 行有 `freeReward`，另有 `payReward/addPayReward`。
- **接口/实现**：`FlowerPassBaseMgr.recv/recvOneKey`（`game.js@8861969`；`recvOneKey`@8862487，`gs.flowerPass.recvOneKey({bid})`）；`PFlowerPassPanel._onFlowerPassRecv@2415115` 在点可领免费奖励时调用 `recvOneKey(r)`；`PFlowerPassCell` 只对 `pay` 加锁。`work/` 无该接口、契约无 `flowerPass` → **未实现**。
- **次数/成本**：活动期一次性等级轨，不是每日独立签到；免费档领取不花元宝。满级 40 级，每日/挑战任务（`c_flowerPassTask`：10 条每日候选每条 50 经验，5 条挑战每条 400 经验，`$taskNum=5`）需做游戏行为，具体可达级数未知。付费 `payReward/addPayReward/buyLvl/unlock` 不碰。
- **奖励（配置面值，不等于已获得）**：免费 40 档合计 **金币460,000、水滴255、加速卡440、雇佣书35、花坊币275、元宝160**；实际以服务端已达成级与领取账本为准。
- **风险/顺序**：P0，纯领取免费档、金额确定但需防混入付费解锁。①只读最新同步/状态中 `flowerPassTot` 的 `bid/lvl/rwdMap.free` 计数，核是否已有可领；②只读 `actTot` 确认在期与 openMap；③不在此轮 enter/领取，待另行授权预算后才评估单次 `recvOneKey`；仓内 `recv` 的 `rwdType/lvl` 语义未证，不调用手动 `recv`。

### A2（P0）花灵密令第18期·免费轨
- **证据**：`c_act[4601]`；快照 `tmpMap["46015000"]` 名称「花灵密令二轮第六期」、`ext.termId=18`、接口/活动期文案 12-22～1-19；`c_open.sys_flowerElves.cnd=[["$mainTask","680001"]]` 不 closed（花灵密令本身无独立 c_open，面板还检查花灵系统）。最新等级40/主线4260001 已过静态门槛，是否已解锁花灵仍以同步为准。`c_flowerElvesPass` `time=18` 40 行有 `freeReward`。
- **接口/实现**：`FlowerElvesPassMgr` 设 `_ifaceName="flowerElvesPass"`、`_tmpType=4601`（`game.js@8871788`）；公共 `FlowerPassBaseMgr.recvOneKey` → `gs.flowerElvesPass.recvOneKey({bid})`；`PFlowerElvesPassLayer._onFlowerPassRecv@1422218` 同样由免费奖励点击触发。`work/` 无命中，契约无 → **未实现**。
- **次数/成本**：活动期一次性等级轨、免费领取零付费；另有 `payReward/addPayReward` 付费轨绝不动。满级40，任务推进成本/可达级数未证。
- **奖励（配置面值）**：免费 40 档合计 **金币310,000、花坊币320、加速卡55、水滴260、盲盒券1、天穹币30**；非保证现时全可领。
- **风险/顺序**：P0；不得调用 `buyLvl/unlock`。①只读最新 `flowerElvesTot.passMap` 中该 bid 的 lvl/免费领取集合；②核 `actTot`、花灵开放状态；③未授权只记录计数，不进入游戏界面点图标。

### A3（P0）花笺集芳第10期·进度档（区别于已写任务轨）
- **证据**：`c_act[4002]`；快照 `tmpMap["40025000"]` 名称「花笺集芳10期」，活动期 12-22～1-4，服务端模板 `boxes=[[1,60,"..."],[2,120,"..."],[3,265,"..."]]`。`ActCyclicNoteCtrl.recv@8896426` 发 `gs.actCyclicNote.recv({batchId,idx})`（`game.js@8896474` 字面量）。
- **奖励（快照服务端模板实读）**：idx1 门槛60→元宝80+花坊币350；idx2 门槛120→元宝200+加速卡600；idx3 门槛265→元宝600+`21712`×1（c_item名称「蓝高山圆币草」）。三档全领合计 **元宝880、花坊币350、加速卡600、蓝高山圆币草×1**；不是每个账号必达。
- **现状**：`work/cyclic-note-config.mjs` 的 `CYCLIC_NOTE_IFACES` 仅 `enter/recvTaskRwd`，契约亦无 `.recv`；**进度档未实现**。最新状态 `naturalCompletion.enabled=false`，任务领取本周期计数0；且 `score=281/scoreLimit=265`、`receivedCount=0` 只证明当前摘要，不能单凭 score 断言三档未领（需看进度 recvMap）。
- **次数/成本/风险**：活动期累计，档位每条一次；领取不花元宝；禁止直接完成/刷新/开槽/礼包/商店。**顺序**：①只读权威 `recvMap` 与模板 `boxes` 算可领 idx（不得只看总分）；②若有可领，记录 idx/奖励与已领；③不发送 `recv`，等获准后单独做预算和提前落盘方案。

### A4（P1，配置开放但最新快照未在期）花开有券
- **证据**：`c_open.act_flowerCoupon` 不 closed，门槛 `$mainTask>680001`（最新状态已满足）；`ActFlowerCouponCtrl`（`game.js@8996351`）实有 `gs.actFlowerCoupon.recv({batchId,tierId})`、`recvTaskRwd({batchId,taskId})`，`isFlowerCouponOpen` 还要 `getActiveActByTmpType(7601)`；12-25 的33实例中无7601 → 当时不在期，当前是否开放未知。
- **周期/次数**：每日任务池 `c_actFlowerCoupon` 7条+meta `$taskNum=5`；每日 00:00 本地重置；`hasRecvToday` 有已领/已出券即当天不可再领；服务端 `recvHours=[start,end)` 限时窗口，具体小时未知；`tierByLvl` 按账号等级档。免费但 **需完成游戏动作**，不是零动作纯领。
- **奖励**：配置面值（动作名按最新 `c_task_type`）：小动物互动3052×2→花坊币5；居民订单3006×65→水滴5；顾客订单3016×25→加速卡5；采集珍珠3023×4→**金币50,000**；花架售花3015×144→花坊币5；通用收获3002×192→水滴5；摘取鲜花3024×100→加速卡5。档位奖是**兑换券码/外跳**（`getVoucherCode/jumpUrl`，README旧证），面额/库存未知，绝不可打印 code。
- **现状/风险/顺序**：契约无 → 未实现。①先只读当前活动实例/服务器模板取 `recvHours/tiers`，若7601不在期立即止；②若在期，只读当天 `taskList/progress/recvMap/code` 计数与到点窗口，不生成/展示券码；③未来实现需每日限1档+时间窗+先领任务奖，失败冷却，避免误点外跳。

### A5（P1，开关开但快照未在期）助力家业
- **证据**：`c_open.actJyCall` 不 closed、`$mainTask>680001`（最新累计状态已过）；`ActJyCallCtrl.dailyRecv@8934164` 动态 `gs.actJyCall.dailyRecv({batchId})`，`_ifaceName="actJyCall"`；`c_actJyCall.$dailyGetItem=[1041,3]`（助力卡）、`$dailyMaxItem=20`。12-25 快照无7201 → 当时不在期。
- **次数/成本/奖励**：每日免费助力卡×3，按活动日内每日重置；投卡 `draw` 每档固定10张、不属本轮领取；额外「热度任务」奖在服务端模板，必须用 `gs.act.recv` 且任务列表/进度逐项读，金额未知。领取免费道具本身零付费；任务进度周期未证。
- **现状/风险/顺序**：`work/` 无 actJyCall → 未实现。①只读当前实例是否含7201及 `ext.actJyCallData.tdyCnt`；②若在期，只取每日免费一次并记录服务端账本，不调用 draw、不消耗卡；③任务奖须另读模板，不得凭旧赔率猜。

### A6（P1，当前静态开关关闭）玛玛花园每日免费
- **证据**：`c_act[5802]`「玛玛花园」，旧称妈妈来电；`c_actMamaCall.$dailyGetItem=[1047,3]`（猫爪灯牌）；`ActMamaCallCtrl.dailyRecv@8927353` 发 `gs.actMamaCall.dailyRecv({batchId})`；最新 `c_open.act_mamaCall.closed=1` 且无5802快照 → **当前静态不可作可做项**。
- **次数/成本/奖励**：开放时每日可免费领猫爪灯牌×3，每日重置；其余档位/商店奖在服务器模板未知；本次不投入、不抽。
- **现状/风险/顺序**：未实现。①只读最新 `c_open` 是否仍 closed 及活动实例；仍关闭就移出待办；②若以后开放，先读 `ext.mamaCallData` 的 `tdyCnt`/重置时间，再只领 dailyRecv 一次；绝不做 draw。

### A7（P2，开关开但快照未在期）红包雨
- **证据**：`c_open.act_redpacket` 不 closed、`$mainTask>250001`（最新已过）；`ActRedpacketCtrl.redPacketRecv@8925438` 发 `gs.actRedpacket.redPacketRecv({batchId,idx})`，`idx` 是当前时段下标。12-25 快照无5901。
- **周期/成本/奖励**：免费；时间窗、`freeNum`、奖池、飞走概率都在服务端 `actTot` 模板，静态未知。每日00:00 `tdyCnt` 清；错窗不累计。旧客户端有客户端随机「飞走」先判，不能绕过；是否服务端独立随机未证。
- **现状/风险/顺序**：未实现且不建议先自动化，涉及高频/概率/窗口错发。①仅只读快照/日志确认是否有5901及模板窗口、免费次数、奖励项名称；②有窗口时人工看规则；③在未验证随机门/次数账本前零请求。

### A8（P2，社交条件）公会红包
- **证据**：`ActFmlRedEnvelopeCtrl.pick@8944648` 发 `gs.actFmlRedEnvelope.pick({batchId,id})`；`c_redEnvelope` 配置三档内容88/188/388、数量范围及发布消耗金币，`$limit=40`；最新快照无5902。旧本证实需已入公会且由他人/活动产生可抢红包，先到先得、不吃每日累存。
- **成本/次数/收益**：抢免费但要公会、他人发红包/存量与手速，无法保证每日收益，不是固定签到；实际每包到账规则未在此重证，不能写确定单价。
- **现状/风险/顺序**：未实现，依赖他人资源与公会聊天/红点，不满足最大确定收益优先；不建议自动抢。①只读账号公会成员/活动实例是否在期；②不操作公会红包、不发送 pick，仅登记候选；若以后有明确公会存量再人工判断。

### A9（P2，历史模板在、当前快照未在期）活动官员固定档
- **证据**：`c_actOfficials` 20条 type1/2 各10档，`stageScore` 20,000～3,295,000；`ActOfficialsCtrl.recvGrpReachPrize@8641254` 发 `gs.actOfficials.recvGrpReachPrize({batchId,taskId})`；最新 `c_act.classify` 含3为0条、快照无积分地图，活动未在期。
- **奖励（最新静态严格合计）**：可解析奖励 **元宝10,000、金币6,050,000及礼包类若干**（20档合并）；105/205档 reward 含畸形 `[500]` 无法识别的元宝，不计入。旧攻略称组内共享分数：达标即可领，自己无需买礼炮；真实组分数/档位以服务端为准。每档一次、活动期有效。
- **现状/风险/顺序**：契约无 → 未实现。纯领取但当前无入口，没有固定可每日获得。①只读最新 `actTot` 是否出现 `officialsGrpScoreMap` 及实例；②有则读组分数对 `stageScore` 与 `recvMap` 计数；③只领已达标档，绝不 useItem/buyItem。

### A10（P3，资格与触发链未证实）预约奖励
- **证据**：`ReserveCtrl.checkRwd@8751056` → `gs.reserve.checkRwd({})`（`game.js@8751104`），仅在 `_onEnterGame` 收到 `notifyCtrl "reserve_refresh"` 事件后触发；无可见 UI 按钮，`c_reserve` 5个有奖档 `time=0/1/2/4/6`、对应 `mail=511..515`。最新 `c_rwd` 中没有 id511..515（与旧盘点说法不一致，需复核）；契约无 reserve。
- **成本/次数/奖励**：满足预约资格时一次性，非每日；5档配置合计 **元宝729**、水滴30/60/100、加速卡30/60/120/120/150、雇佣书10/20/40、花坊币50/120/150、护身符10、金币5k/15k/30k/40k/50k（对应档位详见 `c_reserve`）。资格条件（是否曾预约、注册渠道/时间）未知，不能当现有账号必得。
- **风险/顺序**：可能已由服务端邮件或现有邮件自动领取，不能称确定漏领。①只读最新同步是否有预约/通知标记及现有邮件账本/最近领取计数；②确认 `reserve_refresh` 是否自然到来及邮件是否送达；③未证资格和触发前不自行发 `checkRwd`，不重复领取。

### A11（P3，SDK/外部动作）游戏圈任务
- **证据**：`c_task_gameClub` 32条有效任务（另有meta），按 publisher1..5 分发；例：加入游戏圈→元宝10；浏览游戏圈30秒→日常宝箱1；评论/发帖/点赞给加速卡/花坊币/日常宝箱。`GameClubMgr.recvTaskRwd@约9030796` 发 `gs.gameClub.recvTaskRwd({taskId})`，源码在 `game.js@541604` 附近于 `sdk.isEnabled("gameClub")` 时才开。全部发布者行简单合计（非单账号可得）：元宝40、加速卡50、花坊币50、日常宝箱174、金币4000；各渠道只见各publisher子集，不能当单号总收益。meta `$signNum=14/$signTaskNum=4` 仅表明有签到类子任务，具体周期/账本未核。
- **成本/障碍/现状**：任务免费但需外部游戏圈 SDK、浏览/评论/发帖/点赞等真人/社区动作，部分需授权，可能需浏览器/小程序；契约未接入、work未实现。**不自动做社区互动**。顺序：①只读当前渠道/客户端是否 `gameClub` enabled及本地任务计数；②仅在人工可接受时走 SDK 页面确认资格，不抓 Cookie、不绕授权；③无该渠道直接排除。

## 5. 图片 / 资源线索与待确认项（不作已证可领）

资源清单中没有像素，以下仅为**资源路径名 × 源码注册键 × c_open/临时状态**的交叉线索；中文名来自 c_open，不能从图确认文案或按钮。最新 `c_open.isOpened` 明确 `if(a.closed||...)return false`（`game.js@8579594` 附近）。所有这些当前 `closed:1` 项不得写成现在能领：

- **版本更新有礼**：`mo/zh/ui/ui_versionrwd`、`PVersionRwdDlg`（`game.js@1250520`，资源键 `comm/dlg/VersionRwdDlg`）→ `Red_versionRwd` 的 `logic_rwd` 读 `sys_updateGuide`；`PVersionRwdDlg._tap_btn_receive` → `gs.usrExtra.recvVersionUpdateRwd({version})`@9029358。最新 `c_open.sys_updateGuide.closed=1`；奖励在服务端 `ext.rwd`（`PVersionRwdDlg` 读取，静态行没有 `rwd`），**未知**。用户若实际看到该图，请人工核对是否旧渠道/运行态 openMap 覆盖；本轮不请求。
- **防诈骗答题**：`ui_antifraud`、`bg_antifraud_bj`、`PAntiFraudDlg/PAntiFraudBanner`；`c_antiFraudQA` 11条问答、`gs.usrExtra.recvAntiFraudQARwd`@9029xxx，但 `c_open.sys_antiFraudQA.closed=1`；另有 `sys_preventScams` 不 closed 的纯防诈骗宣传入口（`ico_welfare_zp`），不能推断一定能领奖。奖励未知；打开静态 off，待人工看答题页是否运行态开放。
- **微博关注粉丝福利**：`ui_welfare_wbfl`+`bg_welfare_wbfl` → `Red_wbFans`（`game.js@580330`）检查 `act_wbFansReward`；`PWbFansRewardPanel` 从 `gameCfgMgr.getContent(15).wbFansData` 取 `termId/fansList/items/timeList/openIndexList`，调用 `gs.usrExtra.recvWbFansRwd({termId,rewardId})`@9029138；最新 c_open `closed:1`，奖励/时间纯运行时且无法看实图，不猜。
- **抖音直播粉丝福利 / 订阅复访**：`ui_tt_follow_welfare`、`ico_welfare_fans` → `act_ttFansReward`(closed=1)、`subscribe_tt`(closed=1)；客户端 `UsrExtraCtrl` 有 `updateTtSubscribe/recvTtFansRwd`（`game.js@9027701` 类内）。另有 `ttMoneyTask`（closed=1，`c_ttMoneyTask` 34行金币任务，需渠道）。是否可领、奖励均未知，当前只列线索。
- **直播预告 / 官方直播 / 官方活动**：`ico_welfare_live`→`act_liveTrailer` closed=1；`ui_live`、`ui_officiallive` → `sys_liveRecruit`/`sys_officialLive` c_open 均 closed=1；同目录有 `img_liverecruit_*`、`bg_live_zbyg*` 等图名。它们证明客户端有直播福利类界面代码/资源，但静态没有可领按钮、额度或当前链接；与既有 `2026-12-28-game-circle-livestream-welfare/recon.md` 的无实测结论一致。
- **玛玛花园/助力的图名佐证**：`s9g_act_actjycall_dk`、`img_act_actjycall_renw`、`img_act_actjycall_jiaye`、`img_act_redpacket_*`、`ui_act_redpacket`、`ui_act_flowercoupon`、`bg_act_flowercoupon_1`、`ui_act_ip_cardwelfare` 等路径存在；其中 IP 联动福利 `act_ip_cardWelfare` c_open 不 closed(要求>$mainTask800001，最新状态满足) 但未在12-25快照，仅可作下一轮候查，未纳入11项是因无可靠领取 RPC/奖励定义。
- **游戏圈/社区**：`ui_gameclub`、`img_gameclub_tk/gg01`、`bg_antifraud_bg` 外，`ui_forum_*`/`bg_welfare_wbfl` 等存在；`GameClubMgr` 和 `c_task_gameClub` 已列 A11；`c_forumTask` 7条超甜社区任务(SIGN_IN/LIKE等)未见纳入当前契约，须外部社区，仅列 SDK 类线索。
- **QQ卡券礼包**：`bg_qqcoupongift`、资源键 `ui/ui_qqcoupongift.sht`、`PQQCouponGiftDlg`（`game.js@924760`）读 `c_rwd[218]`：元宝188、花坊币288、金币2888，`mail=820`；`c_open.qq_couponGift`默认不 closed（门槛仅1级/主线>10001）。但未证它是否已自动领/邮件直发、只在哪条QQ渠道出现，不能断言漏领；待人工看 QQ 端福利弹窗后只读查邮件，勿自行请求。

**建议下一步最小验证（全部只读）**：先核 A1/A2 的最新同步包是否带 `flowerPassTot/flowerElvesTot.passMap` 及免费 rwdMap 计数 → 再核 A3 的进度 recvMap，三项即可量化当前可领；其次只读快照/状态确认当前是否出现7601/7201/5902/5901类实例；最后才把 `closed:1` 的资源线索交给能实际看游戏界面的人确认图标和文案。未授权不发送任何领取/进入请求，不把本次配置面值当到账。
