# 账号设置并发事务与一致性加固规格

Status: Frozen
Date: 2026-08-09
Last Reviewed: 2026-08-10
Frozen: 2026-08-10（用户确认）

> 本文是独立需求。它不修改、不补充也不重新解释 `2026-08-09-waterwheel-bucket-receive-toggle` 的业务规格；水车父子开关只作为两个普通 profile setting 的可执行复现样例。

## 背景

`xjskp-sync-multi-next` 的 13 个账号级设置入口最终都调用 `work/system/public/app.js` 中的 `updateProfileSettings`。调用方只传本次变更字段，但 `beginProfileSettingsUpdate` 会把当前完整 settings 与变更合并成乐观快照，随后前端把该完整快照提交到 `POST /api/profiles/:id/settings`。成功响应会用服务端返回的完整 profile 替换账号对象；失败路径会把事务开始时保存的完整 `previousSettings` 写回原 profile 对象。

服务端 settings POST 已支持“请求体包含哪些白名单字段就只合并哪些字段”，并在单一服务进程内按原始 `profileId` 串行执行 profile 更新、runtime settings 发布和失败回滚。profile store 与 runtime settings store 也分别具备账号级队列和原子临时文件替换。这些保护解决了文件撕裂与已进入服务端队列后的写入串行问题，但不能修复客户端提交完整陈旧快照、客户端响应覆盖 pending 状态或多页面持有不同基线的问题。

本需求处理账号设置基础设施，不处理任何游戏业务规则。

## 证据等级

| 等级 | 定义 | 本需求使用边界 |
| --- | --- | --- |
| E0 | 源码静态阅读、状态机推演或源码正则测试 | 可说明代码路径，不得表述为已执行竞态 |
| E1 | Helper/纯函数可执行复现 | 可证明本地状态函数行为，不得冒充 HTTP 或浏览器行为 |
| E2 | 现有 store/server 自动测试 | 可证明已覆盖的队列、原子写和回滚边界 |
| E3 | 一次性隔离 HTTP 复现 | 可证明该次请求和持久化结果；转为正式测试前不得表述为 E4 |
| E4 | 已提交、可重复运行的自动回归测试 | 才能勾选对应自动验收项 |
| E5 | 真实浏览器、多标签页或人工交互验收 | 只证明实际页面行为，不替代底层自动回归 |

## 顺序术语

为避免把不同竞态统称为“响应乱序”，本文固定以下术语：

- **U（User order）**：同一页面接受用户设置事务的顺序，以客户端 `createdSequence` 表示。
- **Q（Queue order）**：请求进入 canonical profile operation coordinator 的顺序；Q 是服务端 settings 提交的线性化顺序。
- **R（Response application order）**：客户端完成请求并应用成功、失败或对账结果的顺序。

当前实现只能保证同一服务进程内已经进入 Q 的操作串行；不保证 `U = Q`，也没有事务序号保证 R 不会覆盖仍在等待确认的操作。

## 已确认问题

### P1 完整快照导致静默丢更新

- 前端实际发送 `previousSettings + nextSettings`，而不是只发送 `nextSettings`。
- 若 `U=A→B`、`Q=B→A`，旧 A 快照会在 B 之后覆盖 B 修改的其他字段；两个请求都可以返回成功。
- 两个页面分别从同一旧基线修改不同字段时，后进入 Q 的完整快照会覆盖另一个页面已经成功的独立字段；该问题不需要 R 反转。

### P1 失败字段可被后续成功事务重新持久化

若 A 的乐观值已进入 B 的完整请求体，A 服务端失败并完成回滚后，B 仍可成功提交包含 A 的完整快照。页面会提示 A 保存失败，但 A 的值仍进入 profile/runtime 并实际生效。

### P1 成功响应或刷新可擦除 pending patch，并污染第三个请求

当前成功响应和 `/api/profiles` 刷新都会替换完整 profile/settings，且不存在 pending patch 重放。即使 `U=Q=R=A→B→C`、三个请求全部成功：

1. A 响应可以先擦除本地仍 pending 的 B；
2. 用户随后创建 C；
3. C 的完整请求体缺少 B；
4. 服务端完成 B 后又由 C 把 B 覆盖。

因此该缺陷不是只有两个请求时的短暂 UI 闪回，而能产生永久持久化错误。

### P1 整份 rollback 会覆盖其他事务或落到失效对象

- profile 对象仍在 `state.profiles` 中时，整份 rollback 可能清除其他成功或 pending 修改。
- profile 对象已被成功响应或轮询替换时，rollback 只修改事务捕获的旧对象，当前页面状态不会回滚。
- 两种结果都不能提供“失败只撤销本事务”的保证。

### P1 network-unknown 被错误当作明确失败

服务端可能已经提交 profile/runtime，但客户端因连接中断、响应丢失、解析失败或主动中止没有获得成功响应。当前 catch 路径会立即整份 rollback 并提示保存失败；用户若在下一次权威刷新前继续修改其他设置，新的完整快照可能重新保存失败值或覆盖已经提交的值。

### P2 同账号 pending 状态没有按事务隔离

多数设置没有账号级发送队列。经验保护与组团守卫倍数各自只保存一个全局 pending profileId，不是 `profileId + transactionId`。切换账号后，后一账号会覆盖该全局标记；切回前一账号时，仍在进行的旧请求会失去 busy 保护并可被重复提交。若同一账号因此产生新请求，旧请求完成时还可能清除同值的新版 pending 标记。

### P2 自动恢复可能把旧 profile 快照写回 runtime

自动恢复先加载一次 profile，随后不经过 settings 使用的 profile operation coordinator 进入 `startLoopInternal`；worker 启动前会把该旧快照写入 runtime settings。若 settings POST 在“恢复加载旧快照”与“恢复发布 runtime”之间成功提交，新 profile 仍可能被旧 runtime 快照覆盖。

### P2 canonical profile key 不一致

API 路由允许大小写及重复连字符，profile store 会小写并折叠连字符，但 profile coordinator 和 runtime settings store 使用原始 ID。正常 UI 使用规范化 profile ID，不会主动制造别名；合法手工 API 或异常旧数据仍可使同一逻辑账号进入不同 Q 或不同 runtime 路径。

### P3 settings import 旁路与双文件提交窗口

- 官方 UI 和 legacy import 不提交 settings；手工 `/api/profiles/import` 若携带 `settings`，当前会绕过外层 profile operation coordinator 且不发布 runtime。
- settings POST 先提交 profile、再发布 runtime；正常 runtime 失败会回滚 profile，但进程退出、runtime 失败且 profile rollback 也失败时仍可能分叉。
- profile 是长期权威源，runtime settings 应被定义为可重建派生物；本需求不承诺两个物理文件在任意崩溃瞬间完全同步。

## 已确认的现有保护

- 服务端 settings POST 对请求体执行白名单校验，并按请求体实际存在的字段 merge。
- 单服务、同一原始 profileId 的 settings POST 在 Q 内串行执行“读取 previous → profile merge → runtime 发布 → 失败回滚”。
- profile store 按规范化 ID 串行写入，runtime settings store 按其输入 ID 串行写入；两者均使用唯一临时文件和原子 rename。
- 手工 start/once/orders 重新读取 profile，并与 settings POST 共用 profile operation coordinator。
- 无效本地会话 token 在进入 settings 业务逻辑前返回 403；一次 token retry 不会重复已经提交的 settings 操作，但会重发原请求快照。
- 正常 profile ID 的不同账号分别排队，可以并行，不存在已证实的普通跨账号字段串写。

## 目标

