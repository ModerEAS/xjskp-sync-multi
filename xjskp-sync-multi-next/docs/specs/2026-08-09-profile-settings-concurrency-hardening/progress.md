# 账号设置并发事务与一致性加固进度

Status: Frozen
Stage: Accepted / T1-T7 Complete

## 2026-08-11：T6 真实浏览器验收与 T7 收口

- 验收后风险已继续收口：经用户授权通过正式受保护 API 停止两个真实账号任务，复核 `active=0`、两份 desired 均为 `stopped/stopped`、无 `nextRetryAt`，正式 server 保持 lifecycle ready；未修改账号 settings、凭据、reset 或迁移数据。
- 测试 TEMP 债务已处理：修复 package 测试成功路径的确定性泄漏，并把 server/T5/profile-store fixture 的 cleanup 注册提前到 `mkdtemp` 后；精确校验并删除 200 个无进程引用的历史测试目录。完整 `npm test` 通过后系统 TEMP 中 `xjskp-*` 目录仍为 0，证明主要泄漏源已关闭。
- T6 使用用户可见、可手动关闭的 loopback 隔离服务和两个假 profile 完成真实浏览器验收；服务运行于系统 TEMP，业务 start/once/orders/validate/import/reset、worker 和游戏访问均 fail closed。隔离服务退出后端口关闭、进程消失、TEMP 根目录删除。
- 真实双标签页已验证：陈旧页面修改不同键可 CAS safe-rebase 并合并；三值同键修改产生 conflict，采用当前值不再 POST，重新应用会重新确认并提交新 transaction ID。浏览器还验证了 pending 期间手动/周期 refresh 不覆盖 dirty draft、切换账号的成功与明确失败响应均不串状态，以及 confirming、blocked-runtime-degraded、conflict 的可见状态和恢复路径。
- 浏览器发现冲突面板虽可见但被下层滚动卡片截获点击；仅为 `.settings-transaction-panel` 增加定位层级，并补自动回归。修正后浏览器 hit-test、采用当前值和重新应用均可真实点击，console 为 0 error / 0 warning。
- 隔离 fault transport 已验证提交后响应不可解析进入 confirming、专用 GET 对账后收敛，以及 503 not-applied/runtime degraded 在修复前暂停队列、修复后重试成功。生产 server 不包含这些 fault endpoint，fixture 继续由绿色包排除。
- 隔离浏览器最终把两个假 profile 的业务 settings 恢复基线，runtime runningCount 为 0；正式 live 两账号的 profile settings、epoch/revision 和 runtime hashes 与 T6 前基线一致，证明设置验收未写入 live。
- Risk closeout 前的 live 只读复核曾发现两个正式账号因外部操作处于 `running/running`，存在 2 个真实 loop active task；Codex/T6 fixture 未执行该启动。正式两账号 settings/protocol/runtime 哈希与 T6 前基线逐项一致，backup/reset 残留为 0；随后按本节首条授权停止并恢复 quiescent，settings 哈希保持不变。
- 补充 E5 已完成同页三键排队、同控件快速 `false→true→false`、双页相同 desired 的 already-satisfied、账号切换后旧账号成功与明确失败、以及旧 UI→新 server 428 / 新 UI→旧协议 fail-closed 兼容矩阵。
- `committed-superseded` 使用两个真实标签页完成严格因果验证：A 的真实提交已落服务端但 200 响应被隔离 transport 延迟，B 刷新后以更高 key revision 提交同键新值；A 再刷新后释放旧响应，UI 显示“设置已保存，但随后又被其他页面修改”，confirmed 不倒退，最终恢复基线。
- T7 定向回归 109/109，`npm run check`、完整默认 `npm test` 1209/1209 与 scoped `git diff --check` 均通过。T1-T7、浏览器验收 103-116、兼容矩阵、隔离 fixture 清理和发布边界均已完成，总规格结论为 Accepted。

