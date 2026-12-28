# 游戏内资源获取来源总表（只读盘点）

- 日期：2026-12-23 首版；2026-12-25 实机进展回填（北京时间）
- 归属：时间线树 `tree-4d8edd577e4b1db5` / 任务 `res-atlas`；12-25 回填任务 `task-247`
- 性质：12-23 只读盘点；12-25 仅按已核实实机记录回填表行与计划，不新增请求，未改业务代码/测试/配置；只改本目录文档。
- 数据基线：客户端 540.0.6，当前激活配置 `work/g-data.970f2.text`（364 表）；12-23 01:12:46 只读登录快照（21 个在期活动实例）；12-23 01:23:41 测试号状态快照；`runtime/logs` 全量脱敏汇总（108 个 `.log`，最新 12-23）。
- 实机对象：只引用测试号；主号不用于任何收益结论。

## 0. 读法（证据分级，先看这里）

| 标记 | 含义 |
| --- | --- |
| 【配置/代码】 | 直接从当前 `g-data.970f2` 解码，或当前 `work/` 代码/设置默认值证明的规则与上限；**不等于今天可领** |
| 【旧快照/文档】 | `docs/specs` 既有记录或 `runtime` 日志/状态快照；代表历史发生过，可能已变 |
| 【仍缺实机】 | 没有成功回执或当前账本不可读；不能按收入计算 |

- **配置累计上限/全表合计是规则上限，不是收入**。只有登录包账本可读、前置满足、且本轮实际领到的部分才算净收益。
- 日重置多数 00:00；周重置周一 00:00；活动起止以 `actTot.map.<batch>.ems` 为准（旧报告：desc 与 ems 冲突时以 ems 为准）。
- 表内日期均在 2026 年（“12-23”=2026-12-23）。
- 日志计数来自 `runtime/logs` 的脱敏汇总（只统计 step/布尔/字段，不贴原值、不贴账号标识）；日志含测试/重试，次数仅作“曾发生过”的线索，不是净到账。
- 旧文档数字若来自旧配置版本，本表以标【配置/代码】的 970f2 实解为准。
- 标有「12-25 实机」的内容为 2026-12-25 受控实机/只读复核结果（来源：本目录进度文档与 `iteration-log.md`）；旧 12-23 配置与旧快照保留对照，不把配置上限当到账。

## 1. 测试号基线（12-23 旧快照 + 12-25 当前水位，先读）

| 字段 | 值 |
| --- | --- |
| 状态快照 | `updatedAt` 2026-12-23 01:23:41 |
| 等级 | 15（经验 21637 / 36500） |
| 主线 | taskId 490001、taskIndex 49（49.花坊累计兑1次花） |
| 土地 | 28 块 |
| 资产（仅计数） | 水滴 604（显示 604/65）、元宝 1397、金币 2869、花坊币 599、珍珠 7000 |
| 雇佣书 | 82；`pearlHireItemReserveCount=100`、`canRecvNum=0`（旧设置卡住雇佣） |
| 周活跃 / 成长积分 | 周活跃 55（首档 100）；`boxScore=0` |
| 双倍金币 | `videoDouble.active=true`、eTime 2026-12-23 05:23（约 4h） |
| 12-23 最新日志 | 签到 done；福利宝箱 8 次；珍珠每日免费已领；`taskExtraPlan` weekActivity=55 → idle；`levelRewardPlan` sysProgressKnown=false / roadProgressKnown=false → 未知不领；`mailPlan` 声称 3 封/538 元宝，随后 3 次 `$mail_hasPicked` 失败；`freeWaterReceiveSkip`、`waterwheelReceiveSkip` 均为 no-empty-land；水车剩 60 桶、库存 8/8 |

> 这只是当前水位，不是收益证明；作排期和预算时使用。

### 1.1 2026-12-25 当前水位（约 20:18 只读核实）

| 字段 | 值 | 来源/口径 |
| --- | --- | --- |
| 金币 | 93,065 | 10:39 旧完整快照（已含花架、每日任务等动作后读数）；不是 20:18 全量后值 |
| 元宝 | 1,333（20:12 为 1,315，20:18 +18） | **20:18 最新登录后值**（`month-flower-scan` 只读回包） |
| 水滴 | 638/130 | 10:39 旧完整快照（显示/上限） |
| 珍珠 | 7,940 | 旧快照 |
| 花坊币 | 609 | 旧快照 |
| 丝缎 | 50 | 旧快照 |
| 建材 | 0 | 旧快照 |
| 雇佣书 | 82 | 旧快照；受珍珠每日免费 +2（80→82） |
| 花材 | 21/16/2 | 旧快照（花架 R20 后余料） |
| 等级 / 经验 | 15 / 28,117 / 36,500 | 旧快照（每日任务 +6,480 后） |
| VIP | `vipActive=true` | **20:18 最新登录后值**（20:12 领 60 分卡后生效） |

> 口径：**只有元宝 1,333 与 `vipActive=true` 是 20:18 最新登录后值**；其余来自 10:39 旧完整快照或各次动作后读数，不得把旧快照冒充 20:18 全量后值。`month-flower-scan` 该次只回元宝等字段，水/金币/经验未随之刷新。

## 2. 全量来源总表

### A. 签到 / 活跃 / 任务 / 邮件 / 日常福利

