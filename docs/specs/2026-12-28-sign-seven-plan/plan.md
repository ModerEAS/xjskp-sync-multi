已读手册：AGENTS.md；docs/guides/workflow.md；docs/guides/automation.md；docs/guides/safety.md；docs/guides/code-gates.md

# 七日登录 `gs.sign.sign_seven` 可行性与最小安全门计划

- 日期：2026-12-28
- Status: Draft（只读方案；未实施、未授权实机）
- 任务：Timeline `tree-4d8edd577e4b1db5`；`sign-seven-feasibility-r75`；共享任务 `task-228` rev111。
- 范围：只读查协议、资格、安全和计划；未登录、未发请求、未截图、未改业务/测试/默认/设置。唯一写入本文件。

## 1. 目标与验收口径

判断七日登录是不是真实的免费候选、当前账户是否有资格、现有自动化是否已有等价逻辑，以及若将来实施，怎样用最小的隔离门避免误发、重复领、花元宝或泄露账号数据。

- 已证实：配置和客户端存在独立入口与独立的每日账本；静态前置条件已满足。
- 未证实：当前账户 `recordIdxOfSeven` / `lTime_seven` 和运行态开放覆盖；因此现在不能称“可领”或“已领”。
- 金额口径：下列奖励均为 `c_sign#1..7.rewards_seven` 的配置面额，不是当前可领、更不是已收。

## 2. 有效版本（先排除旧指针）

只读调用 `readActiveGameRelease({rootDir:process.cwd()})` 返回 `releaseId=541.0.24-2d0f2e199d6f--f950a`，`code.appVersion=541.0.24`、`data.dataVersion=f950a`；`getDefaultStaticConfigPath()` 的实际文件名是 `g-data.f950a.text`。解析入口在 `work/game-release-version.mjs:26-30,70-107`；`work/static-config-path.mjs:143-167` 优先取这个有效发行版，而不是旧数据指针。`runtime/status/game-data-active.json` 仍写 7eb77/522.0.8（12-08 旧值），不能当现行；本报告只对 541.0.24/f950a 负责。

证据文件：`runtime/game-data/versions/f950a/g-data.f950a.text`（单行密文，以 `work/flower-level-config.mjs` 解码；manifest 见 `runtime/game-data/versions/f950a/manifest.json:3-9`）；`runtime/game-code/versions/541.0.24-2d0f2e199d6f/tar/game.js`。下表 `game.js:114/149` 指这份新版文件，同文已注明可搜索的标识或偏移。

## 3. 已证实：配置、协议、规则

### 3.1 资格（静态前置已满足，但账本仍缺）

- `c_open#sys_loginSeven`：title **七日登录**，desc **七日登录领取珍品鲜花**，`cnd:[["$mainTask","260001"]]`，没有 `closed`、没有 `lvl`；入口 `c_mainIcon#3002`，`menuId=signSeven`、`openId=["sys_loginSeven"]`、`layerName=welfare/signSeven/SignSevenPanel`。
- `$mainTask` 在客户端是严格大于：`game.js:149` 的 `registerCnd` 返回 `curTaskId > Number(o)`，所以要求 260001 的意思是**已越过** 260001，恰停在 260001 不算；260002/520001 才算。 `c_task_main#260001` 是 index26“成功培育紫桔梗”；`c_task_main#270001` 是 index27“收获鲜花12次”。
- 测试号最新状态（`runtime/status/<测试号>/garden-status.json`，updatedAt 21:16:23）：主线 taskId=520001、index52，520001>260001，**静态 `$mainTask` 门已过**；等级20与本门要求的 lvl 无关。运行态 `openMap.sys_loginSeven` 若带 closed 仍可推翻，当前无该 openMap 证据。
- **纠正旧注释**：`$sevenDayOpen=270001` 是主线任务 ID，不是限时活动 ID（现版 `c_act#270001` 不存在）。它在 `game.js:114` 唯一用于 `_checkTaskMainFinishBySign`：当 `curTaskId==270001` 时触发一次 `_checkSignShow` 自动弹窗；不是领取条件、到期时间或活动实例。旧 `work/sign-config.mjs:125` 的 `activity-or-channel-gated` 说明已过时，不能据此判“没有活动所以不能领”。

