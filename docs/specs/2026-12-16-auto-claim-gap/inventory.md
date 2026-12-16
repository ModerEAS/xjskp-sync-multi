# 游戏内「可自动领取」入口全量盘点 × 自动化缺口（只读）

- 日期：2026-12-16
- 范围：`work/` 业务代码、`work/system/` 设置与日志规则、`work/g-data.899f0.text`（当前激活静态配置，530.0.16）、`docs/specs/` 既有侦察与实机报告、9905 的历史运行日志。
- 代码事实以**当前工作树**为准（工作树里已有其它任务留下的未提交改动，本报告只读、未改这些文件）。
- 约束：**只读**。未改任何业务代码/测试/配置，未跑实机、未连账号、未启停控制台、未执行 git 写操作。本文件是唯一写入产物。
- 数据口径：收益数字以**当前配置实解**优先（`findConfigTable` + `decodeConfigRows`）；配置取不到的，引用既有文档并标注；两者都取不到的写「未取到数值」并给依据。历史文档的旧数字（配置改版前）会注明差异。
- 账号口径：实机证据全部来自 9905（`2088000000000001`）；主号 `2088000000000002` 未被本报告触碰。

---

## 0. 一页结论

### 0.1 总览

| 分类 | 入口数（本报告条目） | 已实现自动领取 | 未实现 | 明确不做/客观不可做 |
| --- | ---: | ---: | ---: | ---: |
| 签到 / 邮件 / 福利 / 每日 / 主线 / 任务成长 | 18 | 11 | 5 | 2 |
| 花艺 / 花灵 / 通行证 | 8 | 1（花艺三线） | 6 | 1 |
| 订单 / 里程碑 / 视频单 | 7 | 5 | 1 | 1 |
| 看视频 / 分享 | 12（9 个日常入口 + 3 类其它） | 10 | 1（活动分享位 89~100） | 1（触发/关闭型 share） |
| 资源（水车/水滴/珍珠/材料/花架/公会土地） | 9 | 9（其中 1 项默认关、3 项 9905 条件不满足） | 0 | 0 |
| 公会 / 社交 | 12 | 0 | 6 | 6 |
| 活动面板 | 20 | 3（为紫已做、花笺/莳花默认关） | 16（含蝴蝶兰首抽候选） | 1（小游戏/抽奖） |
| 系统赠送 / 渠道 / 其它 | 12 | 0 | 6 | 6 |
| **合计（约）** | **98** | **39** | **41** | **18** |

> 计数说明：同一接口下多条领取线（例如花艺 type 11/12/13）合并为一行；「明确不做」含付费、抽奖、需真人、需篡改游戏过程、渠道 SDK 不可用、死接口、服务端直发、手工兑换码。数字按本报告表格逐行统计，不追求与旧文档一致。

### 0.2 五条关键结论

1. **用户点名的入口里，真正「已经做完并实机领到过」的是：每日签到、花艺三线、为紫打call、升级弹窗分享、珍珠视频、双倍金币、水滴补领、商城礼包元宝、福利宝箱、每日任务、主线任务、水车、珍珠每日免费、花架收金币（历史一次）、居民视频单（历史链路）。** 其中签到/花艺/为紫是 2026-12-16 新默认开批次里验到实际到账的；邮件、周活跃、成长之路宝箱**没有验到实际到账**。
2. **「可纯领取、零动作、还没做」的最大两块是系统任务 173 条（865 元宝 + 11489 经验）和成就 17 条（17 个花种/花瓶，0 元宝）。** 系统任务当前卡在「登录同步包没有 `taskTot.sysMap`」这个硬前提上；成就有 `taskTot.ach` 账本，确定性更高、但收益不是元宝。
3. **活动面板仍是最大未开发面。** 按当前配置实解，活动官员 20 档共 **10000 元宝**（严格解析会因 `[500]` 坏行少 1000）、公会红包单包 **88/188/388 元宝**、卡册/折纸/百花成蜜/碎玉成瓶/花开有券/九色灵鹿都各自有「服务端算好、点一下就领」的档位；确定性从「有分就能领」到「要活动在期 + 他人配合」不等。77 个只继承通用 `recv` 的活动是一份代码吃一片的候选，但 `idx` 语义要逐个分派。
4. **「已实现但没验到/默认关」的清单比实现清单更需要盯：** 邮件（默认开，9905 同步包无 `mailTot`，0 次领取）、周活跃（默认开，活跃度 60 < 100）、成长之路宝箱（默认开，积分未知）、首次制作花艺分享（默认开，58 次 `no-candidate`）；等级奖励 2 项默认关，且 `gs.taskSys.recvLvlRwd` 当前返回 `$act_unOpen`、登录包没有 `sysMap`；`gs.roadGrow.recv` 登录包不带 `recvMap`，开着也永远不会自动发请求。
5. **已实现链路里还有 3 个「能领却长期没领」的默认值问题：** 花架 `flowerRackTargetArtId=null` + `flowerRackAutoSelectTargetArt=false` → 花架 0 动作（历史文档估算 62784 金币/轮）；材料商店午夜免费刷新默认关（每天 3 次免费刷新闲置）；珍珠 `pearlHireItemReserveCount` 新默认 5、但 9905 旧设置仍是 100 → 珍珠线长期 0 雇佣。另有水车「收 1 桶后因水滴未同步停发」的已知缺陷。

---

## 1. 判定口径

### 1.1 什么叫「可自动领取」

1. **纯领取**：接口只需要 `recv/pick/draw/share` 之类动作；不要求先在游戏里做某个动作（收货、做花艺、派遣、点赞、投道具）才能产生可领项。活动档位奖只要「进度由服务端算、客户端只点领取」就算纯领取，即使进度来自日常玩法。
2. **需动作**：必须先做生产/消耗/社交动作（制作花艺、派遣花灵、公会捐献、点赞、投活动道具、完成订单）。这类不算「可纯领取」，本报告单列。
3. **明确不做**：付费、抽奖（负期望或需代币）、需要真人好友/公会成员配合、需要篡改游戏过程（小游戏自算分 `gameSync`、自动答题）、渠道 SDK 在 PC 端不可用、死接口、服务端直发无需领。

### 1.2 默认开判定

- 新功能以 `work/system/profile-settings-defaults.mjs` 与 `work/automation-settings-defaults.mjs` 的 `DEFAULT_PROFILE_SETTINGS` 为准；实际生效还经过 `work/automation-settings-normalize.mjs`。
- 老链路以 `work/inspect-garden-dryrun.mjs` 的 `process.env.AUTO_*` 为准：`AUTO_HANDLE_*` / `AUTO_SUBMIT_*` 等默认开（只有显式 `0` 才关）；7 个看视频奖励的历史 env 默认关，但账号设置层已于 2026-12-16 全部改成默认开，账号设置优先。
- 「默认关」分两种：① 代码/用户明确默认 false（需要显式打开）；② 开关默认开但**条件不满足**（账号没公会/没邮件/活跃度不够），后者不是默认关，是空转。

### 1.3 实机验证证据等级

| 等级 | 含义 | 本报告写法 |
| --- | --- | --- |
| 实机到账 | 日志有成功领取记录（含 items/奖励名） | **已验证（到账）** |
| 实机请求成功但无到账字段 | 接口返回 ok，但奖励不体现在背包差值（如 buff） | **已验证（接口受理）** |
| 实机尝试未成功 | 有请求、但服务端业务拒绝/账号条件不满足 | **尝试过，未验证到账** |
| 仅单测/静态证据 | 只有测试或客户端/配置证据 | **未实机验证** |
| 零请求 | 账本未知/开关关闭/无候选，根本没发 | **零请求（原因）** |

> 9905 日志统计口径：`runtime/logs/2088000000000001/auto-plant-*.log` 全量扫描；正文引用的次数是 step 计数，不是奖励件数。

---

## 2. 全量清单

> 列说明：**默认** = 生效默认（开/关/条件）；**验证** = 9905 实机证据；**收益** = 当前配置实解或文档实解，取不到写「未取到数值」。

### 2.1 签到 / 邮件 / 福利 / 每日 / 主线 / 任务成长

