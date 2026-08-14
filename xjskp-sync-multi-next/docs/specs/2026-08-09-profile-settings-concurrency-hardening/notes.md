# 账号设置并发事务与一致性加固备注

Status: Frozen
Document Type: Evidence Notes
Date: 2026-08-09
Last Reviewed: 2026-08-11

## 2026-08-11 T6 浏览器与 T7 回归记录

- 最终 Risk closeout：经用户明确要求继续处理风险后，使用正式 authenticated bulk-stop 收敛两个账号；30 秒门限内达到 `active=0`，两份 desired 均为 `stopped/stopped`、无 scheduled retry，server 未关闭且 health/lifecycle ready。该动作只停止自动化，不改 settings、凭据、reset 或 migration artifact。
- TEMP 根因与修复：`system-package-plan.test.mjs` 的三个 package 测试此前没有 cleanup，每次成功运行固定遗留三个目录；另有 server/T5/profile-store fixture 在初始化成功后才注册 cleanup。现统一在 `mkdtemp` 后立即注册 `t.after`，server 使用 nullable handle 安全关闭。存量 200 个测试目录经 direct-child、六位 mkdtemp 后缀、非 reparse point、无进程引用四项校验后删除；完整回归后 `xjskp-*` TEMP 仍为 0。
- 新增 loopback-only 可见 fixture：显式系统 TEMP runtime、两个假 profile、真实 v2 settings 协议、随机端口与 hard-fail 业务动作。fixture 只供 T6，绿色包继续排除；退出会关闭服务、核验 TEMP 边界并删除目录。
- 双页 E5 覆盖 stale different-key safe-rebase、三值 same-key conflict、adopt/reapply、新 transaction ID、pending refresh dirty draft、pending account switch、network-unknown 和 runtime degraded；同页还覆盖三键排队、同控件快速反转与发送中继续编辑。最终假 profile 业务值恢复基线，worker/game counter 为 0。
- 最初用 socket drop 模拟响应丢失时，浏览器 transport 可能透明重试 POST，不能稳定制造客户端 unknown；最终改为服务端真实 committed 后返回不可解析 JSON，稳定触发客户端结果未知并由专用 GET 收敛。该 seam 仅存在于 fixture。
- conflict 面板的按钮视觉可见但 hit-test 落到下层队列卡片，导致真实点击失败。根因是重叠区域缺少明确 stacking level；为面板增加 `position:relative; z-index:1` 后，真实 adopt/reapply 点击与二次确认通过，并增加样式回归。
- 账号切换真实浏览器分别验证旧账号成功与带正确 transaction ID 的明确 400 失败；两种结果都不污染当前账号的 settings/status/toast，切回旧账号后终态正确。双页相同 desired 收敛为 already-satisfied，不产生伪冲突。
- `committed-superseded` 使用两个真实标签页完成严格证据链：A 提交已落服务端但响应延迟，B 刷新后提交更高 key revision，A 在释放旧响应前先刷新；释放后 A 显示已保存但随后被其他页面修改，最终值保持 B 的新值且 confirmed 不倒退。场景结束后恢复基线、synced、runningCount 0并清理 fixture。
- 兼容矩阵使用真实浏览器完成：legacy 页面向新 server 无 CAS 提交时可见 428 刷新提示；新页面面对缺失 v2 session protocol 时进入 protocol-incompatible、禁用控件且不发送 mutation POST。
- 定向回归 109/109；完整默认测试 1209/1209、静态检查和 diff-check 均通过。浏览器验收 103-116 全部具备真实 E5 证据，不以自动测试或纯 HTTP 结果替代浏览器行为。
- T6 前后正式 profile settings/protocol/runtime 哈希一致，隔离验收未写 live。Risk closeout 前的只读对账曾发现两个正式账号因外部操作处于 `running/running`、active=2；Codex/T6 fixture 没有执行该启动。随后按本节首条授权停止并复核 settings 哈希仍不变，当前已恢复 quiescent。
- T6 fixture 的进程、监听端口和 TEMP 根目录均已清理。初次收口时系统 TEMP 另有一批主要来自 package/server 测试的历史 `xjskp-*` 目录且没有关联进程，当时未获授权删除；本轮获得明确 Risk 处理授权后已按本节第二条完成根因修复和精确清理。

## 2026-08-11 T5 正式接线、隔离账号与 live 初始化记录

