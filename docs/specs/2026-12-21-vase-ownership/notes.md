# 备注与风险（2026-12-21 顾客订单花瓶拥有判定修正）

## 已确认的设计事实

- 花瓶是永久解锁、不消耗：游戏侧看 `vaseTot.vaseMap` 是否有记录。`work/flower-rack-target-art-cycle.mjs` 的 `resolveFlowerRackVaseOwnership` / `assessFlowerRackVaseAvailability` 已按此实现（c843adc），本次直接复用，未另写解析。
- 顾客订单原 `haveVase` 用 `bag[vaseId]` 是已登记的口径问题（`docs/specs/2026-12-17-benefit-max/code-audit.md`）；`work/customer-order-actions.test.mjs` 原 `hasEnoughVase=false / missingVase=2` 断言跟随旧库存口径，已在本次更正。
- 生产代码中没有其它消费者读取 `haveVase / hasEnoughVase / missingVase / needVase`；`work/order-actions.mjs` 只用 `order.vaseId` 构造制作参数。本次不改变动作选择与请求行为。

## 风险项

1. **实机样本不足**：只读快照里测试号 `customerOrders.orders` 为空，暂时没有「顾客订单 + 拥有花瓶」的现成样本；需主线等待订单刷新或安排受控 `once` 后再验证。主号未动。
2. **字段形状变化**：`needVase` 从「缺件数」变为 0/1，`haveVase` 从「背包件数」变为 0/1 拥有值，`missingVase` 变为 0/1；新增 `vaseOwned` / `vaseOwnershipKnown` / `vaseOwnershipSource`。仓库内无其它生产消费者；若外部脚本按旧数值解读需同步更新。
3. **模块依赖**：`work/customer-order.mjs` 新增对 `work/flower-rack-target-art-cycle.mjs` 的依赖；后者只依赖 `flower-rack-target-art-inventory.mjs`，无循环依赖，两文件都已在 `package-green.mjs` 的 WORK_FILES 中，无需改打包清单。
4. **fail-closed 歧义**：缺 `vaseTot.vaseMap` 时 `vaseOwned=false`、`vaseOwnershipKnown=false`、`hasEnoughVase=false`；调用方需用 `vaseOwnershipKnown` 区分「未知」与「明确未拥有」。若调用方显式传空对象 `{}` 作为 `vaseOwnership`，花架 helper 会按「已知但空集合」处理（既有 helper 语义，本次不改 helper）。
5. **不新增门禁**：本次仅修正判断字段，不按花瓶拥有情况拦截动作/提交；如果后续决定未拥有花瓶时跳过订单，属于行为变更，需另立任务并实机验证。

## 已知红测试说明

- `work/*customer-order*.test.mjs` 中 6 条失败均为既有已知红，非本次引入：`customer-order-due` 2 条、`customer-order-generation` 2 条、`heartbeat-customer-orders` 2 条（见 `docs/specs/2026-12-09-project-slim-modules/known-red-baseline.md` 第 73-76、159-160 行与 `source-assertion-audit.md` 第 48-51、58-59 行）。
- 本次未运行全量回归；主线汇总时请按既有基线逐条比对红名。

## 协调记录

- task-116（order-count）已回复确认不改 `work/customer-order.mjs` 与 `work/customer-order-actions.test.mjs`，无写入冲突。
- task-115（share7）写入范围名义覆盖 `work`，本次未发现其对相关文件的修改；最终以 `git status` 为准。
- 临时检查脚本与测试日志仅放在 `runtime/tmp/vase-owner/`（未跟踪）。

## 后续建议

1. 主线实机验证时优先找 `vaseId` 属于测试号已有 `vaseMap`（3001/3002/3003）的顾客订单；同时用未拥有配方（如 3061）或缺失 `vaseTot` 的夹具覆盖反例。
2. 若实机长期没有顾客订单刷新，可只读等待下一轮/跨日刷新，不建议为本次字段验证额外发制作请求。
3. 全仓没有其它读取这些字段的代码；如后续做 UI 展示，建议直接展示 `vaseOwned` 与 `vaseOwnershipKnown`，避免把「未知」误读成「未拥有」。
