# 测试号业务码 5000 两次复发：只读故障取证报告

- 日期：2026-12-30。状态：Draft（只读调查；只新增本报告）。
- 已读手册：`docs/guides/workflow.md`、`docs/guides/automation.md`、`docs/guides/safety.md`（并核对 `AGENTS.md`、既有 `docs/specs/2026-12-28-session-rejection-breaker/plan.md`）。
- 任务：tree=tree-4d8edd577e4b1db5；tasks=session-rejection-forensics-r99、session-rejection-breaker-plan-r65。
- 范围：只读本地日志、状态、游戏资源/客户端代码及既有文档；未联网、未发游戏请求、未连账号、未启停任何进程、未改 `work/` 或运行状态、未读主号内部数据、未 commit/push。
- 简称：`runbook` = `docs/specs/2026-12-29-postmidnight-deploy-validation/runbook.md`。
- 下方时间已换算为 CST（UTC+8）；日志原时间戳为 UTC。`runtime/` 只给脱敏聚合，不贴原值/账号标识/本机绝对路径。

## 一句话结论

**两次都是服务端向测试号回传游戏业务错误 `{"code":5000,"args":[]}` 的会话级统一拒绝；客户端把 5000 当作通用业务提示码，其官方文案是“角色数据异常或因使用第三方工具导致数据异常、无法正常登录，请稍后重试”，并不是“旧会话/重复 token”专用码。故障源在服务端，现有本地证据无法区分“账号级服务端主动失效/风控”与“上游统一故障”，也不能把重登后的恢复归因于重登。**

## 根因判断列表（可直接对外）

1. **【可信度：高】直接触发是服务端业务拒绝，不是客户端误判或网络层故障。**
   - `work/game-protocol-gateway.mjs:79-93`：只要回包 `errMsg` 非空，就把它格式化为 `<errorPrefix>: ${JSON.stringify(rsp.errMsg)}` 并归类 `business-rejected`；日志里的 `... failed: {"code":5000,"args":[]}` 正由此产生。
   - 两次首错之后分别 669 / 843 条 5000 记录，**全部**为逐字相同的 `{"code":5000,"args":[]}`（两段共 1512 条，18 个 step 名）；同期日志没有 timeout、ws closed、network、disconnect/reconnect 字样。
   - 证：`runtime/logs/<测试号>/auto-plant-20261230-021225-001.log:34308`（首条）、`:34309`（紧随心跳）；`auto-plant-20261230-050341.log:71381`（首条）、`:71589`（首次心跳失败）。

2. **【可信度：中高（仅提示层定义）】5000 的官方客户端文案指向“角色数据异常/第三方工具风控保护”，不是会话过期/重复 token。**
   - 客户端回包解析在 `runtime/game-code/versions/541.0.24-2d0f2e199d6f/tar/game.js:149`：`_washRsp` 把回包 `m`/`header.mc` 当 `errMsg`，`mo.MSG.onTranslate` 用 `c_msgCode` 按数字码查文案，`MSG.show` 对 `{code,args}` 展示（同文件 `:114`）。
   - `runtime/game-data/candidates/mxenm1x3-13e9a133-89f7-4996-afbf-997ee9c780a3/g-data.b0b61.text:1` 表内 5000 条：**“检查到您角色数据或因使用第三方工具导致数据异常无法正常登录，目前数据正在加急修复。请于<rt style=txt_color_74>%s</rt>后尝试重新登录”**。同表 308=“商城未解锁”、12=“没次数了”，与历史 `c_msgCode` 记载一致（`docs/specs/2026-12-17-benefit-max/code-audit.md:63`）。12/12 个 g-data 候选与 1 份 online-game-resources 文本同文；全文见 `runtime/online-game-resources/by-host/hygncdn.babigame.cn/assets/resources/native/35/35fc3381-34dc-5c64-ba90-e06c2c6133a8.f950a.text:1`。
   - **边界**：这是客户端提示文案，不是服务端触发分支的证明。没有发现 5000 专属的“旧会话/重复 token/过期”逻辑；项目对“会话过期”另有文本判据（`work/automation-errors.mjs:51-72`：会话已过期、登录失效、其他设备登录、type 90000 等），5000 的 JSON 不命中，故现有自动化把它记作 `business-rejected`，`runbook:90` 的登录标记仍 normal，日志亦无 session-expired/reconnect。