| ID | 入口 | 协议接口（iface） | 实现（文件/函数） | 默认 | 实机验证（9905） | 收益（实解） | 前置 / 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | 每日签到 | `gs.sign.sign {patchDay:null}` | `work/sign-claim.mjs` `runSignClaimRound` → `work/sign-line.mjs` `claimDailySignOnce` | **开**（`claimDailySignReward`） | **已验证到账**：`signClaim` 1 次；12-16 第二次 `今日已签到` 零请求 | `c_sign` 60 天周期共 **400 元宝**（20 个偶数档 ×20）；另水滴/金币/花坊币 | 主线第 32 步（`c_open.sys_sign` 门槛）；付费补签被白名单钉死为 `patchDay:null` |
| S2 | 累计签到 7/14/21/28 天档 | `gs.sign.recvGradeRwd {gradeIdx}` | 同上（`claimSignGradeReward`，跟随主开关） | **开**（跟随 S1） | **未验证到账**：日志只有 `signClaimPlan`（day 3 / total 2），没有累计档领取记录 | `c_sign.$gradeReward`：7 水滴60 / 14 花坊币100 / 21 加速卡100 / 28 **元宝100** | 累计天数来自 `$usrTot.sign.doneCount+patches.length`，`gradeRecord` 防重 |
| S3 | 连续 7 天签到（活动） | `gs.sign.sign_seven {day}` | **未实现**（契约已登记，`sign-state.mjs` 只记录不发送） | — | 零请求 | 文档实解 `c_sign.rewards_seven` 合计 **元宝288** + 水滴155 + 加速卡75 + 花坊币188 + 金币107776 + 材料 | 需 `$sevenDayOpen=270001` 活动开启；渠道/活动期敏感 |
| S4 | 邮件附件（系统/补偿/活动结算） | `gs.mail.pick {msId,allId}`（`getList` 只补拉；`read/oper/del` 不发） | `work/mail-line.mjs` `autoClaimMails` + `work/mail-state.mjs` | **开**（`claimMailRewards`） | **零请求（未验证）**：日志 `mailPlan ok:false mail-list-unavailable` 37 次，`mailSkip` 20 次；没有一次 `gs.mail.pick` | 当前 `c_mail` 365 个模板（旧文档 298）；`c_rwd` 带 `mail` 分组附件，单笔最高元宝 **7200**（`c_rwd#327`），另有 6000/3000 | 附件过期即删（主流 168h、冲榜 720h，当前配置最长 8760h）；领前过经验布防（`mailClaimRespectExperienceGuard`） |
| S5 | 福利宝箱 | `gs.benefitBox.draw {}` | `work/benefit-box-line.mjs` `autoReceiveBenefitBox` + `benefit-box-state.mjs` | **开**（`AUTO_BENEFIT_BOX` 默认） | **已验证到账**：`benefitBoxReceived` 55 次 | `c_benefitBox` 105 行加权池：元宝 2~12、水滴、金币、加速卡、花坊币；`$boxMax=8`、`$boxCd=3600` | 服务端 `drawCnt/resetCntTime` 账本；失败 10 分钟冷却 |
| S6 | 每日任务单条 | `gs.taskDly.recv {id}` | `work/daily-task-line.mjs` `autoHandleDailyTasks` + `daily-task-state.mjs` | **开**（`AUTO_DAILY_TASKS` 默认） | **已验证到账**：`dailyTaskReceived` 3 次（12-15 c11、12-16 两次） | `c_task_dly`：经验 48~1600 + 金币 38~1280 + 活跃分 15~20（**0 元宝**） | 每日 3 条随机；需先 `enter`；活跃分喂 S9 |
| S7 | 每日任务宝箱 | `gs.taskDly.recvBox {idx}` | 同上 | **开** | **已验证到账**：`dailyTaskBoxReceived` 1 次（boxIdx 0） | `c_task_dly.$boxes=[[30,951],[60,952],[100,953]]`：金币1000+加速卡5 / 金币2000+花坊币5 / 金币5000+雇佣书2；**0 元宝** | `$boxes2=[[60,1024]]` 仍未读取（见疑点 6） |
| S8 | 主线任务 | `gs.taskMain.recv {}` | `work/garden-palace-order-line.mjs` `autoSubmitMainTasks` + `main-task-state.mjs` | **开**（`AUTO_SUBMIT_MAIN_TASKS` 默认） | **已验证到账**：`mainTaskSubmitDone` 11 次 | `c_task_main` 700 行合计 **元宝1000**（+金币/花坊币/花种） | 按 `c_task_main` 顺序推进；配置缺失跳过（有依据） |
| S9 | 周活跃任务 5 档 | `gs.taskWeek.recv {id}` | `work/task-extra-line.mjs` `claimTaskExtraRewardsOnce` + `task-extra-state.mjs` | **开**（`claimTaskWeekReward`） | **未验证到账**：`taskExtraPlan` 57 次 `idle`，`weekActivity:60`（门槛 100/200/350/500/650），0 次领取 | `c_task_week` 5 档合计 **元宝70/周** + 水滴20 + 加速卡20 + 花坊币30 + 雇佣书7 | 活跃度来自每日任务；周一 0 点刷新 |
| S10 | 成长之路宝箱 4 档 | `gs.roadGrow.recvBox {idx}` | 同上（周活跃之后领） | **开**（`claimRoadGrowBoxReward`） | **未验证到账**：`boxScoreKnown:false`，0 次领取 | `c_task_roadGrow.$gradeReward`：idx0 金币10000 / idx1 VIP特权卡1天 / idx2 VIP特权卡1天 / idx3 粉红木槿种子21282；**0 元宝** | `$grade=[10,25,60,100]`；`idx` 用下标 0..3 |
| S11 | 成长之路等级节点 | `gs.roadGrow.recv {id}` | `work/level-reward-line.mjs` `claimLevelRewardsOnce` + `level-reward-state.mjs` | **关**（`claimRoadGrowReward` 默认 false） | **部分验证**：手工试探成功 20001/20003；正式路径自动领 20002（随机土壤×2）1 次；但登录包**不带 `recvMap`** → 之后 `unknown`，开开关也不会自动发 | 当前配置 64 个节点：**元宝160**（实解）；另有水滴/金币/随机药剂/肥料/土壤/花坊币/材料（旧文档总量，未逐项复核） | 等级节点 7 个（6/9/12/14/16/18/20 级）；已知缺陷见疑点 7 |
| S12 | 任务系统等级奖励 | `gs.taskSys.recvLvlRwd {classify,lvl}` | `work/level-reward-state.mjs`（`claimLevelSysReward`） | **关** | **尝试过，不可用**：`$act_unOpen`（活动未开启）；登录包 `taskTot` 无 `sysMap` → 进度 unknown | **当前配置已改为金币**：`c_task_sys_lvl` 50 行中带 `rwdO` 的 6 档合计 **金币660**（旧文档的元宝 160 已过时）；客户端 `$maxLvl=10` | classify=1；`lvlRwds` 账本缺失不领 |
| S13 | 系统任务 173 条 | `gs.taskSys.recv {taskId}` / `recvOneKey {classify,grpId}` | **未实现** | — | 零请求 | `c_task_sys` 173 数据行：**元宝865**（每条 ×5）+ **经验11489**；另有 `addExpc` 阶梯 | `$openIds` 需好友/跨服好友（主线第 29 步）；经验需进 `experience-settlement` 白名单；9905 同步包缺 `sysMap`（前置硬伤） |
| S14 | 成就 17 条 | `gs.taskAch.recv {id}` / `recvOneKey {id}` | **未实现** | — | 零请求 | `c_task_ach` 17 行：17 个花种/花瓶（如 21072/21066/21070/3014…），`achPoint` 全 0，**0 元宝** | 累计型自动达成；`taskTot.ach` 在登录包（12-16 报告 keys 含 ach），账本可读；`id=100001 观看视频50次` 需广告能力 |
| S15 | 邀请任务 67 条 | `gs.taskInv.recv {id,isPro}` / `recvOneKey` | **未实现（明确不做）** | — | 零请求 | `c_task_inv` 67 行 `rewards_pro` 合计 **元宝24160** + 海量材料 | 需真实新人绑定邀请码 10~65 人，不可自给 |
| S16 | 每日任务第二档宝箱 `$boxes2` | `gs.taskDly.recvBox` | **未实现（未读取配置）** | — | 零请求 | `c_task_dly.$boxes2=[[60,1024]]` → 一星卡包 1024（文档判断非元宝来源） | 疑似活动 5501 二阶段额外档；是否可领未验证 |
| S17 | 主线章节奖励 | 无领取接口（客户端只读展示） | **无需实现** | — | — | `c_storyMainChapter` 180 章合计 **元宝360** + 水滴900 + 金币54000 + 加速卡1080 + 花坊币1080 + 雇佣书180 | 推断服务端通关直发（未实机验证过期/补发） |
| S18 | 剧情选项奖励 | `gs.npc.recvStoryRwd {npcId,storyId}`（需先 `gs.storyMain.unlock` + `gs.npc.watchStory`） | **未实现** | — | 零请求 | **未取到数值**：`c_npcDialog` 3927 行无 reward 字段，依据 `docs/specs/2026-12-09-gameplay-handbook/growth-and-social.md` §5.6 | 消耗稀缺剧情星星（item 56，全解锁需 133440）；收益不明，优先级低 |

### 2.2 花艺 / 花灵 / 通行证

| ID | 入口 | 协议接口 | 实现 | 默认 | 实机验证 | 收益（实解） | 前置 / 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F1 | 花艺三线达档（花农/收藏/创作） | `gs.collectRwd.recv {type}`（type 11/12/13） | `work/collection-state.mjs` `runCollectionClaimRound` + `collection-line.mjs` `claimCollectionTiersOnce` | **开**（`claimCollectionTierReward`） | **已验证到账**：`collectionClaim` 2 次，type 12 一次请求领到 `元宝×10+金币×500`；type 11/13 当前无可领档（exp 6/4） | 当前配置实解：三线各 53 档，每线 **元宝2370**，合计 **7110 元宝** + 加速卡1445 + 金币993000 + 水滴3970 + 称号道具 | 纯到达型；一次 `recv` 只升一档，需循环；账本 `collectRwdTot.rwdMap[type].recvIds` 缺失则 0 动作 |
| F2 | 花艺线 type 14/15/16 | `gs.collectRwd.recv {type}` | **未实现**（`DEFAULT_COLLECTION_TYPES=[11,12,13]`，不含 14/15/16） | — | 零请求 | type14 7 行 / type15 5 行 / type16 5 行：加速卡50、花坊币50、水滴50、随机土壤5、道具 7049/7050；**0 元宝** | 来源（getWays）未验证；0 元宝，优先级低 |
| F3 | 花艺创作首造奖（每件作品一次） | `gs.collectRwd.recvArtCreateRwdByVase {vaseId}` | **未实现** | — | 零请求 | 奖励 = 花艺经验 item 6 ×N（受产出加成）；另每件 +1 到 type13 经验线 | 必须先制作花艺；订单线已有 `gs.flowerArt.makeFlowerArt` 能力，但只对已激活 art；可复用 |
| F4 | 装饰繁荣度 | `gs.decorate.recv {lvl}` | **未实现** | — | 零请求 | **未取到数值**：`c_decorateProsperityLv.reward` 列存在但配置行无值，依据 `growth-and-social.md` §3.5 | 需先摆/升级装饰顶到 100 点；奖励疑服务端直发 |
| F5 | 花灵图鉴抽卡 | `gs.flowerElvesBookDraw.draw {periodId,gridPos}` | **未实现（明确不做）** | — | 零请求 | 每格花灵经验×80 + 花坊币×120；大奖分层 | 盲盒券 item 1012 只能礼包买（元宝线），等价付费抽卡 |
| F6 | 花灵派遣收取 | `gs.flowerElvesPlace.recv {placeId}` / `recvAllReward {}` | **未实现** | — | 零请求 | 月令币 = 派遣数 × `$elvesMoney[color-1]`（1~4）；按期轮换 1014/1033/1046；**未取到元宝数值** | 需先 `dispatch` 派花灵（自己的派遣位，不需好友）；3/4/5 号位要元宝 50/100/200 |
| F7 | 花灵/战争通行证免费轨 | 疑似 `gs.battlePass.recvAll {bid}`（映射待核实；客户端只有 `gs.battlePass.recv/recvAll`） | **未实现** | — | 零请求 | `c_flowerPass` 720 行（18 期 × 40 级）免费轨合计 **元宝2880**，单期约 **160 元宝**；`$freeReward40=[[11,5000]]` | 需通行证等级（正常玩法涨）；`recvAll` 可能含付费档，必须只领免费档 |
| F8 | 花灵战令/花灵密令（c_flowerElvesPass） | `gs.battlePass.recv/recvAll` 或 `gs.flowerElvesPass.*`（未逐条核实） | **未实现** | — | 零请求 | 文档实解 `c_flowerElvesPass` 481 行：payReward 2400+2400；免费档金额未取到 | 赛季制；免费档可做但需先分清接口映射 |