## 2026-08-11：T5 正式 composition、HTTP/UI 与 live 初始化

- 正式 `server.mjs` 已原子接入共享 canonical Q、profile/runtime settings service、canonical migration、desired-run/start coordination 与 injected recovery lifecycle；settings GET/POST、profiles summary、import/legacy migration、validate 和 reset 的完整 settings 响应均经过 committed barrier。settings POST 已固定为 guard → canonical → If-Match/transaction envelope → body/patch → Q/CAS/commit，旧无 CAS 请求在读取 body 前返回 428。
- 正式 `app.js` 已接入 T2 transaction state 与新 `profile-settings-client.js`；13 个设置入口全部只发送 partial patch，并按 profile/transaction 保留 confirmed/effective/pending。已补齐独立 0/5/15/60 秒 reconcile 唤醒、10 秒 GET timeout、transaction correlation、普通 refresh 不覆盖 focused dirty draft，以及 conflict adopt/reapply 和高风险业务重新确认。
- manual loop/once/orders 与 recovery 已切到 already-coordinated 路径；legacy 缺 epoch running intent 启动时先 fail closed，只有用户 manual start 才绑定当前 epoch。server 不再直接调用 legacy settings update、runtime write 或未协调的 runner start。
- 绿色包已包含 protocol/service/start/migration/client/transaction 模块，并继续排除 tests、fixtures 和已退休的 T1 red fixture；覆盖更新会保留 `runtime/system/canonical-migration-backups` 的 backup、journal 与 records。
- T5 稳定快照复审为 no findings。定向 package/client/composition 为 29/29，server/client 交叉与扩展套件分别为 72/72、122/122；`npm run check`、scoped `git diff --check` 和完整默认 `npm test` 通过，完整回归为 1207/1207。一次完整并行回归暴露旧 process-manager fixture 在 last-exit 可见后过早删除 TEMP 的 `ENOTEMPTY`，已改为等待 runner pending-exit barrier，定向连续 3 次及第二次完整回归均通过。
- 两个现有账号只读复制到系统 TEMP 后完成隔离协议验证：2/2 committed read 为 protocol v2/synced，2/2 同值 partial CAS 为 `200/applied:false`，epoch/revision 不变；2 个 account、2 个 runtime settings、2 个 desired 文件前后 SHA-256 全部不变，TEMP 已在 finally 中删除。未输出账号 ID/secret，未启动隔离 worker或调用游戏接口。
- 用户随后通过可见 `start-system.ps1` 启动正式根服务。只读复核确认 lock/health/instance 一致；两个 live profile 已初始化合法 epoch，两份 runtime settings 已按 R0 revision 0 重建并与 profile 一致，canonical alias backup 为 0（没有 alias source）。用户侧后续已对一个账号执行 stop、对另一个账号执行 manual start；当前有 1 个真实 loop task，coordination token epoch 与 profile 一致。
- 用户已显式停止真实任务并通过可见控制台重启。最终进程启动于 11:04:18，晚于 `server.mjs` 最后写入 10:46:18；lock v2、health、PID、port、instance、guard 与 canonical runtimeDir 全部一致且 lifecycle ready。当前只有 1 个正式 server，worker/active task/scheduled recovery/incomplete reset 均为 0；两账号 desired 均为 stopped/stopped、attempt 0、无 nextRetryAt，profile/runtime/desired epoch 一致。
- 正式只读 `/api/session` 与 `/api/profiles` 验证为 protocol v2；2/2 profile item 均携带 13 个 key revisions、revision 0 与 `runtimeSyncStatus:"synced"`，item 内没有重复 protocol version。重启没有改写 profile/runtime，canonical backup/record 仍为 0，符合无 alias source 的现状。
- T5 结论为 Accepted；总规格仍为 Not Yet Accepted。下一步必须等待用户明确授权 T6，执行真实浏览器双页面并发、冲突、unknown/degraded 可见性及最小 UI/可访问性收口；本轮未进入 T6，也未调用游戏写接口。
- T1 red fixture 的最后有效证据仍是 T4 前的预期 0/24；T5 后它依赖的 legacy UI/server/recovery seam 已被正式移除，继续执行只会产生 SyntaxError/fixture TypeError，不能作为红测或绿测证据。24 个场景已分别迁入默认 client/state/app、protocol/service/server 与 start/recovery 回归，活动 red 文件已删除；本轮误运行遗留的 14 个精确 TEMP 目录已核验父目录/前缀后删除，remaining=0。

