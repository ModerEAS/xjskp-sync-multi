已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

# shareId=24「折纸看视频」在期与资格评估

- 任务：`task-250` rev30，Timeline `tree-4d8edd577e4b1db5` / `paper-video-reward-assessment-r75`。
- 性质：仅只读查看本地最新配置、客户端代码、测试号状态与日志；未发网络/游戏请求，未登录，未改/停运行中worker、设置、状态、业务、测试或旧文档。只写本评估。
- 口径：区分“静态配置仍有此定义”“客户端入口可达条件”“当前服务端实例在期”“当前测试号有资格/账本”四层；无实时证据就不写可领。

## 1. 结论（三选一：仍然未知，不行动）

**shareId=24 原候选：在期与当前资格仍然未知，按不可行动处理。** 新增静态证据明显偏向“2025 年旧活动遗留”，但本地没有今天的 `actTot.tmpMap` 或5201实例，所以不把“很可能过期”硬写成已证过期。

- active `c_share[24]` 与旧活动代码仍存在；`c_open.share_actPaper` 的标题/名称却明确是 **「折纸25中秋」**。`c_act[5201]` 只有名称/isAct/id，没有绝对起止时间；c_act 是累计定义表，5201存在≠今天在期。
- 测试号最新状态没有 `actTot`、`tmpMap`、openMap 或折纸活动的当前 phase/记录；当前日志也没有 `shareId=24` 的请求、名额、任务记录或历史领取证据。没有证据判“现在可行动”。
- **新发现且须纠正上轮清单**：active `c_share` 还有 **shareId=76「折纸返场看视频」**，是另一个奖励实例/活动/货币，不应与24合并，也不应把76当24已可用。它属 `actPaperBack26`／「鹤寄星河召回」链路，客户端另有严格 `isDrawRecall` 与 phase 门槛；当前测试号父入口主线条件也未达到。

| 问题 | 本轮判定 | 证据等级 |
| --- | --- | --- |
| 原 share24 今天在期？ | **仍未知**，偏旧 | active配置有旧行；无当前服务器实例；旧命名“折纸25中秋”只是强历史线索 |
| 测试号现在是否解锁24任务/有资格？ | **无证据，不视为有资格** | 状态/日志无5201实例、phase、batchId或receipt；不请求试探 |
| 可否直接发 `gs.usr.share(24,{opType:1})`？ | **不可行动** | 客户端旧广告按钮要求5201实例phase==2，并带动态 `batchId`；旧设置未启用24 |
| 24历史是否领过？ | **未知，日志未见** | 只能读到当前状态与保留日志摘要，无完整历史回包 |
| 新 share76是否可立即做？ | **当前不行动；在期仍未知** | 静态入口/召回/主线门槛未满足；不能拿它替代24的资格核实 |

## 2. 最新 active 配置：24与76是两套奖励实例

读取的发布指针：`runtime/status/game-release-active.json`为 `541.0.24` / dataVersion `f950a`；`game-data-active.json`同 `f950a`。`c_act`解码177行、`c_share`101行、`c_open`540行、全量369表；只对公开静态配置做离线解码。

| 字段 | 原候选 shareId=24 | 新发现亲缘项 shareId=76 |
| --- | --- | --- |
| `name/sName` | 折纸看视频 | 折纸返场看视频 |
| `tag` | `sharingActPaper` | `sharingActPaperBack26` |
| `limitType/limit` | 1 / 1 | 1 / 1 |
| `rwWay/hasVideo` | 1 / 1 | 1 / 1 |
| `award` | `[[1312,1],[7,10]]`：折纸×1＋水滴×10 | `[[1752,1],[7,10]]`：粉色折纸×1＋水滴×10 |
| `openId` | `share_actPaper` | `share_actPaperBack26` |
| `c_open` 微入口行 | sysNumber105，title/desc/sysName=「折纸25中秋」，lvl=1，无closed/cnd | sysNumber141，title「折纸返场视频奖励」，lvl=1，无closed/cnd |