### 2.3 订单 / 里程碑 / 视频单

| ID | 入口 | 协议接口 | 实现 | 默认 | 实机验证 | 收益 | 前置 / 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| O1 | 居民订单里程碑（15/30/45/60 单） | `gs.orderFlower.recvOrderRwd {target:1..4}` | `work/order-milestone-line.mjs` `autoReceiveOrderMilestones` + `order-milestone.mjs` | **开**（`AUTO_ORDER_MILESTONE` 默认） | **零请求**：`orderMilestoneStatus` 91 次 `known:false`、`reason:milestone-count-missing`（cntMap[1/7/8] 缺失），0 次领取 | `c_orderRwd.$targetNum=[15,30,45,60]`；奖励随等级递增（lvl20+ 更多金币/道具），具体每档未解到单值 | 计数/`recvIds` 缺失一律不发（有依据）；进面板 `gs.orderFlower.enter` 也会失败/空转 |
| O2 | 居民视频单（第 1-6 / 7 / 8 单） | `gs.usr.share {shareId:5/19/34}`（5 带 boxId） | `work/order-actions.mjs` `getAutoSubmitVideoOrderActions` + dryrun 接线；`AUTO_SUBMIT_VIDEO_ORDERS` 默认开 | **开** | **历史实机链路**（文档记已实机验证）；近期 9905 日志没有视频单动作（订单条件未触发） | `c_orderFlower.$videoOrderRwd`：元宝 2/3/4；另有绸缎 1~5、建材 3~5；每类 `c_share.limit=5/日` | 需订单处于可领视频奖励状态；每轮最多 3 单；49/99 停单保护 |
| O3 | 订单侧视频奖励 path B | `gs.orderFlower.recvOrderRwd {target:boxId}` | **不接线（明确不做）** | — | 零请求：`videoOrderPathBNotWired` 只打一次说明 | 未取到数值 | `target` 语义与 O1 冲突；已由 O2 覆盖，重复领会浪费额度 |
| O4 | 普通居民订单提交（含奖励） | `gs.orderFlower.finishOrder {boxId}` / `finishSatinOrder` / `finishDecorateOrder` | `work/ordinary-resident-order-line.mjs` `autoSubmitOrdinaryResidentOrders` | **关**（`autoSubmitOrdinaryResidentOrdersForLevelUp=false`） | **历史动作**：`ordinaryResidentOrderSubmitted` 94 次（说明 9905 某时期开过或旧默认） | 每单 1~3 种花，金币中位 109 / 经验中位 145（文档实解） | **动作型**，不是纯领取；会推高居民板 + 经验，撞保护线 |
| O5 | 特殊订单 / 顾客订单 / 宫廷订单 | `finishSatinOrder` / `orderCustomer.finishOrder` / `orderPalace.finishOrder` 等 | `special-order-submit-line.mjs`、`customer-order-line.mjs`、`garden-palace-order-line.mjs` | 特殊/顾客/宫廷默认开（受订单条件与经验保护） | **历史动作**：`specialOrderSubmitted` 5 次；顾客订单 39 次动作；宫廷 57 次刷新无提交 | 经验/金币/花坊币为主；视频单另有元宝（见 O2） | **动作型**；顾客订单有「未激活花艺死锁」「缺花直接拒单」等已知问题 |
| O6 | 团队订单结算 | `gs.orderTeam.recvRwd` | `work/team-order-runner*.mjs` / `team-order-state.mjs` | 整链默认受保护（触发/续次保护默认 true） | 零动作（9905 日志无 teamOrder step） | `c_orderTeam.$orderRwdBase=[[2,8000],[11,10000]]` → 8000 经验 + 10000 金币/次 | **动作型**且经验巨大；默认不跑（有依据） |
| O7 | 居民订单视频单补发 `ressuieOrderRwd` | `gs.orderFlower.ressuieOrderRwd` | **只登记、不发送** | — | 零请求 | 文档：客户端原始拼写 ressuie，官方 IArg={}，本工程只记录 | 未验证是否可领；避免与正常视频单重复 |

### 2.4 看视频 / 分享（9 个日常入口 + 其它）

| ID | 入口（设置键） | iface | 实现 | 默认 | 实机验证（9905） | 收益（实解） | 前置 / 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| V1 | 商城礼包元宝（`claimShopGiftbagYuanbaoVideo`） | `gs.usr.share {shareId:8, ext:{opType:1,id:shopId}}` | `work/free-giftbag-line.mjs` `claimFreeGiftbagsOnce` + `free-giftbag.mjs` | **开** | **已验证到账**：`freeGiftbagClaim` 10 次成功（12-15 记 26 元宝/次） | `c_shop_giftbag#1.items=[[1,5],[1,6],[1,7],[1,8]]`，`dLimit=4`，`cd=7200` → **20~32 元宝/日** | 需 `gs.shopGiftbag.enter` 取限次；只走免费 type=1 行 |
| V2 | 商城礼包水滴（`claimShopGiftbagWaterVideo`） | `gs.usr.share {shareId:15, ...}` | 同上 | **开** | **无候选**：`c_shop_giftbag` 只有 type=1 id=1（share 8）一行；share 15 无数据 | 文档：水滴，具体数量由不存在的礼包行决定 → **未取到数值** | 客观无候选，开了也不会发 |
| V3 | 水车视频奖励（`claimWaterwheelVideoReward`） | `gs.usr.share {shareId:9}` | `work/video-share-line.mjs` `claimVideoShareWithThrottle` / `claimConfiguredVideoShares` | **开** | **尝试过，0 次成功 / 23 次业务拒绝**（`freeWater_tips1 水滴已领取`），未验证到账 | `c_share#9.award=[[7,30]]`，limit 6 → **180 水滴/日** | 需先有水车视频桶；失败按「已领取」冷却到当天 |
| V4 | 珍珠视频（`claimPearlVideoReward`） | `gs.usr.share {shareId:10}` | 同上 | **开** | **已验证到账**：`videoShareClaim` shareId 10 共 6 次成功 | `c_share#10.award=[[1006,500]]`，limit 2 → **1000 珍珠/日** | 主线 `$mainTask 880001` 前置（账号需达到） |
| V5 | 双倍金币（`claimDoubleGoldVideo`） | `gs.usr.share {shareId:11}` | 同上 | **开** | **已验证（接口受理）**：shareId 11 共 4 次成功；无道具 award，buff 在 `videoDouble.eTime` | `c_share#11` 无 award；`$videoGldAdd=10000`（+100% 金币）、`$videoDoubleTime=14400s`（4h），limit 999 | 是花架金币链的钥匙；只能读 buff 状态验证 |
| V6 | 水滴补领（`claimWaterSupplementVideo`） | `gs.usr.share {shareId:13, ext:{opType:1,id:0/1}}` | 同上（按 idx 0/1 两个变体） | **开** | **已验证到账**：shareId 13 共 3 次成功；12-16 曾显示 quota-exhausted（usedCount 3/3） | `c_share#13` 无 award；`$freeWaterNum=[7,30]` → **30 水滴/次**，limit 3 | ext.id 必须是 receiveIdx 0/1；配额按服务端 recvCnt |
| V7 | 公会视频建设（`claimGuildVideoReward`） | `gs.usr.share {shareId:14, ext:{opType:1,id:1}}` | 同上 | **开** | **尝试过，0 次成功 / 22 次 `$fml_notJoined`**（未加入公会） | `c_fmlBld#1.rwds=[[1,10]]` → **10 元宝/日** + 公会币20 + 财富20，limit 1 | 必须已加入公会；9905 无公会，主号未碰 |
| V8 | 升级弹窗分享（`claimLevelUpShareReward`） | `gs.usr.share {shareId:4, ext:{opType:1,id:等级}}` | `work/garden-share-reward-line.mjs` `maybeLevelUpShareRewardAction` + `level-up-share-reward.mjs` | **开** | **已验证到账**：`levelUpShareRewardClaim` 4 次（level 9/10/11/12，均 `awarded:true`） | `c_share#4.award=[[7,5],[1,5],[11,1000]]` → 元宝5+水滴5+金币1000 | 观察到等级上涨触发一次；绝不遍历历史等级；自设 3 次/日；两阶段落盘 |
| V9 | 首次制作花艺品分享（`claimFlowerArtFirstShareReward`） | `gs.usr.share {shareId:6, ext:{opType:1,id:artId}}` | 同上 `maybeFlowerArtFirstShareRewardAction` + `flower-art-first-share-reward.mjs` | **开** | **零请求（未验证）**：`flowerArtFirstShareRewardSkip` 58 次 `no-candidate`（makeList − sRecvList = 0） | `c_share#6.award=[[7,5],[1,5],[11,1000]]` → 元宝5+水滴5+金币1000，按 artId 一次 | 候选 = `makeList − sRecvList − 本地已尝试`；单轮 1 次、日 5 次；账本未知不发 |
| V10 | 活动分享位 89~100（530.0.16 新增） | `gs.usr.share {shareId:89..100}` | **未实现** | — | 零请求 | 实解：89~92 各给活动道具×1；93~97 无 award；98/99 给 1664/1665×1；**100（冬序铃音）给 1808×1 + 水滴10，limit 1** | 需活动在期；89~99 是购买/复活类，不是纯领取；100 是看视频类 |
| V11 | 订单视频单 share 5/19/34 | `gs.usr.share` | 见 O2 | **开** | 历史链路已验证 | 元宝2/3/4 + 绸缎/建材 | 与 O2 同一链路，不重复实现 |
| V12 | 时间类 share 2/3/32、触发/已关闭 4/6/12/7/31/16 | `gs.usr.share` | 部分实现（4/6 已实现）；2/3/32 不实现 | — | — | 无道具奖励/仅省时间；4/6 见 V8/V9；16 已 closed | 2/3/32 有非广告替代；7/12/31 是触发型；16 关闭 |


