# 阶段三进度（2026-12-16）

## 2026-12-16 · Batch 0：文档立项

- 新建 `docs/specs/2026-12-16-architecture-decoupling/{spec,tasks,acceptance,notes,progress}.md`。
- `AGENTS.md` §18.12b：阶段三立项、指向本 spec；补 RQ-0/1/2 已完成、RQ-3 并入本 spec Batch 1。
- 提交：`508a58e docs(arch): 阶段三解耦立项：统一动作执行器 + 收尾链 + 步骤表（含工具评估）`。

## 2026-12-16 · Batch 1：RQ-3 请求队列收尾

- 改 `work/request-queue.mjs`：新增 `resolveRequestQueuePolicy(env)`（环境变量 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` / `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE`，默认 0）。
- 改 `work/inspect-garden-dryrun.mjs`：`main()` 建队列读策略（默认 0 不改行为）；循环每轮 `cycle++` 后 `getActiveRequestQueue()?.beginCycle()`。
- 改 `work/status-document-store.mjs`：状态 JSON 增 `requestQueue`（快照字段 + `cycleIfacesCount`；未激活队列时为 null）。
- 改测试：`request-queue.test.mjs`（策略默认/解析、beginCycle 只清本轮）、`request-queue-activation.test.mjs`（每轮重置、接线）、`status-document-state.test.mjs`（状态 JSON 字段）。
- 待补：目标测试 / 类型门禁 / check-all / 全量回归结果。
### Batch 1 结果（2026-12-16 21:45）

- 目标测试：`node --test work/request-queue.test.mjs work/request-queue-activation.test.mjs work/status-document-state.test.mjs` → 24 / 24 绿（新增 5 条）。
- 类型门禁：`node tools/typecheck.mjs` → 致命 0 处 / 基线 0。
- 完整门禁：`node tools/check-all.mjs` → 通过。
- 全量回归：`node runtime/tmp/p2-full-regression.mjs` → 285 文件 / 2328 tests / pass 2299 / fail 29；29 条红名与既有基线逐条相同（18 条 runGardenCycle + 9 条未覆盖集 + 2 条 system-experience-guard-view），无新增红。
- 注：全量输出里 2 条 `system-experience-guard-view` 的失败细节受另一路未提交 UI 改动影响（多出 `settlementUncertain` 字段），但这两条本来就是既有红，仍计 29。
- 用户 2026-12-16 追加要求「代码即文档、可读性拉满」，已写入 `notes.md` §6，并回头给新代码补了说明注释。