### 3.2 请求、参数与返回

- 唯一写入口：`SignCtrl.sign_seven(day)` → `request2("gs.sign.sign_seven",{day:e},...)`（`game.js:149`，偏移8589305）。入参 schema 为 `IArg_sign_seven {day:0}`（`work/automation-game-contract.mjs:192-205` 已登记）。只接受单个整型 day；没有 patchDay、元宝、分享、广告或渠道参数。
- 客户端仅 3 个调用点（`game.js:114`）：① SignSeven 面板的 `_tap_btn_receive` 把当前选中日传 `sign_seven(day)`（@4266332）；② `_onExit_b` 在 `_signDay` 有值时自动发 `sign_seven(_signDay)`（@4267390）；③ 渠道加桌面板 `PAddDesktopPanel._tap_btn_recv` 复用同一接口、同一个 `recordIdxOfSeven` 和同一份 `c_sign.rewards_seven`（@4702095），不是第二份奖励。首阶段只考虑桌面常规七日登录，不收渠道/加桌/SDK 分支。
- **返回未知，不编造**：最新客户端只走通用 `request2`，成功回调不读取 `d` 的特定字段，也没有 `sign_seven` 的真实回包样例；既有 `sign.sign` 成功日志的 `dsName=G.ISyncData` 不能直接套到本接口。因此只能把“请求未抛错”当传输成功，**到账必须回读 `$usrTot.sign` 的 `recordIdxOfSeven` 和 `lTime_seven`**；不可依赖返回里的 `reward/value` 字段。

### 3.3 每日/一次性、互斥与时间

- 账本 `$usrTot.sign` 的 `recordIdxOfSeven`（现有12-09结构里为 0 起始数字）和 `lTime_seven`（最近一次时间）。`game.js:114` 的 `_refreshDayComps`（@4264352）按 `n=recordIdxOfSeven||0`、`s=(lTime_seven>=今天0点)` 计算：只有 `day==n+1 && !s` 可领；`h<=n` 已完成；`logic_signSeven` 用 `n<7`。所以客户端视角是：**1至7档、累计推进、每天最多1档，共最多7次；`n=7` 后停止**。客户端把缺失的 n 当 0（`||0`），自动化不可照做：缺失/非法→未知，不得假设0。
- `c_help#sys_signSeven` 原文：“玩家每日上线可解锁当日奖励，并根据当前解锁的天数领取对应奖励。每日0点刷新可解锁的天数。” 当前代码/帮助**没有**“连续登录”“断签清零”“活动过期清空”的字段或判断；仅今天是否已领由 `lTime_seven` 判断。旧 `docs/specs/2026-12-08-interface-line-inventory/spec.md:50` 写的“连续7天、断签重置”没有现行代码/配置支撑，属待服务端核实的旧推断。
- **不与普通每日签到互斥**：七日调用 `gs.sign.sign_seven`，普通日签调用 `gs.sign.sign`，各有 `lTime_seven`/`lTime` 与 `recordIdxOfSeven`；七日路径不调用 `sign`。区别只在自动弹窗优先级：`_checkSignShow`（`game.js:114`）在 `recordIdxOfSeven<7` 时只弹七日，完成后才走每日签到；不是领了任一边就不能领另一边。
- 没有 `patchDay` 或付费入口；这是独立免费步骤，不应把 `gs.sign.sign` 的付费补签逻辑混入。

### 3.4 配置奖励上限（仅面额，不是实收）

`c_sign#1..7.rewards_seven` 每档 5 条，拆重复项后：

| 天 | 奖励 |
| --- | --- |
| 1 | 水滴40、加速卡15 |
| 2 | 元宝100 |
| 3 | 花坊币188、随机培育材料5、水滴50、金币18888、加速卡20 |
| 4 | 除螨液8、兽骨粉8、黄土8、强光能量瓶2、水滴65 |
| 5 | 元宝188、加速卡40 |
| 6 | 抑菌剂8、草木灰8、砂土8、微光能量瓶2、金币88888 |
| 7 | 轮生冬青1、杀虫剂12、蒜皮液12、砂土12、强光能量瓶3 |

