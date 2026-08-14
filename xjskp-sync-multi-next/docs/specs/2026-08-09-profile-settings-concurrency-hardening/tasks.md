# 账号设置并发事务与一致性加固任务拆分

Status: Frozen

> 本需求已于 2026-08-10 经用户确认冻结。允许从 T1 开始实施；每次只执行一个 Task，先取得失败证据，再做最小实现和独立复审。

## T1 固化竞态复现与证据边界

- 目标：把当前 E0/E3 证据转为可重复的 E4 回归，不修改生产行为。
- 预计文件：
  - `work/system-profile-settings-state.test.mjs`
  - `work/system-public-app.test.mjs` 或可执行的 UI 状态 harness（不能只增加源码正则）
  - `work/system-server.test.mjs`
  - 必要时在默认 `work/*.test.mjs` glob 之外新增独立 settings transaction red-test fixture
- 必测失败场景：
  1. A/B/C 不同键全部成功，A 响应覆盖 B pending 后 C 永久丢 B。
  2. A 明确失败、B 成功，B 完整快照重新持久化 A。
  3. 强制 `U=A→B`、`Q=B→A`，旧完整快照覆盖 B。
  4. 两个陈旧页面修改不同键，两个请求均成功但后者覆盖前者。
  5. 整份 rollback 清除后续 patch；profile 对象被替换后 rollback 无效。
  6. 同键 `false→true→false` 与 `1→2→3` 的本地前驱因果，以及外部 `A→B→A` 的 ABA。
  7. A 已终止、B 为当前 inflight 时，迟到或重复的 A success/failure/409 不得改写 B。
  8. `p1 pending → 切换 p2 并开始 status load → p1 success/failure` 时，p1 结果不得作废 p2 status generation。
  9. p1 与 p2 先后提交使用 pending 控件的设置时，p2 pending 不得覆盖 p1 的事务标记，切回 p1 后也不得失去 busy/queued 状态。
  10. runtime publish 失败且 rollback 失败/结果未知时，不得在响应 `profile-committed-runtime-degraded` 后又迟到 rollback 到旧 revision。
  11. reconcile GET 客户端 timeout 但服务端 repair 未结束时，后续 GET 必须 join single-flight；自动重试达到上限后 Q 中不能继续增长 repair 操作。
  12. profile 缺失后同 canonical ID 重新导入时，旧 epoch 的迟到 mutation 必须得到 `profile-recreated` 409，不能命中新账号 R0。
  13. 当前事务 success revision 低于 confirmed 且目标已被更高 key revision 改写时，终态必须是 `committed-superseded`，不能显示普通成功。
  14. 旧 UI→新 server 与新 UI→旧 server 均 fail closed：前者 428，后者在 mutation 前进入 `protocol-incompatible`。
  15. desired-run 属于旧 epoch 或缺少 epoch 时，recovery 必须阻止启动；legacy running record 只有用户 manual start 后才绑定当前 epoch，不得在 migration/recovery 中自动绑定。
- 验收：每个场景都断言其适用层面的真实结果；HTTP 场景至少断言请求体、响应状态及 profile/runtime 最终值，纯客户端场景至少断言 confirmed/effective/pending/提示状态。不能只用源码正则或 `Promise.all` 返回数组顺序冒充完成顺序。若目标断言在 T1 必然失败，使用显式独立命令运行并记录 expected non-zero，不把它加入默认 `npm test` 导致 T1-T4 长期红灯；对应场景实现后再迁入默认回归。

## T2 建立纯 per-profile 客户端事务状态机

- 目标：先以独立纯模块固化 confirmed/inflight/queued/reconcile 语义，不切换生产 `app.js` 或正式 HTTP 路径。
- 预计文件：
  - 新增未被生产 import graph 引用的 `work/system/public/profile-settings-transaction-state.js`
  - 新增默认绿色 `work/system-profile-settings-transaction-state.test.mjs`；legacy `work/system-profile-settings-state.test.mjs` 保持原样