3. **【可信度：高】两次都没有可观测的先兆；不是心跳先失配、时间权威过期或时钟偏移引发的。**
   - 第一段（启动到首错）：`auto-plant-20261230-021225.log` 的 97 条心跳全部 `no-correction-needed`/`server-heartbeat-local-validated`，`cycleErrorCount` 为 0；首次心跳失败（`:34309`）紧贴首条 5000（`:34308`）之后。日志首条 `sample-expired` 在 `:34594`，在首错之后。
   - 第二段：启动 `auto-plant-20261230-050341.log:17`（ready 05:03:47.053）后，c1–c112 `cycleErrorCount` 全 0；首条 5000（`:71381`）之后才见首条心跳失败（`:71589`）和首条 `sample-expired`（`:71704`）。`runtime/status/<测试号>/garden-status.json` 的 `timeAuthority.sampleExpiresAtMs`=06:25:50.325（UTC 22:25:50.325），晚于首错上界 06:24:45.423；`lastValidatedAtMs`=06:23:50.325 仍在首错前，`serverOffsetMs`=1001.5（约 1 秒，正常）。

4. **【可信度：高】首条 5000 之后没有“其它请求仍成功”，失败是全体业务而非单模块回归。**
   - 第一段 c191–c236（46 轮）：`cycleSummary` 的 `cycleErrorCount` 合计 287，`plantedCount/wateredCount/harvestedCount/waterwheelActionCount/freeWaterActionCount/customerOrderActionCount/pearlActionCount` 全部为 0；没有 `success:true` 的业务响应（唯一 `ok:true` 是 46 条 `mailPlan` 本地计划，非网络成功）。
   - 第二段 c113–c160（48 轮）：`cycleErrorCount` 合计 357，全部经营计数为 0；没有 `success:true` 业务响应（仅 48 条 `mailPlan` 本地计划）。`harvestMature` 316 条均 `harvestedCount=0`/`experienceBlocked`。
   - 结尾：`runtime/status/<测试号>/garden-status.json`：cycle=160、statusMode=cycle-action、step=userStopped、moduleHealth.status=degraded、unhealthyCount=9、updatedAt 2026-12-30 07:00:30。

5. **【可信度：中】不支持“固定可用时长=令牌 TTL”“固定请求量阈值”“每日重置边界”这类简单解释。**
   - 可用时长：第 1 段 ready 02:12:31.660 → 首错窗口 04:26:33.001–04:26:54.326，约 **2h14m**；第 2 段 ready 05:03:47.053 → 首错窗口 06:24:00.044–06:24:45.423，约 **1h20m**。两次不等。
   - 操作量：首次 5000 的轮次是 c190 vs c112；`requestSequence` 最后成功值 78 vs 42；成功动作计数也不同（如 harvested 150 vs 163）。不是同一个轮次/请求数阈值。
   - 时点：两次首错都不在通用的 00:00 日重置边界（`docs/specs/2026-12-23-resource-maximization/resource-atlas.md:18`），也不在整点；第一次首错 04:26 早于被记录的 04:49 双倍金币到期。
   - 说明：登录日志只有 `hasLoginToken`/`gwTokenLen=32` 等布尔/长度，未见 token 过期或 TTL 字段；无法据此断言存在某种更复杂的“累计量/服务器侧有效期”，只能说没有证据支持上述简单模型。

6. **【可信度：高（恢复是事实）；因果：未定】“重登后恢复”真实发生，但不能说是重登治好了，也不能说是上游自己好了。**
   - 事实：第一次故障在 04:26:35 后持续约 34 分 13 秒（至 05:00:48 仅停测试号；`runbook:91`），停后 05:03:41 官方 start 成功（startedAt=21:03:41.475Z，`runbook:92`、`runtime/system/last-task-exits/<测试号>.json`），`runbook:99` 记恢复后 c1–c112 error0；本次重解析也见 c1–c112 `cycleErrorCount` 全 0、成功动作计数非零（planted60/watered60/harvested163/pearl16），证明恢复不是状态字面。
   - 第二次在 06:24 左右首错后持续约 36 分钟到 07:00:30 再次只停（`runbook:100`），未观察到同会话自然恢复；所以不是“几秒钟抖动”。
   - 但两次都是“停→新登录”同时发生；没有做“不重登、等待”、“同 token 再发一次只读请求”的对照。约 3 分钟停窗内上游恰好恢复完全可能。`docs/specs/2026-12-28-session-rejection-breaker/plan.md:11` 对 12-27 同类事件也写明“仅证明一次重登恢复，不证明一定由会话陈旧导致，也不能排除上游同时恢复”。