七档静态合计：**元宝288、水滴155、金币107776、花坊币188、加速卡75、随机培育材料5、轮生冬青1**，以及杀虫剂12、抑菌剂8、除螨液8、草木灰8、兽骨粉8、蒜皮液12、黄土8、砂土20、强光能量瓶5、微光能量瓶2。若 `recordIdxOfSeven` 为 r，则当前理论剩余只能从 r+1 到7，**绝不能把全表合计当现可领**；实际到账和库存还要独立核验。

### 3.5 当前自动化状态

`work/sign-config.mjs:109-110,122-126` 已解析 `rewards_seven`，但只生成 `sevenDayNotice`；`work/sign-state.mjs:142` 明确免费候选只有日签/累计档，`:241` 只在报告挂 notice，不生成动作。契约虽已登记（`work/automation-game-contract.mjs:205`），经验归类为 none（`work/experience-settlement-iface.mjs:132-146`），`sign-claim-gate.mjs:7` 也明确拒绝 `sign_seven`；设置里没有 `claim*Seven` 键。**结论：现有 work 只有盘点/契约，无等价领取实现。** 普通日签今天已正常领并不能证明七日已领。

## 4. 当前账本证据缺口与未来只读探测

截至本次（22:39）只读计数：两账号 `runtime/status/*` 与 `runtime/logs/**` 对 `recordIdxOfSeven`、`lTime_seven`、`sign_seven`、`sevenSign`、`sys_loginSeven` 的命中均为 0（`runtime/status/<测试号>/garden-status.json` 没有签到字段；最新状态 21:16）。唯一旧快照 `runtime/tmp/activity-sync-probe/probe-9905-dump.json` 的 `$usrTot.sign` 显示 `recordIdxOfSeven=0`、`lTime_seven=null`，但当时 `taskTot.main.curTaskId=240001`，**尚未到门槛**；因此它不能证明现在是否有资格。结论：**当前资格未知，不能发 `sign_seven`。**

将来经授权后的最小只读账本探测（本日不运行、不登录）：

1. 复用现有只读登录快照通道（参见 `work/sign-scan.mjs:1-4,71-82`），但现有 `sign-scan` 输出**不含**上述字段，不能假装它能读；需先评审一个只加只读字段/白名单的极小扩展或一次性只读审计器。
2. 仅使用登录/同步回包，业务请求 0、额外 `lazySync` 0、不写状态；记录 `loginRequestCount=1`、`businessRequestCount=0`，不调用 `sign.enterSign`，不开 UI（开面板再退出会自动发 `sign_seven`）。
3. 只输出白名单：`signLedgerKnown`、`recordIdxPresent`、`recordIdxValid`、`recordIdxOfSeven`（只限 0..7 整数）、`signedSevenToday`（由受信时间与 `lTime_seven` 比较得到的布尔；不贴原日期）、`sevenGateOpen`（静态与 openMap 覆盖的布尔/unknown）、`mainTaskAbove260001`、`expectedDay`（1..7或null）、`candidateCount`（0/1）；绝不输出原始 sign 对象、原始时间串、账号标识或完整日志。
4. 判读：若账本缺失/非法/时间不可信或 `openMap` 证明关闭 → 全部 blocked；缺失的 record **不能当0**。只有 `recordIdxOfSeven∈0..6`、`signedSevenToday=false`、静态条件满足且无覆盖关闭，才把 `expectedDay=recordIdx+1` 交给下一阶段；`recordIdxOfSeven=7` 则无候选，结束。

## 5. 若未来实施：最小 fail-closed 边界与契约测试