## 2026-08-11：T4 canonical 迁移与协调启动/恢复检查点

- 已新增未接线的 `profile-canonical-migration.mjs` 与 `profile-start-coordination.mjs`，并为 coordinator、desired/runtime store 和 runner 增加显式 opt-in primitive。正式 `server.mjs`、`public/app.js` 与默认 composition 均未引用 T4 模块或 callback，当前仍运行 v1 路径。
- canonical 迁移在同一 profile 锁域内联合预检 runtime、desired-run 与 active alias；严格阻断 owner mismatch、损坏/未知 schema、语义冲突和 active alias。Windows case-only alias 使用可恢复 stage、backup 与 pending journal；完成记录固定写入 `canonical-migration-backups/records/`，不含 settings、凭据或其他业务值。
- manual start 与 recovery 已固定为 profile-only 权威读取、desired epoch/token 条件校验、runtime 前向 reconcile、锁内 admission、锁外 startup confirmation。旧/缺 epoch recovery 在 runtime 写入前阻断，只有 manual start 可绑定当前 epoch。
- recovery 生命周期使用 opaque coordination token 覆盖 restore、schedule、attempt、retry、terminal、healthy reset、stop 与 persisted exit；同 profile schedule single-flight，迟到事件不能覆盖新 intent。启动期 recovery ownership 采用两阶段交接：Q 内只刷新 running token，Q 释放后显式 flush deferred exit，避免非重入死锁、无观测异步和已退出 run 重建 active-task。
- TDD 与独立复审覆盖 canonical collision/迁移恢复、账号级 restore 隔离、MAX_SAFE 防坏写、token 持久化/刷新、旧 run 迟到退出、并发 timer 去重、manual/recovery startup early-exit、`startupConfirmMs=0` early finalize 以及旧 exit cleanup 与新 admission 交叠；最终 T4 migration/root/integration/runner/boundary 为 70/70，legacy process-manager 为 58/58，复审结论为 no findings。
- `npm run check`、scoped `git diff --check` 和完整 `npm test` 均通过；完整默认回归为 1184/1184。T1 fixture 仍保持预期退出码 1、24 tests、0 pass、24 fail，证明正式 route/UI/default recovery composition 尚未提前切换。
- package plan 当前包含两个 dormant T4 源码，但不包含测试或 red fixture；“随包存在”不代表启用。正式 server/UI 对 T4 模块和 callback 的引用为 0，因此本检查点不是发布候选。
- live 目录只读复核仍为 2 个 account JSON、3 个 settings JSON、2 个 desired JSON 加 1 个历史 `.tmp`，epoch/revision marker 均为 0，且 `canonical-migration-backups` 不存在。入口基线后既有 v1 owner 曾更新 account/settings/desired 与 orders 退出记录；这是正式 v1 运行态外部漂移，不是 T4 迁移，未回滚或改写。
- T4 结论为 Accepted；总规格仍为 Not Yet Accepted。下一步必须等待用户明确授权 T5，执行 quiescent cutover、正式 server/UI 原子接线、两个现有账号与端到端协议验收；本轮未进入这些动作。

## 2026-08-10：T3 profile/runtime 协议存储与未接线服务内核

