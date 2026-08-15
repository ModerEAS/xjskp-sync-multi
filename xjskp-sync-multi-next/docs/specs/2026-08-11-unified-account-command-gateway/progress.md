# 进度记录

Status: In Progress

## 2026-08-11

- 用户报告诸葛逸萱已连续升级，要求统一处理。
- 真实日志确认等待期成熟收获从 `79,290` 增至 `79,866`，越过 2% 保护上限 `79,772`。
- 代码确认正常循环使用经验保护包装，而 `waitWithOnlineHeartTick()` 仅使用停止包装并将原始 WebSocket 交给 `handleTimeCriticalGrowth()`。
- 用户明确同意统一为账号指令网关；规格状态冻结为 `Frozen`。
- 当前执行 T1；未进入 T2-T5。
- 未启动、停止或重启正式服务，未修改真实账号数据。

## T1：等待期成熟收获闭环

Status: Complete

- 先增加“两块成熟土地、第一块允许、第二块到达保护边界”的回归测试；旧实现按预期失败，实际发送了 `1001`、`1002` 两次收获请求。
- `waitWithOnlineHeartTick()` 现为等待期成熟处理创建经验保护请求包装，并在每次处理前同步最新权威状态。
- `harvestMatureLands()` 逐块收获时捕获动作级经验阻断：保留保护线前已成功收获的土地和经验，停止本批后续收获，不停止无经验自动化。
- 回归测试转绿：只请求 `1001`，经验保持在保护上限下方 `9,949,999`，`1002` 保持成熟，并记录 `experienceGuardActionSkip / experience-protection-boundary`。
- 定向循环回归 4/4 通过；`work/experience-settlement.test.mjs` 20/20 通过。
- `work/inspect-garden-cycle.test.mjs` 完整测试通过（退出码 0）。
- `npm run check` 通过；目标文件和规格目录 `git diff --check` 通过，仅有现存 LF/CRLF 提示。
- 未启动、停止或重启正式服务，未执行真实账号请求，运行中的账号仍使用启动时已加载的旧代码。
- 本轮严格停在 T1。下一步是 T2：抽取账号会话级 `AccountCommandGateway`。

## T1 部署验证

Status: Complete

- 用户明确授权“先部署 T1”。
- 使用项目正式 `stop-system.cmd` 在独立可见控制台停止旧服务；旧 PID `58180` 退出，43722 端口释放。
- 使用项目正式 `start-system.cmd` 在独立可见控制台启动新服务；新 PID `21396`、端口 `43722`、`lifecycle=ready`，根目录和 canonical runtime 目录正确。
- 停止接口按正式语义将账号运行意图设为 `stopped`；依据部署前快照，随后通过本地受保护 API 恢复原有两个 `loop` 账号，没有新增账号或改变运行模式。
- `2088412652822060` 与诸葛逸萱 `2088802400753333` 分别在线程 1、2 进入 `ready/running`，`desiredState/recoveryStatus` 均为 `running`。
- 观察 12 秒后两账号 `lastProgressAt` 均继续前进；新日志未发现 `cycleError`、`loopWaitError`、`workerStalled`、`experienceUnexpectedSettlement` 或非零 `cycleErrorCount`。
- 诸葛逸萱继续读取账号设置中的 2% 门槛；验证时为 21 级、`49,610/116,600`，尚未接近保护边界，因此未人为制造真实收益动作验证。
- 本次部署未进入 T2-T5，未修改账号设置。

## T2：账号会话级 AccountCommandGateway

Status: Complete

