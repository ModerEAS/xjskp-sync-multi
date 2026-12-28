已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

# 在线资源与 active game.js 的 gs 协议调用级审计

- 任务：`task-250` rev42；Timeline `tree=tree-4d8edd577e4b1db5` / `online-protocol-inventory-r87`。只新增本报告；严格只读本地文件，未联网、未发请求、未登录、未碰worker/运行状态/业务代码/测试、未做Git写。
- 范围：`runtime/online-game-resources/` 已下载的37个bundle脚本、37个import pack、37个展开配置，以及active `runtime/tmp/official-541.0.24/extract/tar/game.js`（12,084,649字节，541.0.24）。同时只读 `work/automation-game-contract.mjs`、work生产代码与既有报告。
- 口径：本文是**静态语法/字符串/配置面证据**，不是实机回包，不证明当前有权领取或接口执行成功。旧报告中的资格/在期结论只作二手证据并注明，本轮没有重新读运行账本。

## 1. 结论摘要

1. **在线新增资源没有新增gs协议调用。** 37个bundle `index.*.js` 中仅8个有实质代码（`dy_2001..dy_2005`、`internal`、`main`、`miniGame_wx`），其余29个是584–626字节的 `System.register` 依赖壳；全部37个脚本没有完整gs接口字符串、没有 `gs.` 命名空间引用，也没有 `request2`/`_ifaceName`。另11个 `src/` 引擎/引导脚本同样零命中。37个import pack共解析425,966个字符串，原始JSON内也无协议指标；37个展开配置无协议指标。**当前能看到的业务协议调用集中在 active game.js。**
2. **active game.js 的全量可复核基线**：AST核实共有 **787个不同的完整gs字面量方法名、869次出现**；其中 **792个静态字面实参调用点**（`request2`/`requestWithErr`/`wait`/`waitWithErr`，对应782个唯一名），另1个三元实参调用点给出2个字面接口（`gs.index.reLogin`/`gs.index.login`），108个动态拼串调用点、1个 `_activeIfaceName` 字段调度调用点。即 **902个语法调用点候选**。其余75次完整字面量出现是挂起白名单、事件/响应比较、路由标识、重连登记等，不是调用。
3. **把动态调度按赋值与继承展开，是可能名字的上限，不是已执行清单**：128处 `this._ifaceName="…"` 字面赋值（128个类、126个不同值），40个类中有108个拼串调用点（105个`request2`+3个`wait`）。按类赋值和继承可展开为 **1,243个不同接口名**；另 `_activeIfaceName="gs.usr.activeEmoji"` 的通用激活调用实际补出 `gs.usr.activeEmoji.active`，动态侧合计 **1,244名**。这里面有覆盖/重载歧义，详见§3，不能把1,244个都写成已接或可领。
4. **与合同对照**：`AUTOMATION_GAME_CONTRACT.interfaces`共94项。**90项**能在上述调用候选找到同名（87个字面名+3个动态：`gs.actYzCall.dailyRecv`、`gs.actCyclicNote.enter`、`gs.actCyclicStory.enter`）；其余 **4项**是合同明确标注`reference`的本地快照/比较标记，客户端既不发送也没有对应IArg，不应计作漏接游戏协议。work生产代码（排除测试、合同自身/结算映射、包副本）中完整gs名恰好也只有这94项；**没有发现“work已在用但合同漏登记”的完整接口名**。
5. **调用候选的未接面很大但绝大多数不是确定收益**：上述1,995个调用候选唯一名（784个字面名+1,244动态名−33重叠）中，90个合同已列、**1,905个未登记**（697个字面名+1,241动态名−33重叠）。未登记不能等同可做，更不等同免费。最值得先做账本核实的仍是旧扫面已筛出的少量：花艺图鉴首造经验（ByVase）、花笺集芳进度档、花之密令/花灵密令免费轨、每日助力卡；它们分别受“已做且未领/活动与积分/主线590、680门槛/活动期与每日次数”制约。详见§4。