| # | 来源分类 | 入口 / 接口或配置证据（相对文件/字段） | 奖励内容 / 数量口径 | 日/周/活动上限与重置时间 | 前置条件 | 当前自动化状态（模块·默认·UI/env） | 实机状态（已验/未验·历史日期） | 净收益判断与付费边界 | 缺口 / 待核对证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | 每日签到 | 【配置/代码】`gs.sign.sign {patchDay:null}`；`work/sign-claim.mjs`、`sign-config.mjs`；`c_sign#1..60.rewards`、`c_sign#-1.$grade/$gradeReward` | 按日发 `rewards`；60 日周期合计 元宝×400、水滴×760、金币×200000、花坊币×600（全周期配置，非当日） | 每日 1 次；60 日一循环（`$circleDays=30`/`$newEndDay=30`/`$circleEndDay=60`）；每日 0 点重置；单轮≤5（`DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND=5`）、失败冷却 10 分钟 | 系统开启（旧盘点记 `c_open.sys_sign` ≈主线第 32 步）；`signTot` 账本可读；只发 `patchDay:null`，不付费补签 | `work/sign-line.mjs`；`claimDailySignReward` 默认 true（显式 false 才关）；WebUI 开关；env `AUTO_CLAIM_SIGN_MAX_PER_ROUND` | 已验到账：`signClaim` 8 次（12-16…12-23，12-23 1 次）；12-16 第二次「今日已签到」零请求 | 强正、零成本、免费；默认开 | 无；保持每日一次不重发 |
| A2 | 累计签到 7/14/21/28 档 | 【配置/代码】`gs.sign.recvGradeRwd {gradeIdx}`；`c_sign#-1.$grade=[7,14,21,28]`、`$gradeReward`；`work/sign-claim.mjs` | 7 天→水滴×60；14 天→花坊币×100；21 天→加速卡×100；28 天→元宝×100 | 每周期每档 1 次；累计天数取 `$usrTot.sign.doneCount+patches.length`；无额外日上限 | 累计签到天数达到档位；`signTot.sign.gradeRecord` 可读 | `claimSignGradeReward=true`（跟随 A1 主开关）；WebUI；单轮同 A1 | 未验到账：无 signGrade 成功事件；12-23 `signClaimPlan` signDay=9、totalSignDays=8、pendingCount=0、candidateCount=0 | 确定正、免费、一次性 | 等累计天数；核对 `gradeRecord` 是否已领。若 8 天仍无候选需先查账本 |
| A3 | 连续 7 天签到（活动） | 【配置/文档】`gs.sign.sign_seven {day}`；`c_sign.rewards_seven`；`$sevenDayOpen=270001`；旧盘点 `work/sign-state.mjs` 只记不写 | 7 日合计（旧实解）：元宝×288、水滴×155、金币×107776、加速卡×75、花坊币×188、随机培育材料×5、多种药剂/土壤、轮生冬青×1 | 活动期内 7 日；重启看活动实例；12-23 快照全文无 270001 → 当前不在期 | `$sevenDayOpen=270001` 开启且在期 | 未实现（契约有 `sign_seven` 名，未发请求） | 未验；12-23 不在期 | 免费正收益但当前不可得 | 下次活动在期再评估；不要现在实现/探测 |
| A4 | 周活跃 5 档 | 【配置/代码】`gs.taskWeek.recv {id}`；`task-extra-line/state/config.mjs`；`c_task_week` 30260001..5 | 100→元宝10+水20；200→元宝10+雇佣书2；350→元宝15+加速卡20；500→元宝15+花坊币30；650→元宝20+雇佣书5；合计 **70 元宝/周** | 每周一 0:00 重置；5 档各 1 次；单轮≤5（`DEFAULT_MAX_CLAIMS_PER_ROUND=5`） | 周活跃度达档（`taskTot.week.progress[3026]`）；`recvMap` 可读 | `task-extra-line.mjs`；`claimTaskWeekReward=true` 默认；WebUI；env `AUTO_CLAIM_TASK_EXTRA_MAX_PER_ROUND`=5 | 未验到账：12-23 `weekActivity=55`、weekProgressKnown=true、候选 0 | 确定正、免费、每周固定 70 元宝 | 12-23 只差 45 活跃度；到 100 后受控 once 验 30260001；不要跨周丢账本 |
| A5 | 成长之路宝箱（4 档） | 【配置/代码】`gs.roadGrow.recvBox {idx}`；`c_task_roadGrow#-1.$grade=[10,25,60,100]`、`$gradeReward=[[11,10000],[1008,1],[1008,1],[21282,1]]`；`task-extra-line/state` | 10 分→金币×10000；25 分→VIP 特权卡(1天)×1；60 分→VIP 特权卡(1天)×1；100 分→粉红木槿花×1 | 每号一次（`gradeRecord` 下标）；`$grade` 为门槛值、`idx` 是 0..3 下标 | `roadGrow.score` 达门槛且 `gradeRecord` 可读；须在周活跃领完后算（会抬 score） | `claimRoadGrowBoxReward=true` 默认；WebUI；同 `task-extra` 单轮≤5；60 分档有独立隔离门 `AUTO_ONLY=roadgrow-box60`（`ACTION=auto-loop`+`MAX_CYCLES=1`，仅 `recvBox {idx:2}`） | 已验到账：12-25 20:12 一次 `AUTO_ONLY=roadgrow-box60` → `gs.roadGrow.recvBox {idx:2}`，状态 confirmed、targetClaimed=true；20:18 登录 `vipActive=true`。12-23 旧记录 `boxScore=0`/候选 0；12-16 曾 `boxScoreKnown:false` | 确定正、免费；VIP 卡可再换每日礼包（见 A18） | 60 分档已领；到期/时长字段未取得，不写精确到期时刻，只记 20:12 起约 24h，待 12/26 00:00 后只读 scan 验证；其余档未见实机到账 |
| A6 | 成长之路等级节点（7 个） | 【配置/代码】`gs.roadGrow.recv {id}`；`c_task_roadGrow` type=2 行 20001..20007；`level-reward-line/state/progress.mjs` | 6/12 级→元宝×10；9/14/16/18/20 级→随机土壤×2；7 个合计 元宝×20 + 随机土壤×10 | 每号一次；无日限；需等级 6/9/12/14/16/18/20 | 账号等级；`roadGrow.recvMap`（登录包当前缺失 → 未知不领） | `level-reward-line.mjs`；`claimRoadGrowReward=false` 默认；WebUI；测试号设置已显式 true（12-23 日志 true） | **部分已验**：12-16 手动 `gs.roadGrow.recv` 20001/20002/20003 成功（元宝×20、随机土壤×2）；12-23 `roadProgressKnown=false` → 候选 0 | 确定正、免费；但被账本缺失卡住 | `roadGrow.recvMap` 登录包缺失（12-16 已记录）；需“未知账本首次受控试领”策略或重新同步；勿遍历历史等级 |
| A7 | 成长之路行为任务（57 条，新发现缺口） | 【配置/代码】`gs.roadGrow.recv {id}`（同一接口）；`c_task_roadGrow` 中 type≠2 的 57 条；`level-reward-config.mjs` 只保留 type=2，work 内其它模块零引用 | 57 条合计（配置全量）：元宝×140、水×60、金币×25000、随机药剂×14、随机肥料×12、随机土壤×8、花坊币×55、抑菌剂×2、草木灰×2、黄土×2 | `$refreshTime=[0]`；旧手册称“每日 0 点刷新”，`$labelMax=7` 分 7 组；**刷新/分组语义仍缺实机** | 行为达成（收获/订单/顾客/宫廷/培育/购买/公会/好友等 39 个 type）；`roadGrow.recvMap` 缺失 | **未实现**：除 7 个等级节点外无任何领取代码；0 请求 | 未验；12-23 日志无任何该 57 项领取 | 若配置为每日刷新：上限约 140 元宝/日 + 60 水 + 25k 金币；**未证前不得当收入** | 最高优先只读复核：刷新周期、哪些行为可自然达成、是否共用 recvMap、是否与等级节点同一账本 |
| A8 | 任务系统等级奖励 `recvLvlRwd` | 【配置/代码】`gs.taskSys.recvLvlRwd {classify,lvl}`；`c_task_sys_lvl.rwdO`；`level-reward-*.mjs` | 当前 970f2 是金币：1 级×10、4 级×20、5 级×30、10 级×100、11 级×200、17 级×300（合计 660 金币）；`$maxLvl=10` → 客户端可见 160 金币（旧 12-08 文档写元宝已过时） | 每级一次；无重置；`classify=1` | 等级达到且 `taskTot.sysMap[1].lvlRwds` 可读 | `claimLevelSysReward=false` 默认；WebUI；测试号设置 true；`level-reward-line.mjs` | 未成功：12-16 实测 `gs.taskSys.recvLvlRwd` 返回 `$act_unOpen`「活动未开启」；12-23 `sysProgressKnown=false`（无 sysMap）→ 0 候选 | 免费但收益很小（最多 160 金币）；被服务端活动未开 + 账本双重阻塞 | `taskTot.sysMap` 不在登录包（12-16 报告 keys 只有 main/dly/ach/inv/week）；等 `$act_unOpen` 解除 |
| A9 | 系统任务 173 条 | 【配置/代码】`gs.taskSys.recv {taskId}` / `recvOneKey {classify,grpId}`；`c_task_sys` 173 条有奖励（+1 meta） | 全表合计 **元宝×865 + 经验×11489**（每条 `[[1,5],[2,n]]`）；`$limitTimes` 限制每分类 15 次/日 | 每任务一次？按 `taskTot.sysMap`；每分类每日最多 15 次；`$openIds` 含 friend/crossFrd | `taskTot.sysMap` **登录包缺失**（12-16）；系统任务分组 classify/grpId | **未实现**（仅契约注释；非等级部分无调用点） | 未验，0 请求；12-23 无 sysMap 证据 | 全表最高潜在（865 元宝 + 11489 经验），免费但**账本未知**；经验会撞保护线 | 先解决 `sysMap` 来源；`$limitTimes` 需要按分类核对；不要直接批量 recvOneKey |
| A10 | 成就 17 条 | 【配置/代码】`gs.taskAch.recv {id}` / `recvOneKey {id}`；`c_task_ach` 17 条奖励行，`achPoint` 全 0 | 17 个花种/花瓶（0 元宝）：如 21072、21066、21070、3014 等 | 每成就 1 次；无重置；累计行为 | `taskTot.ach` 已在登录包（12-16 报告）；需要成就达成 | **未实现**（work 对 `gs.taskAch.recv` 0 命中） | 未验，0 请求 | 免费高确定性；直接收益 0 元宝，17 个花种/花瓶需再种/上架才能变现 | 新增最小领取模块；`id=100001 观看视频50次` 依赖广告能力，可跳过 |
| A11 | 每日任务 + 每日活跃宝箱 | 【配置/代码】`gs.taskDly.enter/recv/recvBox {idx}`；`c_task_dly` 11 个任务模板 + meta `$randTaskNum=3`、`$refreshTime=[0]`、`$boxes=[[30,951],[60,952],[100,953]]`、`$boxes2=[[60,1024]]` | 每天抽 3 个任务，按 `rewards` 发经验/金币等；30/60/100 活跃→每日活跃礼包；60 活跃另发一星卡包 | 每日 0 点刷新；每任务 1 次、每宝箱 1 次；每轮最多 12 步（`DAILY_TASK_MAX_ACTIONS_PER_CYCLE` 默认 12） | `taskTot.dly` 可读；任务进度达成 | `work/daily-task-line.mjs`；env `AUTO_DAILY_TASKS` 默认开（显式 `0` 才关）；`dailyTask*` 状态；单条隔离门 `AUTO_ONLY=daily-task`（提交 dc0ddfd + 783e8b1；至多 1 次 `gs.taskDly.recv{id}`，预算 `MAX_PER_CYCLE` 只能显式 6） | 已验到账：12-25 `AUTO_ONLY=daily-task` 首验领 30150001 成功 → 金币 +5,184、经验 +6,480，今日分 0→15、已领 1/待领 0；仅 1 次 recv。实测远高于配置预估 40/50，只按实际账本记账，不推定其它。旧记录 `dailyTaskReceived` 10 次（12-04…12-21）、`dailyTaskBoxReceived` 4 次（至 12-21） | 正收益、免费；日常长期 | 首验因经验保护重入同步多占 1 格、配对 sync 超预算，旧 attempt 落 unknown；lead 按实际到账人工对账 confirmed。修复后已领 0 重复仅 3 条启动同步；`MAX=6` 下全新待领任务的自动 confirmed 尚待下一自然日；每日任务领取实测经验保护会允许成功。宝箱档/礼包内容仍未兑/未拆（未知） |
| A12 | 主线任务 | 【配置/代码】`gs.taskMain.recv`（literal）；`work/main-task-state.mjs`；`c_task_main` 701 行 | 全表 1000 元宝 + 600 经验 + 11.18 万金币 + 104 加速卡 + 2610 花坊币等（全链汇总，非日收入）；当前第 49 步 | 顺序一次性；无每日重置；每轮有 `MAIN_TASK_MAX_SUBMIT_PER_CYCLE` | 当前主线进度完成；`taskTot.main` 可读 | env `AUTO_SUBMIT_MAIN_TASKS` 默认开（显式 0 关）；`main-task-state.mjs` | 已验：`mainTaskSubmitDone` 22 次（12-04…12-21）；12-23 主线 49 | 免费正收益；推进解锁新系统 | 无；与经验保护联动，别越线 |
| A13 | 主线章节奖励 | 【配置/文档】`c_storyMainChapter` 180 条奖励行；客户端只有展示（旧盘点 `gs.storyMain.enter/unlock`） | 全表合计：元宝×360、水滴×900、金币×54000、加速卡×1080、花坊币×1080、雇佣书×180 | 章节通关一次性；无领取接口 | 通关对应章节 | **未实现/疑服务器直发**；无 `recv` 契约 | 未验；无领取记录 | 若有独立领取则正收益；当前**不应计入** | 需查通关时是否已随邮件/直发到账；否则需找接口（禁止猜） |
| A14 | 邮件附件（补偿/活动结算） | 【配置/代码】`gs.mail.getList`（缺 mailTot 时补拉）、`gs.mail.pick {msId,allId}`；`c_mail` 366 行；`work/mail-line.mjs`、`mail-state.mjs` | 按邮件 `c_rwd` 附件；12-23 `mailPlan` 声称 3 封/538 元宝；历史单封最高 7200 元宝（旧盘点） | 单轮最多 8 次（`DEFAULT_MAX_ACTIONS_PER_CYCLE=8`）、失败冷却 10 分钟；邮件过期即删（旧盘点主流 168h、冲榜 720h，最长 8760h） | `mailTot` 或 `gs.mail.getList`；未领附件；`mailClaimRespectExperienceGuard=true` | `work/mail-line.mjs`；`claimMailRewards=true` 默认；WebUI；env `AUTO_CLAIM_MAIL_MAX_PER_CYCLE` | **部分已验**：12-16 22:57 领到 1 封（元宝×50）、23:03 领到 allId 41（元宝×288）；12-23 `mailPlan` 3 封/538 → 3 次 `$mail_hasPicked` 失败；`mailClaimFailed` 累计 75 次（12-16…12-23） | 强正（若有真未领）；但重复失败有风控风险，当前账本不可信 | `isPick` 滞后/本地 `mailKey` 未落盘（12-16 报告明确说过）；先修已领缓存再复测；`mailListFetched` 21 次 |
| A15 | 福利宝箱 | 【配置/代码】`gs.benefitBox.draw {}`；`c_benefitBox` 105 行加权池，meta `$boxMax=8`、`$boxCd=3600`；`benefit-box-line/state.mjs` | 加权随机：元宝 1~12、水滴、金币、加速卡、花坊币等；非固定（旧实解每箱期望 元宝0.50/水1.28/金币113，仅估算） | `$boxCd=3600` 每 3600 秒积 1 箱（最多 8）；任意时刻有库存可领；服务端 `drawCnt/resetCntTime` | 登录 `benefitBoxTot` 可读；`c_open.sys_benefitBox` ≈主线 210001 | `work/benefit-box-line.mjs`；env `AUTO_BENEFIT_BOX` 默认开（`0` 关）；无账号设置键；隔离门 `AUTO_ONLY=benefit-box`（提交 0a45c2a；仅 once(auto-loop, MAX_CYCLES=1)，每次至多 1 次 `gs.benefitBox.draw {}`，显式队列 min≥3000、max 只能 5 或 6） | 已验到账：12-25 `AUTO_ONLY=benefit-box` 8/8 箱 confirmed，可用 8→0、`canReceive=false` 今日已领完；可见净增 金币 +664、元宝 +8、水滴 +9；第 4、6 箱可比资源字段 Δ0（名额已消耗，不估算未观测物品，不计现金收益）。旧 `benefitBoxReceived` 99 次（12-04…12-23） | 正期望、免费；默认开 | 今日已领完、`canReceive=false` 停发等回补；期望不是确定收益，未观测物品不估 |
| A16 | 免费水滴 | 【配置/代码】`gs.freeWater.recv {idx}`；`c_gameCfg` `$freeWaterTime=[[11,14],[17,21]]`、`$freeWaterNum=[7,30]`；`work/garden-free-water-receive-line.mjs` | 每窗 30 水滴，2 窗 → 上限 60 水/日（仅当需要补水） | 每日 11:00–14:00、17:00–21:00；每窗 1 次；错过可用 share13 视频补领（B6） | `c_open.sys_freeWater`（旧记 `$mainTask 200001`）；地块需要水 | `garden-free-water-receive-line.mjs`；env `AUTO_HANDLE_FREE_WATER` 默认开（0 关）；`AUTO_FREE_WATER_THRESHOLD` 默认 16 | **未验到账**：`freeWaterReceiveSkip` 1426 次（12-03…12-23），12-23 因 no-empty-land 跳过；`freeWaterReceivedCount=0` | 免费正收益但条件：水已满/无空地时不领 | 水 604 已满 → 不算缺口；等有需水地块自动触发实机 |
| A17 | 为紫打call 每日免费道具 | 【配置/代码】`gs.actYzCall.dailyRecv {batchId}`；`work/act-yz-call-line.mjs`；`c_actYzCall`（tmpType 5801，12-23 在期，batchId 122） | 每日 荧光棒（1034）×3（文档实解） | 每日 1 次；0 点重置；`drTime` 不在同步包 → 本地按日账本；失败当天停 | 活动 5801 在期（12-23 在期）；面板入口自动触发 | `act-yz-call-line.mjs`；`claimYzCallDailyRewards=true` 默认；WebUI | 已验到账：`yzCallDailyRecv` 10 次（12-15…12-23，12-23 1 次） | 免费正收益；但只是活动道具，不是通用货币 | 档位奖需 `draw` 投棒（消耗道具）→ 本工程不做；活动到期即作废 |
| A18 | 每日 VIP 礼包（含 VIP 卡计时） | 【配置/代码】`gs.rchgCard.recv {type:1}`；`gs.bag.use {iid:1008,num:1,useDstValue:0}`；`c_item#1008`（sTime=24h）、`c_rchg#110.dailyItems=[[1,18],[7,10]]`；`work/vip-timing-line/state.mjs` | VIP 卡有效期 24h；每日礼包 18 元宝 + 10 水；最佳在 20:00–23:00 用卡跨 2 个自然日领 2 次 | 每日 1 次；VIP 卡 24h 可叠加（文档推断；服务端未实测）；推荐用卡窗口 20:00–23:00（自动化默认参数） | 需 VIP 特权卡×1（免费来源仅成长之路 25/60 分宝箱，各 1 张；12-25 已领 60 分档后 `vipActive=true`） | `vip-timing-line.mjs`；env `AUTO_VIP_TIMING` 默认 **false**；`VIP_TIMING_REAL_MACHINE_VERIFIED=false`；窗口默认 20:00–23:00 | 12-25 20:18 只读登录 `vipActive=true`（60 分卡 20:12 生效）；每日礼包是否领取/自动到账本次无字段，不计收益；`AUTO_VIP_TIMING` 默认关保持 | 若卡免费则正（18元宝+10水/日×2）；**不得买卡** | 60 分卡已生效；VIP 有效期内按受控 1–2 请求实机礼包；默认关保持；到期时刻未取得，不精确推断 |

### B. 视频与分享（当前默认开 10 项 + 其它 share 位）

> 默认开 10 项 = 7 个看视频入口（`claimShopGiftbagYuanbaoVideo`、`claimShopGiftbagWaterVideo`、`claimWaterwheelVideoReward`、`claimPearlVideoReward`、`claimDoubleGoldVideo`、`claimWaterSupplementVideo`、`claimGuildVideoReward`）+ 3 个分享入口（`claimLevelUpShareReward`、`claimFlowerArtFirstShareReward`、`claimCultivationShareReward`）。默认语义：设置显式 false 才关，否则开；详见 `work/video-reward.mjs` 与 `work/automation-settings-defaults.mjs`。