- 先增加独立网关红灯测试；初始因模块不存在按预期失败。
- 新增 `work/account-command-gateway.mjs`：每实例私有 transport、token、syncRef、上下文、全请求串行队列和连接代次，不存在模块级账号状态。
- 停止请求边界、经验分类/预测/保护、请求调用、结算合并与审计已进入独立网关模块；超大业务文件只保留依赖装配适配器。
- 正常循环和等待期不再分别创建经验包装器；正式账号 session 在登录后只创建一次网关，组团 runtime 绑定同一安全门面。
- 重连改为 `replaceTransport()` 原子换绑新 transport/token/sync，保留同一网关队列、请求序号和异常结算状态。
- 网关对所有 `none/pending/direct/conditional/unknown` 请求统一排队；内部权威经验刷新使用私有 transport 门面，避免递归进入公开队列导致死锁。
- 专项网关测试 6/6、停止链测试 14/14、关键经验/等待/组团回归 7/7 通过；经验结算、组团 runner 和完整 `inspect-garden-cycle` 测试均退出码 0。
- `work/system-package-plan.test.mjs` 5/5、`npm run check` 通过；新模块已加入绿色包白名单。
- 未启动、停止或重启正式服务，未执行真实账号请求；本轮严格停在 T2，未进入 T3-T5。
- 发现既存绿色包缺陷：当前 release 漏打 `work/flower-upgrade-state.mjs`，入口 import 报 `ERR_MODULE_NOT_FOUND`。该问题不是 T2 引入，后续正式打包/部署前需单独修复并增加依赖闭包 smoke。

## T2 打包修复与部署验证

Status: Complete

- 用户回复“继续”，明确授权修复绿色包依赖闭包并部署 T2。
- 先在 package plan 增加 `work/flower-upgrade-state.mjs` 断言；旧白名单按预期红灯失败，证明既存漏包。
- `WORK_FILES` 最小补入 `flower-upgrade-state.mjs`；其直接依赖 `flower-level-config.mjs`、`garden-state.mjs` 及传递依赖均已在白名单。
- 增加递归依赖闭包测试，从系统、自动化、版本查询和配置同步四个入口检查静态 import/export、字面量动态 import 与 `new URL(..., import.meta.url)`；当前无漏包。
- 根目录已有 `PORTABLE-RUNTIME.txt`，正式 `package-system.ps1` 会判定“当前目录已是绿色包”而拒绝再嵌套生成；因此使用同一 `package-green.mjs` 并显式限定 `release/xjskp-sync-multi-next` 重新生成旧 release。
- 包内 Node 导入 `work/inspect-garden-dryrun.mjs` 成功，输出 `package-entry-import-ok`，既存 `ERR_MODULE_NOT_FOUND` 已消失。
- 部署前最终快照：PID `21396`、`lifecycle=ready`、`runningCount=0`；言若与诸葛逸萱的权威 `desiredRuns` 均为 `stopped`，恢复清单为空。
- 使用独立可见控制台执行正式 `stop-system.cmd`；旧 PID 退出且 43722 端口释放。
- 使用独立可见控制台执行正式 `start-system.cmd`；新 PID `41972`、instanceId `b73381da-c0c0-47d3-a0c0-92777c42af52`、`lifecycle=ready`，root/runtime/canonicalRuntime 均正确。
- 部署后 `runningCount=0`、activeTasks 为空，两个账号继续保持用户停止状态；未擅自启动账号或执行真实账号请求。
- `flower-upgrade-state` 与 package plan 测试 14/14、`npm run check`、目标差异检查均通过。

## T3：持久等级上限与越级锁

Status: Complete

