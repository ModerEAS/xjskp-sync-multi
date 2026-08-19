# 进度记录

Status: Frozen

## 2026-08-15：需求落档

- 当前任务：建立普通居民订单自动提交开关去除主线任务门禁的 Draft 需求包。
- 代码根：`E:\00__company_code\Codex\xjskp\xjskp-sync-multi-next`。
- 当前分支：`master`。
- 已完成：只读分析 `order-state.mjs`、`main-task-state.mjs`、`inspect-garden-dryrun.mjs`、`garden-state.mjs`、相关状态文档和测试。
- 已确认：普通居民订单当前由 `orderMap` 提供，动作受主线任务门禁；丝绸/建材每日上限、库存、视频、冷却、49/99及团队保护属于独立保留规则。
- 已确认：需求目标是让开关成为普通居民订单自动提交总开关，不再依赖主线任务类型、进度或领取状态。
- 已创建：`spec.md`、`tasks.md`、`acceptance.md`、`progress.md`、`notes.md`。
- 业务代码修改：无。
- 服务、账号和游戏写接口操作：无。

## 变更前基线

- `node --test work/order-state.test.mjs work/main-task-state.test.mjs`：55项通过。
- `node --test --test-name-pattern "ordinary resident|team protection|49/99|resident board" work/inspect-garden-cycle.test.mjs`：8项通过。
- 当前工作树已有用户未提交修改，实施前需要重新检查重叠 diff。

## 当前结论（Draft 阶段历史记录）

- 需求已完成文档化；随后用户确认“按计划执行”，进入 Frozen 实施阶段。
- Draft 阶段没有修改业务代码；以下实施记录均发生在 Frozen 确认之后。

## 下一步（Draft 阶段历史记录）

1. 用户确认本 Draft 的“开关关闭即所有普通居民订单停止、开关打开即独立于主线”的语义。
2. 冻结需求后按 T1～T5 一次执行一个 Task。
3. 先补充失败优先测试，再修改最小业务范围。

## 2026-08-15：T1 完成

- 当前任务：T1 冻结开关语义与配置兼容。
- 需求状态：已按用户“按计划执行”确认并冻结；规格条款未变，仅更新状态为 Frozen。
- 已修改：`work/system/public/queue-dashboard-view.js`、`work/system/public/app.js`、`work/inspect-garden-dryrun.mjs`、`work/system-ui-copy.test.mjs`、`work/system-profile-store.test.mjs`。
- 已确认：canonical `autoSubmitOrdinaryResidentOrdersForLevelUp` 继续作为存储键，legacy `autoSubmitOrdinaryResidentOrders` 继续映射；canonical 同时存在时优先 canonical 值。
- 已增加：`ordinaryAutoSubmitEnabled` 状态字段；保留 `levelUpAutoSubmitEnabled` 作为兼容字段；控制台文案改为“自动提交普通居民订单”。
- 已运行：`node --test work/system-ui-copy.test.mjs`（20项通过）；`node --test work/system-profile-store.test.mjs`（31项通过）。
- 当前结论：T1 配置兼容、开关命名和 UI 文案完成；普通订单实际动作是否独立于主线留待 T2。

## 下一步（T1 完成时记录）

1. 执行 T2：先补充无主线、非居民主线、已完成/已领取主线和关闭开关的失败优先测试。
2. 保留 T3/T4/T5 未完成状态，未验证项不得标记通过。

## 2026-08-15：T2 完成

- 已修改：`work/order-state.mjs`、`work/inspect-garden-dryrun.mjs`、`work/order-state.test.mjs`、`work/inspect-garden-cycle.test.mjs`。
- 已确认：普通居民订单动作计划只依赖总开关、订单自身状态和既有每日上限，不再读取主线类型、进度、存在性或领取状态作门禁。
- 已补充离线 fixture：无主线、非居民主线、已完成主线、已领取主线均可提交；开关关闭不提交；居民主线剩余进度不限制批次。
- 已验证：`node --test work/order-state.test.mjs`（49项通过）；普通居民循环目标用例（5项通过）。

## 2026-08-15：T3 完成

- 已保留普通订单库存、视频、冷却、`refillPending`、丝绸/建材每日上限、49/99、团队检查和单轮上限规则。
- 成功链路仍为提交后补位标记、团队检查、`gs.usr.lazySync`、`gs.orderFlower.enter`，并在同一循环按刷新后的订单重新计划。
- 已补充失败优先 fixture：801 失败后写入 `failedActions` 并停止 802；测试显式关闭经验门槛，只验证普通订单错误处理，不替代真实经验保护验收。
- 已验证：普通订单保护相关 `order-state` 与 cycle fixture 通过；经验保护既有“请求失败保留原错误/未分类接口不发请求”用例 2项通过。

## 2026-08-15：T4 完成

- 已更新 `garden-status`、队列行和控制台读取逻辑：新增 `ordinaryAutoSubmitEnabled`，保留 `levelUpAutoSubmitEnabled` 兼容输出；门禁原因改为普通订单条件，不再显示主线门禁。
- 已更新设置文案为“自动提交普通居民订单”，并增加状态投影断言；`mainTaskStatusAfter` 保留为观测字段。
- 已验证：`node --test work/system-ui-copy.test.mjs`（20项通过）、`node --test work/system-profile-store.test.mjs`（31项通过）、`node --test work/system-public-app.test.mjs`（53项通过）。

## 2026-08-15：T5 完成

- 已执行 `node --check work/order-state.mjs`、`node --check work/inspect-garden-dryrun.mjs`，均通过。
- 已执行 `node --test work/main-task-state.test.mjs`（8项通过），确认主线状态/领取模块仍独立可用；订单状态测试同时覆盖特殊、顾客、宫廷订单。
- 本次只使用离线 fixture 和本地单元/集成测试；未启动、停止或重启服务，未调用真实账号 `gs.orderFlower.finishOrder`，未进行浏览器窄屏人工验收。
