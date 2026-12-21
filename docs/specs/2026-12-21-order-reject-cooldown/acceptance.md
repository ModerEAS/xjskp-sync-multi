# acceptance — 自动拒绝失败后的跨轮冷却（task-126）

- 日期：2026-12-21
- 口径：离线自动验收已执行；实机验收明确未执行（任务禁止实机）。

## 自动验收（已通过）

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| 首轮自动拒绝失败 → 同轮不重复请求 → 冷却内下一轮零请求 → 到期后可重新尝试并成功 | 通过 | `work/customer-order-reject-cooldown.test.mjs` 用例 1（`rejectOrder` 请求数 1 → 0 → 1，到期成功移除订单） |
| 成功拒绝保持原行为 | 通过 | 既有成功拒绝用例全部通过；成功路径不写冷却账本（`work/customer-order-flower-currency-runtime.test.mjs` 成功拒绝用例仍断言不创建账本） |
| 失败不写历史奖励/不改历史口径 | 通过 | 失败用例读取账本后 `historicalMaxReward=null`、`recordStatus=missing-account`；后续写入奖励时冷却记录保留 |
| 不同 NPC 互不影响 | 通过 | 用例 2：同轮一个 NPC 失败进入冷却、同轮另一 NPC 仍成功拒绝；下一轮只跳过冷却中的 NPC |
| 不同账号互不影响 | 通过 | 用例 2：同一账本路径下账号 A 冷却中的 NPC 在账号 B 仍可正常拒绝 |
| 进程重启后冷却仍生效（账本重载恢复） | 通过 | 用例 3：重新 `loadCustomerOrderFlowerCurrencyHistory` 读取账本与冷却表，记录字段完整，冷却判定仍生效、到期边界失效 |
| 失败原因/失败时间/下次可重试可观测 | 通过 | 账本字段 `failureReason`、`failureMessage`、`failedAtMs`、`retryAfterMs`、`cooldownMs`；日志 `customerOrderRejectFailed` 增加对应字段，跳过时输出 `customerOrderRejectCooldownSkip`（含 `remainingMs`、`orderRetained`）；失败记录对象带 `customerOrderRejectCooldownPersisted` 等字段 |
| 默认行为影响最小：仅失败后冷却 10 分钟；不集成新设置键、不改接口参数/契约、不永久封死 | 通过 | 常量硬编码在纯函数模块；`automation-game-contract.test.mjs` 通过；到期即恢复 |
| 先写失败测试再实现 | 已执行 | 新增测试首次运行因缺少新模块失败；既有失败拒绝用例先红（`true !== false`），更新断言后转绿 |
| 绿色包清单登记 | 通过 | 经 lead 批准在 `WORK_FILES` 加一行；最终复跑 `work/system-check-script.test.mjs`、`work/system-package-plan.test.mjs`、`work/system-profile-t4-boundary.test.mjs` 共 12 项全部通过（中途并发 cultivation 未闭合导致的短暂失败已由并发方补齐恢复） |

## 已运行命令（最终复跑）

- `node --test work/customer-order*.test.mjs work/order-actions.test.mjs` → 91 通过 / 0 失败。
- 新增目标文件已含在上面的 91 项中：`work/customer-order-reject-cooldown.test.mjs` 3 条全部通过。
- `node --test work/inspect-garden-cycle.customer-order-*.test.mjs work/run-history.test.mjs work/automation-game-contract.test.mjs` → 22 项：18 通过 / 4 既有已知红。
- `node --test work/customer-order-reject-cooldown.test.mjs work/customer-order-flower-currency-runtime.test.mjs work/order-actions.test.mjs` → 25 通过 / 0 失败（最终目标子集复跑）。
- `node --test work/system-check-script.test.mjs work/system-package-plan.test.mjs work/system-profile-t4-boundary.test.mjs` → 12 通过 / 0 失败。
- `node tools/check-all.mjs` → 通过：语法检查 689 个文件；类型门禁 0 处 / 基线 0（中途因并发未完成的 privacy 文件短暂报错，并发方补齐后恢复）。

## 未验证 / 人工验收

- **实机验收未执行**：按任务约束未发实机请求、未操作账号、未碰主号、未重启现有服务。
- 后续允许实机时建议验收：在生产日志出现自动拒绝失败后，同一账号同一 NPC 在 10 分钟内不再发 `gs.orderCustomer.rejectOrder`，账本与日志能看到失败原因/失败时间/下次可重试时间；冷却到期后恢复尝试；成功拒绝路径与原先一致。

## 既有红（不属本次改动，未擅自处理）

- `customer-order-due` 2 条、`customer-order-generation` 2 条：见 `docs/specs/2026-12-09-project-slim-modules/known-red-baseline.md`。
- 说明：验收过程中曾出现的并发未完成项（cultivation 打包清单、privacy 模块）已在最终复跑前由并发方补齐；最终 `check-all` 与打包相关测试均已通过。