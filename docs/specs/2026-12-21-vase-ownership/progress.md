# 进度记录（2026-12-21 顾客订单花瓶拥有判定修正）

- 任务：task-114
- 当前状态：实现与自动验证完成；实机验证由主线统一安排（本任务未执行）
- 修改范围：`work/customer-order.mjs`、`work/customer-order-actions.test.mjs`（改）；`work/customer-order-vase-ownership.test.mjs`（新增）；`docs/specs/2026-12-21-vase-ownership/` 文档。未改其它生产文件。

## 2026-12-21

### 只读侦察

- 已读 `AGENTS.md`（§4、§6、§8、§15、§18.2、§18.5、§18.11、§18.12 等）与 task-114。
- 查 `work/customer-order.mjs`、`work/flower-rack-target-art-cycle.mjs`、`work/flower-rack-art-config.mjs`、`work/order-actions.mjs`、`work/loop-measurements.mjs`、相关测试与历史分析文档，确认原设计意图、字段消费者与同步数据来源（见 `plan.md` §2）。
- 只读查看 `runtime/status/<测试号>/garden-status.json`：`measurements.lastRound.start.vases = {"3001":1,"3002":1,"3003":1}`；两账号当前 `customerOrders.orders` 均为空。未写 `runtime/status`、未调用控制台、未发游戏请求。

### TDD 实施

1. 新增回归测试 `work/customer-order-vase-ownership.test.mjs`（7 条）；旧代码上运行失败（首轮见 `needVase` 期望 1 实际 3 等库存口径不一致），确认复现问题。
2. 最小修复 `work/customer-order.mjs`：复用花架 `resolveFlowerRackVaseOwnership` / `assessFlowerRackVaseAvailability`；`needVase` 改为 1（有缺件时）、`haveVase` 改 0/1 拥有值、`missingVase` / `hasEnoughVase` 按拥有与 fail-closed 计算；追加 `vaseOwned` / `vaseOwnershipKnown` / `vaseOwnershipSource`；在 `summarizeOrderCustomerStatus` 解析并传入 `vaseOwnership`。
3. 新回归测试通过 7/7。
4. 更新原库存断言 `work/customer-order-actions.test.mjs:303`（改名、夹具补 `vaseTot.vaseMap` 的 3061 拥有记录、`bag[3061]` 保持 0、断言拥有即足够；注释写明 2026-12-21 口径变更与不是放宽），该文件 10/10 通过。

### 已运行命令与结果

| 命令 | 结果 |
| --- | --- |
| `bin\node\node.exe --test work\customer-order-vase-ownership.test.mjs`（旧代码） | 失败（复现成功；7 条回归设计均依赖新口径） |
| `bin\node\node.exe --test work\customer-order-vase-ownership.test.mjs`（修复后） | **7 / 7 通过** |
| `bin\node\node.exe --test work\customer-order-actions.test.mjs` | **10 / 10 通过** |
| `bin\node\node.exe --test work\*customer-order*.test.mjs`（14 文件） | **91 条：85 通过 / 6 失败**；6 条均为既有已知红（见下），无新增失败 |
| `bin\node\node.exe --test work\order*.test.mjs`（6 文件） | **30 / 30 通过** |
| `bin\node\node.exe tools\typecheck.mjs` | **通过**：致命 0 处 / 基线 0 条（2645 条诊断，忽略 2639 条非致命与 6 条本地查询串误报） |
| `bin\node\node.exe --check work\customer-order.mjs`、`--check work\customer-order-vase-ownership.test.mjs`、`--check work\customer-order-actions.test.mjs` | 均通过（exit 0） |

6 条既有已知红（本次未修改，属 `docs/specs/2026-12-09-project-slim-modules/known-red-baseline.md` / `source-assertion-audit.md` 已登记条目）：
- `customer-order-due`：handles a customer-order due event at a later serial cycle boundary；keeps refreshed inactive flower art list when customer order generation returns partial flower art data（2 条）
- `customer-order-generation`：generates customer orders before deciding there are no customer orders；keeps generating customer orders when existing orders do not fill the customer limit（2 条）
- `heartbeat-customer-orders`：waitWithOnlineHeartTick generates customer orders during wait when next generation time expires；waitWithOnlineHeartTick returns immediately after generated customer orders are processed（2 条）

未运行全量回归（按任务要求由主线统一跑）。

### 下一步

- 实机验证由主线统一安排（计划见 `plan.md` §4）；本任务仅完成自动验证。