- 已新增纯协议模块 `work/system/profile-settings-protocol.mjs` 与未接线服务内核 `work/system/profile-settings-service.mjs`，并在现有 profile/runtime store 内增加显式 opt-in 的 v2 primitive；profile primitive 复用既有 `profileWriteQueues`，runtime v2 写入复用既有 runtime queue，未形成第二套同文件写队列。
- profile 能力已覆盖 UUID v4 epoch、profile/key revision、R0 原子初始化、保守 revision repair、严格 schema、record ID 原子校正、tentative write、conditional rollback 和元数据保留；runtime 能力已覆盖 13 个扁平 canonical setting 加 `_meta`、严格 compare、破损派生文件重建、不同目标串行和同目标 single-flight。
- 服务内核已覆盖 partial patch、强 If-Match/transaction ID、no-op、epoch/revision conflict、runtime 预修复、tentative/publish/rollback 的唯一终态、committed accessor whole-Q single-flight 和固定响应 schema。请求准备拆成 envelope 与 body 两阶段，使 T5 route 能在读取 body 前完成 canonical/precondition 判断；服务端只校验并回显 transaction ID，不保存幂等或不复用记录。
- T3 没有切换正式 server/UI/composition。11/11 个 `server.mjs`、`app.js`、process/recovery/start、coordinator、launcher 和 package composition 冻结入口 hash 匹配、0 mismatch；生产 service 引用 0、opt-in API 引用 0、direct protocol 引用 0。纯 protocol primitive 会经既有 runtime store 的 1 个 import 被加载，新 service/protocol 两个源码也会被绿色包递归包含，但 v2 service 与 opt-in store API 没有正式调用方，因此本检查点不是发布候选。
- 为避免已出现 v2 marker 后 legacy 写形成半协议记录，legacy settings update 对任一 marker 以冻结的 428 fail closed；credential-only re-import 原样保留 settings/marker，携 settings 的 re-import 以冻结的 400 fail closed。无 marker 的两个现有账号和标准 R0 legacy 流程保持原行为，T3 未迁移 live profile。
- TDD 与三路独立复审把 legacy marker 旁路、runtime 缺键/损坏误判、tentative rename 后抛错、不同 runtime target 继承失败、response builder 畸形 schema、两阶段 body 顺序、canonical record ID、内部 prepared 防伪等反例全部转为默认绿色回归；最终 T3 定向测试 56/56，实现与测试复审均为 no findings。
- `npm run check`、scoped `git diff --check` 与完整 `npm test` 均通过；完整默认回归用时 74.2 秒。T1 fixture 仍为预期退出码 1、24 tests、0 pass、24 fail，证明正式 route/UI/recovery 尚未提前切到 v2。
- 实现期曾有一次 ad-hoc 审查脚本误用 `profilesDir` 参数并回退默认 accountsDir，生成了唯一的测试账号文件 `runtime/accounts/p1.json`。来源确认后已精确删除该生成物；正式测试全部强制 `mkdtemp`，清理后复跑未复现。后续禁止任何未显式注入临时 `accountsDir`/`runtimeDir` 的 store 探针。
- live 基线已恢复并保持：accounts 为 2 个 JSON、digest `F763B889…B4EA7`、epoch/revision marker 0/0；settings 为 3 个 JSON、digest `E1A013DF…C9149`、marker 0/0；desired-runs 为 2 个 JSON 加 1 个历史 `.tmp`、digest `3C802BA1…0F13D`、marker 0/0。三组均与 T3 入口一致；未读取账号 secret 值、未启动真实账号自动化、未调用游戏写接口。
- T3 结论为 Accepted；总规格 `acceptance.md` 仍为 Not Yet Accepted。下一步必须等待用户明确授权 T4，当前未实现 canonical runtime/desired 历史迁移、desired-run epoch/recovery coordination，也未进入 T5 正式 HTTP/UI 切换。

## 2026-08-10：T2 纯客户端事务状态机