- 两道微入口都没有 `closed:1` **不等于**在期；它们只说明该分享奖励行没有静态关闭。原24的2025年命名是本轮最重要的降权证据。
- `c_item[1312]=折纸`，desc“在折纸寄思活动中使用，可以折成纸鹤领取奖励”，`change=[[11,3500]]`；`c_item[1313]=纸鹤`。`c_item[1752]=粉色折纸`，desc“在鹤寄星河召回活动中使用，可以折成纸鹤领取奖励”，`change=[[11,3500]]`；`c_item[1751]=折纸进度`，desc“在鹤寄星河召回活动中获得，累积折纸进度可获得奖励”。
- 全量369表精确值搜索未发现活动起止时间字段：5201出现在`c_act`、`c_item`、`c_msgCode`、`c_jumpCnd`、`c_storyMainChapter`、`c_storyMainSection`（含普通数值/错误码引用，均非今天phase）；5208只在`c_act`命中活动定义。带“折纸/纸鹤”文本的表为`c_help/c_act/c_item/c_jump/c_mail/c_msgCode/c_sysMsg/c_share/c_open`，均非日期表。**没有任何活动时间字段**。`c_open`没有5201/5208行；只有上面两个share微入口和父活动`act_guoqing26`相关行。

### 2.1 活动模板缺少「今天是否在期」

- `c_act[5201] = {name:"折纸寄思",isAct:1,id:5201}`；`c_act[5208] = {name:"折纸寄思返场",isAct:1,id:5208}`；仅此3字段。
- `c_actPaper`仅1行元数据：`$itemId=1312`、`$progressItem=1313`、`$costMultiple=[1,10,50]`、`$reward`24组概率池、`$allTaskRwd=[[1309,1]]`、`$countdown=3`、`id=-1`。`$countdown`不是绝对日期，不能换算今天仍开。
- `c_actPaperBack26`仅1行元数据：`$itemId=1752`、`$progressItem=1751`、`$costMultiple=[1,10,50]`、`$drawLimit=10`、`$countdown=3`、`$flowerId=21315`、`$mailId=423`、`$reward`同构概率池、`id=-1`。`$drawLimit`/`$mailId`表示返场召回层有独立限制与邮件，不是24的字段，也不证明今天解锁。
- `c_open.act_guoqing26`：sysNumber1233，title/desc「锦绣凝芳」，`cnd=[["$mainTask","680001"]]`。新76的召回纸任务UI属于 guoqing26 召回链；这是静态父门槛。客户端是否还存在其他隐藏/回退入口不从本表猜测。

## 3. 客户端真实调用前置（重要补充）

### 3.1 原 share24

在active `runtime/tmp/official-541.0.24/extract/tar/game.js`内嵌旧核心查到：

- `PPaperTaskDlg._refTask`：若 `actMgr.getActByTmpType(5201)` 存在，则读该实例 `taskRcdMgr.getMb(0)` 的 `recvMap`，取 `c_share(24).award` 组第一条虚拟任务：`title=mo.getLangText("paper_crane2")`、`batchId=i.d.batchId`、`status=_?3:2`，其中`_ = a[-3]`。这只证明列表展示取数，不是领取成功。
- `PPaperTaskCell._tap_btn_ad`：`var i=actMgr.getActByTmpType(5201); i&&2==i.getPhase(0)?UT.share(24,{opType:1,batchId:this.d.batchId},...):MSG.show(256)`。即广告/视频领取必须已有5201实例且其`getPhase(0)==2`，并带该任务行的动态`batchId`。
- 同一任务的 `_tap_btn_get` 走的是 `actPaperCtrl.recvTaskPrize(batchId)`，不是 `gs.usr.share`；不要把普通任务领取与视频24混为同接口。
- 任务记录/实例不存在时，`_refTask`或按钮直接不进；仅知道shareId24无法合法构造请求。此前只强调`ext.opType=1`的枚举不够：**真实旧客户端还带`batchId`**，现有work通用share参数没有这个动态值，也未接入口。
- 客户端视频/广告按钮路径没有先调用折/生成/分享的代码；它直接在该任务行发`UT.share`，回调刷新任务列表。但不能由此推断服务端完全不要求实例/任务记录；至少phase2、实例、batchId是代码明示的客户端门槛。普通任务需不需先完成折纸属另一条`recvTaskPrize`/概率玩法，不当作视频前置或可领。

### 3.2 新 share76（独立返场/召回任务）