### 2.5 资源：水车 / 水滴 / 珍珠 / 材料商店 / 花架 / 公会土地

| ID | 入口 | 协议接口 | 实现 | 默认 | 实机验证 | 收益 | 前置 / 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R1 | 水车水桶（普通桶） | `gs.waterwheel.recv` / `skip` | `work/waterwheel-bucket-line.mjs` `autoReceiveWaterwheelBuckets` + `waterwheel-state.mjs` | **开**（`autoReceiveWaterwheelBuckets=true`） | **已验证到账**：`waterwheelReceive` 79 次成功、68 次错误、1 次 `water-drop-sync-pending` 停发 | `c_waterwheel.$bucketWaterNum` 水滴 3~7/桶；`$bucketExistMax=8` | 水位低/临期窗口才领；视频桶要先 `skip` 再 `recv`；停发缺陷见疑点 10 |
| R2 | 水车视频桶本身 | `gs.waterwheel.skip` → `recv` | 同上 | **`skipWaterwheelVideoBuckets=false`**（默认保留不领） | 日志有 `waterwheelVideoBucketSkip`；12-15 15 轮只收 1 桶（60 桶积压） | 视频桶本身水滴 + 视频奖励 share 9（见 V3） | 保留策略会卡住整条水车领取循环，直到 22:30 临期窗口；这是「默认关」的间接收益损失 |
| R3 | 免费水滴 | `gs.freeWater.recv {idx}` | `work/garden-free-water-receive-line.mjs` `autoReceiveFreeWaterDrops` + `free-water-state.mjs` | **开**（`AUTO_HANDLE_FREE_WATER` 默认） | **零到账**：`freeWaterReceiveSkip` 833 次（`plant-water-enough`/`no-empty-land`），没有一次实际领取 | 时段 `[[11,14],[17,21]]`，`$freeWaterNum=[7,30]` → 水滴30/次 | 只有需要补水时才领；9905 水量长期充足，所以不算缺口但也没验到 |
| R4 | 珍珠每日免费 | `gs.pearl.recvDailyFree {}` | `work/garden-pearl-line.mjs` `autoHandlePearl` + `pearl-state.mjs` | **开**（`AUTO_HANDLE_PEARL` 默认） | **已验证到账**：`pearlDailyFreeReceived` 4 次 | `c_pearl.$dailyFree=[1003,2]` → 雇佣书×2/日 | 每日 00:00 重置；错过当日作废 |
| R5 | 珍珠采集收取 + 雇佣 | `gs.pearlPlace.recv {placeId}` / `recvOneKey {}` / `hire {placeId,dstUid}` | 同上 | **开（但被保留策略卡住）** | **零到账**：`pearlHireSkip` 145 次 `hire-item-reserved`（9905 `pearlHireItemReserveCount=100`，持有 58 张）；`pearlReceivedCount=0` | `c_pearl.$manyNum=100` → 单次雇佣最多 100 珍珠/位/2h；`$hireTime=7200`；采集期望 5.38 珍珠/次 | 雇佣书×1/次；新号默认保留 5，9905 旧设置仍是 100；改默认值不迁移旧账号 |
| R6 | 材料商店购买（金币材料） | `gs.shopCultivate.buy {shopId}` / `buyOneKey {}` | `work/garden-material-shop-line.mjs` `autoHandleMaterialShop` + `material-shop-state.mjs` | **开**（`AUTO_HANDLE_MATERIAL_SHOP` 默认） | **零到账**：`materialShopHandleError` 145 次 `code 308`（9905 不可用/未解锁） | `c_shop_cultivate` 63 行金币材料 3200~8000/件；整篮潜力 527600 金币（旧文档） | 不是纯领取，是消耗金币买材料；9905 不可用，需其他账号验证 |
| R7 | 材料商店午夜免费刷新（每日 3 次） | `gs.shopCultivate.refresh` | 同上 | **关**（`materialShopMidnightRefreshEnabled=false`） | 零请求（开关关） | `$frTimes=3` → 每日 3 次 0 元宝刷新 | 免费档不花元宝；旧审计建议默认开，但当前仍关 |
| R8 | 花架收金币 / 上架制作 | `gs.flowerRack.recvSellMoney` / `recvOneKey` / `sell` / `sellOneKey` | `work/garden-flower-rack-line.mjs` `autoHandleFlowerRack` + `flower-rack-state.mjs` | **开（但 `flowerRackTargetArtId=null` + `flowerRackAutoSelectTargetArt=false` → 0 动作）** | 历史 `flowerRackActionStepDone` 2 次（收取花架1/2金币，12-07）；近期 0 | 旧文档估算 62784 金币/轮；收取本身与双倍无关，但实现要求 `doubleGoldReady` | 需用户选花艺或显式开自动挑选；`skipWaterwheelVideoBuckets`/双倍金币也影响链 |
| R9 | 公会（家族）土地收获 | `gs.fmlLand.harvest {landIds}` / `harvestAll` | `work/heartbeat-line.mjs` `autoHarvestFmlLand` + `fml-land-state.mjs` | **开**（`AUTO_HANDLE_FML_LAND` 默认） | **零到账**：9905 无公会 → `gs.fml.enter` code 109、`fmlLandScanError` 71 次、`fmlLandHarvestSkip` 212 次 | `c_fmlLandLvl` stock 6~10、time 840~900s；产出作物 | 必须已加入公会；主号有公会但未碰 |

### 2.6 公会 / 社交

| ID | 入口 | 协议接口 | 实现 | 默认 | 实机验证 | 收益 | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G1 | 公会红包 | `gs.actFmlRedEnvelope.pick {batchId,id}` | **未实现** | — | 零请求（9905 无公会，活动也没抓） | `c_redEnvelope`：小 88 / 中 188 / 大 388 元宝；份数 5~10 | **可纯领取**，但需已入公会 + 活动在期 + 有人发红包；单价高、确定性低 |
| G2 | 红包雨 | `gs.actRedpacket.redPacketRecv {batchId,idx}` | **未实现** | — | 零请求 | **未取到数值**：奖池/免费次数在服务端模板（`activities.md` §4.2） | **可纯领取**，但必须活动期 + 时间窗 + `idx` 算对；客户端「飞走」判定是否服务端也摇未验证 |
| G3 | 公会宝箱 | `gs.fml.recvBox` | **明确不做（死接口）** | — | 零请求 | **未取到数值**：客户端 0 UI 调用、`c_fmlBld.$boxes` 配置空值 | 无入口/配置缺失，疑废弃接口 |
| G4 | 公会建设（金币/元宝/视频捐献） | `gs.fml.bld {id}` | **未实现** | — | 零请求 | id=2 金币捐献：金币10000×5/日 → 公会币50+财富50+积分50；id=3 元宝捐献净亏；id=1 视频给元宝10（V7） | **需动作**；金币捐献可做（仅账号 A），元宝捐献明确不做 |
| G5 | 公会森林能量 | `gs.fmlForest.collectEnergy {type}` | **未实现** | — | 零请求 | 能量 item 1039；最终树奖励 `c_fmlForestInfo` 无 reward 列 → **未取到数值** | **需动作**（攒能量靠建设/耗水滴）；收能量本身可自动化 |
| G6 | 公会赛任务 / 宝箱 / 竞赛币兑换 | `gs.fmlRace.*` + `gs.fml.openFmlRaceBox` | **未实现** | — | 零请求 | 每 700 积分 1 箱；赛季排名奖元宝 35/40/45/50；竞赛币 20/件 | **需动作 + 赛季 + 花材产能**；仅账号 A 有公会 |
| G7 | 公会头衔 / 荣誉 | `gs.fmlHonor.honorBuy` / `gs.fml.chgTitle` | **明确不做** | — | 零请求 | 纯展示，无属性/元宝证据 | 收益≈0，且依赖公会赛名次 |
| G8 | 公会花展分享 | `gs.fmlFlowerShare.take` / `recvRwd` | **明确不做** | — | 零请求 | **未取到数值**（数据行只有 unlockCost） | 需其他公会成员真的挂花/被偷；解锁位要元宝 50/150/300 |
| G9 | 好友分享周奖励 | `gs.frdShare.recvSelfRwd` / `recvShareRwd` / `recvBoxRwd` | **明确不做** | — | 零请求 | `c_frdSharePrefix`：元宝50 + 珍珠200/500 + 多道具 | `c_open[frdSharePrefix].closed=1`；PC 端 `sdk.isEnabled(invite)=false`，连分享都发不出去 |
| G10 | 物品交换 | `gs.productExchange.recvProduct {shelfId}` | **明确不做** | — | 零请求 | **未取到数值** | 需真人好友 + 对方上架 + 可能要密码 |
| G11 | 召回好友 | `gs.callFriend.recv` / `useCode` | **明确不做** | — | 零请求 | `c_callFriend` 7 行，元宝 50×多档 | 需被召回真人；`c_open[sys_callFriend].closed=1` |
| G12 | 公会勋章 | `gs.fml.getMedalRwd` / `gs.usr.activeMedal` | **未实现** | — | 零请求 | `c_medal#35006` 450 元宝 / `#35999` 200 元宝（限时） | 需公会/勋章条件；接口语义未辨（旧文档未验证） |

### 2.7 活动面板