| # | 来源分类 | 入口 / 接口或配置证据（相对文件/字段） | 奖励内容 / 数量口径 | 日/周/活动上限与重置时间 | 前置条件 | 当前自动化状态（模块·默认·UI/env） | 实机状态（已验/未验·历史日期） | 净收益判断与付费边界 | 缺口 / 待核对证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B1 | 商城礼包看视频领元宝（默认开） | 【配置/代码】`gs.shopGiftbag.enter` + `gs.usr.share {shareId:8, ext:{opType:1,id:shopId}}`；`c_shop_giftbag#1`（唯一 type=1，shareId=8）；`work/free-giftbag-line.mjs` | `items=[[1,5],[1,6],[1,7],[1,8]]` 四选一 → 5~8 元宝/次；`dLimit=["4"]`、`cd=7200` → 4 次/日、间隔 2h → 20~32 元宝/日 | 4 次/日；2h 冷却；每日 0 点重置；`c_share#8.limit=20` | 需 `gs.shopGiftbag.enter` 状态；商城免费礼包 | `claimShopGiftbagYuanbaoVideo=true` 默认；`free-giftbag-line.mjs`；无旧 env 依赖（旧 `AUTO_CLAIM_FREE_GIFTBAG=1` 只兼容） | 已验到账：`freeGiftbagClaim` 23 次（含 12-23:1）；12-15 曾记 26 元宝/次 | 确定正、免费；默认开 | 无；继续按冷却不重复 |
| B2 | 商城礼包看视频领水滴（默认开） | 【配置/代码】`gs.usr.share shareId:15`；`c_share#15`（limit 10、cd 180） | **无礼包行**：当前 `c_shop_giftbag` 无 type=1 且 shareId=15 的行 → 无候选、无数量 | 无；动态数据缺 | 无数据 | `claimShopGiftbagWaterVideo=true` 默认；`free-giftbag-line.mjs` | 未验/永远 0 候选（12-16 盘点一致） | 0 收益；开关悬空 | 若后续版本新增行再评估；现在不要视为来源 |
| B3 | 水车视频奖励（默认开） | 【配置/代码】`gs.usr.share {shareId:9}`；`c_share#9.award=[[7,30]]`、limit=6；`work/video-share-line.mjs` | 水滴×30/次 × limit 6 → **180 水/日**（另水车视频桶本身的水，见 C3） | 6 次/日；需水车视频桶流程 | 先有视频桶并 `skip`/`recv`；`$bucketShareId=9` | `claimWaterwheelVideoReward=true` 默认；`videoShareClaim` 同日配额/冷却 | 未稳定验证：12-16 盘点 0 成功/23 次业务拒绝；全日志 `videoShareClaim` shareId9 仅 1 条 | 若成功则强正、免费；当前不能当收入 | 默认 `skipWaterwheelVideoBuckets=false` 保留；见 C3；需要核对拒绝原因 |
| B4 | 观看视频领珍珠（默认开） | 【配置/代码】`gs.usr.share {shareId:10}`；`c_share#10.award=[[1006,500]]`、limit=2 | 珍珠×500/次 ×2 → **1000 珍珠/日** | 2 次/日（`c_share.limit=2`） | 活动/分享入口可用 | `claimPearlVideoReward=true` 默认；`videoShareClaim` | **已验**：测试号日志 `videoShareClaim` shareId10 共 15 条；12-23 仍有成功（shareId 10/11） | 强正、免费、默认开；珍珠可再雇采集 | 无；注意 `c_share.limit` 是上限不是到账；别超日额 |
| B5 | 双倍金币（默认开） | 【配置/代码】`gs.usr.share {shareId:11}`；`c_share#11` 无 award；`c_gameCfg.$videoGldAdd=10000`、`$videoDoubleTime=14400`；`videoDouble.eTime` | 金币产出 +100%（10000 基点）持续 4h；没有立即道具 | `c_share#11.limit=999`；无固定日上限；buff 到期看 eTime；12-23 `videoDouble.active=true` 至 05:23 | 入口 `share_DoubleGld` 开启；有金币产出（花架/订单）才有价值 | `claimDoubleGoldVideo=true` 默认；`video-share-line.mjs` | **已验**：shareId11 成功 10 条（日志），12-23 仍活跃；12-16 曾记 4 次 | 正收益但依赖金币产能；免费、默认开 | 无；只能在有产出时放大 |
| B6 | 水滴补领（默认开） | 【配置/代码】`gs.usr.share {shareId:13, ext:{opType:1,id:0/1}}`；`c_share#13` 无 award；`c_gameCfg.$freeWaterNum=[7,30]` | 30 水滴/次；id 必须是 receiveIdx 0/1（对应上午/下午窗） | `c_share#13.limit=3`；补领错过的免费水滴窗口 | 免费窗未领/过期后可补；目标 idx 合法 | `claimWaterSupplementVideo=true` 默认；`video-share-line.mjs` | **已验**：shareId13 成功 5 条；12-16 曾有 quota-exhausted（3/3） | 正收益、免费；但优先直接领免费窗（A16） | 无；不要用视频补领替代免费窗 |
| B7 | 公会视频建设（默认开） | 【配置/代码】`gs.usr.share {shareId:14, ext:{opType:1,id:1}}`；`c_share#14.limit=1`；旧实解 `c_fmlBld#1.rwds=[[1,10]]` | 元宝×10 + 公会币×20 + 财富×20 / 日（旧实解） | 1 次/日；需已加入公会 | 已加入公会；`fml` 系统；`claimGuildVideoReward` | 默认 true；`video-share-line.mjs` | **未成功**：旧盘点 22 次 `$fml_notJoined`；测试号未入公会 | 若入会则正，当前 0；不得为此付费入会 | 公会门槛；需先入会且发起请求；不把 10 元宝当现有 |
| B8 | 升级弹窗分享（默认开） | 【配置/代码】`gs.usr.share {shareId:4, ext:{opType:1,id:等级}}`；`c_share#4.award=[[7,5],[1,5],[11,1000]]`；`work/level-up-share-reward.mjs` 接线 | 元宝×5 + 水×5 + 金币×1000 / 次（按等级触发） | `c_share#4.limit=50`；本地自设 3 次/日、仅当前观察到的升级事件，绝不遍历历史等级 | 触发一次等级上升；账本可读 | `claimLevelUpShareReward=true` 默认；WebUI | **已验到账**：`levelUpShareRewardClaim` 7 次（12-15…12-21；旧例 9/10/11/12 级均 awarded） | 确定正、免费、默认开 | 无；需继续做到达时触发，别回溯 |
| B9 | 首次制作花艺品分享（默认开） | 【配置/代码】`gs.usr.share {shareId:6, ext:{opType:1,id:artId}}`；`c_share#6.award=[[7,5],[1,5],[11,1000]]`；`work/flower-art-first-share-*.mjs` | 元宝×5 + 水×5 + 金币×1000 / 件（每个 artId 一次） | 本地：单轮 1 次、当日 5 次；`c_share#6.limit=999`；候选=`makeList−sRecvList−本地已试` | 必须有一件首次制作花艺品；当前 `flowerArt.makeList` 与已分享相等 → 0 候选 | `claimFlowerArtFirstShareReward=true` 默认；WebUI；账本未知不发 | **未验到账**：`flowerArtFirstShareRewardSkip` 171 次无候选/无成功；12-23 仍无候选 | 单件正收益；当前不可得 | 需要先 `gs.flowerArt.makeFlowerArt` 新作品；未激活花艺死锁待解（旧报告） |
| B10 | 培育成功分享（默认开） | 【配置/代码】`gs.usr.share {shareId:7, ext:{opType:1,id:flowerId}}`；`c_flower[flowerId].shareRwd=[[flowerId-1000,1],[1,5],[11,1000]]`；`cultivation-share-reward.mjs` | 该花精华×1 + 元宝×5 + 金币×1000 / 花（一次） | 本地：单轮 1、当日 3 次；同一朵只试一次；失败冷却 30 分钟；`c_share#7.limit=999` | `cultivateTot.cultivateMap[flowerId]` status=2 且 isRecvShareRwd=0；`shareTot` 可读 | `claimCultivationShareReward=true` 默认；WebUI；env `AUTO_CULTIVATION_SHARE_DAILY_LIMIT` | **已验到账**：12-21 23008 分享成功（awarded）；23001–23006 历史已分享；12-23 无候选 skip | 正收益、免费、默认开 | 依赖先 `gs.cultivate.recv`（E5）；shareRwd 覆盖 731 种花 |
| B11 | 其它 share 位（未默认开/无资源） | 【配置/代码】`c_share` 101 行：share 2/3/32（时间类）、17/18/24（活动类）、89–100（活动位）、16（closed=1） | 2/3/32 是省时间；17/18/24 活动相关；89–99 购买/复活类；100（冬序铃音）给 1808×1 + 水10、limit1（需活动在期）；16 已关闭 | 见各 `c_share.limit`；活动在期 | 多数需活动实例 | 未实现（除 4/6/7 外） | 未验/多数不在期；12-23 活动复核未发现可领 | 只有 100 等少数可能正；当前不可得；不把活动位当收入 | 等 12-23 后新期复核；无需自动购买/复活类 |

### C. 土地 / 水车 / 花架 / 珍珠 / 材料商店 / 公会土地