## 2. 在线新增资源逐项检查（先排除“下载了但没看”）

| 类别 | 本地数量/体量 | 本次检查 | 协议命中 |
| --- | --- | --- | --- |
| bundle脚本 | 37个；8个实质、29个壳 | raw全文扫描+解析 `System.register`模块名/体积分流 | `gs.完整接口`0；`gs.`命名空间0；`request2`0；`_ifaceName`0 |
| 其他已下载模块 | 11个 `src/`脚本（含引擎/引导） | 与上合计48个成功模块逐文件raw扫描 | 完整/`gs.`0；10次裸词`gs`全在`cocos-js/cc.*.js`，是引擎压缩后的矩形工厂函数/别名，不是协议对象；`request2`/`_ifaceName`0 |
| import pack | 37/37为合法JSON；19,441,067字节，递归字符串425,966个 | 原始JSON扫协议指标并统计数组/字符串结构 | `gs.完整接口`0、`gs.`边界0、`request2`0、`_ifaceName`0；raw无`function`/`=>`，是资源索引/序列化数组而非脚本源码 |
| 展开配置 | 37/37可读JSON | 逐文件扫接口及请求指标 | `gs.完整接口`0、`gs.`边界0、`request2`0、`_ifaceName`0 |
| active game.js | 12,084,649字节 | TypeScript 5.9.3 parser逐节点遍历+raw位置对照 | 见§3 |

- 下载证据来自 `runtime/online-game-resources/download-modules.json`、`download-import-packs.json`、`download-configs-expanded.json` 与对应镜像树；当前仍在本地。本文只引用相对路径。
- 结论限定于上述可读文本/JSON；未对native图片/音频做OCR或语义分析，也不把import pack里的资源名/本地化词当可调用接口。旧 `docs/specs/2026-12-28-online-resource-inventory/report.md` 已记录project.json未取得等缺口，未改变。

## 3. active game.js：从字符串字面到调用点的对账

### 3.1 AST口径与计数对账

- 对整个文件做语法树遍历，分别记录StringLiteral/模板片段、Identifier `gs`、CallExpression的callee和实参，不用简单grep当调用。完整接口名匹配 `\bgs(?:\.[A-Za-z0-9_$]+){2,}\b`；raw正则、AST字面节点两路对账均为**869次/787名**，逐名次数完全一致。
- 原始`gs.`片段共978次：869次完整名 + 108次动态拼接的`"gs."`头 + 1次`"gs.index."`前缀表（`@8569724`供`setIgnorePaused`拼出`gs.index.createUsr/login/reLogin`，是暂停控制配置，不是第四个调用入口；这三名各有真实请求处）。AST字符串节点另见4个仅含`gs.`子串的非接口文本（如`src/settings...json`）和2个引擎裸`gs`变量，均剔除。
- **无直接 `gs.xxx.yyy(...)` 属性调用**：所有gs接口方法名都作为字符串交给统一请求/等待层；因此“名字出现”必须继续看是不是实参。

| 角色 | 次数/名字数 | 判读 |
| --- | --- | --- |
| `request2`直接字面量实参 | 787次 / 782名 | 真实客户端请求调用点；可变回调参数不是接口 |
| `requestWithErr`字面量 / `wait`字面量 / `waitWithErr`字面量 | 3 / 1 / 1次 | `sdk.moniPay`、`sdk.sendGoods`、`sdk.payByMoney`、`zooDecorate.equip`、`sdk.checkRchg`；支付/渠道与普通免费接口须分开 |
| 三元第一实参 `e?"gs.index.reLogin":"gs.index.login"` | 1调用点、2名字 | `@8572308`附近；这两个名字不在这792个字面调用里，`reLogin`只由此出现 |
| `request2("gs."+…+"."+方法, …)` | 105调用点 | 动态模板；不是静态方法名 |
| `wait("gs."+this.getRoute()+"."+方法, …)` | 3调用点 | ZooGame 延迟等待入口 |
| `request2(this._activeIfaceName,…)` | 1调用点 | `BaseProxyItemCtrl.active @8621434`，字段只在`@8623508`赋值`"gs.usr.activeEmoji"`；实际名为新增的唯一具体候选`gs.usr.activeEmoji.active`，实参`{itemId:…}`来自所代理活动项，需配置资格 |
| **以上合计** | **902个语法调用点候选** | 792直接字面点 +1三元点 +108动态拼串点 +1字段点；实际发不发、成功否未知 |
| 非调用完整字面出现 | 75次 | 51次在挂起/特殊处理名单数组；20次路由/响应分支或赋值等BinaryExpression；1次心跳接口映射属性；3次`setResendWhenReconnect`重连登记。登记/比较不是本次发出请求 |