1. 官方控制台只提交本次实际修改字段，不提交完整 settings 快照。
2. 同一页面、同一账号的事务按 U 串行发送；不同账号保持独立并行。
3. 页面始终由“服务端已确认基线 + 当前 inflight patch + queued patches”计算展示值。
4. 成功响应、失败响应、5 秒刷新和账号切换均不得清除其他 pending patch。
5. 明确失败只撤销本事务；network-unknown 不得直接冒充明确失败。
6. 同一页面同一字段的连续修改以 U 中最后一次成功意图为准。
7. 多页面修改不同字段时必须合并；多页面修改同一字段时使用 epoch/revision CAS 显式检测旧基线，不允许静默覆盖或跨 profile incarnation 命中。
8. settings POST、settings 一致性 GET、start/recovery runtime 发布使用同一 canonical profile Q。
9. profile settings epoch/revision 是权威状态；runtime settings 带相同 epoch/revision 并可由 profile 重建，不得由 recovery 回退到旧 revision 或跨 incarnation 复用。
10. 关闭 import settings 旁路；账号设置只能经过统一 settings 事务协议。

## 非目标

- 不修改水车、订单、商店、种植、浇水、经验保护或其他游戏业务规则。
- 不修改任何现有业务设置的键名、类型、默认值或业务含义。
- 不修改 `docs/specs/2026-08-09-waterwheel-bucket-receive-toggle/`。
- 不通过真实账号制造竞态，不调用游戏写接口。冻结前文档审查阶段不启动控制台；T6 只允许在另行授权后使用用户可见的隔离临时测试服务完成 E5，不启动真实账号长驻自动化。
- 不在本需求中实现数据库、通用 WAL 或跨目录分布式事务。
- 不承诺从多个独立客户端推导全局“真实最后点击时间”；跨页面同键冲突由 epoch/revision CAS 显式返回并要求客户端对账。
- 不在本需求中实现跨进程 server 锁或重写启动器；本规格的线性化保证以“同一 runtimeDir 只有一个受支持 server 进程”为前提。
- 不在本需求中重写账号凭据、验证元数据或通用 profile schema 之外的业务存储。

## 客户端事务模型

每个 profile 必须独立维护：

```text
confirmedSettings
settingsEpoch
settingsRevision
settingsKeyRevisions
inflightTransaction
queuedTransactions[]
reconcileState
```

每个事务至少包含：

```text
transactionId
profileId
patch
intentBaseValues
intentBaseKeyRevisions
predecessorTransactionIds
createdBaseEpoch
createdBaseRevision
expectedEpoch
expectedRevision
sendBaseValues
sendBaseKeyRevisions
createdSequence
casRebaseCount
networkUnknownReplayUsed
sessionTokenRetryUsed
automaticReconcileAttemptCount
nextReconcileAt
lastManualReconcileStartedAt
reconcileMode
committedRevision
committedKeyRevisions
status
isTerminal
terminalResult
endedAt
```

### T2 纯状态机契约

T2 固定新增独立、未接线的 `profile-settings-transaction-state.js`，以注入的 transaction ID generator 和 clock 驱动，不执行 `fetch`、DOM、timer 或业务确认。公开能力固定为：`seedConfirmed`、`enqueue`、`takeNextEffect`、`applyMutationResult`、`applyRefresh`、`markNetworkUnknown`、`applyReconcileResult`、`settleReconcileAttempt`、`resolve`、`blockProfile`、`setProtocolVersion` 以及只读 selector。`takeNextEffect` 只返回 mutation/reconcile effect descriptor；真实 transport 与 timer 到 T5 才接线。

状态分为三层，禁止再压成一个含义不明的平面枚举：

- transaction `status` 保存当前具体状态或具体终态；`network-unknown` 与 `replay-result-unknown` 是 `status:"confirming"` 的 reason，不是另一套并行终态。
- `committed`、`committed-superseded`、`explicit-failed`、`profile-recreated`、`profile-missing`、`satisfied` 和人工退出的 `terminated` 都保留自己的具体 `status`，同时以 `isTerminal:true`、`terminalResult` 和 `endedAt` 形成 tombstone；`terminated` 只表示人工采用当前值或重新应用前结束旧本地事务，不覆盖其他终态名称。
- profile `blockState/readState` 保存 `blocked-runtime-degraded`、`blocked-canonical-collision`、`blocked-settings-state-invalid`、`protocol-incompatible`、`profile-missing` 以及普通 read degraded；reconcile 单独保存当前 GET 是否 active、绑定的 transaction ID、自动 attempt、页面内单调 `reconcileAttemptId`、manual 标记和 `lastManualStartedAt`。客户端应用 GET 结果时除 `profileId + transactionId` 外还必须匹配本地 active `reconcileAttemptId`；该 ID 不发送给服务端，只防止 timeout 后旧 attempt 结果清除新 attempt。

状态机在页面生命周期内维护全 profile 共用的 `usedTransactionIds` registry 和 transaction tombstone；generator 返回非法或已使用 ID 时 fail closed，不能只在单个 profile 内去重。已结束的本地前驱还必须在 causal ledger 中保留“哪个 transaction 产生了哪个 key revision”的证据，否则仅凭 `predecessorTransactionIds` 无法区分本地提交与外部 ABA；same-revision 或 key-revision 结构矛盾的 snapshot 不得污染该 ledger。403 session token retry 是否已使用由 `sessionTokenRetryUsed` 记录；transport adapter 不得另开第二套无界计数。`reconcileMode` 额外保留 `network-unknown`、已知 `not-applied`、CAS conflict、committed-degraded 与普通 degraded-confirmation 的来源，暂时阻断或一次坏 GET 不能抹掉该证明；否则修复后会误耗 unknown replay、漏计 CAS 或永久卡死。

`confirmedSettings` 在没有合法权威 snapshot 时固定为 `null`；selector 同时暴露 `authority:"unavailable" | "stale" | "authoritative"`。collision、revision/epoch invalid 或 protocol incompatible 没有 snapshot 时不得创建 transaction；已有 confirmed 只以 stale/read-only 保留。collision/invalid 只有在人工修复后取得完整合法 committed snapshot 才解除；`profile-missing` 优先于普通 `explicit-failed`，清空该 profile 全部事务，新导入的合法 incarnation 可以解除 missing block，但旧 tombstone 永不重放。session protocol compatibility 是页面级 gate，并在具体响应损坏时投影为相应 profile 的 `protocol-incompatible` block。

T2 snapshot 内容一致性只比较 13 个 canonical settings 及对应 13 个 key revisions；允许 response 的 settings 容器带兼容输出字段，但兼容 alias 不参加 revision 或相等性判断。同 epoch 的更高 profile revision 还必须保证每个 key revision 不下降，且字段值改变时该 key revision 必须前进；否则进入 degraded/fail-closed。初次 hydrate 前禁止创建本地 settings intent。人工 `reapply` 只接收已完成原业务二次确认的调用，必须先成功分配新 ID，再原子结束旧 transaction 并基于最新 committed/effective base 创建新意图；状态机本身不代替付费或高风险业务确认。

- `patch` 只包含本次实际修改字段。
- `intentBaseValues` 只记录本次事务创建前的 effective 值，因而包含同一页面中更早 pending 事务的可见结果；不得保存完整 settings 回滚快照。
- `createdBaseEpoch/intentBaseKeyRevisions/createdBaseRevision` 记录事务创建时已确认的 profile incarnation 与 revision；`predecessorTransactionIds` 记录创建时排在本事务之前且尚未结束的同页事务。
- `expectedEpoch/expectedRevision/sendBaseValues/sendBaseKeyRevisions` 只在本事务成为队首、准备发送时建立。已知本地前驱的成功或明确失败可以形成因果 rebase；refresh、其他页面或未知来源的 revision 前进不得被当作本地前驱而静默重建基线。不同 `settingsEpoch` 之间永远不得 rebase。
- 同一 profile 同时最多一个已发送事务；后续事务只进入该 profile 的队列。
- 页面展示值固定为：