| # | 来源分类 | 入口 / 接口或配置证据（相对文件/字段） | 奖励内容 / 数量口径 | 日/周/活动上限与重置时间 | 前置条件 | 当前自动化状态（模块·默认·UI/env） | 实机状态（已验/未验·历史日期） | 净收益判断与付费边界 | 缺口 / 待核对证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C1 | 土地种植 / 浇水 / 收获（生产主循环） | 【配置/代码】`gs.usrLand.refresh/plant/plantBatch/water/waterBatch/harvest/harvestOneKey/speedUpFree`；`c_farmLand`、`c_flower.exp/gld`；`garden-land-plant-line.mjs` | 收获鲜花（用于订单/花架/花艺）与经验；不直接发元宝；`c_flower` 731 种 | 无固定次数；水滴自然恢复 120 秒/滴、显示上限 65；12-23 有 28 块地 | 土地已解锁；水；种子/花 | 主循环 `inspect-garden-dryrun.mjs` + `garden-land-plant-line.mjs`；`AUTO_WATER`、`AUTO_SPEEDUP_FREE` 默认开（`0` 关） | 常驻已验：`harvestMature` 7633 次（12-03…12-23）；`harvestMatureError` 1070 | 主资产引擎；免费但消耗水/时间；需配合变现否则积压 | 不是纯领取；12-21 仿真指出余花约 3.7 万朵未变现 → 优先级在 C4 花架 |
| C2 | 水车普通水桶 | 【配置/代码】`gs.waterwheel.enter/recv/skip`；`c_waterwheel#-1`：`$bucketExistMax=8`、`$bucketGetMax=60`、`$bucketWaterNum=[[7,3,2000]…[7,7,2000]]`、`$bucketCreateCd=30`；`waterwheel-bucket-line.mjs` | 每桶 3~7 水滴（5 档权重）；`$bucketWaterNum` 为配置区间 | 库存上限 8 桶，全天可获 `$bucketGetMax=60` 桶；`$bucketCreateCd=30`（按配置字段名）；每日刷新 | 水车开启；阈值 16 滴水或临期才领（`DEFAULT_WATERWHEEL_THRESHOLD=16`） | `autoReceiveWaterwheelBuckets=true` 默认；env `AUTO_HANDLE_WATERWHEEL` 默认开 | 已验到账：`waterwheelReceive` 98 次（12-07…12-18）；12-23 因 no-empty-land 跳过（剩 60 桶、存 8/8） | 免费正收益；不花元宝 | 无；受水位/空地条件限制 |
| C3 | 水车视频桶（skip→recv） | 【配置/代码】`gs.waterwheel.skip` → `gs.waterwheel.recv`；`c_waterwheel.$bucketShareId=9`；`waterwheel-bucket-state.mjs`；`skipWaterwheelVideoBuckets` | 视频桶本身的水滴（同桶 3~7）+ 可触发 B3 的 share 9（水×30，日6） | 默认策略：不提前 skip，只在临期窗口（旧报告：22:30–24:00，默认 90 分钟）处理 | 有视频桶；`skipWaterwheelVideoBuckets` 开启 | `skipWaterwheelVideoBuckets=false` **默认关**（保留）；`waterwheelVideoBucketSkip` 14 次（12-03…12-18） | 未验到账；12-16 报告 60 桶积压、只收 1 桶；`skip` 只在临期发生 | 潜在 180 水/日 + 桶水；默认关导致收益延迟/卡住 | 有 `waterwheelVideoBucketSkip` 说明；要评估是否安全提前 skip 并实测 share9；默认保留不动 |
| C4 | 花架上架 / 售花领金币 | 【配置/代码】`gs.flowerRack.sell/sellOneKey/recvSellMoney/recvOneKey`；`garden-flower-rack-line.mjs`、`flower-rack-target-art*.mjs`；`flowerRackAutoSelectTargetArt`、`flowerRackTargetArtId` | 售价 − 花材机会成本；12-21 仿真：现状 7 日花架毛金 0，最优 1,970,550 金币（模型，不是实收） | 花架解锁数/容量按状态；无“领取日限”；售出按配方 | 需设置目标花艺品 / 库存花材；`flowerRackTargetArtId=null` 且 `flowerRackAutoSelectTargetArt=false` → 默认不制作/不上架；实机用固定 300206 的受控隔离门（临时 pin + 分段 env） | `flowerRack-line.mjs`；`AUTO_HANDLE_FLOWER_RACK` 默认开（0 关）；自动选艺默认 **false**（未实机不进生产）；隔离门 `AUTO_ONLY=flower-rack` 显式 `FLOWER_RACK_TARGET_GROUPS=1`+`FLOWER_RACK_REQUIRED_ART_COUNT=12` 可按 make/sell/collect 分段（旧 2×24 路径保留；普通整轮仍不可直接跑） | 已验到账：12-25 R15–R19 整轮完成，19 轮整轮累计 **73,416** 金币；R20 余料单架 1×12 的 make/sell/collect 三段成功，**+1,932**；花架累计 **75,348**（73,416+1,932）。R20 后花材 21/16/2；锁定 300206。12-07 前历史 `flowerRackActionStepDone` 35；自动选艺未验 | **净收益最高项**（12-21 仿真）；但需花材成本/库存；不花真钱 | 锁固定 300206；余料 21/16/2 不足再做完整组，不买料不改配方；普通整轮仍不可直接跑（默认 false 未改）；下轮先只读确认库存/最优 art 再决定 |
| C5 | 珍珠每日免费 | 【配置/代码】`gs.pearl.recvDailyFree`；`c_pearl#-1.$dailyFree=[1003,2]`；`garden-pearl-line.mjs` | 雇佣书×2 / 日 | 每日 1 次；00:00 重置；错过作废 | 珍珠系统开启；`pearlTot` 账本 | `AUTO_HANDLE_PEARL` 默认开（0 关）；`pearl-state.mjs`；隔离门 `AUTO_ONLY=pearl-daily-free`（提交 2c3681f + 86e8140） | 已验到账：12-25 `AUTO_ONLY=pearl-daily-free` 实领 1 次 → 雇佣书 80→82、`canRecvDailyFree` true→false、今日日期更新；队列 5/7（3 启动同步 + recvDailyFree + 配对 sync），零其它。旧 `pearlDailyFreeReceived` 11 次（12-04…12-23） | 正、免费、默认开 | 旧确认误用 raw 增量落 unknown，lead 据实际到账人工对账 confirmed 并修为 merged refreshed；修复后复验已领 0 重复，仅 3 条同步（3/7）；`MAX=7` 下全新次日正向确认仍待复核 |
| C6 | 珍珠采集 / 雇佣 | 【配置/代码】`gs.pearlPlace.hire {placeId,dstUid}`、`recv {placeId}`、`recvOneKey`；`c_pearl#-1`：`$manyNum=100`、`$hireTime=7200`、`$restTime=3600`、`$hireItem=1003` | 每次雇佣消耗雇佣书×1；单次最多 100 珍珠/位/2h（`$manyNum=100`、`$hireTime=7200`）；12-23 状态 珍珠 7000、雇佣书 82、`pearlHireSkip` 262 | 雇佣位 4（`$placeMax=4`）；每次 2h，休息 3600s；位满/休整/无推荐用户时跳过 | 测试号 `pearlHireItemReserveCount=100` → 82 不够留 100 → `canRecvNum=0`；需改成默认 5（新号默认 5；旧号不迁移） | `garden-pearl-line.mjs`；默认保留 5；env `AUTO_HANDLE_PEARL` 开；`AUTO_HANDLE_PEARL_REFRESH_WHEN_MISSING` | **未验到账**：`pearlReceivedCount=0`、`pearlHireCount=0`；旧盘点 `pearlHireSkip` 145 `hire-item-reserved`；12-23 `pearlHireSkip` 最近 `no-free-place` | 若解卡：免费雇佣书→珍珠；当前旧设置卡住，**不是无资源** | 先只读确认推荐列表/空闲位；把测试号 reserve 改为 5 再 1 次 hire/recv 受控实机；别改主号 |
| C7 | 材料商店（金币/元宝购买与刷新） | 【配置/代码】`gs.shopCultivate.enter/refresh/buy/buyOneKey`；`c_shop_cultivate#-1`：`$autoRefreshCd=9000`、`$frTimes=3`、`$frResults=[[1,8]]`；`garden-material-shop-line.mjs`、`material-shop-*.mjs` | 购买材料提升种植/升级；花金币；**不是免费收入**；刷新最多 4 元宝（`materialShopRefreshMaxCostYuanbao=4`） | 自动刷新 CD 9000s，免费刷新 3 次（配置）；午夜刷新默认关（`materialShopMidnightRefreshEnabled=false`）；窗口 23:50 | 金币/元宝预算、材料需求、库存 | **当前运行参数 `AUTO_HANDLE_MATERIAL_SHOP=0`**（12-23 plan；仅启动参数，代码默认开）；UI 有开关；不自动买直到周账本净收益为正 | 无当前实机（停机参数）；历史有刷/买记录；12-16 盘点有 `code 308` 条件 | 付费/消耗型资源交换；**只有赠送量略大于总消耗且有余额才自动买**；不能靠刷/重复领 | 先算每周免费材料 vs 升级消耗；不要为了升级把金币/元宝花空 |
| C8 | 公会土地 / 公会农场 | 【配置/代码】`gs.fml.enter`、`gs.fmlLand.harvest {landIds}`、`harvestAll`；`garden-land-*`/`fml-land-state.mjs` | 公会土地作物（数值未取） | 按公会季节/地块；未知 | 已加入公会 | `AUTO_HANDLE_FML_LAND` 默认开（0 关）；`fml-land-state.mjs` | **未验**：测试号未入公会（旧 `fml.enter code 109` / `$fml_notJoined`）；日志 `fmlLandStatusRefreshError` 1321 | 若有公会则正；当前 0；不得为此花元宝 | 需公会资格；观察 `fmlLandStatusRefreshError` 根因；非近期 |

### D. 订单 / 里程碑（动作型）

| # | 来源分类 | 入口 / 接口或配置证据（相对文件/字段） | 奖励内容 / 数量口径 | 日/周/活动上限与重置时间 | 前置条件 | 当前自动化状态（模块·默认·UI/env） | 实机状态（已验/未验·历史日期） | 净收益判断与付费边界 | 缺口 / 待核对证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D1 | 普通居民订单 | 【配置/代码】`gs.orderFlower.finishOrder {boxId}` 等；`c_orderFlower`；`ordinary-resident-order-line.mjs`；`order-state.mjs` | 金币 + 经验为主（12-16 实解：普通单金币中位 109、经验中位 145；每单 1~3 种花）；12-21 仿真显示为金币主来源 | 各档日上限看 `c_orderFlower.$dailyMax/$dailyMax2/$dailyMax3`；`residentOrderDailyTarget` 默认 200；每日 0 点 | 花材库存、订单可提交、经验保护 | `ordinary-resident-order-line.mjs`；`autoSubmitOrdinaryResidentOrdersForLevelUp=false` 默认（需显式 true）；env `AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS=0` 硬关；`AUTO_HANDLE_FLOWER_UPGRADE` 等 | 历史已验：`ordinaryResidentOrderSubmitted` 476 次（12-04…12-23）；12-23 仍有提交 | 正收益但消耗花材/经验；不是纯领取 | 12-21 仿真显示提高日目标到 1200 是最大金币来源之一；需核库存/保护线再实机 |
| D2 | 特殊订单（绸缎/建材） | 【配置/代码】`gs.orderFlower.finishSatinOrder` / `finishDecorateOrder`（旧盘点）；`special-order-submit-line.mjs`、`special-order.mjs` | 金币/经验/材料；具体看 `c_orderFlower`（旧盘点特殊订单） | 每日上限按 `c_orderFlower`；每日 0 点 | 对应材料/库存；可能被保护线拦 | `special-order-submit-line.mjs`；env `AUTO_SUBMIT_SPECIAL_ORDERS` 默认开（0 关） | 历史动作：`specialOrderSubmitted` 5 次（旧盘点）；近期少见 | 正收益；消耗资源 | 需 12-23 现库存；与普通订单共享花材；不盲开 |
| D3 | 顾客订单 | 【配置/代码】`gs.orderCustomer.*` / `gs.flowerArt.makeFlowerArt`；`customer-order-line.mjs`、`customer-order-state.mjs`；`c_orderCustomerNpc` | 经验 + 金币 + 花坊币为主；高经验 | 由调度器/每日生成；有冷却与拒绝冷却；可配置 `customerOrderFlowerCurrencyRewardReleaseMask=7` | 未激活花艺不能制作 → 需已激活 + 花材够；vase 所有权 12-21 已修 | `customer-order-line.mjs`；env `AUTO_SUBMIT_CUSTOMER_ORDERS` 默认开（0 关）；`AUTO_SUBMIT_MAIN_TASKS` 关系 | 已验动作：`customerOrderActionResponse` 3527 次（12-03…12-23）；12-16 盘点有 39 次；但 12-21 后有大量失败/经验 blocked | 经验最高但推等级；资产要联动；拒绝不花元宝 | 12-16 发现未激活花艺死锁、缺花直接拒单；12-21 拒单冷却已修；当前仍受经验保护 |
| D4 | 宫廷订单 | 【配置/代码】`gs.orderPalace.enter/finishOrder/refreshOrder`；`garden-palace-order-line.mjs`；`c_orderPalace*` | 经验/金币/道具；旧盘点 12-16 前 57 次刷新无提交 | 订单刷新/每日按配置；经验保护 | 材料/花；刷新可能消耗 | `garden-palace-order-line.mjs`；env `AUTO_SUBMIT_PALACE_ORDERS` 默认开（0 关） | 历史 `palaceOrderRefreshBeforeSubmit` 1426 次（12-03…12-23），但旧盘点 57 次刷新无提交；无成功提交证据 | 未确认正收益；先别开 | 需核订单价格/花材成本与提交是否已有成功；当前证据不足 |
| D5 | 居民订单里程碑（15/30/45/60 单） | 【配置/代码】`gs.orderFlower.enter` → `gs.orderFlower.recvOrderRwd {target:1..4}`；`c_orderRwd#-1.$targetNum=[15,30,45,60]`；`order-milestone-line/state.mjs` | 奖励随等级：测试号 15 级 → 四档 `typeNum×itemNum` = 2×2、2×3、3×3、3×3 = 4/6/9/9 件随机农场材料（合计 28 件；12-21 实机） | 每日 0 点重置（`cntMap` 当日计数）；4 档各 1 次；每日目标 15/30/45/60 | 今日完成数=`cntMap[105].tdyCnt+max(cntMap[109]-1,0)+max(cntMap[116]-1,0)`；需进面板 | `order-milestone-line.mjs`；env `AUTO_ORDER_MILESTONE` 默认开（0 关）；`order-milestone-ledger.mjs` | **已验到账**：12-21 18:01–18:07 `orderMilestoneReceived` 4 次（target 1–4）；后两轮无重复；12-23 todayCount=6 → no-claimable | 确定正、免费、到达型；每日可重复 | 12-21 修好计数来源；当前单量不够 15；当日累计到 15 再验次日 |
| D6 | 团队订单 | 【配置/代码】`gs.orderTeam.takeOrder/submitOrder/refreshOrder/recvRwd/takeStoredOrder`；`team-order-*`；`c_orderTeam` | 订单结算奖励（经验/金币/道具未取到单值）；需队友配合 | 按订单；`teamOrderTriggerProtectionEnabled=true`、`teamOrderPaidRenewProtectionEnabled=true`、`teamOrderGuardMultiplier=2` | 已加入团队/公会；真实队友 | `AUTO_HANDLE_TEAM_ORDERS`（env 控制）；保护默认开 | 未验；旧 12-16 盘点没有成功记录 | 需队友+可能花资源；非纯领取；当前不可得 | 不自动接/提交；等团队与预算；不要为它支出金币 |
| D7 | 视频单（居民第 1–6、7、8 单） | 【配置/代码】`gs.usr.share {shareId:5/19/34, ext:{opType:1,id,boxId}}`；`c_orderFlower.$videoOrderRwd`；`order-actions.mjs` | 元宝×2/3/4；另有绸缎 1~5、建材 3~5（旧实解）；每类 `c_share.limit=5/日` | 每单 1 次；5/19/34 限 5/日；每轮最多 3 单；49/99 停单保护 | 订单到达可领视频奖励状态；`boxId` 匹配 | `order-actions.mjs` + `inspect-garden-dryrun.mjs`；env `AUTO_SUBMIT_VIDEO_ORDERS` 默认开 | **历史已验链路**；近期 9905 日志无视频单动作（条件未到，12-16 盘点） | 正收益、免费；当前没有到点单 | 需订单条件；不要伪造；`target` 语义与 D5 不同（旧盘点 O3 未接线） |

### E. 培育 / 花艺 / 新花