- 已新增独立、未接线的纯状态机模块 `work/system/public/profile-settings-transaction-state.js` 及默认绿色测试 `work/system-profile-settings-transaction-state.test.mjs`；正式 `app.js`、legacy helper、server、store/runtime 和 HTTP route 均未引用该模块，当前生产仍运行 v1 行为，本检查点不是发布候选。
- 状态机按 profile 隔离 confirmed/overlay/inflight/ordered queue/reconcile，记录 transaction patch、intent/send epoch/revision/key revisions、因果前驱、终止 tombstone、已用 ID、reconcile attempt/provenance 和 committed proof；不保存或恢复完整 `previousSettings`，不执行 fetch、DOM、timer、文件写入或持久化。
- 已覆盖不同键 A/B/C、明确失败、同键 success/failure 三组合、快速反转、外部 ABA、revision/epoch 单调、409 residual rebase 与上限、network-unknown/reconcile、runtime degraded、collision/invalid/protocol/profile-missing 阻断、committed-superseded、迟到/重复结果、ID retry/reapply 和人工解除等冻结场景。
- TDD 首次执行因目标模块不存在得到 `ERR_MODULE_NOT_FOUND`；实现与三轮独立复审发现的 block provenance、stale reconcile、CAS/replay 额度、attempt correlation、causal ledger、committed proof、协议阻断、reapply 原子性等反例均已转为定向绿色回归。
- 最终 focused 状态测试为 51/51，其中新状态机 49/49；`node --check` 与 `npm run check` 通过，生产入口引用检查为 0；完整 `npm test` 退出码 0（69.7 秒）。最终 scoped 文档/差异检查通过。
- T2 独立实现、测试和范围复审均为 no findings，结论为 Accepted；总规格 `acceptance.md` 仍保持 Not Yet Accepted，产品级 UI/HTTP/profile/runtime 条目不因纯模块测试而勾选。
- 本轮停止在 T3 授权门槛：未实现服务端事务内核，未迁移 live profile，未切换正式 route/UI，也未对两个现有账号或游戏接口执行写入验证。

## 2026-08-10：T1 竞态复现与证据边界

- 已新增独立 red-test fixture `work/profile-settings-concurrency.t1.red.mjs`；它不匹配默认 `work/*.test.mjs`，没有修改生产代码、正式 UI/server composition 或默认测试入口。
- fixture 经复审后共 24 个可执行测试，覆盖 `tasks.md` T1 的 15 类必测失败场景及 success/failure/409、旧 epoch/缺 epoch、network-unknown 客户端首轮 reconcile 等必要子分支。客户端场景执行从当前 `app.js` 提取的真实函数/事件处理器，HTTP 与 recovery 场景执行当前 server/store/coordinator/runner；没有用源码正则或 `Promise.all` 数组顺序代替完成顺序。
- 显式命令 `node --test --test-reporter=spec work/profile-settings-concurrency.t1.red.mjs` 得到预期退出码 1：24 tests、0 pass、24 fail；全部是冻结目标与当前 v1 真实结果之间的 assertion diff，没有 fixture 初始化、语法、清理或未捕获异常。
- `npm run check` 通过；focused 回归 `node --test work/system-profile-settings-state.test.mjs work/system-public-app.test.mjs work/system-server.test.mjs` 为 62/62；完整 `npm test` 退出码 0。red fixture 未污染默认绿色基线。
- 两类 T1 隔离临时目录 `xjskp-settings-t1-red-*`、`xjskp-settings-t1-recovery-*` 运行后均为 0；未读取或写入真实账号，未调用游戏接口，未启动正式/长驻服务。
- T1 独立复审已通过。复审修正了 desired-run blocked reason、v2 transaction header/UUID epoch、HTTP request/profile/runtime 三层断言，并补入 network-unknown 客户端不应立即 rollback 的 red case；`acceptance.md` 的功能验收项仍不勾选，因为生产行为尚未修复。用户随后已明确授权进入 T2。

## 2026-08-10：独立发布前置实施状态