- server composition 已统一创建 canonical coordinator、migration、settings kernel/service、desired store、start coordination 和 recovery callback；HTTP settings route 使用两阶段 envelope/body，保证 428 在读取无效请求体前返回。profile list 与会返回完整 settings 的 import/migration/validate/reset 均经过 committed barrier。
- UI 已由 legacy whole-snapshot begin/rollback 切换为 per-profile transaction client。13 个 setting 都发送单字段或本次实际字段 patch，带强 If-Match 和 transaction ID；普通 refresh 只更新 confirmed 并重放 overlay，不强制覆盖当前 dirty input。
- 客户端最终复审曾发现三项遗漏并已转为回归：自动 reconcile 没有独立 5/15/60 秒唤醒、refresh 强制重绘 dirty draft、400 mutation 缺 transaction correlation。修正后客户端扩展组 122/122，跨 server/service/start 组 72/72。
- reset cleanup 与 committed response 的时点已明确：reset operation 的 verify 先证明派生 runtime settings 被删除；若 HTTP 继续返回完整 profile，随后合法 committed accessor 会从不变的权威 profile 重建 synced runtime。两份冻结规格因此同时满足，不把“响应后已重建”误判为 reset 没有清理。
- 完整默认回归最终为 1207/1207，`npm run check` 与 scoped diff-check 通过。singleton fixture 已适配正式 T5 composition，并修正构造异常发生在 guard release 之前造成的测试进程悬挂；连续复跑无残留进程。
- 两个现有账号仅复制到系统 TEMP 做 store/service 验证：2/2 committed v2 synced、2/2 同值 CAS no-op，6 个隔离文件哈希全不变，TEMP cleanup confirmed。该证据不读取/输出 secret、不监听端口、不启动 worker、不写 live/release。
- 用户从可见正式入口启动后，live 两账号均完成 epoch 初始化和 runtime R0/revision 0 重建；无 canonical alias source，因此没有 backup/record。之后用户侧明确 stop 一个账号并 manual start 另一个账号，当前存在 1 个真实 loop task。Codex未启动、停止或修改该真实任务。
- 用户已显式停止真实任务并从可见控制台重启最终源码。新进程启动时间晚于 `server.mjs` 最后写入；lock/health/guard/instance/runtimeDir 一致，worker、active、scheduled recovery 与 incomplete reset 均为 0。正式 session/profiles 只读验证为 v2，两个账号 committed item 均为 synced 且 schema 完整；T5 因而 Accepted。T6 浏览器双页并发、冲突、unknown/degraded 可见性仍需另获授权。
- T1 red fixture 仅在 v1/T4 边界有效。T5 后 legacy seam 已删除，旧 fixture 的 0/24 来自语法/fixture错误而非目标断言，故已退休并删除；24 个目标语义由默认绿色套件接替。误运行产生的 14 个 `xjskp-settings-t1-red-*` TEMP 目录已按 resolved parent/prefix 精确清理，remaining=0。

## 2026-08-11 T4 canonical 迁移与协调恢复实现/复审记录

- 新增 `profile-canonical-migration.mjs`、`profile-start-coordination.mjs` 和独立测试；为 coordinator、desired/runtime store、process manager 增加 opt-in canonical/conditional/already-coordinated seam。正式 server、UI 和默认 runner composition 未注入这些能力。
- 迁移先联合 inventory/preflight，再对 runtime 与 desired 语义归并；invalid source、owner mismatch、collision、active alias 均在写入前 fail closed。case-only 路径采用 stage/verify/backup/pending journal/promote，完成记录逐 source 写入固定 `records/` schema且不含业务值；中断后会重新检查 active 与冲突再恢复。
- desired protocol 写入严格校验 canonical ID、epoch、state/status、retry 字段和 safe integer，并以 updatedAt、epoch、state/status、attempt、nextRetryAt 组成条件 token；固定时钟下 updatedAt 仍单调，防止同毫秒 ABA。
- manual/recovery 在 canonical Q 内重读 committed profile 与 desired，旧/缺 epoch recovery 在 runtime 前阻断；runtime 只从权威 profile 前向修复。runner 在锁内只完成 admission/spawn/active 登记，startup confirmation 与长期 completion 在 Q 外等待。
- injected recovery 生命周期完全由 callback 条件收敛；restore/schedule/attempt/retry/terminal/healthy/stop/persisted exit 全链透传 opaque token，同 profile schedule single-flight，异常不会回退到 legacy desired 写或形成 unhandled rejection。未注入 callback 时保留既有 v1 行为。
- 启动期 exit 的 ownership 经两轮反例修正：confirmation 失败前 PM 不抢先 schedule；confirmation 成功后 Q 内只交接 running token，Q 外显式 `flushDeferredRecovery()`。这同时消除了 manual 报失败但后台重启、Q 非重入死锁、dead active-task 重建和 deferred exit 重复消费。
- 完成迁移记录曾错误放在 `journals/`，复审后按冻结契约修为 `canonical-migration-backups/records/`；pending journal 仍留在 `journals/`。最终实现、测试与范围复审均为 no findings。
- 自动证据：T4 migration/root/真实 integration/process-manager/boundary 70/70，legacy process-manager 58/58，`npm run check`、scoped diff-check 和完整默认 `npm test` 1184/1184 均通过；T1 red fixture 仍为退出码 1、24/0/24。
- package plan 只把两个 dormant T4 源码纳入绿色包，不含测试/red fixture；正式 server/UI 引用为 0。live 只读复核无 epoch/revision marker、无 coordination token、无 migration backup。入口后的 account/settings/desired 漂移来自仍在运行的 v1 owner，不是 T4 迁移，本轮未回滚或操作真实账号。
- 本记录只接受 T4 未接线检查点。总规格保持 Not Yet Accepted；T5 的 quiescent cutover、正式 composition、HTTP/UI、两个现有账号和发布验收必须另获授权。

