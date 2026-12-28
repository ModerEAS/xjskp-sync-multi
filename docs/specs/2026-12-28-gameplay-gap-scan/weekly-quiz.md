# 每周奖励 / 防诈骗答题 缺口只读侦察

已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md（均完整读完）。

- 任务：task-249；执行：weekly-quiz-scout；日期：2026-12-28（Asia/Shanghai）
- Status: Draft（只读侦察；未登录、未发请求、未截图、未启停控制台、未改业务代码/默认/设置/日志、未执行 Git）
- 数据基线：最新激活配置 `runtime/game-data/versions/f950a/g-data.f950a.text`（对应 541.0.24，2026-12-28 注册，**369 表 / 46,557 行**）；客户端 `work/game-pkg-latest/tar/game.js` 与 `runtime/game-code/versions/541.0.24-2d0f2e199d6f/tar/game.js` SHA-256 前缀一致（`2D0F2E199D6FB3CB`）；资源索引 `runtime/tmp/official-541.0.24/resource-config/resources-config-aabc9.json`（20,668 条路径）。
- 脱敏：下文只列配置 ID、数量、字段名、源码位置与枚举，**不输出任何题目原文、答案、账号标识、个人数据或完整日志**。

## 1. 结论先行

1. **“每周奖励”在最新静态配置、客户端代码和资源路径里没有独立同名字面命中，归属未证实。** 有实据的免费周常是 **周活跃 5 档（`c_task_week`）**：2026-12 已实现、默认开、资源总表 A4 已有行，**不是新缺口**。另有付费的周卡/每周礼包和社区每周福利邮件，不该当免费奖励自动化。若用户看到的是另一个图标/面板上的“每周奖励”，需要人工看图确认，不能把“文本没搜到”当作不存在。
2. **防诈骗答题（`c_antiFraudQA`）是单独的答题小游戏，不建议自动化。** 最新静态配置 `c_open.sys_antiFraudQA` 仍标 `closed:1`（运行时 `usrTot.openMap` 可覆盖，当前是否开放未核）；题干/选项/正确项全部在本地配置，客户端本地判对错，提交接口参数为空对象，技术上可查表；但每一步要玩家点选，且 `docs/guides/automation.md` §18.1 第 5 条明确把“自动答题/小游戏自算分”列为明确不做，旧研究也判断反诈答题的合规风险最高。客户端证据的奖励只有 **日常宝箱×10**，不是旧文档写的 100 元宝。
3. **自动化与资源总表为何没覆盖答题**：`work/**` 对 `antiFraud/antiFraudQA/fraudReward/preventScams/防诈/反诈/答题/questionRwd` 全为 0 命中，契约未登记；`docs/specs/2026-12-23-resource-maximization/resource-atlas.md` 也没有防诈/答题行。旧 `docs/specs/2026-12-09-quiz-research/spec.md` 建议不实现（合规灰色、反诈教育性质），此后未再纳入——这是**有意排除**，不是遗漏；资源总表基线仍是 540.0.6 / 364 表，落后于 541.0.24 / 369 表，也是缺行的原因之一。

## 2. “每周奖励”候选与实据

### 2.1 周活跃 5 档：已实现、默认开、需补验证（不是新缺口）

- 配置 `c_task_week`（30260001..30260005，meta 行 id=-1）：门槛 100/200/350/500/650；逐档奖励为元宝10+水滴20；元宝10+雇佣书2；元宝15+加速卡20；元宝15+花坊币30；元宝20+雇佣书5。**合计元宝×70/周、水滴×20、雇佣书×7、加速卡×20、花坊币×30**。
- 重置：客户端 `UT.isWeekRefresh`（`game.js @8723065`，按周一 0 点）与 `_getTaskInfo @8811198` 跨周清空 `progress/recvMap`；`c_task_type#2008` 名“每周任务”、`#3026` 名“本周活跃度”；`c_task_week` 每档每周 1 次。
- 接口：`gs.taskWeek.recv {id}`（IArg 字段 `id`）；只有 `work/task-extra-config.mjs`、`task-extra-line.mjs`、`task-extra-state.mjs` 实现；默认 `claimTaskWeekReward: true` 在 `work/system/profile-settings-defaults.mjs:101-114`；`resource-atlas.md` A4 已列。
- 日志（只做计数/枚举）：2026-12-25 与 12-26 有 `taskExtraPlan ready: task-week-tier-unclaimed` 及 `taskExtraClaim`（taskWeek，30260001、30260002）**2 条成功记录**；同期 **12 条 `taskExtraClaimFailed`，消息为“该任务已领取”**；12-27、12-28 只有 `taskExtraPlan idle`。旧报告（12-23）仍写“未验到实际到账/0 次领取”，已被 12-25/26 日志推进；仍未见本次金额入账对账，也没做本次实机。
- 结论：若用户说的“每周奖励”是周活跃，应回复“已有自动化”，下一步是核对 `taskTot.week` 账本/本周是否已领及重复失败原因（本地状态模块），无需新写领取代码。