| # | 来源分类 | 入口 / 接口或配置证据（相对文件/字段） | 奖励内容 / 数量口径 | 日/周/活动上限与重置时间 | 前置条件 | 当前自动化状态（模块·默认·UI/env） | 实机状态（已验/未验·历史日期） | 净收益判断与付费边界 | 缺口 / 待核对证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 花艺三线达档（花农 11 / 收藏 12 / 花艺创作 13） | 【配置/代码】`gs.collectRwd.recv {type}`；`c_flowerCollect` type=11/12/13 各 53 行（52 个可领档，lvl0 无奖）；`collection-line/state/config.mjs` | 11：元宝×2370 + 加速卡×1445 + 12 称号；12：元宝×2370 + 金币×993000 + 11 称号；13：元宝×2370 + 水滴×3970 + 11 称号；三线元宝合计 **7110**（旧称，970f2 实解一致） | 每 type 每档 1 次；一次 recv 只领下一档，需循环；`DEFAULT_COLLECTION_MAX_CLAIMS_PER_ROUND=5`；无重置（经验累积） | 对应线经验到档；`collectRwdTot.rwdMap{type}.recvIds` 可读 | `collection-line.mjs`；`claimCollectionTierReward=true` 默认；WebUI；env `AUTO_CLAIM_COLLECTION_MAX_PER_ROUND`；只读模式 `AUTO_ONLY=collection-scan`（提交 f644dd4，只读 `collectRwdTot.rwdMap`、0 业务请求） | 12-25 只读扫描 `AUTO_ONLY=collection-scan`：`collectRwdTot.rwdMap` 已知，type11 lvl1/exp8/recvIds1/可领0；type12 lvl3/exp3/recvIds3/可领0；type13 lvl0/exp4/recvIds0/可领0；14/15/16 未出现；`totalEligiblePendingCount=0`。**不能写 E1 已领到账**：7110 元宝只是配置上限/候补，当前无请求。旧到账：12-16 type12 →元宝10+金币500；`collectionClaim` 4 次（至 12-21） | 有档可领时确定正、免费、一次性大额元宝池 | 只有 11–13 在默认类型列表里；当前三线均可领 0（有账本≠有收益），等经验到档再只读复扫，发 0 请求；见 E2 |
| E2 | 花艺三线其它小线 type 14 / 15 / 16（未实现） | 【配置/代码】同一 `gs.collectRwd.recv {type}`；`c_flowerCollect`：type14 8 行/7 档「初积跬步」、type15 5 行/4 档「品牌打卡」、type16 5 行/4 档「珍礼拾光」；`collection-config.mjs DEFAULT_COLLECTION_TYPES=[11,12,13]` | 14 全档：加速卡×150、花坊币×100、称号×2；15/16 各：水×50、随机培育材料×5、加速卡×50、花坊币×50、称号×1 | 每档一次；周期不明；三线无 getWays 字段 | 经验达档；解锁条件/来源未证实；`collectRwdTot.rwdMap[type]` 是否含未知 | **未实现**（默认类型只 [11,12,13]）；0 请求 | 未验；12-25 只读扫描 `rwdMap` 数字键仅 [11,12,13]，14/15/16 未出现；无候选、无请求 | 小-中额免费；需先证解锁；无 getWays → 不能当现有 | 12-25 已只读核实 `rwdMap` 不含 14–16；等出现且可领再评估扩默认，别盲发 recv |
| E3 | 花艺创作首造奖 | 【配置/文档】`gs.collectRwd.recvArtCreateRwdByVase {vaseId}`（另有 `recvArtCreateRwd` 候选，旧盘点）；`c_flowerArt*` | 花艺经验 item 6 ×N（按产出加成）；每件一次，无元宝 | 每件花艺品一次；无重置 | 先制作出作品；需花材 + 花艺已激活 | **未实现**（仅契约有 `recvArtCreateRwd` 字面量）；0 请求 | 未验；旧盘点未接 | 免费但只花艺经验；当前不可得 | 花艺「未激活不能制作、没作就不能激活」死锁需先解（12-16 报告） |
| E4 | 花艺制作 / 首次制作分享（入口 B9） | 【配置/代码】`gs.flowerArt.makeFlowerArt {vaseId,flowersIds,num}`；`flowerArt.makeList` / `sRecvList` 账本；`flower-art-first-share-reward.mjs` | 制作成功→新增 artId 可分享；分享回报 5元宝+5水+1000金币（B9）；制作消耗花材 | 首分享单轮1/日5；制作由订单/花架驱动 | 已激活花艺 / 花材够 / 花瓶拥有 | 仅订单线调用 makeFlowerArt；无独立首次制作自动化；B9 默认开 | `flowerArtFirstShareRewardSkip` 171 次无候选；无成功 | 潜在正；当前 0 | 花艺激活死锁；新花 23007–23015 首朵来源未打通（12-23 plan） |
| E5 | 培育成果领取 | 【配置/代码】`gs.cultivate.recv {flowerId}`；`cultivation-recv-line/reward/state.mjs`；`cultivateTot.cultivateMap[flowerId].status` | **不直接发资源**：status 1→2，解锁该花 share7，并推进主线「累计培育 N 种花」；分享奖励见 B10 | 单轮≤1；同花只试一次；失败冷却 30 分钟；无每日上限（`CULTIVATION_RECV_MAX_PER_ROUND=1`） | 已成熟 status=1；账本可读 | `CULTIVATION_RECV_DEFAULT_ENABLED=true`，env `AUTO_CULTIVATION_RECV=0` 关（无 UI 键）；`REAL_MACHINE_VERIFIED=true` | **已验**：12-21 23008 领取（claimed=true，status 1→2）+ 同轮/次轮 share7 awarded；无重复 | 正收益链（引向 B10 + 主线 42 步）；免费 | 不自动开新花、不买材料；只领已成熟 |
| E6 | 新花 / 新培育材料来源（23007–23015 等） | 【配置/文档】`c_flower` 731 种；12-23 plan「23007–23015 新花首朵来源/精华来源与花艺首次激活尚未打通」 | 新花可解锁图鉴/主线；具体奖励依花而异 | 未定；以活动/培育任务为准 | 缺首朵来源；缺催化/材料；可能消耗 | 未实现；培育开始线 `cultivation-start-*` 存在但不自动买材料 | 未验；12-23 状态：23007 已领取/已分享，后续待确认 | 若合法免费来源明确则正；**不得花钱硬买** | 先找 1038 卡、活动/礼包免费来源；不凭“能买”就买 |

### F. 公会 / 好友 / 宠物 / 社交（大多需资格或他人）

| # | 来源分类 | 入口 / 接口或配置证据（相对文件/字段） | 奖励内容 / 数量口径 | 日/周/活动上限与重置时间 | 前置条件 | 当前自动化状态（模块·默认·UI/env） | 实机状态（已验/未验·历史日期） | 净收益判断与付费边界 | 缺口 / 待核对证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F1 | 公会建设 / 捐献 | 【配置/文档】`gs.fml.bld {id}`；`c_fmlBld`；旧实解：id=2 金币捐 10000×5/日 → 公会币50+财富50+积分50；id=3 元宝捐净亏；id=1 视频见 B7 | 金币捐献：给公会币/财富，玩家资产是净减；元宝捐献：明确负收益；视频 id1：元宝10（B7） | `c_fmlBld#-1.$dailyCountMap` 为 1 号 1 次、2 号 5 次；每日上限；赛季/周重置 | 已加入公会 | 未实现（仅 B7 视频通过 share 14） | 未验；测试号未入公会 → `$fml_notJoined` | 金币/元宝捐献 **净负**，不做；只有免费视频正 | 不自动捐金币/元宝；入会前不排期 |
| F2 | 公会赛任务 / 宝箱 / 竞赛币 | 【配置/文档】`gs.fmlRace.*` + `gs.fml.openFmlRaceBox`；`c_fmlRace`（`$fmlBoxRed`、排名奖 35/40/45/50 元宝旧盘点）、`c_fmlRaceTask` 118 行 | 每 700 积分 1 箱；赛季排名奖；竞赛币 20/件（旧盘点）；数值以 `c_fmlRace` | 每周/每赛季；`$competitionTime` 列表；`$extraWater=6000` 等 | 已加入公会 + 赛季在期 + 花材产能/他人 | 未实现；0 请求 | 未验；测试号未入公会 | 有公会才有机会；不确定且需动作 | 当前不排；不要为它消耗 |
| F3 | 公会红包 | 【旧文档/配置】`gs.actFmlRedEnvelope.pick {batchId,id}`；`c_redEnvelope` | 小包 88 / 中 188 / 大 388 元宝（旧盘点）；份数 5~10 | 活动期；每个红包 1 次；需公会成员发包 | 已入公会 + 活动在期 + 他人真发 | 未实现；0 请求 | 未验；12-23 无在期连接证据 | 单价高但确定性低；需他人 | 不可自给；不作为近期；不建小号 |
| F4 | 红包雨 / 活动红包 | 【旧文档】`gs.actRedpacket.redPacketRecv {batchId,idx}` | 奖池/次数在服务端模板，未取到数值 | 活动期 + 时间窗；idx 按次 | 活动在期；可能需公会 | 未实现 | 未验 | 不确定 | 等新活动快照再评估 |
| F5 | 公会森林能量 | 【旧文档】`gs.fmlForest.collectEnergy {type}`；`c_fmlForestInfo` | 能量 item 1039；最终树奖励 `c_fmlForestInfo` 无 reward 列 → 未取到数值 | 按公会季；需建设/耗水 | 已入公会 | 未实现 | 未验 | 未知 | 不入近期 |
| F6 | 好友分享 / 邀请 / 互助 / 偷花 / 物品交换 | 【配置/旧文档】`c_task_inv`（旧盘点 14700 元宝）/ `c_callFriend` / `c_frdSharePrefix`；`gs.frdShare.*`、`gs.productExchange.*`、`gs.callFriend.*`；同步有 `frdTot`、`frdStealTot` | 邀请任务 14700 元宝（旧盘点，需新人）；好友分享前缀元宝50+珍珠200/500等 | 周/活动；邀请需真实新用户；`c_open[frdSharePrefix].closed=1`；`c_open[sys_callFriend].closed=1` | 需真人好友；PC 端 `invite` SDK 不可用（旧研究） | 未实现；0 请求 | 未验；无好友记录；旧研究判结构性不可用 | 不可自给；明确不自动；不得建小号/假邀请 | 只在有真人好友时手动评估 |
| F7 | 宠物 / 动物园（有配置，无当前账本） | 【配置】表名存在：`c_zoo`、`c_zooPet`（2 行）、`c_zooState`、`c_zooSouvenirCollect`（30 行，旧盘点元宝1050）、`c_zooMerge2*` 等；【代码/快照】`work` 无 zoo 模块；12-23 48 个 `syncTopKeys` 无 zoo/pet | 若开放：纪念品收集有元宝/土（旧估算 1050 元宝，**旧**）；宠物互动等未解 | 未取；当前无账本 | 未发现同步键/入口 | 未实现；0 请求 | **未验；12-23 快照无 zoo/pet 字段** | 当前不可得；有配置≠可领 | 记录为“配置存在但本账号未下发”；不要优先；等出现 `zoo*` 同步键再查 |
| F8 | 公会宝箱（死接口） | 【旧文档】`gs.fml.recvBox`；`c_fmlBld.$boxes` 空 | 未取到数值 | — | 无入口 | 明确不做 | 未验 | 0 | 客户端 0 UI 调用；疑废弃 |

### G. 活动中心 / 限时福利 / 兑换 / 密令 / 小游戏