## 2026-08-10 T3 未接线服务内核实现与复审记录

- 文件边界：新增 `work/system/profile-settings-protocol.mjs`、`work/system/profile-settings-service.mjs` 及四个独立测试文件；只在现有 `profile-store.mjs`、`runtime-settings-store.mjs` 增加 opt-in protocol primitive。正式 server、UI、process/recovery、start admission、coordinator 和 launcher 未接线。
- profile store 的协议写与 import/validate/reset 共用单一 profile queue；runtime legacy/v2 写共用单一 runtime queue。未采用两个 store 分别持有同一 accounts 文件的危险方案。
- T3 service 分为 already-coordinated kernel 与注入 `runCoordinated` 的 facade；canonical collision 在 T3 只保留强制注入的 inspection seam，真实历史 alias 盘点和迁移仍属于 T4。
- 固定结果收敛：tentative 写异常后复读 profile，exact previous 才能 `not-applied`，exact tentative 继续 publish/settlement，其他情况 `unknown` 且不暴露 snapshot；publish 异常后先验证 runtime，再 conditional rollback，并在释放 Q 前唯一决定 committed、rolled-back、committed-degraded 或 unknown。
- runtime 是 profile-authoritative 派生物：missing、legacy、epoch/revision/content mismatch、JSON 语法损坏和非对象内容可在 committed reconcile 中原子重建；EACCES、rename/write 等真实 I/O 失败仍 fail closed。single-flight 覆盖整个目标 repair，较新目标不继承较旧目标的失败。
- 协议 schema 固定 13 个 canonical settings 与 key revisions；snapshot、prepared precondition/patch、response transaction ID 和 canonical ID 均在 primitive 边界 fail closed。HTTP route 尚未实现，但 envelope/body 两阶段 API 已固定 428 在 body size/JSON/patch 之前的物理接线能力。
- 已有 v2 marker 的 legacy settings update 返回冻结的 428；credential-only re-import 保留 tuple/settings，携 settings 的 re-import 返回冻结的 400。无 marker 的 R0 legacy 账号继续按旧路径运行，防止 T3 中间版本形成 revision 不递增的半协议记录。
- 三路复审最终均无 actionable finding。T3 定向 56/56、相关实现/legacy focused 通过、`npm run check`、scoped diff-check、完整 `npm test` 均通过；T1 24 个 red fixture 仍全部失败，说明 T5 正式切换未提前发生。
- 操作事件：一次 ad-hoc 审查探针把 `profilesDir` 误当成 store 参数，回退到默认 live accountsDir 并创建 `runtime/accounts/p1.json`。该文件经来源确认和路径核验后已精确删除；两个真实账号文件未出现 protocol marker，runtime settings/desired-runs 未漂移，三组 digest 恢复入口基线。此后所有正式测试和探针均必须显式使用 `mkdtemp` 注入路径。
- 本记录只接受 T3 中间检查点。service/protocol 会进入绿色包源码，纯 protocol 还会由 runtime store 加载，但 v2 service/opt-in API 没有正式调用方；不得把“随包存在”表述为“已经发布或启用”。

## 文档与代码边界

- 目标仓库：仅 `xjskp-sync-multi-next`。
- 本需求目录：`docs/specs/2026-08-09-profile-settings-concurrency-hardening/`。
- 不修改 `docs/specs/2026-08-09-waterwheel-bucket-receive-toggle/`。
- 水车父子键只作为普通 profile settings 的复现样例，不重新分析官方客户端或水车业务逻辑。
- 冻结前审查阶段只编写规格文档；未启动正式或长驻控制台服务，E3 仅启动并关闭隔离 HTTP fixture；没有打开浏览器或操作账号。

## 当前 13 个官方 UI settings 入口

以下字段都通过 `updateProfileSettings` 保存，因此共享完整快照、响应覆盖和 rollback 风险：

1. `experienceGuardThresholdPercent`
2. `teamOrderGuardMultiplier`
3. `autoReceiveWaterwheelBuckets`
4. `skipWaterwheelVideoBuckets`
5. `materialShopMidnightRefreshEnabled`
6. `materialShopRefreshWindowStart`
7. `materialShopRefreshMaxCostYuanbao`
8. `teamOrderTriggerProtectionEnabled`
9. `teamOrderPaidRenewProtectionEnabled`
10. `autoSubmitOrdinaryResidentOrdersForLevelUp`
11. `autoSubmitCyclicStoryOrders`
12. `flowerRackTargetArtId`
13. `pearlHireItemReserveCount`

