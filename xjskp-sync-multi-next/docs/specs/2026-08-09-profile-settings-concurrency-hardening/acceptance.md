# 账号设置并发事务与一致性加固验收标准

Status: Frozen
Acceptance: Accepted

> 总规格已验收。T1-T7 的状态机、HTTP/CAS、runtime/recovery、正式 rollout、完整回归与真实浏览器 E5 均已有对应证据；浏览器 103–116 全部在 loopback 隔离服务中通过，假账号已恢复基线且 fixture 进程、端口和 TEMP 已清理。正式 live settings/protocol/runtime 未被 T6 改写；验收窗口内正式账号由外部恢复运行，不属于 T6 浏览器或 Codex 启动动作，因此不推翻先前 quiescent cutover 证据。精确证据见 `progress.md` 与 `notes.md`。

## 自动验收：客户端事务状态机

- [x] 每个 profile 独立维护 confirmed settings、settings epoch、profile/key revisions、唯一 inflight、ordered queue 和 reconcile state。
- [x] transaction 只保存本次 patch、intent/send epoch/基线、key revisions、已知本地前驱及 reconcile 计数/时间，不保存或恢复完整 previousSettings。
- [x] 官方 UI transaction ID 使用 `crypto.randomUUID()` 的 UUID v4 碰撞安全级别或至少 128-bit 随机 token，页面生命周期内不复用已终止 ID；协议 retry 复用原 ID，conflict/unknown 人工重新应用生成新 ID。
- [x] effective settings 由 confirmed base 按 createdSequence 重放 inflight/queued patches 得到。
- [x] 同一 profile 同时最多发送一个事务；不同 profile 可以并行。
- [x] A 成功响应到达而 B pending 时，页面和随后创建的 C 仍保留 B。
- [x] A/B/C 不同键全部成功后，三个字段在 UI、profile 和 runtime 中同时存在。
- [x] A 明确失败、B/C 成功后，只有 A 恢复旧值；B/C 保留，A 不得被后续事务复活。
- [x] 同一字段快速连续修改覆盖 success/success、fail/success、success/fail，最终符合 U 中最后一次明确成功意图。
- [x] 同键 `false→true→false` 与 `1→2→3` 不把已知本地前驱误判为外部冲突；前驱失败后后继仍按用户意图安全发送或收敛。
- [x] 成功响应、失败响应、手动刷新、5 秒刷新和账号切换均不清除其他 pending patch。
- [x] refresh 的外部同键 revision 变化不能静默改写 queued send base；外部 ABA 必须冲突。
- [x] profile 对象被刷新替换后，失败处理仍作用于当前事务状态，不修改失效对象冒充回滚。
- [x] pending 状态按 profileId 与 transactionId 隔离；p1 阻塞/失败不覆盖 p2，也不由 p1 完成清除 p2 pending。
- [x] A 已终止且 B 为当前 inflight 时，迟到/重复的 A success、failure 或 409 对 confirmed、revisions、effective、B pending 和提示均为零影响。
- [x] mutation/reconcile 结果必须匹配 `profileId + transactionId`；普通 profiles refresh 不要求 transaction ID，只能按 profileId/epoch/revision 更新 confirmed，不能直接终止事务。
- [x] success、409、settings GET 与 profiles refresh 的 snapshot 先验证 epoch；跨 epoch 终止旧 incarnation 全部事务且不 rebase，同 epoch 的旧 revision 不能降低 confirmed revision，同 revision 但 settings/key revisions 不一致时进入 degraded/confirming。
- [x] 当前 mutation success revision 低于 confirmed 时，目标仍为 desired 才显示正常 committed；目标被更高 key revision 改写时进入 `committed-superseded` 并提示“已保存后又被其他页面修改”；无法由 key revision 解释的不一致进入 degraded。

## 自动验收：HTTP partial、revision 与冲突