- 实现要点：
  1. 每个 profile 独立维护 confirmed settings、settings epoch/revision、唯一 inflight、ordered queue 和 reconcile state。
  2. transaction 只记录 patch、intent/send epoch/基线、per-key revisions、已知本地前驱、transactionId、createdSequence、reconcile 计数/时间和状态，不保存完整 settings rollback 快照。
  3. effective settings 永远由 confirmed base 重放 inflight/queued patch 得到。
  4. 同一 profile 同时最多一个已发送事务；不同 profile 可并行。
  5. mutation/reconcile 结果匹配 `profileId + transactionId`；普通 refresh 只使用 profileId + epoch/revision 单调规则。
  6. success、409、settings GET 与 refresh 的 snapshot 先验证 epoch，再使用统一 revision 防倒退；跨 epoch 进入 profile-recreated，同 revision 内容不一致进入 degraded/confirming。
  7. 按 `spec.md` 的 transaction/profile/reconcile 三层模型明确实现 committed、committed-superseded、explicit-failed、confirming、blocked-runtime-degraded、profile-committed-runtime-degraded、blocked-canonical-collision、blocked-settings-state-invalid、protocol-incompatible、profile-recreated、profile-missing、conflict、satisfied 和 terminated 状态转移；具体终态保留 tombstone，network-unknown/replay-result-unknown 作为 confirming reason；无权威 snapshot 的 blocked 状态不得套用 defaults。
  8. 状态机接受可测试的 transaction ID generator：新意图不复用已终止 ID，token/CAS/unknown 协议重试复用原 ID，conflict/unknown 人工重新应用生成新 ID。
  9. 每个逻辑事务自动 reconcile 总计最多 4 次（立即、5 秒、15 秒、60 秒），手动重试 30 秒防抖且不重置自动额度。
  10. T2 只增加独立状态机 API/effect descriptor、页面级 used-ID registry、终态 tombstone 和本地 key-revision causal ledger；`app.js` 当前使用的 `beginProfileSettingsUpdate`/`rollbackProfileSettingsUpdate` 等 legacy 导出在 T5 前保持原行为，避免“未接线”名义下提前改变生产路径。
- 验收：纯状态机覆盖不同键、同键快速反转、A/B/C、ABA、失败、账号切换、refresh rebase、跨 epoch、旧 success/409/GET snapshot、committed-superseded、transaction ID 生成/复用、有界 reconcile、协议不兼容、损坏状态阻断、无 snapshot 不使用 defaults、冲突人工决策和迟到结果。T2 结束时生产 UI 仍保持原路径，默认 `npm test` 必须为绿；该检查点不是独立发布候选，完整协议只在 T5 形成发布边界。

## T3 建立 profile/runtime epoch/revision 与服务端事务内核

- 目标：完成可独立测试的持久化和协议服务能力，但暂不把正式 settings route 切换为强制 CAS。
- 预计文件：
  - `work/system/profile-store.mjs`
  - `work/system/runtime-settings-store.mjs`
  - `work/system/profile-operation-coordinator.mjs`
  - 必要时新增独立 `profile-settings-service.mjs`
  - 对应 profile/runtime/service 测试
- 实现要点：
  1. profile 记录增加持久化 UUID v4 `settingsEpoch`、`settingsRevision` 与固定 13 个 canonical key 的 `settingsKeyRevisions`；新建/同 ID 重建生成新 epoch，既有 profile 更新保留 epoch，legacy alias 映射到 canonical key，no-op 不提交 profile revision。
  2. runtime snapshot 写入 `_meta.settingsEpoch`/`_meta.settingsRevision`，增加 read/compare/reconcile 与每 canonical profile single-flight 能力；业务 settings 保持兼容扁平键。
  3. 实现 legacy epoch/revision 模型的一次原子迁移、严格 revision schema、R0 兼容读取、tentative commit、runtime publish、conditional rollback、committed-degraded 晋升点、profile-authoritative crash recovery 和 committed accessor；响应后不得残留后台 rollback，未知 key revision 字段必须 fail closed。
  4. 实现 partial patch、epoch/revision 强 If-Match、transaction ID、三向 rebase 所需的服务端结果，以及固定 200/400/404/409/428/503 response body builder；明确 revision/epoch invalid 与 canonical collision schema。
  5. 凭据/验证元数据更新保持 revision 不变；conditional rollback 保留并发发生的非 settings 元数据。
  6. profile revision 损坏时 fail closed；缺失 key revision 只允许按 Spec 保守修复，不能静默按 R0 处理。
  7. 所有 epoch/revision 初始化、修复和新写方法在 T3 仅能由独立 service 测试显式调用；现有正式 `importProfile/getProfile/updateProfileSettings` 组合路径在 T5 前不得触发 live profile 迁移或产生“有 revision 但后续 legacy 写不递增”的半协议记录。