7. **【可信度：中低（暂定最可能）】根因在服务端对测试号会话侧的接入/账号状态；提示文案偏“数据异常/风控保护”，但无法把“服务端主动失效会话”“上游统一故障/风控”“客户端会话状态被污染”三者定案。**
   - 支持服务端侧统一拒绝：5000 是服务端明确回的 `errMsg`，跨 18 个 step、同一时刻多个互不相关接口同签，首错后无任何业务成功；不是单个接口参数问题。
   - 不支持“旧会话/重复 token 过期”作为解释：官方提示文案不指向它，没有 session-expired/登录失效；5000 发生在最后一次业务成功之后、心跳/时间权威仍有效时。
   - 不能排除“上游统一故障”：只看一个测试号的客户端回包，看不到服务端；`runbook:91-92` 只记主号保持活动、启动时间未变，未记主号同期业务是否成功（本次按边界未查主号），不能把“主号还活着”当“主号健康”的对照。
   - 不支持“客户端会话状态被污染”有正向证据：客户端只是把服务端回包按 c_msgCode 显示；首错前无本地异常、无错误码外异常；新登录后立刻 112 轮 0 错。但“重启+新登录”同时替换了客户端内存态和凭据，无法把二者拆开，因此不能完全排除。

## 两次时序（可复核）

### 第一次复发（02:12 启动 → 04:26 首错 → 05:00 停）

- 02:12:25.605 仅测试号官方启动（`runbook.md:83` 的 startedAt=18:12:25.605Z）；02:12:31.660 `automationReady`（`auto-plant-20261230-021225.log:16`）。
- c1–c190 全部 `cycleErrorCount=0`；成功动作合计 planted70 / watered70 / harvested150 / pearl25；两段已解析日志合计 133 条心跳成功（97+36），无失败。
- 最后成功：c190 `gs.orderCustomer.finishOrder`，responseAtMs=1798575993001 → **04:26:33.001 CST**（`auto-plant-20261230-021225-001.log:34244`）；04:26:32.556 的 `gs.flowerArt.makeFlowerArt` 也成功。
- **首条 5000**：同一 c190 的 `customerOrderGenDuringWaitError`，message=`customerOrderLazySyncAfterAction failed: {"code":5000,"args":[]}`（`-001.log:34308`；刚调用过 `gs.usr.lazySync`）；紧接着一条 `loopHeartTick`（`gs.usr.heartTick`）5000 且 `heartbeatDecision=heartbeat-failed`（`:34309`）。`runbook.md:90` 给出的时点 04:26:35 CST 落在日志可框定的 04:26:33.001–04:26:54.326 内。
- c191–c236：46 轮、669 条 5000、18 个 step；`cycleErrorCount` 合计 287；成功业务计数全 0。04:26:35→05:00:48 约 34 分 13 秒持续失败后被只停测试号（`runbook.md:91`）。

### 第二次复发（05:03:41 启动 → 约 06:24 首错 → 07:00 停）

- 05:03:41.475 官方 start（`runtime/system/last-task-exits/<测试号>.json`；`runbook.md:92`）；05:03:47.053 ready（`auto-plant-20261230-050341.log:17`）。
- c1–c112 `cycleErrorCount` 全 0；planted60 / watered60 / harvested163 / pearl16；该段 77 条 `no-correction-needed` + 1 条 `accepted` 心跳，无失败。
- 最后成功：c112 `gs.orderCustomer.rejectOrder`，responseAtMs=1798583038943 → **06:23:58.943 CST**（`auto-plant-20261230-050341.log:71010`）。
- **首条 5000**：c113 `palaceOrderSubmitError`，message=`palaceOrderRefreshBeforeSubmit failed: {"code":5000,"args":[]}`（`...050341.log:71381`）；同轮 `customerFlowerArtActivationRefreshBeforeAction`、水车、免费水、种植前库存刷新等多接口同签。相邻顶层时间戳把它框在 **06:24:00.044–06:24:45.423 CST**。
- 该段首个心跳失败在 `:71589`（`retained-server-baseline`/`heartbeat-failed`），首条 `sample-expired` 在 `:71704`——都在首错之后；首错前无心跳失败。
- c113–c160：48 轮、843 条 5000、18 个 step；`cycleErrorCount` 合计 357；成功业务计数全 0。07:00:30 状态 cycle=160、degraded/unhealthy9 后停止（`runbook.md:99-100`）。

## 三个根因假设的判别

