已读手册：AGENTS.md；docs/guides/workflow.md；docs/guides/automation.md；docs/guides/safety.md；docs/guides/code-gates.md

# 每日祈愿 / 小动物交流只读扫描（2026-12-28）

本次只读，未改业务代码/配置/默认/日志，未登录、未发请求、未截图、未动控制台/Git。口径：541.0.24、数据f950a（`runtime/game-data/versions/f950a/manifest.json:3-5,9`）；用`work/flower-level-config.mjs`解码369表。注意`runtime/status/game-data-active.json`仍是7eb77旧值，结论以f950a为准。

## 结论
- “每日祈愿”不是新系统：它是每日签到/签到抽签的s2界面，帮助id为sys_pray；文档和入口常叫“每日签到”（c_mainIcon#3005）、“签到抽签”（c_open#signLots）。现有自动化已实现且默认开；测试号今天00:06确实领到（日志见下），不是遗漏。不要另造调用或重发。
- “小动物交流”在369表、game.js、docs中无原文命中，不能判不存在；最接近是“小动物互动”任务与宠物抚摸（只加心情）。宠物需25级，测试号现20级，本轮不能实机核验；work无zoo实现，只在资源表盘点（`docs/specs/2026-12-23-resource-maximization/resource-atlas.md:147`）。

## 每日祈愿：已证规则
- 入口：c_open#sys_sign需mainTask 320001（约主线32步，`work/sign-claim.mjs:8-13`）；服务端openMap.signLots打开后，主界面3005换“每日祈愿”皮肤（`game.js:114`）。静态c_open#signLots是“签到抽签”closed:1，但客户端isOpened优先$usrTot.openMap（`game.js:149`）；12-09测试号快照openMap.signLots为closed:null,lvl:null,cnd:[]（`runtime/tmp/activity-sync-probe/probe-9905-dump.json:8355-8371`）。可见与否由服务端下发，不能只看closed；最新开放状态无快照，需实时账本。
- 免费每日1次；c_help#sys_pray：上线祈愿得当日运势签并按周期天数领奖，每周期30天，累计到档另领。普通签到调gs.sign.sign{patchDay:null}；补签花元宝（首5、每次+5、封顶20），不免费。每日c_sign#1..60一条rewards；全表静态合计元宝400/水滴760/金币200000/花坊币600（仅配置面额，不是现可领）。c_sign#-1累计档7/14/21/28天分别水滴60/花坊币100/加速卡100/元宝100。无活动倒计时；c_sign.rewards_seven是$sevenDayOpen=270001的七日签到，另事。
- 签文不是第二份奖：c_signLots只有title/content1/content2，无reward；运势弹窗iid/count仍取c_sign.rewards（`game.js:114`）。_signSkin2与普通签到同调signCtrl.sign(null)（`game.js:114,149`）。未发现第二条祈愿领奖接口。
- 自动化：claimDailySignReward/claimSignGradeReward默认true（`work/automation-settings-defaults.mjs:99-102`），白名单只发patchDay:null并拒绝付费补签（`work/sign-claim.mjs:15-23`）。9905日志`runtime/logs/<测试号>/auto-plant-20261228-000547.log:478`：dailySign/gs.sign.sign/{patchDay:null}，reward itemId:1 count:20，err:null（12-28 00:06北京时间）；20:52的`auto-plant-20261228-205214.log:935`：signedToday:true、candidateCount:0。12-25隔离门confirmed（`docs/specs/2026-12-23-resource-maximization/sign-claim-gate-progress.md:3,82-87`）。