- 先新增独立持久状态机测试；模块缺失时按预期红灯，随后实现 `work/experience-guard-state.mjs`。
- 锁状态独立保存于 `runtime/system/experience-guards/<profileId>.json`，不混入 canonical 账号设置，也不复用会被周期刷新覆盖的状态摘要。
- 状态记录 `stateRevision`、`armedLevel`、`ceilingLevel`、`breached`、最近权威等级/经验、首次越级证据和重新布防记录；原子临时文件写入、rename 后回读校验。
- 持久状态绑定权威账号 UID 与区服；首次托管布防在身份不完整时失败关闭，换号、跨区、身份字段缺失及异常恢复重绑均不能覆盖旧锁。
- 账号网关在 session 创建、收益响应、`login/lazySync/heartTick` 权威响应和重连权威快照处观察持久等级；同请求造成升级时先落盘再返回。
- 每个受保护动作在底层发送前先写 `settlement-pending` 意图；主状态写失败、响应无权威证据或 sidecar 清理失败均保持失败关闭，无权威结算响应会追加一次动作后 `lazySync` 再决定是否清除意图。
- 粘性锁检查前移到组团奖励、`pending` 和 cold-start bypass 之前；锁定后收益相关动作跳过，但无经验请求继续进入账号队列。
- 启动流程改为先刷新权威经验并创建账号网关，完成状态加载/首次布防/越级检测后才写启动状态和发出 `automationReady`。
- 进程管理器按账号注入 state/rearm 文件路径；账号 runtime inventory 纳入 `experience-guard`，但凭据重置不会把安全锁当临时控制文件删除。
- 新增 `GET /api/profiles/:id/experience-guard` 和 `POST /api/profiles/:id/experience-guard`：重新布防必须显式 `confirm=true`、匹配当前 revision；停止账号可留下 pending 请求，worker 下次实时权威观察后按当前等级重新布防。
- rearm 只允许由提交后新发起、且携带等级证据的权威请求消费；启动、普通收益、pending 与组团路径均有可达刷新，旧在途响应、空响应、陈旧低等级和损坏 marker 不能解锁。主状态已提交而 sidecar 尚未清理的崩溃窗口可幂等收尾。
- 绿色包白名单加入状态模块，并保留 `runtime/system/experience-guards` 及 initialized/rearm/settlement sidecar；自定义输出包自己的锁优先于 canonical runtime，覆盖打包不会按 mtime 静默清锁。
- 核心状态/网关测试 40/40、完整仓库测试 1252/1252 通过；`npm run check` 通过。
- T3 控制面尚未部署，正式 server 仍为 PID `41972` / instance `b73381da-c0c0-47d3-a0c0-92777c42af52`。最终只读核对时发现诸葛逸萱已由外部操作启动（不是本轮代理启动），新 worker 从磁盘加载 T3 并在 `gs.taskMain.recv` 后留下 `settlement-pending`，当前状态已安全失败关闭：等级 21、ceiling 21，有经验动作暂停、无经验动作继续；言若仍停止。旧 server 尚无 rearm API，因此形成混合版本，下一步应完整部署 T3 后再显式处理锁。本轮未启停服务、未操作账号，严格停在 T3，不进入 T4/T5。

## T3 重启后真实协议验收修复

Status: Complete

- 用户重启后正式 server 已加载 T3 API，新 PID `60392`、instance `ca825260-cc01-4153-9e9b-62b5d06b7cb2`、`lifecycle=ready`。
- 用户明确授权以诸葛逸萱当前权威等级 21 重新布防；POST 请求已按 revision 34 接受，requestId `03bebaad-ba7f-48c9-b749-36ca210c3e1f`，pending 文件保持等待权威确认。
- 真实日志确认游戏协议的 `gs.usr.lazySync` 在等级/经验无变化时返回成功空增量；旧实现错误要求响应重复携带 `level`，导致合法 rearm 永远不能消费、结算确认也会留下 `settlement-pending`。
- 修复后，只有“pending 提交后新发起且成功的 authority 请求”才能用当前已绑定 UID/区服的缓存等级确认空增量；非 authority 空响应和 POST 前已在途响应仍不能消费 rearm。
- 动作后结算确认同样接受成功 `lazySync` 空增量为“权威确认无变化”，不再把正常无变化响应误判为不确定结算。
- 新增红灯后转绿：空增量 authority rearm、非 authority 不得消费、受保护请求主动 rearm；核心 40/40、完整仓库 1252/1252、`npm run check` 通过。
- 诸葛逸萱账号循环已按用户授权单独重启并消费 pending rearm：当前按等级 21 重新布防，实际收获和订单经验恢复，未手工删除或改写正式锁文件。

## T3 控制台重新布防入口

Status: Complete

- “常用 → 经验保护”固定卡片新增“重新布防当前等级”入口；普通保护线阻挡不显示该入口，仅越级锁和可恢复的历史 `settlement-unresolved` 显示。
- 页面每次从专用 GET 接口读取当前账号最新 `stateRevision`，二次确认后 POST `{ confirm: true, expectedStateRevision }`；202 只显示“等待实时等级确认”，不会误报已解除。
- 操作固定点击时的账号 ID；账号切换后旧请求不会作用于新账号。409 revision 冲突只刷新并要求重新确认，禁止自动换 revision 重试。
- 运行中账号等待下一次权威刷新，停止账号保留 pending 到下次启动；UI 不会自动启停或重启账号，也不会直接删除 settlement sidecar。
- 前端/服务端专项 105/105 通过；真实页面验证确认言若卡片显示按钮、遗留锁说明和 confirm，对话框取消后未提交状态变更，浏览器 console 无 error/warn。