- 75次非调用里，字符串**从未出现在任何直接调用实参**的完整名有3个：`gs.actIpFlowerDance.enter`、`gs.productExchange.unlockShelf`只在名单数组；`gs.usr.activeEmoji`是字段赋值前缀。注意`gs.actIpFlowerDance.enter`仍可能由基类动态模板展开出来，不能反过来说服务端不存在；只是该字面出现本身不是调用。
- 三元/动态调用使名称计数不能简单用“ops数量”：`request2`共901个调用表达式，其中7个是`gw.*`、其余是gs直文/动态/三元/字段；`requestWithErr`9个调用中6个是内部尚未绑定接口变量的转发包装（`e/r/n`等），不产生新方法名；`waitWithErr`8个中只有1个gs字面，其余是`gw.*`或内部转发。统一转发器、重连重放、`this.request(...)`通用HTTP不另计协议名。

### 3.2 动态调度：能扩到什么程度、哪里不能当真

- 识别到108个直接拼接调用点，分属**40个定义类**；接口部分来自 `_ifaceName`（包括先赋给方法内局部变量`n/o/s`再拼接）、ZooGame的`getRoute()`字符串switch。128处`_ifaceName`字面赋值分布在128个类、126个不同值（`flowerPass`/`flowerElvesPass`各有两处类字段重复），通过 `__extends`/`__reflect`与父类映射还原继承。
- 展开方法：对每个模板`gs.<实例的实际_ifaceName>.<方法>`，枚举该类及其后代已赋的接口值；ZooGame用switch列出的6个route（`zooGamePop/2048/Elim/Dessert/Merge2/Spool`）代入`enter/play/reStart/result/useItem`。1280个“模板×值”实例去重得到**1,243个动态具体名**，加上`activeEmoji.active`为1,244。它们与字面调用集合重叠33名；合计调用候选1,995名。
- **这是上界/可能名集合，不是精确运行时集合**：①按继承把所有后代值代入基类方法，但子类可能重写同名方法，使基类模板不在该子类生效；②不同层可能产生同名不同实参，最清楚例：`gs.actFlowerCoupon.recv`既有子类自己字面`request2(...,{batchId:e,tierId:r})`，又被基类通用模板展开成`{batchId:e,idx:r}`。真正走哪个由运行时原型方法决定，不能据展开给错形参；③实例是否在期、类是否实际创建、分配/抽取/购买资格、服务端是否开放均未证。
- 因而：**字面量869次/787名与调用点792/902是直接可复核语法事实；1,244动态名只可作待证目录/定位线索**。动态模板本身105+3个调用点计入902；把1244个展开名都写成“实际调用”或“可领”会夸大。若能拿到运行态源码映射/实机trace再收紧；本轮不联网、不请求，遵守此边界。

### 3.3 与合同、work实现及分类对照

