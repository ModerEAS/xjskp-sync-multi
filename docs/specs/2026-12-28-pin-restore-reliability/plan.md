# 受控 pin 恢复响应丢失与孤立 guard 无效：根因调查与最小整改方案

Status: Frozen（2026-12-28；回合70用户经 lead 仅授权“保护状态 GET 一致快照”的有界最小修复，不含实机/自动重试/判定调整）

## 目标与成功标准

- 查清受控恢复 pin 时客户端抛出 `TypeError: fetch failed` 的可能阶段，避免把“未收到响应”误判为未提交而重复写。
- 区分保护状态查询的瞬时自相矛盾与真实风险；不因为一次可自愈的只读异常停掉已完成上架的健康 worker。
- 在证据不足处保持保守：不改经验保护判定，不自动重试业务写，不自动重登。后续最小补丁必须可单测、可脱敏回放，再另立任务实机。

## 已发生事实（回合67–69）

- 回合67–68可核实四次 `fetch failed` 均在恢复 pin 的调用处：R38、R39、R41、R42各一次；随后只读 GET 见版本仍停在恢复前、仍为临时 pin、无在途卖单。R38当时尚未收紧自动重试边界，读回确认未生效后成功恢复；R39/R41/R42均由lead明确单独授权一次恢复POST成功。业务 make/sell 每次各只发一次，未重发；R40、R43的恢复调用与所有设置写均首试成功。
- 次生孤立保护状态样本两次：R38 04:10:52.445Z、R42 09:02:12.405Z，均读到 `invalid=true`、`breached=false`、`pendingSettlement=null`；随后只读GET恢复 `invalid=false`、无挂起。两次raw健康且时间权威可信；R42 worker未停，正常到期到账。
- 这些是控制/观测层异常，不等同于2026-12-27的持续业务拒绝码5000；不可把前者当作后者的根因或已解决证据。

## 只读证据与边界

- 仓库持久码只有浏览器端设置事务实现；受控pinOp是当时临时预检操作，不是已审仓库模块。其调用没有可复核的持久实现，失败阶段不可回放。
- `work/system/public/app-profile-settings.js:66-95`：POST `/api/profiles/<账号>/settings`，携带patch/if-match/transaction-id；同路GET。仅浏览器端有事务实现，不能冒充已用于受控pin。
- `work/system/public/profile-settings-transaction-queue.js:67-79`：POST没有AbortSignal/应用超时；`work/system/public/profile-settings-transaction-utils.js:58-61`的GET有AbortController、10秒、自动对账≤4次；`work/system/public/profile-settings-transaction-result.js:365-403`仅在新的GET证明目标未应用、epoch/key revision基准未变时，才用同事务ID重放一次，再不明即转人工。该语义需测试后才能谨慎借鉴，不是当前pinOp已具备。
- `work/system/profile-settings-service.mjs:129-238`（只读定位）：服务端以epoch/revision作CAS；响应丢失不必然等于POST未发送。版本未前进+读回仍pinned才能证未提交。`server.mjs`未设HTTP应用超时，Node默认值不能当作实际超时证据；服务stdout只有停止阶段/启动行，无每请求耗时/断连记录，无法关联具体失败。
- 因此：已证是客户端未收到完整结果且恢复未提交；推断较像本机控制通道瞬时传输失败；未知失败在发送前初始读、POST后丢响应还是读回阶段，也未知底层cause/errno/超时。不能宣称是服务器超时、CAS冲突或经验保护拦截。R43恢复首试成功只证一次稳定，不代表根因已修。
- 孤立guard最吻合的解释是只读GET的撕裂视图：`work/system/server-api-experience-guard.mjs:122-146`先取guard state，再单独取pendingSettlement；`work/experience-guard-state-store.mjs:94-154`读pending后临时合成invalid、不写盘不加revision；harvest前落pending并owned，完成后删除（`work/experience-guard-state-settlement-actions.mjs:75-109`）。若首次读看到pending→invalid=true，随后worker删pending→第二次getter返回null，即出现样本。
- 旁证：R42样本落在cycle61时间窗，内有26次正常harvest完成、26次保护刷新blocked=0、cycleError=0；R38样本邻近cycle3正常harvest10/blocked0。invalidReason未持久化，故不能排他证明该瞬刻必有harvest在途，也不能排除瞬时读失败；不因可自愈而永久忽略。

## 最小整改顺序（原调查建议；回合70仅实施第4项范围）

1. **固化运行的只读恢复手册**：异常先停入口，不再发业务写；只读核对settingsEpoch/Revision、目标key revision、目标值、runtimeSyncStatus、runtime stopped且无在途。仅在前一次基准版本未变、epoch未变、目标仍未满足、双方synced且无他写时，才由lead明确授权一次恢复POST（使用新鲜If-Match）；若已满足或版本前进只读接受，若仍不确定即止。恢复后重新GET后再恢复worker，不自动重启/重登。
2. **增加受控操作的阶段化安全诊断**：只记录操作id/阶段枚举、期望与实际版本/是否committed/applied/synced、耗时桶、异常类别/白名单code；不输出原始err对象、message、cause原值、原始请求/响应、账号标识或路径。当前日志缺阶段和耗时，无法区分初始GET/POST/读回；先补可复核记录，可在不改变写行为的前提下观察几天再决定是否修改客户端。
3. **评估幂等恢复**：只有当前POST的powered CAS/事务语义有明确复用条件时，才新增“新GET核对→同事务单次重放→仍不明停止”的自动恢复；写请求重发仍必须范围受控、次数硬上限、单独审计。业务make/sell/harvest永不进入此机制。默认关闭，测试通过并另行授权后才上测试号。
4. **guard查询一致性**：回合70已授权仅让GET用一次只读观测快照投影既有字段，避免两次读取间的撕裂；保持核心保护判定、持久状态机、HTTP 字段形状不变。先写交错红测再实现，见同目录 progress/acceptance/notes。
5. **回放与测试**：注入“发送前网络失败/已提交但响应丢失/GET超时/GET确认未提交且基准未变”四类；断言目标已满足不再写、未变至多一次受控恢复、仍不明零重发、并发CAS不双写。对guard在state读取与pending读取间完成harvest的交错，断言不再输出不可解释的invalid=true/pending=null（或明确标注skew并仍拒绝不安全放行）。
6. **实机验收另授权**：先离线测试与类型/语法门禁，再以受控测试号验证；任何新网络异常停新轮并保全脱敏证据。不得用本轮R43一次成功声称永久修复。

## 回合69只读调查时的决策（历史）

- 立即不改安全判定或控制接口的既有语义；保留“异常即停后续业务、只读确认、lead逐次授权一次恢复”的现行保守流程。
- 优先落实运行手册与安全观测字段，再评估CAS幂等恢复/守卫一致性改变；未经新证据和专门授权不进入实机。

## 回合70有界实施授权（2026-12-28）

- 用户经 lead 明确授权只读转实施：仅修保护状态 GET 的一致快照（先红测后绿），允许写必要源码/测试和本可靠性 spec 文档；不授权实机、网络写、自动恢复/重试、经验保护或结算判定调整。
- 最小实现只新增只读观测入口并让 GET 使用；既有 getter、持久化格式和 HTTP 成功字段形状保持不变。