涉及元宝消费、付费续次和经验保护的设置具有更高业务影响，但本需求不改变这些字段的业务规则或确认流程。

## 关键源码证据

### 前端

- `work/system/public/profile-settings-state.js:1-12`
  - `previousSettings` 是完整快照。
  - `requestSettings = previousSettings + nextSettings`。
  - 乐观更新直接替换 `profile.settings`。
- `work/system/public/profile-settings-state.js:15-18`
  - rollback 把完整 `previousSettings` 写回事务捕获对象。
- `work/system/public/app.js:808-845`
  - 所有 settings 保存共用同一函数。
  - 请求发送完整 `transaction.requestSettings`。
  - 成功响应直接以服务端完整 profile 覆盖账号对象。
  - 失败不区分明确失败与 network-unknown。
- `work/system/public/app.js:462-519,582-588`
  - refresh generation 只在刷新/状态加载应用时比较，settings 响应没有 transaction sequence。
- `work/system/public/app.js:1926-1948`
  - mutation 在发送前等待 session token；没有共享 in-flight token promise。
  - 403 只重试一次；重试内容仍是原 settings 请求体。

### 服务端与存储

- `work/system/server.mjs:270-314`
  - settings POST 先异步读取 body 并在 Q 外完成 key 白名单检查，再进入 profile operation coordinator。
  - 字段类型/值校验随 profile merge 在 Q 内发生；Q 内依次读取 previous、merge profile、发布 runtime，runtime 失败时尝试 profile rollback。
- `work/system/profile-store.mjs:146-153,323-467`
  - 服务端本来支持按请求体实际存在字段 merge。
- `work/system/profile-operation-coordinator.mjs:1-15`
  - 单进程内按传入 profileId 串行；不同 profile 可并行。
- `work/system/profile-store.mjs:222-245,263-271`
  - profile path/queue 使用规范化 ID 与原子临时文件。
- `work/system/runtime-settings-store.mjs:10-42`
  - runtime path/queue 使用调用方原始 ID，并使用原子临时文件。
- `work/system/process-manager.mjs:533-543,786-812`
  - start/recovery 在 worker 启动前把传入 profile 快照写入 runtime；recovery 的 profile snapshot 在该写入之前取得，未经过 server settings coordinator 重新读取。
- `work/system/automation-recovery.mjs:138-154`、`work/system/process-manager.mjs:787-805`
  - 当前 desired-run record 只绑定 `profileId` 和 desired/retry 状态，没有 profile incarnation epoch。
  - recovery 只检查 `desiredState` 后按同一 profileId 加载并启动 profile；若同 ID 账号记录被重建，旧 desired intent 没有可比较的 incarnation 证据。
- `work/system/server.mjs:304-314`
  - 当前 checkout 的 settings GET 已进入 profile Q read barrier，但只读取 profile settings；仍没有 v2 committed accessor、runtime repair、epoch/revision snapshot 或 single-flight。
- `work/system/server.mjs:232-235`
  - import 接受完整 body 并直接调用 profile store；官方 UI import 不提交 settings，但手工 body.settings 可形成旁路。
- `work/system/server.mjs:116-126,338-373`
  - 当前全局错误响应只选择固定字段，不会自动透传未来 settings 协议需要的 commitState/epoch/revisions/runtimeSyncStatus。
  - validate 成功/失败与 reset 当前都可能返回完整 profile；`toProfileSummary` 包含 normalized settings，因此未来 tentative/committed 边界不能只审查两个 GET。

## 已确认的 HTTP 线性化边界

- Q 是服务端持久化顺序，当前位于请求 body 读取和白名单校验之后。
- Q 不表示浏览器点击时间，也不表示 fetch 调用时间。
- Q 内完成顺序确定；`sendJson` 只调用 `res.end`，没有跨连接的客户端应用序号。
- R 是否与 Q 不同不是当前主要缺陷的必要条件：fail-success、多页面陈旧快照和 A/B/C 全成功都可以在 R 不反转时产生持久化错误。
- 因此前端“只忽略旧响应”不足以修复服务端已发生的陈旧快照覆盖。

## 场景矩阵

