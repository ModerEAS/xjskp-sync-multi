# 资源增长自动迭代日志

本文件记录目标 `goal-c129e6fb-793b-4421-982c-f2981c4e6824` 的实际轮次结果、每次实机请求与资产变化、未验证缺口。脱敏：账号只用测试号/主号。

## 2026-12-24 02:03 第一轮：测试号珍珠雇佣实机

- 对应任务：`pearl-hire-live`、`task-140`；隔离门提交 `1630930`；实机结果记录 `f9b15f4`。
- 请求预算硬上限 12、最小间隔 3000ms、每轮最多 1 次雇佣；实际 8 次请求全部成功：lazySync×3、usrLand.refresh×1、pearl.recvDailyFree×1、pearl.getRecommendList×1、pearl.getHireStateByUids×1、pearlPlace.hire×1；最短实际间隔 3005ms，无其它业务请求、无重试。
- 每日免费 +2 雇佣书、雇佣 -1 雇佣书：雇佣书 82→84→83；坑位1 从 idle→working、freePlaceIds 由 [1] 变空；laborEndTime 2026-12-24 04:03:10。
- 珍珠 7000→7500 的 +500 在本轮动作前已存在（同步得到），本轮 pearlActionCount=2、pearlReceivedCount=0、net.pearl=0；**不能计作本轮收益**。
- 两账号重启前后均 stopped、活动任务0；测试号仅 pearlHireItemReserveCount 从100改为5（revision17→18、settingsEpoch 未变），主号 profile/status 不变（revision13、保留100）。控制台恢复为仅有 AUTO_HANDLE_MATERIAL_SHOP=0，移除 AUTO_ONLY 和测试队列参数。
- 未验证：采集领取。必须等 04:03:10 后另做一次 recvOneKey（预算≤10、最多1次、失败不重试）；manyNum=100 不是已到账收益。

## 同期只读结论

- 资源总表 `resource-atlas.md`：68 个来源条目 + 9 条边界；成长之路 57 条行为任务为新增缺口，配置合计元宝140/水60/金币25000，但无账本、更像活动期累计一次，不能算每日收益。
- 资产审计 `asset-level-audit.md`：自动升级当前是无需求、无留存闸门的最大持续失血点；材料自动购买也需预算/需求边界（现仅靠启动环境临时关）。
- 成长之路侦察 `roadgrow-recon.md`：最新快照无结构化账本；历史日志仅证4次等级节点成功，宝箱暂无成功；下一步先只读登录回包取账本，若没有且 progress[1000]≥1 才考虑至多1次 gs.roadGrow.recv {id:10000001} 探测（另立实现，未实机）。

## 下一顺序（按确定收益与风险）

1. 04:03:10 后立即做珍珠第二轮 recv（等待期间不发请求）。
2. 评估花架自动选艺与成长之路/邮件账本的最小隔离验证，先只读账本。
3. 为自动升级增加需求+突破点+留存闸门，避免空升级消耗资产；改动前补对应实机对照。
4. 每次实机结束记录请求预算、`net.*`、未验证项并恢复两账号 stopped。

## 2026-12-24 06:10 第三轮 recv-only 实测（task-145）

- 04:06 第二轮 recv 后同轮自动续了 1 次雇佣（违反当轮“只 recv”边界），已立即停；随后修复并提交 `46ae799`：新增 `AUTO_ONLY_PEARL_STAGE=recv-only`，单测覆盖领取后坑位可雇也不续雇。
- 06:10 第三轮：请求 4/上限 8，`minIntervalMs=3000`，iface 仅 `gs.usr.lazySync`×2、`gs.usrLand.refresh`×1、`gs.pearlPlace.recvOneKey`×1；`pearlHireCount=0`、`pearlReceivedCount=240`，无 hire/recommend/hireState/dailyFree。
- 珍珠 7900→8180（+280）、雇佣书 80→80、空闲坑位 0→1，状态更新时间 06:10:20；`summary.autoOnly=pearl`、cycleErrorCount=0。+280 与 receivedCount=240 **不一致，待查，不把差额当收益**。
- 控制台已恢复仅带 `AUTO_HANDLE_MATERIAL_SHOP=0`，两账号 stopped、活动任务 0；设置未变（测试号 revision18/保留5，主号13/100）。
- 事故与隐私：第二轮越界已修；live-preflight 在解析日志时曾把一名他人的玩家标识回显到其工具结果，未写入文档/文件；roadgrow-recon 也曾回显两个运行文件名。均为已发生的工具回显，不重复其值；后续只输出计数。

## 2026-12-24 06:48 珍珠余额对账与双计修复（task-146/147/148）

- 06:10 的 +280 是本地快照跨越：实际持久化轮次为 7700→8180（+480）；`pearlReceivedCount=240` 只是领取前预测，不是回包实收。
- 发现并修复 `mergeUsrTot` 将 `oi.bd` 绝对值与同物品 `oi.bi` 展示增量重复计入：提交 `f66b976`，新增 6 条测试。
- 06:47 启动同步（3/4 条请求：lazySync×2、usrLand.refresh×1，无领取/雇佣）：本地虚高 8180→服务器权威值 **7940**，正好冲回多计的 240；`lastRound.start=end=7940, net=0`。本轮预测 240 现可确认，之前 200 也同理；仍不把未核实字段当收入。
- 两账号 restored stopped，设置未变；控制台恢复仅带 `AUTO_HANDLE_MATERIAL_SHOP=0`。
- 隐私事故：live-preflight 本轮调试打印停轮响应前缀时回显过一次完整账号 profileId（未写入文件/文档/Git，未再复述）；后续实机助手须使用只打印白名单计数的脚本，禁止打印原始响应。

## 2026-12-24 07:55 花架自动选艺 G0–G3 受控实机通过

- G0 默认关：启动同步 3/4，花架业务 0、资源/库存未变；G1 制作：4/5 条（同步3 + makeFlowerArt×1），300206 库存 0→24，三种花材各 −24（23005/23006/23007 为465/460/446），无上架/分享；G2 上架：4/5 条（同步3 + sellOneKey×1），两花架各12件；G3 收取：5/6 条（同步3 + recvSellMoney×2），金币 2869→6733（+3864），两架空。
- G1/G2 仅临时打开测试号 `flowerRackAutoSelectTargetArt`；每段结束即恢复 false，targetId 保持 null；主号 rev13 全未变；每段控制台恢复仅 `AUTO_HANDLE_MATERIAL_SHOP=0`，两账号 stopped。
- 请求最小间隔 3001–3015ms，所有段 cycleErrorCount=0、无超预算/非预期 iface。收益已实到账 +3864（未计花材机会成本）。
- 实机隐私：G1 回报时曾有一处工具报错带出含掩码 usrId 的日志片段，未写入文档/Git、未复述值；后续只读白名单计数、不解析原始日志行。
- 下一步：花架配方可持续性/是否启用默认关的自动选艺需按库存再测（当前300206已0，库存仍足做下一轮? 等新快照），再和其他来源比净收益；花架已证明可正常赚金币。

## 2026-12-24 08:55 花架 R2 第二轮受控实机重复成功

- R2 G1 制作：4/5 请求，300206 库存 0→24，花材 23005/23006/23007 由 465/460/446 → 441/436/422；G2 上架：4/5 请求，两花架各12件；G3 到期（08:52:31）收取：5/6 请求，`gs.flowerRack.recvSellMoney`×2，金币 6733→10597（+3864）。
- 全程最小间隔 3000–3014ms，cycleErrorCount=0，无其它业务 iface/分享/超限；每段结束开关恢复 false，主号 rev13 未变，基础控制台仅带 `AUTO_HANDLE_MATERIAL_SHOP=0`，两账号 stopped。
- 花材余量 441/436/422，按经济性核算还可做 17 轮完整 24 件；是否常驻仍需一周实际净入库证据。
- 本段无原始响应/日志行回显。

## 2026-12-24 09:57 花架第3轮 R3 收款成功

- R3 G1 制作 4/5、G2 上架 4/5、G3 到期收取 5/6；队列 iface 与预算同前（G3 为同步3 + recvSellMoney×2），最短间隔 3001ms 以上。金币 10597→14461（+3864），花材余417/412/398；两格空、300206库存0。
- G3 重启后旧匿名 profile 句柄 `/once` 返回 HTTP500（未启动 worker、无游戏请求），使用重启后当前句柄完成唯一有效 once；不计重试。
- 自动选艺设置每段后恢复 false，主号 rev13 未变，基础控制台仅带 `AUTO_HANDLE_MATERIAL_SHOP=0`，两账号 stopped。
- 累计 3 轮实到账金币 11592（2869→14461），未扣花材机会成本；余料仍够 16 轮半（以23007的398计16轮完整24件）。

## 2026-12-24 10:06 成长之路单次隔离探针成功（task-161）

- 仅测试号一次 `once`：登录拿到 `roadGrow.progress[1000]=24`、账本存在（14 key）、目标未领；满足门槛后只发 1 次 `gs.roadGrow.recv {id:10000001}`，无 `lazySync`/土地刷新/其它业务请求。
- 状态文件 `runtime/system/roadgrow-gate/` 唯一一条 phase=confirmed；回包后 recvMap 15 key、10000001 已领。配置预期为元宝×10、成长积分×3，**尚未做后续同步核实，暂记预期到账**。
- 观察缺口：隔离门未写状态文档/队列计数，金币、元宝、积分前后值没有读回；需下一次最小同步核实。
- 隐私：子代理在检查 desiredRuns 键时把 settingsEpoch 原值打进工具回显（非白名单，未写入文件/文档）；已要求后续只用白名单计数并停止该类输出。

## 2026-12-24 11:15 成长之路账本、25分VIP宝箱实机确认

- roadgrow 单次探针（task-161）登录一次 + `gs.roadGrow.recv {id:10000001}` 一次，phase=confirmed；登录回包含完整 `progress`（23桶）与 `recvMap`（15条），10000001 达标未领。清扫前金币/元宝/积分后值未在探针中落盘，不能当收益。
- `AUTO_ONLY=roadgrow-scan`（task-163）只登录1次、零业务：score=34、gradeRecord=[0]、达到阈值未领候选20个（合计44分）、vipCard threshold25 alreadyClaimed=false reachableNow=true。
- `AUTO_ONLY=roadgrow-box`（task-165）只登录1次 + `gs.roadGrow.recvBox {idx:1}` 1次：phase=confirmed，回包 gradeRecord 含1，rewardItemId=1008×1；已确定领取25分档1天VIP卡。背包卡数尚未在同步后直接观测，记为待确认；不得重复领。
- 卡片暂不使用：按 VIP 月度花排期最后已知（12-09 转储）21700 粉桃虎刺梅至 2026-12-26 00:00，下一款未知。建议 12/25 20:00–23:00 用卡，先买当期、30日0点后新花刷新再买第二款；需此之前核实卡已入包、12/26真实新花和价格（每款168元宝）。当前余额1397元宝；两花共336元宝，是否花要按图鉴/资产价值决定。
- 结束均恢复基础控制台仅 `AUTO_HANDLE_MATERIAL_SHOP=0`，两号 stopped；主号未动。

## 2026-12-24 12:56 成长之路20个免费候选全部领取，score=78，60分VIP卡待窗口

- 先用 `AUTO_ONLY=roadgrow-claim` 分批每次1个领取20个白名单免费候选（含 10000002 起），20/20 confirmed；随后 `roadgrow-scan` 只登录：score 34→78（+44）、gradeRecord=[0,1]、candidateCount=0、recvMap claimed35/unclaimed0。
- 60分档 threshold=60、奖励1008×1、gradeRecord不含2：条件已满足，但**不提前领**。25分VIP宝箱经验显示领取后VIP立即生效（bag=0、vipActive=true、无自动化 use/gift 尝试）；若现在领60分卡，12/25晚就过期。
- 60分宝箱门已实现提交 `df070cf`，默认关；12/25 20:00 以后才用 `AUTO_ONLY=roadgrow-box60` 实机领取，观察是否自动激活（若入包再按既有VIP用卡门确认）。
- 12/25 20:00–23:00 目标窗口：领卡使VIP生效→确认monthFlower/价格→买当期粉桃虎刺梅(最后已知21700,168元宝)→12/26 00:00后刷新新花→买第二款(价格待核实)；若自动每日礼包跨日会自动到账，未确认前不计。当前元宝1435。
- 所有 claim 均走登录+1次免费recv，无失败/未知；每次结束基础控制台、两号stopped，主号没动。

## 2026-12-24 13:49 当期月度VIP花已购买（21700×1）

- 因25分卡已提前生效且12/25上午到期，改为现在用当前VIP先买当期、把60分卡留给12/26零点后的新花。先 month-flower-scan：onSale、flowerId21700、buyCount0、168元宝、到期2026-12-26 00:00、VIP active、元宝1475；条件全过。
- 一次 `AUTO_ONLY=month-flower-buy`（MONTH_FLOWER_EXPECTED_ID=21700、MAX_PRICE=168）：1次 gs.monthFlower.buy{}，回包买量0→1 confirmed；买后只读scan确认元宝1475→1307（−168），buyCount=1，背包种子计数0不变（以buyCount为准）。
- 60分VIP卡未领（gradeRecord不含2、score78），留12/25 20:00后用 roadgrow-box60 激活；12/26 00:00后须重新 scan 新花ID/价格/VIP，再决定买第二款。
- 每次结束基础控制台仅 AUTO_HANDLE_MATERIAL_SHOP=0，两账号 stopped；主号、设置未变；无原始响应/日志行输出。

## 2026-12-24 晚—12-25 花架 R4–R19 实机迭代及修复纪要

- **R4–R14（交接记录）**：每轮固定流程为制作 300206×24（同步 3 + `makeFlowerArt`×1，预算 5、实际 4 条）→ 两格各上架 12 件（同步 3 + `sellOneKey`×1，预算 5、实际 4 条）→ 48 分钟到期后两格收取（同步 3 + `recvSellMoney`×2，预算 6、实际 5 条），每轮实到账金币 +3864。该段在本次接手前已完成（来自交接记录，非本轮逐条亲测）。
- **R14 末基线**：花材 153/148/134、金币 65965；金币含成长之路等额外 +9000，非全部来自花架。截至 R14，花架累计 14 轮实到账 54096（3864×14）。
- **R15–R18**：按同一隔离门逐段执行，均成功，每轮金币 +3864；R15 / R16 / R17 / R18 末金币依次 69829 / 73693 / 77557 / 81421，花材依次 129/124/110、105/100/86、81/76/62、57/52/38。每段后恢复 `auto=false`、基础控制台两个 `HANDLE=0`、两账号 stopped；主号未动。
- **异常与安全拒绝**：R18 G2 首次（约 03:09）与 R19 G1 首次（约 04:19），自动选艺推荐目标变为 300205（显示净收益 1839/小时，高于 300206 的 1813/小时），而库存/制作目标为 300206；隔离门安全拒绝，两次均 `exitCode 1` / runtime、业务请求 0（只同步 3 条），测试号开关与基础控制台恢复。R18 G2 首次初始 HTTP 200，但 worker `exit 1`。
- **修复 `99debe0`**：`validateFixedTarget` 的 `targetArtSource` 允许 `auto` 或 `profile`；仍强制 `enabled=true`、`artId=300206`、`vaseId=3002`、花材顺序及其余检查不变。未改自动推荐算法、默认值或账号设置。验证：隔离门 16/16、其余花架回归 58/58，共 74 条通过；`check-all` 715 个文件 / 0 致命。
- **受控重试**：采用官方原子设置临时显式 pin `flowerRackTargetArtId=300206` + `autoSelect=false`（`profile` 来源）。R18 G2 于 03:28:37 重试成功（4/5 条）；R19 G1 于 04:21:41 成功（4/5 条）；R19 G2 于 04:23:20 成功（4/5 条）。每次成功后立即恢复 `target=null`、`auto=false`、基础控制台两个 `HANDLE=0`、两账号 stopped；主号未改，未自动 push。
- **R19 完成**：G1 后花材 33/28/14、300206 库存 24、金币 81421；G2 上架后库存 0、两格 `selling 2`，05:11:21 到期。G3 于 05:13:34 收取成功（同步 3 + `recvSellMoney`×2，5/6 条），金币 **81421→85285（+3864）**，花材 33/28/14、其余资产未变；两格空闲、库存 0。19 轮花架累计实到账 **+73416 金币**（3864×19）；余料不足再做完整 24 件轮，不盲目改配方/买料。
- **全量回归（修复后）**：310 个测试文件（排除巨型集成测试）、2612 tests / 2587 pass / 25 fail / 0 cancelled。与旧基线相比 +3 tests/+3 pass、失败名集合 25 条完全一致（0 条新增失败）。
- **VIP 与后续窗口**：12/25 20:00 前不领 60 分 VIP 宝箱、不启用/不使用 VIP 卡；20:00 后按既有计划执行；12/26 00:00 后先 `scan` 新花。

## 2026-12-25 06:29–06:40 福利宝箱新隔离门实机：8/8 箱领完

- 只读盘点将福利宝箱列为首选（账本 8 箱已攒满、零成本、既有普通实现默认开但无隔离入口）。实现提交 `0a45c2a`：`AUTO_ONLY=benefit-box`，仅 once(auto-loop,MAX_CYCLES=1)，显式队列 min>=3000、max 只能5或6；每次最多1次 `gs.benefitBox.draw {}`，成功才配对1次 `gs.usr.lazySync`；两阶段状态 `runtime/system/benefit-box-gate`；缺失账本字段不得当0确认，任何非 confirmed 阻断。未改奖励/默认值/普通线。
- lead 审核修正并复跑：聚焦 33/33；check-all 717 文件/类型致命0；全量 **2630 tests / 2606 pass / 24 fail / 0 cancelled**，比接入前 +18 tests 全通过，24 失败均为既有红（另1条既有偶发本次通过），无新增失败（见 `benefit-box-gate-progress.md` §11）。
- 实机：测试号每箱独立一次，新进程加载 `0a45c2a`、显式安全 env（基础两个 HANDLE=0 + AUTO_ONLY=benefit-box、ACTION=auto-loop、MAX_CYCLES=1、AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000、AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=5），未改设置、无重试。8 次全部 exitCode0/completed，每次队列 5/5 仅启动同步3+draw1+配对sync1，间隔均≥3000ms；gate attempts 逐次增到8、全部 confirmed，availableCount/drawCnt 8→0，最后 canReceive=false。
- 逐箱可见收益：第1箱元宝+2；第2箱水滴+9；第3箱元宝+3；第4箱可比字段全0；第5箱金币+284；第6箱可比字段全0；第7箱金币+380；第8箱元宝+3。合计可见净增：金币 85285→85949（+664）、元宝 1307→1315（+8）、水滴 629→638（+9）；珍珠7940、花坊币609、丝缎50、建材0、雇佣书80不变。第4/6箱名额已消耗且confirmed、可见字段无变化，未归为现金收益，不估算未知物品。
- 每箱后基础控制台恢复（仅两个 HANDLE=0）、两号 stopped、主号未动；结束时账本0可领，今日宝箱停止，不重复空跑。未 push。

## 2026-12-25 07:07 花艺三线只读扫描：账本可读但当前 0 档可领

- 侦察候选 E1 花艺三线达档配置上限大（三线元宝合计 7110）但当前账号可领数未知，先只实现只读模式 `AUTO_ONLY=collection-scan`（提交 `f644dd4`）：仅登录读取回包 `collectRwdTot.rwdMap`，不发同步/业务/recv、不写状态、不改普通领取/默认值；白名单输出各线账本与可领档。新测 16/16、check-all 720 文件/0 致命。全量回归 **2646 tests / 2621 pass / 25 fail / 0 cancelled**：较上次 +16 tests 全通过，25 条失败名与原始基线集合完全相同，无新增失败。
- 实机一次：登录 1、只读同步 0、业务 0、recv 0、exitCode0；source `collectRwdTot.rwdMap`，数字键 [11,12,13]，14/15/16 未出现，三线 known 全 true、`totalEligiblePendingCount=0`。type11 lvl1/exp8/recvIds1/可领0/下档10；type12 lvl3/exp3/recvIds3/可领0/下档4；type13 lvl0/exp4/recvIds0/可领0/下档10。资源/状态未变，基础控制台/两号 stopped 恢复，主号未动。
- 结论：有账本不等于有收益，当前不发任何领取请求、不立领取门；E1 等经验到档后再只读复扫，不能把 7110 当已到账。未 push。

## 2026-12-25 07:47–09:08 单架余料与每日任务首验

- **花架单架 1×12 实机完成（提交 71f2291）**：只读核客户端 `_fillSellData/_tap_btn_sellOne` 后，最小扩展原隔离门支持显式组合 `FLOWER_RACK_TARGET_GROUPS=1 + FLOWER_RACK_REQUIRED_ART_COUNT=12`；仍固定 300206/配方/花瓶/安全队列，旧2×24路径不变，混合阈值拒绝。聚焦花架84/84、check-all720/0致命；全量2656/2632pass/24红均既有（偶发通过），无新增。
- R20 G1 make：`gs.flowerArt.makeFlowerArt` 仅1次、同步3、间隔≥3000ms；库存0→12、花材33/28/14→21/16/2、金币85949不变。G2 sell：仅1次 `gs.flowerRack.sellOneKey`，实际载荷单格 `{1:[300206,12]}` 被服务端接受；rack1 selling、rack2空，库存0。到期08:37:28，G3于08:39:43收1次 `recvSellMoney{rackId:1}`，**金币85949→87881（+1932）**，余料21/16/2未动。每段后pin恢复target=null/auto=false、基础控制台两HANDLE=0、两号stopped/主号未动。余料已不足再做完整12件组，停止花架，不买料。
- **每日任务门（提交 dc0ddfd + 修复 783e8b1）**：先按TDD加入 `AUTO_ONLY=daily-task` 单条受控门，只发至多1次 `gs.taskDly.recv{id}`、配对sync、两阶段状态、非confirmed阻断。首验实际领取30150001成功：**金币87881→93065（+5184）、经验21637→28117（+6480）、今日任务分0→15、已领1/待领0**，仅1次recv，无宝箱/其它业务。实测远高于配置预估+40金币/+50经验，按服务端/角色实值记账，不据此推算别项。
- 首验暴露预算缺陷：经验保护在recv路径重入额外1次lazySync占去第5格，门内配对sync成为第6次被 `REQUEST_QUEUE_BUDGET_EXCEEDED` 拒绝，attempt落 verification-unknown；实际已领到账。lead只读核实后依据已领账本对账该唯一attempt为confirmed（未观察字段不补数，原文件备份runtime/tmp），不重发。
- 修复：MAX_PER_CYCLE 只能显式6、预检剩余≥3。聚焦34/34、check-all722/0致命；修复后全量2670/2645pass/25红与原始基线失败名集合一致无新增。修复后复验：已无待领任务时MAX=6一次once仅3条启动同步、0 recv、0业务，账本/资源/exp不变、attempt次数和confirmed状态不重复；MAX6下全新领取的自动确认链仍待下一次达标任务实测。
- 日常门首验异常由实机代理只读轨迹定位；基础控制台/两号 stopped/主号未动，未 push。

## 2026-12-25 20:12–21:48 60分VIP卡、VIP礼包/签到只读核查

- **60分VIP宝箱**：20:12一次 `AUTO_ONLY=roadgrow-box60` 唯一逻辑动作 `gs.roadGrow.recvBox{idx:2}`，独立 `.box60.json phase=confirmed/targetClaimed=true`；门不写完整status。20:18 `month-flower-scan` 只读登录确认 `vipActive=true`、元宝1315→1333(+18)，当前月花仍21700/buyCount1，窗至12/26 00:00。未重复购买。
- **VIP每日礼包**：只读侦察最新旧快照 giftClaimedToday=false 但他处可能已自动领。紧急实现提交 `34c342a` 的 `AUTO_ONLY=vip-gift`（门默认不可用，须AUTO_VIP_TIMING=1+once+显式队列；只允许 `gs.rchgCard.recv{type:1}`，绝不用卡）。21:43实机登录后真实账本已 `giftClaimedToday=true`，门安全 skipped/requestAttempted=false；请求队列3/6仅启动同步，0业务、无vip-timing状态。最新资源元宝1333、水648/130，较10:39旧快照分别+18/+10，与日礼包[18元宝,10水]吻合，说明登录前已入账；**不冒充本次隔离门领取**。正向未领→1次recv待未来无礼包日实测。门6测、相关共23绿。
- **签到只读扫描**：next-free-recon指出12/23后无签到记录、默认开关true，先实现只读 `AUTO_ONLY=sign-scan`（提交 `b0999fe`）：仅登录1、0同步/0业务/不写状态，复用sign-state账本；74相关测试绿、check-all727/0致命。21:48实机确认 `known=true/signedToday=false/doneCount=8/signDay=9/totalSignDays=8/dailySignPending=true/pendingActionCount=1`。**更正当日误记**：21:48距零点约2小时12分而非9分钟，仍可且应在零点前领取；不存在“仅剩9分钟而来不及”的客观阻塞。
- 每次实机后基础控制台仅两个 HANDLE=0、两号Stopped、主号未动。VIP/签到只读与实机均未见可支配新到账的未记项；不 push。

## 2026-12-25 20:12–20:20 60分VIP卡窗口内领取并确认生效

- 20:12 测试号唯一一次 `AUTO_ONLY=roadgrow-box60` + `ACTION=auto-loop` + `MAX_CYCLES=1`（基础控制台两个 `HANDLE=0`）：HTTP200/exit0/约5.9s，仅发现1个逻辑动作 `gs.roadGrow.recvBox {idx:2}`，独立 `.box60.json` 从新建到 `confirmed`，目标未领→`targetClaimed=true` 且回包 `responseTargetClaimed=true/responseGradeRecordKnown=true`；无重试、未发额外同步。
- 20:18 只读 `AUTO_ONLY=month-flower-scan` 一次登录、零业务：新登录回包 `vipKnown=true/vipActive=true`，**元宝1315→1333（+18）**，说明60分卡自动生效（不是等入包）；只读扫描只报元宝，水/金币/经验等无 after 字段不估算、不再发探测。月花仍为21700/buyCount1/168元宝，窗口至12/26 00:00，已买不再买。
- 操作后基础控制台仅两个 `HANDLE=0`、两号 stopped、主号未动、HEAD `b4ff02b`/git干净，未 push。下一步12/26 00:00后先只读扫描新 flowerId/价格/元宝/VIP，再单次买1株；并复验新一天每日任务/珍珠免费的正向自动确认链路。

## 2026-12-25 10:10–10:39 珍珠每日免费隔离门首验与确认修复

- 只读侦察的下一确定收益：测试号 canRecvDailyFree=true、每日免费奖励配置[1003,2]、雇佣书80；现有 AUTO_ONLY=pearl recv-only不含daily free，完整线会顺带其它操作，不能开普通轮。新增独立 `AUTO_ONLY=pearl-daily-free`（提交2c3681f），只允许一次 `gs.pearl.recvDailyFree {}` + 配对lazySync，两阶段状态/失败阻断/显式队列min>=3000,max∈{7,8}留4名额；旧pearl与默认未改。聚焦14条（修后）、相关旧回归总36绿；全量无新增红。
- 实机首验10:10: 一次once队列 **5/7**：启动同步3 + recvDailyFree1 + 配对lazySync1；无其它业务。**雇佣书80→82（+2）**、canRecvDailyFree true→false、日期更新为今日10:10:48；其它资源/等级经验未变，未重试。旧确认逻辑误用局部raw增量payload，导致gate记 verification-unknown/confirmed=false、字段null；实际已到账。lead据实证把唯一状态attempt对账confirmed（关键后置值：今日已领true、奖励82/delta2、日期；备份runtime/tmp），对账后reader ok，不重发。
- 修复提交 **86e8140**：确认改用 `refreshLazySync.returnDetails.syncValue` 完整合并快照并加增量形态回归；默认输出白名单审计摘要。全量 **2684 tests / 2660 pass / 24 fail / 0 cancelled**，与原始失败名比较只少1条已知偶发、无新增；check-all724文件/0致命。
- 修复后复验10:39：已领状态一次once仅队列3/7启动同步、recvDailyFree **0次**、0业务，attempts仍1/confirmed未增、资源/账本/经验未变；基础控制台两个HANDLE=0、两号stopped、主号未动、git干净。修复版对全新可领自然日的正向自动confirmed尚待下次复验，未把它虚报为已全链路通过；未push。

## 2026-12-25 22:09–22:26 签到单次隔离门自动确认首验成功；VIP时点事故复盘