```text
effectiveSettings = overlay(
  confirmedSettings,
  inflightTransaction.patch,
  queuedTransactions 按 createdSequence 排序后的全部 patch
)
```

- success、409、专用 settings GET 或普通 refresh 中通过下述 epoch/revision 单调检查的权威 snapshot 只更新 `confirmedSettings/settingsEpoch/settingsRevision/settingsKeyRevisions`，随后必须重放 inflight/queued patches；任何来源都不得直接以完整 profile 替换 pending overlay。
- 明确失败只移除失败事务，随后在最新 confirmed base 上重放其余 patches。
- 队首事务发送前必须先完成因果检查：目标字段的变化若全部来自 `predecessorTransactionIds` 中已结束的本地事务，可在最新 confirmed 上重建 send base；任何无法归因于已知前驱的目标字段 revision 变化都进入三向冲突判断。
- queued transaction 不在发送前自动合并；保持一次用户确认对应一个事务，避免改变付费授权、提示和审计语义。
- pending 状态按 `profileId + transactionId` 记录，不得只用全局 profileId。
- 所有 settings mutation 响应和专用 reconcile 结果在改变 confirmed、revision、effective、pending、reconcileState 或提示之前，必须先匹配 `profileId + transactionId`。已终止事务的迟到、重复或不匹配 success/failure/409/reconcile 结果对当前状态必须为零影响。
- 普通 `/api/profiles` refresh 没有 transaction ID，不适用上一条的事务匹配；它只能按 profileId + epoch/revision 单调规则更新 confirmed base，不能直接结束、失败或确认任何事务。
- success、409、专用 settings GET 和普通 refresh 返回的权威 snapshot 都必须先校验 `settingsEpoch`，再执行统一的 revision 单调检查：
  - 响应 epoch 与当前 confirmed epoch 不同时，只有完整、协议合法的权威 snapshot 才能把 profile 切换为新 incarnation；所有基于旧 epoch 的 inflight/queued transactions 进入 `profile-recreated` 并终止，不得跨 epoch 自动重放或 safe-rebase；
  - 同一 epoch 下响应 revision 小于当前 confirmed revision 时，不得覆盖 confirmed/settingsKeyRevisions；若它是当前事务的 success，先确认该事务曾提交：最新 confirmed 中目标仍等于 desired 时正常 committed，目标已被更高 key revision 改写时终态为 `committed-superseded` 并提示“已保存后又被其他页面修改”，不得显示普通成功或自动回写；若值不同但 key revision 不能证明后续改写，则视为协议不一致并进入 degraded；
  - 同一 epoch 下响应 revision 等于当前 confirmed revision 时，settings 与 key revisions 必须一致，否则视为协议不一致并保持现有 confirmed；有关联事务时该事务进入 degraded/confirming，没有事务时 profile read state 标记 degraded，不能任选一份覆盖；
  - 同一 epoch 下只有响应 revision 大于当前 confirmed revision 时，才以完整、同 revision 的 settings/key revisions 推进 confirmed base。

## HTTP 与冲突协议

本需求的 settings 协议版本固定为 `2`。`GET /api/session` 必须返回 `settingsProtocolVersion:2`；官方 UI 在启用任何账号设置写入前先验证该值。缺失或不支持的版本进入 `protocol-incompatible`，禁用 settings mutation 并提示刷新页面或重启匹配版本的本地服务，不得把协议不兼容归类为 network-unknown。settings GET/POST 和任何携带 settings snapshot 的 profile summary 也必须返回相同版本，客户端严格校验必填字段。该字段固定放在 HTTP JSON response 顶层；`/api/profiles` 只在 response 顶层返回一次，不在每个 profile item 内重复。

旧页面访问新 server 时，缺少新前置条件的 settings POST 必须安全返回 428；新页面访问旧 server 时，因为 `/api/session` 缺少版本 2，必须在发送 mutation 前 fail closed。现有静态资源 `Cache-Control: no-store` 继续保留，但不能用它替代对已打开旧标签页的协议兼容处理。

正式 rollout 必须使用 quiescent cutover：先禁止新的 settings mutation，停止并确认排空旧版本管理的自动化/恢复任务，再停止旧 server、部署并启动协议 v2 server/UI。新 server 首次加载时，legacy desired-run 继续按 fail-closed 规则阻止恢复；用户检查账号后通过 manual start 重新建立带 epoch 的 intent。不得让缺少 epoch 的 active/recovery 状态跨版本自动接续，也不得用 `no-store` 或 428 代替服务端切换时的排空证据。

继续使用现有路由：

```http
POST /api/profiles/:profileId/settings
```

请求体必须是非空、扁平的 partial settings patch，只包含本次修改的白名单字段。官方 UI 不得再发送 `previousSettings + nextSettings`。

该路由的每个 settings POST 都必须携带：

```http
If-Match: "<settingsEpoch>:<settingsRevision>"
X-XJSKP-Settings-Transaction-Id: <transactionId>
```

200 响应只能在 runtime 与响应中的 profile epoch/revision/content 已同步后返回。`applied:true` 必须等待 profile 与目标 runtime snapshot 均发布完成；`applied:false` 按下述 no-op/runtime 修复规则处理。响应至少包含：

```json
{
  "profile": {},
  "settings": {},
  "settingsProtocolVersion": 2,
  "settingsEpoch": "2b75af5d-9b6c-4ee8-898f-4dfc0db07978",
  "settingsRevision": 18,
  "settingsKeyRevisions": {},
  "transactionId": "...",
  "applied": true,
  "commitState": "committed",
  "runtimeSyncStatus": "synced"
}
```

协议规则：

1. `settingsEpoch` 是 profile incarnation 级的持久化 UUID v4；同一账号记录生命周期内保持不变，账号文件不存在后重新导入同一 canonical ID 时必须生成新 epoch。`settingsRevision` 是该 epoch 内单调递增的非负安全整数；`settingsKeyRevisions[key]` 是该 setting 最后一次实际改变时的 profile revision。profile schema `version` 和 `updatedAt` 不得冒充 settings revision。
   - key revision 只使用 `DEFAULT_PROFILE_SETTINGS` 中的 13 个 canonical key。
   - legacy 输入别名 `autoSubmitOrdinaryResidentOrders` 在 revision/冲突判断前映射为 `autoSubmitOrdinaryResidentOrdersForLevelUp`，沿用当前“canonical key 存在时优先”的规则，不创建独立 key revision。
2. `If-Match` 只接受强 ETag 形式的 `"<UUID-v4-epoch>:<non-negative-safe-integer-revision>"`，例如 `"2b75af5d-9b6c-4ee8-898f-4dfc0db07978:18"`。transaction ID 只接受 16 至 128 个 ASCII 字符，字符集为 `[A-Za-z0-9_-]`。
   - 官方 UI 使用 `crypto.randomUUID()`（UUID v4，提供 122 个随机位）或至少 128-bit 的随机 token 生成 transaction ID；同一页面生命周期内不得把已终止事务的 ID 分配给新用户意图。
   - 403 token retry、409 residual retry 和 network-unknown 的一次安全重发复用原逻辑事务 ID；用户在 conflict 中选择“重新应用我的值”属于新意图，必须生成新 ID。