- [x] 官方 UI 每个 settings POST body 只包含本次实际修改字段。
- [x] `/api/session` 返回 `settingsProtocolVersion=2`；所有携带 settings snapshot 的 response 在 JSON 顶层返回同一版本，`/api/profiles` 不在 item 内重复；官方 UI 在版本或必填 schema 不匹配时进入 `protocol-incompatible` 并在 mutation 前 fail closed。
- [x] 所有 settings POST 请求携带格式合法的 `If-Match:"<settingsEpoch>:<settingsRevision>"` 强 ETag 与 transaction ID；成功响应回显匹配 ID、协议版本、完整 committed settings/epoch/profile/key revisions、applied 与 runtimeSyncStatus。
- [x] settings POST 固定按 request guard → canonical ID → precondition headers → 纯 patch 校验 → canonical Q/runtime reconcile → CAS/commit 的顺序处理；在进入 Q 前失败不修复 runtime。
- [x] 200/400/403/404/409/413/415/428/503 均符合 Spec 的 response schema；全局错误序列化不会丢失业务层 transactionId、commitState、settings epoch/revisions 或 runtimeSyncStatus，pre-Q 错误可由发起请求的本地事务上下文安全归类；428 还返回协议版本、所需前置条件与刷新提示。
- [x] 只有 `403 LOCAL_SESSION_TOKEN_INVALID` 允许官方 UI 刷新 token 并复用原 transaction ID 重试一次；其他 403、415、非法 JSON 和超限 body 均不进入 Q、不写 profile/runtime，也不自动重试。
- [x] settings epoch/revision 独立于 profile schema version/updatedAt；同一 profile incarnation 保留 epoch，内容改变时 profile revision 递增一次且实际改变字段 key revision 同步更新。
- [x] `settingsKeyRevisions` 只包含 13 个 canonical key；legacy alias 与 canonical key 共用同一 revision，保持 canonical key 优先规则；持久化模型出现其他未知 key 时 fail closed，不能按 legacy 静默忽略。
- [x] epoch 与两级 revision 持久化为 profile record 顶层字段，并由 profile summary、settings GET/POST 一致暴露；凭据导入/验证/标签/reset 保留 epoch 且不递增 revision。
- [x] no-op patch 不产生 profile settings commit、不递增 revision；若 runtime 已同步则不写文件，若 runtime legacy/degraded 则先修复派生 runtime，再返回 200/applied=false/synced。
- [x] stale revision 不提交 profile settings/revision；runtime 已同步时返回 synced 409，legacy/degraded runtime 可先修复到当前 profile，修复失败则返回 degraded/503 而非伪造 409。
- [x] stale epoch 返回 `409 PROFILE_SETTINGS_CONFLICT/reason=profile-recreated`，旧 epoch 的当前及 queued transactions 全部终止，不执行 safe-rebase。
- [x] 缺少或格式错误的并发前置条件时，该 settings route 对所有调用者返回 `428 PROFILE_SETTINGS_PRECONDITION_REQUIRED`，不存在绕过 CAS 的 legacy 路径。
- [x] canonical 但不存在的 profile 返回 `404 PROFILE_NOT_FOUND`/`commitState=not-applied`，不创建 profile/runtime，也不归类为 network-unknown。
- [x] 强制 `U=A→B`、`Q=B→A` 时，不同键 patch 最终同时存在，不发生旧完整快照覆盖。
- [x] 两个陈旧页面修改不同键时，通过 current/base/desired rebase 后两键均保留。
- [x] 两个页面修改同键且 current 同时不同于 base/desired 时，显示冲突，未经用户重新确认不覆盖。
- [x] 外部客户端将同键 `A→B→A` 后，旧事务通过 key revision 识别 ABA 并冲突，不能仅因 current==base 自动重试。
- [x] 当前值已经等于 desired 时，事务作为状态已满足收敛，不重复写入。
- [x] 多字段 patch 中任一字段冲突时不发送任何 residual patch；无冲突时已满足字段可移除，其余字段作为同一事务原子提交。
- [x] 普通 409 仅在全部未满足字段都可 safe-rebase 时自动重发，每个逻辑事务最多 3 次；超过上限进入 `conflict/contention`，不继续后台自旋。
- [x] 非 canonical route ID 返回 `400 INVALID_PROFILE_ID_CANONICAL_FORM`；canonical Q、profile path、runtime path 和 revision 使用同一键。
- [x] canonical 检查覆盖全部单 profile route、bulk IDs、desired/recovery key；历史 record.id 与 canonical 文件键不一致时迁移后才返回 UI。
- [x] 历史 runtime/desired-run alias 只有单一来源或多来源语义一致时原子迁移；语义不同时返回 `PROFILE_ID_CANONICAL_COLLISION` 并阻止 start/recovery，不自动选择或删除来源；存在 alias active task 时不迁移。
- [x] `PROFILE_ID_CANONICAL_COLLISION` 在 settings POST/GET、start/recovery 使用固定 409 schema；不返回任一候选 snapshot，客户端进入 blocked-canonical-collision 并暂停该 profile 全部发送，不按普通 CAS conflict 重试；`/api/profiles` 只退化碰撞 item，不隐藏健康 profile。
- [x] `PROFILE_SETTINGS_EPOCH_INVALID`/`PROFILE_SETTINGS_REVISION_INVALID` 使用固定 503 schema 且不返回 settings snapshot；客户端进入 blocked-settings-state-invalid，不自动重试 mutation/reconcile；`/api/profiles` 只退化对应 item，不隐藏健康 profile；start/recovery 同样阻止启动并记录 blocked reason。
- [x] canonical collision 或 settings state invalid 没有权威 snapshot 时，UI 只把既有 confirmed 标为 stale/read-only；首次加载则显示不可用，绝不套用默认 settings 冒充服务端状态。后续协议合法的 committed snapshot 才能解除阻断。