- 提交 `181ea86 feat(sign): add isolated daily sign-in claim gate`。lead 独立重跑新门+相邻 **96/96 pass**，check-all 语法730文件/类型致命0 exit0，typecheck exit0；工作树干净后才实机（文档本轮验收另记）。
- 22:16 测试号一次 `AUTO_ONLY=sign-claim`+once+min3000/max7（基础env两个HANDLE=0）：退出0。请求序列仅启动同步3 + **gs.sign.sign {patchDay:null} 1**，配对sync 0、补签/累计档/其它奖励0。门独立状态 attempts=1、confirmed、error=null；signedToday false→true、doneCount 8→9、signDay 9→10、totalSignDays 8→9、patchCount0；随后sign-scan只读复核 signedToday=true、dailySignPending=false、pendingActionCount0、grade可领仍0。
- 资源口径：签到前后的金币等完整资源未由门返回，追加只读扫描仅保留签到白名单/水，不把配置候选金额当实收；水仍648/130、元宝1333未测得变化，待常规快照补读金币。未重试、未push；收尾基础env两号stopped。同时确认21:48误记“距零点9分钟”错误，实际约2h12，仍可领取，已更正。
- **事故复盘**见 `vip-timing-incident-and-fix-plan.md`：根因是12/24提前领25分VIP宝箱当场激活、而非月花缺手动开关；操作把资格当正确时点、出错后改计划合理化、又错误提出默认关闭。用户明确不接受因噎废食，后续实现应自动计算安全时点并按时完成VIP领取+两款月花购买，手动仅额外选项。当前第二张VIP已生效，不重复领，零点后只对新款按真实账本核实后买一次。

## 2026-12-25 22:27–23:00 安全普通轮首验暴露VIP经验预估缺陷；两项修复提交

- 安全env：`AUTO_HANDLE_MATERIAL_SHOP=0`、`AUTO_HANDLE_FLOWER_UPGRADE=guard`、`FLOWER_UPGRADE_GUARD_WHITELIST=23002`（默认留底等），无旧legacy。22:27测试号一次普通轮17.8s后 exit43/experience-guard：此前只有辅助请求/拒单/制花/完成1张顾客订单；`gs.usrLand.harvest` 被经验保护在发送前拦下，`upgrade` 0请求、guard账本不存在，无升级或扣款。收花/补种未执行，因此尚不能称常规流程正常。
- 实测暴露的缺陷不是保护误报：顾客订单基础经验113、贵族/VIP加成0.25，旧预估113，实际到账141=round(113×1.25)。修复提交 `4b07e2f`：`estimateCustomerOrder` 乘入(1+nobleAdd)；lead重跑全部经验结算4文件38/38通过、typecheck0/checkall732文件通过。另16个相邻experience文件126/130通过，4条红位于未改且不调用该函数的既有测试（待全量基线复核，不冒称无红）。
- 跨签到+失败轮的持久快照：gold93065→108065(+15000，与第9档配置金币吻合但未在签到刚后抓独立余额，不直接归因为签到实收)、元宝1333、水648不变、经验28117→28258(+141=round(113×1.25))，等级15；花库存、精华、28成熟地、订单计数未变。guard停止后未重试，两号stopped；待修复后再次普通轮。
- 提交 `985d788`：成长之路奖励1008立即生效VIP的领取硬门：仅当前月花endTime前4h至30min且vip未激活、真实字段完整时允许；提前/已激活/未知零请求 waiting-safe-window，非永久禁领。lead重跑VIP时点/成长之路/契约/打包90/90通过，check-all732/exit0、typecheck0；**未实机**，当前VIP已激活不会重领。
- 订单高阶花需求记录在 `flower-order-demand-ledger.md`：当前普通居民单唯一缺口23008 L2×6，库存0/精华0；17花因精华不足无一可升。旧升级守卫不认订单需求，须先累计精华并基于证据扩展，不用升级其它花冒充补缺。

## 2026-12-25 23:02–23:12 修复后安全普通轮成功：收获动作计数56、补种28块、测试号持续运行

- 在 HEAD `985d788`（含 `4b07e2f` 经验修复）重启安全env控制器，仅测试号普通轮 **once 成功**：HTTP200、38.76s、worker exit0/reason=completed/step=cycleSummary/cycle1、cycleErrorCount0；经验guard blocked=false/breached=false/settlementUncertain=false，未升级扣款、legacy0。
- 实际收花/补种发生：**28块成熟→28块生长**，plant28、water28。`harvestMature`三批 requestedCount/harvestedCount=28/28、16/16、12/12，合计**56次/56**，56条经验审计+770；土地只有28块，所以56不是56株或56块地，具体计数口径待追，不把它报成28株也不报成56株。此前“收28朵”的口头/中间记录作废，以三批审计计数为准。花库存变化：23001 577→576、23002 533→585、23003 446→442、23004 467→454、23005 21→42、23006 16→38、23007 2→6，23011/23012不变。普通订单ready4→0、completed0→4、submitted4/failed0。
- 整轮合并可比资源变化：**金币108065→111025（+2960）、元宝1333→1343（+10）、水滴648→721（+73）、珍珠7940→8440（+500）、花坊币609→610（+1）、雇佣书82→81（−1）**；丝缎50、建材0不变；双倍金币false→true；经验28258→29926（+1668，等级15）。精华22002 43→69（+26）、22006 69→73（+4），其余三项不变。均为本轮总变化，不将每项硬归因某个接口。
- 请求队列cycleSent239/total242（普通整轮模块多，不是此前隔离门的紧凑预算）；存在少量非致命游戏拒绝/冷却但无异常终止、经验每笔actual≤predicted合计+1668（harvest合计+770、finish4合计+898），guard blocked=false。后续仍需审计常规轮的请求/花费用量是否最优。
- **常驻后续健康观察**：单号start后实际进入loop，观察到23:09:01 cycle2/cycleSummary、23:10:27 cycle3、23:10:57 cycle4/23:11:27刷新、23:12:31 cycle5；status ok=true、step=loopStatusRefresh、guard blocked/breached/settlementUncertain均false、currentExp31699、moduleHealth.unhealthyCount0。观察窗内cycleSummary6次、experienceUnexpectedSettlement0、cycleError0、guardActionSkip0、升级接口0。最新会话快照（非本轮独立前后对账）：金币111913、元宝1349、水749、珍珠8945、花坊币610、雇佣书81、等级15经验31699；说明持续自动流程仍在产生资产变化。存在非致命游戏拒单/邮件/分享冷却，无异常退出；232条经验审计vs队列239条差额未逐条归因。
- **持续运行已实际启用**：单号 start 成功，仅测试号 desired=running、worker mode=loop、startupState=ready、readyStep=automationReady；主号desired=stopped、无active。控制器PID21164保持安全env（材料商店0、升级guard+白名单23002），未恢复为停止。此前“普通流程一直没跑”的缺口现已有真实收获/补种证据，不以代码存在冒充。
- 注意：签到金币+15000仍只是较早108065相对93065的差值，缺签到后独立余额，不能完全归因；本轮108065→111025的+2960为紧邻普通轮前后快照，可单独对账。

## 2026-12-25 23:16–23:38 常驻仍在增长；月花自动购买基础与请求审计落地

- 常驻无干预继续运行：23:18快照cycle14、23:22 cycle19、23:30 cycle28、23:36 cycle36均健康(unhealthy0、经验guard blocked/breached false)，最新经验34888→接近升级线，金币112501等继续变化；快照mtime秒级新鲜。未发生异常终止，未重启常驻。
- 提交 `d5bf3cf`（task-261）：月花自动购买阶段基础——纯规划`month-flower-auto-plan.mjs`、验证期显式`MONTH_FLOWER_AUTO_ENABLED=1`包装、共享独立账本与购买锁、旧门兼容、打包、单测与方案文档；lead重跑66/66、checkall735文件/exit0、typecheck0致命。**明确未完成**：包装器仅在buy阶段调用旧购花门，`vip-activation-window`只是等待输出，没有自动领1008/激活，也没有到点重登调度；尚未接运行worker/未实机/不默认启用。不能把它说成全自动已解决。dryrun接线仅在runtime/tmp补丁待integrator。
- `cycle-efficiency-audit-2026-12-25.md`：24轮切片1017审计；fml.enter37次全部失败/0收益，已有`AUTO_HANDLE_FML_LAND=0`可停，安排下次安全重启（00:03月花任务恢复常驻时）加入；state刷新默认30s及队列无全局限流待评估，先前harvest/订单等有正经验保留，水轮/分享等未证实前不盲关。已更新00:03定时提醒要求恢复时追加此开关。
- 零点任务仍未执行；当前VIP生效、21700已购，等到00:03:30停worker→新登录只读新款→满足才买一次→恢复常驻。不许把本轮代码/自动购买基础当已完成全流程。
- **23:41:05 实测自动升级到16级**：常驻无干预从 L15/exp34888(23:30)→exp36148(23:38)→L16/exp6(23:41:05)，cycle43、healthy/unhealthy0、guard未拦未违约；金币112501、水697。证明普通循环在持续获得经验并跨级，等级提升后新开放资源/订单仍需下一轮只读盘点，不能把升级数字当最终收益。

## 2026-12-26 00:01–00:19 零点新款月花21713购买confirmed；停worker引发未决收花并经官方权威恢复

- 零点前常驻循环持续到cycle72仍healthy/L16 exp14101，金币122891、水672。00:02:55为月花切换发出停止时，一个gs.usrLand.harvest在途被中断，持久pending settlement=unknown；随后系统正确进入experience-guard-settlement-unresolved（breached=false），不是拍卖/新HEAD代码回归。**操作教训：运行中worker变更环境前须等当前动作/收尾边界或支持优雅停止，不能中途硬停。**
- 00:08:57只读扫描完成：新一期flowerId=21713、buyCount=0、VIP active、元宝1361、价格168（币种1）、唯一在售，旧21700未重买。00:11:30唯一一次month-flower-buy{} completed，attemptPhase=confirmed、confirmation=buyCount 0→1，账本两条confirmed（21700、21713）各预算1，无pending残留。未重试。
- 未决收花按官方流程恢复，未手改/删状态、未重发购买或收花：GET经验守卫取得pendingRequestId/stateRevision=3744；POST `/recover-settlement` {confirm:true,pendingRequestId,expectedStateRevision} 返回202 pending-authoritative；随后最终安全env仅启动测试号loop，权威土地刷新自动清invalid并清pending/recovery，stateRevision3787、breached=false。
- 恢复后实测00:19:10：statusMode=loop-refresh、cycle1、healthy/unhealthy0、guard blocked/breached/uncertain全false；L16 exp15035/43900，金币123391（相对122891+500）、元宝1216、水620、珍珠10060、花坊币614、雇佣书83。元宝买前实测1361，购买回包只含买前值且bagCountAfter=null，**无购后即时余额**；恢复后实测1216为净−145，其中唯一购买实扣168、同期普通自动奖励轧差+23，不把+23逐项硬归因，也不把未观测的1193当实读。持续运行保留，测试号desired running、主号stopped。
- 安全env现含AUTO_HANDLE_FML_LAND=0（审计发现24轮37次全失败且0成功，仅停无收益失败源；水轮/分享不动）。普通loop中观测到转型前的3条gs.roadGrow.recvBox=false需继续归因，不得据此声称领到任何新VIP。
- 已将`AUTO_HANDLE_FML_LAND=0`补入00:03:30定时指令的恢复env（此前23:37写入文档时定时文案尚未同步，现已在23:38更新任务清单实际写入，文档陈述成立）。

## 2026-12-26 00:30–00:54 自动VIP激活桥MVP、dryrun接线验收与新花培育路径

- **VIP激活桥MVP提交 `4dd0825`**：仅 `snapshotFresh=true`、共享月花账本健康、阶段 `vip-activation-window` 时，按25→60分选第一个经现有硬门/账本确为eligible的1008宝箱；复用roadgrow-box/box60原runner，持月花共享锁，只增 `vipActivation` 保留claims/autoPlan；同一windowEndMs一次尝试、失败/未知不重试、领取后只等待新登录确认vipActive再购买。lead重跑72/72，类型0。仍未加载到运行中worker、未实机。
- **dryrun接线提交 `36f514b`**：唯一授权integrator把两阶段补丁应用到 `inspect-garden-dryrun.mjs`（3745→3785，+40行：2 import + 登录完整快照后首次lazySync前同try内自动购买包装→激活桥调用及catch）。lead独立相关80/80通过、type-check exit0、check-all737/exit0；integrator相关262/262与直接import 104/104通过。运行中worker仍加载旧内存代码，且MONTH_FLOWER_AUTO_ENABLED未设置（关闭时零IO），未实机。完整跨零点/到点领VIP→重登fresh确认→购当期/新款仍需受控验证；不要中途硬停worker。
- **L16奖励与23008/23016需求已记**：21016是23016的未培育凭证不是可直接种的花材；23:46快照23016未培育lvl1/count0，自动补种只取lvl≥2，合法入口是 `gs.cultivate.cultivate{flowerId:23016}`；现有订单驱动培育需明确顾客需求且材料全，当前材料1411缺9、1423缺8且顾客单队列0，所以不启动、不买料、不绕过。普通6单仍缺23008×21；23016高阶需求已实证但暂无原料。
- 常驻运行更新：00:48:49 cycle41 healthy/unhealthy0、guard全false、L16 exp20447；金币123997、元宝1216、水572、珍珠10095、花坊币617。资源继续变化，目标仍active；阶段MVP不等于可投产全部完成。

## 2026-12-26 01:07–01:19 新接线受控实机：默认关零IO、启用后已购安全不动

- 旧worker于loopSleep窗口normal stop仅graceful216ms/exit0/无pending。新HEAD `4a04512` controller（未设MONTH_FLOWER_AUTO_ENABLED）：cycle1 01:08:02 healthy/guard三false；日志monthFlowerAuto=0/vipActivationBridge=0/step-failed=0；业务审计gs.monthFlower.buy=0、gs.roadGrow.recvBox=0；月花账本mtime/size/sha完全不变，无autoPlan/vipActivation，两箱账本不动。**默认关零IO实机通过。**
- 仅测试号加MONTH_FLOWER_AUTO_ENABLED=1重启：VIP active、21713已confirmed、两箱已领。首登01:11:20.898仅写autoPlan `{phase:'done',action:'none',target:null,confirmedCurrent:true,confirmedCount:2,buyCount:1,vipActive:true,yuanbao:1239}`；日志唯一monthFlowerAuto done/no-action，monthFlowerOnly=0、gs.monthFlower.buy=0、gs.roadGrow.recvBox=0，无vipActivation字段，账本claims仍21700/21713各confirmed且无pending，旧reader ok。观察至cycle5 healthy/guard三false，元宝1239未降（旧停前基线1232是期间+7）；符合已购不扣。
- **实机范围仅到此**：默认关零IO、启用后已购场景安全不动作；到点自动领VIP的正例、重登fresh vipActive后自动买当/新款、失败未知阻断及跨进程手动并发互斥均仍待实机，不能称完整自动上线。启用开关保留在仅测试号常驻进程，主号stopped。
- **再次操作教训**：验证后在loopSleep(cycle5,47s)开头的graceful stop235ms之后，stop响应前同秒已启动新harvest并落unknown，GET invalid=true/breached=false。再次经官方GET→recover-settlement(confirm:true,currentId/rev)→仅test start→权威refresh自动清invalid/pending，无手改、无重发buy/harvest。证明loopSleep日志不是无在途的保证；以后除必要且接受官方恢复，不再为取报告停worker。
- 最终01:18:54恢复后status cycle2 loopStatusRefresh healthy、guard三false、L16 exp37020；金币131348、元宝1247、水336、珍珠10152；desired test running/main stopped、active仅test。新登录再次只写autoPlan done/action none，buy/recvBox仍0；保持运行不再停。

## 2026-12-26 01:28–02:04 首次自动升级触发暴露空壳误确认；停止发前取消竞态同批修复

- 01:28:36普通常驻自动走到升级守卫：whitelist23002、当日首次，账本 attemptsToday1、goldSpentToday7200、pending{flowerId23002,lvl9,gldCost7200,elite22002,cost120,phaseconfirmed,error:null}。日志仅一次gs.cultivate.upgrade经验审计delta0及本地flowerUpgrade marked upgradedCount1；**没有服务器等级/扣费字段**。随后多个周期inventory23002仍lvl9；金币131348→124532、后续126714且22002测量137→45，与扣7200金/120精再加正常收入相符，支持实际已扣款/升级，但库存视图可能陈旧，未取得fresh登录前不计升级成功。期间账号从L16自然升到L17（01:57 exp2943）。
- **缺陷修复66e8f53**：守卫成功回包(无errMsg)不再直接confirmed；先读before等级/金币/精华，再恰1次只读refreshLazySync，合并回读以目标等级严格上升或实际金币/精华扣减达成本为证据；刷新失败/缺失/无变化→unknown、error=confirmation-inconclusive，占当日额度并阻断不重发；仅confirmed才标成功/返回新同步。lead重跑守卫22/22、type/check-all738通过。已记录`flower-upgrade-first-live-verification.md`；only-gate同类风险未改另列。新逻辑未实机，必须fresh登录核对本次结果。
- **停止竞态根因与修复c57c8eb**：根因不是worker仍在网络等待，而是gateway在发送前先置started=true；stop若发生在stop-guard最终检查前，请求未发却按已发未知落unknown。新协议标记让带stop-guard的WS仅在真正调用底层发送前才置started；发前取消清保护意图/不写in-flight，真已发后中断仍unknown绝不伪confirmed。改动gateway core/protocol/session-ws，新增5回归（发前、守卫间隙、既有stop、真发后、排队不重发）。lead独立跑网关/经验/停止相关11文件87/87绿；未实机/未重启当前worker，须下次受控验证。
- 当前常驻仍旧版本健康运行，不手改旧账本误确认，不中途停worker；等修复提交后再选安全方案fresh login定性。

## 2026-12-26 02:06–02:21 新HEAD实机权威确认23002升L10；停止竞态修复正常路程无unknown

- 在HEAD e799516（含守卫确认66e8f53、停止竞态c57c8eb、游戏数据541.0.24）上，仅测试号安全停止旧worker得到exit0/user-stopped、stopPhases仅graceful178ms、停后guard invalidfalse/breachedfalse/pendingnull，无需再恢复。新控制器PID10596安全env（FML0/材料0/守卫白名单23002默认底线/MONTH_FLOWER_AUTO_ENABLED1）仅启动测试号；未发送任何额外升级/buy探测。
- **fresh完整登录权威确认23002实际升级成功**：首登新快照 lvl=10、rawLvl=10、count925、整体L17经验5763、gold126714、实时22002余额45；旧账本升级前等级9→fresh10。首轮普通循环后正常收益到exp6660/gold126896/22002=59/count1008等，不与fresh基线混用。因此首例自动守卫升级结算为真实成功：目标23002 L9→L10，记账成本7200金币+120精华（fresh余额含持续进项，不反推瞬时扣后值）；不计空壳回包本身为证。今日attempts1/daily limit，后续日志flowerUpgradeGuardSkip daily-limit不重升。
- **新代码停止验收**：新HEAD下在自然空闲点一次正常单号stop，exit0/user-stopped、仅graceful231ms、无hard/killed，停后guard invalid=false/reason null/breachedfalse/pendingSettlement null。尾日志为cycleSummary→statusDocumentUpdated→loopSleep→loopWaitError→statusDocumentUpdated，无cancelled-before-send事件；本次是纯等待取消，**未直接命中发前取消分支**，只能证正常空闲停止无unknown，不能把c57c8eb该分支称已实机命中。
- 随后同PID10596安全env仅重启测试号；最终读回desired test running/main stopped、runningCount1、仅test active、legacy0；最新02:21:04 cycle2 health/guard三false、L17 exp10036、gold127120、yuanbao1252、water8、pearl10232、flowerShop632、23002仍L10/raw10。保持常驻不再停；目标继续active，注意水仅8、后续需看自动水轮补充与是否暂停耗水动作。

## 2026-12-26 02:24–02:47 水轮两次成功后重复请求暴露；高水位修复ab8d177

- 02:24左右普通循环中水轮在cycle5成功领bucket1/2：水滴0→6→10（+6/+4）、本地桶8→7→6、sync=synced、两项persisted true。这些水滴实到账；waterwheel默认策略下一桶3是视频桶应保留。但随后refresh/enter claimedBucketCount回0、stored随30s生成回7/8，next又被算成1非视频；cycle6起重复对bucket1发recv，累计成功2次、服务端$dataErr数据有误8次。水从1→0、emptyLand10/refillNeeded，plantEmptySkip no-water-for-plant。
- 02:32:25 live-preflight在loopSleep自然空档官方单号normal stop止损：HTTP200/stoppedtrue/exit0/user-stopped、graceful212ms、无hard/killed，停后running0/active0/legacy0、desired两号stopped、guard invalidfalse/pendingnull。主号未动，无状态账本改动/无重发；PID10596保留。之后实机暂停等待离线修复，不把暂停期间称一直运行。
- 根因：下一桶/已领数仅取服务端瞬时waterwheel.count；成功后下一次enter/refresh回0，本地只持久storedBucketCount没有成功已领高水位；且即时afterStatus使用内存投影，consume写盘传的是消费前claimed。
- 修复ab8d177（3模块+1新回归文件）：状态增可选claimedBucketCount/claimedBucketDayKey，同本地日高水位取max(服务端count,已持久成功值,消费后+1)，用于remaining/next/capacity；跨日重置，服务端更高值生效；旧state兼容。成功consume才递增；未改视频桶保留、门槛、开关或默认。通用水轮失败退避尚未实现，后续单列。
- 门禁：新增3例先观察一次断言字段错位失败后3/3，原水轮38+新3 **41/41**，typecheck致命0、check-all退出0。提交ab8d177。离线将唯一活跃本地缓存按两次日志证实的成功消费回填高水位2/dayKey2026-12-26（身份/其余字段保留；不手改守卫账本/服务端状态）；已交live-preflight官方仅start测试号恢复，实机结果待回报。
- 实机回报已核实：02:47:17 ready、仅测试号running/主号stopped。新进程cycle1–6健康guard三false；水轮claimed2/remaining58/stored8/next3 video true/can false，gs.waterwheel.recv审计0次、$dataErr0。并非完全停摆：cycle1收16株/补种8/浇水8，cycle4收2/补种2/浇水2，其余cycle2/3/5/6为0；经验11141→11393(+252)，最新02:51金币127312/元宝1252/珍珠10272/花坊币633/水0。低水节流且自然回水仍推动部分成长；不要写“已恢复充分种植/补足水”。同桶通用失败冷却另列pending。提交3fa0371与ab8d177。
- 回合25离线进展：提交416b57d，为水轮同桶业务失败加持久有界退避（1分钟→2分钟→第3次当日停止；另一桶/跨日/成功清除）。水轮7组44/44、typecheck致命0、check-all退出0。运行中PID10596加载的仍是0cf76d8/高水位修复，未加载退避代码；无实机失败事件可用，不故意诱导，不将任务冒称已实机验收。

## 2026-12-26 03:30–03:44 只读巡检发现与分派、dryrun整域搬迁、撤销一条误报

- task-262只读审计（cycle1–59，03:29:32）：全进程累计1280请求，经验审计1249条；2–59轮10–47条、均值20.14，轮间最近实测含26.491秒（小于配置30秒下限），minIntervalMs/maxRequestsPerCycle=0；只证未记风控错误，不证安全。正经验实得：harvest106次+1505、finishOrder4次+776、taskDly.recv1次+3836；另有珍珠放到账119等非经验成功，不一概称零收益。lazySync501+landRefresh235=58.9%，属刷新依赖不能盲关。
- 零观察收益或确定错误：shopGiftbag.enter59次（仅cycle1免费礼包$shop_overMax失败）、waterwheel.enter104次（状态claimed2/remaining58/next3视频真，零到账）、mail已领错误$mail_hasPicked冷却10分后5次、taskWeek已领taskMission_1冷却后2次。核验materials计划48128金币但当前disabled零实付；autoUpgrade当前daily-limit零请求，月花auto当前none/requestAttemptedfalse零购买。均只认实际请求/账本证据。
- 巡检誤报一次并已纠正：曾把“启用AUTO_VIP_TIMING后VIP active且今日未领会立即领每日礼包”判为绕过窗口。复核原vip-timing/plan.md第19/21/85/148等，20–23窗口只限用卡gs.bag.use；VIP有效当天及次日0点后各领一次礼包是跨自然日应得收益。flower-ops-recon实验补丁与加强测试已全部git restore，三文件对HEAD无diff、无提交。真正用卡/1008安全门既有985d788未动，env继续默认关，不影响当前运行。
- 拆分87e4fb8：dryrun-integrator按批准方案把17个AUTO_ONLY入口整域移至work/auto-only-entry-line.mjs（609行，11无状态仅export，6有状态尾参state且原4参薄壳传同一个automationState），主文件3287行；WORK_FILES+1、导出仍81、package.json未改。lead独立复跑新模块node --check0、typecheck0、check-all0、同36文件370/370；已仅提交四文件，不动其他WIP。还剩共享收尾/周期入口未拆。
- task-260已重开交terminal-dedup-fix：对确定已领终态做持久安全键去重，保留成功/未知错误原语义；尚在调查，无提交。
- 终态去重913f639（terminal-dedup-fix task-260，未提交前由lead独立跑82/82、typecheck致命0、check-all退出0）：新增claim-terminal-ledger.mjs仅存SHA-256哈希、原子写/写前合并，状态在runtime/system/<domain>/<profile>.json；邮件只认$mail_hasPicked终态、周任务只认taskMission_<n>已领取并按本地周起点分代。持久终态跨冷却/重启仍跳过同项，其它邮件/周任务档位、成功路径、临时/未知错误10分钟冷却与到期重试、宝箱和上限顺序均保留。损坏/不可读账本不改写、普通领取照常；落盘失败terminalPersisted=false且本进程内存终态兜底、重启回退原语义。红→绿：mail-line 11/2→13/0；task-extra-state 34/3→37/0；5文件最终82/82。新增哈希测试断言账本中不存在原始mailKey，未做真实新失败事件/重启实机；当前worker仍加载0cf不含本修复，不宣称已实机。

## 2026-12-26 04:05–04:13 新HEAD edf382a加载；水轮桶4–6实际到账

- live-preflight在04:04:50旧0cf worker loopSleep cycle108自然空档单号stop exit0/graceful168ms，停后无pending/invalid；04:05:13同PID10596同安全env仅start测试号，04:05:17 ready，主号stopped。新HEAD包含87e4fb8拆分、416b57d失败退避、913f639终态去重与文档edf382a。
- lead独立只读新日志：cycle1–12健康guard三false、unhealthy0。cycle1曾见水22随后自动浇水降至0，非幽灵收益。之后cycle9/10/11三条waterwheelReceive：bucket4/5/6分别+7/+8/+5水滴（合计20）、0→7→0、0→8→0、0→5→0，均sync synced、before stored8→after7/7→6/8→7、storedBucketConsumed=true、storedBucketPersisted=true；audit recv3条与日志相符，errors0。cycle12状态claimedBucketCount6、remaining54、next7非视频、water1、empty8。高水位修复实现后第一次有新普通桶实机领取，证明成功推进/持久消费；此前旧版仅bucket1/2成功后死循环。
- 注意新进程cycle1读回claimed3（旧停前为2），更新state20:05:16且旧/新日志皆无bucket3 receive/skip或recv审计；源因尚未定，不把bucket3算成收益，也不以claimed自增替证据。只确认有明确回包的三桶20水；416异常退避路径无错误可验，仍标待真实失败。
- 04:13 L17 exp19542、金币132992、元宝1252、珍珠10354、花坊币645；较03:59 exp+1974、金+782等，常驻滚动继续，不能替代理宣称最终重载验收已结束。
- 04:23重载验收收束：新HEAD上cycle1–26均cycleError=0，guard API invalid/breached=false、pendingSettlement=null，experienceUnexpectedSettlement=0。水轮累计7次真实成功：bucket4–10分别+7/+8/+5/+4/+5/+4/+4=37水，均synced/stored consumed+persisted true，recv错0；cycle10 bucket5 +8触发1条非终止waterwheelWaterDeltaOutOfExpectedRange告警，但权威sync确认已入账，不抹掉告警、不称全部无异常范围。
- 终态去重自然正例：新HEAD仅cycle1出现mailClaimFailed($mail_hasPicked)，terminal=true、terminalPersisted=true；hash账本创建于20:05:31.552Z，version1、entries4均唯一64位SHA256、无原始ID字段。到cycle26超过10分钟冷却仍无第二次同键请求，mailPlan26次ok，其它可领不受阻。周任务“已领”终态自然未出现，不制造、不称週任务已实机。初始claimed3来源仍未确证，不把bucket3当收益；水轮异常退避无真实错误可验，保留unit证据。
- 04:31持续实机：新HEAD cycle37健康guard三false，水轮累计9次真实成功bucket4–12分别+7/+8/+5/+4/+5/+4/+4/+7/+6=50水，全synced、next逐桶5…13，recv错0；current claimed12/next13、水2、empty28、L17 exp21648、金币132992、元宝1252、珍珠10375、花坊币645、23002仍L10。邮件终态日志仍只有cycle1一条成功去重证据，没有二次重撞；周任务自然错误仍未出现。
- 拆分第二批056b967（dryrun-integrator，lead独立验收后提交）：4个等待/收尾共享函数整体移至work/cycle-wait-finish-line.mjs（466行），主文件3287→2898行；4实现尾参state、主文件4同名薄壳传同一个automationState，writeExperienceGuardStopStatus死代码原样搬；只改lifecycle测试2行定位到WithState真实现，断言未放宽。lead复跑新模块语法0、typecheck致命0、check-all0，47文件427/421/6，6红逐一名称为既有waitWithOnlineHeartTick known-red；与搬前7红相比唯一转绿buildPackagePlan，因为merge-pkg补登了913f639漏掉的claim-terminal-ledger.mjs模块到WORK_FILES（同时加本批新模块，package.json未改），属修复打包遗漏非放宽。纯搬迁候选基本尽，余runGardenCycle/mainInternal/薄壳宿主需单独立项做结构改造。
## 2026-12-26 04:52–04:55 测试号受控单次VIP每日礼包giftOnly实机正例