| 场景 | 当前结果 | 目标结果 | 当前证据 |
| --- | --- | --- | --- |
| 单页 A/B 不同键、Q 与 U 一致 | 两个请求时最终通常正确，A 响应可暂时擦 B | B 始终保留，最终两键存在 | E0 |
| 单页 A/B/C 全成功 | C 可永久覆盖已成功 B | A/B/C 全保留 | E3 已复现 |
| A 失败、B 成功 | B 可重新持久化 A | 只保存 B | E3 已复现 |
| U=A→B、Q=B→A | 旧 A 完整快照覆盖 B | 不同键都保留；同键走 CAS | E3 已复现 |
| 两页面不同键 | 后入 Q 的完整快照覆盖另一字段 | 两键合并 | E3 已复现 |
| 两页面同键 | Q 中最后写入者静默覆盖 | revision conflict，用户确认 | E0 |
| 两页面同键 ABA | 仅比较 current/base 会漏掉 `A→B→A` | key revision 已变化即冲突 | E0 设计反证 |
| refresh 覆盖 pending | 旧快照可擦除 pending 并污染后续请求 | 更新 base 后重放 pending | E0 |
| refresh 替换对象后失败 | rollback 可写入旧对象并失效 | 从事务状态移除失败 patch | E0 |
| server 已提交但响应丢失 | 客户端提示失败并整份 rollback | unknown，对账后收敛 | E0 |
| recovery 与 settings 交错 | recovery 可最后写入旧 runtime | Q 内重读，epoch/revision 不回退 | E0/E2 分层证据 |
| canonical alias | 同一 profile 文件可对应不同 Q/runtime key | API/Q/path 使用统一 canonical key | E0 |
| p1 pending、切换 p2 | 分层隔离存在，缺端到端事务证据 | p1/p2 队列与 UI 完全隔离 | E2，缺 E4/E5 |

## 现有测试不能证明的事项

- 测试名包含“stale save response”不等于实际控制 settings 响应完成顺序。
- `Promise.all([A, B])` 返回数组保持输入顺序，不能证明 A/B 的完成顺序。
- profile 与 runtime 最终 JSON 相等，只能证明两份文件一致，不能证明它们等于用户最后意图。
- 单次 rollback 测试不能证明并发 rollback 不覆盖其他事务。
- renderer 零写入测试不能证明 fetch、事务队列或多标签页一致性。
- E3 临时 HTTP 复现没有提交为测试，不能勾选自动验收。

## Draft 协议决策与当前事实的分界

- 当前生产代码没有 `settingsProtocolVersion`、`settingsEpoch`、`settingsRevision`、`settingsKeyRevisions`、transaction ID、epoch/revision CAS、committed accessor 或 runtime degraded 响应；这些均是本 Draft 的待确认设计，不是现有保护。
- 只增加 profile 级 revision 不能识别同键 ABA，也不能在全局 revision 变化时判断目标字段是否实际变化；本 Draft 因此要求 key revision。
- transaction ID 只用于逻辑事务和迟到响应关联，不代表服务端已持久化幂等结果；network-unknown 的安全性来自 partial patch、profile/key CAS 和 Q，而不是 transaction ID 本身。
- key revision 只覆盖 13 个 canonical settings；legacy `autoSubmitOrdinaryResidentOrders` 与 `autoSubmitOrdinaryResidentOrdersForLevelUp` 共享后一 canonical key 的 revision。
- multi-field patch 按单一事务处理：任一字段冲突时不提交剩余字段；无冲突时才发送未满足的 residual patch。
- settings POST 的 no-op 只表示不产生 profile settings commit/revision，不表示禁止为修复 legacy/degraded 派生 runtime 而写 runtime。
- `If-Match`/transaction ID 强制、non-canonical route 拒绝和 import settings 拒绝是有意兼容性变化，冻结前必须由用户明确接受。

## 2026-08-09 二次审查后的协议澄清