### 2.2 付费周卡/每周礼包（有证据，不属于免费奖励）

- `c_rchg#100`：`name=周卡`、`sname=1/4月卡`、`cny=6`、`days=6`、`items=[[1,60]]`（元宝×60）。
- `c_shop_giftbag#102` “每周超值礼包”：`items=[[1,600],[1003,50],[11,100000]]`、`rchgId=253`（`c_rchg#253` 为 30 元礼包）、`wLimit=[1]`。
- `c_shop_giftbag#103` “每周特惠礼包”：`items=[[1,150],[7,60],[1002,40]]`、`rchgId=251`（6 元礼包）、`wLimit=[1]`。
- `c_shop_giftbag#105` “每周水滴礼包”：`items=[[7,1000]]`、`rchgId=253`、`wLimit=[1]`。
- 全都有付费 `rchgId`/人民币档，**不是“免费也能领”**；按 automation §18.1 属付费项，不能当作低风险免费收益。

### 2.3 其他“周”字线索及真伪

- `c_mail#812/814/851/879/892`：游戏圈周六/周末福利、花园活跃任务、超甜社区每周福利礼包、福利周心意；正文是“您在游戏圈/超甜社区领取…已送达”。它们是**外部社区活动后邮箱补发**的模板，不是游戏内可直接点的周领奖接口，静态配置无领取入口。
- `c_help#sys_zoo_yard`：喵居小游戏“每周喵币上限、每周一 0 点重置”、`c_rank#201/202` 宠物庭院周榜（`rType=6`，无奖励物品列）；只找到周榜展示，未找到可点的“每周奖励”领取接口，列为未证实。
- `c_sign` 七日登录（`rewards_seven` 7 行）、`$sevenDayOpen=270001`；是 7 日登录/`sign_seven` 体系，不是周常；自动化签到位有登记但 `sign-claim-gate.mjs:7` 明说“绝不发 sign_seven”。若“每周奖励”实际在七日登录面板内，也需人工确认。
- `c_giftBag.weekMax` 存在于**标“此表弃用”的 c_giftBag**；`c_fml.$weekMax` 是公会成员周上限。不是每周奖励。

## 3. 防诈骗答题：规则、接口与成本

### 3.1 入口与资格

- 静态主入口：`c_mainIcon#3007`：`nameTxt=防骗指南`、`btnRes=ico_welfare_zp`、`menuId=antiFraud`、`layerName=welfare/antiFraud/AntiFraudPanel`、`openId=[sys_preventScams]`；`c_jump#89`/`c_jumpCnd#88` 也指向 `sys_preventScams`；`c_open.sys_preventScams` 未标 closed、lvl1。聊天面板也有 `_checkAntiFraudQAOpen` 入口提示（`game.js` 1049xxx 附近）。
- 答题子入口 `c_open.sys_antiFraudQA`（title=防诈骗答题）**`closed:1`**；`openCtrl.isOpened`（`game.js ~8579859`）逻辑是 `a=this._map[e]||D.get("c_open",e); if(a.closed) return false`，`_map` 可由登录同步 `usrTot.openMap` 覆盖。因此“静态配置为关，但用户当前能看到”只能说明**动态 open 状态未核**，不能据静态说一定关闭或一定开放。
- 答题奖励弹窗 `AntiFraudRwdDlg` 只从 `c_antiFraudQA` 读 `$reward` 展示；`_tap_btn_start` 打开 `AntiFraudQADlg`。面板 `_checkAntiFraudQAOpen` 要求 `isOpen("sys_antiFraudQA") && antiFraudQAStatus != 2` 才显示。

### 3.2 题目/作答流程（不摘录题目）

- `PAntiFraudQADlg._init @4301xxx`：取 `c_antiFraudQA` 全表 **10 条题目**（字段 `title/answerRight/answerWrong`）+ `checkAndGetExt("sys_antiFraudQA")` 的动态扩展题（`GmCount`/权重）；meta `$count=5` → **每次 5 题**（本地随机抽 5，可混入扩展题）；选项含 `answerRight` 与 `answerWrong`（`|` 分隔），打乱顺序。
- 本地判对错（`PAntiFraudQADlg._onCellClick`）：选中正确项才可继续；答错 `mo.MSG.show(3970)`，**反诈骗答题路径未见倒计时、锁定或资源惩罚**（与灯谜 60 秒/罚时不同）；答完 5 题正确项后客户端调用 `gs.usrExtra.updateAntiFraudQAStatus({})`。
- 领奖：`AntiFraudRwdDlg._tap_btn_recv` 调 `gs.usrExtra.recvAntiFraudQARwd({})`，成功后本地 `_state=2`。
- **答案可得性**：题干/右侧正确文本/干扰项都在本地静态配置，答案可从公开配置推导；两个提交接口的 IArg 都是空对象（`G.GS.usrExtraIface.IArg_updateAntiFraudQAStatus={}`、`IArg_recvAntiFraudQARwd={}`），**答案不上传**。此项只作事实记录，本报告不输出题目或答案。