- 选源只读复核当前VIP有效且礼包今日未领；沿用既有隔离入口AUTO_ONLY=vip-gift、once、显式AUTO_VIP_TIMING=1，独立单进程测试号；常驻先按loopSleep空档正常单号stop（exit0仅graceful约163ms、无pending/invalid），其他时段保持原常驻。参数只额外含ACTION=auto-loop、MAX_CYCLES=1、队列min3000/max5；FML0、材料0、守卫guard23002默认底线、MONTH_FLOWER_AUTO_ENABLED1保留。
- 结果：唯一一次gs.rchgCard.recv{type:1}即confirmed/requestAttempted=true/账本giftClaimedToday=true；日志明确gift attempts1 success1 failed0 unknown0、pendingnull、useAttemptCount0；无gs.bag.use、无1008领取/用卡。受控worker退出code0/signalnull；排除继承stop标记未发网络的首次启动后仅成功执行1次业务周期，未重试/补发。经验审计1条gs.rchgCard.recv settlementKindnone、delta0、conflictfalse。
- 到账：受控worker即时权威水2→12(+10)，恢复后元宝1252→1270(+18)；动作planted/watered/harvested/freeWater/materialShop/waterwheel均0，无额外收益混入。恢复后water1是常驻正常活动消耗，不否定即时+10。
- 恢复仅测试号官方start，同PID10596原安全env（未带AUTO_ONLY/AUTO_VIP_TIMING），ready automationReady，vip.enabled=false/恢复首轮skip disabled但giftClaimedToday=true；running1主号stopped、guard无异常、后续cycle2健康。功能已取得单次正例但不把隔离验证等同全自动跨零点：常驻仍不自动领每日礼包，是否开启及跨日继续观测另评估；不修改默认。
- 隐私：本次子代理工具/异常回显曾带出测试号内部标识/状态目录或API profileId片段，未暴露token/cookie；lead不复述原值，仅记事故并后续避免。
## 2026-12-26 04:52–05:10 VIP每日礼包受控正例后仅测试号显式启用自动时点

- 仅有已生效VIP的每日礼包走隔离AUTO_ONLY=vip-gift：04:52安全停原worker loopSleep cycle68，exit0/graceful163ms、pending/invalid无；独立同源env单次worker只加既定ACTION/MAX_CYCLES/AUTO_ONLY/AUTO_VIP_TIMING/队列3000ms/预算5。04:54唯一gs.rchgCard.recv{type:1} confirmed，gift attempts1/success1/failed0/unknown0/pendingnull，useAttempt0、无gs.bag.use/1008。即时水2→12(+10)，元宝1252→1270(+18)，该轮planted/watered/harvested/其它业务动作全0。代码/默认未改；恢复原env后giftClaimedToday true，不会再领。
- 既往用卡后次日0点领礼包是原方案合法收益，不应用20–23窗口锁礼包；用卡/1008门保持原样。
- 05:04 graceful停旧worker/旧控制器，新控制器PID15204同安全env仅新增AUTO_VIP_TIMING=1，只start测试号(running1/main stopped)，05:07 ready。lead独立05:09:43看cycle4健康guard三false，vip.enabledtrue/envDisabledfalse、bagCardCount0/vipActive true/giftClaimedTodaytrue、giftAttempts1/success1/use0、lastRound out-of-window；新日志4轮gs.rchgCard.recv0、gs.bag.use0。即已显式启用于测试号但当前窗外且已领，首启零误发；次日是否自然自动领得看VIP仍有效与后续回合正例，未当已成。
- 新控制器恢复后水已回升到38、empty0、exp27710、金133984、元宝1270、珍珠10417、花坊币650；水轮claimed26/next27视频保留。此前低水因自然回水/水轮恢复而缓解，非此次礼包直接导致。
- task-256重开用于上述受控测试与启用；待代理最终回执再由Timeline收束。代价：本轮较前停窗两次，均在loopSleep安全取消、无重复/错误请求，主号始终零操作。

## 2026-12-26 05:13–05:19 回合28：A7/A10当前资格证据审查，确认不可盲领

- 只读核对最新主日志（05:14本地）、近3小时存档、旧roadgrow-gate：A10成就无真实taskTot.ach业务回包、键数/进度/领取标记→当前资格未知，奖励不计入。A7成长路由最新日志只剩任务路径字面量，无raw roadGrow.progress/recvMap；旧存档12-24曾progressKnown=true/recvMap keys35/claimed35/unclaimed0，另有20条confirmed历史领取，证明历史阶段有收益但不能作约24小时后当前可领证据。
- 旧配置含消费型，A10视频/好友等不做；无确定今日可直接领免费项，未发探针/请求/改代码。若继续，只需0业务请求的fresh登录原始sync内存只读解析（roadGrow进度/recvMap、taskTot.ach键数与计数），发现确定已达成未领再单条测试；不要用旧存档或status投影补领。
- 同时只读确认常驻 PID15204、测试号running主号stopped；05:18 cycle17健康/guard三false，AUTO_VIP_TIMING=1仍out-of-window且无新VIP请求。水3/130、empty11、L17 exp28564、金币133984、元宝1270、珍珠10417、花坊币650、水轮claimed26/next27视频保留。

## 2026-12-26 05:20–06:02 回合29：水轮视频桶基础水三次受控准备未获正例，全部还原不冒功

- 只读评估：账号设置skipWaterwheelVideoBuckets默认false、claimWaterwheelVideoReward当前true；可显式关share9，WATERWHEEL_MAX_RECEIVES_PER_CYCLE=1按完成动作≤1，独立worker另加ACTION=auto-loop/MAX_CYCLES=1只一轮。历史share9 23次0成功/已领取拒绝，故只试基础水不发share9。
- 第1次：停旧worker后CAS改skip=true/claim=false并备份，lead见stopped误催立即恢复，独立worker尚未spawn即中止；恢复全部逐键等于备份。教训：获准连续实验期间不要用pending进程数量猜卡住打断。
- 第2次：独立PID11432一轮exit0仅1 cycleSummary，waterDropText1≥required1，waterwheelReceiveSkip reason ready-video-base但before action plant-water-enough，水轮action0/无skip→recv；share9实际0（唯一share是share14公会失败），随后立即恢复两键与原env/原PID15204。
- 第3次：前置05:54:23 water0<required1，但正式PID12080 21:58:52Z启动时已water28/130≥16、next31 normal，已无视频目标可动，仍0水轮动作；说明停窗/改设置/单轮之间与常驻存在竞态（可能旧worker热读设置先消费bucket30，但无受控日志可归因）。恢复后06:01 current claimed30/next31 normal/water4。三次均无waterwheelVideoBucketSkip成功/recv实验数据，不报视频桶基础水已到账；普通恢复期间bucket28/29各+4是由原worker日志确认，与实验严格分开。
- 最终设置skip=false/claimWaterwheelVideoReward=true、全量40键等于备份、主号设置未动；PID15204原env仅测试号running guard三false；默认/代码未改。后续若再做，必须先彻底停常驻再CAS、立刻启动单轮且只在真实缺水/缺口条件；避免热读导致移动目标。05:53–06:01常驻正常，06:01 L17 exp31453金135108元宝1270水4珠10480花坊655、VIP enabled true/out-of-window。

- 06:06补核：third实验启动前water28并非受控skip/recv，也无日志支持记作share9收益。普通原配置日志确有`videoShareClaim shareId9 ok:true`，但逐个紧随的cycleSummary水位仍1→2自然恢复、无+30证据；接口ok不能当到账。水28的具体来源未完全归因，不把任何自动波动算实验成功。恢复原常驻后普通规则真实新桶31/32/33/34：+3/+7/+8/+6=24水，均日志明确bucket/水量/next递进；但experiment bucket30没有skip/recv日志，不归因实验。当前设置skipfalse/claimtrue、PID15204仅test running guard正常。

## 2026-12-26 06:09–06:17 回合30：核对share9是否实际到账，证据不足；普通水轮继续实收

- 为判定水轮视频分享是否值得启用，回看本地03:30–06:10日志：3次videoShareClaim均cycle1/shareId9/ok:true，随后同shareId失败freeWater_tips1(水滴已领取)。响应仅记录顶层同步键，没有奖励数值/water delta，因此接口ok不能当30水到账。
- 三次会话对水：A登录9→末1浇水8水轮0，无+30；C登录1→末1无；B登录4→末3737表面升水同时benefitBox.draw且水账不闭合(4+自然3−浇水4=3 vs37)，无福利箱奖励明细，不能把差归share9。同期32次waterwheelReceive均普通桶3–9水，creditedWaterDropCount全0、videoBaseReceived全0、videoBucketSkip0，无视频桶30水到账证据。结论：标证据不足，不宣称180水/日，不据此启用。要证需另授权单次share9并隔离其它收益的紧邻权威到账审计。
- 06:13–06:15常驻正常：PID15204仅测试号、健康guard三false；claimed37、下一桶38为普通桶，water2/130，低水仍节流；AUTO_VIP_TIMING1启out-of-window，无新请求。目标继续active。

## 2026-12-26 06:20–06:29 回合32：水轮claimed与可见日志差额对账（未定性，不虚记27/30到账）

- 截至06:27:39滚动快照：claimedBucketCount43/next44普通/water状态由高水位推进；runtime/logs全部保留20份中waterwheelReceive51笔，均synced、received>0、单笔水滴3–9合计289；不同桶号41个=1–26、28–29、31–43。重复桶号1/2/4/5/6/7/8/9/11来自多次会话/重放链，不能简单当净到账；本笔对账仅证实可见日志汇总，不把289当最终净收益。
- 差额恰是bucket27、bucket30，无对应waterwheelReceive证据；27仅见尝试前视频保留、30受控摘要targetRecv=false且ready前next已31normal。高水位消费仅在receipt sync已应用时+1，但投影claimed可能已包含本笔回包抬高的serverCount，存在潜在重复+1风险；现有日志不足以排他证明是代码多计、旧常驻在停窗/暂存设置期间真实领取且日志未保留、或服务端计数的其它含义。因此本轮不把27/30记实收、不按claimed×均值算增长，也不无证据修改已上线高水位。
- 后续若复核或重做视频桶实验：应先彻底停常驻并验证不再新写状态、避免设置热读；对serverCount>本地已确认高水位单独留证（保存原始计数来源/读取时刻的最小白名单）再决定是否接受，不能默默跳过缺日志的桶。当前常驻仍正常健康，未改代码/设置/账本。

## 2026-12-26 07:36 回合34：水轮自然日重对账，旧差额口径更正；share9领先claimed仍不是到账证明

- task-262 rev30只读取证（未改码、未联网、无请求）。07:36:28 cycle40：claimed48/next49/serverCount48/stored8/water1，下一桶视频、skipVideo=false/reason retained，水位低。今天本地00:00后日志中 `waterwheelReceive` 45笔、不同桶45个无重复（1–48缺3/27/30），回执合计250水滴，均synced/consumed/persisted且remaining逐笔减1、next=afterClaimed+1无异常。旧回合32的“51笔/不同桶41/差27、30”和06:15“32笔180滴”混入前日23:08–23:10的11笔（含bucket3），跨日混算才会出现56笔/46桶；作废这些日口径，不把49桶claimed直接当实收或净余额。
- 缺口改为3/27/30，三者均在当前视频桶列表；今天waterwheelVideoBucketSkip=0、三者均无直接成功回执。claimed在2→3、26→27、29→30前各自会话首轮均有 `videoShareClaim shareId9 ok:true`（settingKey=claimWaterwheelVideoReward）；本轮会话同有成功而claimed仍48/49。最可能解释是服务端将成功share9计入claimed进度，但只有时序/成功顶层回执，无水滴+30、奖励明细或权威到账；不宣称这些水已领到，不据它开启视频skip或增加share请求。下一最小观测是等自然fresh登录只读看claimed是否48→49/50而静默无recv、waterwheel.state.count/advList49及日志，0新请求预算；未观察到前不改代码。
- 高水位双加一复核：内存确定序列显示只有把已含本笔的serverCount直接传consume且无preClaim，或回包后刷新摘要先将投影持久成高水位，再以旧preClaim consume，才会max(projection,prev)+1多计。今天45笔全量观察 syncPoll=0、inventoryPoll=0，enter到receipt间无StatusRefresh/SyncPoll/StatusDocumentUpdated/CycleSummary；唯一生产consume显式传beforeStatus.claimedBucketCount，所有回执next=afterClaimed+1。当前未证实生产接线重复+1，也无证据将缺口归因此bug；不盲改上线高水位，保留纯函数风险及确定性测试设计。
- 取证代理自报一次工具回显误带1个数字目录标识，已停止复述、不回执/落盘；实机与账本未动，测试号常驻继续。
- 07:43:05与07:44:50两次后续零请求只读采样：仍同一登录会话（cycle49/51），claimed48/next49/serverCount48无新增receipt，今日share9成功共4次但最近成功仍在当前会话cycle1，尚未发生自然fresh。故尚未观察到share9成功后新登录claimed前进，假设当日未定论；不发请求催它、不改代码，等自然刷新后再读。

## 2026-12-26 07:55–08:03 实机加载新调度HEAD、自然fresh前进1；升级单次门改fail-closed

- live-preflight按批准在测试号cycle66 loopSleep后graceful停旧worker（exit0/178ms/非extended、停后活动0 pending null），同一控制器PID15204同原env仅启测试号：thread6→7、ready后automationReady，实际HEAD138ab4d（32a03b1+2文档提交，业务码等同）。同env/设置（主号设置哈希未变），仅测试号running/主号stopped/legacy0；至少6个完整自然cycles、cycleError0、API ok、guard invalid/breached/settlementUncertain均false、pending null。新调度纯抽取完成实机加载健康验证，不把这当新业务功能或全量回归。
- fresh前后零额外请求：before（23:55:32Z）claimed48/serverCount48/磁盘state48/water1/stored8、next49视频、advList[3,27,30,49,52]，今日直接回执45笔45桶。重启首登录后没有任何直接waterwheelReceive回执，claimed→49、serverCount→49、state.count及磁盘claimed→49且updatedAt改变，stored8、water1不变。即fresh让进度无回执前进1，同时写入本地state；与成功share9计入claimed一致（旧会话今日4次成功；新会话成功0），仍无水滴+30/奖励明细，不宣称缺口桶真实到账，不新增请求或改视频策略。
- 随后正常常驻自主成功：cycle5 bucket50 +7水、cycle6 bucket51 +11水，synced/consumed/persisted均true；截至cycle6直接回执47笔47个不同桶、累计268滴，state claimed51/next52视频/stored8，健康水显示0/130（回执后有正常消耗，非净留存）。cycle6 bucket51的+11超出配置预期3–7，记1条非致命waterwheelWaterDeltaOutOfExpectedRange；回包水滴权威且snapshotTrustedForPlanting为true，无cycleError/waterwheelReceiveError/dataErr。原始serverCount49与advList旧值滞后于新回执，不能单独拿旧字段断言高水位多计。
- task-181修升级单次门：只读取证确认 requestSync成功只返回清洗后的 `{value}`，游戏转发代码无权威after字段，本门也只有登录前快照。旧逻辑任意无errMsg对象（含 `{}`/`{value:{}}`）即confirmed风险成立。提交8df58b5：无权威after证据即使响应自带状态也一律unknown/confirmation-inconclusive；保持恰好1次upgrade、attemptsToday/goldSpentToday占用、pending阻断同日重发，拒绝failed/异常unknown/空响应等原语义。代理红23/21/2只因旧断言confirmed→绿23/23；lead独立复跑目标23/23、相邻状态/订单/调度22/22，typecheck/check-all/syntax/diff-check通过。未新增回读请求、未实机验证修后分支（当前无新成功升级窗口）。后续单独设计最多1次独立只读lazySync确认，不在本轮擅扩预算或改共享守卫。

## 2026-12-26 08:30 第29批结构瘦身：常规自动循环driver搬出（无业务语义变化）

- task-253 rev42由dryrun-integrator按批准边界搬出mainInternal原2449–2595的147行到 `work/regular-auto-loop-line.mjs`（198行），main 2751→2608，3处automationState改尾参state、3处return布尔化，context显式注入原回调/连接值；未改任何runner、默认值、请求顺序或业务。lead独立按许可变换还原与golden差异0行。
- 证据与门禁：固定45文件搬前/后与lead独立复跑均 **425/425/0**；typecheck exit0、check-all exit0（语法747）、node --check exit0、diff-check exit0、`_missing2`只注释命中；打包清单+1、导出仍81。3个定位测试改成跨声明模块断言并保留原顺序约束。此批离线验证未实机；此前32a03b1调度重构已在07:56加载测试号六个自然cycles健康，不把两者混为已加载。
- 文档同步更新 `docs/specs/2026-12-08-dryrun-split/progress.md` 第29批；主文件尚余runGardenCycle/驱动非自动分支等结构治理，整体目标仍active。
- 提交后实机加载：live-preflight在cycle53 loopSleep后同PID仅graceful停旧测试号worker（exit0/164ms/非extended，pending null、active0）；同一环境仅启动测试号加载13a9851，00:35:51Z ready。至少1–3完整自然cycles且API到cycle4：cycleError0、API ok、guard invalid/breached/settlementUncertain/blocked false/pending null、仅测试号running主号stopped legacy0；cycle1–3实际种植/浇水/收获（8/26/2株）与loopSleep路径正常，无新异常，主号/test设置哈希未变。只证driver搬迁真实加载健康；未把之前only-gate修复说成已実机，也不把重构完成当目标完成。

## 2026-12-26 09:05–09:56 回合35：成就字段取证→零写扫描→单次领取门→4项免费成就全部确认

- 只读取证task-228：解包的激活522.0.8与541.0.21客户端TaskCtrl_ach一致，登录同步`taskTot.ach`的`progress[group]`/`recvMap[group]`按分类组存累计进度与已领层数偏移，不是ID集合；客户端nextId=10000×group+recvCount+1，红点progress>=nextTask.value。旧12-09真实dump仅证字段类型（13组、recvMap空），无当前12-26值，当前资格仍未知；不把旧档/静态17项当可领。
- 当前c_task_ach静态17条/17组，每组1条；奖励是12花种+5花瓶，元宝/经验均为0。按安全口径首批排除组4购买道具(id40001)、组10观看视频(100001)、组14/15/16花元宝(140001/150001/160001)，其余12组才可入免费eligible；扫描只报告不计收益。
- 实现`AUTO_ONLY=achievement-scan`专用只读门（默认关，仅once同登录模式）：新achievement-scan.mjs只读taskTot.ach.progress/recvMap及静态c_task_ach，缺账/非法结构→known=false/scan-blocked（eligibleCount=null/[]）；不写任何状态、不发业务请求、不领取。输出只白名单ID/计数/布尔/短码；忽略uid/uTime/cTime/recordMap/ach_hist。接入early表末尾，旧17门相对顺序不变，总门18/stateless12、导出83、打包清单+1。
- 验证：lead亲读新扫描与接线diff；红测先ERR_MODULE_NOT_FOUND→模块后4/4；lead独立旧36文件相关集+新测= **377/377/0**，新测4/4，typecheck/check-all/node --check/diff-check退出0，_missing2无命中。未实机、未加载新门、未new请求；下一步受控once只应登录读最新taskTot.ach，当前只有空结构探针，待真实回执后才谈领取与实收。
- 取证代理自报整理旧raw dump类型时工具回显曾带出原始uid数值一次（仅会话工具输出、未写入报告/文件），已停止复述，不将原值记入任何产物。
- 受控实机once：cycle56 loopSleep后同PID仅graceful停测试号worker（exit0/164ms），独立单轮pid6660仅鉴权→gsLogin→achievementOnlyScan，约3.1s exit0；stdout 11行JSON、stderr0，login1/readonlySync0/business0/claim0。真实报告known=true/phase scan-observed：taskCount17/groupCount17、progressKeyCount16、recvMapKeyCount0、claimed0、unclaimed17；**免费达标未领4项 eligible=[10001,20001,30001,170001]**，已达标但排除2项excluded=[100001,140001]；其余11项未达或不满足。扫描未创建状态目录，7个关键目录元数据前后一致（唯一差异是代理启动前清官方stop标记，不归因扫描）。随后立即同PID原env启动测试号并自动化就绪；01:19:23Z cycle3健康guard三false/pendingnull，仅测试号运行主号停止、设置哈希未变。该4项是当时只读扫到的当前可见未领，不记收益。
- 随后实现并提交1224457 `AUTO_ONLY=achievement-claim` isolated单次门（early第19门），严格白名单4项；每次独立once最多1个id/1条`gs.taskAch.recv {id}`，发前持久pending→in-flight，只认本次官方回包value.taskTot.ach.recvMap[group]由0恰+1才confirmed，任何非confirmed残留阻断不重发；不额外sync/one-key/批量。lead独立47文件438/438+专项9/9、typecheck/check-all/diffcheck绿。
- 09:51–09:55受控实机：自然cycle48 loopSleep后graceful停旧worker exit0/188ms，独立单轮依次10001→20001→30001→170001，每步exit0约3秒、仅1次gs.taskAch.recv并先核实回包目标组after1=before0+1及账本confirmed才下一项；四步总业务请求4/4，全部confirmed、无重试/拒绝/未知/其他接口。独立账本最终恰4条confirmed各唯一attemptId、无pending；4项奖励依静态配置各1件（总花种12+花瓶5构成中免费4项），但无额外库存差额测量，不虚报具体背包到账数或经验/元宝。

## 2026-12-26 10:12–10:15 回合36：领取后只读回读证实服务端已记4，新出现达标110001；来源审计

- live-preflight在cycle24 loopSleep后同PID仅graceful停测试号（exit0/164ms），独立once `AUTO_ONLY=achievement-scan` 最新业务码1224457/文档HEAD fa03602：login1/readonlySync0/business0/claim0、exit0、3.36s；退出立即原PID原env启动测试号ready，恢复后cycle1健康API ok、guard各项false/pendingnull、仅测试号running主号stopped。
- **直接读回与此前推算不同**：known=true，progressKeyCount16、recvMapKeyCount0→4、claimedTaskCount0→4、claimedGroupCount4、unclaimed17→13，证明服务端已记前四项；但eligibleCount=4→**1**，eligibleTaskIds=**[110001]**（非旧4未领），excluded仍[100001,140001]。此前“最终eligible0”的推算不准，现实进度继续增长解锁了新候选，标为已证新候选但仍未领取。110001属组11、静态type1006阈值60（顾客好评相应累计），非排除组；本轮未发领取、不改账本/设置。
- gain-gap-recon只读审计（不改码不请求）：当前已证实可立即领取的新来源仅上述110001；A3七日签到旧12-25在期33实例未见2701、最近配置无新增，需新只读actTot实例探针才可定性；A9系统任务最新23轮仍sysProgressKnown=false/taskTot.sysMap缺失，现不可领；E2 collectRwd类型14–16最新collectionPlan ledgerKnownfalse/候选0且rwdMap仅[11,12,13]，现有collection-scan可再证但未证解锁；E3首造只经验无当前证据；E4首作分享enabled但candidates0；无其它可立即领的永久一键来源。未以旧配置上限算现收。

## 2026-12-26 10:43 回合37：水轮当日达上限60；fresh解锁两次对应普通桶实际回执304滴

- waterwheel-retry-fix只读取证（零请求）：@10:43:49 cycle10 claimed60/next=null/serverCount60/stored0/water0/no-bucket-remaining。今日00:00后直接成功水轮回执55笔、55个不同桶无重复、合计304水滴（较07:36的45笔250滴新增10个普通桶回执54滴），均synced；缺口恰5个视频桶[3,27,30,49,52]，无直接回执不计收水。
- 今日两段自然解锁：旧会话claimed48/share9 ok cycle1/0直接回执→07:56 fresh后49→正常收到50 +7、51 +11；08:35会话claimed51/share9 ok cycle1/0回执→09:17 fresh后52→正常收到53–60合计36水。今日share9 ok共5次均cycle1，之前两段强时序吻合；09:54/10:13/10:35 fresh仍60，日上限后零额外桶。**当日至此已直接回执304水**，不是把claimed60当水量；跨日是否重置/再次同样解锁未验，无证据支持频繁重启或开视频skip，不改代码/设置，保持现有自然常驻。
- 任务树保存此证据；整体目标仍active，次日VIP/升级回读及更多来源未解。

## 2026-12-26 10:47–10:50 回合38：自然增长后再次只读资格检查，eligible仍0；无新请求

- live-preflight在cycle18自然loopSleep后graceful停测试号worker（exit0/164ms/非extended），用实际HEAD 4dcf3b5（业务码同b677036，仅两份docs差）及原env独立once `AUTO_ONLY=achievement-claim`；仅1次登录，phase=no-eligible、requestAttempted=false，业务请求0、确认0。旧账本5条confirmed逐字段未变无pending；说明该时点12个免费组中无新达标未领，已领5项未重发。立即可确认的新收益本轮0；不将无候选视为永久耗尽或未来不增长。
- 立即同PID15204原env恢复仅测试号，新thread13、cycle1/2正常、API ok=true、水1元宝1280、guard invalid/breached/settlementUncertain false/pendingSettlement=null、test/main设置哈希未变。无代码变更、无新配置、无重试未知、主号未启。
- 随后最小扩展白名单：提交 **b677036** 将claim whitelist由首轮4项扩为经实配核对的12个严格免费组任务[10001,20001,30001,50001,60001,70001,80001,90001,110001,120001,130001,170001]；排除5组[40001,100001,140001,150001,160001]永禁；仅常量/旧注释/测试变，原判定/一次一请求/确认/账本逻辑未动。lead独立47文件439/439、10/10、typecheck/check-all绿。
- 实机续领110001：新worker自然loopSleep cycle29后同PID仅graceful停测试号worker（exit0/162ms/非extended，停后active0/pendingnull）。第1次独立once仅1次`gs.taskAch.recv{id:110001}` exit0/3235ms，before0→after1/confirmed/ledgerSettledtrue，账本4→5条全confirmed、旧4条原样未动。第2次独立once fresh scan eligibleCount0/eligibleTaskIds[]→no-eligible/requestAttempted false零请求，证明当前不再有扫描可选免费达标，未重试。总新增业务请求1/4、重试0/未知0；退出后立即恢复同PID15204原env测试号thread12，ready并观察cycle1健康、API ok、水1元宝1280，guard invalid/breached/uncertain/blocked false/pendingnull、仅测试号running主号stopped/test/main哈希均未变。故成就实际confirmed已得5项（10001,20001,30001,170001,110001）；静态奖励各1但无背包差分，不报具体库存或基础货币变化。
- 立即同PID原env只启测试号：threadId10，01:54:57Z ready，至cycle3健康；01:56:19Z仅测试号running主号stopped/legacy0、API ok/water1/yuanbao1280、guard invalid/breached/settlementUncertain false/pending null、设置主号hash未变。未做第五次scan，最终eligible0是四账本全confirmed的推导；其他13项中2项达标但排除视频/花元宝、其余未达或不满足，不盲领。

## 2026-12-26 06:35–07:12 回合33：成长之路当前3个可达候选逐个确认，总3请求实领并恢复常驻