| ID | 活动 / 入口 | 协议接口 | 实现 | 默认 | 实机验证 | 收益（实解） | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | 为紫打call 每日免费 | `gs.actYzCall.dailyRecv {batchId}` | `work/act-yz-call-line.mjs` `autoClaimYzCallDaily` | **开**（`claimYzCallDailyRewards`） | **已验证到账**：`yzCallDailyRecv` 3 次（batchId 122，跨天新领），同日 `yzCallSkip` 零请求 | 每日荧光棒×3（item 1034），不产经验 | 已做；档位奖要投棒，不做 |
| A2 | 玛玛花园（妈妈来电）每日免费 | `gs.actMamaCall.dailyRecv {batchId}` | **未实现** | — | 零请求 | 每日猫爪灯牌×3（item 1047）；档位奖在服务端模板 | **可纯领取**，但需活动在期（9905 12-15 的 20 个活动里没有它） |
| A3 | 助力家业 每日免费 + 任务奖 | `gs.actJyCall.dailyRecv` / `gs.act.recv {batchId,taskIdx,taskId}` | **未实现** | — | 零请求 | 每日助力卡×3（1041）；任务奖在服务端模板 | **可纯领取**，但需活动在期 |
| A4 | 活动官员（赐福/官员积分） | `gs.actOfficials.recvGrpReachPrize {batchId,taskId}` | **未实现** | — | 零请求 | `c_actOfficials` 20 档，按字段严格求和 **10000 元宝**（type1/type2 各 5000；row 105/205 的 `[500]` 缺 itemId，严格解析会少 1000 → 9000）+ 金币 55 万~100 万/档 | **纯领取**；分数是分组共享，组内有人推分即可；需活动在期。当前 899f0 实解 `c_act` classify[3] 行数 = 0（162 行活动模板），活动可能根本不开 |
| A5 | 红包雨 | `gs.actRedpacket.redPacketRecv` | **未实现** | — | 零请求 | **未取到数值**（服务端模板） | 当日型，时间窗过即丢；见 G2 |
| A6 | 公会红包 | `gs.actFmlRedEnvelope.pick` | **未实现** | — | 零请求 | 88/188/388 元宝/包 | 见 G1 |
| A7 | 折纸寄思 | `gs.actPaper.recv {batchId,idx}` / `recvTaskPrize {batchId}` | **未实现** | — | 零请求 | `$reward` 24 组加权池（金币最高 10000/水滴40/雇佣书4…）；折纸成本 3500 金币/个；另有 `$allTaskRwd` | 领取侧纯；生产侧要花金币买折纸 → 若做，必须加金币预算闸门 |
| A8 | 百花成蜜 | `gs.actHoney.recv {batchId,idx}` | **未实现** | — | 零请求 | 5 档花蜜 1000/3000/4000/5000/6000；额外奖在服务端模板 | 纯领取；档位靠花蜜产出 |
| A9 | 花笺集芳 | `gs.actCyclicNote.recvTaskRwd` / `enter` | `work/cyclic-note-line.mjs` `autoHandleCyclicNote` | **关**（`autoHandleCyclicNote=false`） | **零到账**：`cyclicNoteSkip` 282 次（活动未在期/关闭） | 任务奖集芳笺 ×1~5（item 1107），档位奖在服务端模板 | 需活动在期；任务进度服务端算；默认关 |
| A10 | 莳花纪闻 | `gs.actCyclicStory.recvOrderRwd` / `enter` | `work/garden-cyclic-story-line.mjs` `autoSubmitCyclicStoryOrders` | **关**（`autoSubmitCyclicStoryOrders=false`） | **零到账**：`cyclicStorySkip` 282 次（活动未在期/关闭） | 交单给花史残页 8~12；档位奖在模板 | 需活动在期；交单要消耗材料；默认关 |
| A11 | 碎玉成瓶 | `gs.actCyclicVase.recv {batchId,idx}` | **未实现** | — | 零请求 | 本地 `c_actCyclicVase` 0 数据行 → **未取到数值** | 纯领取，但 `idx` 要 `enter` 后才知道；活动在期才可做 |
| A12 | 争芳斗艳 | `gs.actFlowerBattle.recvBoxesPrize {batchId,taskId}` | **未实现** | — | 零请求 | `$rwdId=1002` 花坊币；档位表在服务端模板 | 领取侧纯；但要别人点赞，确定性低；点赞动作不做 |
| A13 | 花开有券 | `gs.actFlowerCoupon.recv {batchId,tierId}` / `recvTaskRwd` | **未实现** | — | 零请求 | 任务奖含金币 50,000；档位奖是兑换券（面额未取到） | 每日 1 档 + `recvHours` 小时窗 + 等级档位；任务要求做花瓶 2~192 次 → 非纯领 |
| A14 | 卡册 | `gs.actCardCollect.recvBoxReward` / `recvTaskReward` / `recvCollectReward` / `recvCardAlbumReward` | **未实现** | — | 零请求 | `c_deckBook` 16 册固定奖（册1：花坊币50+加速卡50+随机培育材料10+金币10000；册2：水滴60+花坊币60+雇佣书12+加速卡60；册4更高） | 4 条领取线都是纯领取；需活动 + 开卡包（消耗金币/元宝） |
| A15 | 九色灵鹿 | `gs.actJiuSeLu.recvRwd` / `recvClearRwd` / `recvSpecialRwd` / `drawExtraRwd` | **未实现** | — | 零请求 | `c_dunHuangDeer` 172 行 `rewardGrid`（水滴50/土壤5/雇佣书60/花坊币60 级） | 4 个方法全是领取；是否依赖 `guideFinish` 未验证 → 待验 |
| A16 | 比翼双飞 / 杏坛启学 | `gs.actTwinFlight.recvTaskPrize` / `gs.actTeachBook.recvTaskPrize` | **未实现** | — | 零请求 | **未取到数值**（服务端任务模板） | 任务型纯领取；需活动在期 |
| A17 | 77 个「只继承通用 recv」的活动 | `gs.<iface>.recv {batchId, idx}` | **未实现** | — | 零请求 | **未取到数值**（各活动模板不同） | 一份代码可覆盖一片；必须先 `enter` 拿 `boxes/progress/recvMap`，并分派 `idx` 语义 |
| A18 | 排行榜结算 | `gs.act.getRankAward` | **未实现** | — | 零请求 | **未取到数值**（名次决定） | 纯领取但只在 phase 3 结算窗口；收益不可控 |
| A19 | 巧理花庭 / 小动物百戏台 / 花之舞 / 各抽奖盘 | `gs.actTidyRoom.*`、`gs.zoo.*`、`gs.actIpFlowerDance.*`、`gs.actDraw*` | **明确不做** | — | 零请求 | 小游戏奖池元宝期望极低（≈0.01/箱）；抽奖需代币/付费 | 篡改游戏过程风险 / 负期望 / SDK 联动 |
| A20 | 蝴蝶兰联动首抽免费 + 活动分享位 100 | `gs.actPhalaenopsis.draw`；`gs.usr.share {shareId:100}` | **未实现（候选）** | — | 零请求 | 首抽 12 档池（元宝30~360 等）；share 100 给 1808×1 + 水滴10，limit 1 | 需活动在架 + 资格实机确认；分享位 100 属看视频类（合规风险同 V1-V9） |

### 2.8 系统赠送 / 渠道 / 其它

| ID | 入口 | 协议接口 | 实现 | 默认 | 实机验证 | 收益 | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P1 | 侧边栏 / 桌面奖励 | `gs.channelRwd.recvFstSidebarRwd` / `recvFstDesktopRwd` / `recvDailyDesktopRwd` / `recvLoginRwd` | **未实现** | — | 零请求 | `c_sidebar`：侧边栏 10×3 + 桌面 20×3 + 每日桌面 15×2 → **120 元宝** | 渠道 SDK 能力（侧边栏/桌面）PC 端大概率不可用；一次性 |
| P2 | 推送订阅奖励 | `gs.misc.recvMsgPushRwd {}` | **未实现** | — | 零请求 | `c_msgPush.$reward=[1,100]` → **元宝100**（一次性） | 需推送订阅 SDK；PC 端未验证 |
| P3 | 手机绑定 | `c_usr.$phoneBind=[[1,200]]`（RPC 未定位） | **未实现** | — | 零请求 | **元宝200** | 需真人手机绑定，不能自动 |
| P4 | 反诈答题 / 反诈引导 | `gs.usrExtra.recvAntiFraudQARwd` 等 | **明确不做** | — | 零请求 | `c_gameCfg.$questionRwd=[[1,100]]`、`fraudReward 100`、`antiScamGuideReward2 100` | 自动答题属于篡改游戏过程；一次性 |
| P5 | 排行榜点赞 | `gs.celebrity.likeCelebrity` | **明确不做** | — | 零请求 | `c_common.$rankAppreciateReward=[1,10]` → 10 元宝 | 需点赞动作；收益极低 |
| P6 | 客户端触发的 `gs.rwd.recv` | `gs.rwd.recv {type}` | **未实现** | — | 零请求 | `c_rwd` 中 `triggerByClient=1` 且含元宝的 9 行合计 **414 元宝**（旧文档 7 行 304，当前配置已变） | 触发条件未定位（`Red_rwd` 红点）；一次性 |
| P7 | 预约奖励 | `gs.reserve.checkRwd` | **未实现** | — | 零请求 | `c_reserve` 6 行合计 **729 元宝**（66/99/188/188/188） | 需账号符合预约条件（9905 未验证）；一次性 |
| P8 | 兑换码 | `gs.redeem.useCode {code}` | **明确不做（手工）** | — | 零请求 | 不定 | 码有有效期，是外部输入；适合做「手工录入」而不是自动领 |
| P9 | 场景随机事件 NPC | `gs.randomEvent.doAffair` | **未实现（风险高）** | — | 零请求 | `c_randomEvent`：元宝 3~5、水滴 4~12、珍珠 40~120、花坊币/雇佣书 4~12、土壤包 1~2 | 需连续点 NPC，行为特征明显，风控风险中高；不建议做 |
| P10 | 珍珠秘宝抽奖 | `gs.pearl.draw {count}` | **明确不做（非纯领）** | — | 零请求 | 成本 100 珍珠/抽；元宝期望 3.55/抽（10 连 35.5） | 消耗珍珠，净收益中性；不是「领取」 |
| P11 | 回归福利 / 回归签到 / 回归通行证 | `gs.playerBack.*` / `gs.actCallBack.*` | **明确不做（身份不符）** | — | 9905 同步包无 `playerBackTot`，不是回归玩家 | `c_actCallBack` 2250 元宝、`c_playerBackSign` 200、`c_playerBackPass` 60+388 | 需回归身份，不可造；9905 已实测不是回归 |
| P12 | 等级礼包 / 首充 / 累充 / 充值返利 / VIP / 月卡 / 花礼盒 / 限购商店 | `rchg*` / `vip.recv` / `flowerGift.recvBox` / `gs.shop.buy` 等 | **明确不做（付费）** | — | 零请求 | 元宝 25~1200 等 | 需真实付款；协议化=绕过付费，封号风险最高 |