- `server-singleton-lock` 已完成实现、自动验收以及正式/绿色包用户可见双启动、关闭、重启 E2E，状态为 Accepted。
- `account-reset-runtime-cleanup` 已完成实现、自动验收以及两个现有账号隔离副本的正式/绿色包可见 `.cmd → .ps1 → Node` E2E，状态为 Accepted。
- 两项独立前置均通过，因此本规格的 T5 前置门槛**已解除**；本规格已按顺序完成 T1 证据构建，不得据此提前切换 settings protocol v2。
- 临时验证数据风险已收口：已复核两个现有账号验证产生的 3 个临时目录和 19 个 `xjskp-root-cmd-exit-*` 测试桩目录均不存在，关联残留进程为 0，真实 v1 server 仍健康；Risk Closeout Hold 已解除。
- T1 red evidence 已完成并通过独立复审；T2 已完成并通过独立复审，但仍为未接线检查点。
- CMD pause/退出码风险已收口：显式 no-pause 自动化模式通过，6 个根级包装器真实保留 release 子脚本退出码；该项不再是阻断。
- 真实 v1 owner 保持运行是 T5 quiescent cutover 的预期前置状态，不是 T1-T4 风险；T1 仅固化失败证据，T2-T4 明确不得切 live route 或迁移 live profile。

## 2026-08-09：独立立项与只读审计收口

### 当前阶段

- 已完成问题整理、隔离 HTTP 复现和 Draft 文档编写。
- 本节记录冻结前审计状态：当时尚未进入 T1，未修改生产代码或测试；当前阶段以文档顶部 Stage 为准。
- 本需求独立于水车功能；现有水车需求目录保持原样。

### 已确认源码事实

- 13 个账号级设置入口共用 `updateProfileSettings`。
- `beginProfileSettingsUpdate` 构造完整乐观 settings 快照，POST 实际发送该完整快照。
- 成功路径用完整服务端 profile 替换账号对象；失败路径向事务捕获对象写回完整 previousSettings。
- `refreshGeneration` 只保护页面刷新/状态加载，不是 settings transaction sequence。
- 服务端 settings POST 在读取 body 并完成 key 白名单检查后才进入 profile operation coordinator；字段类型和值的 merge 校验发生在 Q 内。Q 不等于用户点击顺序。
- 服务端支持 partial merge；profile/runtime store 已有账号级队列和原子写，但当前官方 UI 没有使用 partial body。
- 自动恢复发布 runtime settings 时可能使用进入 settings coordinator 之前取得的 profile 快照。

### 已执行隔离证据

以下均在系统临时目录中创建 profile/runtime，使用 `createSystemServer` 监听随机端口，结束后关闭 server 并删除临时目录；没有操作真实账号。

1. **Q 反转复现（E3）**
   - 用户意图顺序：子开关 `true` → 父开关 `false`。
   - 延迟第一个完整请求体，使后一次父开关请求先进入 Q。
   - 服务端先提交 `{parent:false, child:true}`，随后旧请求提交 `{parent:true, child:true}`。
   - 最终为 `{parent:true, child:true}`，与最后用户意图 `{parent:false, child:true}` 不同。

2. **fail-success 复现（E3）**
   - A 开启子开关，注入首次 runtime settings 写失败，A 返回 500。
   - B 在 A pending 时关闭父开关，B 返回 200。
   - 最终为 `{parent:false, child:true}`；A 虽提示失败，其值仍由 B 的完整快照持久化。

3. **两个陈旧页面复现（E3）**
   - 两个客户端从 `{parent:true, child:false}` 开始。
   - 客户端 1 保存父 `false` 返回 200；客户端 2 基于旧快照保存子 `true` 返回 200。
   - 最终为 `{parent:true, child:true}`，客户端 1 已成功的独立字段被覆盖。