- 只读扫描：测试号一次受控 `roadgrow-scan`（零业务请求）回读了当前 `recvMap` 与桶进度；configuredTaskCount64、recvMapKnown=true 36键、已领36、未领0，candidateCount3、scoreSum6。三候选（任务ID/配置type/score/静态奖励）为 `10060004`/1006/2/`[[954,2]]`、`20040001`/2004/2/`[[1002,5]]`、`20080001`/2008/2/`[[955,2]]`；均已有数值进度≥要求且非消费type4。旧白名单只含前一轮的历史20项，故扫描本身未领取任何东西，也不能据配置合计推定实际到账。
- 代码 `2677182`：仅把 `ROADGROW_CLAIM_WHITELIST` 20→23、同步注释和既有测试期望，并新增三候选专项断言；不改选择、一次1请求、pending阻断、confirmed不重发等门控。代理回归5个成长路测试文件64/64；lead独立复跑专项16/16、typecheck退出0、check-all退出0并审diff后只提交己方2文件。
- 实机预算与前置：最多3次、每次恰1条 `gs.roadGrow.recv {id}`；停前旧claims20条全confirmed/0 pending，原20条逐字段备份。旧常驻在第39轮loopSleep自然空档graceful停止，exit0/250ms/非extended、活动号0、guard无pending，主号未启。
- 三次均为最新HEAD的独立单轮worker（仅测试号、`AUTO_ONLY=roadgrow-claim`、`ACTION=auto-loop`、`MAX_CYCLES=1`，沿用原安全env含`AUTO_VIP_TIMING=1`），每次exit0约3秒；各仅1次in-flight→1次confirmed，无失败/未知/状态冲突/其他业务接口。实际领取：① `10060004`，回包目标已领true、recvMap键36→37；②确认第①次落账后才发 `20040001`，键37→38；③确认第②次后才发 `20080001`，键38→39。各次白名单已确认20→21→22→23、可达候选3→2→1→0。
- 实得证据边界：三个回包均明确目标 `claimed=true`，持久账本新增3条confirmed及唯一attemptId，均iface `gs.roadGrow.recv`、args为对应ID；旧20条保持equal、总23条全confirmed无pending。官方日志只保留同步键摘要，不保留奖励明细，因此不把静态奖励数字或预计库存增量冒称已逐项测得；最终score86/未领0是最后一次确认后的推算（80+3×2），第3次后未再启动第4次扫描。
- 立即恢复：同一PID15204原安全env仅启动测试号，07:09:19就绪；07:11:12复核仅测试号running、主号stopped、legacy0、API ok、guard invalid/breached false/pending null、cycleError0，水0元宝1270；设置回到实验前、主号设置哈希未变，VIP enabled且gift/use仍1/0。测试号常驻继续。此次仅兑现成长之路一次性已达任务，不证明可日刷、成就A10仍无当前资格证据；水轮差额账目与次日VIP/升级回读等其余缺口保持未解。

## 2026-12-26 11:08–11:27 回合39–40：升级单次门补齐一次性权威回读，离线通过后受控加载健康（真实成功回读仍待窗口）

- task-181 rev10经批准只改4文件：给flower-upgrade-line现有read/build证据helper加export（普通守卫行为不变）；only-gate只在upgrade无errMsg成功壳后至多调用注入readback一次，生产wrapper绑定refreshLazySync(...flowerUpgradeOnlyReadback,{log:false,returnDetails:true})；仅authoritativePayload合并后的before/after证据等级严格上升或金币/精华扣足才confirmed，升级响应值不参与。拒绝/普通异常/空响应零回读原语义；回读抛错/空/无效/无变化/不足保持unknown confirmation-inconclusive且占额pending阻断不重发。
- 验证：代理红测27tests/23pass/4fail→实现后27/27；lead独立同文件27/27、相关47文件 **443/443**、typecheck/check-all/diff-check通过；无新文件/默认/自动路径改动。当时代码只离线验证（今日升级额度已用，不制造尝试），不称新回读已实机或下一次升级必然成功；等待自然次日允许窗口。
- 回合40受控加载：live-preflight在cycle43 loopSleep后同PID仅graceful停旧worker（exit0/162ms/非extended），确认active0/desired stopped/guard clean；同PID原env官方只启测试号，thread13→14，03:22:15Z automationReady。新HEAD fb63c0d自然运行 **7个完整cycles**：cycleError0、API ok、guard invalid/breached/settlementUncertain/blocked false/pendingSettlement null，仅测试号running/主号stopped/legacy0。正常动作：种植合计8、浇水8、收获16；水轮action/received0因日上限、仅既有非致命videoShareClaimFailed2；升级相关只 flowerUpgradeGuardSkip×1（当日额度已用）无升级请求。主号/test设置哈希未变。证明导出改动和最新代码加载未扰普通循环；只不证明真实成功readback路径，仍待自然额度。

## 2026-12-26 11:40–11:44 回合41：自然进度再累积后复查成就，eligible仍0且零新增请求

- live-preflight等至cycle25 loopSleep（03:40:11Z）后同PID仅graceful停测试号worker：exit0/167ms/非extended，停后running0/active0/legacy0、guard clean/pending null；清官方user-stop标记后仅一个独立once PID20328（exit0/3041ms/11 JSON行/stderr0）用实际HEAD64f528a（业务码同fb63c0d）：scanKnown=true、whitelistCount12、reasons[]、eligibleCount0/[]、selected null、phase=no-eligible、requestAttempted=false。即该时点无可领新成就，新增业务请求0/确认0、旧5条未重发；账本仍5 confirmed逐字段与文件SHA256未变无pending。
- 立即同PID15204原env仅start测试号恢复：thread15 ready 03:43:20Z、自然cycle1至loopSleep；API ok=true、guard invalid/breached/settlementUncertain/blocked false/pendingSettlement null、test rev108哈希/主号rev13哈希均未变，主号stopped/legacy0。本轮无代码、设置、env文件、账本手改。可见免费成就在该时点耗尽但随自然进度可能再达标，未来可继续受控复查。

## 2026-12-26 11:55–12:30 回合42：全量329文件回归发现5个新红并修复；目标测试转绿，旧24红保留

- terminal-dedup-fix按_testlist（排除历史大集成）全量运行：329文件、2808 tests/2778 pass/30 fail/0 cancelled/skipped，耗时157.7s、exit1。30条失败中24条与既有全量基线逐名一致（22条inspect-garden-cycle.*+2 system-experience-guard-view）；另1条customer-order-flower-currency-history EPERM在单文件串行5/5绿，属并发瞬时未判回归。其余5条为测试/契约技术债，均非可观测线上业务失败。
- customer-order-noble-starvation.test旧maxExp100早于4b07e2f更新VIP/noble加成总经验公式；业务estimate实际base100×(1+0.25)=125、新版估算器测试已锁。提交d60a08c只把旧期望改125并锁source/minExp/baseExp/skillExp/quantity，原nobleAdd保持；lead独立目标+估算器20/20。
- dryrun抽取后两项源码定位测试过期：team-runtime-session :391/:409及request-queue-activation:131仍搜主文件。核对生产接线未丢（main import并await driver传入state/runGardenCycle，driver内创建team runtime在表步骤前、finally ws.close；main queuePolicy→createRequestQueue→runWithRequestQueue；driver while beginCycle仍在）。提交a47b65f将断言升级为源码闭包+模块边界+接线顺序，不删强度。
- 真实漏项：新用的gs.taskAch.recv未登记游戏合同。a47b65f正式登记iface(id；schema G.GS.TaskAchIface.IArg_recv)，并按当前激活c_task_ach17奖励无经验道具2归NO_DIRECT_EXPERIENCE_IFACES，experience-settlement.test锁none；runtime-artifact-baseline.test未放宽。原有refresh等无其他漏项。
- 独立验证：原4失败文件+contract+experience-settlement共32/32绿；代理11相关文件105/105；lead typecheck/check-all/diff-check绿。全量未重跑（旧24红不修）；因此只声明这批新红已修、门禁稳定提升，不称全量已全绿。
- 两处失败/取舍如实记：一次62文件扩展回归在120s工具时限被终止，未计入通过数；没有因红改生产业务或用忽略宽放。代码提交d60a08c/a47b65f均本地不push，整目标仍active。

## 2026-12-26 12:35–12:38 回合43：修复后全量复跑，5条新红全部清零、仅剩旧24条

- terminal-dedup-fix在HEAD 15a12ee按_testlist同法329文件（排除历史大集成）复跑：**tests2808 / pass2784 / fail24 / cancelled0 / skipped0 / todo0**，耗时182.9s、exit1只因既有失败。
- 相对上轮30 fail：5条新红（customer-order-noble-starvation、team-runtime-session×2、request-queue-activation、runtime-artifact-baseline）全部转绿；上轮EPERM并发瞬态本轮未复现；无任何新增失败。剩余24条与旧基线逐名完全一致（22 inspect-garden-cycle.* +2 system-experience-guard-view），属既定保留红未修。typecheck/check-all仍exit0致命0，node仅剩正常常驻PID15204。未改码/未提交/未实机。
- 结论：本轮修复经全量独立复验有效，稳定基线从2778 pass/30 fail改善为2784 pass/24 fail（全量仍非全绿，未把旧红当新红或删除）。

## 2026-12-26 12:44–12:48 回合44：自然增长约1小时后再查成就，eligible仍0，零业务请求

- live-preflight在cycle89 loopSleep（04:44:47Z）后同PID仅graceful停测试号：exit0/230ms/非extended，停后running0/active0/legacy0、guard clean/pendingnull；清测试号官方stop标记后单独立once PID14840（exit0/3028ms/stdout11 JSON/stderr0）用实际HEAD5696cef（运行代码同fb63c0d，新增仅测试/contract/docs）：scanKnown=true、whitelist12、reasons[]、eligible0/[]、selected null、phase=no-eligible、requestAttempted=false。新增业务请求0/4、confirmed0、旧5未重发；账本5 confirmed逐字段和SHA256未变无pending。
- 立即同PID15204原env仅start测试号恢复：thread16 ready04:47:29Z、自然cycle1到loopSleep；API ok=true、guard invalid/breached/settlementUncertain/blocked false/pendingSettlement null；test/main设置哈希未变，主号stopped/legacy0。
- 说明此小时自然进度未解锁新的免费成就；不能从一次0候选推断永远不会再增长。未改代码、设置、env、账本；继续常驻等待自然进度和次日窗口。

## 2026-12-26 12:51–12:53 回合45：只读运行巡检，L18与资产自然增长、近期零错误

- live-preflight只读API/脱敏状态及近期日志（不停/不启worker、不发请求/once）：测试号thread16 running、主号stopped、legacy0；API ok、guard invalid/breached/settlementUncertain/blocked均false、pendingSettlement null。
- 当前快照：**等级18**（此前记录L17）、经验约4331（升级后当前档，不拿作净增）、金币144686、元宝1287、水1/130、珍珠11332、花坊币703、绸缎50；水轮claimed60/max60/next null（今日已上限），今日直接回执仍55桶304水，不重计。
- 自04:47:24Z恢复thread16后已观察cycle1..11：每轮cycleSummary且cycleErrorCount=0；正常收获16、种植6、浇水6、珍珠到账24；无经验unexpected/conflict、无水轮error；仅既有非致命分享领取失败×2及配额耗尽skip。状态为自然持续增长，但未将跨时点差分当严格归因净收益。无代码/设置/账本改动；目标仍active，继续等待自然新资格与次日窗口。
- 末次只读快照04:59:35Z：level18经验4589/61600（首采4271→4589，当前档+318；日志直接正结算28条合计+408支持增长），金144686元宝1287水1/130珍珠11332花坊币703绸缎50建材0；thread16 cycle1–19全cycleErrorCount0/moduleHealth healthy/no guard异常，成功动作累计收获20种植10浇水8、珍珠3次到账56；水轮错误0、skip19均日上限。
- **新非致命异常1条（待根因）**：cycle14 `waterSeededGroupError` phase=`waterSeededAfterFillEmpty`, reason=`water-drop-shortage`, err.code301, requestedCount2/wateredCount0，beforeWaterDrop2/target2/required2；未计入cycleErrorCount，cycle15–19正常恢复，全窗口仅1次。仅记录不推断已修复；既有非致命提示另有videoShareClaimFailed3、quotaExhausted57、orderMilestoneLedgerBlocked2等。后续需要只读核对该错误发生前后水位/动作/阈值，评估是否真有边界缺陷；本轮不改码不额外请求。

## 2026-12-26 13:00–14:15 回合46：水滴301根因修复的实机负结果与紧急回滚

- 只读调查把旧thread16的301扩充为完整cycles1–96共 **5次**（cycle14、22、32、39、51），phase `waterSeededAfterFillEmpty`、reason `water-drop-shortage`、err.code301、beforeWaterDropCount2；窗口成功浇水组16次、请求/成功31。属非致命周期内错误，`cycleErrorCount`仍0，未见扣水/扣费或损失证据，但不能说没有影响。
- 根因假设与证据：成功浇水回包无显式服务端剩余水时，本地权威元数据没有记录“刚耗过水”，计数clamp到0而旧基线2仍可被下一轮稀疏刷新合并算回2并提升；足额门于是再次发水请求，服务端实际不足时回301。旧日志未保留每包全部原始字段，根因由代码路径和重复时序支持，不冒称每个回包都逐字段已证实。
- `586fdbe`按严格失效实现：成功本地耗水且回包没有显式服务端计数时，标 `waterDropTrust=unknown`、`serverWaterDropCount=null`、reason `local-water-drop-consumed-needs-server-refresh`，禁止后续computed基线回升。新增5个回归用例；独立单测5/5、21个water相关文件104 tests/103 pass/1旧有红，typecheck/check-all/diff-check过。未改费用、重试预算、阈值或普通请求顺序。
- 受控加载（task-256 rev84）：旧worker等自然cycle96 loopSleep后同PID仅graceful停测试号，exit0/237ms、非extended，无遗留active；原env仅启动测试号到thread17，ready 05:55:05Z。cycles1–16全部cycleError0，API ok、healthy、guard各项false/pending null，主号stopped/legacy0、设置哈希未变。
- **实机负结果**：cycle1成功浇4滴，水4→0，随后生效unknown标记；cycle2–16每轮刷新均为unknown/null并出现1条 `waterInvariantStop`（source planting、reason `waiting-authoritative-water-drop-before-refill`），合计15次；本地自然恢复0→5却不进入浇水。后续只读日志到cycle24仍unknown且水自然恢复到8仍无第二次浇水；新增301为0，但代价是成功浇水从旧版的持续偶发变成仅首轮4滴后长期停水。虽无周期错误，资源和增长受损，不能当作可接受修复。
- **处理：立即回滚**。提交 `3e96de3` 撤销 `586fdbe`（含其回归文件），不push；安排受控重载回旧行为并记录旧301是否如预期重现，避免把“错误少”误报成“效果更好”。原301仍未真正解决；task-228只读评估安全替代，不回滚后称问题已修。目标继续active。
- 回滚实机（task-256 rev88）：严格版最终完成cycles1..26，仅c1成功4，c2..26共25次等待invariant，水由0回升至summary8/API9仍不浇；新增301仍0。自然cycle27 loopSleep后于06:13:45Z同PID仅测试号graceful停止（exit0、非extended、166ms，停后无active/legacy、guard clean）。同PID原env仅启动测试号，thread18 ready 06:14:30Z。
- 回滚后cycles1..9全部cycleError0且9轮均到loopSleep；c1成功浇8滴（水9→1），c4再成功浇2滴（水2→0），期间另正常恢复与收水；waterSeededGroup2次全成功、失败0、skip0、等待invariant0，刷新权威恢复为authoritative/client-computed-server-baseline。最终API healthy、guard各false/pending null、仅测试号running、主号stopped、legacy0；设置哈希同前，资源水1/130、金币147466、元宝1287、珍珠11474、花坊币714、绸缎50、建材0、L18经验8017/61600。回滚立即恢复了成功补水（10滴），但9轮未覆盖旧thread16首错cycle14，故继续自然只读到此边界，不能据9轮零301称旧缺陷消失。
- 延长只读到thread18自然cycle18（06:26:18Z loopSleep）：全部18轮cycleError0、healthy、guard四项false/pending null、仅测试号running、主号stopped/legacy0、设置哈希不变。成功浇水4组共14滴：c1 8、c4 2、c12 2、c18 2，均在补水后正常成功；无301、无waterInvariantStop或skip。周期覆盖了旧首现c14，但当时本地水0没有浇水动作，触发状态不同，不能据18轮宣称旧301绝迹。末资源水0/130、金币147870、元宝1287、珍珠11474、花坊币716、绸缎50、建材0、L18经验8408/61600；水轮claimed60/60日上限。
- **只读后续定位（task-228 rev20，待独立红测）**：旧恢复计时可能使用server-corrected时钟，而水代码lems/clamp锚点用本机Date.now；只读日志测得timeAuthority校正比本机快约1383–1401ms，可令本地tick提前约1.4s，在c13成功耗水/刷新仍0后同轮末提前算回2，c14足额门发301；301后还可能拿旧consumedAtMs重锚而重复。这是比“仅缺失效标记”更强的候选根因，尚须红测与实机验证，不冒称301已解决。下一步限定水滴权威及接线两业务文件+专用新测试，先复现时钟偏移/重锚再最小修；保持已回滚版本运行，未经验证不加载。
- 时钟锚点候选 `ef89060`（仅水滴权威、种植接线和新增专用测试；未push）：新增回包恢复起点解析（若有）、server-corrected ack+RTT锚点、成功/301后立即同步已知耗水计数；无显式计数且无可信时钟时标unknown不假升权威。5条新回归独立复跑5/5绿、21个water相关文件104 tests/103 pass/1既有无关红、typecheck致命0、diff-check过。注意测试使用合成时钟与恢复起点，真实回包是否携带该字段仍无原始逐包证据。
- **实机验证（task-256 rev93，thread19）失败**：受控仅停/启测试号，ready 06:59:43Z；cycles1–18均authoritative/client-computed-server-baseline、无clock-untrusted/unknown、无等待门、cycleError0/health健康。c1、c8、c14各成功浇2滴；但c14回包成功扣2到0后，同轮cycleSummary却把本轮记成“浇前2、恢复2、耗2、结束2”，说明仍提前算回。c15随即再发2滴组，回301且已部分成功1滴（requested2/watered1/before2/required2），随后c16–18 waiting-water skip；c18前完整成功6滴+部分1滴。new301并非消失，且与旧缺陷同类，证明校正ack+RTT和即时计数不足以修正预测。
- **再次回滚**：提交 `c6148b5` 撤销 `ef89060`（含新测试），不push；安排同PID安全重载恢复。两次候选都未达到“既不误301、又不长期停水”，不能把失败测试或合成时钟通过当作实机修复；301根因仍未解，下一步需直接从真实回包与本地恢复计算的所有时间源取值/比较取证，不继续叠加猜测补丁。目标保持active。
- ef89060完整窗口至thread19自然cycle27：301实际 **4次**（c15 AfterFillEmpty 2请求/1成功、c24 AfterFillEmpty 2/0、c25 BeforePlant 2/0、c26 BeforePlant 2/1），均未被cycleErrorCount计入；成功组5次共9滴（c1、c8、c14各2，c19为1，c23为2），另有两次301前部分成功2滴。c14与c23成功扣2、日志本地水0，但随后同轮摘要均结束2；c14摘要下一恢复约102秒，而按102秒倒推锚点年龄约258秒、吻合c8时刻，支持“把回包旧lems当新起点”的强嫌疑但不能声称已直接读到原始字段。窗口还见4次waiting-water-for-seeded-land-group skip，均非正常无水等待可忽略。
- 回滚实机（live-preflight rev94）：实际加载磁盘HEAD `7c96da5`（`c6148b5`业务回滚上仅追加docs，业务码等同回滚）。thread19自然cycle27 loopSleep后同PID仅测试号graceful停（exit0、225ms、非extended、无遗留active/guard clean），同PID原env仅启测试号thread20 ready 07:18:57Z。thread20自然cycles1–8统计：c1成功1滴、c7成功2滴，共两个分离恢复周期3滴；每次成功后结束水正确归0、无提前回弹；刷新均authoritative/client-computed-server-baseline，301=0、skip=0、等待门0、cycleError0、healthy。07:25:27Z API cycle9（loopSleep）仅测试号running、主号stopped/legacy0、guard各项false/pending null，设置哈希不变；资源水0/130、金币150184、元宝1287、珍珠11537、花坊币731、绸缎50、建材0、L18经验11374/61600、水轮claimed60/60日上限。回滚恢复持续可用增长；本窗口未复发不代表旧301消失。
- 只读复盘task-228 rev29（未闭合，不外推）：ef89060成功分支确用新锚点，实机仍失败；c14水后多次刷新采样本地水为0，但摘要变2/130，仅看1.4秒时钟偏移无法解释0→2，且回包是否保留旧lems原始白名单字段尚未直接观测。候选含回包旧lems重现、摘要读取不同状态、共享状态异步改动，当前证据不足以三选一；下一步应先补脱敏白名单数值（是否带lems、其年龄、是否采用）再决定实现，不再据猜测叠加补丁。目标继续active。

## 2026-12-26 15:31–16:03 回合47：回滚版持续增长；白名单探针否定“回包旧lems作锚”猜想，定位溢出发生在成功返回之后

- 先只读巡检原回滚版thread20至cycle21：日志完整cycles1–20，全部cycleError0；成功浇水组4次（c1 1、c7 2、c13 2、c20 2）共7滴，均无提前回弹或301，skip/等待门0；仅测试号运行、主号stopped、guard正常。07:33Z资源水0、金币150548、元宝1287、珍珠11543、花坊币733、L18经验11825/61600，水轮claimed60日上限。
- 只增脱敏诊断提交 `8da12c2`：水滴权威模块导出只读 `buildWaterDropTimingProbe`，仅输出有限数值/布尔/枚举；种植接线在既有成功与301日志各加一个嵌套诊断，未改判定、请求、计数、返回值。独立新回归6/6、node check、typecheck exit0、diff-check过；随后同PID安全停启仅测试号加载，thread21 ready 07:57:47Z。诊断版仅增加日志，不宣称修复301。
- **实机探针（thread21）**：c3 AfterFillEmpty成功请求2/成功2、before2→target0，函数返回前探针 waterCountAfter=0、authorityCount=2；c4立即以before2请求2、成功0、报301，是自然复发；c5–9五次waiting-water skip。成功与301响应均为 `current-attempt`、`responseHasBag7=true/false`、`responseHasItemExt7=false`、`responseHasLems=false`、显式water count absent；usesCorrectedClock=true、offset+1567ms，采用锚仍为local-consumed-at、相对校正now早约1735/1615ms，responseLemsAdopted=false。最终健康API ok/cycle9、cycleError0、healthy、guard无挂起；资源水1/130、金币150730、元宝1287、珍珠11573、花坊币734、L18经验12588/61600、水轮60上限；设置哈希不变。
- **更正旧猜想**：这组实际成功/301回包没有ext.lems；ef89060“优先采用回包lems”不是本窗口触发路径，且1.6–1.7秒本地锚偏早远不足默认120秒恢复间隔，不能单独解释0→2。已证实事实是：函数内部刚结束仍为0（袋/权威计数混合待继续查），之后同轮摘要却2。下一步由dryrun专责只在主入口关键状态点加只读白名单 `waterStateTrace`，追到具体哪步覆盖；在直接证据出现前不提交新的业务修。
- `42b1c1f`仅给主入口加只读白名单 `waterStateTrace`（无业务改动；独立node check/typecheck/10相邻regression过），受控重载诊断版thread22（ready 08:25:46Z）。c3成功浇筑2：group-returned computed0、authorityCount2、rawBag7=0、lemsAge1805ms；此后refresh、local-set、growth、fill、final-growth全部保持0且authority降0、rawBag7=0。**第一个0→2位于 gateway-merge-before**：computed2、rawBag7缺失、authorityCount变1、lemsAge跳回251856ms；但该日志点在合并调用之前，因此不是gateway合并函数造成，而是final-growth之后、摘要前奖励步骤表执行期间syncValue已被某步骤替换成不含本地bag/带旧lems的网关旧形态。c4、c5连续两次301同前。
- 新诊断版 `77a40e4`（仅再追加13个after-reward-mainTask/dailyTask/benefitBox/.../cyclicNote只读检查点，不改行为）已审提交并安排受控加载，逐项定位哪一个奖励步骤覆盖syncValue；在直接读回该checkpoint之前不猜实现修补。
- **根因已定位（77a40e4，thread23 c2）**：成功归0后，refresh/local-set/growth/fill/final-growth及已执行的mainTask、levelReward、collection、taskExtra、mailClaim、cyclicStory六步均保持0/rawBag7=0；紧接 `after-reward-cyclicNote` 首次跳回2，rawBag7消失、authorityCount0→2、lemsAge约3秒→279秒。只读日志复核（rev115）确认当轮 **cyclicNote根本没有执行**：没有statusRefresh/actionPlan/实际route动作，summary计数全0。`cyclicNote`对象在cycle开头保存了早于浇水的旧syncValue；当轮调度器未到期，`runScheduledCycleStep`直接返回旧fallback，外层尾部又无条件 `syncValue = cyclicNote.syncValue || syncValue`，把旧快照（旧权威水数2、缺本地bag、旧ext lems）覆盖回最新sync。故301并非水恢复算法独立算错，而是**未到期调度步骤把旧整包状态回灌**，之后下一轮足额门信这份旧状态再请求而301；此前多次只改水公式未触及真正覆盖源，所以无效。
- 处理：仅由dryrun专责对主入口删除/阻止这条跳过时的旧sync回写（内层真正执行时已经更新syncValue），不改调度间隔、动作顺序、水规则或诊断；修复后须实机确认成功浇水轮摘要保持0且不再重放旧快照。
- 修复提交 `c72052d`（父`77a40e4`）：主入口仅删除尾部一行 `syncValue = cyclicNote.syncValue || syncValue`，保留内层真正执行时的 `syncValue=cyclicNote.syncValue`、摘要计数所有权与全部只读trace。独立node check、diff-check、36项相邻（scheduler/reward/water）测试全过；另有3个既存cyclic-note相关测试红在未改HEAD同样失败，非本改引入。`df96c62`仅追加本次根因文档。
- **受控实机验收（df96c62/c72052d，thread24）**：自然安全点同PID仅测试号graceful停（exit0、161ms、非extended、无active/legacy、guard clean）后原env仅启测试号，ready 09:05:47Z。自然只读至cycle12，12轮cycleError0、healthy、trust均authoritative/client-computed-server-baseline。成功浇水3轮均完全正确：c1请求2/成功2、水3→1，摘要结束1；c5水2→0，摘要结束0；c10水2→0，摘要结束0，三轮摘要均精确等于target，不再提前回弹。累计成功浇水6滴，301=0、waterSeededGroupError=0、skip0、等待invariant0。c1实际进入cyclicNote处理器并因自动化关闭跳过，after-reward-cyclicNote保持computed1/authority1/rawBag7=1/显式count1/lemsAge约3.65s，gateway前后与摘要前保持1，未被旧快照覆盖；c5/c10未到期分支另补核。最终API cycle12、仅测试号running/主号stopped/legacy0、guard各false/pending null、设置哈希不变；水1/130、金币152496、元宝1287、珍珠11626、花坊币742、绸缎50、建材0、L18经验16725/61600、水轮60日上限。
- 静态观察（未扩修）：`cyclicStory`附近也有外层无条件取旧fallback的结构，但当前初始化在浇水/最终成长之后，本窗口成功轮未见其造成回弹；保留为后续审计候选，不在本轮无实证扩改。
- 补核（live-preflight rev122）：c5实际进入关闭的cyclicNote早退，after-reward值0且rawBag7=0；**c10是真正的未到期调度跳过**，无handler/刷新/动作日志，after-reward-cyclicNote仍 computed0、authorityCount0、rawBag7=true/0、显式count=true/0、lemsAge3028ms，gateway前后及摘要同值，直接证实删除旧回灌后跳过分支不再覆盖当前状态。延长只读至thread24 cycle19：第4个成功组c17水2→0，累计成功8滴；301/等待/cycleError仍全0、healthy、仅测试号running主号stopped、哈希未变。最新采样资源水0/130、金币152044、元宝1287、珍珠11651、花坊币741、绸缎50、建材0、L18经验16383/61600；与中途采样有波动，不按单点宣称单调收益。

## 2026-12-26 17:24– 回合48：修复延续到25周期；清除cyclicStory同型旧快照回写