| # | 来源分类 | 入口 / 接口或配置证据（相对文件/字段） | 奖励内容 / 数量口径 | 日/周/活动上限与重置时间 | 前置条件 | 当前自动化状态（模块·默认·UI/env） | 实机状态（已验/未验·历史日期） | 净收益判断与付费边界 | 缺口 / 待核对证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G1 | 活动中心通用面板（21 个在期实例） | 【快照/文档】12-23 01:12 登录快照 `actTot.tmpMap` 21 个；`docs/specs/2026-12-23-activity-review/plan.md`；`c_act*` 364 表的一部分 | 21 个在期实例逐项复核：无新增可立即实施的免费领取；花之密令/花灵密令门槛未到；芬芳献礼是收获概率掉实物贺卡（要外部填地址）；花灵双倍是被动；其余为抽奖/礼包/旧活动 | 以各 `actTot.map.<batch>.ems` 为准；最近到期 12-26/12-28/12-31 | 视活动 | 未针对这些新增实现；已实现 5801、4002（默认关）等 | 12-23 复核：0 个可立即实施；12-22 曾 24 个 → 21 个（到期 3 个） | 当前无可做新免费项；别把活动位当收入 | 下次 12-24 01:10 再读快照；9203 连续两天无则不再每天追 |
| G2 | 活动官员按分领档 | 【旧文档】`gs.actOfficials.recvGrpReachPrize {batchId,taskId}`；`c_actOfficials` | 旧实解 20 档合计 10000 元宝（严格解析 9000），金币 55 万~100 万/档；需活动实例 | 活动期；每档一次 | 活动在期 + 分组积分；他人推分 | 未实现；0 请求 | 未验；12-16 盘点 `c_act` classify[3] 行 0（未在期） | 若开则巨大，但确定性和在期未知 | 轮巡时看是否出现活动官员实例；不要预发 |
| G3 | 花开有券 | 【配置/文档】`gs.actFlowerCoupon.getRemainStock/recv {batchId,tierId}`；`c_actFlowerCoupon.$taskNum=5`、7 条任务；`c_open.act_flowerCoupon` 需 `$mainTask 680001` | 每天 5 任务中抽，完成后在服务端 `recvHours` 窗领 1 张外部兑换券（券码 + 过期 + jumpUrl）；面额未知；任务奖 tiny（如 1002×5、水5等） | 每天只 1 档；`recvHours` 服务端模板；当日未领由 `hasRecvToday`；活动 7601 在期 | 活动 7601 在期 + 主线 >680001 + 等级档位 + 任务数达 `needCnt` | **未实现**；12-23 快照无 7601；当前主线 490001 <680001 | 未验；12-21 只读调查 + 12-23 不在期 | 券面额未知 + 外部兑换，当前不可得 | 不自动抢外部券；等主线到 68 且活动在期再读 |
| G4 | 花笺集芳（活动 4002，在期） | 【配置/代码】`gs.actCyclicNote.enter/recvTaskRwd`；`c_actCyclicNote` 36 行（35 任务，奖 `[[1107,1]]` 集芳笺；`$refreshCost=[[1,2]]`、`$groupRandom`）；`cyclic-note-line.mjs` | 任务给集芳笺（1107），再按档换真奖（档位表在服务端，未取到）；**不能按元宝估算** | `$dailyFinishTimes=-1`；每日任务按服务端模板；`recvTaskRwd` 可领已完成槽 | 活动 4002 在期（12-23 在期，batch 534）+ `actTot.taskRcdMap` 权威记录 + 3 秒间隔 | `autoHandleCyclicNote` 默认 **false**；WebUI；12-23 测试号设 false；自然推进分支会复用其它业务 handler | 未通过：12-23 默认关 once 零请求；手动 `enter` 返回 `taskSlots=0`、`snapshotError=missing-authoritative-task-record`、`canReceive===true` 0 槽 | 奖励口径不明；可能把其它业务动作带进来；默认关保持 | 先查 `actTot.taskRcdMap` 为什么无 `534/0` 键；解决请求间隔 <3s 问题后再开 |
| G5 | 游戏内兑换码 | 【配置/文档】`gs.redeem.getInfo {}`（读）、`useCode {code}`；`c_open.sys_redemptionCode` | 按码而定（邮件发）；静态无公开码表 | 码有效期；无固定日/周 | 外部输入的合法码 | 只做手工录入/提醒；不自动试码 | 未验；无公开码 | 免费但外部输入；不自动猜码 | 只把已知合法码手工用；不暴力 |
| G6 | 花之密令（第 18 期） | 【配置/文档】`gs.flowerPass.enter/recv/recvOneKey/taskDone/refreshTask`；`c_flowerPass` 逐期 40 级免费轨 | 18 期 40 级免费轨（12-22 复核）：元宝×160、金币×460000、水×255、加速卡×440、雇佣书×35、花坊币×275 | 赛季至 12-26 00:00；每级 1 次；付费轨不碰 | `c_open.sys_flowerPass` 需 `$mainTask 590001`（第 59 步）；当前主线 49（490001）未到；`flowerPassTot=null`（12-23） | 未实现；0 请求；未尝试 `enter`（12-23 不重复探测） | 未验；条件未到 | 免费轨正收益，但当前不可得；**付费轨不碰** | 12-24 只读 `mainTasks.taskId`；>590001 再用 ≤2 次 enter 复核 |
| G7 | 花灵密令 / 花灵系统 | 【配置/文档】`gs.flowerElvesPass.enter/recv/recvOneKey`；`c_flowerElvesPass`（18 期，40 级）；`c_flowerElves*`、`c_flowerElvesBook` | 18 期免费轨（旧复核）：金币×310000、花坊币×320、加速卡×55、水×260、盲盒券×1、天穹币×30 | 赛季至 2027-01-20 00:00；每级 1 次 | 花灵入口需 `$mainTask 680001`（第 68 步）；当前未到；`flowerElvesTot` 无 passMap（12-23） | 未实现；0 请求 | 未验；条件未到 | 免费轨正，但当前不可得；盲盒抽卡不做 | 等主线到 68；不提前 enter；花灵派遣/图鉴未评估 |
| G8 | 8 个小游戏（活动/常驻） | 【配置/旧文档】`c_miniGame*`；`gs.miniGame.enter/start/end`；`c_open.miniGame_*` 全部 closed=1 | 每游戏 50 关、每关 500 金币；全 8 游戏理论上限 20 万金币（需按规则通关） | 常驻；防作弊最短时长；当前 closed | 需人工玩/按规则过；防作弊 | **不做**（需篡改过程/耗时高） | 未验；closed=1 | 收益小且违规风险；明确不做 | 不排期；不用脚本伪造分数 |
| G9 | 城市邀请函 9203（广州猎德） | 【快照/文档】`c_act[9203]`、`c_actInvitation`；`c_medal[35027]` 12-22 09:00–2027-01-01 09:00，领奖窗 12-31 09:00 | 静态无奖励字段；页面只有 `giftBuy` 买礼包，无免费领取入口 | 12-31 09:00 后领奖窗 | 需服务器下发 9203 实例；`c_open.actInvitation` 门槛已满足（主线 49 > 80001、15 级）但 12-23 仍无实例 | 未实现 | 12-23 快照仍无 9203；连续两天无实例 | 当前 0；不买礼包 | 12-24 01:10 再看一次；仍无则停止每天追，12-31 再看 |
| G10 | 其它活动型来源（示例，不是全量逐条） | 【旧文档/配置】`c_actPaper` 折纸寄思、`c_actHoney` 百花成蜜、`c_actElim`、卡册/图鉴、莳花纪闻 4003、碎玉成瓶 4004、九色灵鹿、比翼双飞、杏坛启学、七日活动、回归签到 `c_playerBackSign`、周年签到 `c_actAnnivSign`、`c_actWishTree`、`c_actFeastDraw` 等 | 各活动奖励差异大；部分有 7200/3000 元宝池或 1000 元宝档；需在期/服务端模板；多数未解 | 活动期各自 `ems`；每日/每期自定 | 活动在期 + 资格 + 可能他人 | 未实现（绝大多数） | 未验；12-23 在期 21 个逐项复核无可立即领取 | 不把配置/旧活动数字当现有收入 | 等下期活动快照逐项复核；禁止盲发 `recv` |

### H. 商城 / 付费边界（明确不自动买、不做）

| 边界类别 | 依据（相对文件/字段） | 处理 |
| --- | --- | --- |
| 充值 / 付费礼包 | `c_rchg*`、`c_shop_giftbag` type=2 的行（带 `rchgId`）、`c_lvlGift`、`c_flowerGift`、`c_monthCard`、`c_giftBag`、`c_shop_item*` 等 | 一律不自动买；需真钱/破坏付费边界；不把付费礼包当来源 |
| 抽奖 / 盲盒 / 秘宝 | `c_pearlDraw`（旧：100 珍珠/抽）、`c_draw*`、`c_flowerElvesBookDraw`、`c_actDraw*`、`c_actFeastDraw` 等 | 不做（负期望/需代币；§18.1）；不花珍珠/元宝赌 |
| 付费补签 | `work/sign-claim.mjs` 把 `patchDay` 钉死 `null`；`c_formula.sign_calPatchConsume(n)=min(5n,20)` 元宝 | 不补签；只领当天免费签到 |
| 元宝捐献 / 元宝刷新 / 元宝买材料 | `c_fmlBld` id=3、`c_shop_cultivate.$frResults` 等 | 净负或未证正；不自动 |
| 材料商店自动购买 | 启动参数 `AUTO_HANDLE_MATERIAL_SHOP=0`（12-23 plan）；`materialShopRefreshMaxCostYuanbao=4` | 当前停用；恢复前必须证明“赠送/免费材料略大于每周消耗且有余额”，绝不超限/重复 |
| 付费/不确定的商城礼包 | `c_shop_giftbag` 仅 1 行 type=1（share8）免费；其余 19 行是 rchgId 礼包 | 只走 type=1 的免费行；不买 |
| VIP 卡 / 月卡 / 通行证付费轨 | `c_vip`、`c_rchg`、`c_flowerPass` 付费轨、`c_flowerElvesPass` 付费轨 | 不买；VIP 只使用免费宝箱给的卡 |
| 视频/分享合规 | 默认开 10 项来自用户既有授权（AGENTS §18.2）；代码直发 `gs.usr.share`，不真正播广告 | 只测试号、低频、有开关；被拒/额度用完停发；不绕过风控 |
| 广告/分享/活动分享位 89–100 | 旧盘点 `c_share`：多数是购买/复活类；100 需活动在期；未实现 | 不当作现有收益；活动在期再评估 |

## 3. 明确不做的“看起来像来源”的项（防后人重开）

- **旧盘点误当收入**：活动抽奖、公会红包需活人、公会赛需要公会、邀请需真实新用户、回归需身份、渠道 SDK（PC 缺失）、小游戏需真人/防作弊（明确不做）。
- **活动面板 12-23 复核**：21 个在期实例没有新的纯领取；不要用“在期 21 个”乘一个平均奖励估收入。
- **付费补签 / 元宝抽卡 / 元宝捐献 / 金币买材料（未算净收益前）**：不做。
- **花灵图鉴/花灵派遣/活动 89–100 / 9203 城市邀请函**：没有在期实例或没有免费入口，当前不计。
- **宠物/动物园**：配置存在但 12-23 48 个同步键无相关账本，不可领。
- **不带“配置上限=收入”**：本表任何数字在没有账本/实机前都不是可兑现收益。

## 4. 12-23 未实现 / 待实机 Top 10（旧排序，留作候补；12-25 进展见 `plan.md`）

> 排序原则：先看已有配置+账本的确定收益，再看净收益（产出 − 成本）；理论巨大但账本未知的放中上，需要动作/他人的放后。预算列是建议起点，不是已授权请求。

> **2026-12-25 更新**：花架、福利宝箱、每日任务、珍珠每日免费、成长之路 60 分宝箱已实机；花艺三线只读扫描当前 0 档可领。下列 Top 10 保留为 12-23 初始排序（其中第 1 项等状态已变，见上方对应表行与 `plan.md` 新节）。

| 序 | 项目 | 当前状态（证据） | 配置/可确定收益口径（不是收入） | 净收益/成本判断 | 主要阻塞/缺口 | 建议下一轮最小受控验证 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 花架自动选艺 + 花架上架售出 | 已部分实机：12-25 固定 300206 隔离门 20 轮（19 整轮 + R20 余料单架），花架累计 75,348；自动选艺未实机、普通整轮仍不可直接跑；`flowerRackAutoSelectTargetArt=false`、`flowerRackTargetArtId=null`；12-21 仿真 7 天现状 0（旧） | 12-21 仿真：最优 7 日花架毛金 1,970,550 vs 现状 0；2 架空转、余花约 3.7 万朵（模型） | 净收益最高；不改免费源；花材来自已有库存 | 自动选艺仍未实机；R20 后余料 21/16/2 不足再做完整组；锁 300206，不买料不改配方 | R15–R20 已完成；先只读确认库存/最优 art，等余料足够再评估下一轮；不买料不改配方 |
| 2 | 成长之路 57 个行为任务 | **未实现**（新发现）；`c_task_roadGrow` type≠2；work 无代码引用；`gs.roadGrow.recv` 已存在 | 57 条合计：元宝×140 + 水×60 + 金币×25000 + 随机药剂×14/肥料×12/土壤×8 + 花坊币×55 等（配置全量） | 若每日刷新约 140 元宝/日；否则一次性 140；免费 | 刷新语义、分组开放、`recvMap` 不在登录包 | 先纯只读：snapshot 的 `roadGrow.progress/recvMap` 是否存在；再设计“未知账本单次试领”最小 1 请求（选已完成、低值） |
| 3 | 系统任务 173 条 | 未实现；`taskTot.sysMap` 缺失；12-16 等级变体 `$act_unOpen` | 全表 元宝×865 + 经验×11489（配置总上限）；每分类日限 15（`$limitTimes`） | 高潜在；经验会进保护线 | `sysMap` 账本来源未知；可能部分需好友/广告 | 只读：核对 `taskTot` 的 keys 与 `$openIds` 好友限制；不要盲发 recv；若账本可得先做 1 个已完成小任务试领 |
| 4 | 居民订单日目标 200 → 提高（已实现设置） | `residentOrderDailyTarget=200`；测试号日完成 201（12-21）；12-23 今日 6；自动提交已验 | 12-21 仿真：7 日居民单金币 155,279→1,051,538；居民单 1200→7419（模型） | 净收益极高但消耗花材/经验 | 库存、经验保护线、订单上限、自动化档位 | 先只读算 12-23 花材库存 + 经验余量；不再打开其它设置，一次提高小档（如 300–500）跑一轮观察 1h/金币与经验；不超保护线 |
| 5 | 珍珠雇佣 / 采集（旧设置卡住） | `pearlReceivedCount=0`；雇佣书 82；`pearlHireItemReserveCount=100` → 0；默认 5 但旧账号未迁移 | 每 2h 最多 100 珍珠/位；4 个位（`$placeMax=4`）；`$manyNum=100`；每天免费 2 张书 | 免费书换珍珠，正；当前被一个旧数卡住 | 测试号设置 100、推荐列表/空位；需保持 5 张底 | 只读摘要确认空位/推荐；将测试号设置 100→5（仅测试号）；1 次 hire+recv，记录前后珍珠/雇佣书；≤3 请求、≥3s |
| 6 | 水车视频桶 + share9 | 默认 `skipWaterwheelVideoBuckets=false`；桶 60 剩、存 8/8；12-16 0 成功/23 拒；全日志 share9 成功 1 | 30 水×6=180 水/日（`c_share#9`）+ 桶水 3~7 | 若可用正；目前未兑现 | 视频桶保留策略；share9 被拒原因；需有人先 `skip` | 先只读核对最后一次 share9 拒绝码；再把视频桶测 1 桶（skip→recv→share9），只发 1 次 share，失败冷却不重试 |
| 7 | 邮件已领账本去重（先修再验） | `claimMailRewards=true`；12-16 实领 50+288 元宝；12-23 `mailPlan` 3 封/538 元宝→3× `$mail_hasPicked`；累计失败 75 | 如果列表可信 538 元宝；实际当前很可能已领，不能按 538 计 | 若修好可恢复真实未领；并能止住每轮重试风险 | 本地 `mailKey` 未落盘/`isPick` 滞后；未核对服务端真实状态 | 先只读收集 12-23 3 封的 `mailKey` 与 `$mail_hasPicked`；写最小“已领成功/已领失败”本地缓存（源码任务，不在本轮）；下一轮 1 次 once 验证不重发 |
| 8 | 成就 17 条 | 未实现；`taskTot.ach` 在包；0 元宝；`c_task_ach` 17 行 | 17 个花种/花瓶（0 元宝）；`achPoint` 全 0 | 高确定性、低成本；直接元宝 0，花种可产生长期资产 | 无自动化；`id=100001` 需视频50次 | 只读列出已完成未领；实现 `gs.taskAch.recv`（新增契约→经验 settle none）后 1 次 recv；先验 0 元宝不影响收入 |
| 9 | 花艺三线 type 14 / 15 / 16 | 未实现；`DEFAULT_COLLECTION_TYPES=[11,12,13]`；`c_flowerCollect` 有 14-16 | type14 7 档：加速卡×150、花坊币×100、称号×2；15/16 各 4 档：水×50、随机培育材料×5、加速卡×50、花坊币×50 | 小额正；不要按 7110 估 | 解锁条件/getWays 未查；`rwdMap` 是否有这几类未知 | 只读查 `collectRwdTot.rwdMap` 是否含 14/15/16；若有可领候选再扩配置并 1 次 recv；不发探测 |
| 10 | 首次制作花艺品分享 share6（默认开，0 候选）+ 新花 23007–23015 | `claimFlowerArtFirstShareReward=true`；`flowerArtFirstShareRewardSkip` 171；`flowerArt.makeList == sRecvList` | 每件 5元宝+5水+1000金币；本地上限 5/日；`c_share#6.limit=999` | 单件正；当前不可得；先要有首次制作 | 花艺激活死锁；新花首朵来源/1038 卡；23007–23015 | 先只读找出一个能激活的免费花艺品与 23007 之后合法来源；只做 1 次 make+share；不要花钱买材料 |