- 把“所有响应匹配 transaction ID”收窄为 settings mutation 与专用 reconcile 结果；普通 refresh 没有 transaction ID，只按 profileId/epoch/revision 更新 confirmed。
- 所有权威 snapshot 来源统一先比较 epoch、再使用 revision 单调规则，不再只约束普通 refresh；同 epoch/revision 内容不一致视为协议异常。
- committed accessor 覆盖任何返回 settings/epoch/revisions 的 profile summary，包括 import、validate 和 reset 的响应边界；不要求把凭据/验证写入本身扩成通用 Q 重构。
- 固定 200/400/403/404/409/413/415/428/503 response schema 和 guard/canonical/precondition/patch/Q/CAS 顺序，避免错误序列化丢失提交状态；只有 session token 失效允许复用原事务重试一次。
- 明确 unknown/degraded 的专用 GET 调度、手动重新确认以及 conflict 的“采用当前值/重新应用”退出路径；重新应用高风险设置必须重新确认并使用新 transaction ID。
- T2-T4 改为不切正式 settings route 的前置模块任务；T5 才在同一个 Task 中原子切换 server composition 与官方 UI，避免出现正式 server 已强制 CAS 而 UI 尚未携带 revision 的半协议版本。
- T2 的客户端状态机必须以新增未接线 API/独立模块存在，不能在 T5 前改变 `app.js` 正在使用的 legacy helper；T2-T4 是中间检查点而非独立发布候选。
- transaction ID 新意图不复用属于 T2 客户端状态机测试；T3 服务端只校验格式并原样回显，因为本协议明确不建立服务端幂等记录。
- 历史 runtime/desired alias 增加迁移与 canonical collision 规则；单来源可迁移，多来源冲突必须阻止 start/recovery。
- 复核固定顺序后修正 stale 409 语义：stale patch 不提交 profile settings/revision，但在 CAS 比较前可以把派生 runtime 修复到当前 profile；修复失败优先返回 degraded。
- 增加不存在 profile 的 404、settings GET 的 404/503、revision schema 损坏 fail-closed、transaction ID 随机生成/不复用和 legacy credential migration response barrier。
- T6 收窄为 T5 功能切换后的 E5/视觉收口；unknown/degraded 使用仅在隔离测试组合中存在的 fault injection，不向生产 console 增加调试旁路。
- canonical alias 迁移的“内容一致”改为语义比较，成功后旧文件进入可恢复 backup；存在 active alias task 时不迁移。
- 为避免活锁，普通 409 safe-rebase 固定每个逻辑事务最多 3 次，unknown 对账触发的安全重发最多 1 次；未满足时进入 conflict。
- unknown 安全重发自身再次丢结果且 GET 仍为基线时不能证明失败，固定为 `confirming/replay-result-unknown`；允许继续 GET 或经业务确认后用新 ID 重申相同 desired，不提供伪取消操作。
- 专用 reconcile GET 使用 10 秒客户端等待 timeout；它只限制本次对账等待，不是 settings mutation timeout，也不能证明原请求未提交。该 GET 对业务 settings 无 mutation 语义，但允许幂等修复派生 runtime，不能称为物理只读。
- 增加权威 404 的 `profile-missing` 终态：mutation/专用 GET 可终止并取消该账号本地队列，普通 profiles refresh 缺项不能；同 ID 重新导入后不自动重放旧意图。

## 2026-08-10 三次审查后的协议修正

- 引入持久化 UUID v4 `settingsEpoch`，把 `If-Match` 固定为 `"<settingsEpoch>:<settingsRevision>"`；删除后以同一 canonical ID 重新导入必须产生新 epoch，旧 incarnation 的迟到 mutation 只能得到 `profile-recreated`，不得命中新账号。
- runtime 发布失败时必须在释放 profile Q 和发送响应前唯一决定 `rolled-back`、`profile-committed-runtime-degraded` 或不可判定的 `result-unknown`；一旦逻辑提升为 committed-degraded，就永久放弃旧 rollback 意图，禁止响应后异步回滚已确认提交。
- 专用 reconcile 增加客户端每 profile 单请求和服务端 committed-accessor/runtime-repair single-flight；10 秒客户端 timeout 不取消服务端修复。每个逻辑事务自动对账最多 4 次，时间点固定为立即、5 秒、15 秒、60 秒，之后只能按 30 秒防抖手动确认。
- 固定 `PROFILE_SETTINGS_EPOCH_INVALID`、`PROFILE_SETTINGS_REVISION_INVALID` 和 `PROFILE_ID_CANONICAL_COLLISION` 的 fail-closed schema；同时明确 legacy revision 的完整缺失、整块 key revisions 缺失、单键缺失/非法和不可修复结构损坏之间的边界。
- 无 snapshot 的 collision/invalid 错误进入专用 blocked 状态：只允许保留上次 confirmed 作为 stale/read-only，不得使用 defaults 伪造权威状态，也不得继续自动 mutation/reconcile。
- 增加 `committed-superseded`：迟到成功若低于当前已确认 epoch/revision 且目标值已被更高 revision 覆盖，表示“保存成功后又被其他页面修改”，不能伪装成普通 committed，也不能回退当前 UI。
- 引入 `settingsProtocolVersion: 2` 握手并 fail closed：新 UI 在 mutation 前检查 `/api/session`，旧 UI 请求新 server 时得到 428；缺少版本或收到不完整 2xx settings schema 均进入 `protocol-incompatible`，不能当作 network-unknown 重试。
- 再次对照源码后补上 desired-run incarnation 绑定：当前 recovery 记录只有 `profileId`，因此 v2 必须写入/校验 `settingsEpoch`；旧 epoch intent 阻止启动新 incarnation。legacy 缺 epoch 无法证明属于当前 incarnation，故取消自动 coordinated 绑定，统一阻止 recovery，只有用户 manual start 才绑定当前 epoch。

## 独立风险登记

### 重复 server 进程

- 正式 `work/start-system.ps1` 会检查健康 lock 并复用服务，降低普通重复启动概率。
- server 自身在 listen 成功后才写 lock，端口占用时可回退多个端口；lock 是普通原子 JSON，不是排他锁。
- 并发启动窄窗口或直接执行 Node 可形成两个进程，进程内 Q/revision 不能提供跨进程保证。
- 该问题不属于当前 Spec 实现；需要独立 server singleton/cross-process lock 需求，并作为 T5 正式发布前置。未完成前只能在隔离单 server 环境验收。