- 修复版thread24继续自然只读到cycle25：新增c20–25全部cycleError0，c23成功浇2滴（before2→target0→summaryEnd0），全程5个成功组（c1/c5/c10/c17/c23）累计10滴，End均等于target、无提前回水；301/错误跳过/等待门均0，healthy/guard clean、主号stopped/legacy0、哈希未变。09:22Z最新采样水0/130、金币152620、元宝1287、珍珠11657、花坊币744、绸缎50、建材0、L18经验16945/61600，水轮claimed60日上限。
- 同型审计：cyclicStory实际到期轮（有scheduled trace）在c1/5/8/11/14/17/20/23，均记录关闭状态的cyclicStorySkip，动作/提交/失败0；未到期轮17个无scheduled，在现有水白名单trace中前序奖励点到after-reward-cyclicStory水tuple未变，未观察到已发生的回盖（珍珠等非水字段不在旧trace，不能据此断言所有状态）。源码仍有与旧cyclicNote同形的尾部 `syncValue=cyclicStory.syncValue||syncValue`：若前面奖励步骤确实更新了经验/领取/库存，未到期时会把syncValue整体退回finalGrowth后的早期快照，属已识别同型风险。
- 提交 `6adbc9e`：仅删除该尾部无条件回写一行，保留内层真正执行时的赋值、摘要计数、全部只读诊断；dryrun专责node check/typecheck/diffcheck及相邻26项（24 pass/2既有失败，未改HEAD同样失败）验证，lead独立审查diff并node check/diffcheck通过。随后安排只读自然加载实机验收；未验收前不称该同型清理已完成。
- **实机验收（897fea4，父6adbc9e；thread25）**：自然cycle35 loopSleep后同PID仅测试号graceful停（exit0、238ms、非extended，停后无worker/主号未启、guard clean），原env仅启测试号ready 09:30:55Z。自然只读≥12cycles且2成功轮：c1水2→扣2→End0，c7水2→扣2→End0，均准确到target无回弹；全部12轮cycleError0/healthy，301、skip、等待门0，成功组2共4滴。cyclicStory到期c1/c4/c7/c11仍有scheduled trace并照旧skip；非到期8轮无scheduled无skip，after-reward-cyclicStory的computed/authority/rawBag7/explicit与紧邻前序点一致保持当前值，无旧快照回盖。最终采样cycle14 healthy/guard clean、仅测试号running主号stopped/legacy0、哈希未变；资源水0/130、金币153004、元宝1287、珍珠11676、花坊币746、绸缎50、建材0、L18经验17590/61600、水轮claimed60日上限。仅本窗口，不宣称永久；整体目标继续active。

## 2026-12-26 17:46 回合49：全量测试基线未新增红，继续自然观察修复稳定

- 独立全量回归：tracked `work/*.test.mjs` 排除大集成 `inspect-garden-cycle.test.mjs` 共 **330文件**，`tests 2814 / pass2790 / fail24 / cancel0 / skip0`。相比此前329文件基线新增的6条水诊断回归全过；24个失败名与既有基线相符（22个inspect-garden-cycle/heartbeat相关旧红+2个system-experience-guard-view旧红），本轮未新增失败，不把旧红计为本次通过。
- 修复延续巡检（live-preflight rev134；HEAD cc0e427、thread25/PID15204）：自然至cycle27（09:48Z日志已完整到27），新增13–27共15轮全部cycleError0/loopSleep；新增成功浇水轮c14、c21，均before2→target0→End0。全窗口27轮4个成功组[c1/c7/c14/c21]共8滴，End全等于target，301、等待门、错误跳过均0，healthy/guard clean、仅测试号running主号stopped/legacy0、哈希未变。累计动作口径修正：cycles1–12 harvested实际为6(c1/c7/c11各2)，此前巡检笔误写8，以本次逐轮核对为准，不影响水修复结论。最新采样09:47Z水1/130、金币153004、元宝1287、珍珠11708、花坊币746、绸缎50、建材0、L18经验17726/61600，水轮claimed60日上限。

## 2026-12-26 18:00–18:44 回合50：收益缺口审计；双倍误判纠正；受控花架G1成功、G2因倍率门中止

- 只读审计（flower-ops-recon）指出花架空闲且库存大量23005/23006/23007，收入机会确实存在。但最初把“双倍窗还剩42分钟”误作可享双倍：花架售卖固定48分钟且按**收取时**倍率结算；17:53后立刻上架也已错过18:35:20双倍窗。正确可期收益仅普通1倍单架300206 +1932金币（历史R20同路径已验证，直接卖花机会成本已证净正）。本轮不计3864双倍、不买材料、不超库存。
- 首次G1在双倍仍active时被安全门拒绝：exit1，原因 `collect gold multiplier must be 1; double gold must be inactive`；仅启动同步3条、无任何make/业务成功，库存金币未变。已立即恢复pin并重启常规worker；这是前置判断错误，不是成功段，不重试active。
- 等实际raw双倍到10:35:28Z显示active=false/multiplier1后，10:36:35Z自然cycle24安全停thread26重核：三花足量、成品0、两格空、金币153004未变、guard clean、pin原null/false哈希原样。官方原子pin300206/autoSelect=false后**唯一一次重试G1 make成功**：exit0、约11.95秒、队列4/4（同步3+make1）、间隔≥3000ms；成品300206×12、三花各−12（23005 1928→1916、23006 1924→1912、23007 1916→1904），金币/元宝未变、未上架。随后立即恢复pin null/false并重启常规worker thread27。
- G2未发送：常规worker随后自动把双倍金币续期到本地22:40:21，raw active=true/multiplier2；受控sell门要求倍率1，拒绝绕过。恢复常规worker thread28（仅测试号、cycle1健康、setting hash恢复76bd899a4ed9），成品12件在库存、两格空，G2/G3业务请求0。task-256保留in_progress：待实际倍率恢复1再继续G2售卖、到期后G3收取并只按实际到账验收；不将G1成功等同收益已到账。
- 另两项只读候选未实施：waterwheel_tips1限额失败未归当日终态，约每10分钟重复必败请求，修分类可省请求但不新增水；orderMilestoneLedgerBlocked为本地旧dayKey自锁，今日无可领里程碑、仅潜在预防，需单独安全方案。低水停滞是今日水轮60/60、免费水2/2、VIP已领、自然恢复供给上限，不是新bug；不用元宝买水/材料，也不盲增升级预算。

## 2026-12-26 19:00前后 回合51：修复已观测确定性限额拒绝仍重复重撞的分类缺口

- 提交 `4a0ebc5`（`work/video-share-line.mjs` +1/-1、`work/video-share-cooldown.test.mjs` +69）：现有CLAIMED终态白名单追加精确词元分支 `waterwheel_tips1`（前不能接字母数字下划线连字符、后不能接字母数字下划线连字符）。实机最新日志里share9返回此码“已达到领取上限”却落unknown，10分钟冷却后又发必败请求；修后归claimed并冷却到当日重置，不增加请求也不表示奖励到账。
- 先红后绿：新增/旧共11条cooldown测试，旧实现2红（正例与冷却不重发）→修后11/11；加claim-cache5条共16/16；lead独立复跑同16/16、node check/typecheck/diff-check exit0。回归明确锁定更长编号/前缀字母/连字符/下划线/tips2/tips0/quota_exhausted等仍unknown10分钟，旧freeWater/中文/code12行为保持；未改请求、默认、缓存结构、额度或账户状态，未加载runtime/请求/主号。
- 待实机：新码尚未加载到运行worker；计划下一次受控常规重启（花架G2倍率恢复后）自然带入，观察若share9再次出现waterwheel_tips1应转当日claimed、不再每约10分钟重试；在实机读到不再重撞前只称离线通过，不称实机验收。花架G1成品12仍待续G2/G3，无收益提前入账。

## 2026-12-26 19:01–19:18 回合52：video-share终态修复实机验收（一次拒绝后当日不再重撞）

- 受控加载 `389fd42`（业务码同`4a0ebc5`）：自然cycle30 loopSleep后同PID仅测试号graceful停，exit0/189ms/非extended、无active/legacy、guard clean。首次仅测试号启动HTTP409/startup-not-ready、thread29 exit1且只到monthFlowerAuto done/action none/requestAttempted=false；确认无worker/状态未变后官方重试一次成功，thread30 ready 11:03:36Z，PID不变、env/pin/settings均未改。此为启动异常但未形成业务请求或状态变化，最终健康。
- **实机验证通过**：cycle1在19:03:36Z share9出现一次 `videoShareClaimFailed`（waterwheel_tips1），随即 `videoShareClaimCooldown kind=claimed`、cooldownMs=17820000（297分钟），直到本地次日00:00:36Z。cycles2–21共20次只记冷却内跳过；旧unknown10分钟窗在19:13:36Z届满后，c16–21（19:14:09–19:17:39Z）仍全部直接skip、无重发；首拒至末次判定14.05分钟，share9 ClaimFailed始终=1。另一份share14失败按自身旧冷却照常，未混计。
- 终检thread30/PID15204仅测试号running、主号stopped/legacy0、API ok/cycle21、cycleError0、healthy、guard各false/pending null；设置pin null/false、两号完整哈希匹配原基线。全程未额外业务请求；资源常规增长到金币153610、元宝1287、水0、珍珠11940、花坊币749、建材0（变化来自正常运行worker，不计本次修复收益）。G1成品300206×12仍在库、两格空、Sell/Collect业务仍0；双倍active至22:40:21/multiplier2，G2继续冻结待续。
- **解锁当前双倍真实收益**：常规worker把双倍续期到22:40:21，若机械等倍率1才上架，会浪费可确认的2倍收取机会。提交 `f986e7a`：受控花架门增加官方env `FLOWER_RACK_ALLOW_DOUBLE_GOLD`，仅字符串`1`显式opt-in；默认仍严格倍率1/非双倍。opt-in只接受一致状态 active=true且multiplier精确2，或active=false且精确1；不一致/非法值全部拒绝。只改门及聚焦测试（+142/-5），新增5条TDD红4→绿，聚焦31/31、相邻4文件40/40，lead独立重跑31/31、node check/diffcheck过。未改普通worker/价格计算/请求预算/配方。下一步受控G2 sell及到期G3 collect都显式带opt-in，按真实到账（期望双倍3864但不提前计）验收。

## 2026-12-26 19:40–21:42 回合53（续）：单架轮实收3864到账；顺双倍再做两架24件受控轮

- **单架轮完整闭合**：G2于19:49:17在双倍active2时上架1格12件成功（唯一sell业务1，队列4/5，设置pin事后恢复、常规worker不带optin重启）。到期20:37:17；常规worker无人工G3即自行到期收取一次，20:39:09Z核对rack1空、金币154604→158468，实收 **+3864（2倍）**，日志唯一recvSellMoney{rackId:1}成功；G3手动业务0。整轮make/sell/collect业务各1=3，双倍门显式opt-in实机验证成功，默认严格路径未改。
- 常规worker的G2首次操作细节：设置pin POST首次If-Match少引号428未改状态，按协议单次重发200；首次子进程沿用常规stopped标记statusDir本地退出零网络，改全新隔离statusDir后唯一实际sell成功。均未形成额外业务请求/账号状态破坏，如实保留操作教训。
- 因当前双倍仍有效且库存三花各约1970，紧接授权再做一轮历史验证的两架24件：实际HEAD b7c2326（业务同570e852）。G1 make一次成功（首次选错可执行仅本地383ms零登录，改官方bundled Node后唯一实际）：队列4/4（同步3+make1）、约12秒、库存0→300206×24、三花各−24（1971→1947、1974→1950、1978→1954）、金币158468/元宝1290未变；恢复pin并重启常规thread33。
- G2 sell一次成功：队列4/4、约12秒，仅 `sellOneKey` 1次，库存24→0；rack1/rack2各selling12件，sellStartTime 20:53:58.628/20:53:58.634，到期分别21:41:58.628/.634（早于双倍止22:40:21约58分钟）。恢复pin rev118/完整hash基线、常规worker thread34不带optin运行cycle1健康；卖后gold158804（较早一时刻158468的+336为常规种花经营，非花架到账）、元宝1290未变。
- 本轮到G2累计花架业务make1+sell1=2，collect待到期。若到期双倍仍有效且每架自动/受控收取各1，期望总到账2×3864=7728；若届时倍率1则按2×1932=3864。两者都只在实际金币delta验证后记账，当前花架应收未计。
- **两架G3到账闭合**：到期 $t=13:41:58Z后只读watch看到两架先collectable未到账；随后常规worker thread34在cycle70（约13:43:02Z）自动各收一次，日志恰两条 `gs.flowerRack.recvSellMoney{rackId:1/2}` err null，outext分别为收取花架1/2金币（2倍）；两格空、成品[]，金币160052→167780，**实收+7728**，GoldReceivedCount2/Failed0/cycleError0。手工G3从未启动、无重发。整轮花架业务4次=make1+sell1+recv2，全预算内。
- 最终13:43:31Z常规thread34/PID15204健康：仅测试号running/active/legacy0、主号stopped；guard无异常、summary ok/cycle70；金167780、元宝1290、水0、珍珠12185、花坊币760、建材0，两格空成品0；设置rev118/pin null/auto=false/完整hash回原基线，主号哈希未变。G1到G3期间常规经营另贡献+1584金币（158468→160052），不计花架收益；最终gold含普通与花架实收。双倍仍有效至22:40:21，库存三花仍足，后续可评估再受控做，但不再本轮加码。

## 2026-12-26 21:46–22:41 回合54：第三轮两架24件赶在双倍末段实收+7728，双倍窗自然结束

- 前置raw金167780/元宝1290、三花1989/1991/1995、成品0两格空、双倍active至22:40:21/multiplier2。受控round为已验收两架24件路径：G1 make唯一业务1，队列4/5、间隔3003/3010/3015ms、exit0约12秒；成品300206×24、三花各−24（即时1965/1967/1971，之后常规worker种植收获变动不混记），金/元宝未变，立即恢复pin/常规thread35。
- G2 sell于13:49:58Z上架两架各12件，队列4/5、唯一业务sellOneKey1、exit0约12.3秒；库存24→0，金币仍167780，立即恢复pin并启常规thread36。到期14:37:58Z早于双倍止14:40:21约2分23秒，已接近窗尾，不能保证但以实际为准。
- G3常规worker自动收取：14:39:50 raw cycle71两架empty、金168326→176054，实收 **+7728**；当时双倍active=true/multiplier2、距失效约31秒，日志两条recvSellMoney各rack1/rack2 err null、outext（2倍），GoldReceivedCount2/Failed0。无人工G3发送/无重发。整轮花架业务4次=make1+sell1+recv2，另有等期内普通收入+546（167780→168326）未混入花架收益。
- 最终14:41:18Z thread36/PID15204仅测试号running、主号stopped/legacy0、summary ok/cycle73、guard无异常；两格空/成品0；金176054、元宝1290、水0、珍珠12280、花坊币763、建材0；test rev122/pin null/autoSelect false/完整hash基线76bd899a4ed9、main原hash未变。双倍自然到期现在active=false/multiplier1。当天已核实花架三轮实收：普通单架3864 + 双倍两架7728 + 双倍两架7728 = **19320金币**（只按实到账）；不自动继续下一轮，待自然倍率与预算再定。

## 2026-12-28 11:09–13:55 回合67：自然续至15:08，R37–R39三轮各实收+7728；恢复pin两次fetch失败与有限恢复

- 续期与边界：上窗eTime本地11:08:23.947到期后，常规程序自然续至15:08:58.672（eTimeMs1798441738672），安全截止14:18:58.672；root于11:09:35首读新双倍active/剩余约3h59m，代理11:11:04精读时距安全截止约187.47分。全程health healthy/unhealthy0、trusted true；11:09首读金500052比上回合终态498996多1056，系两回合间普通变化未计花架。初始授权R37–R40最多四轮，每轮实际唯一sell start须早于安全截止并实时余量≥5分钟；R39恢复异常后收紧不再开R40。
- R37（1/4）：G1 thread105自然停后唯一make 03:12:21.914→03:12:33.997Z dur12083ms exit0/stderr0，队列间隔3011/3013/3007ms、上限5、summary make1/made24/failed0；材料3122/3118/3122→3098/3094/3098、成品24，pin254→256恢复。G2线程106唯一sell 03:13:55.315→03:14:07.312Z dur11997ms exit0/stderr0，实际sellOneKey start03:14:07.050Z（早安全截止约184.86分）；两架sellStart03:14:10.990/.997Z、到期04:02:10.990/.997Z；pin256→258恢复。G3 thread107 cycle70常规自动收，两条recvSellMoney errnull/2倍、summary action2/goldReceived2/failed0/cycleError0；watch04:03:30Z金503064→510792，花架**+7728**，普通+3012（836+448+576+576+576）另计。起点500052→终510792 Δ10740。guard4134样本healthBad0/inFlight20正常/其它0。
- R38（2/4）：thread108唯一make 04:05:09.197→04:05:21.163Z dur11966ms exit0/stderr0，队列间隔3013/3008/3009ms，材料3138/3128/3136→3114/3104/3112、成品24；pin258→259正常成功。make后restore首次在pinOp内抛TypeError: fetch failed，04:05:42.892Z只读GET见rev259 pin300206/auto=false/synced、runtime0、成品24在、raw健康；确认首次未提交后04:06:48.029Z官方restore rev259→260成功，随后仅官方start thread108。此为收紧前按恢复安全基线所作的第二次restore尝试；业务未重发。G2唯一sell 04:09:14.529→04:09:26.690Z dur12161ms exit0/stderr0，实际start04:09:26.417Z（早截止约129.54分）；两架sellStart04:09:30.470/.478Z、到期04:57:30.470/.478Z；pin260→262恢复。G3 thread109 cycle71常规自动收，两条errnull/2倍，summary action2/goldReceived2/failed0/cycleError0；watch04:59:39Z金513300→521028，花架**+7728**，普通+2508（448+202+812+192+672+182）另计。起点510792→终521028 Δ10236。guard4278样本healthBad0/inFlight20正常；另有1个孤立瞬时invalid=true@04:10:52.445Z、pendingSettlement=null，当时及随后raw health healthy0/trusted true，迅速恢复、终检无挂起。
- R39（3/4）：thread109自然停后唯一make 05:00:09.662→05:00:28.308Z dur18646ms exit0/stderr0，间隔3007/3011/3007ms，材料3153/3157/3145→3129/3133/3133、成品24，pin262→264恢复。G2唯一sell 05:01:34.347→05:01:46.209Z dur11862ms exit0/stderr0，实际start05:01:45.977Z（早截止约77.21分）；两架sellStart05:01:50.128/.136Z、到期05:49:50.128/.136Z；pin264→265已提交，但恢复基线调用在pinOp内再抛TypeError: fetch failed。立即只读GET见rev265仍pin300206/auto=false/synced、runtime running0、guard/health正常、两架selling仍在，确认未恢复。按lead指示跨8秒5次只读GET均仍pinned，再授权仅一次官方恢复POST：05:03:49.640Z返回HTTP200 committed/applied=true、rev265→266 pin null/false/synced/hash回基线；确认guard/health正常且runtime停止后仅官方start thread111（05:04:19.505Z，ready05:04:26.141Z），未手工收、未重发业务、未重登。G3 thread111 cycle68常规自动收，两条recvSellMoney errnull/2倍，summary action2/goldReceived2/failed0/cycleError0；05:50:27Z金522212→529940，花架**+7728**，普通+1184（384+224+576）另计。起点521028→终529940 Δ8912。恢复后guard3991样本healthBad0/inFlight18正常/其它0。R40无任何pin/make/sell/start。
- 回合67核账：三轮花架实际到账3×7728＝**+23184**，普通非花架3012+2508+1184＝+6704，自回合首读500052→529940总增29888＝23184+6704。此前累计已核实274344（普通单架3864＋35轮双架双倍270480）；现累计已核实花架实收 **297528金币**＝普通单架3864＋**38轮**双架双倍293664，只计实际到账。
- 预算与业务安全：三轮各4业务＝受控make1+sell1、常规自动收两架recv各1，共12业务；3次make与3次sell均only once、exit0/stderr0、队列4/上限5/间隔≥3秒，summary失败/cycleError全0；无业务重试、无重发、无手收，无奖励/购买/升级；主号全程stopped零操作。设置写共14次pinOp调用：12次确认到达并提交成功（版本连续增12、回读synced），2次恢复调用抛fetch failed且经只读GET确认未提交；客户端无法区分失败在初始读、POST或回读，故确认成功设置POST=12、实际dispatched可能12–14，无成功写入被重试。官方stop/start各6次HTTP200；唯一额外恢复POST是R39明确授权的基线恢复，成功一次。
- 隔离网络异常结论：本窗确切2次TypeError: fetch failed，均发生在pinOp恢复基线阶段（R38 restore1、R39 restore2）；根因未知，不可断言必是只读失败，也无证据表明上游业务拒绝。最终GET确认失败尝试未提交、业务结果已在，先只读核对再有限恢复成功。代理中途曾误报“R38两次/共三次”“pin1失败”等，经只读取证更正：R38 pin1正常成功、本窗实际2次均restore；永久记录以更正后为准。需单独立项评审受控写响应丢失时的幂等/核对/恢复边界，本轮未改业务代码或加自动重试。
- 最终只读（代理05:54:12Z/raw本地13:54:02；root 13:55:30独立复核）：gold529940、yuanbao1379、pearl18520、flowerShop1057、building0、artifact[]、两架empty/num0，三花3165/3168/3164；water代理快照0、root稍后自然1，属普通波动不归花架。thread111/PID15204 running1/active1/legacy0、ready/正常loop；raw healthy/unhealthy0、trusted true、clock retained-server-baseline；API ok、cycleError0、automationStopped/loopError null、guard invalid/breached=false且pending全null。test rev266/pin null/auto false/synced/hash前缀76bd899a4ed9；main rev13/hash前缀81917dcd5cc4未变。双倍仍active至15:08:58但已无新轮授权，不下新增业务。
- 健康与诊断：三轮等待guard共4134+4278+3991＝12403样本，healthBad0、trusted未变false；正常harvest in-flight invalid共20+20+18＝58样本均自行清除；唯一其它异常是R38孤立guard invalid且pending null，已恢复无持久挂起。waterStateTrace全期只读重扫313文件/61425条均21字段、bad0、无err/fail/fatal/exception/stack；按旧eligible口径31094（较上轮26797+4297，其中本轮6个新/普通日志3590、旧活动日志继续增长707），六个受控once输出stdout的waterStateTrace均0条。
- 披露与未验缺口：最终只读核验中工具输出一度带出一项runtime.stop内部标识原值，复查目录枚举又在一次工具输出带出无关runtime/tmp备份及runtime/logs目录名数字串；代理称均仅工具回显一次、未复述写入文档/报告/最终答复，但harness可能记录轨迹，不能保证未持久化，需继续处置。无新业务代码或默认开关；持续业务码5000零额外请求熔断仍为Draft，自动重登/恢复不称已验证；VIP自动用卡礼包正例、月花跨月自动激活、自然升级分享回写等未验缺口同前。
## 2026-12-28 19:00–20:15 回合71：用户报告驱动的三处网页显示修复、两号余额核对与游戏圈静态侦察；无新增授权花架轮次

- 范围：回合70后安全截止已过，未授权R44或任何新一轮。用户确认本人开启主号后，两号均running；live-preflight在收到更正前尚未发送任何stop，更正后仅只读报告未写。主号用户自行运行产生的数字不计入测试号自动迭代累计；截至档案时累计已核实测试号花架实收仍328440，未新增。
- 用户问测试号花坊币为何没涨：root只读旧worker日志，50次顾客订单动作中48次按官方按钮“暂时没货”拒绝（41次同时缺有效花艺品与花材库存、6次缺有效花艺品、1次缺花材）、1次制作、1次完成。唯一完成订单在17:43:10.042Z请求成功，奖励花坊币1；状态在17:43:11由1085→1086。回合69此前把这项笼统列在普通变化不准确：金币普通+192不变，花坊币+1应单列为顾客订单奖励。状态数据不是完全没更新；后续大量拒单所以不继续涨。
- 用户要求核查主号花坊币未涨还是没显示：只读其近期状态/日志，不操作账号。18:59:27实测花坊币2578；19:11:14为2596；19:16:27升2599。19:17:06原始JSON、资源字段、生成的HTML/MD都已是2599。主号前段日志7次制作+7次完成、1次拒绝；后续运行截至19:17:27共4次制作+4次完成、1次拒绝，共11次完成。数据侧已更新；之前看到旧数属页面摘要缓存未刷新。
- 操作日志只显经验/漏资源（本地提交`1db7c6e`）：root调用真实只读日志服务复现，主号19:16:17“完成顾客订单”仅“经验+831”，测试号19:32:38仅“经验+226”，花坊币到账未挂效果；花架收款则写“无可见资源变化”。根因是日志转人话规则只附少数字段。修复仅消费现有日志：顾客订单成功完成按同cycle/step的reward附“花坊币+N”（每笔一次）；升级成功按已确认前后实测附金币/花精；免费水滴仅synced附前后值；无可靠记录改“资源变化未记录”，不再冒充无变化。未改业务生产端或补发请求。修复后root用独立进程解析真实日志，主号19:47:06“经验+880，花坊币+2”、测试号19:40:22“经验+113，花坊币+1”。花架金币仍无逐笔实测字段，继续诚实写未记录，待另立项评估观测字段。
- 主页状态摘要不自动更新（本地提交`e55a374`）：5秒refreshLive只取runtime/操作日志，state.status仅打开/切号/离线恢复/手刷时全量读，导致摘要停在旧数。前端在稳态每tick串行多一次不带full/guard的轻量status GET并带ETag（304不重绘），响应profileId/资源/land校验通过才换摘要；失败/畸形保留旧值旧ETag；切号代际防串号。仅静态前端，刷新页面加载即生效，无需服务重启；未做真实浏览器观察，验收M1留人工。
- 网页花瓶设置实际文本（本地提交`f2e58a9`）：原下拉已有花瓶+花材名，但显示以数字artId开头（如301006【收益】(天青瓶+红玫瑰…)）；按用户“不是数字而是实际文本”最小改为名称在前“天青瓶+红玫瑰…【收益】”，option value/保存仍原artId、后端/默认/请求未改，纯数字/未知名才降级显示“名称未收录（编号…）”。未做真实浏览器截图，页面刷新后采用。
- 游戏圈直播福利只读侦察（本地提交`8115bbc`，仍待实际页面）：仓库无现成直播福利/兑换码实现，最新客户端静态只有游戏圈/直播预告/粉丝福利/官方直播入口，链接可能经渠道SDK外开。因两号在用户授权运行中，未切测试号浏览器登录；目标页标题、当天时间窗、码数/有效期/绑定要求都未实际见到。公开官方历史文章（2025-11-03）称每晚19:00–23:00四轮限时通码，首码当天可用、后3码各15分钟；这是旧文，不能证实用户听说的19:30/20:30各两码或2026-12-28当天规则。现阶段不自动领取/兑换、不绕登录/风控。
- 验证与风险：操作日志3测试文件53/53（新增效果14/14）；主页4前端文件79/79，npm run check语法760、类型致命0；花瓶新测5/5及11文件回归139/139、check语法759致命0。操作日志新后端规则须控制进程重载后运行接口才采用；主页修复刷新页面即加载，花瓶同样需刷新。均未实机/真实浏览器验收，不冒称已在当前窗口显示。子代理game-circle-recon读取运行标记时自写脱敏疏漏，工具回显泄露两号完整profileId/本机目录/runId；仅内部工具输出，本档/正式报告未复述，可能进入会话轨迹，隐私缺口仍高危。

## 2026-12-28 18:20–18:45 回合70：两项离线修复经复核提交（保护状态一致快照、CLI脱敏第二小批），无新增实机业务或收益

- 回合69末安全截止18:20:07已到，此后未再授权任何实机业务写，金566767、累计已核实花架328440不变；既有测试号常规worker照常运行，只读和离线测试不占游戏请求预算。
- 隐私第二小批（task-255，本地提交`7b1b735`）：log-retention非法keep/顶层失败只输出固定类别码、成功保持原结果；利润分析成功输出去除outputPath/inputs.file/未知字段并只留短十六进制dataVersion，失败只安全JSON，业务计算不变。lead独立复跑目标及首批相关26/26通过，npm run check语法757、类型致命0；未读取真实runtime数据、未跑真实利润计算成功路径（注入runner验证投影），旧日志和其余CLI面未全清。
- 保护状态观测一致性（task-228，本地提交`f8b97a6`）：新增只读getObservationSnapshot同批捕获pendingSettlement/rearm/recovery并以同批pending重算state；GET从四次独立getter改一次快照，强制从磁盘重新投影以清构造期缓存遗留。未改invalid/breached/block/结算/清除判定、持久化格式或已有getter语义，未新增写。
- 验证边界：新交错测试先红5/5后绿5/5；lead独立复跑新测及10个经验保护直接相关文件91 tests/88 pass/3 fail，3条对应已登记既有红（atomicity1、guard view2），无新增红；npm run check语法758文件通过、类型致命0/基线0，diff-check通过。仅是离线修复，未重启服务/worker加载，不称实机通过或根因已修；恢复pin响应失败与实机观测验证仍待后续。

## 2026-12-28 17:19–18:17 回合69：R43一次授权四写首试成功并到账+7728；并行完成恢复根因调查与首批CLI安全输出修复