3. `If-Match` 的 epoch 与当前 profile 不同时，不提交任何 settings，返回 `409 PROFILE_SETTINGS_CONFLICT`、`reason:"profile-recreated"` 和当前完整 synced snapshot；客户端终止旧 epoch 的该 profile 全部事务，不执行 safe-rebase。epoch 相同但 revision 不等于当前 revision 时，同样不提交 profile settings/revision，返回普通 409，并返回当前 epoch/settings/profile revision/key revisions、transaction ID 和 `commitState:"not-applied"`。按固定处理顺序，服务端可能在比较 revision 前把 legacy/degraded runtime 修复到当前 profile；这种派生修复不属于该 stale patch 被应用。runtime 修复失败时优先返回 degraded/503，而不是伪造 synced 409。
4. 缺少或格式错误的 `If-Match` 或 transaction ID 一律返回 `428 PROFILE_SETTINGS_PRECONDITION_REQUIRED`；该路由不保留可绕过 CAS 的 legacy 写入路径。
5. patch 归一化后与当前 settings 完全相同时，不产生 profile settings commit，也不递增 revision。服务端仍须先满足本节后述 runtime 同步前置条件；若为修复派生 runtime 而发生 runtime 写入，修复成功后返回 200、`applied:false`、当前 settings/epoch/revision/key revisions 和 `runtimeSyncStatus:"synced"`。
6. 服务端对一次已通过 revision 检查的多字段请求体执行 all-or-nothing merge：实际改变 settings 时只递增一次 profile revision，并把所有实际改变字段的 key revision 设为该新 revision；任一字段校验失败时一个字段也不写。
7. revision 冲突或 refresh 后，客户端按 patch 中每个字段执行 value + key-revision 三向判断：
   - 当前值等于 desired：该字段已满足，可从 residual patch 移除，但不得据此声称原请求一定提交；
   - 当前值等于 send base，且当前 key revision 等于 send base key revision：该字段未发生可见改变，可使用最新 profile revision 安全 rebase；
   - 当前 key revision 已改变，即使当前值又回到 base（ABA），或当前值同时不同于 base/desired：该字段冲突，未经用户重新确认不得覆盖。
8. 多字段事务中任一字段冲突时，整个事务暂停，不发送任何 residual patch；全部字段均已满足时结束而不发送；其余情况可移除已经满足的字段，每次只把未满足且安全 rebase 的 residual patch 作为该逻辑事务的后续请求发送。residual 只能继续缩小，不得重新增加已满足字段、增加新字段或改变原 desired 值。
   - 普通 409 只在全部未满足字段都满足 safe-rebase 条件时自动重发；每个逻辑事务最多执行 3 次 CAS rebase。超过上限进入 `conflict`，reason 为 `contention`，不继续后台自旋。
   - network-unknown 对账触发的安全重发最多一次；该重发若再收到 409，可按 already-satisfied 收敛，但只要仍有未满足字段就进入 conflict，不再自动发送第二次 unknown replay。该重发本身若再次丢失结果，后续 synced GET 仍等于可安全发送的基线时保持 `confirming`，reason 为 `replay-result-unknown`，不能臆断失败或再次自动重发。
9. `transactionId` 是逻辑事务及迟到响应的关联标识，不是服务端持久化幂等记录。403 业务前拒绝或 network-unknown 安全重发必须复用同一 transaction ID 和同一 desired intent；除第 8 条允许移除已满足字段外不得改变 patch。本规格不宣称 transaction ID 单独提供 exactly-once。
10. 同一页面队列保证 U；profile/key revision 负责检测其他页面或外部客户端改变的基线，两者不能互相替代。

### 请求判定顺序与响应契约

settings POST 固定按以下顺序处理，避免同一输入在不同实现中返回不同错误或产生意外修复写入：

1. 现有 Host、Origin、Content-Type 和本地 session token 守卫；失败时不得进入 profile Q。
2. 解码并验证 canonical route profile ID；non-canonical 返回 400，不读取或修复 profile/runtime。
3. 验证带 epoch/revision 的 `If-Match` 与 transaction ID 的存在和格式；失败返回 428，不进入 profile Q。
4. 按现有 body size 上限读取 JSON，要求非数组的扁平非空对象；执行 key 白名单、legacy alias canonicalization 和全部字段类型/值校验。失败返回 400/413，不进入 profile Q，也不修复 runtime。
5. 进入 canonical profile Q，先读取 committed profile；账号不存在时返回 404，不创建 profile/runtime。随后验证/迁移 settings epoch/revision schema；profile 状态损坏时先返回专用 503，不修复 runtime。状态合法后再检测 canonical alias collision、修复/验证 runtime、比较 `If-Match`，最后执行 no-op 或 settings commit。

成功与错误响应必须使用能保留各自协议字段的结构化序列化路径，不能由全局错误处理器丢弃业务层 `transactionId`、`commitState`、epoch/revisions 或 runtime 状态。固定契约如下：

- 200、实际提交：`error` 不存在，返回 `settingsProtocolVersion:2`、`transactionId`、`applied:true`、`commitState:"committed"`、完整 committed `profile/settings/settingsEpoch/settingsRevision/settingsKeyRevisions` 和 `runtimeSyncStatus:"synced"`。
- 200、profile no-op：返回 `settingsProtocolVersion:2`、`applied:false`、`commitState:"not-applied"` 和当前完整 synced snapshot；允许此前只修复派生 runtime。
- 400、字段或 patch 非法：返回 `error:"INVALID_PROFILE_SETTINGS"`、`transactionId`、`commitState:"not-applied"`；profile/runtime 均不改变。canonical ID 错误使用独立 `INVALID_PROFILE_ID_CANONICAL_FORM`，因事务尚未建立可以不回显 transaction ID。
- 403 `LOCAL_REQUEST_FORBIDDEN`/`LOCAL_SESSION_TOKEN_INVALID` 与 415 `JSON_CONTENT_TYPE_REQUIRED` 保留现有 guard 错误码，均属于进入 Q 前可证明未应用。官方 UI 只对 `LOCAL_SESSION_TOKEN_INVALID` 刷新 token 并复用原 transaction ID 重试一次；其他 403/415 直接按发起请求的本地事务上下文结束，不重试，也不要求服务端回显 transaction ID。
- 400 `INVALID_JSON_BODY` 和 413 `REQUEST_BODY_TOO_LARGE` 保留现有错误码，均属于进入 Q 前可证明未应用；客户端按发起请求的本地事务上下文结束自身事务，不要求服务端从非法/未完整读取的 body 中恢复 transaction ID。
- 404：返回 `error:"PROFILE_NOT_FOUND"`、格式合法的请求 `transactionId` 和 `commitState:"not-applied"`；不得创建 profile 或 runtime 文件，可标记为 explicit-failed。
- 428：返回 `error:"PROFILE_SETTINGS_PRECONDITION_REQUIRED"`、`settingsProtocolVersion:2`、`commitState:"not-applied"`、`requiredPrecondition:"If-Match + X-XJSKP-Settings-Transaction-Id"` 和明确要求刷新匹配页面版本的 message；只有 transaction ID 本身格式合法时才允许回显它。
- 409、CAS：返回 `error:"PROFILE_SETTINGS_CONFLICT"`、请求的 `transactionId`、`commitState:"not-applied"`、当前完整 synced settings/epoch/profile revision/key revisions 和 `runtimeSyncStatus:"synced"`；epoch 不同额外返回 `reason:"profile-recreated"`。
- 409、canonical collision：settings POST/GET、start 或 recovery 返回 `error:"PROFILE_ID_CANONICAL_COLLISION"`、`runtimeSyncStatus:"degraded"` 和 collision source 摘要，不返回任一候选 settings snapshot；settings mutation 还返回合法 `transactionId` 与 `commitState:"not-applied"`。`/api/profiles` 保留健康 items，碰撞 item 只返回非 settings 元数据、`settingsStateError:"PROFILE_ID_CANONICAL_COLLISION"` 与 collision 摘要，不返回候选 snapshot。客户端进入 `blocked-canonical-collision`，暂停该 profile 全部发送；已有 confirmed 只能标记为 stale/read-only 后保留，没有旧 snapshot 时显示不可用，不得选择任一 alias、套用默认 settings 或按普通 CAS conflict 自动 rebase。
- 503、conditional rollback 完成：返回 `error:"PROFILE_SETTINGS_RUNTIME_PUBLISH_FAILED"`、`transactionId`、`commitState:"rolled-back"`、回滚后的完整 synced snapshot 和 `runtimeSyncStatus:"synced"`。
- 503、settings mutation degraded：返回 `error:"PROFILE_SETTINGS_RUNTIME_DEGRADED"`、`transactionId`、`runtimeSyncStatus:"degraded"` 和 `commitState:"not-applied" | "profile-committed-runtime-degraded" | "unknown"`。只有服务端能够证明权威 profile snapshot 时才携带对应 settings/epoch/revisions；客户端不得从缺失字段推测提交结果。settings GET 的 degraded schema 见下一节，不要求或生成 transaction ID。
- 503、profile settings 状态损坏：`settingsEpoch` 已存在但不是 UUID v4 时返回 `PROFILE_SETTINGS_EPOCH_INVALID`；revision 模型非法时返回 `PROFILE_SETTINGS_REVISION_INVALID`。settings mutation 返回合法 `transactionId`、`commitState:"not-applied"` 和 `runtimeSyncStatus:"degraded"`；settings GET 不返回 transaction ID。两者都不得返回 settings/epoch/revisions snapshot；`/api/profiles` 只保留该 item 的非 settings 元数据并附 `settingsStateError`，不能让一个损坏账号使健康账号消失。客户端进入 `blocked-settings-state-invalid` 并暂停该 profile 全部 mutation/reconcile 自动发送；已有 confirmed 只能作为 stale/read-only 展示，没有旧 snapshot 时显示不可用，不能使用 defaults 伪造权威值。只有后续人工修复后取得协议合法的 committed snapshot 才解除阻断。start/recovery 遇到同一错误码时必须阻止启动并记录 blocked reason，不能绕过损坏状态生成 runtime。