- 验收：纯 store/service 测试覆盖 epoch 初始化/保留/重建、no-op、多字段原子性、ABA 所需 key revisions、legacy runtime、publish failure、rollback/晋升/degraded 唯一终态、single-flight、同 revision 内容不一致、部分 revision 模型损坏、transaction ID 格式校验/原样回显和 response schema。服务端不保存 transaction ID 幂等记录，因此不得在 T3 伪造“不复用”检查。T3 只能增加尚未接入 composition 的新方法/模块，不得让现有正式 route 提前依赖或触发新协议迁移；默认测试为绿，该检查点不是独立发布候选。

## T4 建立 coordinated start/recovery 与 canonical 历史迁移能力

- 目标：准备 settings、manual start 和 recovery 共用的 canonical Q 组合能力，不提前启用严格 settings POST。
- 预计文件：
  - `work/system/process-manager.mjs`
  - `work/system/automation-recovery.mjs`
  - `work/system/profile-operation-coordinator.mjs`
  - `work/system/runtime-settings-store.mjs`
  - 对应 process/recovery/runtime 测试
- 实现要点：
  1. runner 提供明确的 already-coordinated start 路径和 server 注入的 recovery coordination callback；runner 不得对同 profile 重入 Q。
  2. start/recovery 的协调阶段固定为锁内重读 committed profile → desired-run epoch 校验/写入 → runtime epoch/revision reconcile → 启动名额登记；manual start 把 desired intent 绑定当前 epoch，epoch 不同或缺失的 recovery intent 先阻止启动且不修 runtime，startup confirmation 在 Q 外等待并以 epoch/state 条件更新结果。
  3. canonicalize coordinator、runtime settings 和 desired-run keys；未来 route/bulk 输入使用同一 predicate。
  4. 对历史 runtime/desired alias 按 Spec 的语义比较规则先做两域 strict raw inventory 与联合 preflight，再执行可恢复迁移；多来源语义不同、owner mismatch 或损坏时返回 collision 并让两域都不迁移，alias active 使用独立 active 阻断。成功迁移后把旧 alias 移入可恢复 backup 并写无业务内容的 migration record；Windows case-only alias 使用 staging + verified backup + journal + atomic promote 特例，所有中途失败可幂等重跑。legacy desired-run 缺少 epoch 时保持缺失并阻止 recovery，只有 manual start 才写入当前 epoch；之后的新记录不得缺失 epoch。
- 验收：旧 recovery snapshot 不覆盖新 settings，worker 启动前 profile/runtime epoch/revision 一致且 desired-run epoch 与 profile 一致；旧 epoch 或缺 epoch desired-run 均不自动启动，manual start 才绑定当前 epoch；Q 无非重入死锁；startup confirmation 不长期占 Q；覆盖 `main/MAIN`、`a-b/a--b`、历史单来源迁移、语义相同多来源、语义冲突、backup 记录和 alias active task。T4 新 callback/路径在未注入时保持当前 runner 行为，正式 server composition 到 T5 才切换，默认测试为绿；该检查点不是独立发布候选。

## T5 原子切换正式 settings 协议与 UI

- 目标：在同一个 Task 中让 server composition、官方 UI、consistent GET 和全部 profile summary 响应切换到完整事务协议，不留下可部署的半协议状态。
- 预计文件：
  - `work/system/server.mjs`
  - `work/system/public/app.js`
  - `work/system/public/profile-settings-state.js`
  - 必要的 UI view/index/style 文件
  - 对应 server/app/UI 测试