| 分类 | 数量/事实 | 说明 |
| --- | ---: | --- |
| 合同登记项 | 94 | `interfaces`实际数组长度；不能直接用94当wire协议数 |
| 已接且有客户端语法对应 | 90 | 87个字面名 + `actYzCall.dailyRecv`/`actCyclicNote.enter`/`actCyclicStory.enter`三个动态展开名；只是登记/代码已接，不代表每项开关已开或当前可领 |
| 合同里的非协议本地引用 | 4 | `orderFlower.finish`、`orderFlower.refreshOrder`、`orderCustomer.enter`、`orderCustomer.refreshOrder`均`reference`；合同注释明说内部权威快照标识、从不请求。全名在game.js零出现（`finish`只作为更长方法名子串），动态展开也无，保留为本地比较用 |
| 有调用候选、合同未接 | **1,905个唯一可能名** | 未登记字面名700=有直接调用697 + 无直接调用3；未登记动态展开名1,241（含与字面调用重名33）。因此不能只报700，也不能只报1241；去重后1,905 |
| 其中全新/纯动态无完整字面同名 | **1,207** | 1,244动态名－34个与完整字面名重名－3个合同已接。它们由继承/字段拼名才见，**语法上真实可达但运行时是否实例化/有资格未知**，不是已发现新可领 |
| 已识别关闭/强条件示例 | 小表见§4 | 静态 `c_open`主线/closed、活动实例在期、每日/进度/资格，均须逐项账本；不能把旧报告“另一账号已满足”套到测试号 |
| 付费/资源消耗风险 | 至少59个未登记字面名含buy/pay/draw/gift等字样，另有SDK支付调用 | 词法是风险筛选不是付费定性；明确有`gs.sdk.payByMoney`/`moniPay`、`gs.battlePass.buyLvl`及大量`giftBuy/draw/openBox`，不得因方法名含recv/reward就调用。未验价格/货币的一律不归免费 |

- `work`生产源码（只读扫非测试、排除合同自身与结算映射等；含相应协议名字的模块）中完整gs方法名集合恰为94，与合同登记集合相等。说明当前登记与生产代码没有“多一个未登记调用”的漂移；不表示94个全是独立发放动作（含参考标识、查询/进入/付费/关闭等）。
- “有调用候选未接”只表示客户端有请求形状而合同没登记，**不表示适合补接**。其中消耗/抽奖/付费/展示/交易类应先排除，且接任何新接口都需另立需求、冻结合同、风险评估与实机预算，本轮不修改不发送。

## 4. 未接候选中值得继续只读核实的短表

下列**方法名、形参、调用位置是本轮fresh AST证据**；收益/开放条件来自既有的 `docs/specs/2026-12-28-gameplay-gap-scan/systematic-sweep.md`、`activity-free-sweep.md`及 `docs/specs/2026-12-08-interface-line-inventory/spec.md`的静态取证。它们是二手上限，不是当前可领结论。按“纯领取、免费、已有静态资格线索”优先，而不是按名字含recv。