- `PActGuoqing26RecallPaperTaskCell.getShareId(){return 76}`；`_tap_btn_ad`先`_checkDrawRecall()`，再调用泛型cell：仅当`actCtrl.getPhase(0)==2`且 `actCtrl.d.ext.drawData.isDrawRecall` 为真才发`UT.share(76,{opType:1,batchId:i.batchId})`；否则不走或提示。其`getPhase`判断先要求控制器存在且phase==2。
- `_checkDrawRecall`要求控制器存在、phase==2且`d.ext.drawData.isDrawRecall` truthy；不满足时返回false（可能提示msg4806并关闭）。`getShareCfg(){return c_share(76)}`只负责列表奖励展示；`_tap_btn_get`走`actPaperBack26Ctrl.recvTaskPrize(batchId)`。
- `logic_paperTask`静态片段要求：活动`getActByTmpType(5208)`存在、phase不是4且不是3、`d.ext.drawData.isDrawRecall`为真。`PActGuoqing26RecallPaperPublished`等其它片段还出现phase==2；因此至少要求“返场实例存在且处于可交互phase、召回标记为真”。
- 可见76同样需要动态`batchId`，不是独立于24的可直接固定请求。76活动是 `c_actPaperBack26`/「鹤寄星河召回」命名链，比原24具2026返场属性；但静态配置不提供今天的实例、phase或drawData，测试号主线门槛当前未达，不能升级为可行动。

## 4. 当前测试号最新状态与日志（只读、白名单摘要）

- 绑定身份仅用短哈希：`profileHash=4bb6b965`（与上轮授权测试号日志一致），当前进程父日志目录hash `3d69ea25`；未展开其它身份/主号文件，也不在本报告写原始ID或账户路径。
- active日志：最新启动`readyAt=2026-12-28T17:47:15.956Z`，action=`auto-loop`，随机间隔30–58秒；最新快照时已经推进到约27个cycleSummary。更早同测试号日志有324个保留文件，按关键词只数命中。
- 最新state文档（测试号状态目录哈希`3d69ea25`，只读）采样：`updatedAt=2026-12-29 02:14:34`本地显示，`cycle=38`，`step=loopStatusRefresh`，文件720,049字节且一次读取前后大小一致。该文档由运行中worker刷新；仅作采样，不控制它。
- 近实时主线账本：`mainTasks.taskId=520001`、`taskIndex=52`、`curValue=0,targetValue=2`、`progressText=0/2`、`status=in-progress`。所以 `c_open.act_guoqing26.cnd=[["$mainTask","680001"]]` 的数值门槛不满足（520001<680001，且进度0/2）。这是父入口静态条件，不是76在期或结束的证据。
- 最新状态JSON及当前授权日志对 `5201`、`5208`、`actPaper`、`paper`、`origami`、`折纸`、`纸鹤`、`share_actPaper` 均0命中；`5201`数字在更早当前日志中的两次出现经上下文核对是数值/时间文本子串，不是活动ID。状态JSON structure并无 `actTot`/`tmpMap`/`openMap`；`cultivationShareReward.serverShareTot`仅shareId=7的摘要，不能证明24或76的shareCnt/recvCnt。
- 当前结构化日志的videoShare事件只涉及现状：share10额度用尽跳过、share9/13/14拒绝冷却兜底等；无share24/76的 `videoShareClaim`/`videoShareClaimFailed`/`videoShareCooldown`，无24的领取证据。全授权测试号保留日志中也未命中paper相关英文/中文关键词。**“未见”只表示这些保留摘要/历史文本中没有证据，不等于证明从未领取。**
- 未读取实时内存syncValue、未发gs.usr.lazySync、未登录、未attach worker；因此无法看到服务器当前 `actTot.tmpMap`、5201/5208实例的phase/time、`batchId`、`drawData.isDrawRecall`或24的recvCnt。当前状态不持久化这些字段，静态active表也不替代它们。

## 5. 为什么不是「可行动」也不是已证「已过期」

1. **不可行动**：24无当前实例/phase/任务记录/批次号，旧入口名指2025；若直接按通用opType=1发24既缺真实前置也不带batchId，可能只是无效或错误请求，不能试探性发送。76虽有当前年度命名与独立静态行，但召回flag未知且父主线门槛当前未达。
2. **不写已过期**：没有当前服务器活动实例表；`c_act`、`c_share`同时保留大量旧/新模板属累积数据，`c_open`未标closed也不代表开启。能写的只是“偏旧、资格无据、按不行动处理”，按题目三选一保留 **仍未知**。若后续有只读当前 `actTot.tmpMap` 显示5201/5208不在实例中，才可改判过期；若显示phase2且满足以上flag/batchId，再另议。
3. **不把上轮P0直接当已证候选**：上轮只做静态功能盘点，未拿到当前实例；本轮不升高其优先级。上轮漏列76已于此处更正，24和76分别评估。

