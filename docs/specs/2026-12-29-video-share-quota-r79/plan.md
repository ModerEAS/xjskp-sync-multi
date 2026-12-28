已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

# shareId=10 成功后超额请求：最小修复计划

- 状态：已实施，离线目标与门禁绿；未实机、未提交，待Lead审核；批准依据：用户已授权最小修复，Lead 的共享任务 `task-250` rev26（tree=`tree-4d8edd577e4b1db5`，tasks=`share10-quota-fix-r79`）。
- 范围：只修同进程、已确认成功应答的用量记录与额度门。**不修**跨重启丢失、不改持久终态、不实机、不发请求、不改运行中worker/设置/状态。
- 诊断依据：`findings.md`（提交4646aa8）。本轮不重读活日志写状态，不触碰运行时。

## 1. 目标与验收判据

1. `gs.usr.share` 某个 shareId 的调用若得到服务端成功回包且有响应值，同进程按“本地日+shareId”累计已确认成功应答数。
2. 下一次额度门把 `max(同步包读到的今日用量, 本进程今日已确认成功数)` 用作已用次数。同步包无 `shareTot`、脏、或仍是跨日旧值时，只要有确认数仍可按配置上限停发。确认数为0时保留原 fail-open 行为与 unknown 日志。
3. A（`claimConfiguredVideoShares`）与 A+（`waterwheel-bucket-line` 的领桶前分享领奖）共用同一状态和计数；任一入口确认成功后，另一入口/下一轮都能看到。
4. 失败/未知应答不增加确认数；`ok:true` 外层“已尝试”语义不变，不声称收益到账。只有 `claimShareReward` 的 `ok===true && result.value` 才算已确认成功应答，不按金额/余额推断到账。
5. 保留：code12 → `claimed`、当天冷却；错误终态持久账本语义不变；成功不写持久账本；最小间隔缓存不变。
6. 只同进程内存：重启新状态计数为0，本补丁不宣称防跨重启；不新增持久文件、不迁移账本。

## 2. 根因证据（静态+已记录日志）

- active `c_share[10]`：`limitType=1, limit=2, hasVideo=1, award=[[1006,500]]`；`c_item[1006]=珍珠`。
- findings 记录的 L0：c1/c2 `videoShareClaim ok:true`；c4 error code12；`videoShareTerminalLedger reason=ok` 是拒绝终态`record/persisted`，不是收益。
- `work/video-share-line.mjs` 成功只收集 `claim.result.value` 为 `values`；调用方仅合并 `videoDouble`，不回写 `shareTot.recvCnt` 也不记确认用量。额度门只读轮初 `syncValue`，所以跨本地日后旧日记录归零后继续放行到服务端拒绝。
- 旧失败冷却仍在，故仅多一次超限请求后停；修复目标是不把这次可预见的拒绝发出去。

## 3. 最小接口与改动文件（实施前设计）

| 文件 | 改动 |
| --- | --- |
| `work/automation-state.mjs` | `createAutomationState` 新增内存 `Map`：`videoShareConfirmedUsage`；JSDoc说明 key=`本地零点毫秒:shareId`、value=确认成功应答数，仅同进程，A/A+共用。 |
| `work/share-quota.mjs` | 新增纯读写小函数：读当前日确认数（无/坏值按0）、成功确认后加一（只做内存Map计数）。`isShareQuotaExhausted` 新增可选 `confirmedUsage`；结果保留原字段并增加 `confirmedUsedCount`，当确认数>0且大于/补足同步用量时覆盖 `usedCount/usedSource='confirmed-success'`，其余原逻辑不动。`buildShareQuotaPlan` 透传 Map 到额度计算/日志。 |
| `work/video-share-line.mjs` | 先在 `state` 新增 Map 的存在性/类型校验不放宽漏传；每个 `claim.ok && claim.result.value` 成功应答后`recordConfirmedShareUsage(state.videoShareConfirmedUsage, shareId, clock())`，同一调用多个成功变体按每个成功应答累计。A路径 `buildShareQuotaPlan` 传 `state.videoShareConfirmedUsage`。 |
| `work/automation-config-cache.mjs` | `checkVideoShareQuota(shareId,syncValue,nowMs,confirmedUsage)` 增加可选第4参数原样传 `isShareQuotaExhausted`；旧调用3参数不变。 |
| `work/waterwheel-bucket-line.mjs` | A+的 `checkVideoShareQuota` 第4参传 `state.videoShareConfirmedUsage`；不改skip/recv先后和失败继续原链。 |
| `work/video-share-confirmed-quota.test.mjs`（新增目标测试） | 先红后绿：连续成功达limit后下轮0请求；同步缺失/脏仍用确认计数；跨本地日归零；失败未知不加；A/A+双向共享；code12冷却兜底、成功不写持久账本保留。 |
| `docs/specs/2026-12-29-video-share-quota-r79/plan.md`、`progress.md` | 计划与实测记录；不改 findings。 |

- 不新增生产模块，无 `merge-pkg` 包清单变动；不触及状态文档、设置读取/默认、持久账本实现、其他奖励线。
- 不改现有产品测试文件；新增独立测试文件以保持原断言原样。

## 4. 不变行为及边界

- 轮初未知/脏同步且无确认成功数：仍fail-open放行并打 `videoShareQuotaUnknown`，不突然变严格。
- 服务端拒绝（含code12）不增加确认数；已存在的当天冷却与`claimed`终态继续作为兜底。成功不写终态；终态仍只由失败分类触发。
- 同步用量已经是2且确认数1时仍用2；同步旧日清零且确认数1时用1；确认数只增不减到本进程本地日变化，跨日新key从0开始。
- 确认数是“服务端接受的成功应答”计数，不解析余额、不验证实际物品到账；不输出/合并 `$usrTot`、`taskTot` 等响应内容。

## 5. 验证与预算

- 本轮离线单元/门禁，无实机请求：先仅新增目标测试，预期旧实现失败；实现后跑目标测试、相邻现有测试（video-reward、video-share-cooldown、video-share-claim-cache、waterwheel 相关）、typecheck致命数0、node --check相关文件、check-all/缺失模块检查（若脚本存在），报告真实数字。
- 本轮不动运行中worker，不热加载，不修改设置或状态；运行中的进程在重启前不包含本修复。
- 后续若另行授权受控实机：部署/重启后的新进程，从本地日0起只开share10；预算最多2条真实 `gs.usr.share(shareId=10)` 成功请求/本地日，预期第3轮起0请求且 `videoShareQuotaExhausted`/`usedSource=confirmed-success` 可见；不加发第3条去验证拒绝。余额仅作为到账观察，不以`ok`推断。若需验证A+的share9另立预算，不用本预算。本轮实机预算=0。

## 6. 回滚

- 纯内存计数+新增可选字段，无数据迁移/无持久状态格式变化。若目标或相邻回归失败，逆序撤销5个业务模块改动并删除新测试/计划进展，即可恢复原行为；不回滚他人/已提交findings。