1. **独立自动门，不接常规循环**：另设仅测试号9905显式开启的 `AUTO_ONLY` 单次门（建议值 `sign-seven-claim`；未改代码前仅为命名），要求 `ACTION=auto-loop`、`MAX_CYCLES=1`、显式队列间隔≥3000ms、显式单轮队列上限；不复用也不放宽现有 sign-claim 门。默认关，无设置页默认开。
2. **纯函数资格判定**：只从受信当前快照计算 `expectedDay`；条件为：`release` 已解析为含7档的当前配置、`sys_loginSeven` 按静态与 openMap 实际打开、`mainTask > 260001`、`recordIdxOfSeven` 为整数0..6、`lTime_seven` 可解析且不在今天、时间可信。任一字段缺失/矛盾/超界→候选0。候选 day 必须等于 `recordIdxOfSeven+1`，不可用界面选中值，不发任意/历史 day。
3. **请求与花费预算**：业务请求严格 1 次 `gs.sign.sign_seven {day: expectedDay}`；若回包未带可证明的新账本，至多再 1 次配对 `gs.usr.lazySync`。总业务预算≤2次；不同时发 `gs.sign.sign`、`recvGradeRwd`、`enterSign`、分享/SDK/加桌；不花元宝、不可补签。登录/启动必要请求另列预算，不能拿它们冲抵。
4. **落盘和确认**：发前 `pending`，发送时 `in-flight` 持久化到独立状态（建议 `runtime/system/sign-seven-gate/`，不含原回包）；成功只认“合并/回读后 recordIdx=before+1 且 lTime_seven 为今天”，不认 HTTP/回调 ok 单证。超时/断连→`delivery-unknown`；业务拒绝→`rejected`；账本不变或矛盾→`verification-unknown`；**以上状态都不重发**，要人工核对后再定。
5. **当日与全量防重**：`lTime_seven` 今日已领→0请求；`recordIdxOfSeven>=7`→0请求；同一轮回读后仍变化→停止。一次只推进一档，绝不以“补领历史”名义补第1至7天。

最低契约/回归测试（未来实现时；本轮只写计划）：

- 请求字面量只有 `gs.sign.sign_seven` 一次、参数恰为 `{day: expectedDay}`；不发任何其它接口（配对 lazySync 另算），也不走 UI。
- 资格矩阵：`recordIdxOfSeven=0..6` 且旧 `lTime_seven`/null → 候选日逐一为1..7；`=7` → 0；字段缺失/null、非整数、越界、`lTime_seven` 今天或非法、时间不可信、主线≤260001、openMap closed → 0。尤其注释测试“客户端把缺失当0，但自动化必须 unknown”。
- 预算/幂等：默认关0请求；开启后最大1次 sign_seven；确认后同日重入0请求；pending/in-flight/unknown 永不自动重发。
- 回包异常：抛错、`delivery-unknown` 不变更；成功但账本不增→至多1次 lazySync，仍不证→`verification-unknown` 且阻断。
- 回归：普通 sign/累计档、每日任务等既有测试不受影响；新门需覆盖打包/语法/类型门禁（`automation-game-contract` 已有登记，经验归类 none 已存）。

## 6. 优先级、风险与待确认

- 候选优先级：若只读账本有 `0..6` 且未领，七日登录是免费、单次、配置清楚的优先候选；若=7或字段缺失则不是现有收益项。当前尚无资格证据，不能排进直接执行。
- 风险：①实时 `recordIdxOfSeven/lTime_seven` 与 openMap 不明；②返回结构无样例，只能账本确认；③漏天是否清零/连续无证据，先按“每天最多一档、只推进下一档”做，不假设可重置；④`recordIdxOfSeven` 缺失不是0；⑤客户端 `_tap_btn_receive` 未本地校验 canReceive，且退出面板会自动发 sign_seven，因此绝不能靠开关卡片或“先看一眼”验证，必须直接受控接口；⑥渠道加桌复用同一写入口，首阶段禁用；⑦旧文档的“活动期/连续7天”与现行证据冲突，以本计划为准。
- 下一步：只读审批→扩最小白名单探测→若 `0..6` 且未领，再设计并实机验证独立单次门；本轮0请求、未实施。