---

## 3. 重点回答 1：可纯领取、还没实现 —— 按确定性与收益排序

### 3.1 排序口径

- **确定性**：高 = 登录同步包里有账本、不需要活动在期、不需要别人配合；中 = 活动在期或服务端模板可读，但 `idx/分数/档位` 要判；低 = 依赖公会活人、名次、回归身份或外部资格。
- **收益**：当前配置实解优先；取不到数值的明确标注「未取到数值」。
- **排序规则**：先按确定性分档，档内按收益量级排序。

### 3.2 第一档：确定性高 / 中高（不依赖公会或他人配合）

| 序 | 入口 | iface | 收益（实解） | 为什么算纯领取 | 确定性 | 前置 / 风险 |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | 成就 17 条（S14） | `gs.taskAch.recv {id}` / `recvOneKey {id}` | 17 个花种/花瓶；**0 元宝**（`c_task_ach` 17 行，`achPoint` 全 0） | 累计行为自动达成，客户端只点领取；服务端账本 `taskTot.ach` 在登录包 | **高** | 唯一做不了的是 `id=100001 观看视频50次`（需广告能力）；收益是花种，需要额外种植才能变现 |
| 2 | 系统任务 173 条（S13，账本待补） | `gs.taskSys.recv {taskId}` / `recvOneKey {classify,grpId}` | **元宝865 + 经验11489**（`c_task_sys` 173 行，每条 `[[1,5],[2,n]]`） | 累计型任务，进度服务端算，只需领取；`recvOneKey` 一组一组领 | **中**（收益最高，但账本缺失） | `taskTot.sysMap` 在 9905 登录包里**没有**（12-16 报告：keys 只有 main/dly/ach/inv/week）→ 必须先解决账本来源；经验需进 `experience-settlement` 白名单；`$limitTimes` 每分类 15 次/日；主线第 29 步开好友系统 |
| 3 | 通行证免费轨（F7） | 疑似 `gs.battlePass.recvAll {bid}`（映射待核实） | `c_flowerPass` 720 行（18 期 × 40 级）免费轨合计 **元宝2880**，单期约 **160 元宝**；`$freeReward40` 金币5000 | 等级由正常玩法累积，免费轨点领取即可 | **中高**（接口映射未证实） | 必须先核实 `c_flowerPass` 与 `gs.battlePass` 的对应；`recvAll` 可能把付费档一起领，必须只领 free；活动/赛季在期 |
| 4 | 花艺创作首造奖（F3） | `gs.collectRwd.recvArtCreateRwdByVase {vaseId}` | 花艺经验 item 6 ×N（受产出加成）；每件 +1 到 type13 线 | 作品做出来后，图鉴列表点「领取」；领取本身零成本 | **中高** | 必须先有作品；订单线已有 `gs.flowerArt.makeFlowerArt`，但只对已激活 art，未激活花艺当前是死锁（12-16 报告已记） |

### 3.3 第二档：确定性中 / 中低（活动在期 / 服务端模板可读 / 需按 idx 分派）

| 序 | 入口 | iface | 收益（实解） | 为什么算纯领取 | 确定性 | 前置 / 风险 |
| ---: | --- | --- | --- | --- | --- | --- |
| 5 | 活动官员（A4） | `gs.actOfficials.recvGrpReachPrize {batchId,taskId}` | **10000 元宝**（20 档；严格解析 9000，row 105/205 的 `[500]` 缺 itemId）+ 金币 55 万~100 万/档 | 分数是分组共享的，组内有人推分你就能领；领奖本身零成本 | **中** | 活动在期；当前 899f0 实解 `c_act` classify[3] 行数 0（162 行活动模板），可能不开；集中领取可能触发异常检测 |
| 6 | 77 个通用 recv 活动（A17） | `gs.<iface>.recv {batchId, idx}` | **未取到数值**（各活动模板不同） | 父类 `ActBaseCtrl.recv` 只发一个领取；`boxes[i][1] <= progress && !recvMap[i]` 是客户端判定口径 | **中** | 先 `enter` 拿 `boxes/progress/recvMap`；`idx` 语义各不相同（档位/天数/宝箱），必须分派，不能一把梭；一次性基础设施投入 |
| 7 | 卡册（A14） | `gs.actCardCollect.recvBoxReward` / `recvTaskReward` / `recvCollectReward` / `recvCardAlbumReward` | 16 册固定奖：册1 = 花坊币50+加速卡50+随机培育材料10+金币10000；册1档2 = 水滴60+花坊币60+雇佣书12+加速卡60；册4更高 | 4 条线都在服务端算好，客户端只点领取 | **中** | 活动在期；开卡包要花金币/元宝（可选，不是领取前置） |
| 8 | 玛玛花园 + 助力家业 dailyRecv（A2/A3） | `gs.actMamaCall.dailyRecv` / `gs.actJyCall.dailyRecv` | 每日猫爪灯牌×3（1047）/ 助力卡×3（1041）；档位奖在服务端模板 | 进面板就自动调 `_dailyRecv`，等价纯领取；当天不领作废 | **中** | 活动在期；9905 12-15 的 20 个活动里没有这两个（唯一纯领是为紫） |
| 9 | 公会红包（G1） | `gs.actFmlRedEnvelope.pick {batchId,id}` | 88/188/388 元宝/包（`c_redEnvelope` 2001/2002/2003），份数 5~10 | 抢红包零成本，无前置动作 | **中低**（高单价） | 必须已入公会 + 活动在期 + 有人发红包；9905 无公会；主号有公会但本报告不碰 |
| 10 | 红包雨（A5/G2） | `gs.actRedpacket.redPacketRecv {batchId,idx}` | **未取到数值**（服务端模板 `boxes`/`freeNum`） | 时间窗内点红包，客户端只发一个领取 | **低中** | 活动在期 + 时间窗 + `idx` 必须是当前窗口下标；客户端「飞走」判定服务端是否也摇未验证（若服务端不校验=免费率放大，风控风险） |
| 11 | 折纸/百花成蜜/碎玉成瓶/花开有券/九色灵鹿/争芳斗艳/比翼/杏坛 的领取侧（A7/A8/A11/A12/A13/A15/A16） | 各活动 `recv` / `recvTaskPrize` / `recvBoxesPrize` | 折纸 24 组加权池（金币最高 10000/水滴40/雇佣书4）；百花 5 档花蜜 1000~6000；碎玉/九色鹿本地表不全；花开有券含金币 50,000 + 兑换券；争芳斗艳花坊币 | 档位/任务进度服务端算，客户端只点领取 | **低中** | 活动在期；折纸要花 3500 金币/个生产，花开有券要做花瓶 2~192 次，争芳斗艳要别人点赞，碎玉/九色鹿数据未取全 → 逐活动验证后才能做 |

### 3.4 第三档：确定性低（依赖他人/名次/资格/外部 SDK）

| 序 | 入口 | iface | 收益 | 确定性 | 前置 / 风险 |
| ---: | --- | --- | --- | --- | --- |
| 12 | 排行榜结算（A18） | `gs.act.getRankAward` | **未取到数值**（名次决定） | 低 | 只在 phase 3 结算窗口；名次由真人竞争，脚本不能改 |
| 13 | 预约奖励（P7） | `gs.reserve.checkRwd` | **729 元宝**（`c_reserve` 6 行） | 低 | 需账号符合预约条件，9905 未验证；一次性 |
| 14 | 客户端触发 `gs.rwd.recv`（P6） | `gs.rwd.recv {type}` | **414 元宝**（`c_rwd` triggerByClient=1 且含元宝的 9 行） | 低 | 触发条件未定位（`Red_rwd` 红点）；一次性 |
| 15 | 侧边栏/桌面/推送（P1/P2） | `gs.channelRwd.*` / `gs.misc.recvMsgPushRwd` | **120 + 100 元宝** | 低 | 渠道 SDK 能力；PC 端大概率不可用 |
| 16 | 公会勋章（G12） | `gs.fml.getMedalRwd` | 450 / 200 元宝（`c_medal#35006/#35999`） | 低 | 需公会/勋章条件；接口语义未辨；限时 |

### 3.5 一句话建议

- **先做「不需要活动」的两条**：成就（S14，确定性最高）与系统任务（S13，收益最高，但必须先解决 `sysMap` 账本）。S13 排在第二是因为账本缺失，不是因为收益小。
- **再做「一份代码吃一片」的通用活动 recv 骨架**（A17），把 77 个活动的 `enter → 读 boxes/progress → 按 recvAll 口径算 idx → 逐个 recv` 做成基础设施；不要逐个活动写死。
- **活动官员（A4）值得单独排期**：它是目前实解单点最高的「纯领取」元宝来源（10000/两个子类型），但必须先确认当期 `c_act` 是否真的开 classify 3。

---

## 4. 重点回答 2：已实现但未验证 / 默认关 / 空转

### 4.1 默认开，但 9905 没验到实际到账

