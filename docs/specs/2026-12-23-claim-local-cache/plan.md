# 领奖本地缓存与防重复：方案与现状审计（2026-12-23）

状态：已实施（lead 任务 task-133，TDD 小步改动；未实机）。

## 1. 目标与口径

- 服务端账本/同步仍是第一依据；本地缓存只解决请求前 pending、成功回包/同步未反映时的已领防重、失败冷却跨重启，以及避免重复拉取面板。
- 订单里程碑按服务端日重置：日键必须来自服务端重置字段，不能用本地日期拍脑袋；跨日忽略旧日缓存。
- 缓存损坏或关键缺失时 fail-closed（不发请求）。
- 不新增账号设置键，不改每日档位、奖励表与既有开关默认值。不实机、不发请求、不操作账号/设置/日志、不重启 43722。

## 2. 现状审计（代码依据，未实机）

### 2.1 新花成熟领取（gs.cultivate.recv）
- 已有持久状态 `runtime/system/cultivation-recv-rewards/<profileId>.json`（默认路径由 PROFILE_SETTINGS_PATH + PROFILE_ID 推导，可用 CULTIVATION_RECV_STATE_PATH 覆盖）。
- 字段包含 `pending` / `attempts` / `cooldownUntil` / `updatedAt`；请求前原子写 pending，回包后转 attempts 并清 pending；崩溃遗留 pending 时转未知结果并冷却，永不重发；同一朵花只要尝试过（无论成败）永不再发。
- 单轮最多 1 次，失败/未知冷却 30 分钟，结构完整。
- 审计发现缺口：`corrupted=true` 时原实现只告警，随后按空状态继续判定，存在损坏后重发风险。本次小修：损坏即 skip（reason=`state-invalid`）零请求；文件不存在仍视为首次运行的空账本（正常首次领取，不阻断新号）。

### 2.2 培育成功分享（c_share[7]）
- 已有持久状态 `runtime/system/cultivation-share-rewards/<profileId>.json`（可用 CULTIVATION_SHARE_STATE_PATH 覆盖）。
- 字段包含 `pending` / `attempts` / `cooldownUntil`；两阶段落盘、pending 恢复不重发、每花一次、失败冷却 30 分钟、本地每日 3 次上限；账本未知/未培育/已分享 fail-closed。
- 审计发现缺口同 2.1：损坏状态原按空状态继续；本次小修 `corrupted=true` → skip（reason=`state-invalid`）零请求。文件缺失仍为首次运行空账本。

### 2.3 居民订单里程碑（本次重点）
- 改前只有内存冷却表 `automationState.orderMilestoneFailureUntil`（重启即丢）；成功领取只在本轮 `locallyClaimedTargets` 里临时投影，不落盘；没有请求前 pending。
- 防重完全依赖服务端同步 `orderFlowerTot.orderFlower.recvIds` 与 `cntMap[105/109/116]`。当回包/同步还没带出 `recvIds` 时，重启后会再次判定 claimable 并重复发 `gs.orderFlower.recvOrderRwd`；进程崩溃在请求后也会重发；失败冷却重启丢失。
- 服务端计数记录带 `rTime`（该日计数重置时间），既有 `getOfficialOrderBoardCountInfo` 用它判断是否今日；订单里程碑日键据此推导，不用本地当前日期。

## 3. 订单里程碑最小改动方案

- 新增独立账本文件：`runtime/system/order-milestone-rewards/<profileId>.json`（默认由 PROFILE_SETTINGS_PATH 推导，可用 `ORDER_MILESTONE_STATE_PATH` 或调用参数 `statePath` 覆盖；未配置路径时仅保留既有内存行为，兼容单测）。
- 账本结构：`version`、`profileId`、`dayKey`、`blocked`、`tiers[target]={status:pending|claimed|failed, at, cooldownUntil, error}`、`updatedAt`。
- 服务端日键 `dayKey`：从 `cntMap[105/109/116]` 中 `rTime` 与当前 nowMs 同一本地日的记录取日历日（YYYY-MM-DD）。拿不到返回 null，不用旧账本拦截今天。
- 日切换：`dayKey` 与服务端不同 → 清空旧档位与隔离标记并落盘；因此昨天已领不会挡今天新配额，服务端明确 claimable 时旧日缓存被忽略。
- pending：`nextAction` 选中档位后、发请求前同步写入 pending；写盘失败则不发请求。重启后 pending 保留在原档位：不给该档位发请求；服务端 `recvIds` 后续确认它已领则转 claimed。
- 成功：回包成功即记 claimed 并落盘；即使同步暂未带出 `recvIds`，本轮与后续重启都不会重发。服务端 `recvIds` 已列出的档位直接记 claimed、零请求。
- 失败：记 failed + `cooldownUntil = nowMs + ORDER_MILESTONE_FAILURE_COOLDOWN_MS`（沿用默认 10 分钟）并落盘；冷却跨轮/重启生效，到期后可重试。
- 损坏/缺失 fail-closed：配置了账本路径时，文件缺失或内容损坏（含 JSON 解析失败/结构非法）会写入当天 `blocked=true, dayKey=服务端日键` 并立即返回，不发 enter、不发领取请求；同日重启继续拦截，直到服务端日键换日自动解除。
- 抑制重复拉取：本地账本挡住全部可领档位时，状态视图把这些档位的 claimable 压为 false，从而不发 `gs.orderFlower.enter`；服务端账本仍保持原字段，不把冷却/失败伪装成已领。
- 服务端优先规则：`recvIds` 已领优先于本地记录；同日本地 claimed/pending/失败冷却用于服务端消息尚未反映的窗口；跨日或日键不一致时本地旧缓存一律忽略。

## 4. 改动文件（均在允许范围）

- 新增 `work/order-milestone-ledger.mjs`、`work/order-milestone-ledger.test.mjs`
- 修改 `work/order-milestone.mjs`、`work/order-milestone-line.mjs`
- 小修 `work/cultivation-recv-reward.mjs`、`work/cultivation-share-reward.mjs` 及对应测试（仅损坏 fail-closed）
- 修改 `work/system/package-green.mjs`（WORK_FILES + runtime 保留目录）、`work/system-package-plan.test.mjs`（打包保留断言）
- 新增本目录 docs

## 5. 请求预算与风险

- 本任务实机请求预算：0（不实机、不发请求）。
- 主要风险：账本缺失/损坏时当天里程碑领取会跳过（fail-closed 有意取舍）；未实机验证打包后目录保留与实际重启链路。