4. **A/B/C 全成功复现（E3）**
   - A 开启子开关，B 关闭父开关，B 保持 pending。
   - A 的完整成功响应替换本地 profile，擦除 B 的 pending 父值。
   - C 从该状态保存珍珠保留量 77，完整请求体重新携带父 `true`。
   - A/B/C 均返回 200；最终 `{parent:true, child:true, reserve:77}`，B 明明成功但被 C 永久覆盖。

### 当前测试覆盖判断

- `system-profile-settings-state.test.mjs` 只执行单事务 rollback 和错误账号拒绝，没有同账号双事务交错。
- `system-public-app.test.mjs` 的 settings 保存、rollback 和“忽略旧响应”主要是源码正则，没有 deferred settings 请求。
- `system-server.test.mjs` 已覆盖 partial settings、runtime 失败回滚和同账号 Q 串行，但既有并发测试固定第一请求先入队，且没有覆盖完整陈旧快照或浏览器事务状态。
- profile/runtime store 测试证明文件队列、原子写和跨账号隔离，不能替代客户端事务测试。
- 当前四组复现是 E3，尚未写成 E4 回归，因此 `acceptance.md` 保持全部未勾选。

### 范围结论

- 本需求处理官方 UI、settings API、profile/runtime settings 一致性和 recovery runtime 发布。
- 水车键只用于复现两个普通 settings 的并发结果；不修改水车业务规格、实现或文档。
- 重复 server 进程和账号重置脚本已登记为独立风险，不在本需求中实现。
- 当前 API 没有有限设置保存 timeout，本需求明确不新增 timeout。

### Draft 交叉审查修正

- 修正 queued transaction 基线：创建时记录事务前 effective 值，并区分已知本地前驱的因果 rebase 与外部 refresh。
- 增加 per-key revision，防止只比较 current/base/desired 时漏掉同键 `A→B→A` 的 ABA。
- 固定多字段 patch 原子性、no-op revision、迟到/重复响应零影响和 network-unknown 对账判定表。
- 固定 Q owner，禁止 manual start/recovery 对同一 profile 非重入 Q；明确 R0 迁移、conditional rollback 与 degraded GET 契约。
- 明确三项有意 API 兼容性变化必须在冻结前确认，duplicate server 与账号重置脚本继续保持独立范围。

### Draft 二次审查修正

- 区分 mutation/reconcile 事务匹配与无 transaction ID 的普通 refresh，并把 revision 防倒退扩展到 success、409、settings GET 和 profiles refresh 的全部权威 snapshot。
- 明确 committed accessor 还要覆盖 import、validate 和 reset 返回完整 profile 的响应边界，避免 tentative settings 通过旁路 summary 暴露。
- 固定 settings POST 的校验顺序与 200/400/403/404/409/413/415/428/503 response schema，记录当前全局错误序列化器需要在实施时调整；只有 session token 失效允许复用原事务重试一次。
- 补全 unknown/degraded 的专用 GET 调度、手动重新确认、conflict 人工退出以及高风险设置重新确认规则。
- 重排 T2-T5：T2 纯客户端状态机、T3 服务端事务内核、T4 recovery/canonical 准备均不切正式 route；T5 同步切换正式 server/UI，避免半协议版本。
- 明确 T2 只能新增未接线状态机 API/独立模块，不得提前改变当前 UI 使用的 legacy helper；T2-T4 为非独立发布检查点，T5 才是协议发布边界。
- T1 失败证据补入跨账号 status generation 被 p1 设置完成误作废、以及全局 pending profileId 被 p2 覆盖的两条当前缺陷。
- 补充历史 runtime/desired alias 的单来源迁移与多来源 canonical collision 阻断规则。
- 再次核对请求顺序后，修正 stale 409 的 runtime repair 表述；增加 404、GET degraded、revision 损坏、transaction ID 不复用和 legacy migration response barrier。
- 将 T6 去重为 T5 切换后的 E5/最小视觉收口，并规定故障注入只存在于隔离测试组合；canonical 迁移改为语义比较和可恢复 backup。
- 增加普通 CAS safe-rebase 最多 3 次、unknown 安全重发最多 1 次的活锁上限，并为专用 reconcile GET 固定 10 秒客户端等待 timeout；该 GET 可幂等修复派生 runtime，且不改变“设置保存请求无 timeout”的边界。
- 补全 unknown 安全重发再次丢结果的 `confirming/replay-result-unknown` 状态：不能臆断失败或重复发送，只能继续对账或经业务确认后用新 ID 重新应用相同 desired。
- 补全权威 404 的 `profile-missing` 终态：mutation/专用 GET 终止该账号当前与 queued 事务，普通 profiles refresh 缺项不能冒充该结论，重新导入后不自动重放旧意图。