### 4.1 候补（未进 Top 10，但下一轮可看）

- **周活跃 100 档**：已实现、默认开；12-23 活跃 55，到 100 可领 元宝10+水20；每周 70 元宝上限。
- **成长之路宝箱**：已实现、默认开；boxScore=0，10 分即 10000 金币；25/60 分各 1 张 VIP 卡（再触发 A18）。
- **每日 VIP 礼包**：2 张 VIP 卡（25/60 分宝箱）→ 18 元宝+10 水/日 × 2 日；默认关且未验；先等卡。
- **花之密令/花灵密令**：免费轨 160 元宝 / 320 花坊币等；主线 59/68 未到，12-24 先读 `mainTasks.taskId`。
- **主线章节奖励**：360 元宝等；是否直发未证，先只读对账。
- **等级奖励 `recvLvlRwd` / 成长之路等级节点**：账本缺失/服务端 `$act_unOpen`；小额，先修账本。
- **每日任务/主线任务**：已有自动领（A11/A12），只看实机回归；**没有未实现缺口**。

## 5. 证据不足 / 阻塞 / 搜索边界

- **账本缺失类**：`taskTot.sysMap`（12-16）、`roadGrow.recvMap`（12-16）、`flowerPassTot=null`（12-23）、`flowerElvesTot` 无 passMap（12-23）、`actTot.taskRcdMap` 无 `534/0` 键（12-23）。这些不是“没收益”，是“不能判断可领”；必须 fail-closed。
- **账本陈旧/冲突**：邮件 `isPick` 滞后 → 12-23 3 封 `$mail_hasPicked`；`mailPlan` 的 538 元宝只能当候选，不能当收入。
- **时间/在期未知**：9203 12-23 无实例；花开有券 7601 无实例；七日活动 270001 无实例；12-23 在期 21 个实例无新增免费领取。
- **刷新语义未知**：成长之路 57 条 `$refreshTime=[0]`、`$labelMax=7` 的日刷新/分组语义未实机；不按“每天 140 元宝”估收入。
- **配置存在但未下发**：宠物/动物园 `c_zoo*` / `c_zooPet` 等；`work` 无模块；48 个同步键无 zoo/pet。
- **未逐条穷尽的边界**：活动类 364 表中有几十张 `c_act*`，本表只对在期 21 个 + 旧盘点的高价值活动逐项；没有被列出的活动不能理解成“无奖励”，但当前没有实机在期/接口证据，需下期快照复核。
- **没有发请求**：以上实机结论全部来自既有快照/日志/文档；本轮 0 游戏请求、0 HTTP、0 控制台操作。
- **已知未知，不猜**：`c_storyMainChapter` 是否直发、花艺首造奖是否还有 `recvArtCreateRwd` 旧接口、`c_task_roadGrow` 39 个 type 的语义、公会/好友/宠物是否有未发现的活动入口。

### 5.1 本轮覆盖与检索范围（可复核）

- **来源条目覆盖**：A 18 + B 11 + C 8 + D 7 + E 6 + F 8 + G 10 = **68 个来源条目**；另有 H **9 条付费/合规边界**、Top10 + 候补 7 条。B1–B10 完整覆盖“当前默认开 10 项”，B11 为其余 share 位。
- **配置范围**：`work/g-data.970f2.text` 全量 364 表解码；重点核 `c_sign/c_signReward/c_signType/c_task_week/c_task_roadGrow/c_task_sys/c_task_sys_lvl/c_task_ach/c_task_dly/c_task_main/c_storyMainChapter/c_mail/c_benefitBox/c_share/c_shop_giftbag/c_shop_cultivate/c_waterwheel/c_pearl/c_flower/c_flowerCollect/c_flowerArt/c_flowerRack/c_flowerPass/c_flowerElvesPass/c_orderRwd/c_orderFlower/c_fmlBld/c_fmlRace/c_act*/c_zoo*` 等。
- **代码范围**：`work/` 业务 `.mjs` 全目录（含 `automation-settings-defaults.mjs`、`automation-game-contract.mjs`、`experience-settlement-iface.mjs`，以及各资源线模块）。检索过 `gs.taskSys.recv`、`gs.taskAch.recv`、`recvArtCreateRwd`、`zoo/pet`、`frd/sharePrefix` 等零命中项。
- **文档/记录范围**：`docs/specs/2026-12-08-yuanbao-coverage`（旧全量 73 表/1585 行元宝币种）、`2026-12-16-auto-claim-gap`（旧 98 条盘点）、`2026-12-09-gameplay-handbook`、`2026-12-17-benefit-max`、`2026-12-21-benefit-simulation`、`2026-12-21-timed-minigame-codes`、`2026-12-21-vip-timing(-impl)`、`2026-12-21-order-milestone-count`、`2026-12-21-cultivation-share`、`2026-12-21-new-flower-reward-auto`、`2026-12-18-flower-pass-claims`、`2026-12-22-new-activities`、`2026-12-23-activity-review`、`2026-12-23-daily-inspection`、`2026-12-23-cyclic-note-once`。
- **实机记录范围**：`runtime/logs` 108 个 `.log`（按日期与 step 聚合计数，只读）；`runtime/status/<测试号>/garden-status.json`（12-23 01:23:41）；`runtime/tmp/daily-20261223/pass-snapshot.json` 与 `daily-20261222/login-snapshot.json`（只读）。**本轮未新发任何请求**。
- **仍找不到证据的项**：宠物/动物园当前账本与入口（仅静态表线索）；`c_task_roadGrow` 57 个行为任务的刷新与可领性；商店/佣金以外是否有未公开来源；`c_storyMainChapter` 是否直发；公会/好友当前（非旧文档）在期；以上都写“未知”，没有用 0 或旧理论值代替收入。

## 6. 复核周期（建议）

- 每日 01:10 巡检：先读 `mainTasks.taskId`（花之密令 59 / 花灵 68 / 花开有券 68）、在期 `actTot.tmpMap`、`boxScore`、`weekActivity`、`mailPlan`、`pearl` 的 `hireItemCount` 与 `recv` 状态。
- 只在测试号；任何新请求先写预算和状态快照；≥3 秒间隔；不进 loop；失败冷却；不重发。

---

*本文件为只读盘点产出；不含账号编号、昵称、UID、token、cookie、二维码、本机绝对路径。所有运行时引用均为相对路径或占位缩写。*

## 7. 2026-12-26 实测更新（与上表旧状态冲突时以本节为准）

