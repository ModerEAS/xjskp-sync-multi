# 进度（发请求收拢队列）

> 方案：`spec.md`。执行时机（阶段一 + 阶段二完成）已满足，2026-12-15 起分批做。

## 2026-12-15 · RQ-0：队列模块 + 单测（只建模块，未接调用点）

- 新增 `work/request-queue.mjs`（纯逻辑、可单测、运行期零依赖）：
  - **串行**：同时递多张单子也一次只发一个；
  - **最小间隔**：`minIntervalMs`，默认 **0**（按 spec §8 建议，不改变现有行为）；
  - **单轮预算**：`maxRequestsPerCycle`，默认 **0**（不限但记账），超了抛 `REQUEST_QUEUE_BUDGET_EXCEEDED` 并记日志；
  - **停机**：`isStopped()` 为真时排队中的请求不再发出（抛 `REQUEST_QUEUE_STOPPED`），在途的照常完成；
  - **重入**：用 `AsyncLocalStorage` 区分「send 回调栈内」与「外部调用」——
    第一版用「是否有任务在途」判断，实测会把「在途期间的外部新调用」误判成重入（停机用例当场抓到）；
  - **记账**：`snapshot()` 给出本轮/累计发送数与最近 20 条记录（供状态页显示）。
- 新增 `work/request-queue.test.mjs` **8 条**：默认值 / 串行峰值 / 间隔 / 预算 / 停机 / 重入 / 错误传播 / 记账。
- 验收：8/8 绿；类型门禁 0 致命；全量读数与 RQ-0 前一致（只多这 8 条用例）。
- **未改任何调用点**（spec §6 的 RQ-0 要求）。

## 下一步

 ## 2026-12-15 · RQ-1：`requestSync` 中心化接入队列（调用点零改动）

- **实际分布已变**：拆分后主文件 **0 处** `requestSync`（spec 12-09 统计的「主文件 10 处」已随拆分搬走），
  当前 **31 文件 / 62 处**调用点在业务模块里。
- 因此不做「逐处替换调用点」，改成**中心化**（spec §3 说的「调用方写法几乎不变」）：
  1. `work/request-queue.mjs` 增加 `runWithRequestQueue(queue, fn)` / `getActiveRequestQueue()`（`AsyncLocalStorage`）；
  2. `work/game-protocol-gateway.mjs`：原实现改名 `requestSyncNow`；`requestSync` 先查激活队列，
     有则 `queue.send(iface, arg, { ws, gsToken, errorPrefix, options })`；
  3. 主文件 `main()` 建一条队列并用 `runWithRequestQueue(...)` 包住 `mainInternal`。
- 效果：**62 处调用点一行不改**，全部自动过队列；未激活上下文（单元测试、一次性命令）行为与接入前完全一致。
- 新增 `work/request-queue-activation.test.mjs` 4 条：未激活=直接发 / 激活=过队列+记账 / 预算拒绝且不发 / 错误穿透。
  队列 + 接入 **12/12 绿**；类型门禁 0 致命；import 主文件的既有测试 21/21 绿。
- 验收：全量红名与 RQ-1 前一致（29 条既有红；偶发 2 条系统层并发红不算）。

 ## 下一步

- RQ-2/RQ-3：按 spec 给各业务域开「预算/间隔」策略（当前默认 0 = 不改变行为），
  以及把各域测试里「请求次数」的断言与队列记账对齐（每域单独验收）。