## 自动验收：一致性读取与 network-unknown

- [x] settings GET 经过 canonical Q read barrier；200 只返回 runtime synced 的 committed snapshot，修复失败返回显式 degraded/503，不把中间态假报为成功。
- [x] settings GET 对不存在 profile 返回 404 且不创建文件；`/api/profiles` 中单个 degraded item 不使其他健康 profile 消失，也不直接结束该账号 pending/unknown 事务。
- [x] settings mutation 404 或专用 GET 权威 404 把该 profile 标记为 `profile-missing`，终止当前事务并取消本地 queued transactions；重新导入同 ID 生成新 epoch且不自动重放旧意图，迟到旧请求只能得到 profile-recreated 409。普通 profiles refresh 缺项不能单独触发此终态。
- [x] `/api/profiles` 向官方 UI 提供 committed settings/epoch/profile/key revisions 与 runtime sync status；旧 revision 刷新不得覆盖新 confirmed 或 pending overlay。
- [x] import、legacy credential migration、validate 成功/失败和 reset 若返回完整 profile，其 settings/epoch/revisions 经过 canonical Q read barrier；否则响应明确不包含 settings/epoch/revisions。凭据/验证写入本身不被误扩成通用 settings Q 重构。
- [x] 明确未写入响应含 `commitState=not-applied`；runtime 发布失败且 conditional rollback 成功时返回 503/`PROFILE_SETTINGS_RUNTIME_PUBLISH_FAILED`/`commitState=rolled-back`，客户端只移除自身事务。
- [x] runtime publish 失败时在释放 Q/响应前唯一决定 rolled-back、profile-committed-runtime-degraded 或 unknown；响应后不存在仍会执行的后台 rollback。
- [x] `profile-committed-runtime-degraded` 只在 tentative snapshot 复读验证并完成权威晋升后返回；此后同 epoch 的 revision 不得向旧值回退，只允许向前修复 runtime。`commitState=unknown` 不携带 snapshot，也不伪装成确定结果。
- [x] 服务端已提交但客户端未收到响应时进入 network-unknown，不立即 rollback，不发送该 profile 后续事务。
- [x] unknown 对账后目标已满足时按状态收敛但不声称原请求已提交；value 与 key revision 均未变时才允许复用同一 transaction ID 做一次 CAS 安全重发。
- [x] unknown 对账触发的安全重发最多一次；该重发若再次 409，可在全部目标已满足时收敛，否则进入 conflict，不执行第二次 unknown replay。
- [x] unknown 安全重发自身再次丢结果且 synced GET 仍为安全发送基线时保持 `confirming/replay-result-unknown`，不归类为失败或 conflict，也不再自动发送；用户可继续对账，或在重新执行业务确认后用新 transaction ID 重新应用相同 desired。
- [x] `replay-result-unknown` 不提供暗示已取消服务端迟到请求的“采用当前值”；旧请求迟到时只允许提交相同 desired 或 CAS 失败，旧事务结果对当前状态为零影响。
- [x] unknown 对账发现 key revision 已变且目标未满足时进入 conflict；ABA 不得自动重发。
- [x] 对账 GET 失败或无法分类时保持 confirming/unknown，不显示确定成功或确定失败，也不发送 queued transaction。
- [x] 普通 profiles refresh 不能结束 unknown；对账结束后原请求迟到结果按已终止 transaction 规则忽略。
- [x] unknown/degraded 每个 profile 客户端同时最多一个专用 GET，服务端同时最多一个 committed-accessor/runtime-repair single-flight；客户端 timeout/abort 不清除服务端 single-flight，新 GET join 原 promise而不向 Q 追加 repair。
- [x] 每个逻辑事务自动 reconcile 最多 4 次：首次立即，后 3 次从前一次客户端 attempt settle 起分别等待 5 秒、15 秒、60 秒；现有 5 秒 refresh 只在 nextReconcileAt 到期时触发。达到上限后仅允许相邻开始时间至少间隔 30 秒的手动 GET，且不重置自动额度。
- [x] conflict 阻塞同 profile 后续网络发送；“采用当前值”移除冲突事务，“重新应用我的值”基于最新 committed snapshot 创建新 transaction ID，并重新执行原有付费/高风险业务确认。
- [x] 403 token retry 不造成重复提交；重试过程不绕过 revision 检查。
- [x] 本需求未新增设置保存 timeout。