所有携带 settings snapshot 的响应必须包含 `settingsProtocolVersion:2`，其中 `settings`、`settingsEpoch`、`settingsRevision` 和 `settingsKeyRevisions` 必须来自同一个逻辑 snapshot。`settingsKeyRevisions` 固定包含 13 个 canonical key；兼容输出中的 legacy alias 不拥有独立 key revision。官方 UI 对 2xx 中缺失这些字段、版本错误或字段不一致的响应进入 `protocol-incompatible`，不得按成功、明确失败或 network-unknown 继续自动发送。

## 一致性读取、刷新与 network-unknown

- `GET /api/profiles/:id/settings` 必须经过同一 canonical profile Q 的 read barrier。200 响应只返回 `runtimeSyncStatus:"synced"` 的 committed settings/epoch/revision/key revisions，不得把 profile 已写、runtime 未发布或正在 rollback 的状态伪装成成功一致快照。
- settings GET 对不存在的 canonical profile 返回 `404 PROFILE_NOT_FOUND`，不创建文件；runtime 修复失败时返回 `503 PROFILE_SETTINGS_RUNTIME_DEGRADED`、`runtimeSyncStatus:"degraded"`，并仅在权威 profile 可确认时携带完整 settings/epoch/revisions。专用 reconcile GET 由客户端本地事务上下文关联，不要求服务端生成 transaction ID。
- `/api/profiles` 提供给官方 UI 的 settings/epoch/revision/key revisions 也必须来自 committed accessor；不同 profile 可并行进入各自 Q，不要求全账号全局原子快照。无法同步 runtime 的 profile 必须显式标记 degraded，不能假报 synced。
- `/api/profiles` 中单个 profile 的 runtime 修复失败不能使其他健康 profile 消失；该 item 返回权威 profile snapshot（若可确认）及 `runtimeSyncStatus:"degraded"`，官方 UI 可更新其 confirmed base/退化标记，但不得据此结束任何 pending/unknown 事务。
- committed accessor 的约束覆盖任何向调用方返回 `profile.settings/settingsEpoch/settingsRevision/settingsKeyRevisions` 的响应，不只覆盖两个 GET。`/api/profiles/import`、`/api/migration/legacy-credentials`、validate 成功/失败和 reset 若继续返回完整 profile，必须在其凭据/验证元数据写入后通过 canonical Q read barrier 重新读取 committed summary；也可以改为不在这些响应中返回 settings 状态字段。凭据、验证和 reset 写入本身继续使用现有 profile-store 队列，不扩展为通用 Q 重构。
- 刷新响应先执行前述 epoch 检查；同一 epoch 下 revision 小于当前 confirmed revision 时丢弃。其他合法刷新只更新 confirmed base，然后重放全部 pending patch。refresh 不能修改 queued transaction 的 send base，也不能把外部 key revision 变化归因为本地前驱。
- refresh generation 只继续保护页面级旧快照，不能代替 settings transaction sequence 或 settings epoch/revision。
- 普通 `/api/profiles` refresh 不得结束 network-unknown；只有匹配当前 transaction ID 的响应或专用 settings GET read barrier 对账可以推进该事务。
- 明确的字段校验拒绝返回 `commitState:"not-applied"`，可标记为 `explicit-failed`。runtime 发布失败且专用 conditional rollback 使旧 profile/runtime 均恢复同步时，返回 `503 PROFILE_SETTINGS_RUNTIME_PUBLISH_FAILED`、`commitState:"rolled-back"`、回滚后的 settings/epoch/revision/key revisions 和 transaction ID，也可标记为 `explicit-failed`。`PROFILE_SETTINGS_CONFLICT` 与任何 `PROFILE_SETTINGS_RUNTIME_DEGRADED` 不属于 explicit-failed，分别进入 conflict 或 degraded 状态。
- runtime 发布失败后不得留下仍会后台执行的 rollback。服务端必须在释放 Q 和返回响应前完成一次唯一终态决策：rollback 完成则返回 rolled-back；rollback 失败但能够复读验证 tentative epoch/revision/settings 时，在 Q 内把该 tentative snapshot 逻辑晋升为权威 committed-degraded，清除/永久废弃 rollback intent，返回 `commitState:"profile-committed-runtime-degraded"`；此后任何路径都不得再把它降回旧 revision，只允许从该权威 profile 向前修复 runtime。既不能证明旧状态恢复、也不能验证 tentative snapshot 时返回 `commitState:"unknown"` 且不携带 snapshot；下一次 Q read barrier 根据实际 profile 文件重新判定权威状态。三种结果都不得在响应后继续异步 rollback。
  - `profile-committed-runtime-degraded` 更新客户端 confirmed base，但事务保持 degraded，暂停该 profile 后续网络发送；专用 settings GET 修复并确认 runtime synced 后才结束事务。
  - `unknown` 按 network-unknown 处理，不更新为确定成功或确定失败。