| 项 | 默认 | 9905 证据 | 为什么没验到 | 建议 |
| --- | --- | --- | --- | --- |
| 邮件附件（S4） | **开**（`claimMailRewards`） | `mailPlan ok:false mail-list-unavailable` 37 次，`mailSkip` 20 次，0 次 `gs.mail.pick` | 同步包没有 `mailTot`（该号当前无邮件）；`gs.mail.getList` 未执行/同步缺失 | 等 9905 有邮件时再跑一次 once；或先只读 `getList` 确认 |
| 周活跃（S9） | **开**（`claimTaskWeekReward`） | `taskExtraPlan idle`，`weekActivity:60`，0 次领取 | 活跃度 60 < 第一档 100；不是接口问题 | 攒到 100 后再验；或用有活跃度的账号 |
| 成长之路宝箱（S10） | **开**（`claimRoadGrowBoxReward`） | `boxScoreKnown:false`，0 次领取 | 登录包 `roadGrow` 只有 `progress/recordMap/uTime`，没有积分（`score`） | 先确认积分字段来源；否则永远 unknown |
| 首次制作花艺分享（V9） | **开**（`claimFlowerArtFirstShareReward`） | `flowerArtFirstShareRewardSkip` 58 次 `no-candidate`，0 次请求 | `flowerArtTot.flowerArt.makeList − sRecvList` = 0（能领的都领过/没作品） | 换有未分享作品的账号，或先做一件新花艺 |
| 水车视频奖励（V3） | **开**（`claimWaterwheelVideoReward`） | 23 次失败，0 次成功（`freeWater_tips1 水滴已领取`） | 服务端一直回「已领取」；可能是 `waterwheel.skip` 已经把奖励发掉，或入口状态不满足 | 需要一次只读探针确认 `shareTot` 与视频桶状态；不要继续盲发 |
| 公会视频（V7） | **开**（`claimGuildVideoReward`） | 22 次 `$fml_notJoined`，0 次成功 | 9905 未加入公会 | 用有公会的账号（主号）验证；本报告不碰主号 |
| 商城礼包水滴（V2） | **开**（`claimShopGiftbagWaterVideo`） | 1 次失败；`c_shop_giftbag` 只有 type=1 id=1（share 8） | 客观无候选数据 | 保持默认即可，无收益可领 |
| 累计签到档（S2） | **开**（`claimSignGradeReward`） | 只验到每日签到（day 3 / total 2），没有累计档领取记录 | 累计天数未到 7/14/21/28 | 等累计天数到档再验 |
| 花艺三线 type 11/13（F1） | **开** | 只验到 type 12 一次；type 11 exp=6、type 13 exp=4，无档可领 | 当前经验没到第一档 | 等经验涨到档位再验；接口本身已通 |

> 结论：这 9 项里，**邮件、周活跃、成长宝箱、首次花艺分享、水车视频、公会视频**是真正「没验到实际领取」的；其余是账号数据没到档或客观无候选，不是实现问题。

### 4.2 默认关（代码/用户明确默认 false）

| 项 | 设置键 | 默认 | 影响 | 打开的前置/风险 |
| --- | --- | --- | --- | --- |
| 成长之路等级节点（S11） | `claimRoadGrowReward` | **false** | 64 节点共 160 元宝 + 材料 | `gs.roadGrow.recv` 实机可用，但登录包不带 `recvMap` → 开着也永远不会自动发；需先决策「unknown 时单次乐观试领」或接受人工触发 |
| 任务系统等级奖励（S12） | `claimLevelSysReward` | **false** | 当前配置是金币 660（不是元宝） | `gs.taskSys.recvLvlRwd` 当前 `$act_unOpen`；登录包没有 `sysMap` → 开了也 unknown；保持关合理 |
| 花笺集芳（A9） | `autoHandleCyclicNote` | **false** | 集芳笺/档位奖 | 活动未在期；9905 282 次 skip；需活动期 + 时间权威 |
| 莳花纪闻（A10） | `autoSubmitCyclicStoryOrders` | **false** | 花史残页/档位奖 | 活动未在期；交单消耗材料；需经济模型判断值不值 |
| 普通居民订单（O4） | `autoSubmitOrdinaryResidentOrdersForLevelUp` | **false** | 金币/经验大头 | 会推高居民板 + 经验，撞保护线；默认关有依据 |
| 材料商店午夜免费刷新（R7） | `materialShopMidnightRefreshEnabled` | **false** | 每日 3 次 0 元宝刷新 | 免费档不花元宝；旧审计建议默认开，当前仍关；9905 材料商店 code 308 不可用 |
| 花架自动挑花艺（R8） | `flowerRackAutoSelectTargetArt` + `flowerRackTargetArtId=null` | **false / null** | 花架 0 动作；旧文档估算 62784 金币/轮 | 需用户选花艺或显式开自动挑选；未实机验证的新功能按规矩默认关 |
| 水车视频桶跳过（R2） | `skipWaterwheelVideoBuckets` | **false** | 视频桶保留，卡住整条水车领取循环 | 旧审计建议默认 true（官方 PC 就是 skip→recv）；改了会改变水车收益结构，需用户确认 |
| 珍珠雇佣保留（R5） | `pearlHireItemReserveCount` | **5**（代码） | 9905 旧设置仍 100 → 长期 0 雇佣 = 0 珍珠 | 新建号是 5；旧账号没有迁移；改设置即可，不需要改代码 |

### 4.3 已实现但实际零到账（不是默认关，是条件/缺陷）

| 项 | 9905 证据 | 结论/建议 |
| --- | --- | --- |
| 居民订单里程碑（O1） | 91 次 `known:false`、`milestone-count-missing`，0 次领取 | 计数 `cntMap[1/7/8]` 缺失；需先解决计数来源（进面板/同步字段），否则永远不领 |
| 珍珠采集（R5） | 145 次 `hire-item-reserved`，0 次收取 | 9905 设置 100（旧值）；降到 5 或 0 后验一次 |
| 免费水滴（R3） | 833 次 skip，0 次领取 | 9905 水量长期充足；不是缺陷，是条件不满足 |
| 材料商店购买（R6） | 145 次 `code 308`，0 次购买 | 9905 不可用/未解锁；需其他账号验证 |
| 公会土地（R9） | 71 次 code 109、212 次 harvestSkip，0 次收获 | 9905 无公会；不是实现问题 |
| 水车（R1） | 79 次成功，但 68 次错误、12-15 只收 1 桶后 `water-drop-sync-pending` | 已知缺陷：水滴同步未完成就停发；12-15 积压 60 桶；需查 `waitForWaterwheelReceiveSync` 的超时/重试策略 |
| 花架（R8） | 历史 2 次收金币；近期 0 | `flowerRackTargetArtId=null` + 双倍金币依赖；见 4.2 |

---

## 5. 明确不做（写进报告防后人重开）

### 5.1 硬红线

| 类别 | 入口 | 原因 / 依据 |
| --- | --- | --- |
| **付费** | 等级礼包 `c_lvlGift`（24h）、首充/累充/充值返利 `c_rchg*`、VIP `c_vip`、花礼盒 `c_flowerGift`、月卡、限购商店付费行、通行证付费轨、公会元宝捐献 | 需真实付款；协议化=绕过付费，封号风险最高 |
| **抽奖（负期望/需代币）** | 常驻抽奖、活动抽奖、装扮抽奖、龙舟/敦煌/圣诞/双十一等 14 个 ctrl、珍珠秘宝（100 珍珠/抽，EV 3.55 元宝/抽）、花灵图鉴抽卡（盲盒券只能礼包买） | §18.1：抽奖不做；产出非元宝或负期望 |
| **篡改游戏过程（小游戏）** | 花漾物语、鱼乐无穷、香卉甜糕、梳丝引线、喵铺消消、行蚁搬画、田园奇趣、巧理花庭、小动物百戏台 | 分数/步骤本地算完 `gameSync/move` 上报，协议化=伪造游戏结果，风险极高；宝箱元宝期望≈0.01/箱 |
| **自动答题** | 反诈答题/反诈引导、灯谜类活动 | §18.1 明确「自动答题」不做 |
| **需要真人好友** | 邀请任务（24160 元宝但需 10~65 个新人）、好友分享、召回好友、物品交换、公会花展 | 不可自给；好友分享 `c_open.closed=1` 且 PC 端 `invite` SDK 不可用。公会红包见 3.3（领取本身纯，但需要公会活人发包，本报告不作为首推） |
| **渠道 SDK 依赖（本轮不做）** | 侧边栏/桌面奖励、推送订阅、TT 金币任务、支付宝农场/小鸡、真花/奶茶联动、花之舞联动 | PC 端 SDK 能力缺失；渠道限定，只有当账号/渠道明确支持时才考虑 |
| **死接口** | 公会宝箱 `gs.fml.recvBox` | 客户端 0 UI 调用 + `c_fmlBld.$boxes` 配置空值，疑废弃接口 |
| **服务端直发** | 主线章节奖励 `c_storyMainChapter` | 客户端无领取接口，推断通关直发 |
| **手工输入** | 兑换码 `gs.redeem.useCode` | 码有有效期，是外部输入；适合手工录入提醒 |
| **账号身份不符** | 回归签到/回归通行证/召回活动 | 需回归身份；9905 同步包无 `playerBackTot`，已实测不是回归 |
| **已关闭/无数据** | share 16（`closed=1`）、share 15（无 type=1 礼包行）、活动 89~99 购买项 | 客观领不到；不要为它们排期 |

### 5.2 不是「不做」，是「非纯领取 / 需动作」（不算本报告的纯领取缺口）

| 类别 | 入口 | 需要的动作 / 消耗 |
| --- | --- | --- |
| 订单类 | 普通居民订单、特殊订单、顾客订单、宫廷订单、团队订单、视频单 | 先完成/提交订单；经验大头，撞保护线 |
| 花架/商店 | 花架上架与制作、材料商店购买、付费刷新 | 消耗花材/金币/元宝；Actions 不是纯领取 |
| 珍珠 | 珍珠秘宝抽奖、珍珠雇佣 | 消耗珍珠/雇佣书 |
| 公会 | 公会建设、公会森林能量、公会赛任务/宝箱、公会元宝捐献 | 消耗金币/元宝/花材/时间；需赛季/公会 |
| 花灵 | 花灵派遣、花灵图鉴抽卡 | 派遣需先放花灵；抽卡付费 |
| 其它 | 装饰繁荣度、剧情选项、活动生产动作（折纸/花瓶/投棒/点赞） | 消耗资源或需要前置动作 |

---

## 6. 疑点与其它发现（建议后续核实）