- 边界与授权：回合67–68的恢复异常后不自动续轮。回合69于17:19:46本地只读确认cycle85、health healthy/unhealthy0、trusted、两架empty、金558847，双倍eTime仍19:10:07.505、安全截止18:20:07.505，余约60分钟；仅单轮新授权R43，强制实际sell start早于截止并留≥5分钟。R44未授权且零动作。
- R43执行（四次设置写全首试HTTP200 committed/applied，无fetch失败无重试）：旧thread115官方stop exit0计数0；pin rev278→279 at09:22:14.422Z；唯一make run09:22:34.027→09:22:46.086Z dur12059ms exit0/stderr0/stdout5264B，请求started09:22:45.841Z dur67ms ok，成品24/两架空/made24 failed0 cycleError0，金未变。restore1 rev279→280 at09:23:07.082Z；仅官方start thread116后自然真实周期raw17:23:41 artifact24、健康；官方stop thread116 exit0计数0。pin2 rev280→281 at09:24:04.582Z；唯一sell run09:24:26.382→09:24:38.466Z dur12084ms exit0/stderr0/stdout5262B，实际sellOneKey started09:24:38.205Z dur91ms ok，早于cutoff余3329300ms≈55分29.3秒；两架selling各12件300206，sellStart09:24:42.889/.896Z，expiry10:12:42.889/.896Z；summary shelved2 failed0 cycleError0。restore2 rev281→282 at09:25:05.382Z，guard invalid/breachedfalse、armed=ceiling20、pending全null、raw健康/授权正常/runtime stopped后仅官方start thread117（PID15204，running1/active1/legacy0/ready）。主号全程stopped零操作，无手收或额外业务。
- 到账与核账：10:12:51Z只读见raw18:12:50 cycle67两架collectable金559039；10:14:25Z见raw18:14:24 cycle70两架empty、artifact[]、金566767。thread117共70周期日志，cycle70两条recvSellMoney rack1/2均双倍/err=null，唯一非零summary action2/goldReceived2/make0/shelve0/failed0/cycleError0，全周期错误合计0。花架常规自动收**+7728**。R43窗口pre558847→566767 Δ7920＝7728＋普通192（唯一一笔+192@09:43:12.135Z raw17:43:11 cycle26，花坊1085→1086）；无其它金币增量。此前至R42累计花架320712（41轮双倍）；R43到账后累计已核实花架实收 **328440金币**＝普通单架3864＋**42轮**双架双倍324576，仅计实际到账。R37–R43连贯总账：500052→566767 Δ66715＝花架7×7728=54096＋普通12619。
- R43健康终检：等待guard样本4151，正常harvest期间invalid+pending in-flight17，healthBad0/otherGuardIssues0/anomaly=null，本轮无孤立invalid复发；累计孤立异常仍仅R38/R42两次。代理终检18:15:00 cycle71金566767、元宝1391、水1、珍珠18955、花坊币1086、建材0、两架empty/num0、成品[]；health healthy/unhealthy0、trusted true、clockSource retained-server-baseline；guard invalidfalse/breachedfalse armed/ceiling20 stateRev15588 pending全null；summary/risk cycleErrorCount0、hasAutomationRisk false、login normal。root18:16:35独立raw复核金566767、healthy/trusted、两架empty一致。test rev282/pin null/auto false/synced hash前缀76bd899a4ed9复算基线，主号rev13 hash81917dcd5cc4未变、stopped。双倍仍显示active但安全截止已过，不再发业务。waterStateTrace全扫319日志67244条每21字段bad0，R43两次受控stdout trace0/stderr0。
- 并行只读根因调查（restore-rca，task-228 completed rev92；完整证据与步骤见 [pin恢复可靠性方案](<docs/specs/2026-12-28-pin-restore-reliability/plan.md>)，Draft，未改控制/业务代码）：现有浏览器设置客户端POST无应用超时，GET有10s超时/≤4次对账；仅事务回执在新鲜GET证未应用且基准未变时同ID重放一次，而本次临时pinOp仅人工恢复，不可冒称采用该机制。四次失败已证客户端TypeError且版本未增未提交，失败在初始读/POST/回读及底层cause未知；服务无请求级耗时日志，不能归因服务超时/CAS冲突/guard。guard孤立最吻合只读GET先后取state与pending导致撕裂：首次见临时pending→invalid=true，worker完成删pending→随后getter为null，下次读取自愈；R42异常落cycle61窗，内有26次正常harvest、blocked0、error0（邻近正常不等于瞬刻在途，不能排他证明）。建议先固化恢复步骤与白名单阶段诊断，再评估受控的CAS幂等恢复/guard快照一致性，业务写永不自动重放。
- 并行隐私整改（privacy-auditor）：审计发现[巡检运行健康脚本](<work/monitor-run-health.mjs>)直出日志路径/原始错误样本，官方版本/查询与[停止脚本](<work/automation-stop.mjs>)等直接输出原始错误/响应正文，现有脱敏是选择性过滤而非默认白名单。Lead复核并本地提交 `d366186` `fix(privacy): constrain operator output and error projections`：新增 [safe-operator-output.mjs](<work/system/safe-operator-output.mjs>) 白名单错误/版本/健康投影，接入上述四个入口及合成哨兵测试，规格见 [safe-operator-output](<docs/specs/2026-12-28-safe-operator-output/plan.md>)。未改账号/控制协议/默认开关/依赖、未联网或读真实runtime。Lead独立复跑目标三文件19/19、停止收尾相邻8/8、`npm run check` exit0（语法756文件、类型致命0基线0）、`git diff --check` exit0；未声称全仓全量业务测试通过。后续log-retention/利润分析等输出边界留待分批；治理不覆盖临时命令纪律，审计期间一次正则工具报错曾回显本机路径类型、未复述未写入文件。

## 2026-12-28 14:00–17:14 回合68：R40–R42三轮各实收+7728；自然升级19→20同轮回写实机通过；恢复响应失败与孤立guard无效再现

- 重评与授权：回合67因R38/R39恢复pin响应异常取消R40，当时累计R37–R39花架实收297528、终态金529940。回合68本地14:00:18只读见raw cycle81对应14:00:02 healthy/unhealthy0、trusted true、guard正常、两架空，双倍active至15:08:58.672、剩余1h08m53s，距安全截止14:18:58.672尚有18m40s。故独立另授权仅R40一轮（本窗第4轮），强制唯一sell实际start早于14:13:58.672留≥5分钟，任何pin/恢复/业务网络异常或guard异常即停且不自行重试；该授权不追溯改变回合67结论。
- R40执行（均首次尝试成功、无重试）：06:06:41Z官方停旧thread111 exit0；pre raw14:06:40 cycle90金530344、元宝1381、水0、珍珠18544、花坊币1059、建材0、两架empty成品0、双倍active/mult2/eTimeMs1798441738672（本地15:08:58.672Z）。06:07:05.709 pin rev266→267；唯一make 06:07:05.709→06:07:17.799Z dur12090ms exit0/stderr0，成品24、两架empty、makeAction1/made24/failed0/cycleError0，金未变；restore rev267→268 at06:07:30.694，随后仅官方start thread112；自然周期raw14:07:44 cycle1有成品24两架empty，06:07:52.020官方stop exit0/counts0。06:08:03.914 pin rev268→269；唯一sell 06:08:03.914→06:08:16.017Z dur12103ms exit0/stderr0，两架selling各12件300206，sellStart06:08:20.056/.063Z，expiry06:56:20.056/.063Z；summary shelved2/failed0/cycleError0。
- R40上架硬截止实测：child队列最后gs.flowerRack.sellOneKey实际startedAt06:08:15.770Z，dur87ms/oktrue；硬cutoff=eTimeMs−50m=06:18:58.672Z，余642902ms≈10分42.9秒≥5分钟，满足新授权。随后restore rev269→270 at06:08:27.954首试HTTP200 committed/applied/synced，guard invalid/breached=false/pending全null、raw健康权威正常；仅官方start thread113（started06:08:46.299、ready06:08:52.936、PID15204、running1 active1 legacy0），desired测试running/主号stopped。无手收、无业务重试、无自动重登或额外重启，R41未授权。
- R40到账：watch raw14:56:34 cycle67两架collectable金531334；raw14:56:45 cycle68两架empty金539062。thread113全68周期日志唯一非零summary cycle68为action2/goldReceived2/make0/shelved0/failed0/cycleError0；两条recvSellMoney对应rack1/2、双倍结果、err=null。两架常规自动收实际到账**+7728**，全周期错误0。
- 核账：R40窗口pre金530344→539062 Δ8718＝花架7728＋普通990；普通两笔+606@06:12:17.967Z cycle6、+384@06:49:17.590Z cycle59。连接上一轮R39终529940→539062 Δ9122＝花架7728＋普通1394，其中404为两轮结算间隔既有常规收入，不计R40起跑窗，但计入本回合四轮总账。**R37–R40四轮**：首读500052→539062，总Δ39010＝花架4×7728=30912＋普通8098（3012+2508+1184+1394）。回合67此前已核花架297528（普通单架3864＋38轮双架双倍293664）；R40到账后累计已核实花架实收 **305256金币**＝3864＋**39轮**×7728=301392，仅计实际到账。
- 健康终检：R40等待guard样本4085，healthBad0，inFlightInvalid23均正常harvest短暂且清除，otherGuardIssues0。代理终检本地14:58:05 cycle69：gold539062、yuanbao1381、water1、pearl18625、flowerShop1064、building0、artifact[]、两架empty/num0、成品[]；health healthy/unhealthy0、trusted true、retained-server-baseline；guard invalidfalse/breachedfalse/pending全null，risk cycleErrorCount0/loopError null/hasAutomationRisk false，runtime健康PID15204仅测试号。root本地14:59:34独立复核金539062、healthy/trusted、两架empty；water2/pearl18630为之后自然波动，金未再增。
- 设置/轨迹：test rev270 pin null auto=false synced/hash前缀76bd899a4ed9复算与基线一致；main rev13 hash81917dcd5cc4未变且全程stopped零操作。R40所有4次设置写（2次pin+2次restore）首试HTTP200 committed/applied，无fetch失败或重试；回合67两次恢复失败根因仍未明。waterStateTrace全扫描315日志62856条每条21字段bad0无异常字段；本轮新增受控stdoutwaterStateTrace均0、stderr0。
- R41新窗口背景：前窗eTime本地15:08:58.672到期后常规程序再自然续至19:10:07.505（eTimeMs1798456207505），root15:11:51见health健康/trusted、两空、金539062；新窗原授权R41–R44最多四轮，但R41恢复异常后停其余轮，实际只执行R41、R42。R41起跑时于07:13:28.734Z见当时常规thread113自然loopSleep并官方stop exit0；07:13:40.134Z pin rev270→271；唯一make 07:13:40.136→07:13:52.097Z dur11961ms exit0/stderr0，成品24。紧接restore1抛TypeError: fetch failed；07:14:05.700Z只读GET见rev271仍pin300206/auto=false/synced、runtime stopped、guard正常、raw健康/可信，确定未提交。五次GET（07:14:53.434至07:15:01.548Z）仍rev271；经lead明确有限授权仅一次recovery POST 07:15:22.686Z HTTP200 committed/applied rev271→272 pin null/hash基线。之后继续同一轮G2：07:15:46.179 pin272→273，唯一sell进程07:15:46.181→07:15:58.226Z dur12045ms exit0/stderr0，实际sellOneKey start07:15:57.969Z dur91ms，距cutoff10:20:07.505Z余约184分10秒；两架sellStart07:16:02.393/.400Z、到期08:04:02.393/.400Z（中途口算16:02已更正）。restore2 07:16:16.580Z rev273→274成功，仅官方start thread114，07:16:19.229Z started/07:16:25.713Z ready。G3未手收：thread114 cycle70两条recvSellMoney均双倍err=null、summary action2/goldReceived2/failed0/cycleError0；raw16:04:59 cycle70两空、金541396→549124，**花架到账+7728**。
- **自然升级19→20同轮回写实机通过**：R41期间thread114 cycle1仍skip level19；cycle2于07:16:38.697Z记录lastLevelUp fromLevel19/toLevel20/shared=true，levelUpShareRewardClaimPlan shareId4/ext.opType1/id20、reason=level-increased，claim ok=true/awarded=true/真实发奖且响应含$usrTot及taskTot/shareTot/statisticsTot；奖励提醒值金币1000元宝5水5。持久raw领取前water0、元宝1381，同一cycle获奖后本地环回/背包/权威数均读到water5且摘要浇水前5/65、自动用4后1/65，元宝随后1386，证明7b4a280成功分支在本轮立即采用新值、不是等下一轮刷新；金额按提醒+前后差分归因，原回包金额未落日志不冒称直接读到。ledger claim summary claimsToday1/remaining2/dailyLimit3/pendingnull、awardedtrue/errornull，仅一次领奖无重发；guard armed/ceiling自然19→20，R41共4135样本healthBad0/正常in-flight invalid25/otherGuard异常0，终态健康。验收勾选、progress/notes/atlas已回填并提交394f47b；此长期缺口关闭，不把同窗普通花坊币/珍珠等全归分享。
- R41核账：pre539062→final549124 Δ10062＝花架7728＋普通2334。普通逐笔+1576@07:16:48.284Z cycle2（含升级奖励提醒值的综合入账，不把全部1576归分享）、+182@07:25:33.642Z cycle14、+576@07:39:53.512Z cycle35。终态资源金549124元宝1386水2珍珠18735花坊币1076；thread114健康后继续常规。
- R42（最后一个实际轮）：R41稳定到账后16:12重评健康并单独授权仅R42；先前R43/R44保持未授权。08:17:53Z官方停当时常规thread114，至08:17:53.912Z确认；pin1 08:18:07.792Z rev274→275；唯一make 08:18:07.794→08:18:20.030Z dur12236ms exit0/stderr0，成品24。make后restore1首次又抛TypeError: fetch failed；08:18:32.829Z只读GET确认rev275仍pinned/auto=false/synced、runtime stopped、无在售、guard正常/health健康，未提交。五次GET 08:19:28.356–08:19:36.484Z均rev275；经lead明确有限授权仅一次recovery POST 08:19:51.737Z HTTP200 committed/applied rev275→276恢复基线。续同轮G2：08:20:06.849Z pin rev276→277；唯一sell08:20:06.850→08:20:18.999Z dur12149ms exit0/stderr0，实际sellOneKey start08:20:18.753Z dur96ms，距cutoff10:20:07.505Z余7188752ms≈119分49秒≥5分；两架sellStart08:20:23.309/.316Z、到期09:08:23.309/.316Z。08:20:33.207Z restore2 rev277→278成功，仅官方start thread115（08:20:35.949 started/08:20:42.513 ready）。未重复业务写、未手收。
- R42到账/核账：wait见raw09:08:44 cycle70两架collectable金551119、09:09:09Z见raw17:09:08 cycle71两空金558847；thread115全75周期唯一非零summary cycle71 action2/goldReceived2/make0/shelved0/failed0/cycleError0，两条recvSellMoney rack1/2双倍err=null，常规自动到账**+7728**。R42窗口pre549871→558847 Δ8976＝7728＋普通1248（+576@08:50:47.821Z cycle47、+672@08:54:49.921Z cycle52）。R41final549124→R42pre549871另有+747两窗间常规收入不计R42窗口。
- 回合68汇总结算（R40/R41/R42三轮）：起点14:00首读529940→final558847总Δ28907＝花架3×7728=23184＋普通5723（404间隔+990 R40+2334 R41+747间隔+1248 R42）。**R37–R42六轮**：首读500052→558847 Δ58795＝花架46368＋普通12427。累计已核实花架实收 **320712金币**＝普通单架3864＋**41轮**双架双倍316848，只计实际到账。
- R42孤立guard异常及终检：R42 wait共4029样本，正常harvest在途invalid+pending in-flight25（不混算）；09:02:12.405Z首次采到invalid=true、invalidReason为非空字符串（不输出原值）、breached=false、armed=ceiling20、stateRevision15412、pendingSettlement=null。当时raw仍healthy/unhealthy0/trusted/retained baseline，两架selling、worker运行。按lead指示不强停健康worker，仅继续只读：09:02:39.622→09:02:45.700Z连续6次GET恢复invalidfalse/breachedfalse/pending全null，stateRev15415；09:03:06后恢复采样至到账无第二次；cycle60确有收获活动完成但无证据证明该瞬harvest严格在途，仅记孤立异常，不冒充正常in-flight或持久故障。此为R38后同类孤立无效累计第2次，原因仍待查。
- 回合68终检（代理本地17:13:52/root17:14:01独立一致）：金558847、元宝1386、水1、珍珠18855、花坊币1085、建材0、artifact[]、两架empty/成品0；health healthy/unhealthy0、trustedtrue/retained baseline；guard最终invalidfalse/breachedfalse/pending全null/armed=ceiling20/stateRev15499，risk cycleErrorCount0/loopError null/guardBlocked false；thread115/PID15204 running1active1legacy0健康，test rev278 pin null/auto=false/synced/hash76bd899a4ed9，main rev13/hash81917dcd5cc4全程stopped零操作。R40设置写4次全首试成功；R41/R42各5次pinOp调用：4成功提交+1次restore响应失败未提交，均经lead单独授权一次recovery成功，无自动重试、无业务重发。waterStateTrace全扫描317文件65907条×21字段、bad0；受控once stdout无trace、stderr0。R43/R44零动作，当前窗不再授权。
- 风险/披露：本轮没有新业务代码、默认开关或测试改动；此前持续5000熔断仍仅Draft，自动重登未证明。代理为处理授权重建内部工具时再次发生至少三类回显：数字目录名、误用伪id引发的带本机用户名绝对路径报错、旧启动日志残留的数字标识/路径；只在内部工具输出出现，未写入文件、正式报告或用户答复，但harness可能记录工具轨迹，不能保证平台日志无痕。该隐私事故较上轮扩大，操作脚本必须先去掉原始对象/错误对象/目录名回显；本记录不复述原值。

## 2026-12-28 06:45–10:40 回合66：续至11:08后R33–R36四轮各实收+7728；额外一轮严格按实时安全余量授权

- 健康与续期：回合起点06:45:33 raw金465446、健康、trusted、两架空；旧双倍至07:07:11安全截止06:17已过，不追加旧窗。旧窗到期后常规程序于07:08:22自然续新，eTimeMs1798427303947＝本地11:08:23.947，新安全截止10:18:23.947，距当时约190.02分。监测期始终healthy/unhealthy0、时间权威trusted；guard仅正常harvest在途短暂invalid并自行清除，breached/pendingRecovery/otherGuard0，未复发code5000或重登。
- R33（初授权3轮之1）：G1 thread97自然停后唯一make 23:09:28.639→23:09:40.596Z，exit0/stderr0，材料3049/3111/3051→3025/3087/3027各−24、成品24；pin238→240恢复。G2线程98唯一sell 23:10:52.422→23:11:04.437Z，实际sellOneKey start23:11:04.203Z；两架各12件上架，sellStart23:11:07.655/.661Z，到期23:59:07.655/.661Z；pin240→242恢复。G3 thread99 cycle72常规自动收，两条recvSellMoney err=null/2倍，summary action2/goldReceived2/failed0/cycleError0；watch00:00:53Z金466134→473862，花架**+7728**，普通同期+688另计。起点465446→终473862，Δ8416。
- R34（初授权3轮之2）：G1 thread99自然停后唯一make 00:01:54.559→00:02:06.541Z，材料3072/3086/3070→3048/3062/3046、成品24，pin242→244恢复。G2 thread100唯一sell 00:03:19.593→00:03:31.511Z，实际start00:03:31.253Z（早安全截止134.88分）；两架sellStart00:03:34.805/.811Z，到期00:51:34.805/.811Z；pin244→246恢复。G3 thread101 cycle66自动收，watch00:52:45Z金473862→481590，花架**+7728**；等待期普通金币增量0。起点473862→终481590，Δ7728。
- R35（原授权3轮之3）：G1 thread101自然停后唯一make 00:54:05.234→00:54:17.562Z，材料3084/3086/3082→3060/3062/3058、成品24，pin246→248恢复。G2 thread102唯一sell 00:55:30.522→00:55:42.390Z，实际start00:55:42.141Z（早安全截止82.70分）；两架sellStart00:55:45.802/.809Z，到期01:43:45.802/.809Z；pin248→250恢复。G3 thread103 cycle70常规自动收，watch01:44:12Z金482146→489874，花架**+7728**；普通+556（01:22:26 +192、01:42:56 +364）另计。起点481590→终489874，Δ8284。
- R36（R35全部到账后仅追加这一轮）：09:46:30本地raw金489874、两架empty、healthy/trusted，距安全截止约31分53秒，另立一次性授权，不超原3轮。G1 thread103自然停后唯一make 01:48:43.318→01:48:55.284Z，材料3095/3098/3102→3071/3074/3078、成品24，pin250→252恢复。G2 thread104唯一sell 01:50:13.810→01:50:25.642Z，实际start01:50:25.371Z，早于硬截止02:18:23.947Z余27.98分；两架sellStart01:50:29.141/.149Z，到期02:38:29.141/.149Z；pin252→254恢复。G3 thread105 cycle66常规自动收，两条recvSellMoney err=null/2倍、summary action2/goldReceived2/failed0/cycleError0；watch02:38:57Z金491076→498996，其中花架**+7728**、同次同步普通+192另计；本轮普通合计+1394（G1→G2前+210、等待+576/+416/+192）。起点489874→终498996，Δ9122。不再追加第5轮。
- 回合66核账：R33–R36花架实际到账4×7728＝**+30912**；普通非花架688+0+556+1394＝+2638；自465446→498996总+33550＝30912+2638。此前累计已核实243432（普通单架3864＋31轮双架双倍239568）；现累计已核实花架实收 **274344金币**＝普通单架3864＋**35轮**双架双倍270480，只算实际到账。
- 预算与设置：每轮4业务（受控make1+sell1、常规自动收2），四轮共16业务；8次受控once全exit0/stderr0，每次队列4/上限5/间隔≥3秒，summary失败/cycleError全0；无手工collect、无重试、无补发、无重启/重登，主号全程stopped零操作。pin每次committed/applied/synced，最终rev254/pin null/auto false/hash基线前缀76bd899a4ed9；主号rev13/hash前缀81917dcd5cc4未变。
- 最终只读（UTC02:40:14，raw本地10:39:57 cycle67；root 10:44:35独立复核金、健康、架位一致）：thread105/PID15204 running1/active1/legacy0、activeTaskHealthy=true、API ok、moduleHealth healthy/unhealthy0、trusted true、guard invalid/breached=false且pending全null。终态金498996、元宝1377、水0、珍珠18142、花坊币1020、建材0、三花3113/3109/3105，两架empty/num0、成品[]。双倍仍active/mult2/eTime至本地11:08:23，安全截止已过，当前窗不再发新业务。
- 健康样本：续期观察1939样本无异常；四轮guard分别4179/4137/4096/4088样本，healthBad0，inFlightInvalid分别14/24/16/14均正常harvest短暂并清除，其它guard问题0。waterStateTrace验证期累计26797条、每条21字段，无err/fail/fatal/exception/stack键；R36受控stdout均0条。
- 缺口未变：未新增业务代码或默认开关；仍在Draft的反复5000拒绝熔断方案未上线，自动重登/恢复不称已证明；VIP有卡自动用卡/礼包正例、月花跨月与自动激活、自然升级分享成功回写等同前未验，当前收益不冒称全部资源覆盖。
## 2026-12-28 02:45–06:40 回合65：续至07:07，R29–R32四轮各实收+7728；落盘反复5000拒绝的熔断方案（未改码）

- 健康监测：旧窗03:06正常到期，03:07:10自然续active2至本地07:07:11.069（eTimeMs1798412831069），安全截止06:17:11.069。监测全程healthy/时间权威trusted，未复发code5000；受控轮中guard只见正常harvest结算瞬时in-flight，自行清除，不误当故障。
- R29：G1 19:09:01–19:09:14完成24件（三花2987/2995/2991→2963/2971/2967）；G2 start19:10:42.039Z（早安全截止186.48分），到期19:58:45；thread91 cycle71自动收，gold429511→437239实收**+7728**，普通+5888另计；起点423623→437239。
- R30：G1 20:00:47–20:00:59（3003/3003/3011→2979/2979/2987）；G2 20:02:23.870（早134.79分），到期20:50:26；thread93 cycle69自动收，gold439613→447341实收**+7728**，普通+2374；起点437239→447341。
- R31：G1 20:51:35–20:51:46（3013/3015/3011→2989/2991/2987）；G2 20:53:10.737（早84.01分），到期21:41:13；thread95 cycle69自动收，gold448271→455999实收**+7728**，普通+930；起点447341→455999。
- R32（安全余量够时另授权仅此一轮）：G1 21:48:05–21:48:17（3028/3039/3027→3004/3015/3003）；G2 21:49:46.017（早27.42分），到期22:37:49；thread97 cycle68自动收，gold457718→465446实收**+7728**，普通1719（G1→preG2+203，等待+384/+202/+930）；起点455999→465446。
- 四轮花架共**+30912**，普通非花架+10911（5888+2374+930+1719），自423623→465446总+41823。累计已核实花架实收**243432金币**＝普通单架3864＋三十一轮双架双倍239568。
- 预算：R29–R32每轮恰4业务（受控make1+sell1、常规自动收2），共16；8次受控once全exit0/stderr0、queue4/上限5/间隔≥3秒，summary失败/cycleError全0，无手收/重试/补发；pin全程committed/applied/synced并回null/hash。主号zero。
- 最终只读UTC22:40:27/本地06:40:16 thread97/PID15204：running1/active1/legacy0、healthy、trusted、summary ok、guard invalid/breached=false且pending全null、test rev238/pin null/auto false/hash76bd899a4ed9，main rev13/hash未变。资源gold465446/yuanbao1377/water0/pearl17745/flowerShop1010/building0，三花3037/3039/3043，两架empty成品[]；采样双倍仍active至07:07:11但安全截止06:17:11已过，不再追加当前窗。
- 水诊断纯搬迁累计运行21460条、每条21字段，无err/fail/fatal/exception/stack键；R32两次受控stdout0。
- 独立只读故障复盘与方案：code5000事件连续31周期166错误，多个模块每轮继续被拒；已写 `docs/specs/2026-12-28-session-rejection-breaker/plan.md`，建议先做不发额外请求的会话异常熔断（同轮≥3模块同响应签名≥5次+心跳/120秒旁证），自动重登只作默认关闭的后续高风险评审，不在本回合上线。调查中两次工具中间回显未完全脱敏，最终报告未复述，需登记评估。

## 2026-12-27 18:56–21:42 回合64：双倍续至22:57，R22–R24各实收+7728；VIP自然窗到点但卡库存0保守跳过