### 3.3 奖励、次数/重置与成本

- 答题直接奖励实解：`c_antiFraudQA.$reward=[[1223,10]]` → **日常宝箱×10**；`c_item#1223` 描述：开启随机获得元宝1~3、水滴1~3、金币1000~3000、加速卡1~3、花坊币1~3 中任意一项（概率权重未在本表给出，不估算期望）。
- **旧文档的“答题=100 元宝”与当前客户端不符**：`c_gameCfg.$questionRwd=[[1,100]]` 仍在配置里，但最新 `game.js` 对 `questionRwd` **0 命中**，客户端不读它；`c_rwd#2=[[1,100]]`（元宝×100）走的是 `AntiFraudPanel._initUI/_tap_btn_draw` 的 `gs.rwd.setCanRecv{type:2}` / `gs.rwd.recv{type:2}`（“防骗指南”阅读进度后的首次领奖），**不是答题弹窗的发放路径**。若服务端另有结算，静态无法证明。`c_usr.fraudReward=[[1,100]]`、`antiScamGuideReward2=[[1,25]×4]` 同样未见客户端字面读取。
- 次数/重置：`IUsrExtra.antiFraudQAStatus`、`lastAntiFraudQATime`（schema @8330027）存在，但客户端只读状态、没有重置代码；`c_antiFraudQA` meta 只有 `$count=5`，无日/周次数/时间字段。**每天/每周/一次性均未证实**（旧研究已列为冲突项）。不能把答题算作“每周可领”。
- 关联的 `防诈骗签到`：`c_open.sign_1` 开放（sysNumber 4001），`c_signType#1` `isCycle=1`、`rewardId=1`、`firstrewardId=1`，`c_signReward#1=[[1223,1]]`（日常宝箱×1）；`AntiFraudPanel._tap_btn_draw` 在“指南 100 元宝已领且不是今天”时改走 `signTypeMgr.sign/recv({type:1})`。这是每日签到型的另一条免费小奖励（1 宝箱），**不等于周奖励**，自动化同样未接（签到位只处理 `gs.sign.*`，`signType` 无引用）。
- 需要玩家输入：**是**，须人工点选 5 道正确项（或表驱动代答），再点领奖；客户端未见验证码/人机字段，服务端是否有风控未知。错误代价：客户端只弹 3970，无其它可见代价。

### 3.4 自动化/总表覆盖与是否值得纳入

- 自动化：0 引用、0 契约登记；旧 `docs/specs/2026-12-09-quiz-research/spec.md` §4/§5 已给结论：反诈答题属“规避风控教育”，自动答题属绕过玩法设计，建议不实现；`docs/guides/automation.md` §18.1 第 5 条“明确不做：…需要篡改游戏过程（小游戏自算分、自动答题）”。不是遗漏，是此前明确排除；且本次新查出的动态资格、次数与奖励口径都还不足以支持回炉。
- **能否低成本安全纳入：不能。** 技术上查表 100% 可答、无验证码，但违反明文排除项，收益仅 10 个日常宝箱且重置未知，风险明显大于收益。优先级：**P3／不做自动化**；只可考虑“人工看题，人工点选，人工领奖”的零请求说明，不建议做题库提示或自动点选。若用户坚持，必须先立 Draft 重新评估合规，并先确认动态 open 与重置。

## 4. 自动化与资源总表为什么漏（可复核）

- 最新 `work/**/*.mjs` 搜 `antiFraud|antiFraudQA|fraudReward|preventScams|防诈|反诈|答题|questionRwd` 均为 **0**；`docs/guides/automation.md` §18.1 把自动答题列“明确不做”。
- `resource-atlas.md`（12-23 首版、12-25 回填，基线 540.0.6/364 表）搜 `防诈|反诈|答题|antiFraud|防骗` **0 命中**；仅有周活跃 A4 行。周活跃代码默认已开但旧的回填仍写“未验证到账”；12-25/26 日志新增了 2 条成功和 12 条“该任务已领取”失败。
- 账号状态快照：2 份 `garden-status.json` 的键里无 `antiFraud`/`taskWeek`，`moduleHealth.modules` 28 项无这两条；`runtime/logs` 377 个 `.log` 中 `antiFraud` 等 **0** 文件命中，`taskWeek` 5 个文件命中（12-25/26）。说明没有防诈自动化/监控，周活跃只有旧日志痕迹。