## 6. 若以后只读证据显示实例与资格，最小的默认关方案与预算（本轮不实现、不执行）

### 6.1 先决条件（先满足再谈测试）

- 只读拿到当前服务器实例：24需要5201在期且phase==2、任务行真实batchId、24未用/有资格；76需要5208在期且phase==2、`drawData.isDrawRecall=true`、父入口条件满足、任务行真实batchId、76未用。用单次只读状态/日志核对，不能靠猜ID、历史batchId或配置常量。
- 任一条件未知/不满足就停止，不发请求；24和76分开开关、账本与评估，不拿76成功外推24。

### 6.2 代码层最小方案（仅以后授权时）

- 独立设置项默认 **false/fail-closed**：例如 `claimPaperVideoReward`（24）或 `claimPaperBackVideoReward`（76）；只有显式`true`才开，缺省false，不放进当前七项默认开启的 `VIDEO_REWARD_SETTING_ENTRIES`。若加env，也只能作为显式opt-in或完全不提供env默认；不能改全局视频默认。
- 只为一个已确认的share实例接一条专用受控路径；请求参数必须用当前任务行的`batchId`生成`{opType:1,batchId}`，不得从旧日志复制、猜下一批次或发无batchId的通用ext。只调用真实客户端同一`gs.usr.share`成功响应计为“确认成功应答”，仍不等于到账。
- 现有已验证的每日额度/同进程确认计数、code12/claims冷却和终态仅作兜底；单share配置limit=1。不要复用24的账本给76；不要把任务普通领奖`recvTaskPrize`、折纸生成概率奖或隐私/广告token当自动可调用。
- 不改运行中worker/设置来启用；需另行授权新进程或隔离测试运行，先登记方案/测试。若未来实现需改业务，应另立任务、先红测再最小实现（本轮不做）。

### 6.3 受控实机验证预算

- **本轮实机/请求预算：0。** 不新增登录、不探测、不触发视频、不改设置。
- 未来若另获授权且只读先决条件全满足：每次只开一个候选、只对一个测试号；**每个候选每个本地日至多1次真实 `gs.usr.share` 请求**（配置limit=1）；不重试、不连发、不跨日自动续领、不批量。一次试探失败即停；任何参数/资格未知即0请求。
- 到账核验：请求前/后只读记录对应资源差值——24看折纸(1312)+1与水滴(7)+10；76看粉色折纸(1752)+1与水滴+10；同时看share记录用量/是否发奖提示。只有实际资源变化+账本一致才称到账；`ok:true`/返回键存在本身不算。若预算用完或无到账证据：关闭设置，保持fail-closed，不追加试探。
- 回滚：关设置即可停止新请求；不作生产默认启用，不改终态持久格式，不写历史账本迁移。

## 7. 证据索引与未做

- 配置：`runtime/game-data/versions/f950a/g-data.f950a.text`（active指针见`runtime/status/game-release-active.json`、`game-data-active.json`）；解码得到 `c_share[24]/[76]`、`c_open`、`c_actPaper`、`c_actPaperBack26`、`c_item`。
- 客户端：active `runtime/tmp/official-541.0.24/extract/tar/game.js` 的 `PPaperTaskDlg`/`PPaperTaskCell`、`PActGuoqing26RecallPaperTaskCell`/`Dialog`、`logic_paperTask`。只读摘录，未执行游戏代码。
- 状态/日志：授权测试号当前`garden-status.json`摘要与当前/保留测试日志关键词计数（身份只短hash）。未读取其它号原始身份或状态内容，未修改任何文件除本评估；未发网络、未登录、未实机、未写业务代码。
- 已知边界：`docs/specs/2026-12-29-daily-inspection/report.md:43,68`也记录24静态线索、当前完整在期清单不可得；本评估在此事实基础上增补76亲缘项、真实batchId前置及实时主线520001未达680001。