### 账号重置脚本

- `work/reset-system-accounts.ps1:6-13` 直接删除 `runtime/accounts/*.json`。
- 脚本不检查 server lock、不进入 Q、也不删除 `runtime/settings/*.json`。
- 服务运行中执行可能形成 profile 缺失而 runtime 孤立，或与 settings POST 交错。
- 该问题不属于当前 Spec 实现；需要独立 runtime artifact inventory、停服/锁检查与账号控制状态一致 cleanup/失效需求，并作为 T5 正式发布前置。至少要覆盖 settings、desired-run、active-task/recovery/last-exit，并明确 status/log 策略；仅清理三个目录或增加文档警告不足以替代实现。

### 双文件物理事务

- 当前 profile 和 runtime 分别原子写，但不是一个跨文件原子事务。
- 本 Spec 以 profile settings/revision 为权威，并要求启动/recovery reconcile runtime；不引入数据库或通用 WAL。
- 不得把“可恢复一致性”表述为“任意崩溃瞬间两个文件绝对同步”。

## 冻结前不得隐含的假设

- 不得把服务端 Q 当作浏览器 U。
- 不得把 R 反转当作所有缺陷的必要条件。
- 不得把 current profile object 引用当作稳定事务存储。
- 不得把 profile schema `version` 或 `updatedAt` 当作 settings revision。
- 不得只比较 current/base/desired 后声称已覆盖同键冲突；没有 key revision 时无法识别 ABA。
- 不得把外部 refresh 的 epoch/revision 前进当作已知本地前驱并静默 rebase queued transaction。
- 不得让 runner 在 server 已持有同一 profile Q 时再次进入 Q；该 coordinator 非重入。
- 不得把 local session token、控件 disabled、refresh generation 或浏览器跨标签页锁当作数据一致性机制。
- 不得声称普通 GET 已能处理 network-unknown；当前 GET 虽进入 Q read barrier，但没有 v2 committed accessor、runtime repair、epoch/revision snapshot 或 single-flight。
- 不得声称 partial POST 单独完成全部修复；客户端 pending overlay、队列、冲突和 unknown 仍需处理。
- 不得声称 CAS 单独完成全部修复；同一页面 U 与 UI overlay 仍需客户端事务状态机。
- 不得把 E3 隔离 HTTP 复现写成已提交回归或真实浏览器验收。

## 2026-08-10 T1 历史 red evidence（T5 后已退休）

T1 当时使用独立 fixture `work/profile-settings-concurrency.t1.red.mjs`，且不匹配默认 `work/*.test.mjs`。以下命令和结果只记录 T4 前的 v1 历史证据；T5 后活动 fixture 已删除，**不得再次执行或作为当前验收 gate**：

```text
node --test --test-reporter=spec work/profile-settings-concurrency.t1.red.mjs
```

最后一次有效 v1 结果为退出码 1、24 tests、0 pass、24 fail。当时所有失败都是目标断言差异，没有 fixture 异常；对应历史证据如下：

| T1 场景 | 可执行层面 | 当前 v1 结果 |
| --- | --- | --- |
| 1. A/B/C 全成功 | 执行当前 `app.js` 的 `updateProfileSettings` | A success 擦除 B pending，C 的完整 body 令 B 最终回到 `false` |
| 2. A fail、B success | 执行当前 `app.js` 的 update/catch | A rollback 清除 B optimistic，B 的陈旧完整 body 又把已失败 A 持久化 |
| 3. `U=A→B`、`Q=B→A` | 隔离 HTTP；A 先建连并延迟 body，B 先入 Q | 两请求均 200，后入 Q 的旧 A 完整 body 把 B 覆盖 |
| 4. 两个陈旧页面不同键 | 隔离 HTTP；两个页面从同一 base 构造完整 body | 两请求均 200，第二页面把第一页已成功字段覆盖 |
| 5. rollback 与对象替换 | 当前 helper + 当前 `app.js` catch | 整份 rollback 清掉后续 patch；对象替换后 catch 只修改失效引用 |
| 6. 本地前驱与外部 ABA | 当前 helper/UI + 隔离 HTTP | `false→true→false` pending 被 success 擦除；`1→2→3` 回到 1；外部 ABA 后旧 mutation 仍 200 |
| 7. 迟到 A success/failure/409 | 执行当前 `app.js` update/catch 三个分支 | 三种迟到结果都会清除 B 的 optimistic 值，当前无 transaction 终止隔离 |
| 8. p1 结果与 p2 status generation | 执行当前 `updateProfileSettings` 与 `loadProfileStatus` | p1 success/failure 都递增全局 generation，使 p2 load 返回 false |
| 9. p1/p2 pending 控件 | 执行当前 change handler 与 queue view builder | 单个全局 pending profileId 被 p2 覆盖，切回 p1 显示非 busy |
| 10. runtime publish/rollback failure | 隔离 HTTP，受控 runtime 与 rollback 双失败 | request patch 已进入 store，profile 新值/runtime 旧值；返回无 transaction/commit schema 的 `500 SERVER_ERROR`，不是唯一确定的 degraded 503 |
| 11. reconcile timeout/single-flight | 当前 UI network failure + 隔离 HTTP 真实 coordinator | UI 立即整份 rollback 且不发首轮 reconcile；6 次 timeout/abort GET 又形成 6 个 Q entry，而非 join 1 个 server repair |
| 12. profile recreated | 隔离 store/HTTP；删除旧 profile/runtime 后同 ID 重导 | 格式合法的旧 epoch/transaction mutation 被忽略前置条件并 200 写入新 profile/runtime |
| 13. committed-superseded | 执行当前 `app.js` success 路径 | revision 2/value 3 被迟到 revision 1/value 2 降级并显示普通 saved |
| 14. 新旧协议混用 | 当前 HTTP session/settings + 当前 UI mutation | 无 If-Match 请求为 200、session 无 v2、UI 未在 mutation 前 fail closed |
| 15. desired-run epoch | 正式未注入 T4 callback 的 v1 desired store 与 runner recovery/manual start | 旧/缺 epoch 都自动 recovery，没有分别以 `profile-recreated`/`settings-epoch-confirmation-required` 阻断；manual start 不写入当前 epoch |