| 优先级 | 未登记方法（客户端形参） | 本轮语法证据 | 旧资料静态收益/门槛（须重新只读核账本） | 主要风险/处理 |
| --- | --- | --- | --- | --- |
| A1 先核 | `gs.collectRwd.recvArtCreateRwdByVase`（`{flowerArtId:e}`） | 字面request2 `@8745850`；合同未登记；同族`recvArtCreateRwd`也存在但旧报告判非真实入口 | `c_flowerArt.createRwd`约1,724条中1,723条为`[[6,1]]`，item6=花艺经验；`c_flowerVase.achExpAdd=1`；首次做出对应作品/花瓶组后可领一次 | **只给花艺经验，不是金币/元宝**。需先只读确认作品已做出且该档未领；若未做出或已领就不发。没有直接花费证据但不等于当前有收益 |
| A2 条件核实 | `gs.actCyclicNote.recv`（`{batchId:e,idx:r}`） | 字面request2 `@8896459`；与已接的`.recvTaskRwd`不同；未登记 | `c_act[4002]`花笺集芳10期，旧12-25快照在期；进度档一次；旧状态测试号`cyclicNote.score=0`、无待领 | 分数未达阈值就无权；先核当前在期+已领/分数。不能因“在期”就调用，也不能用另一高等级账号score |
| A3 主线后免费轨 | `gs.flowerPass.recvOneKey`（`{bid:e}`） | 动态：`FlowerPassBaseMgr`的`recvOneKey`，方法内`o=this._ifaceName`，值`flowerPass`，请求模板`@8862546`；未登记 | `c_flowerPass`time=19的40档有`freeReward`；`c_open.sys_flowerPass`为`$mainTask>590001`（严格大于，须先完成并领590进入600）。旧报告称只领免费档，金额配置面值非实收 | 先核在期、bid、免费轨lvl/已领集合。**绝不碰payReward/buyLvl/unlock或付费档**；手动`.recv`的rwdType/lvl语义旧报告未证，不据名猜 |
| A4 主线后低优先 | `gs.flowerElvesPass.recvOneKey`（`{bid:e}`） | 与上同一动态模板，由`FlowerElvesPassMgr`赋值`flowerElvesPass`具体化`@8862546`；未登记 | `c_flowerElvesPass`time=18有免费40档；`c_open.sys_flowerElves`为`$mainTask>680001`，还需花灵系统已开放；门槛比A3更高 | 先核680后门槛、花灵开放、活动/免费账本；禁止付费解锁。测试号当前静态主线未到（既有状态520），不是现在可做 |
| A5 活动恢复才可 | `gs.actJyCall.dailyRecv`（`{batchId:e}`） | 动态具体名：`ActJyCallCtrl`赋值`actJyCall`，`@8934200`请求；未登记 | 免费助力卡`c_actJyCall.$dailyGetItem=[1041,3]`、日上限20；`c_open.actJyCall`静态主线>680001；旧快照无活动实例7201，当时不在期 | 仅在期且今日未领时可能一次；先核`ext.actJyCallData.tdyCnt`。不要调用`draw`消耗卡；活动不在期则移出 |
| A6 需做任务 | `gs.actFlowerCoupon.recv`（字面`{batchId:e,tierId:r}`，`@8996651`） | `ActFlowerCouponCtrl`自己的字面request2；未登记。基类通用展开还给出`{batchId,idx}`是重名覆盖歧义，**不得据此选形参** | `c_open.act_flowerCoupon`静态主线>680001且需活动type7601；旧快照无7601。需完成每日任务动作、处于`recvHours`窗口、每日一档；券码/外跳库存未知 | **不是零动作免费**，且券码敏感不可打印/自动外跳；先核在期、小时窗、任务/领取映射。未证资格不调用 |
| U1 未知触发 | `gs.rwd.recv`（`{type:e}`）；同族`setCanRecv`也是请求而非查询 | 字面request2 `@8587614`；未登记；`work`未引用 | `c_rwd.triggerByClient=1`的记录存在，但旧扫面未定位触发源/是否需先触发；仅凭`rwd`名不能认定每日可领 | 保持未知；先静态追各type的UI/触发端与账本，不发送探测。`setCanRecv`更不是领奖证据 |
| U2 资格未知 | `gs.reserve.checkRwd`（`{}`） | 字面request2 `@8751089`；未登记 | `c_reserve`7行；旧扫面称有预约奖励候选，但资格、是否邮件/通知发放、能否主动查均未明 | 空形参不等于无门槛；不把查询名当领奖。保持只读追触发条件/邮件账本 |
| C1 条件/历史 | `gs.actOfficials.recvGrpReachPrize`（`{batchId:来自_actCtrlMap[e],taskId:r}`） | 字面request2 `@8641394`；调用前从`_actCtrlMap[e]`取batchId再发；未登记 | `c_actOfficials`静态20档，旧资料称曾最高固定元宝，但旧快照不在期；同族`enter/useItem/buyItem`也未登记 | 不在期/无资格不发；**buyItem/useItem是另一消耗动作，不混入免费表**。要等恢复且在期再只读模板+已领 |
| C2 已关闭/渠道 | `gs.actMamaCall.dailyRecv`；`gs.gameClub.recvTaskRwd`；`gs.taskAch.recvOneKey` | 前两为动态展开：`actMamaCall.dailyRecv` `@8927389`、`gameClub`为真实字面request2 `@9030781`；taskAch字面`@8687052`；均未登记 | 玛玛旧`c_open.closed=1`（已关闭）；游戏圈需对应SDK/外部任务；taskAch单条`gs.taskAch.recv{id}`已登记；一键入口是否有新增可领/仅是同族便捷方式未证 | dailyRecv已关闭不列待办；游戏圈用户未授权渠道不自动做；任务一键顶多邻接便捷入口，**不是新免费资源**，不优先 |

