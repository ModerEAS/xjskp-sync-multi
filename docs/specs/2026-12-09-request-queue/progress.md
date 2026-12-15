# 发请求收拢成一条队列 · 进度

## 2026-12-15 · RQ-0：新建队列模块与单测（未接调用点）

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
  队列 + 接入 12/12 绿；类型门禁 0 致命；import 主文件的既有测试 21/21 绿。
- 验收：全量红名与 RQ-1 前一致（29 条既有红；偶发系统层并发红不算）。

## 2026-12-15 · RQ-2：业务绕过点收拢（11 处 raw 请求进队列）

RQ-1 中心化后，62 处 `requestSync` 调用点全部自动过队列；剩下**直接调 `ws.request`** 的 25 处按性质分三类：

| 类别 | 处数 | 例子 | 处理 |
| --- | ---: | --- | --- |
| 底层实现（必须绕过） | 8 | `requestSyncNow`、`createStopGuardedWs`、结算管线、登录 | 不动 |
| 独立会话 / 人工命令 | 8 | 绿色包静态配置下载、CLI 一次性命令 | 不动（不经 `main()`，队列本来就不激活） |
| 业务循环内「拿原始回包自己判断」 | 11 | 批量种植/浇水的部分失败回退、升级失败退避、进订单、lazySync | **改走 `rawRequest`** |

- 网关新增 `rawRequest(ws, gsToken, iface, arg, options)` 与 `requestSyncNowRaw`：只发请求、返回原始回包、不洗不抛，
  同样经过激活的队列；等价于原来的 `await ws.request(iface, arg, gsToken)`。
- 11 处改成 `rawRequest`：土地种植线 6（plantBatch / waterBatch / water ×3 / harvest 带经验证据）、
  升级线 1、特殊订单刷新 1、轮回剧情 lazySync 1、同步刷新 lazySync 1、主文件启动前同步 2。
- 依赖方向已核：网关可达 38 个模块，不含这 5 个业务文件，也不含 `garden-waterdrop-authority`（它反过来依赖网关）⇒ 无环。
- 新增 2 条 raw 模式测试；队列 + 接入 **14/14 绿**；相关域 26 文件 169 用例，8 红全是既有红名单（602/603/723/725/727/729/730/731）。
- 类型门禁 0 致命。

**结果：业务循环里的请求 100% 过队列**；剩余 15 处 `ws.request` 全部是底层实现 / 登录 / 独立 HTTP 会话 / 人工 CLI。

## 下一步

- RQ-3：给各业务域开「预算/间隔」策略（当前默认 0 = 不改变行为，要按实机观测再定数）；
- 把 `snapshot()` 的记账接到状态页显示（接口已就绪，只差界面一行）。