- 连接中断、响应丢失、响应解析失败、主动 abort，以及无法证明 rollback 完成的 5xx，统一标记为 `network-unknown`：
  - 不 rollback；
  - 允许继续接受本地 queued patch，但暂停该 profile 的网络发送；
  - UI 显示“正在确认保存结果”，不得提示确定成功或确定失败；
  - 通过专用 settings GET 获取 Q read barrier 后的 committed settings/epoch/revision/key revisions；全部目标字段等于 desired 时按“状态已满足”收敛，但不声称原请求一定提交；
  - epoch 与发送基线相同，且目标字段的 value 与 key revision 均等于该次发送基线时，允许复用同一 transaction ID 做一次由本次对账触发的 CAS 安全重发；原请求若稍后进入 Q，只能有一个请求通过同一 epoch/revision，迟到结果按 transaction 终态忽略；
  - 任一目标 key revision 已改变且目标未满足时进入 conflict；ABA 也属于 conflict；GET 失败或无法分类时继续保持 unknown，不覆盖权威值，也不发送 queued transaction。
- 当前 API 没有有限超时，本需求不新增设置保存 timeout。未来若另立 timeout 需求，超时只能进入 `network-unknown`，不能证明服务端未提交。
- p1 设置事务完成不得递增或清除用于 p2 status load 的 generation。精确时序 `p1 pending → 切换 p2 并加载 status → p1 success/explicit-failed` 中，p2 status 必须仍可应用；p1 结果只能更新 p1 的事务状态。

### confirming、degraded 与 conflict 的退出规则

- 每个 profile 在客户端同时最多一个 reconcile GET，在服务端同时最多一个 settings committed-accessor/runtime-repair single-flight。进入 `network-unknown`、`blocked-runtime-degraded` 或 `profile-committed-runtime-degraded` 后立即发起一次专用 settings GET；若客户端 GET 已在进行，不重复发起；若同一 canonical profile 的服务端 repair promise 已存在，新 GET 必须 join 同一 promise，不能向 Q 追加第二次 repair。该 GET 在客户端本地绑定发起时的 `profileId + transactionId`，结果应用前再次核对当前事务；协议不要求 GET 把 transaction ID 作为服务端幂等键。
- 专用 reconcile GET 使用 10 秒客户端 timeout。该 timeout 只终止本次幂等对账的客户端等待，不把 settings mutation 判定为失败，也不取消服务端可能正在进行的派生 runtime repair；timeout 后保持原 confirming/degraded 状态并允许下一轮重试。这不属于 settings 保存请求 timeout。该 GET 对业务 settings 没有 mutation 语义，但并非物理无写入：允许按权威 profile 修复派生 runtime。
- 每个逻辑事务的自动 reconcile GET 总数最多 4 次：首次立即请求，前一次客户端等待以 failure/timeout/degraded 结束后，分别再等待 5 秒、15 秒、60 秒才允许后续 3 次自动请求；退避从前一次客户端 attempt settle 时起算，不从最初进入 confirming 的时间起算，因而不会与仍在进行的 GET 重叠。现有 5 秒 refresh 只负责在 `nextReconcileAt` 已到且没有客户端 GET 时触发，不得每轮直接追加请求；普通 refresh payload 本身不能结束事务。达到上限后保持原状态，只允许手动“重新确认”。自动计数在事务终止前不重置，network-unknown 安全重发也不另开一组自动额度。
- UI 必须提供“重新确认”操作，用于在没有客户端 reconcile GET 进行时手动请求一次专用 GET；相邻手动 attempt 的开始时间至少间隔 30 秒，且不会重新启用自动重试额度。客户端 timeout/abort 不得被服务端解释为释放 Q 或取消 repair single-flight；服务端 promise 完成后才清除 single-flight。切换账号不清除该 profile 的 reconcile 状态；非当前账号的完成结果不得弹出覆盖当前账号语境的成功/失败提示。
- settings mutation 404 或专用 reconcile GET 经 Q read barrier 返回 404 时，标记该 profile 为 `profile-missing`：终止当前事务并取消其本地 queued transactions，不自动创建账号、不自动向重新导入的同 ID 账号重放旧意图。重新导入同一 canonical ID 必须生成新 `settingsEpoch`；任何迟到旧请求因 epoch 不匹配只能得到 `profile-recreated` 409。普通 `/api/profiles` refresh 暂时缺少某个 item 仍不能单独触发该终态。
- `blocked-runtime-degraded` 在专用 GET 修复并返回 synced snapshot 后，不直接声明原 patch 成功；先校验 epoch，再按最新 revision/key revisions 重新执行 profile-recreated/satisfied/safe-rebase/conflict 判定。
- `profile-committed-runtime-degraded` 在专用 GET 返回相同 epoch 且不低于该事务已知 committed revision 的 synced snapshot 后结束 degraded：目标仍由该 snapshot 保留时标记为 committed/synced；若同键已被更高 revision 改变，则终态为 `committed-superseded`，保留较新 confirmed 并显示“已保存后又被其他页面修改”，不能回写旧 desired。
- `replay-result-unknown` 继续允许“重新确认”只重试专用 GET。UI 还可提供“重新应用我的值”：重新执行原设置的业务确认，终止旧本地事务，并基于最新 synced snapshot 以新 transaction ID 创建相同 desired intent；旧请求若迟到，只能提交相同 desired 或因 CAS 失败，其结果按旧事务终态忽略。不得提供暗示已取消服务端迟到请求的“采用当前值”操作；没有服务端取消/幂等记录时无法证明该请求不会稍后到达。
- conflict 是人工决策状态，同一 profile 的后续事务允许继续记录在本地 queue，但不得越过 conflict 发送。UI 至少提供：
  - “采用当前值”：终止冲突事务、保留 committed server value，并在最新 base 上重放/检查后续 queue；
  - “重新应用我的值”：先重新执行该 setting 原有的业务确认，终止旧事务，再基于最新 committed epoch/revision 创建新的 transaction ID；不得复用冲突事务的 transaction ID 或跳过付费/高风险确认。
- 用户离开或刷新整个页面时不承诺持久化浏览器内事务队列；重新加载后的页面以 committed accessor 为准。服务端已收到但页面丢失结果的请求仍由 epoch/revision CAS 保证不会静默覆盖更新或命中新 incarnation。

## 服务端 Q、canonical ID 与 runtime epoch/revision

