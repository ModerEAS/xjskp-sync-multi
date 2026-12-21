# progress — 自动拒绝失败后的跨轮冷却（task-126）

- 日期：2026-12-21
- 分支：main（未建分支、未建 worktree；未 git add / commit / push）
- 状态：实现与离线验证完成（最终门禁/目标/相关测试复跑通过）；实机未验证（任务禁止实机）

## 已完成

1. 只读侦察：确认原实现只在当前周期把失败 NPC 放进 `skippedCustomerNpcIds`（`work/customer-order-line.mjs`），下一周期集合重建导致同一 NPC 再次发 `gs.orderCustomer.rejectOrder`；订单保留、不写历史奖励是原设计意图，缺的是跨轮冷却。
2. TDD 先写失败测试：新增 `work/customer-order-reject-cooldown.test.mjs`，首次运行因缺少新模块失败（`ERR_MODULE_NOT_FOUND`）；同步核对既有失败拒绝用例，原断言 `historyPath` 不存在在新行为下变为 `true !== false`，更新为「不写历史最高奖励、仅记录冷却账本」后再实现。
3. 实现冷却纯函数模块、账本持久化读写、主流程接入过滤/记录/日志；未改自动拒绝成功策略与接口契约。
4. 经 lead 明确批准，在 `work/system/package-green.mjs` 的 `WORK_FILES` 仅添加 `customer-order-reject-cooldown.mjs` 一行（绿色包显式清单）。
5. 完成目标测试、相关回归与门禁复跑（结果见下）。

## 修改文件

- `work/customer-order-reject-cooldown.mjs`（新增，纯函数：10 分钟冷却常量、记录构造/规范化、到期边界判定、失败原因提取、动作过滤）
- `work/customer-order-reject-cooldown.test.mjs`（新增，3 条回归测试）
- `work/customer-order-flower-currency-history.mjs`（复用原文件锁/原子写，新增 `loadCustomerOrderRejectFailureCooldowns`、`recordCustomerOrderRejectFailure`；仅有冷却记录的账号状态仍按 `missing-account`，不改变历史最高奖励口径）
- `work/customer-order-line.mjs`（每轮读账本冷却、过滤冷却中的自动拒绝动作并输出跳过日志、失败分支写入冷却并输出字段、重评估队列同步过滤；成功路径不变）
- `work/customer-order-flower-currency-runtime.test.mjs`（更新既有失败拒绝用例断言）
- `work/system/package-green.mjs`（经 lead 批准，仅加清单一行）
- `docs/specs/2026-12-21-order-reject-cooldown/`（`plan.md`、`progress.md`、`acceptance.md`、`notes.md`）

## 运行命令与结果（离线，仅测试用假数据）

- `node --check work/customer-order-line.mjs; node --check work/customer-order-flower-currency-history.mjs; node --check work/customer-order-reject-cooldown.mjs`：通过。
- `node --test work/customer-order*.test.mjs work/order-actions.test.mjs`：91 通过 / 0 失败（含新增 3 条；既有成功拒绝用例保持通过）。
- `node --test work/inspect-garden-cycle.customer-order-*.test.mjs work/run-history.test.mjs work/automation-game-contract.test.mjs`：22 项中 18 通过 / 4 失败；4 条均为既有已知红（`customer-order-due` 2 条、`customer-order-generation` 2 条，见 `docs/specs/2026-12-09-project-slim-modules/known-red-baseline.md` 与 `source-assertion-audit.md`），非本次改动新增。
- `node --test work/system-check-script.test.mjs work/system-package-plan.test.mjs work/system-profile-t4-boundary.test.mjs`：最终复跑 12 项全部通过 / 0 失败（中途曾因并发未完成的 cultivation 导入短暂 11/12，并发方补齐后恢复）。
- `node tools/check-all.mjs`：最终复跑通过（语法检查 689 个文件；类型门禁 0 处 / 基线 0；中途曾因并发未完成的 privacy 文件短暂报错，并发方补齐后恢复）。
- 最终目标子集复跑：`node --test work/customer-order-reject-cooldown.test.mjs work/customer-order-flower-currency-runtime.test.mjs work/order-actions.test.mjs` → 25 通过 / 0 失败。

## 待办

- 实机验证未执行（任务明确禁止：不发实机请求、不操作账号、不碰主号、不重启现有服务）。
- 4 条 `inspect-garden-cycle.customer-order-*` 既有已知红与本次改动无关，未处理。