## 组团提交阶段经验复核优化（2026-08-15）

Status: Complete（源码与离线回归；未部署）

- 本地官方游戏包 `391.0.25` 的 `game.js` 将 `gs.orderTeam.submitOrder` 与 `gs.orderTeam.recvRwd` 作为两个独立请求；本地官方源码未显示提交请求之后自动调用 `gs.usr.lazySync`。当前运行截图显示 `401.0.7`，该版本源码不在本地，因此不把 391.0.25 的静态证据外推为 401.0.7 的完整结论。
- 运行日志已确认当前每次 `submitOrder` 后都出现 `experienceGuardVerifyAfterAction`，而实际经验在最后 `recvRwd` 一次性结算；因此本次优化只取消组团过渡接口提交后的网络复核，不改变 `pending` 分类、持久动作意图和异常失败关闭逻辑。
- `takeOrder`、`takeStoredOrder`、`submitOrder` 不再因响应缺少经验字段而追加 `gs.usr.lazySync`；`recvRwd` 仍保留执行前权威刷新，并在奖励响应缺少经验证据时追加一次后置权威确认。
- 新增回归覆盖提交调用序列 `lazySync → submitOrder`，并保留奖励无证据时 `lazySync → recvRwd → lazySync` 的既有回归；网关定向测试 21/21 通过，目标模块语法检查通过。
- 未启动、停止或重启正式服务，未调用真实账号接口；当前运行 worker 未加载本次源码改动。

## 402.0.8 基准补充与组团复核边界修复（2026-08-15）

Status: Complete（本地源码与离线回归；未部署）

- 本节取代上一节“取消组团过渡接口提交后复核”的历史策略记录；上一节保留作为变更前证据，不代表当前实现。
- 用户确认官方最新客户端为 `402.0.8`；当前工作树、本地官方包目录和源码索引均未找到 `402.0.8`，本地可审计官方源码仍为 `391.0.25`，不以旧包替代 `402.0.8` 对照。
- 删除组团过渡接口的动作后复核豁免；`takeOrder`、`takeStoredOrder`、`submitOrder` 在响应没有权威等级时均执行 `experienceGuardVerifyAfterAction`，保留发送前持久意图和失败关闭语义。
- 订单到期判断改为严格 `now > expiresAt`，与官方客户端 `getStatus` 的边界一致；增加精确到期时刻和越过 1ms 的回归断言。
- 组团网关与订单状态定向测试共 35/35 通过；该时点正式服务尚未重启，当前运行 worker 尚未加载本次源码改动。

## 402.0.8 运行时官方源码复核（2026-08-15）

Status: Complete（运行时包与源码回归；未执行真实组团提交）

- 运行时 `GET /api/system/game-version` 已确认本地/官方均为 `402.0.8`，代码 `reviewStatus=current`，数据 `a3da6` 为 `compatible/latest`。
- 实际运行包为 `runtime/game-code/versions/402.0.8-2b4f309a9686`，`Manifest.xml` 标记 `402.0.8`，`tar/game.js` SHA-256 为 `2b4f309a9686634fe3a9524462615206bda150d2467943319ad64fb4c2c388c7`。
- 402.0.8 官方 `OrderTeamCtrl` 仍使用 `takeOrder({isAgree,isCost})`、`submitOrder({})`、`refreshOrder({})`、`recvRwd({})`、`storeOrder({})`、`takeStoredOrder({npcId})`；`getStoredOrders` 只保留未过期项，`getStatus` 使用严格大于订单时长。修复后的本地接口参数、状态转换和过期边界与其一致。
- 当前运行日志已证明 worker 从 402.0.8 包初始化，且源码修复写入时间早于 worker 启动；该日志窗口尚未出现 `submitOrder`，因此尚无本次修复在真实组团提交上的运行时调用序列证据；离线回归仍为 35/35、完整测试 1436/1436。