- canonical profile ID 的判定固定为：对非空 route ID 执行现有 `sanitizeProfileId` 后结果必须与原 ID 完全相等。所有单 profile route、bulk profileIds、desired/recovery key、coordinator、profile path、runtime path 和 revision 索引必须使用同一 canonical key。
- 非 canonical route ID 直接返回 `400 INVALID_PROFILE_ID_CANONICAL_FORM`；bulk 请求包含任一非 canonical ID 时整次返回 400。历史文件若文件名是 canonical、但 record.id 不一致，首次 coordinated load 在不改变 settings/epoch/revisions 的前提下原子修正 record.id；不得向 UI 返回一个随后所有 route 都拒绝的 ID。
- 历史 `runtime/settings` 与 `runtime/system/desired-runs` 若存在 non-canonical 文件名或 record profileId，不得仅靠未来 route 拒绝而继续参与 recovery。迁移必须先按 canonical key 分组：仅有一个来源时原子迁移到 canonical 路径；多个来源仅在语义内容一致时合并迁移，否则标记 `PROFILE_ID_CANONICAL_COLLISION` 并阻止该账号 start/recovery，不能自动选择或同时启动。
  - runtime settings 的语义比较使用 13 个 canonical business setting、settings epoch/revision，并忽略 legacy alias 的重复表示与 JSON 格式差异；
  - desired-run 的语义比较使用 settingsEpoch、desiredState、mode、restartAttempt、recoveryStatus、nextRetryAt 和 lastReason，忽略路径、profileId 大小写/连字符别名及 updatedAt；settingsEpoch 必须完全相同，缺失与非缺失也不视为语义一致；两个 legacy 来源均缺失 epoch 时可在保持缺失状态的前提下合并，但不得顺便绑定当前 profile；
  - 任一 alias 对应健康 active task/worker 时不执行迁移，先返回 collision/active 阻断，避免迁移后形成重复账号实例；
  - 旧 alias 文件在目标原子写入并复读验证成功前不得移动；成功后移入 `runtime/system/canonical-migration-backups/` 的可恢复备份并写迁移记录，不直接删除。迁移/冲突过程不得接触账号凭据内容。
  - desired-run 文件名解码出的 ID 与 record.profileId 若 canonicalize 后属于不同账号，固定返回 `PROFILE_ID_CANONICAL_COLLISION`、reason=`owner-mismatch`，同时阻断涉及的 canonical group；不得任选文件名或 record 一方作为 owner。
  - alias 存在健康内存 worker、已登记启动名额或健康 persisted active task 时固定返回 `PROFILE_ID_CANONICAL_ALIAS_ACTIVE`，不迁移、不终止该实例；active 状态无法可靠判定时同样 fail closed。
  - migration record 固定写入 `runtime/system/canonical-migration-backups/records/`，至少包含 version、kind、canonicalId、sourceRelativePath、backupRelativePath、status 与 timestamp；不得记录 settings 内容或凭据。迁移的 target、backup、record 任一步失败后必须可凭 source proof、staging、backup 与 record 幂等恢复，不能无证据删除唯一 source。
  - Windows 大小写不敏感目录中的 case-only alias（例如 `MAIN.json → main.json`）使用特例：先生成并验证 staging，再建立并验证可恢复 backup、写 journal，最后把 staging 原子提升为 canonical casing；不得用会把源文件当目标覆盖的普通 rename 流程。非 case-only alias 仍遵守“目标写入并复读验证后再移动旧源”的顺序。
  - runtime 与 desired-run 两域必须先完成严格 raw inventory、active 检查和联合 preflight，任一域 collision/损坏时两域都不迁移。迁移 inventory 不得复用会吞坏 JSON 或把非法字段降级为默认值的普通 list/normalize 路径。
- `settingsEpoch`、`settingsRevision` 与 `settingsKeyRevisions` 持久化为 profile record 的顶层字段；profile summary、单账号 settings GET 和 settings POST 响应必须暴露同一组值。新建 profile 生成新 epoch；对已有 profile 的凭据导入、验证、标签更新或 reset 必须保留 epoch，且不递增 settings revision。
- 历史 profile 缺少 `settingsEpoch` 时，第一次 coordinated committed read 在 Q 内生成 UUID v4 并原子持久化；该迁移不改变 settings/revision。已存在但格式非法的 epoch 返回 `PROFILE_SETTINGS_EPOCH_INVALID`，不得静默替换，因为替换会使仍在途的旧请求失去 incarnation 语义。epoch 初始化与下述 revision 修复必须在完整 settings state 被判定为合法或可修复后一次原子写入；若 revision 模型必须 fail closed，不得先留下半迁移 epoch。
- revision schema 只允许以下情况：
  - `settingsRevision` 与 `settingsKeyRevisions` 同时缺失：按 R0 legacy 读取；
  - `settingsRevision` 是非负安全整数且整个 key revision 对象缺失：允许在 Q 内把 13 个 key 全部保守修复为当前 profile revision；
  - profile revision 合法且 key revision 对象为普通对象：缺失或不是非负安全整数的 canonical key 可保守修复为当前 profile revision；已知 legacy alias key 不参与模型，并在本次原子修复中移除；
  - `settingsRevision` 缺失但 key revision 模型已存在、key revision 容器不是普通对象、profile revision 非法、任一 canonical key revision 大于 profile revision，或对象包含 canonical key/已知 legacy alias 之外的未知 key：返回 `PROFILE_SETTINGS_REVISION_INVALID` 并阻止 commit。不得把部分存在、自相矛盾或疑似新协议写入的模型降为 R0。
- 每个 settings POST 进入 canonical Q 后，必须先比较当前 profile epoch/revision/content 与 runtime epoch/revision/content；不一致或 runtime 为 legacy 时，先以当前 profile 重建 runtime。前置同步失败时，在应用 patch 前返回 `503 PROFILE_SETTINGS_RUNTIME_DEGRADED`、`commitState:"not-applied"`，不得修改 profile settings 状态。客户端把该事务保留在队首并标记 `blocked-runtime-degraded`，暂停该 profile 后续发送；专用 settings GET 修复 runtime 后，重新执行 epoch/revision/key-revision 检查，再决定重试、profile-recreated 或冲突。
- runtime 前置同步完成后，settings POST 才执行：检查 epoch/revision/patch → merge → 暂存 profile settings/revision/key revisions → 发布同 epoch/revision 的完整 runtime snapshot → 按成功、rollback 或 committed-degraded 唯一终态返回。
- runtime snapshot 增加保留元数据 `_meta.settingsEpoch` 与 `_meta.settingsRevision`；现有业务 setting 仍保持扁平键，自动化 normalize 必须忽略 `_meta` 并保持旧文件兼容。
- desired-run record 同样增加 `settingsEpoch`，使自动恢复意图绑定 profile incarnation：manual start 在 Q 内以当前 profile epoch 写入/替换 desired intent；recovery 在启动前必须再次比较 desired-run epoch 与锁内重读的 profile epoch，不相同则阻止启动并记录 `recoveryStatus:"blocked"`、`lastReason:"profile-recreated"`，不得自动把旧 intent 改绑到新账号。
- 协议 v2 上线前形成且缺少 epoch 的 legacy desired-run 一律 fail closed：无论 profile/runtime 当前是否存在或一致，自动 recovery 都记录 `recoveryStatus:"blocked"`、`lastReason:"settings-epoch-confirmation-required"` 并停止，不生成或猜测 epoch。用户查看当前账号后执行 manual start，才视为对当前 incarnation 的明确确认，并在同一 Q 临界区写入当前 epoch 后启动。`desiredState:"stopped"` 的 legacy record 不会自动启动，可保持缺失 epoch；下一次 manual start 再绑定。v2 产生的新 desired-run 不得缺少 epoch。
- Q 的唯一 owner 是 server composition root。手工 start/once/orders 继续由 server 外层持有 Q，并调用明确的 `alreadyCoordinated` runner 路径；runner 内部不得再次进入同一 Q。recovery 必须使用 server 注入的同一 Q callback，并在 Q 内重新加载 committed profile 后调用同一 `alreadyCoordinated` 发布路径。禁止同一 profile 的 Q 非重入调用。
- start/recovery 的 Q 临界区只覆盖“锁内重读 profile → desired-run epoch 校验/写入 → runtime 发布/校验 → 进程启动名额登记”；不得把子进程 startup confirmation 等长等待放在 Q 内。worker 启动前必须确认 desired-run epoch 与 profile epoch 相同，且 runtime epoch/revision 与 profile epoch/revision 一致。
- recovery 严格按上一条顺序执行：旧 epoch 或缺 epoch 的 running desired-run 先收敛为 stopped/blocked，且不得先修复 runtime；epoch 相同才允许 runtime reconcile。manual start 先以当前 epoch 写 starting intent，若随后 runtime reconcile 或启动登记失败，必须在同一 Q 或重新取得短 Q 后条件收敛为 stopped/blocked，不能留下可被 recovery 启动的 running intent。startup confirmation 成功/失败后的状态更新也必须条件匹配同一 epoch 与 starting intent，迟到结果不得把用户已停止的记录改回 running。
- 新建 profile 和历史缺 revision profile 的兼容读取值固定为 `settingsRevision=0`，13 个 canonical key revision 全部为 0；revision 兼容读取本身不写 revision 字段，但缺失 epoch 必须按上一条在首次 coordinated read 时持久化。第一次实际 settings 变更提交为 revision 1。settings no-op、profile/runtime 内容比较只使用 epoch、revision 与 13 个 canonical setting，忽略兼容 alias 的重复表示和 `_meta` 容器本身。历史 runtime 缺少 `_meta.settingsEpoch` 或 `_meta.settingsRevision` 时视为 legacy/unknown，任何 settings POST、settings GET 成功、start 或 recovery 前都必须在 Q 内从 profile 重建完整元数据。
- runtime 发布失败后的 profile rollback 必须使用专用 conditional rollback：只有 profile 当前 epoch/revision 仍等于本次 tentative epoch/revision 时，恢复旧 settings、旧 profile revision 和旧 key revisions；epoch 在同一 profile incarnation 内不回滚或改变。rollback 不生成新 transaction/revision，并保留期间未修改 settings 的凭据与验证元数据。只有旧 profile 与旧 runtime 都已恢复同步，才允许返回 `commitState:"rolled-back"`；否则按前述唯一终态决策晋升 committed-degraded 或返回 unknown，且响应后不得继续后台 rollback。
- tentative revision 在 runtime 发布成功或前述 committed-degraded 晋升点之前不属于 committed 状态，任何 committed accessor 都不得观察它；因此 runtime 失败后恢复旧 revision 不违反 committed revision 单调性。若进程在 tentative profile 写入后退出，该同 epoch profile revision 在重启时成为权威的下一 revision，先补发 runtime，再允许成功 GET/start/recovery。
- profile tentative write 后、runtime 发布前进程退出时，profile epoch/revision 是权威。下一次 settings POST、settings GET、start 或 recovery 必须先在 Q 内把它晋升为 committed-degraded 并重建 runtime；重建失败时返回 degraded/503，不得返回 synced，也不得再尝试降回旧 revision。该规则不消除物理窗口，只定义单向、可恢复一致性。
- `/api/profiles/import` 对 `body.settings` 返回 `400 PROFILE_SETTINGS_IMPORT_NOT_SUPPORTED`；官方 UI 和 legacy import 本来不提交 settings。凭据导入本身不进入本需求重构范围。