- **A18 每日 VIP 礼包（已获单次实机正例）**：2026-12-26 04:55 受控隔离 giftOnly 对测试号只发 1 次 `gs.rchgCard.recv {type:1}` → loop `vipGiftOnlyResult phase=confirmed`、账本 gift attempts1/success1/failed0/unknown0/pending=null、useAttempts0；无 `gs.bag.use`/1008。元宝 **1252→1270（+18）**、可控周期水滴 **2→12（+10）**；该周期其他动作0。随后仅测试号显式设 `AUTO_VIP_TIMING=1` 常驻，窗20–23外/今日已领/无卡时 enabled=true 但新增VIP请求0（旧状态落盘未变）。代码默认仍 false、未付费、未用卡；**次日自动礼包、用卡和月花跨周期全链仍未验**，不把今天+18+10当可无限重复。上表“默认关保持/未验”旧状态已由本条更新。
- **C2 水轮普通桶（07:36自然日重对账，作废旧跨日统计）**：旧版成功后claimed回0会重复请求同一桶；ab8d177以本地自然日高水位修复。07:36:28状态 claimed48/next49/serverCount48/stored8/water1、cycle40，下一桶视频、保留规则。今天00:00后保留日志逐笔核实 **45次直接成功回执、45个不同桶（无重复）**，桶集合1–48缺3/27/30；每笔剩余次数减1、next与afterClaimed+1关系无异常，回执合计 **250水滴**，均synced/consumed/persisted，费用0。此前回合32“回执51笔/不同桶41/只差27、30”及06:15的32次180滴统计**未按自然日切分，混入前一日23:08–23:10的11笔（含bucket3），不能作为今日对账口径**；当日直接成功证据只支持上述45笔250滴，且不等于当前余额或净留存。
- **C3 水轮视频桶 + B3 share9（仍不计收益；是claimed缺口的最可能来源但未证实）**：三次受控准备未得到skip→recv正例，全部恢复 `skip=false`、`claimWaterwheelVideoReward=true`，设置与备份一致、默认未动。今日无直接回执的3/27/30都在当前视频桶列表，`waterwheelVideoBucketSkip=0`；claimed从2→3、26→27、29→30前各会话首轮都有 `videoShareClaim shareId9 ok:true`（settingKey=claimWaterwheelVideoReward），当前会话同样成功而claimed仍48/49，可能服务端将share9计入claimed桶进度。只有成功回执与领先的claimed时序，无每笔+30水滴、奖励明细或权威到账证据，**不宣称27/30等已收水、不按额外90或180水/日计收入，也不据此启用视频skip**。高水位双加一仅有纯函数若传入已吸收serverCount才出现的路径；今日45笔无回执间刷新、唯一生产consume传beforeStatus，未证实当前接线多计，不无证据改上线代码。
- **C2/C3 07:56实机增量（新HEAD加载+自然fresh）**：纯调度重构已加载（实际HEAD 138ab4d，业务码等32a03b1），6个完整自然周期健康。fresh前 claimed48/serverCount48/state48、water1、stored8、next49视频、advList[3,27,30,49,52]；重启后无任何直接waterwheelReceive回执，claimed→49、serverCount→49、磁盘state→49并更新时间，stored8/water1不变。**无回执前进1已实际发生，且state随fresh更新；与成功share9被计claimed的解释一致，但无奖励明细，仍不把3/27/30当真实到账，也不新增视频share请求或skip。**随后自然周期真实回执bucket50 +7、bucket51 +11（后者超配置3–7触发非致命范围提示，但回包水滴权威且快照可信）；截至cycle6今日直接回执45→47笔/不同桶45→47、累计250→268滴，state claimed51/next52视频/stored8。原始serverCount字段仍49且advList未更新，不能拿旧字段单独判断最新进度。
- **C2/C3 10:43最终日账（水轮达日上限）**：cycle10 claimed60/next=null/serverCount60/stored0/water0、no-bucket-remaining；今日00:00后直接成功回执 **55笔/55个不同桶/合计304水滴**，均synced。无直接回执的5个缺口恰为视频桶 **[3,27,30,49,52]**，不当作已收水。自然fresh解锁两次：07:09会话48→share9 ok(c1)无回执→07:56 fresh得49→正常收50,51共+18至51；08:35会话51→share9 ok(c1)无回执→09:17 fresh得52→正常收53–60共+36至60。今日share9 ok共5次且均cycle1，前两次对应随后fresh各+1，强时序但仍无每笔奖励明细。09:54/10:13/10:35 fresh仍60；达日上限后无额外桶，不能从claimed当水滴或跨日重复保证。保持现有低频自然运行，不新增频繁重启或视频skip；跨日重置/再解锁待自然验证。
- **A7 成长之路行为任务（新增3项实领确认，仍非日收入）**：06:35–06:41受控 `roadgrow-scan` 仅一次登录同步回读当前进度/已领集合（零业务请求；只写观察门非领取），随后恢复常驻。旧白名单外新确认三个已达未领非type4候选：`10060004` 配置type1006/score2/`[[954,2]]`；`20040001` type2004/score2/`[[1002,5]]`；`20080001` type2008/score2/`[[955,2]]`。此前 `recvMap` 36键已领36，三候选合计6分。`2677182` 将白名单20→23。07:06–07:09测试号三次各1请求（总3/3）依次仅领这三个ID：每笔目标回包已领true且持久账本confirmed，已领键36→37→38→39、账本20→23条全confirmed，无重试/未知/其他接口。官方摘要不含奖励明细，不把静态奖励或预计库存当实测入账；可确认收益是3项本身，score80→86及候选归零为逐次回包的推算。任务是否日刷/周期语义仍未证，不按每日140元宝估收入；`954/1002/955`具体到账量仍需更细奖励回包。
- **A10 成就17项（5项已实领confirmed：首批4＋110001；余12项中2排除、其余未达）**：解包客户端`TaskCtrl_ach`确认`taskTot.ach.progress/recvMap`按分类组1..17而非ID：progress[g]累计值，recvMap[g]已领层数偏移，nextId=10000×g+recv+1，进度>=下一档value才达标。旧12-09真实dump仅证字段存在且recvMap空，不能当今日资格。激活c_task_ach静态17组每组1条、总17件（12花种+5花瓶，0元宝0经验）；首批安全排除购买道具g4(40001)、观看视频g10(100001)、花元宝g14–16(140001/150001/160001)，仅其余12组可算免费候选；扫描不证明达标且当前不计收入。新`AUTO_ONLY=achievement-scan`默认关只读once探针：只登录一次同步、读上述progress/recvMap与静态配置，缺字段/坏结构unknown不猜，不写状态/不发业务请求/不领取，输出只ID/计数/布尔码。离线lead相关377/377、专项4/4、门禁通过。09:16受控once实机：仅1次登录+0业务请求/0状态写，known=true、progressKeyCount16、recvMapKeyCount0、claimedTaskCount0；**免费达标未领 eligibleTaskIds=[10001,20001,30001,170001]（4项，静态奖励配置待清算，未到账不记实收）**，excludedTaskIds=[100001,140001]（视频/花元宝）不自动领；其余11项未达/不满足。已恢复同PID测试号健康运行。随后提交1224457单次领取门（严格白名单4项、每次once至多1条`gs.taskAch.recv{id}`、持久pending/in-flight与独立账本、只认响应recvMap目标组0→1 confirmed、残留阻断不重发；lead438/438+专项9/9/门禁绿）。09:51–09:55测试号经4个独立once依次10001→20001→30001→170001，四步均exit0/仅1请求/目标组after=1/confirmed，总业务请求4/4，无重试未知；账本4条confirmed无pending。静态配置奖励各1件（4项，不增加元宝/经验），未额外测背包差，不虚报到账数字；4项为免费可得收益，之后13项中2项达标排除视频/花元宝、其余未达或不满足，不盲领。恢复同PID测试号至cycle3健康，主号stopped/设置未变，水1元宝1280。10:12领取后只读复核（login1/business0）：recvMapKeyCount0→4、claimedTaskCount0→4证明服务端已记4；但eligibleCount=1/[110001]，此前推算eligible0不准，因进展新达标。110001组11/type1006阈值60非排除，当时尚未领。之后提交b677036把claim白名单扩至经实配核对的12个严格免费组（g4购买/ g10视频/ g14–16元宝5组永禁），原判定/确认/账本/单请求未改；lead439/439+专项10/10绿。**10:34–10:37实机续领110001：新独立once仅1请求before0→after1/confirmed，账本4→5条全confirmed、旧4条未动，新增业务请求1/4无重试未知；随后独立once fresh eligibleCount0/[]→no-eligible零请求。已恢复同PID测试号thread12、cycle1健康API ok、水1元宝1280、guard各项false/pendingnull、仅测试号running主号stopped、哈希未变。现有成就已确认5项（10001/20001/30001/170001/110001），其余仍不盲领；静态各1件无背包差分不报库存。** gain-gap只读审计未证实A3当前在期、A9 sysMap仍缺、E2 14–16未出现、E4无候选；无其它已证立即可达新来源。
- 当前资源水位（06:19:06采样）：L17、exp34310、金币135916、元宝1270、水1、珍珠10504、花坊币659；07:11:12受控恢复后核验测试号常驻running，主号stopped，guard invalid/breached false/pending null，cycleError0、水0、元宝1270，设置和主号设置哈希未变。以上为增量实机更新，不替代旧表未覆盖项统计。
## 8. 2026-12-27 上午新增实测（与上节冲突时以本节为准）

- **花架固定艺双倍可兑现实收**：续期窗口内多轮两架各12件300206由常规worker自动收，每轮真实到账+7728（161单价×12×2倍×2架），普通经营另分账。截至10:03累计已核实花架实收 **96600金币**＝普通单架3864＋十二轮双架双倍92736；不是理论单价推算。期间常规worker把双倍自然续到本地10:44:34；到期前不足48分钟不再追加，是否再续须实时raw并按安全垫决定。最终10:03:31健康采样金283357、元宝1331、水1、珍珠14555、花坊币890、建材0；之后普通经营会变动。
- **B升级分享奖励归因（修正“来源不明”）**：回合59的+1000金/+5元宝/+5水来自常规线程成功一次性升级分享领奖18→19（账本awarded=true、配置与已校准奖励一致），余+1水为120秒/滴自然恢复。服务端奖励早已到账，旧的“来源不明漂移”表述不准确；失败/无奖/unknown不算收入。成功回包未并入同轮本地快照的显示延迟已由7b4a280修复并离线26/26、相邻208/208、门禁通过；测试号新线程观察32轮遇0次自然升级，成功回写分支尚未实机通过，留待等级自然到20时补验。
- **视频分享终态持久化/重试边界**：claimed终态按本地日持久化，重启后同一share命中冷却直接跳过、0重发；guild-not-joined和unknown按设计不持久，实测重启重试或约10分钟冷却后重试。share13首败提前停只离线通过、尚未自然触发。该线仅验证防重复，不把视频分享奖励未逐项核实的数额记为已核实收益。
- **14:46续期窗再核实收**：旧双倍10:44到期后常规程序02:46:04Z自然续到本地14:46:03。R14–R17四轮各自动到账+7728，共+30912，普通经营另+3758；起点金283549→终318219。累计已核实花架实收 **127512金币**＝普通单架3864＋十六轮双架双倍123648。终态14:26:35 cycle72健康、guard无挂起、设置rev178/pin null/hash基线，金318219、元宝1331、水1、珍珠15050、花坊币909、建材0、两架empty成品0。采样双倍仍有效但不足下一轮48分钟，不追加；之后是否续期重新实测。
- **18:56续期窗四轮核实收**：14:46到期后常规worker于14:56:05本地再次自然续期到18:56:02；R18–R20按三轮授权、R21余量仍够时单独授权一轮，四轮各实际到账+7728，共+30912，普通经营同窗另+5942。**累计已核实花架实收158424金币**＝普通单架3864＋二十轮双架双倍154560。最终18:49只读：thread74/PID15204 cycle71健康guard无异常，test rev194/pin null/hash基线；金355473、元宝1331、水0、珍珠15580、花坊币943、建材0，两架empty成品0。采样双倍仍有效但不足再48分钟，不追加；以后是否续期另行实时核验。纯搬迁水诊断不影响该账目，实机运行5445条无错误。
- **回合64续期窗再次核实**：旧双倍18:56到期后常规程序自然续到本地22:57:15；R22–R24三轮各实际到账+7728，共+23184，普通非花架另+2268；自355473→380925。累计已核实花架实收 **181608金币**＝普通单架3864＋二十三轮双架双倍177744。终态21:42:12 cycle73健康、guard无挂起、设置rev206/pin null/hash基线，金380925/元宝1331/水2/珍珠15924/花坊币955/建材0，两架empty成品0。采样双倍仍2倍但安全截止已过，不追加当前窗。
- **VIP自然窗实机边界（最终23:15:46）**：20:00–23:00窗口已到且within=true，但cardCount全程0、VIP未生效、giftClaimedToday=false，逐轮skip/no-card，出窗out-of-window；use尝试0、gift尝试仍历史1/1（lastSuccessDay12-26），pending null，日志bagUse0/rchgRecv0/vipTokens0，无新增礼包/重复请求/补发。窗口内受控停启及22:43–23:06上游5000故障均未触发VIP动作。正确保守跳过不等于自动礼包/用卡正例，不计收益，仍需有卡库存时实机验证。
- **重登恢复后的新双倍窗及回合64终账（跨至12-28 02:41）**：常规程序在重登后自然带出新eTime本地12-28 03:06:12。R25–R28四轮各实际到账+7728，共+30912；自R25前381500→423623，总+42123（花架30912+普通11211）；若自R24终380925计还含恢复经营+575。回合64共R22–R28七轮花架+54096、普通+14054，自355473→423623总+68150。累计已核实花架实收 **212520金币**＝普通单架3864＋二十七轮双架双倍208656。最终thread89健康、timeAuthority trusted、guard无挂起、test rev222/pin null/hash基线；金423623、元宝1377、水0、珍珠17350、花坊币975、建材0，两架empty成品0。采样双倍余约24.7分但安全截止已过，不追加当前窗。
- **22:43–23:06游戏5000降级已由重登恢复**：多业务接口返回code5000、心跳无serverMs导致timeAuthority过期、相关模块降级/部分动作暂缓；暂停新轮后于自然loopSleep官方stop再仅start一次，新thread81恢复healthy/trusted并自然续期。根因仅能确定会话态经重登恢复，具体服务端原因不可见；未见登录/凭据文本或guard命中，无手发/重试业务。
- **回合65续期四轮再核实**：双倍续至本地07:07:11，R29–R32各实际到账+7728共+30912，普通经营另+10911；自423623→465446。累计已核实花架实收 **243432金币**＝普通单架3864＋三十一轮双架双倍239568。终态06:40:16 cycle70健康、时间权威trusted、guard无挂起、rev238/pin null/hash基线；金465446元宝1377水0珍珠17745花坊币1010建材0，两架empty成品0。采样双倍仍有效但安全截止06:17已过，不追加当前窗。
- **回合67自然续期三轮及恢复响应异常**：旧双倍11:08到期，常规程序自然续至本地15:08:58.672（安全截止14:18:58.672），全程health healthy/trusted。R37–R39各实际自动到账+7728，共**+23184**；普通另+6704，回合首读500052→529940。累计已核实花架实收 **297528金币**＝普通单架3864＋38轮双架双倍293664，只计已到账。终态13:54本地 healthy、guard无挂起、test rev266/pin null/hash基线、main rev13不变；金529940元宝1379珍珠18520花坊币1057建材0、两架empty成品0。R38、R39恢复pin各一次TypeError: fetch failed，失败调用经只读证实未提交后恢复成功；仅R39由lead明确授权唯一恢复POST；无业务重发或手收，R40取消。根因未明，控制写丢失响应的幂等/恢复需立项评审，未改代码。
- **回合66续期四轮再核实及一次性追加**：旧双倍至本地07:07自然到期，常规程序07:08续至11:08:23.947（安全截止10:18:23.947），持续healthy/trusted、无code5000。R33–R35按三轮授权，R35全部到账后距安全截止约31分53秒另授权仅R36一轮，未超出或压线。四轮各实际自动到账+7728共**+30912**，普通经营另+2638，自465446→498996。累计已核实花架实收 **274344金币**＝普通单架3864＋35轮双架双倍270480，不含理论未到账。终态10:39:57本地cycle67健康/guard无挂起、test rev254/pin null/hash基线；金498996元宝1377水0珍珠18142花坊币1020建材0，两架empty成品[]。采样双倍仍有效至11:08但安全截止已过，当前窗不再发新业务；是否续期须之后实时raw。
- **持续5000拒绝治理缺口**：31连续周期166错误仍逐轮重试，仅方案Draft落盘，先评审零额外请求熔断，自动重登不贸然上线。
- **仍缺/未验证资源来源不冒称覆盖**：VIP次日自动礼包、用卡及月花跨周期（今晚20:00–23:00窗）、月花跨月重置、若干失败退避耗尽分支、水轮视频桶奖励明细、系统任务/部分成就及需资格或好友来源等仍保留为未验或不做，未因花架收益增长而视为全部资源表已完成。