- 18:56旧窗到期后，10:58:28Z只读见常规无optin thread74已自然续期active=true/倍率2，新eTimeMs1798383435049＝本地22:57:15.049，安全截止22:07:15.049；首读距截止约3h8m46s后按预授权最多3轮。
- R22：G1 11:01:45.362Z成功24件（三花2751/2811/2747→2727/2787/2723）；G2 11:04:25.636Z（早安全截止182.82分），两架至11:52:27.6到期；thread76 cycle68常规自动收，gold356101→363829实收**+7728**，等待普通+404；起点355697→终363829。
- R23：G1 11:55:46.946Z成功（2773/2787/2771→2749/2763/2747）；G2 11:56:43.904Z（早130.52分），到期12:44:45.99；thread78 cycle71自动收，gold364587→372315实收**+7728**，普通+758；起点363829→终372315。
- R24：G1 12:48:43.681Z成功（2784/2787/2783→2760/2763/2759）；G2 12:50:07.789Z（早77.12分），到期13:38:09.99；thread80 cycle70自动收，gold373197→380925实收**+7728**，普通+882（G1→G2前476+等待406）；起点372315→终380925。
- 三轮花架共**+23184**，普通非花架+2268（含R21终态→R22前+224、R22/23/24分别404/758/882），自355473→380925总+25452。累计已核实花架实收**181608金币**＝普通单架3864＋二十三轮双架双倍177744。
- 预算与安全：每轮恰4业务，共12（受控make/sell各3＝6次once、每轮常规自动收2共6），各once exit0/stderr0/queue4上限5/间隔≥3秒，无失败/重试/手收/补发；所有pin committed/applied/synced并恢复null/false/hash基线。主号stopped全程零操作。
- 最终只读UTC13:40:13/runtime及raw21:42:12 cycle73：thread80/PID15204 running1/active1/legacy0、healthy、summary ok、loopError null、cycleErrors0、guard breached/invalid=false/pending各null；test rev206/pin null/auto false/synced/hash76bd899a4ed9基线，main rev13/hash未变。资源gold380925/yuanbao1331/water2/pearl15924/flowerShop955/building0，三花2795/2798/2794，两架empty成品[]。采样双倍active至22:57:15但安全截止已过，不追加当前窗；之后只读待是否再自然续期。
- 新水诊断纯搬迁运行累计：普通线程66–80共**9210条**waterStateTrace，每条21字段、无err/fail/fatal/exception/stack键；受控once stdout均0条，未见新代码异常。
- VIP自然窗只读观察（最终至23:15:46）：20:00–23:00窗口已到且within=true，但全过程cardCount0、vipActive=false、giftClaimedToday=false；use尝试/成功/失败/未知均0，gift累计仍1/1为12-25旧记录、lastSuccessDay12-26，pending全程null；lastRound在窗内持续skip/no-card、出窗后skip/out-of-window；追踪9个轮转日志bagUse=0/rchgRecv=0/vipTokens=0。窗口内20:48–20:51 R24受控停启及22:43–23:06降级均未出现VIP请求、补发或计数变化。结论：**窗口已到但无卡前置阻断，未实机验证自动礼包/用卡正例**；无新VIP收益，不把正确跳过当通过。
- **健康故障与受控重登恢复（22:43–23:06）**：22:42:38Z后核心业务陆续返回游戏业务码5000/args空，22:43首见moduleHealth degraded，高峰期8模块、维持6后增到7；heartTick虽RTT约43ms却无serverMs，22:44:07后每60秒heartbeat-failed，timeAuthority trusted=false/sample-expired/local-fallback；harvest等因权威经验刷新失败暂缓并计cycleErrors，gold380925从21:39后长期不动；worker仍ready且循环推进，loginState normal/guard无命中，非网络超时或登录失效报错文本。处置：暂停新增花架轮，只读诊断；23:05:35Z在自然loopSleep官方graceful stop成功exit0，短暂停止24.6秒后23:06:09Z仅官方start一次重登（未pin、未改设置/代码/手工业务）。新thread81恢复healthy、timeAuthority trusted=true，普通经营恢复；重登后常规worker自然带出新双倍eTime本地12-28 03:06:12.596（UTC19:06:12.596）。根因仅知游戏侧统一5000导致会话态失效，重登可恢复；不再向持续拒绝的接口手发/重试，稳定性需继续观察。

### 回合64续（跨日至2026-12-28 02:46）：重登恢复后新双倍窗R25–R28四轮再实收+30912

- 23:05:35.532Z thread80自然loopSleep官方stop exit0/user-stopped三计数0；停止约24.6秒后23:06:09仅官方start一次重登，新thread81 started15:06:03.058Z ready15:06:09.622Z；恢复healthy/unhealthy0/timeAuthority trusted=true，普通经营恢复，gold380925→381500(+575普通)，并自然带出新双倍eTimeMs1798398372596=本地12-28 03:06:12.596，安全截止02:16:12.596。没有pin/设置/代码/手工业务改动，主号始终stopped；故障根因仅确认游戏接口统一code5000致会话/时间权威失效，重登可恢复，未证明具体服务端机制。
- R25：G1 15:12:48.707Z成功（三花2903/2834/2974→2879/2810/2950），G2 15:14:21.256Z上架（早安全截止181.86分），到期16:02:23.74；thread83 cycle70自动收，gold383802→391530实收+7728，等待普通+2302；起点381500→终391530总+10030。
- R26：G1 16:05:23.200Z成功（2871/2873/2945→2847/2849/2921），G2 16:06:50.060Z（早129.38分），到期16:54:52.66；thread85 cycle68自动收，gold392362→400090实收+7728，普通+832；起点391530→终400090总+8560。
- R27：G1 16:57:10.116Z成功（2977/2959/2955→2953/2935/2931），G2 16:58:33.971Z（早77.64分），到期17:46:36.67；thread87 cycle74自动收，gold404650→412378实收+7728，普通等待+4560；起点400090→终412378总+12288。
- R28（lead在01:49另授权仅此一轮）：G1 17:50:50.961Z成功（2969/2971/2979→2945/2947/2955），G2 17:51:43.314Z（早硬截止24.49分），到期18:39:46.12；thread89 cycle72自动收，gold415895→423623实收+7728，普通G1→G2前201+等待3316=3517；起点412378→终423623总+11245。
- 重登后R25–R28四轮花架共**+30912**，普通非花架+11786（含恢复后至R25前+575及四轮内11211）；自R24终态380925→423623总+42698。回合64合计7个双倍轮R22–R28全到账：花架**+54096**、普通经营+14054，自上一回合终态355473→423623总+68150。
- 累计已核实花架实收 **212520金币**＝普通单架3864＋二十七轮双架双倍208656。R25–R28每轮恰4业务共16（受控once8=make4+sell4、常规自动收8）；全部exit0/stderr0、队列4/5、间隔≥3秒、失败/重试/手收/补发0；8次pin均恢复，常规无optin，主号zero。
- 最终只读UTC18:41:25/本地02:41:25 cycle73：thread89/PID15204 running1/active1/legacy0 healthy、moduleHealth healthy/unhealthy0、timeAuthority trusted=true/retained-server-baseline、summary ok、risk cycleErrorCount0/loopError null、guard invalid/breached=false/pending全null；test rev222/pin null/auto false/synced/hash76bd899a4ed9基线，main rev13/hash81917dcd5cc4。资源gold423623/yuanbao1377/water0/pearl17350/flowerShop975/building0，三花2979/2983/2979，两架empty成品[]。采样双倍仍2倍、剩余约24.74分但安全截止已过，不追加；若再自然续期需下回合实时判断。
- 纯搬迁waterStateTrace运行累计16122条（重登后至R28继续增长），21字段/条，无err/fail/fatal/exception/stack键；14次受控once stdout均0。
## 2026-12-27 14:30–14:50 回合63：纯搬迁水滴状态只读诊断，行为不变、固定回归与门禁通过

- 采用回合62只读评估的唯一低风险候选，新`work/water-state-trace.mjs`79行含原固定检查点表与40行只读诊断函数；主文件2730→2651（+1/−80），仅import调整/删除原块，保留31调用与导出85项；打包清单仅由merge-pkg登记新模块1条。
- 搬前固定24文件122项/121通过/1既有waitWithOnlineHeartTick相关失败；agent搬后、lead独立复跑均同122/121/1且失败名一致。去export/新增import后搬移主体与golden逐字节一致；node --check新/主、typecheck致命0、npm run check语法754、_missing2无新可疑引用、diff-check均通过。无业务/测试/预算改动，未push。
- 实机加载验证另按后续只读核验记录；不将纯搬迁当作新收益。
- **续期窗实机收益（与搬迁分开记账）**：14:46双倍再次到期后，常规worker在06:56:05Z自然续到本地18:56:02。按授权完成R18/R19/R20三轮后，余量仍够时另授权仅R21一轮；四轮G2 start均早于eTime−50分安全截止10:06:02.877Z，逐轮到账各**+7728**，共**+30912**。
- R18：G1 06:58:53.156Z成功24件→三花2673/2678/2678→2649/2654/2654；G2 07:01:43.380Z上架，到期07:49:44.894；常规thread68 cycle71自动收，金320765→328493。普通经营+1600另计，起点319165→328493总+9328。
- R19：G1 07:54:16.395Z成功（2689/2684/2688→2665/2660/2664）；G2 07:56:51.419Z，到期08:44:53.036；常规thread70 cycle70自动收，金330241→337969。普通经营+1748另计，起点328493→337969总+9476。
- R20：G1 08:46:43.498Z成功（2698/2704/2700→2674/2680/2676）；G2 08:47:58.836Z，到期09:36:00.547/.553；常规thread72 cycle69自动收，金338481→346209。普通经营G1→G2前512、等待0；起点337969→346209总+8240。
- R21（单独追加仅一轮）：thread72在09:53:33自然停，制作09:57:16–09:57:28成功24件（三花2730/2836/2724→2706/2812/2700）；G2业务实际start09:58:37.363Z，早硬截止10:06:02.877Z约7分25.5秒；两架到期10:46:39.225/.233Z，常规thread74 cycle70自动各收一次，金347745→355473。等待期普通经营+1536，起点346209→355473总+9264。
- 本轮四轮花架共**+30912**、普通经营同窗+5942（续期采样318619→终355473总+36854；较早自回合62终值318219起的+400普通经营另列）。**累计已核实花架实收158424金币**=普通单架3864+二十轮双架双倍154560。四轮每轮4业务恰好用满不超（受控make1+sell1、常规自动recv2），共16；无手收、无补发、无重试、全部exit0/stderr0/queue4/5/failed0/cycleError0。
- 最终只读UTC10:49:28Z/本地18:49:22 cycle71：thread74/PID15204 running1/active1/legacy0、summary ok/healthy、risk false、guard invalid/breached=false、pending均null；test rev194/pin null/auto false/synced/hash基线76bd899a4ed9，主号rev13/hash基线。资源gold355473/yuanbao1331/water0/pearl15580/flowerShop943/building0，成品0两架empty；三花post采样2744/2812/2748。采样双倍仍active至18:56:02但余不足再一轮，不追加；下一自然VIP窗口今晚20:00–23:00尚未到，不称已验证。

## 2026-12-27 10:44–14:27 回合62：双倍到期后常规程序自然续至14:46，再完成R14–R17四轮实收+30912

- 10:44:34旧双倍到期，UT02:44:39观察active=false/multiplier1；02:46:04常规thread57已自然续期active=true/倍率2，新截止本地14:46:03（eTimeMs1798353963034）。仅只读监测、等待续期期间0业务；达到安全垫后按预先授权上限完成R14–R16，13:32余量够时另授权仅R17。每轮G2实际start均早于eTime−50分硬截止13:56:03，R17亦早18分12秒，不压线。
- R14：G1 UTC02:49:28.324Z成功24件（三花2622/2581/2581→2598/2557/2557），G2 02:52:19.089Z上架两架，到期03:40:20。常规thread59 cycle67自动收各1次2倍成功，gold283731→291459实收**+7728**；普通经营+182另计，起点283549→291459总+7910。
- R15：G1 03:43:51.604Z成功（2610/2605/2609→2586/2581/2585），G2 03:46:48.500Z，到期04:34:49。常规thread61 cycle71自动收，gold292675→300403实收**+7728**；普通G1后206+等待期1010=+1216，起点291459→300403总+8944。
- R16：G1 04:38:52.337Z成功（2629/2625/2621→2605/2601/2597），G2 04:40:51.857Z，到期05:28:53；常规thread63 cycle74自动收，gold300979→308707实收**+7728**，该轮普通0（轮间576另计）。
- R17（追加仅此一轮）：G1 05:36:00.433Z成功（2653/2649/2645→2629/2625/2621）；G2 05:37:51.061Z（早硬截止18分12秒）两架至06:25:52；常规thread65 cycle72自动收，gold310491→318219实收**+7728**；普通经营4笔共+1784（546/364/672/202），起点308707→318219总+9512。
- 本续期窗起点283549→318219总+34670=普通经营3758+花架30912（R14–R17各+7728）。累计已核实花架实收**127512金币**=普通单架3864+十六轮双架双倍123648。受控每轮make1+sell1，常规自动每架1次；四轮16业务额度内，受控8+常规8，无手收、无补发、无重试、全部exit0/stderr0/队列4/5/失败0/cycleError0。
- 终态UTC06:26:50/raw本地14:26:35：thread65/PID15204 running1/active1/legacy0、desired running/stopped、summary ok/cycle72、guard invalid/breached=false/pending=null；test rev178/pin null/auto false/synced/hash基线76bd899a4ed9、main rev13。资源gold318219/yuanbao1331/water1/pearl15050/flowerShop909/building0，三花2661/2658/2658，成品0两架empty。采样双倍仍active至14:46:03，但余不足再48分钟，不追加新轮。
- 另完成只读瘦身评估：安全下一批候选仅水滴状态只读诊断外搬（私有表+40行函数、无状态无请求），主文件其余及超大测试无第二个低风险独立块；因实机可能重启加载主文件，本轮未派实施、不改代码。

## 2026-12-27 07:23–10:03 回合61：发现双倍自然续至10:44，连续第11–13轮各到账+7728

- 07:23:44只读发现双倍又被常规worker自然续到本地10:44:34（剩余约3h20m），即时按实机复核心跳与库存后授权最多3轮。三轮各仅G1 make1、G2 sell1两次受控业务，G3由常规worker各架自动收1次；每轮预算4笔恰未超，三轮共12业务（受控6、自动6），无手收/重试/失败。全程仅测试号，每段pin后立即恢复null/false/hash，主号stopped零操作。
- **第11轮**：G1 make UTC23:27:00.804Z成功24件，三花2519/2553/2525→2495/2529/2501各−24，金256815未变；G2 sell23:29:06.200Z（早安全截止145m28s），两架到期00:17:06.78Z。常规thread53 cycle69自动各收，2倍成功、失败0，金258099→265827，花架 **+7728**；本轮普通经营+1284另计，起点256815→终265827总+9012。
- **第12轮**：G1 make00:18:58.821Z，三花2543/2541/2537→2519/2517/2513；G2 sell00:20:38.947Z（早93m55s），到期01:08:39.64Z。常规thread55 cycle73自动收，金266315→274043，花架 **+7728**；普通经营+488另计，起点265827→终274043总+8216。
- **第13轮（最后授权轮）**：G1 make01:10:43.116Z，三花2555/2553/2553→2531/2529/2529；G2 sell01:12:49.258Z（早安全截止41m45s），到期02:00:50.05Z。常规thread57 cycle68自动收，两条2倍成功、失败0，**花架按售价×服务端倍率实算7728**。该cycle金币275023→283357总+8334=花架7728+同周期普通经营606；另等待期普通经营+980（+404、+576）→本轮普通合计1586，起点274043→终283357总+9314。未把同周期普通收入混入花架。
- 三轮花架到账共 **+23184**，普通经营共+3358；最早探测07:24金256239→G1前自然经营+576→最终283357，总+27118=576+3358+23184。**累计已核实花架实收96600金币**=普通单架3864＋十二轮双架双倍92736；收益只按实际到账，未到账不计。
- 三轮G2实际start均早于双倍eTime−50分钟安全垫（分别余145m28s/93m55s/41m45s）。终态UTC02:03:33/本地10:03:31 thread57/PID15204：running1/active1/legacy0、desired running/stopped、summary ok/cycle71、guard无异常；测试rev162/pin null/auto false/synced/hash基线76bd899a4ed9，主号rev13匹配。资源金 **283357**、元宝1331、水1、珍珠14555、花坊币890、建材0；成品0两架empty，三花2562/2565/2561。采样时双倍仍active/2倍至10:44:34，但G2安全截止09:54:34已过，故不再追加第14轮；后续若又被常规自然续期，须按新eTime重算并另授权。
- 受控G1/G2窗口金币均未变，水仅小幅自然恢复/常规波动，无新的不明资源漂移；本轮无业务代码改动。回合60升级分享同轮回写修复在本窗期间的实机触发情况另只读补查。

## 2026-12-27 06:43–07:20 回合60：升级分享成功回包接入同轮本地快照，离线通过；实机有界窗未遇自然升级

- 针对回合59归因发现的同轮旧值：`levelUpShareRewardClaim`仅awarded=true时附已解析回包；包装只在该成功且回包含`$usrTot`时用既有`mergeGameSync`生成新快照并交给本轮；主入口唯一调用点使用返回值。请求/预算/冷却/账本/默认开关未改，原快照不原地改，无奖/失败不合并。
- TDD：新测试26项先23 pass/3 fail→修后26/26；lead独立同26/26。直接分享奖励相关15文件+水滴基线lead独立208/208，`npm run check`语法753、typecheck致命0，改动文件node check及git diff --check通过。新增4份规格记录；本地提交7b4a280，无push、无其它WIP纳入。
- 实机预算0业务：常规thread50自然loopSleep处官方停→仅start测试号，新thread51于UTC22:57:28.437Z启动（晚于提交22:55:33Z），PID15204，主号全程stopped。观察至23:20:09.102Z共22分40.7秒/32 cycles，健康ok、guard无异常、设置rev150/hash基线；Skip32（level-unchanged/19）、Claim0、错误0，账本claims/awardedCount11不变、pending null。
- thread51终态等级19经验6779/81400（8.33%，余74621），自然升20非近期，按有界窗收束。成功回写分支未触发，因此不称实机通过；只确认新代码加载后健康、既有Skip账本稳态不变。最终资源金256239/元宝1331/水1/珍珠14200/花坊币869/建材0；双倍末窗后不再追加花架。后续自然升级到来时补验同轮摘要是否立即显示回包新值、仍只请求一次。

## 2026-12-27 04:46–06:38 回合59：双倍末窗再完成第九、十轮各实收+7728；升级分享“漂移”归因纠正

- 第九轮：G1 make唯一业务成功（UTC20:52:14.872Z，24件，三花2466→2442/2517→2493/2501→2477），G2 sell唯一业务成功（20:54:21.226Z，两架各12，上架20:54:21.491/.497Z→到期21:42:21Z本地05:42:21）；G3由常规thread48 cycle68自动各收一次，两条2倍成功、失败0。收取前234648→到账后242376，**花架实收+7728**。起点232344→终点242376总+10032=普通经营（不含奖励）1304+花架7728+普通经营中的一次性升级分享奖励1000。
- 第十轮（双倍最后一轮）：G1于UTC21:47:02.100Z成功24件，三花2490→2466/2493→2469/2501→2477；G2唯一sell业务实际start 21:48:20.420Z，比硬截止21:54:42Z早381.6秒（6分21.6秒），两架到期22:36:20.795/.801Z（本地06:36:20.8，早于双倍结束06:42:42约6分21秒）。该轮G1/G2受控child资源无异常漂移，卖前金246085未提前计；普通thread49 cycle1已先经营+3709（金242376→246085），等待期thread50再+1506。G3同一常规thread50 cycle69自动两架各收一次，日志均2倍成功、失败0、无人工G3或重试；收款247591→255319，**花架实收+7728**。全轮起点242376→255319总+12943=普通经营5215+花架7728。
- 两轮预算均未超：每轮受控业务仅make1+sell1，G3各2次由常规自动worker完成；每段官方pin仅测试号并在成功即恢复null/false/基线哈希，常规worker从未带optin，主号全程stopped零操作。
- 最终只读健康（UTC22:37:15.975Z/本地06:36:58，thread50/PID15204）：running1/active1/legacy0、desired running/stopped、summary ok/cycle69、guard invalid/breached=false/pending=null；测试设置rev150/pin null/auto false/synced/hash基线76bd899a4ed9，主号rev13/hash匹配。最终资源金**255319**、元宝1331、水0、珍珠14110、花坊币864、建材0；成品0、两架empty。采样时双倍仍2倍有效、余约5分44秒，之后不再追加，未在到期后重采样不宣称已失效。
- **累计只核实收花架=73416金币**：普通单架3864＋九轮双架双倍69552；其中本轮两轮各按到账+7728，已分账不把普通经营或分享奖励混入。
- **纠正回合59早先“来源不明”**：G1后常规thread47 cycle2（04:53:45）成功的一次性升级分享领奖18→19，配置校准奖励金1000+元宝5+水5，账本awarded true；G2 child所见金+1000/元宝+5/水+5正是这笔已到账的普通经营奖励（水另+1为120秒/滴自然恢复），余为两轮自然恢复。金币加总232344→232708→233708→234648→242376、元宝1316→1321、珍珠/花坊币差与常规日志逐项相符，未见凭空发奖或其它异常。之前把该窗全部称“来源不明”不准确；第56–58旧记录未逐秒核对，不自动追认。
- 根因边界：升级分享成功回包$usrTot未并入主循环同轮本地syncValue，仅记录/提醒，因此旧线程同轮仍显示旧余额，后续refresh/新登录读到服务端权威值；服务端奖励真实到账，不影响本次请求数，也不构成旧值回写已获资源的证据。未在本轮改业务代码，后续如需消除显示延迟应单独立项并验证。
- 持久化稳态继续命中：thread47/48/49/50对share9均lookup hit→cooldownSkip、零重发；share14 guild-not-joined仍按设计重启重试。新增实机边界：thread50对share11连续两次kind=unknown（cycle50、cycle65，约10分钟冷却后同进程重试），未写videoShareTerminalLedger、账本仍只1条哈希且mtime未变；与claimed持久、unknown仅内存冷却的设计一致。share13首败提前停仍未自然触发，继续待验。

## 2026-12-27 03:45–04:44 回合58：第八轮两架双倍实收+7728；claimed终态跨进程持久化实机验收通过

- 常规双倍续至06:42:42，按受控流程再作第八轮两架24件：G1唯一make业务1队列4/5 exit0约12秒，成品0→24，三花2396→2372、2397→2373、2393→2369各−24，金224212未变；G2唯一sell业务1队列4/5 exit0约12秒，两架各12上架于04:55:15（UTC19:55:15），成品24→0，金224212未提前计，双倍仍2。每段立即恢复pin/常规worker无optin。
- G3到期本地04:43:15，常规thread46 cycle67自动各收一次，日志两条recvSellMoney（2倍）errnull、Failed0/cycleError0，无人工collect/重试。等待期普通经营使金224212→224616(+404)另计；到账金224616→232344，花架实收 **+7728**。最终UTC20:44:17 thread46/PID15204健康仅测试号running、主号stopped/legacy0、summary ok/cycle68、guard无挂起；金232344、元宝1316、水0、珍珠13905、花坊币841、建材0；两格空成品0，设置rev142/pin null/false/hash基线。累计已核实花架实收=普通单架3864+七轮双架双倍54096=**57960金币**，均按到账。
- **持久化实机验收（9d3c278/HEAD7aaac9f）**：G1后thread45为新代码首进程，新账本目录原不存在；cycle5 share9终态claimed→日志videoShareTerminalLedger record/persisted/ok，账本version1仅1条64位SHA256哈希，无原shareId；cycles6–8同进程均cooldownSkip。G2重启thread46后cycle1对同share9为lookup hit/persisted-claimed→cooldownSkip，thread46全日志share9 Claim/ClaimFailed均0，账本mtime/entries未改。对照share14 guild-not-joined按设计不持久，thread46 c1重试再次失败；unknown本轮未触发不冒実機验收。跨进程claimed去重目标已实测命中，写入损坏/无profile等仅离线测试通过。
- 留痕不归因：G1 child水0→1(+1)，G2水0→61(+61)，金/元宝/珍珠/花坊币不受控段影响，请求仅同步+花架，来源不明不计收益。双倍尚余约1h58m，本轮收束不自动追加。

## 2026-12-27 02:38–03:38 回合57：第七轮两架双倍实收+7728；分享claimed终态跨进程持久化提交待实机

- 第7轮受控两架24件开始于双倍旧窗末：G1 make唯一业务1队列4/5，exit0约12秒，成品0→24，三花2240→2216、2241→2217、2297→2273各−24，收前金216484未变；请求确在旧双倍失效前完成。后台常规worker随后把双倍续期到本地06:42:42，G2 sell唯一1队列4/5，exit0约12秒，两架各12于02:45:30上架、成品24→0，金216484未提前计，卖时raw active=true/multiplier2。
- G3常规thread44 cycle60自动各收一次，日志两条recvSellMoney(2倍)失败0；到期03:33:30后于约03:34:39raw到账，金216484→224212，**实收+7728**，两格空成品0。等待期普通经营收入0，故full delta均花架；整轮花架业务4次预算内。最终thread44/PID15204健康cycle64，仅测试号running/主号stopped/legacy0、guard无异常；金224212、元宝1316、水1、珍珠13810、花坊币839、建材0，设置rev138/pin null/false/哈希基线。当前累计已核实花架实收=单架普通3864+六轮双架双倍46368=**50232金币**，绝不计理论未到账。
- 留痕：G1/G2 child fresh sync较停前raw仅水1→2、0→32，金/元宝/珍珠/花坊币不变；请求仍仅同步+花架，不归因。
- 分享终态跨进程修复 `9d3c278`：仅改video-share-line复用createTerminalClaimStore独立目录video-share-terminal-claims；仅kind=claimed按本地日+shareId哈希持久到日末，unknown/guild-not-joined/成功不落盘；无有效profile仅回退内存不写default；重启命中恢复内存冷却并skip、跨日失效。写失败/损坏不改变原业务、不覆盖。TDD红20项5败→绿20/20，lead独立20/20，agent报相关165项过，nodecheck/typecheck/checkall/diffcheck过。未加载到当前thread44，待下一重启后实机验，不称实机通过。

## 2026-12-27 00:25–01:26 回合56：第五轮两架双倍实收+7728；share13终态首败提前停修提交待实机

- 新日常规worker把双倍续期至02:41:47后，再按已验受控路径执行一轮两架24件：G1 make唯一业务1，队列4/5、exit0约12秒，成品0→24、三花各−24（2072→2048、2075→2051、2071→2047）、收前gold185696未变；G2 sell唯一业务1，队列4/5、exit0约12秒，上架两架各12，成品24→0、记录sellStartTime16:32:41Z（本地00:32:41），其前gold186234未变。每段恢复pin并重启常规worker，无optin。
- 到期本地01:20:41，常规thread40在cycle69自动对rack1/2各一次recvSellMoney成功（日志两张2倍outcome，失败/重试0）；金币195167→202895，**实收+7728**，两格空/成品0，收取时双倍仍active2。整轮花架业务4次预算内；期间普通worker经营收入+8933另计不混花架。最终17:25:40Z thread40/PID15204健康、仅测试号running/主号stopped/legacy0、summary ok/cycle72、guard无异常；金202895、元宝1301、水1、珍珠13584、花坊币827、建材0；设置pin null/false/hash基线。当日新日首轮再加7728（两天窗口内累计已经核实花架实收34776，只按到账）。
- 异常待查不归因：G1受控fresh sync元宝1290→1295(+5)，G2同child sync1295→1301(+6)、水24→25(+1)，但每段实际只发同步+唯一花架业务，无元宝/水接口，来源不明；不算赚得、不抹平。
- 分享变体重复请求修复 `b31bd92`：只读确认share13的id0/id1是早晨/晚间两候选非重复，首档终态失败后旧代码仍试次档才写冷却。最小改claimVideoShareWithThrottle：每次失败立即分类；claimed或guild-not-joined记failure并break，unknown仍继续剩余变体，成功仍继续；冷却时长/返回/参数/预算未变。新增2测（多情形）先红13项1败→绿，lead独立13/13，相邻-agent报合计119绿；nodecheck/typecheck/checkall/diffcheck过。新码尚未加载到当前thread40，待下一受控常规重启实机验；不称已验。
- **第六轮续（新日双倍末段）**：实际HEAD0da6c80含b31bd92，常规重启thread41/42后新HEAD健康。G1 make唯一业务1、队列4/5、exit0约11.9秒：成品0→24，三花2199→2175、2207→2183、2155→2131各−24，gold203633未变；G2 sell唯一1、队列4/5、exit0约12.1秒：两架各12于01:34:53上架，成品24→0，gold204287未提前计。到期02:22:53早于02:41:47；常规thread42 cycle67自动各收一次，日志确切为rack1/rack2两倍到账，金币205331→213059，**实收+7728**，无手工G3/重试。整轮花架业务4次预算内；G2后至收前普通经营+1044另计。
- 第六轮终检18:28:39Z thread42/PID15204健康cycle72/loopSleep、仅测试号running主号stopped/legacy0、guard无异常；金213059、元宝1316、水1、珍珠13690、花坊币838、建材0，成品0两格空；设置rev134/pin null/auto=false/完整hash基线；双倍余约13分钟不足再做完整轮，停止追加。全部实际到账花架累计：单架普通3864+五轮双架双倍38640=**42504金币**；均按实收，普通经营收入不计。
- 新留痕风险：受控G1/G2 fresh sync相对停worker前raw反复多出元宝（+5/+6/+7/+8）或水（+1/+3/+32）而gold/pearl等稳定；每段确切只4条同步+唯一花架请求，无元宝/水业务接口，来源不明不归因收益、不改账。另新HEAD常规重启清空内存冷却表：thread41/42各重新遇share9/14终态，share14一次失败后冷却、share9成功或失败后冷却；无持久去重跨重启保证，且thread41 c1 share9成功为事实（奖励数值未核不记收益），thread42又失败，需查服务端语义。thread41/42无share13事件，故b31短路未实机触发，仅确认新码运行健康，不称验收。

## 2026-12-26 22:44–2026-12-27 00:23 回合55：常规续双倍再完成一轮两架+7728；自然跨日验证水轮日重置、珍珠日免费与跨日缺口