## 明确排除但必须登记的独立风险

### 重复 server 进程

冻结审计时，正式启动脚本只会通过健康 JSON lock 复用已运行服务，server 自身没有跨进程排他锁；端口占用 fallback、并发启动窄窗口或 direct Node 可形成两个进程。所有 coordinator/epoch/revision 设计若只存在进程内，都不能提供跨进程 CAS。该风险由独立 `server-singleton-lock` 需求处理，不在本 Spec 中暗中扩展。该独立规格已于 2026-08-10 完成实现及正式/绿色包可见 E2E 并 Accepted，因此 T5 的 singleton 前置门槛已解除；本 Spec 仍需执行自身的 quiescent cutover。

### 账号重置脚本

冻结审计时，`work/reset-system-accounts.ps1` 直接删除 `runtime/accounts/*.json`，不检查 server lock、不进入 Q，也不删除 `runtime/settings/*.json`；运行中执行可能留下 runtime 孤儿或与 settings POST 分叉。该风险由独立 `account-reset-runtime-cleanup` 需求处理。该独立规格已完成完整 profileId artifact inventory、停服/锁检查、journal/resume、一致清理/失效及 status/log 归档，并以两个现有账号隔离副本完成正式/绿色包可见 E2E，于 2026-08-10 Accepted，因此 T5 的 account-reset 前置门槛已解除。

### 其他排除项

- `markValidated`、`resetCredentials` 不修改 settings，且已有 profile-store 内部队列；本需求不做通用凭据/验证并发重构。
- 不同 runtimeDir 或不同绿色包实例属于物理隔离的一致性域，不在同一 profile Q 内。
- 运行中手工编辑 `runtime/accounts`、`runtime/settings` 或直接调用低层 store 绕过事务服务不属于受支持写路径；系统不能从无 revision 的文件外改动重建可靠的 per-key 历史。已登记的账号重置脚本继续按独立需求处理。

## 不充分方案

以下任一单独方案均不满足本规格：

- 只改 partial POST：不能阻止成功响应或刷新擦除 pending UI，也不能处理同键跨页面冲突和 network-unknown。
- 只加客户端队列但继续发送完整快照：不能解决多页面陈旧快照和失败字段复活。
- 只忽略旧响应：不能恢复已被陈旧请求覆盖的服务端字段。
- 只做 key-scoped rollback：不能阻止成功响应/刷新污染后续请求体。
- 只使用 `refreshGeneration`：不能排序设置事务，也不能识别服务端 epoch/revision。
- 只禁用当前控件或整个账号控件：不能处理其他页面、响应丢失和服务端冲突。
- 只在失败后执行当前普通 GET：该 GET 未进入 Q，可能读取事务中间状态。
- 只增加 CAS：不能维持客户端 confirmed/pending overlay，也不能保证同一页面 U。
- 只增加单一 profile revision 并比较 current/base/desired：不能识别同键 `A→B→A` 的 ABA；必须使用 key revision 或等价的变更证据。
- 只增加浏览器跨标签页锁：不能覆盖其他浏览器进程、异常退出或服务端真实 Q。

## 验收摘要

- [ ] 官方 UI 的每个 settings POST 只包含本次 patch，并携带 epoch/revision 与 transaction ID。
- [ ] 同一页面不同键、同键快速反转、A/B/C 全成功、fail-success 和 Q 反转均不丢失已成功事务。
- [ ] 成功响应与刷新始终重放 pending patch；失败只移除自身事务。
- [ ] network-unknown 不盲目 rollback，后续请求在对账完成前不发送。
- [ ] 多页面不同键最终合并；同键旧 epoch/revision 返回明确冲突而非静默覆盖。
- [ ] settings GET 不暴露 profile/runtime 中间态；start/recovery 不使 runtime epoch/revision 回退。
- [ ] canonical ID、import settings 旁路和跨账号隔离均有自动回归。
- [ ] 相关定向测试、`npm run check`、`npm test` 和文档检查通过。

## 已冻结决策

- 采用 epoch/revision CAS，而不是多页面同键的无提示 last-write-wins；同 canonical ID 删除重建后使用新 `settingsEpoch`。
- 为识别同 incarnation ABA 增加 `settingsKeyRevisions`；接受 settings POST 强制 epoch/revision 前置条件、拒绝 non-canonical route ID、拒绝 import body.settings 三项 API 兼容性变化。
- 采用 `settingsProtocolVersion:2` fail-closed rollout：新 UI 不连接旧协议 server，已打开旧 UI 对新 server 的设置请求返回 428 并要求刷新。
- 正式升级使用 quiescent cutover：先停写并排空旧自动化/恢复任务，再切换 server/UI；legacy running intent 不自动恢复，升级后由用户检查账号并 manual start。
- desired-run 绑定 `settingsEpoch`；旧 epoch recovery intent 不自动作用于同 ID 新账号，v2 前缺 epoch 的 running record 阻止自动恢复，用户 manual start 后才绑定当前 epoch。
- 重复 server 进程和账号重置脚本已由两个独立规格实现并 Accepted，T5 对应前置门槛已解除；当前需求仍须从 T1 开始并通过自身 T1-T5 验收。