证据边界：

- UI tests 执行从当前 `app.js` 提取的真实函数或事件处理器，不以源码正则代替行为。
- HTTP tests 使用随机端口、临时 profile/runtime 和当前 `createSystemServer`；完成后关闭 server 并删除目录。
- recovery tests 使用临时 desired-run/runtime、受控 worker/timer 和当前 `createAutomationRunner`；不启动真实自动化。
- 这批 red tests 当时证明 v1 缺陷和未来协议守卫尚未满足，不等于当前功能验收；T5 后对应语义已迁入默认绿色测试。

### T1 独立复审结论

复审发现并修正了以下证据问题：

1. blocked reason 最初未使用冻结值；现已固定为旧 epoch `profile-recreated`、缺 epoch `settings-epoch-confirmation-required`。
2. 两处未来协议请求最初使用了错误的 transaction header 名和非法 epoch 文本；现统一使用 `X-XJSKP-Settings-Transaction-Id` 与 UUID v4 形式 epoch/强 ETag。
3. HTTP cases 最初只强调 response/profile；现补齐进入 store 的 patch 以及 profile/runtime 最终值，能区分“请求已发送”“请求进入 Q/store”和“派生 runtime 被写入”。
4. reconcile case 最初只证明服务端缺 single-flight；现增加执行当前 UI network failure 路径的客户端 red case，证明当前会立即 rollback、显示确定失败且不会发起首轮 reconcile。

修正后显式 red 命令稳定得到 24 个 assertion failures；focused 默认回归仍为 62/62，两类隔离临时目录均为 0。T1 复审结论为 Accepted，但这些 fixture 是 v1 缺陷证据，不是功能通过测试；T2/T3/T4/T5 实现对应能力时必须把适用 case 改写/迁入默认绿色测试，不能直接把 red fixture 纳入 `npm test`。

## 2026-08-10 T2 纯状态机实现与复审记录

- T2 采用新增 `work/system/public/profile-settings-transaction-state.js` 的边界，只有新测试导入；没有把新导出放进 legacy `profile-settings-state.js`，也没有修改 `app.js` 或 server import graph。
- 模块为 transport/timer-free factory：接收规范化 mutation/reconcile/refresh 事件，只返回 mutation/reconcile effect descriptor；`now` 与 transaction ID generator 均可注入。
- 内部将 transaction 终态、profile block/read state、reconcile phase 分层建模，并保留 page-lifetime used-ID registry、terminal tombstone、local causal ledger、reconcile attempt ID 和已知提交/未应用 provenance。
- 三路独立审查持续用反例检查修复后的状态机。所有可复现问题均新增定向测试，包括 blocked 修复死锁、普通 refresh 与旧 GET 拼接误确认、runtime degraded 错耗 unknown replay、profile epoch 复活、旧 reconcile 清除新 attempt、因果 ledger 污染、人工 reapply 非原子、key revision 证据损坏、session/snapshot block 来源混淆，以及无 inflight/首次 import 的解除边界。
- 最终新状态机测试 49/49、连同 legacy 状态测试 51/51；实现、测试和范围复审均为 no findings。该结论只接受 T2 未接线检查点，不代表正式 UI、HTTP v2、profile/runtime 事务或发布验收完成。