1. **两处 `DEFAULT_PROFILE_SETTINGS` 键集合不一致**：`work/automation-settings-defaults.mjs` 37 个键，`work/system/profile-settings-defaults.mjs` 39 个键；自动化层少了 `autoHandleCyclicNote` / `autoCompleteCyclicNoteHighestRewardTask`。当前 `normalizeProfileSettings` 显式把它们兜底为 false，行为一致，但违反 §18.2「两处默认值一致」的口径，后续改默认容易踩坑。
2. **模块注释/状态文案过期**：`sign-line.mjs` / `collection-line.mjs` / `task-extra-line.mjs` 头部仍写「默认关闭，待实机验证」，`collection-status.mjs` 的状态文案仍写「默认关闭，待实机验证」；实际默认已由 2026-12-16 批次改成 true。行为对，但会误导下一个改功能的人。
3. **动作日志规则表没有覆盖新领取 step/kind**：`work/system/action-log-rules.mjs` 有 `benefitBoxReceived` / `dailyTaskReceived` / `videoShareClaim` / `levelRewardClaim`，但没有 `signClaim` / `collectionClaim` / `mail` / `taskExtraClaim` / `yzCallDailyRecv`，`KIND_TEXT` 也没有 `dailySign`/`gradeReward`/`collectionRwd`/`mail`/`yz-call`。这些动作可能落成「执行动作/其他操作」而不是业务人话，控制台动作日志的可读性会打折。
4. **`c_actOfficials` 配置坏行**：row 105/205 的第二项奖励是单元素 `[500]`（缺 itemId）。严格按 `length<2` 跳过时两类型各少 500 → 合计 9000；按同族补成 `[1,500]` 则是 10000。实现时必须做防御并记录口径。
5. **`c_task_sys_lvl` 当前是金币不是元宝**：实解 6 个 `rwdO` 档合计 `[[11,10]]/[[11,20]]/[[11,30]]/[[11,100]]/[[11,200]]/[[11,300]]` = **金币660**；`docs/specs/2026-12-08-yuanbao-coverage` 里「元宝 160」是旧表结论。`claimLevelSysReward` 现在不是元宝来源。
6. **`taskTot.sysMap` 缺失**：12-16 实机登录包 `taskTot` keys 只有 main/dly/ach/inv/week；`TaskSysMgr._onSyncData` 读的是 `taskTot.sysMap`。系统任务 173 条要想做，先得解决「这个账本从哪来」。
7. **`roadGrow.recvMap` 缺失**：登录包 `roadGrow` 只有 `progress/recordMap/uTime`；`recordMap` 是时间戳不是已领记录。`claimRoadGrowReward` 因此永远 unknown → 开着也不发。修法需决策（unknown 时单次乐观试领 / 接受人工触发）。
8. **`orderMilestone` 计数缺失**：`cntMap[1/7/8]` 缺失 → 91 次 `known:false`、0 次领取。旧文档已记「伪造 0 会误判」，不能简单补 0。
9. **share 9 一次都没成功**：23 次全是 `freeWater_tips1 水滴已领取`。需要确认是 `waterwheel.skip` 已发奖、还是入口状态不对；在确认前不要再盲发。
10. **水车停发缺陷**：12-15 第 15 轮收第 1 桶后 `water-drop-sync-pending`，剩 59 桶没动；12-15 报告记「积压 60 个待收」。`waitForWaterwheelReceiveSync` 的超时/重试策略值得单独查。
11. **珍珠保留值旧账号未迁移**：代码默认已从 100 降到 5，但 9905 的 settings 仍是 100，`pearlHireItemReserveCount` 没有一次性迁移；结果 `pearlHireSkip` 145 次、珍珠线长期 0 雇佣。
12. **材料商店 9905 恒 `code 308`**：145 次错误，0 次购买。是账号不可用/未解锁还是接口变化，未定性。
13. **免费水滴 0 次领取**：833 次 skip（`plant-water-enough`/`no-empty-land`）。不是缺陷，但意味着「免费水滴」这条线在 9905 长期没有实际收益。
14. **`c_flowerPass` 与旧文档差异**：当前 720 行（18 期×40 级）免费轨 2880 元宝，旧文档写 52 行 2080；接口只确认 `gs.battlePass.recv/recvAll` 存在，**没有证明** `c_flowerPass` 就是 `battlePass` 那张表。做之前必须先核实映射，且 `recvAll` 可能含付费档。
15. **`c_reserve` 资格未知**：6 行 729 元宝，但 `gs.reserve.checkRwd` 的入参/资格（是否必须预约过）未验证；9905 是否可领未知。
16. **`c_share` 新增 89~100**：89~92 是活动道具购买（限1），93~97 无 award，98/99 是收纳房间道具，100 是冬序铃音看视频（1808×1 + 水滴10，限1）。只有 100 像「纯领取」，但属看视频类，需活动资格 + 合规判断。
17. **9905 普通居民订单 94 次提交 vs 默认关**：`ordinaryResidentOrderSubmitted` 94 次，而 `autoSubmitOrdinaryResidentOrdersForLevelUp` 默认 false。可能是 9905 设置里开过，或旧默认/env 兜底；未逐字段核对，列为待确认。
18. **大量既有错误未逐条定性**：`fmlLandStatusRefreshError` 1178 次、`materialShopHandleError` 145 次、`waterwheelReceiveError` 68 次、`videoShareClaimFailed` 84 次。本报告只按入口归类，没有逐条查根因；其中一部分是账号条件（无公会/不可用），但水车 68 次错误值得单独看。
19. **动作日志是否显示新领取动作未实机确认**：本报告只读 `action-log-rules.mjs` 源码，没有跑控制台看面板；如果规则表没有映射，可能显示为「其他操作」。
20. **`settingsMigrations.newRewardsDefaultOn` 迁移只改投影不写文件**：12-16 报告说「纯读投影，不写文件；下次真实写入时落盘」。如果进程一直只读，老账号文件里显式 false 会一直被投影纠正，但文件本身仍是 false；换版本/回滚时可能重新变回关。这是设计选择，但值得记录。

---

## 7. 依据索引

### 7.1 代码

| 文件 | 用途 |
| --- | --- |
| `work/automation-game-contract.mjs` | 全部领取接口契约（iface、参数、证据类型） |
| `work/system/profile-settings-defaults.mjs` | 账号设置默认值（39 键）、迁移标记 |
| `work/automation-settings-defaults.mjs` / `work/automation-settings-normalize.mjs` | 自动化层默认值、规范化、读取 |
| `work/system/setting-availability.mjs` | 每个设置键是否已接线（当前全部 wired:true） |
| `work/system/action-log-rules.mjs` | 动作日志人话规则表 |
| `work/sign-claim.mjs` / `work/sign-line.mjs` / `work/sign-state.mjs` | 签到 + 累计档 |
| `work/collection-state.mjs` / `collection-line.mjs` / `collection-status.mjs` | 花艺三线 |
| `work/task-extra-line.mjs` / `task-extra-state.mjs` | 周活跃 + 成长宝箱 |
| `work/level-reward-line.mjs` / `level-reward-state.mjs` | 等级奖励补领 |
| `work/mail-line.mjs` / `mail-state.mjs` | 邮件 |
| `work/act-yz-call-line.mjs` | 为紫打call |
| `work/video-share-line.mjs` / `video-reward.mjs` / `free-giftbag-line.mjs` / `free-giftbag.mjs` | 9 个看视频/分享入口 |
| `work/garden-share-reward-line.mjs` / `level-up-share-reward.mjs` / `flower-art-first-share-reward.mjs` | 升级分享、花艺首分享 |
| `work/benefit-box-line.mjs` / `daily-task-line.mjs` / `garden-palace-order-line.mjs` / `order-milestone-line.mjs` | 福利箱、每日、主线、里程碑 |
| `work/waterwheel-bucket-line.mjs` / `garden-free-water-receive-line.mjs` / `garden-pearl-line.mjs` / `garden-material-shop-line.mjs` / `garden-flower-rack-line.mjs` / `heartbeat-line.mjs` | 资源线 |
| `work/cyclic-note-line.mjs` / `garden-cyclic-story-line.mjs` | 花笺集芳 / 莳花纪闻 |
| `work/cycle-reward-steps.mjs` | 奖励段显式顺序表 |

### 7.2 文档

| 文档 | 用途 |
| --- | --- |
| `docs/specs/2026-12-08-interface-line-inventory/spec.md` | 146 条界面线入口全量盘点、明确不做清单 |
| `docs/specs/2026-12-08-yuanbao-coverage/spec.md` | 73 表/1585 行氪金来源三态、收益数字（旧配置） |
| `docs/specs/2026-12-08-default-skip-audit/spec.md` | 41 条默认跳过/默认丢弃审计 |
| `docs/specs/2026-12-09-gameplay-handbook/activities.md` | 活动面板族：当日型/攒档型/小游戏/抽奖/77 通用 recv |
| `docs/specs/2026-12-09-gameplay-handbook/growth-and-social.md` | 任务成长/花艺/公会/社交/珍珠 |
| `docs/specs/2026-12-09-claim-idempotency/spec.md` | 27 条领取路径幂等审计 |
| `docs/specs/2026-12-15-verify-9905-once/report.md` | 9905 once、回归福利检查 |
| `docs/specs/2026-12-15-verify-9905-loop/report.md` | 15 轮 loop、9 个分享入口逐项结果、水车积压 |
| `docs/specs/2026-12-15-yz-call-daily/report.md` | 为紫打call 4 次 once、跨进程账本 |
| `docs/specs/2026-12-15-official-update-530.0.16/report.md` | 530.0.16 新增活动/分享位、评估结论 |
| `docs/specs/2026-12-16-default-on-verify/report.md` | 7 项默认开 + 9905 实机验证、等级奖励 2 项验证 |
| `docs/specs/2026-12-16-daily-inspection/report.md` | 版本/数据未变、为紫 composed 修复 |

### 7.3 配置与日志

- 配置：`work/g-data.899f0.text`（530.0.16 当前激活，363 表）；本报告用 `work/flower-level-config.mjs` 的 `findConfigTable` + `decodeConfigRows` 实解。
- 日志：`runtime/logs/2088000000000001/auto-plant-*.log`（全量扫描 step；正文次数为 step 计数）。
- 关键日志证据：`signClaim`/`collectionClaim`/`yzCallDailyRecv` 成功；`mailPlan`/`taskExtraPlan`/`levelRewardPlan` 的 idle/unknown；`videoShareClaim` 按 shareId 的成功/失败计数；`waterwheelReceiveStop`。

---

## 8. 只读声明

本次为**只读盘点**：

- 未修改 `work/` 下任何业务代码、测试、配置、脚本；
- 未执行 `git add` / `commit` / `push`；未创建分支/工作树；
- 未启动/停止控制台，未跑 once/loop，未连接任何账号，未发送任何游戏请求；
- 未读取或输出任何密钥、token、cookie；
- 唯一写入产物：本文件 `docs/specs/2026-12-16-auto-claim-gap/inventory.md`。

报告中的收益数字均标注来源；未取到数值的地方写「未取到数值」并给依据，没有按接口数量×想象单价估算。