## 自动验收：runtime、recovery 与旁路

- [x] runtime snapshot 包含与 profile 相同的 `_meta.settingsEpoch`/`_meta.settingsRevision`；历史 profile 首次 coordinated read 原子初始化 epoch，历史 runtime 元数据不全时在成功 settings POST/GET、start/recovery 前从 profile 重建。
- [x] 每个 settings POST 在应用 patch 前验证并修复 profile/runtime epoch/revision/content；前置修复失败返回 degraded/not-applied，profile settings 状态不变。
- [x] runtime 前置修复失败时事务保留为 `blocked-runtime-degraded` 并暂停队列；专用 GET 修复后重新执行 revision/key-revision 检查，不把 degraded 当作 explicit-failed。
- [x] settings POST 只有在目标 epoch/revision 的 runtime snapshot 发布成功后才返回成功。
- [x] runtime 发布失败后的 conditional rollback 恢复提交前 settings/profile revision/key revisions，不生成新 revision且保留凭据/验证元数据；只有 profile/runtime 均恢复同步才返回 rolled-back，否则返回 degraded。
- [x] tentative revision 在 runtime 发布成功或 committed-degraded 晋升前不可由 committed accessor 观察；崩溃遗留的同 epoch tentative revision 作为权威下一 revision补发 runtime，不回退或重复递增。
- [x] revision 与 key revision 同时缺失才按 R0；revision 缺失但 key 模型存在、key 容器非普通对象、profile revision 非法、key revision 大于 profile revision 或出现未知 key 均 fail closed。合法 revision 下整个 key 模型缺失，或 canonical key 缺失/不是非负安全整数时才保守修复为当前 revision；已知 legacy alias key 在同次修复中移除；epoch 初始化与 revision 修复一次原子落盘。
- [x] runtime 发布失败且无法证明 rollback 完成时返回 unknown/degraded 结果，不冒充明确失败。
- [x] recovery 在 Q 外取得的旧 profile 快照不得覆盖 Q 内更新后的 runtime；发布前必须重新读取 committed profile epoch/revision。
- [x] Q owner 只有 server composition root；manual start 的 already-coordinated 路径与 recovery 注入 callback 均不对同 profile 重入 Q，startup confirmation 不占用 Q。
- [x] worker 启动前 profile/runtime epoch 与 revision 均一致；崩溃窗口遗留的旧 runtime 可由权威 profile 向前重建。
- [x] desired-run 记录绑定 `settingsEpoch`；manual start 写入当前 epoch，recovery 遇到不同 epoch 时以 `profile-recreated` 阻止启动且不自动改绑。legacy 缺 epoch running record 以 `settings-epoch-confirmation-required` 阻止恢复，不因 profile/runtime 一致而自动绑定；用户 manual start 后才写入当前 epoch。
- [x] `/api/profiles/import` 显式拒绝 `body.settings`，官方 UI 和 legacy 凭据导入保持现有行为。
- [x] 不同账号 profile/runtime/desired-run/transaction/epoch/revision 隔离；一个账号阻塞不全局阻塞其他账号。
- [x] canonical alias 成功迁移后旧文件进入可恢复 backup 并有迁移记录，不直接删除；存在 active alias task 时不迁移。

## 浏览器验收