### Draft 三次审查修正（2026-08-10）

- 为每个 profile incarnation 增加持久化 `settingsEpoch`，把 mutation 前置条件升级为 epoch/revision CAS；同 canonical ID 删除后重新导入产生新 epoch，旧请求固定终止为 `profile-recreated`。
- 把 runtime 发布失败收敛为释放 Q 前唯一确定的 rollback、committed-degraded 或 result-unknown 终态；禁止返回后继续执行可能回退已确认提交的异步 rollback。
- 为专用 reconcile 增加客户端单请求和服务端 single-flight，固定每逻辑事务最多 4 次自动对账（立即、5 秒、15 秒、60 秒）及 30 秒手动重试防抖，避免 10 秒客户端 timeout 导致无界修复排队。
- 固定 epoch/revision 损坏与 canonical collision 的错误码、HTTP schema 和旁路 summary 行为，并细分 legacy revision 可修复与必须 fail closed 的结构边界。
- 为无权威 snapshot 的 collision/invalid 增加专用 blocked 状态：UI 只能保留 stale/read-only confirmed，不套用 defaults，也不继续自动发送。
- 增加 `committed-superseded`，区分“该提交成功但后来被更高 revision 覆盖”和普通成功，迟到响应不再覆盖当前确认态。
- 增加 `settingsProtocolVersion: 2` 握手；新旧 UI/server 混用以及缺字段 2xx 一律进入 `protocol-incompatible` 或 428，禁止按 network-unknown 自动重发。
- 源码复核补充 desired-run epoch 绑定；旧 epoch 的自动恢复 intent 不得启动同 ID 的新 incarnation。进一步取消 legacy 缺 epoch 自动绑定：其 recovery 必须 fail closed，用户 manual start 后才绑定当前 epoch。
- 再次收紧 T3/T4 发布边界：新持久化能力只能由未接线 service/test 使用，T5 原子切换前不得迁移 live profile，避免 legacy route 在已存在 revision 的记录上继续无递增写入。
- 增加正式 rollout 的 quiescent cutover 门槛：停写、排空旧自动化/recovery、停止旧 server 后再启动 v2；legacy running intent 由用户 manual start 恢复。
- 将账号重置独立需求从“三目录清理”提升为完整 profileId runtime artifact inventory 与一致 cleanup/失效，覆盖 active-task/recovery/last-exit 并明确 status/log 策略。
- Draft 三次审查当轮仍仅修改本需求规格文档，没有修改生产代码、测试或水车需求目录；这是历史记录，当前阶段以文档顶部 Stage 为准。

### 下一步

1. T1 的 24 个 red tests、T2 的 49 个纯状态机 tests、T3 的 56 个 store/service tests 与 T4 的 70 个 migration/coordination tests 均已完成独立复审；T2-T4 未接入正式 composition，不改变当前正式 v1 业务。
2. 等待用户明确确认“开始 T5”后，才执行 quiescent cutover，并在同一 Task 原子接入正式 server route、UI 状态机与 recovery callback；当前不自动开始 T5。
3. `server-singleton-lock` 与 `account-reset-runtime-cleanup` 已 Accepted；T5 仍必须完成本规格自身的正式账号、HTTP、UI 与发布验收。