- **追加花架轮（在双倍被常规worker续到次日02:41:47后）**：G1前置三花2013/2015/2011、金176054；唯一受控make exit0/16778ms队列4/5，成品300206×24、三花各−24为1989/1991/1987、金未变；恢复pin和常规thread37。G2唯一受控sell exit0/12085ms队列4/5，两架各12成功，记录sellStartTime 22:49:39.734/.743，成品24→0，金币176290（含G1后普通+236）未提前计；恢复pin和常规thread38。G3常规worker cycle72自动各收一次，raw23:38:27 gold177584→185312，实收 **+7728（2倍）**，两格empty/成品[]、GoldReceivedCount2/Failed0，手工G3未启动/无重发。该轮花架业务4次=make1+sell1+自动recv2，预算内。
- 当日花架已核实实收合计：普通单架3864 + 双倍两架7728×3 = **27048金币**；不含常规种花/珍珠/其他收入。第四轮G2后至收取前普通经营+1294（176290→177584），与花架到账分开；到终检又普通+202。
- **跨本地00:00–00:22只读**（thread38/PID15204全程自然运行，无重启/设置/业务请求）：周期101→133/135，0error、healthy、guard无异常；终值金185514、元宝1290、水1、珍珠13464、花坊币821、建材0；pin null/false、双号哈希基线。
- 水轮日切成功：23:59:54旧日count/claimed60/rem0/stored0→00:00:25新日count0/claimed0/rem60；cycle101 midnight flush非业务。新日正常收3个普通桶：c107 #1得7、c111 #2得7、c115 #3得4，均正常GS同步/递增no1→2→3→4、无重复。之后c115后next#4为视频桶，canReceive=false/reason retained，连续19次skip同因、未自动发视频请求；这是保留状态非错误，不把未领视频桶算水收益。
- 珍珠每日免费成功：cycle102 `pearl.recvDailyFree` 一次、随后 `pearlPlace.recvOneKey` receivedCount12，raw pearl12410→12922（+512）；之后普通pearlRecvOneKey继续收6/12/12等，pearlDailyFreeCount始终只1，非重复。每日任务cycle102 `taskDly.enter`成功切新日score0/6项，尚无新领奖动作。福利箱raw available1/canReceive=true从约00:06:25直到00:22未见自动动作，只记录待观察，不贸称损失。
- **VIP/月花结论校正**：giftClaimedToday零点翻false、lastSuccessDay仍12-26；窗口实际20:00–23:00、零点outside，因此“次日零点自动领VIP”口径不准确，真正可验证窗口是12-27 20:00后；当前giftAttempt1/use0/card0均为前日记录，未发生次日新领/用卡。月花autoPlan既有当月已确认状态，跨午夜没有新动作属正常，本次未跨月，不能外推新月。
- **新发现待查旁支**：零点后视频分享冷却重置触发尝试，截至00:22 ClaimFailed5=share9一次、share13同cycle102连续两次、share14一次、share10一次；成功2为share10(c102/c104)；冷却4条。share9已按waterwheel_tips1当日claimed仅一次，修复生效；share13同一周期两次失败后才冷却疑似并发/缓存路径缺口，待只读定位，不把重试或接口ok当到账。
- **G2上架成功（实机）**：自然安全停旧worker后加载实际HEAD570e852（业务f986e7a），无optin常规thread32健康恢复。受控sell前两次操作偏差均未造成业务：settings POST因If-Match少引号428且状态未变后按协议单次重发成功；首次子进程沿用user-stopped标记statusDir在main本地退出、无登录/网络，改用全新隔离statusDir后完成唯一实际受控once。队列4/5、间隔≥3000ms，唯一业务 `gs.flowerRack.sellOneKey` 成功：rack1 selling/300206/num12、sellStartTime=2026-12-26T11:49:17.898Z（本地19:49:17.898），持续2,880,000ms，到期本地20:37:17.898；rack2空、成品12→0、failed0。卖时raw双倍active=true/multiplier2，但金币153974未增、goldReceivedCount0，收益未到账不计。随后pin恢复null/false、两号哈希回基线，常规worker未带optin；将在到期后按实际结算到账验收（期望2倍3864，以实收为准）。
- **G3自动收取实收+3864，整轮收益闭环**：到期20:37:17.898后常规worker thread32自行于cycle69（12:39:09Z）调用 `gs.flowerRack.recvSellMoney {rackId:1}` 成功，outcome文本为收取花架1金币（2倍）；该cycle唯一花架动作，GoldReceivedCount1、Failed0，无受控collect once启动/无重手发/无重试。金币从可收时154604→158468，**实际到账+3864（双倍）**；rack1/2均空、成品库存0，原投入三花各12已在此前制作扣除，无元宝消耗。当前双倍active仍至22:40:21、multiplier2，常规worker未带optin且继续自然运行；最终12:42:17Z仅测试号active、主号stopped/legacy0、healthy/guard clean、settings哈希恢复基线。G1 make+G2 sell+G3 auto collect各1次，总业务3；本轮实际净金币收益已确认3864，未买材料、不计库存/花材为现金。

## 2026-12-29 00:00–02:00 测试号恢复、shareId=10 额度修复

- 用户确认手动 40 级为主号，授权测试号 9905 继续测试；主号始终未由 lead 操作。测试号 00:44 CST 通过正式控制接口恢复常规循环，成功后登录正常、首轮普通签到实收 `{itemId:1002,count:80,err:null}`。七日登录只读见进度值 2、入口开放，因缺少可信时间当日是否已领未知；未发 `sign_seven`。在线资源与深查见 2026-12-28-online-resource-inventory 独立报告，不把静态文案当可领。
- 仅测试号余额快照（不是净收益/到账归因）：00:48 c6 金币 42377、珍珠 20420、花坊币 488、元宝 1549、水滴 346；01:35 c57 金币 54685、珍珠 21004、花坊币 492、元宝 1562、水滴 270；01:47 受控重启加载修复后，01:56 c13 金币 56092、珍珠 21074、花坊币 497、元宝 1562、水滴 174；errorCount 0、login normal。余额含同时进行的制作、浇水等消耗，不作净收益结论。
- **新实机缺陷**：01-29 本地日 c1/c2 对 `c_share[10]`（limit=2，珍珠 500/次）各成功 1 次，c4 仍发第 3 次请求，服务端回业务 `code=12`；随后到 c39 均冷却跳过，没有继续发。`ok:true` 与 `videoShareTerminalLedger reason=ok` 都不是 500 珍珠到账证据。根因是额度门只读轮初旧 `syncValue.shareTot`，成功后只保留 videoDouble，不回写已确认次数；跨本地日后旧用量判 0 继续放行。
- 已提交最小修复 `75bcacc`：只在服务端明确成功后按本地日+shareId 累加同进程已确认次数，额度取同步值与确认值较大者；A/A+ 共用，不改终态持久化、code12 冷却和其它资源。目标 6 项先红后绿，相邻总计 85/85，类型门禁致命 0。01:47 在正式控制接口先 grace-stop 后只重启测试号；主号 startedAt 前后未变。核心跨日实机证据（同一新进程次日两次成功后第 3 轮 0 请求）仍待 12-30 00:00 CST 后核对，当前只证明重启后没再向已用完的额度发请求。

## 2026-12-29 02:51 回合77：测试号稳态运行与 share10 跨日验收等待

- 01:47 受控重启后运行进程持续健康，至本地 02:51 读到第 91 轮：登录 normal、cycleErrorCount=0、未自动停止；等级20、经验 62,794/95,100。运行中进程仍是 01:47 加载的代码，之后提交的 Phase2A 未加载（等待跨日额度验证，不能重启）。
- 余额对照 c13→c91（同一新进程、近一小时）：金币 56,092→56,668（+576）、珍珠 21,074→21,200（+126）、花坊币 497→500（+3）、元宝 1,562→1,562、水滴 174→18（−156）。余额含制作、浇水等消耗，仅作运行台账，不是净收益；不把单项增加归因到某一接口。
- 当前测试号日志中 shareId=10：`videoShareQuotaExhausted` 91 次、`videoShareClaim`/Failed 0 次；共享同进程确认计数尚未经真实成功触发。share9/13 为当日终态持久冷却跳过，share14 首轮未加入公会失败后冷却，未见新的超限请求。
- 每日任务：当前 pendingCount=0；福利宝箱 waiting/available0/可领 false；主线520001第52步进度0/2、当前不可领；订单里程碑 claimableCount=0。未为补候选制造请求。
- 七日登录仍缺同一时点的原始只读账本+受信时间证据；为保护当前跨日进程，不强停、不并发登录、不回放上轮原始值，继续列未知。

## 2026-12-29 02:54 回合78：稳态持续、操作记录无新失败

- 同一 01:47 启动的测试号进程运行到第 96 轮（本地 02:54），登录 normal、cycleErrorCount=0、未停止。相对 c13 的余额：金币 56,092→56,860（+768）、珍珠 21,074→21,207（+133）、花坊币 497→501（+4）、元宝 1,562 不变、水滴 174→20（−154）；经验 62,794→62,878（+84）。这是余额差，不作毛利或单接口归因。
- 本轮读到全部 199 条操作记录；01:47 受控重启后 97 条中，成功记录涵盖 speed-up 17、harvest 26、customer-order 23、pearl 6、plant 14、water 9、benefit-box 1。唯一 system/error 是 01:47:04 的主动受控停止，之后未见新失败、冷却拒绝或持续空转。
- 详细状态：可通过当前阶段无空地的正常等待（waterDecision.reason=no-empty-land），每日任务 49/50 正等最后订单；没有可立即补领而未领的免费项，不去制造请求。
- 未为新指标重启或修改设置；继续等待 12-30 00:00 后的 share10 确认计数真实验收，以及七日期限的真实凭证。

## 2026-12-29 03:37 回合81：稳态累积与额度修复待跨日验证

- 同一 01:47 启动的测试号进程运行到第 155 轮（本地约 03:37）： login normal、cycleErrorCount=0、未自动停止；等级20、经验 67,877/95,100。相对 01:56 c13 的经验 62,794 增加 5,083，属于运行累计，不作单接口归因。
- 余额对照 c13→c155（余额含同期制作、浇水等消耗，不作净收益）：金币 56,092→57,468（+1,376）、珍珠 21,074→21,312（+238）、花坊币 497→504（+7）、元宝 1,562 不变；水滴 174→1（−173，已进入消耗与恢复循环）。
- 本次只读可取的 332 条操作记录（18:13:58Z–19:36:58Z）全部成功：harvest 89、plant 98、water 34、speed-up 58、customer-order 28、waterwheel 14、pearl 10、benefit-box 1，无 error。只说明这一段窗口未见失败，不外推整段时间或到账归因。
- `shareId=10` 本进程日志显示 usedCount=2、usedSource=recvCnt、confirmedUsedCount=0，持续走额度跳过，无视频分享请求/错误；同进程成功计数修复仍需保持到 2026-12-30 00:00 CST 后观察两次成功→第三次零请求。本轮未重启、未人工补发、未改动运行中测试号或主号。
- 七日登录仍缺“同一时刻原始账本+受信时间”的关联证据；不把当前状态里的可信时间与旧只读值拼接，也不把未知当可领。

## 2026-12-29 03:40 回合83：测试号健康积累、等待跨日额度验证

- 同一 01:47 启动进程到第 157 轮（本地 03:39）：登录 normal、cycleErrorCount=0、无自动停止；等级 20、经验 68,131/95,100。
- 当前余额：金币 57,468、珍珠 21,312、花坊币 504、元宝 1,562、水滴 0/65（恢复倒计时中）。对比 c155 约两分钟即可见经验仍在增长；余额含同期消耗，不据此计算净收益。
- 土地 32 块：22 块生长中、10 块空、0 成熟，未出现成熟长时未收；队列有普通居民订单可交和水车桶待领，均为正常由循环继续推进的项，未手工补发。
- 没有重启、没有改设置、没有手动游戏请求；跨日 share10 实机验收继续等待。本轮无新业务代码改动。

## 2026-12-29 03:41 回合84：同一测试进程无错误动作汇总

- 同一 01:47 启动进程到第 159 轮（本地 03:41），登录 normal、cycleErrorCount=0、无自动停止；等级20、经验68,317/95,100。余额：金币57,468、珍珠21,319、花坊币504、元宝1,562、水滴0/65（恢复倒计时中）；较上一轮水位因继续浇水消耗，珍珠/经验小幅上升。
- 只读 `/action-log?limit=500` 返回 372 条、均发生于 01:47:12Z 之后且状态全为 ok：harvest 99、water 39、plant 114、waterwheel 17、pearl 11、speed-up 63、customer-order 28、benefit-box 1；本轮窗口无 error。条数按日志事件计数，不等于独立奖励次数，也不直接换算金币。
- 日志里有明确数值的效果合计：经验字段 102 次、合计 +1,646；水滴字段 56 次、合计 −65；水桶已存/剩余字段各17次、各−17。其它很多成功动作（如珍珠采集/花坊币顾客订单等）没有在 effectsText 中保留数值，不能据此算净收益或到账。余额仍含同期消耗。
- 不重启、不改设置、不手动发请求；继续等 share10 同一进程跨日额度实验和已提交未加载的 Phase2A/B。

- 回合85（03:42–03:50）：同一测试进程到 c160 仍0错误/登录正常。队列只读：水车已领18/60、储桶7/8、下一桶19为普通桶；当前无空地故浇水/挑水工/水车均idle，待水恢复；普通居民订单6项待交、福利宝箱1项待领。无新失败或卡死；不放宽门槛、不人为催生请求，继续等跨日验证及Phase2A/B发布窗口，目标active。

- 回合86：查明测试号主线520001「材料商店购买2次」长期0/2的阻塞：日志166轮均materialShopHandleSkip disabled，整篮自动购买受AUTO_HANDLE_MATERIAL_SHOP=0停用；当前金币58,475、8行可买总55,824但自动只能整篮，非只买2。只读评估最便宜两次10008农家肥3,602+10024酸性土4,494=8,096金；完成后只过到530001，需连续8项才超过590001门、17项超过680001，直接奖励现金币6,700低于8,096，故不擅自消费、不打开整篮购买。评估提交48e2249，待用户决定是否愿意以主线门票花金币；其余实机继续运行正常。

- 回合87：主线后续只读评估提交a5befd3：520001无零金币路，最低仍8096金；530大概率继承、540浇20次软门，550居民订单6次因team-trigger-protection被挡是下一强阻塞；570新制作12（花架自动关）、600/660累计培育9/10种（现8、新培育关）、650再买3次最低15071，到680累计最少23167金；全17项直接金币奖励6700，不算净赚。未花费/未改设置；是否花8096仍待用户决定。

- 回合87续：在线协议调用审计提交6c1741d。37 bundle/import pack/展开配置本身无gs命名空间引用，业务协议集中在active game.js；AST得787个完整gs字面名、902语法调用候选、1244个动态可能名上限。当前合同94项中90项有客户端实发对应，另4项只是本地快照标识；work生产gs名无“已用未登记”。1,995去重调用候选中仅90已登记、其余是未核实候选；未发现新增强证据可领项。优先仍collectRwd.recvArtCreateRwdByVase（经验仅）、actCyclicNote.recv（进度0），Pass类被严格主线门槛锁。未联网未请求未改业务。

- 回合88：review-wip独立复核Phase2A/B未加载提交并提交206c4b3：旧四块仅替换sync访问器后逐字节相等，初始化/TDZ/闭包/异常与回退均符；重跑18/18、19/19、11文件75/69/6同名单和145/158差分0。结论可加载但有低风险证据缺口：真正走完到期分支的旧端到端用例是既有红；加载后须观察customerOrderDueEvent和moduleHealth。未加载、未重启测试号。

- 回合88：测试号同一进程运行到c358，err0/login normal；最近1小时196条动作(h通49、快进36、顾客单27、水14、种56等)无持续错误，但发现share11双倍金币在旧buff剩19.3/8.9分钟时两次续期被$dataErr拒，到期后c248成功并真实把eTime延长约4h（非叠加，中间84秒未开启）。根因旧提前20分钟续期阈值不被服务端接受，非收益损失证据。已提交修复0313eeb：仅active时不请求，到期/unknown允许，保留10分钟冷却/60秒间隔，日志文案同步；lead独立128/128与typecheck/check通过。未加载当前worker；待12-30 share10验证后统一部署。

- 回合89：复核新修复并只读扫描本轮运行日志，异常步骤仅 videoShareClaimFailed 7条（share9已领1、share13未到时间1、share14未入会2、share10用完第3次1、share11提前续期2，均属已知/已修情形）和一条上一段用户停止的loopWaitError；无新增错误类。测试号c406、err0/login normal、金币59925/珍珠21585/花坊币510/元宝1562/水0。双倍金币修复独立复核提交00bcbd9（可加载，记录时钟偏差等低风险边界）；仍未加载，等跨日。

- 回合90：无新代码改动，保持同一测试进程等待跨日。06:38 c407→06:48 c422→06:58 c437 连续核对均 active、startup ready、err0/login normal；余额（不是净收益归因）金币59925→60531→63499、珍珠21585→21597→21605、花坊币510→513、元宝1562→1585（hourly奖励）、经验73603→76826。仍在12-30 00:00 CST前保留同进程，未重启未额外请求未push；主线仍520001 0/2。

- 回合93：等待窗口中没有改代码或运行状态。完善午夜runbook并提交2760796：明确已核实的官方stop/start profile路由、JSON Content-Type要求、历史415不当作停止、先只读share10跨日证据后仅重启测试号加载并观察。

- 回合94：继续等跨日窗口，未改代码/设置/进程。07:06 c449仍ready、登录正常、err0；余额金币63499、珍珠21615、花坊币513、元宝1585、水滴1/65、经验76994（L20）。水车claimed21/60，下一桶22为视频桶且skipVideo=false按策略保留；免费水滴0/2待11:00窗；福利宝箱最近一次领取06:50。除时间窗/主线消费决定/跨日证据外未发现新的可执行缺口。

- 回合95：等待期只读核查moduleHealth.status=healthy/unhealthyCount0，cycleError0/login normal，L20经验76994（81.0%）。07:07 c450：地32块空30/生长2，水0/65，下一桶22为视频桶按策略保留到临期；免费水0/2待11:00–14:00窗；已领水车21/60、今日双倍金币仍active。没有新的可执行缺口，仍不重启不请求不push。

- 回合96：同一测试号新进程已从01:56 c13连续运行到07:09 c452（约5小时13分），moduleHealth healthy/unhealthy0、cycleError0、login normal。首末账面余额：金币56092→63499(+7407)、珍珠21074→21625(+551)、花坊币497→513(+16)、元宝1562→1585(+23)、经验至77018；余额受同期购买/浇水等消耗影响，不是净收益归因。仍保持同进程等跨日share10验收。

- 回合97（午夜关键窗口）：00:00 后先只读，旧测试进程（startedAt 2026-12-28T17:47:10.116Z）在 c1877、c1879 各一次 shareId=10 videoShareClaim ok:true；c1880–c1883 连续四轮 videoShareQuotaExhausted，usedCount=2、usedSource=confirmed-success、confirmedUsedCount=2、limit=2，无第三次尝试或 code12。珍珠权威余额 23,470→24,480（+1,010），同期两次500及一键领取10，支持视频两次实际到账；不把 ok 单独当到账。
- 回合97（部署继续）：证据成立后才停测试号，runtime 确认测试不在活动列表、desired/recovery stopped；随后仅测试号 POST start HTTP200，新 startedAt 2026-12-29T16:05:42.766Z。主号 startedAt 2026-12-29T15:22:06.117Z 前后未变、未对其发写请求；未改设置/默认。新进程 c1 ok/登录normal/错误0/healthy、21级经验37354，初始余额金币99365、珍珠24490、花坊币589、元宝1644、水滴21/65；c2仍健康/错误0。c1、c2日志双倍金币只出现新原因 buff-active-wait-expiry、无share11请求；share10 两轮 QuotaExhausted usedCount2/recvCnt/confirmed0。至00:07仅早期观察，buff预计00:48:55到期；到期后成功、eTime约+14400秒及后续不再请求待下轮读日志，不先称完成。

- 回合97（01:10复核并更正）：新进程 c1–c93 中双倍金币 skip 92 次（全部 buff-active-wait-expiry）、仅 c62 一次 share11 ok:true，无提前续期/失败请求；可见到期约从00:49:15推到04:49:08，约14,393秒。**但 share10 的新进程恢复失败**：c1–c3 读 recvCnt=2 跳过，c4 在 confirmed 计数0时又发请求并被 code12 拒，之后才写 claimed 冷却跳过至c93。同进程跨日两次成功、到账+1010成立，不能外推到跨重启零请求。已在 runbook 第4节更正，新Timeline叶 share10-restart-resilience-r97，派 share-quota-recovery/task-52 在 work 离线复核并先红后绿修复；worker未再重启，未新增实机请求。01:09:c92状态 healthy/error0/login normal，21级exp42780，金币104519、珍珠24690。主号运行态启动时间变化不是本会话操作。

- 回合97/98（修复重启额度回归 b999b5f）：根因确认——成功确认 Map 只在内存，且 mergeGameSync 未专并 shareTot，普通成功分享回包可盖掉 recvCnt。新增按本地日+shareId 的原子确认账本（发前 pending、成功后计数落盘、坏账本/pending/写失败按 shareId fail-closed），并新增稀疏 shareTot 专并保留旧计数/跨日重置。独立复核：新7测+固定9相邻文件120/120，npm run check exit0、缺符号检查 exit0；扩展20文件唯一红经 git archive 未改 HEAD 复跑确认原本就红。未实机加载、未重启；截至 02:09 新进程仍为 00:05:42 启动版本、c177 healthy/error0/login normal，21级经验46878、金币109176、珍珠24820；跨轮转日志汇总 c1–c178 只有 c62 一次 share11 成功、无 share11 失败，share10只有 c4 一次 code12失败（之后冷却跳过），即本次修复尚未进入运行进程。旧进程已确认成功未补写历史账本，需等修复加载后下一自然成功窗再验；不重放、不制造请求。

- 回合98（02:12部署续）：b999b5f已通过仅测试号stop(200)/确认退出/start(200)加载，新进程18:12:25.605Z启动；主号16:22:00.848Z startedAt前后未变、未对其写。c1–c6健康/登录normal/错误0保护未触发。新账本确已配置：c1对share14 guild拒绝只清pending并持久化count0；share10以recvCnt2耗尽跳过、零Claim10/code12。此早期窗尚无带shareTot的成功分享回包，合并修复与成功确认跨重启仍待实机证明；双倍金币有效期内新码只skip，约04:49后到期待验。

- 回合98（05:00–05:10故障恢复）：02:12进程于04:26:35后核心接口统一5000，04:00 c154健康→05:00 c236 degraded/unhealthy8/cycleError6，登录标记normal；04:49到期后share11 c222一次、10分钟后c236一次均失败5000，各写count0/pending=false。05:00:48仅测试号官方stop成功避免继续重试；首次start409 startup-not-ready且无活动/legacy残留，等待后仅测试号官方start一次05:03:41成功重登。c1/c2恢复healthy/0错/无5000；c1 share11 ok:true回包含shareTot，新账本record-success持久confirmedCount1，buff余约3h59m；c2 share10仍recvCnt2满额跳过，真实走过成功回包后的防回退，且share11续期成功落盘。仍未实机验证“重启读取成功计数拦截”与下一日share10跨重启。

- 回合99（07:00巡检）：05:03:41重登恢复只持续到c112；c113–c160再次出现多模块业务码5000。07:00状态 degraded/unhealthy9/cycleError7；立即仅停测试号stop HTTP200，复查active只剩主号且desired/recovery stopped，主号startedAt16:22:00.848Z不变。未重复start，不保证自动恢复；测试号保持停止待会话失效调查。此为本次5000第二次复发，非新代码错误模块，离线门禁与上一轮同。

- 回合99（用户直接要求继续查5000后恢复目标）：只读取证9e6b6be：两次复发1512条5000全同签，官方文案“角色数据异常/第三方工具”非会话过期；两次均无心跳先兆、非固定TTL；重登后恢复事实不等于重登因果。第一层opt-in熔断d9a3980：同轮≥3模块同签5000≥5时由响应观察器同步开guard，gateway发送前阻断排队与后续请求，不动已在途；按profile持久，默认关，需显式env开启，guard不自动清、仅人工reset。lead独立复跑新20/20、相关既有75/75＋lifecycle6/6、npm run check exit0、致命0。尚未实机启用（测试号仍stopped）；下一步仅测试号opt-in并自然复发观察，不自动重登、不人工造5000。

- 回合99事故（21:49，事故已止损）：为加载per-profile opt-in重启控制台时lead漏带旧安全env，测试号新进程c1自动买8笔材料共38,123金币并升级花朵4次（成本账本未记），还有FML扫描；金币119,315→4,541（净−114,774，混合同期收入）。发现后立刻只停测试号并恢复控制台四安全env；21:57重启的测试号c1/c2三者均skip、金币不再减少、健康。详见 docs/specs/2026-12-30-session-rejection-forensics/rollout-incident.md。

- 回合100（22:29–22:41，b6f6ef0实机早期验证）：仅测试号opt-in true且安全env保持，官方start新进程；c1收到5201后share11/14首次10m、礼包8按shop下限2h并持久；c15到期只各重试一次，均5201且consecutiveFailures=2/cooldownMs=3600000/persisted true，until约23:40:33；c16无立即重发，healthy/error0，金币维持5183（无新购物/升级）。验证前两级退避及跳过；6h/24h与跨重启继承仍待自然到期。

- 回合100续（23:04–23:05）：77fd7f9首版enter门控实机失败（enabled15无真实候选导致gate永假）已停；按真实静态候选交集修e732e3a，92/92、check即过并仅start测试号。新进程c1/c2实际 `freeGiftbagEnterSkipped shareIds=[8]`、freeGiftbagPlan0、无enter/share8重发；share11/14跨重启仍从持久退避count2 skip约2161秒，到期23:40:33待验6h档。状态healthy/error0，金币5599未再异常消费。
- 回合110（2026-12-31 07:33–07:35 CST）：夜间主号任务正式结束、两号均停后，仅正式start测试号（23:33:57Z新进程），主号保持停止。新进程c1 healthy/error0；因上次停号已跨过多个到期点，c1只做一轮到期尝试：share5一次→count1/10m至23:44:21Z，share8计数2/2h至01:34:05Z，share9/10各一次→count2/1h至00:34:05Z，share13两次调用（旧双入口问题，同轮第二次仍发，最终账本count2）→count2/1h，share11/14各一次→count4/24h封顶至23:34:05Z，均5201；c2只剩CooldownSkip×5和freeGiftbagEnterSkipped，无新Claim，健康持续。另回看凌晨跨日旧测试号：c76（15:59:43Z）仍额度耗尽，c77（本地跨日后）自然恢复一次Claim尝试但5201，随后c78起持久退避到停号，未取得第三次成功，不把未知码写成永久失效。
- 回合111（07:44:39 CST）：测试号新进程自然c14 share5到期，仅发一次request→5201，count1→2、cooldown_1h、until 08:44:39 CST、persisted=true；c1成功后所有 expire前周期无重试。主号全日停止；test c15 healthy/unhealthy0/error0/login normal。记录r80旧Phase2A阻塞转为done（新进程c4前自然出现2次customerOrderDueEvent且无错）。
- 回合112（08:34–08:35 CST）：测试号新进程c86自然到期，share9一次、share10一次、share13同轮两次（旧双入口，各5201），均升为count3/until14:34:14 CST（6h）；share5（08:44:39）与share8（09:34:05）尚未到期未发；share11/14仍在24h封顶。c86后healthy/unhealthy0/error0/login normal，随后预期只剩CooldownSkip。
- 回合112续（08:44:39–08:45 CST）：share5自然到第3档，c99仅一次`specialOrderSubmitFailed`（5201）→`consecutiveFailures=3`、`cooldownMs=21600000`、until14:44:50 CST，账本count3；无第二轮重试。c99 healthy/error0，share9/10/13/8仍在上一档无提前请求。
- 回合112部署（08:53:42–08:54:42 CST）：lead独立45/45、npm check exit0后提交0a8c153并同步r100 spec/acceptance/notes（旧“share13未知失败仍两档各试一次”被实机推翻，新合同：首档结构化数字未知即停余下ext，非结构化旧行为保留）。仅正式stop→start测试号加载；旧exit0，新startedAt00:53:47.814Z，c1/c2健康error0。持久账本继承无新Claim：新日志仅10条CooldownSkip、2条礼包EnterSkipped，旧07:33日志的110轮统计未混入。share13下个自然到期14:34:14，尚待实机验收。
- 回合117推理（14:34:48–14:35:16）：部署后新进程c480自然share13到期，只1条ClaimFailed(ext id0)、紧随1条Cooldown count4→until2027-01-01T06:34:48.186Z=24h封顶；全日志该新进程仅3条ClaimFailed为share9/10/13各1，无share13 id1。此前c1–c479仅Skip，健康/error0，未触发5000。0a8c153实机验收成立，24h到期/成功清账未自然发生。