| 假设 | 与现有证据的关系 | 可信度 |
| --- | --- | --- |
| 服务端主动失效该会话（旧 token/会话被作废） | 5000 不是会话过期文案；没有 session-expired/登录失效；首错前心跳、时间权威、最后业务均正常。若服务端只是 token 过期，通常应有 9xxxx/登录失效类回包。**没有正证**。 | 不支持；除非服务端把“数据异常保护”权限挂在会话上，这属风控分支而不是普通过期 |
| 上游统一故障 / 账号级风控（“数据异常”保护） | 5000 的官方用户文案正是“角色数据异常或使用第三方工具导致数据异常无法正常登录……请稍后重试”；全接口同签、无先兆、持续 34/36 分钟后靠重登恢复，与“账号被风控/数据异常保护性拒绝”相容。但不能据文案反推实际有第三方工具，也不能证明是全局还是单账号。 | 目前最相容（中低）；明确未定案 |
| 客户端会话状态被污染 | 客户端只是按 errMsg 查 c_msgCode 提示；无本地异常先兆，同版本重登后 112 轮正常；无法解释不同接口同时由服务端返回 5000，除非污染的是被服务端验证的 token（那仍表现为服务端拒绝）。 | 无正向证据；重启+新登录同时改变客户端内存与凭据，不能完全排除 |

## 仍缺的可观测证据

1. **服务端触发分支/审计记录**：为什么在此时刻对测试号返回 5000（账号风控、数据异常保护、会话状态或上游统一故障）。客户端只有折叠后的 `{code:5000,args:[]}`，没有子码/时间/说明字段，无法再往内看。
2. **同期独立对照**：主号或其他独立会话在同一时刻对同一游戏服的成功/失败。若同期正常，可排除全局上游故障、把范围缩到测试号；若同样失败，支持上游。`runbook:91-92` 仅记主号保持活动且启动时间未变，活动≠健康；本次按边界没有检查主号内部，也不存在同期已采集的健康读数。
3. **同 token 的只读重试（不重登）**：故障时若有“保持原登录态、短停后同 token 发一个只读请求”的结果，可区分服务端作废会话与上游短时故障后的自然恢复。现在两次都是停→重新登录，二者完全混杂。
4. **登录凭据有效期**：现有日志没有 token 过期/TTL 字段（仅 hasLoginToken、gwTokenLen=32 等）；无法验证“两次可用时长是否卡某个令牌有效期”。两次时长 2h14m 与 1h20m 不等，已不支持简单固定 TTL。

## 最小低风险下一步

- **不发新请求**：测试号保持 stopped、不自动重登（与既有 plan 的默认关闭一致）。复发时仅把上述首错、最后一次成功、心跳 decision、timeAuthority 状态、moduleHealth 计数原样保留（脱敏）。
- **加入只读对照**：下一次自然复发时，仅从已有状态页/状态文件看“主号是否同期健康”（只读，不向主号发业务请求）。这能在几乎零成本下把“全局上游”与“测试号专属”分开。
- **若要做能定案的判别**：需先经用户单独批准一个“同一登录态、不重登的单个只读请求”实验（并约定请求数上限与失败即停）；在批准前不实施、不把 5000 当“会话过期”处理，也不写“重登修复”的结论。

## 复核口径

- 日志：`runtime/logs/<测试号>/auto-plant-20261230-021225.log`、`auto-plant-20261230-021225-001.log`（第一次会期 c1–236）、`auto-plant-20261230-050341.log`（第二次会期 c1–160）；JSON 流式逐条解析（含跨行记录）。行号指该文件原始文本行。
- 5000 计数口径：解析后的 record 中任一字符串字段（message/warn）含 `"code":5000` 或对象 `code===5000`；逐条按 step 去重后 669 / 843 条，全部为 `{"code":5000,"args":[]}`；无其它 code。
- 时间：`readyAt` 来自 `automationReady`；最后成功来自带 `responseAtMs` 的响应记录；首错时间无自带 time 字段，用其前最后一个顶层时间戳与后一个顶层时间戳夹逼（第一次另有 `runbook.md:90` 的 04:26:35）。
- 参考文档：`docs/specs/2026-12-29-postmidnight-deploy-validation/runbook.md:83,90-92,99-101`；`docs/specs/2026-12-28-session-rejection-breaker/plan.md:9-12`；`docs/specs/2026-12-17-benefit-max/code-audit.md:63`；`docs/specs/2026-12-23-resource-maximization/resource-atlas.md:18`。