## 5. 图片 / 资源线索与待确认项（“每周奖励”不能凭文本定性）

- 本次**没有获取到图片本体、图集、prefab、atlas 或语言文本内容**：全仓 `*.prefab`、`*.atlas` glob 为 0；`work/game-pkg-latest/tar` 只有 game.js、settings、wasm 等 14 项，无 UI 资源包。资源索引只有 20,668 条路径，**且 541.0.24 与 541.0.21 的路径集合相同**（0 新增/0 删除，只是哈希变化）；路径里 `week|weekly|quiz|question|answer` **0 命中**，`anti|fraud` 命中 5 条。
- 防诈资源路径（仅名称，不能证明画面文字）：`mo/zh/ui/ui_antifraud`、`mo/zh/ui/bg_antifraud_bj`、`mo/zh/dy/audio/antifraudqa_correct`、`mo/zh/dy/audio/antifraudqa_error`、`mo/zh/dy/audio/antifraud_1`。对应 UI 类 `PAntiFraudQADlg/PAntiFraudRwdDlg`、弹窗路径 `wgts/welfare/antiFraud/antiFraudQA/AntiFraudQADlg`、`.../AntiFraudRwdDlg`（`game.js @4290xxx–4306xxx`）。
- 与“每周”可能相关的 UI 资源名（**待人工看图**）：`mo/zh/ui/ui_welfare`、`mo/zh/ui/ui_sign2`、`mo/zh/ui/ui_signseven`、`mo/zh/ui/ui_welfare_wbfl`、`mo/zh/ui/ui_benefitbox`；主图标引用 `ico_welfare_mrqd`（每日签到）、`ico_welfare_qrdl`（七日登录）、`ico_welfare_flbx`（福利宝箱）、`ico_welfare_zp`（防骗指南）。`c_mainIcon` 127 条有名字的项里没有任何“每周奖励”，但**图标是图片，可能只画在图上**。
- 语言文本资源：`resources-config-aabc9.json` 的 `paths[10769]`=`mo/zh/data/g-lang-text`（uuid 索引在 `uuids[10769]`）；本地无该资源内容，`c_trans` 只有 178 行，均无“每周奖励”。拿到该语言包/最新 UI 截图后再搜一次，才可判断“每周奖励”是不是文字。
- 候选 prefab/面板（供人工点开截图，不要据此当规则）：`wgts/welfare/signDaily/SignDailyPanel.prefab`、`SignDailyPanel_s2.prefab`、`SignDailyDlg_s2.prefab`、`wgts/welfare/signSeven/SignSevenPanel.prefab`，任务面板的 tab 语言键 `weekly_task`（`game.js @2793511`；`c_task_type#2008/3026`）。
- 待人工确认（无需登录的看图清单）：① 福利页各图标/“每日签到/七日登录/福利宝箱/防骗指南”里是否有“每周奖励”文字或按钮；② 主界面/聊天/活动是否有图标式“每周奖励”入口；③ 防骗指南内“防诈骗答题”和“防诈骗签到”按钮当前是否真的显示（静态 `sys_antiFraudQA` 为 closed，可能由服务端 openMap 打开）；④ 若“每周任务”就是周活跃，则已覆盖，仅核对账本。

## 6. 优先级与下一步最小验证

- **“每周奖励”**：P1（先验证归属，不先写代码）。若人工看图确认是周活跃 → 已覆盖，**无需新增自动化**，下一步仅用现有只读状态/日志核对 `taskTot.week.progress/recvMap` 与 12-25/26 成功记录、查“该任务已领取”重复失败原因；若是付费周卡/礼包 → 排除；若是全新免费入口 → 先登记其配置 ID/接口，再按 Draft 流程。
- **“防诈骗答题”**：P3／不做自动化。下一步最小验证只有：在用户授权且不改任何状态的前提下，读取登录同步的 `usrTot.openMap.sys_antiFraudQA`、`usrExtra.antiFraudQAStatus`、`lastAntiFraudQATime`，以及跨天前后状态，确认是否开放及重置周期；**不调用 updateAntiFraudQAStatus/recvAntiFraudQARwd，不答题**。本次请求预算 0、实机 0。
- 若用户还是想拿防诈相关奖励：可人工点开“防骗指南”看是否已有阅读/答题进度；自动化一侧当前不应新增任何 `antiFraud`/`signType` 请求路径。任何新增都会触碰 automation §18.1 的“明确不做”和契约五件套。

## 7. 已读手册与边界声明

- 已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。
- 本次只做只读侦察，未修改业务代码；唯一写入为本文件。未登录/截图/发请求/启停控制台/改配置/改日志/Git；未领取任何奖励。文中旧文档数字与最新实解冲突处均已标注；`answer` 等题目原文未输出。