- A1/A2是仅有的两种“字面名明确、旧报告已做过资格/收益核对、仍保留候选”的方向；A3/A4配置面值较大，但被主线严格门槛与免费/付费轨区分约束。A5/A6活动型首先看**当前是否在期、账号资格/账本**，不能把另一账号截图/旧快照外推。U1/U2证据不足，只列研究队列，不列可做项。C组是防重开及风险边界。
- 其他未登记字面任务/福利变体如`gs.taskSys.recv{taskId}`与`recvOneKey{classify,grpId}`、`gs.taskInv.recv/recvOneKey`、`gs.battlePass.recvAll{bid}`、`gs.signType.sign`、`gs.channelRwd.recvLoginRwd/recvDailyDesktopRwd/...`确实存在调用，但本轮没有逐条取得“新增可领且免费”的配置/按钮/账本证据。它们不能因名字像领奖就升级；需分别查旧`2026-12-08-interface-line-inventory/spec.md`分类（任务/图鉴、付费活动、渠道SDK）后另列。渠道/粉丝/桌面奖励依赖账号资格且旧报告已列SDK或外部任务边界，不属通用每日免费。
- 不应列入免费候选的调用还包括：`gs.sdk.payByMoney`、`gs.sdk.moniPay`（真实客户端支付路径，非合同接口）；`gs.battlePass.buyLvl`、`gs.taskSys.giftBuy`、`gs.actOfficials.buyItem/useItem`、以及各活动`giftBuy/draw/openBox/reforge/...`。其中是否有免费抽奖次数须读成本字段；在未证之前统一按可能消耗资源处理。

## 5. 所属bundle/模块与源码区域分布

- 37个下载bundle脚本/37import pack/37展开配置/11其他下载脚本：gs调用点均为0（§2）。因此902个调用点全部属于active `game.js` 单文件内的主控制器/网络入口代码，而非在线新增bundle。全部位于字符偏移约8.25M–9.18M；没有在引擎引导区或末段资源加载代码中发现gs调用。

| game.js字符偏移（0基，每10万一段） | 字面helper调用点 | 动态拼串点 | 三元/字段特殊点 | 合计 |
| --- | ---: | ---: | ---: | ---: |
| 8,200,000–8,299,999 | 4 | 0 | 0 | 4 |
| 8,500,000–8,599,999 | 15 | 0 | 1（三元登录） | 16 |
| 8,600,000–8,699,999 | 124 | 3 | 1（`_activeIfaceName`） | 128 |
| 8,700,000–8,799,999 | 192 | 0 | 0 | 192 |
| 8,800,000–8,899,999 | 227 | 23 | 0 | 250 |
| 8,900,000–8,999,999 | 113 | 64 | 0 | 177 |
| 9,000,000–9,099,999 | 88 | 14 | 0 | 102 |
| 9,100,000–9,199,999 | 29 | 4 | 0 | 33 |
| **合计** | **792** | **108** | **2** | **902** |

- 字面调用按命名空间粗分（含一接口多次调用）：`fml`39、`usr`34、`photo`29、`zoo`22、`fmlRace`19、`usrLand`17、`actMerge2`15、`frd`15、`flowerMarket`14、`usrExtra`12、`act`12、`productExchange`11；其余见§3可复核字面集合与§6旧表。命名空间计数不是可领数量，且注册合同只覆盖其中一部分。

## 6. 旧inventory/interface文档是否已列、是否遗漏