- [x] 同一页面快速修改三个不同设置，任一请求完成期间所有 pending 控件均保持最新用户值，最终刷新后全部保存。
- [x] 同一页面同一控件快速反转，最终显示最后一次成功意图，无旧响应回闪形成的新保存污染。
- [x] saving/queued 期间控件仍可接受后续合法用户意图并进入同 profile queue；不得用整账号或统一 disabled 阻止同键快速反转验收。
- [x] 两个标签页修改同账号不同设置，最终两个标签页刷新后同时显示两项修改。
- [x] 两个标签页修改同账号同一设置，陈旧页面得到明确冲突，不静默覆盖另一页面。
- [x] success 到达前另一页面已用更高 key revision 改写同键时，页面显示 committed-superseded，不显示普通保存成功。
- [x] 双标签页同键冲突使用至少三值字段构造不同 desired；两个页面选择相同 desired 时按 already-satisfied 收敛，不误报冲突。
- [x] 保存 pending 时触发手动刷新和周期刷新，控件不回退到旧服务端值。
- [x] 保存期间切换账号，旧账号完成/失败不清空新账号控件或状态；切回后旧账号 pending 状态仍正确。
- [x] `p1 pending → 切换 p2 并加载 status → p1 完成` 时，p1 结果不得取消或作废 p2 status load。
- [x] 模拟 network-unknown 时页面显示正在确认，确认完成前不显示确定成功/失败且不发送该账号后续事务。
- [x] 页面可见地展示 confirming、degraded 与 conflict，并提供重新确认、采用当前值和重新应用操作；切换账号后旧账号结果不在新账号语境弹出误导提示。
- [x] network-unknown/degraded 浏览器场景由隔离测试组合的 fault-injection transport 产生；生产 console 不包含可调用的故障注入 API。
- [x] 旧页面访问新 server 的 mutation 返回 428 并提示刷新；新页面访问旧 server 在 `/api/session` 协议检查时阻止设置写入，不进入无限 confirming。
- [x] 正式 rollout 先禁止新 settings mutation，停止并确认排空旧自动化/recovery，再切换协议 v2 server/UI；legacy active/running intent 不跨版本自动接续，用户 manual start 后才恢复。

## 回归与边界

- [x] 13 个现有账号设置入口全部迁移到统一事务链，没有保留绕过入口。
- [x] 任一业务 setting 的键名、默认值、校验、业务确认和自动化含义均未改变。
- [x] 已明确验收三项有意 API 兼容性变化：settings POST 强制 epoch/revision 前置条件、non-canonical route 拒绝、import body.settings 拒绝；同时接受 settings protocol version 2 的 fail-closed rollout，不把它们描述为向后兼容。
- [x] T2-T4 的新状态机、store/service 和 recovery callback 在 T5 前均未接入正式 composition，也未迁移 live profile；不存在“已写 epoch/revision、legacy settings route 仍可绕过递增”的可运行半协议状态。（仅接受阶段边界，不代表产品或发布验收。）
- [x] 现有 profile-store、server、runtime、process-manager、UI focused tests 继续通过。
- [x] `npm run check`、`npm test`、相关 `node --check` 与 `git diff --check` 通过。
- [x] 未修改 `docs/specs/2026-08-09-waterwheel-bucket-receive-toggle/`。
- [x] 未以源码正则、E1 helper 或一次性 E3 HTTP 复现冒充 E4/E5。
- [x] 未启动真实账号自动化、未调用任何游戏写接口。
- [x] T5 正式发布前已有独立验收证据证明单 runtimeDir 的 server 跨进程排他成立；账号重置已盘点全部 profileId runtime artifacts，并具备停服/锁检查、控制状态一致清理/失效及 status/log 明确保留策略。两个独立规格均已 Accepted；本项只解除前置门槛，不代表本规格 T1-T5 已实施。

## 明确不属于本需求验收

- 重复 server 进程的跨进程排他锁实现；它由独立需求完成，但属于本需求正式发布前置。
- `reset-system-accounts.ps1` 的 runtime artifact inventory、停服/锁检查、一致清理/失效及 status/log 策略实现；它由独立需求完成，但属于本需求正式发布前置。
- 数据库、通用 WAL 或任意崩溃瞬间的双文件物理原子事务。
- 从多个独立页面推导全局真实点击时间；本需求用 epoch/revision CAS 检测同键冲突。