## 小动物：已证与候选
- 静态c_open#zoo：标题“宠物”，描述“萌宠相伴，欢乐互动”，lvl25，无closed；测试号accountLevel.level=20（`runtime/status/<测试号>/garden-status.json:4217`），达不到；主号不碰。work无zoo代码。
- 原文未找到“小动物交流”。最贴近：c_task_type#3052“小动物互动”；c_task_dly#30520001“和小动物互动${value}次”，value[2]（`docs/specs/2026-12-08-official-update/config-diff.md:244`已记固定2次）、奖励经验800+金币800+活跃分15；c_task_roadGrow#30520001“小动物互动1次”给金币2000、成长积分2。它们都是任务完成后领，不是抚摸直接发奖；仍要看当天任务实例、进度、是否已领（daily-task-state不能当实收）。
- 抚摸gs.zoo.strokePet：入口判据含isTouch、moodValue<$moodMax1(85)、无strokeCdTime冷却；回调显示心情增量和爱心，未发现奖励字段/接口（`game.js:114`）。提示c_msgCode#3211“抚摸可增加的心情已达上限”、#3228“让宠物歇歇吧，%s后再来”、#666“当前状态无法抚摸”。未找到固定每日次数；c_zoo的$stroke=5、$strokeTime=600、$strokeTimeCd=3600语义待证，不能当奖励上限。没发现消耗道具/货币。
- c_zooEvent共196行、112行带reward1（如#1001引导事件=元宝100）；受状态/条件/权重影响，部分处理走isShareVideo/分享（`game.js:114`），不能加总当每日稳拿。visitZoo/feedOtherPet只访宠/喂食，未见奖励；纪念品recvSouvenirRwd需已收集纪念品，本轮无账本。

## 图片/资源线索与待确认项
最新资源索引`runtime/game-data/candidates/my76agiu-5df93211-e63e-44f1-abc2-384be78fbc15/resource-config/resources-config-aabc9.json:1`有路径：mo/zh/ui/ui_sign2、mo/zh/ui/img_sign2_qian、mo/zh/ui/bg_sign2_bj、mo/zh/ui/ui_sign、mo/zh/dy/audio/pray_daily；宠物mo/zh/ui/ui_zoo、mo/zh/ui/ui_act_zoo。客户端字样：SignDailyPanel_s2、SignDailyFortune1Dlg、skel_pray、wgts/zoo/ZooYardPanel.prefab、wgts/zoo/dlg/ZooEvtDlg、wgts/zoo/dlg/ZooAttrInfoDlg、wgts/zoo/ZooVisitMenuPanel、wgts/zoo/comp/ZooFondleTip。索引含mo/zh/data/g-lang-text，但未找到可供核对上述签到/宠物UI的本地截图/图集像素，无法看图读字；“小动物交流”可能就是图中“互动”或“抚摸”。这些是人工看图候选，不是规则证据；请补脱敏截图或确认按钮。

## 优先级、最小安全验证、未知
- P0复核每日祈愿“已覆盖”：先只读$usrTot.sign(lTime/doneCount/patches/gradeRecord)与openMap.signLots；已有今日成功事实，不得重发。若另时账面signedToday=false，才走已验证的AUTO_ONLY=sign-claim普通签到门：仅9905、一次gs.sign.sign{patchDay:null}+至多一次gs.usr.lazySync配对、间隔≥3秒、先落pending、前后快照；预算一次、0元宝；不碰付费补签/累计档/七日签。
- P1若图确认是“小动物互动”任务：先0请求对taskTot.dly/roadGrow进度与已领；要等测试号到25级、有状态且任务实例在再定预算。P2抚摸/事件/纪念品：只有心情或随机条件收益，不是直接可领，低优先，不建议先做。均主号零操作；本次0请求。
- 未知：当前实时openMap/宠物账本、c_zooEvent真实概率与到账、$strokeTime*语义、互动任务实例。另`c_actWishTree`（许愿树）及敦煌九色鹿“许愿灵树”仅词面命中，未见与每日祈愿同接口，不作候选。别混同：新岁祈愿/花漾心愿c_actNewYearPray26是付费抽奖（首抽免费，后3/6/8/12/18元；`docs/specs/2026-12-24-official-update-541.0.21/config-diff.md:74-79`）。