核查的旧文档：`runtime/tmp/interface-line-inventory/full-inventory.md`、`docs/specs/2026-12-08-interface-line-inventory/spec.md`、`docs/specs/2026-12-16-auto-claim-gap/inventory.md`、`docs/specs/2026-12-28-gameplay-gap-scan/{systematic-sweep,activity-free-sweep,farm-growth-sweep,upgrade-waterwheel-gaps,social-features-sweep,ledger-followup,daily-wish-animal,weekly-quiz}.md`。只抽文中完整`gs.*.*`名再与本次AST全集对照。

| 文档/组 | regex到的不同完整名 | 本次集合可匹配 | 备注 |
| --- | ---: | ---: | --- |
| `interface-line-inventory/full-inventory.md` | 109 | 109 | UI线机器全表，全部可对到客户端语法名 |
| `2026-12-08-interface-line-inventory/spec.md` | 87 | 86 | 唯一不匹配是占位`gs.x.y`，非真实接口 |
| `2026-12-16-auto-claim-gap/inventory.md` | 86 | 86 | 历史差距清单 |
| `2026-12-28`八个sweep文档 | 合计去重后余项 | 全部命中 | 含 `systematic-sweep`18、`activity-free-sweep`17、`social-features-sweep`10等 |
| **八/十文档去重** | **179（含1占位）** | **178个真实名** | 与本次调用候选交集178；其中合同已列47、合同未列131 |

- **没有发现旧文档列了不存在的完整gs名**（除明确占位）；旧文档已做过价值筛选，本次新AST没有推翻其中任何候选方法名。`sign.sign_seven`、`taskAch.recv`等旧时候选现已在合同；`collectRwd.recvArtCreateRwdByVase`、`actCyclicNote.recv`、`flowerPass/FlowerElvesPass.recvOneKey`等仍不在合同，与旧资料一致。
- **但旧文档远非完整协议字典**：178个真实名仅占本次1,995个调用候选的8.9%；字面调用名覆盖163/784（20.8%），动态展开名只覆盖22/1,244（1.77%）。合同未登记的1,905个可能名中，旧docs只提到131个，尚有1,774个未提及（多数是继承/通用模板展开的长尾活动方法，不能直接当新机会）。旧文档另有 `flowerPass.*` 等前缀式/描述式写法未计入完整名regex，不是遗漏投诉。
- 旧 `activity-free-sweep.md` 有些“最新状态已满足/等级40、主线4260001”引用自非授权测试号，`systematic-sweep.md` 已提醒不能套到测试号。本报告仅沿用其配置表/客户端静态证据，不沿用那些资格结论；任何后续动作须重新只读授权测试号账本+在期实例+合同/预算。

## 7. 边界、未知与不做事项

- **未执行**：未运行bundle、未发HTTP/游戏请求、未登录、未读取或改动worker/运行状态账本、未改合同/业务代码/测试/配置/默认开关、未写Git；只新建本报告。旧报告的真实资格结论未作本轮重新验证。
- **解析边界**：AST精确覆盖字面模板/拼接；继承展开只按字面赋值和`__extends/__reflect`求后代并集，未做完整类型流/运行时mock，因此1,244只是上界且含被重写模板的重名冲突；非同名字符串传参是否有由服务端返回再拼出的gs名无法静态排除。没有看到`gs.foo.bar()`直接属性调用，所有接口名都由统一请求层作为字符串处理。
- **资格边界**：合同90项是登记/调用对应，不是运行时开关清单；1905未登记名更不是1905个可领奖励。短表的免费/门槛是旧资料静态设计，活动在期与否、已领/分数/免费轨等级、库存/券码/次数都必须实时账本确认。不得为了查资格而盲发任意`recv/check`，不得用另一账号/旧截图冒充实测。
- **建议下一步**：若要补协议，先围绕A1/A2做纯只读账本核实，再决定是否立受控单次试验；A3/A4等主线解锁后另议。先排除付费、消耗、抽奖、交易与外跳券码。任何新接口须走合同/IArg/开关默认关/fail-closed/预算/实机前后差分，不在本审计范围。