- 实现要点：
  1. `/api/session` 和 settings snapshot 在 response 顶层暴露 `settingsProtocolVersion:2`；官方 UI 在版本/必填 schema 不匹配时进入 protocol-incompatible。settings POST 正式只接受 partial patch，并强制 canonical ID、epoch/revision If-Match 和 transaction ID；移除旧完整快照写入路径，428 返回版本与刷新提示。
  2. 按 Spec 固定顺序处理 guard、canonical、precondition、patch validation、Q/runtime reconcile、CAS 和 commit，并完整序列化 200/400/403/404/409/413/415/428/503 契约；只有 session token 失效允许复用原事务重试一次。
  3. settings GET 与 `/api/profiles` 使用 committed accessor；invalid/collision item 只退化自身且不返回 settings snapshot。import、legacy credential migration、validate、reset 返回完整 profile 时通过 Q read barrier 重新取得 committed summary。
  4. 官方 UI 接入 T2 状态机，统一 13 个入口；只发送 patch，所有 snapshot 先执行 epoch 再执行 revision 单调检查，pending/busy 状态按 profile + transaction 派生；旧 success 被更高 revision 改写时显示 committed-superseded。
  5. unknown/degraded 立即发起专用 GET；客户端 10 秒等待 timeout 不取消服务端 repair，服务端同 profile 请求必须 join single-flight。每事务自动 GET 总计最多 4 次，后 3 次从前一次 attempt settle 起按 5/15/60 秒退避；相邻手动 attempt 至少间隔 30 秒且不重置额度。mutation 或专用 GET 的权威 404 终止旧 epoch 事务；同 ID 重建使用新 epoch，迟到请求只能得到 profile-recreated 409。
  6. 普通 409 的 safe-rebase 每个逻辑事务最多 3 次；unknown 对账后的安全重发最多 1 次，重发若再次 409 且仍未满足则进入 conflict，禁止后台无限自旋。安全重发自身再次丢结果且 GET 仍为基线时进入 `confirming/replay-result-unknown`，不臆断失败。
  7. conflict 阻塞同 profile 后续发送，并提供“采用当前值”和“重新应用我的值”；后者创建新 transaction ID 并重新执行原业务确认。`replay-result-unknown` 只允许继续对账或用新 ID 重新应用相同 desired，不提供暗示已取消迟到请求的“采用当前值”。
  8. `/api/profiles/import` 显式拒绝 own `body.settings`；所有相关 route/bulk 输入启用 canonical predicate。
  9. 准备可验证的 quiescent cutover：禁止新 settings mutation，确认旧自动化/recovery 已排空后才切换 server/UI；新 server 不自动恢复 legacy 缺 epoch intent。
- 验收：正式 UI 与 server 在同一 Task 一起切换；不存在必须靠旧无 CAS route 才能工作的中间版本。覆盖新旧 UI/server fail-closed、Q 反转、多页面不同键、安全同键冲突、CAS/reconcile 重试上限、epoch 重建、旧响应防倒退与 superseded、unknown/degraded 恢复、`replay-result-unknown` 退出、对账超时/single-flight/profile-missing、committed accessor 旁路和 import 拒绝。

## T6 真实页面验收与最小视觉收口

- 目标：在 T5 已完成 13 个入口功能切换的基础上完成真实页面并发验收；只修复验收发现的最小 UI/可访问性问题，不再改变事务协议。
- 预计文件：
  - `work/system/public/app.js`
  - `work/system/public/queue-dashboard-view.js`
  - 必要的最小状态样式
  - UI 测试
- 验收要点：
  1. 控件实际展示 saved/saving/queued/confirming/degraded/conflict/failed 或等价无歧义状态，并可操作重新确认、采用当前值和重新应用。
  2. saving/queued 控件仍能接受后续合法意图；切换账号保留各账号事务，旧账号响应不清空、阻断或误提示当前账号。
  3. 两个标签页不同键最终合并；同键 stale revision 显示冲突并按用户确认处理。冲突用至少三值字段构造（如 guard multiplier `1→2` 与 `1→3`），避免两个页面选择相同布尔 desired 被正确判定为 already-satisfied。
  4. 使用仅存在于隔离测试组合中的 deferred/fault-injection transport 控制响应延迟、连接失败和 runtime publish failure；不得向生产 console 暴露故障注入 API。
  5. 不改变任一业务设置文案、默认值、业务确认和运行语义。
- 执行边界：经用户另行授权后，以用户可见的隔离临时测试服务执行真实浏览器或浏览器自动化，覆盖双标签页不同键、同键冲突、刷新 pending、切账号和 network-unknown/degraded 提示；静态 DOM 测试不能替代，不接入真实账号或游戏写接口。

## T7 回归、文档与边界确认

- 目标：完成全量离线回归并收口文档，不扩大到独立风险。
- 计划更新：本需求目录的 `acceptance.md`、`progress.md`、`notes.md`。
- 验收：
  - 全部 focused tests 通过。
  - `npm run check`、`npm test`、相关 `node --check`、`git diff --check` 通过。
  - 记录自动验收、浏览器验收和未执行项，不用 E3 冒充 E4/E5。
  - 不修改水车需求目录，不启动真实账号自动化，不调用游戏写接口。
  - duplicate server lock 与账号重置脚本风险继续保持独立，不在收尾阶段顺手实现。
  - T5 正式发布前验证 quiescent cutover 证据，以及 `server-singleton-lock` 与 `account-reset-runtime-cleanup` 两个独立需求已完成；后者必须基于完整 profileId runtime artifact inventory，不得只清理三个已知目录。任一项未完成时只记录隔离验收结果，不允许发布当前协议。
