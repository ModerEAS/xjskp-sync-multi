# 进度

Status: Complete

## 2026-08-13

- 当前阶段：T1、T2、T3、T4 已完成；离线自动验收通过。
- 已锁定代码根：`E:\00__company_code\Codex\xjskp\xjskp-sync-multi-next`。
- 已确认当前工作区存在大量既有未提交修改；本需求仅定点修改 T1/T2 列明的状态汇总、运行循环代码与测试。
- 已读取当前账号 `2088802400753333` 的 `garden-status.json`、`order-status.json` 和运行日志。
- 当前证据：丝绸订单本地状态为 ready，黄玫瑰显示 `need=1/have=80`；循环 121 起连续调用 `gs.orderFlower.finishSatinOrder` 并收到 `code=301, iid=23015`；建材订单当前为未生成/未开启。
- 已核对官方客户端：提交前使用 `usrCtrl.getItemNum(iid) < need` 判断缺货。
- 当前结论：已证实本地库存汇总与服务端真实可用库存冲突；T1 已通过失败测试锁定并修复根级 `itemAddChg/oi` 未进入统一库存合并的缺口。
- 已创建初始 Draft：`spec.md`、`tasks.md`、`acceptance.md`、`progress.md`、`notes.md`。
- 用户已确认继续任务；任务包已转为 Frozen。
- T1 失败测试已复现：根级 `itemAddChg` 扣到 `0` 时实际仍为 `1`，根级 `oi.bo` 非零扣减时实际仍为 `5` 而非 `3`。
- T1 最小修复：`mergeGameSync` 在统一用户库存合并前归一化根级与 `$usrTot` 的 `itemAddChg/oi`；同一物品重复上报时只应用一次，根级独有增量保留。
- 已修改：`work/garden-state.mjs`、`work/garden-state.test.mjs`、本任务包的状态/进度/验收/备注文档。
- 已执行：`node --test work/garden-state.test.mjs`（修复前 58 通过/2 失败；修复后 60/60 通过）。
- 已执行：`node --test work/garden-state.test.mjs work/waterwheel-state.test.mjs work/experience-settlement.test.mjs`（90/90 通过）。
- 已执行：`node --check work/garden-state.mjs`、`node --check work/garden-state.test.mjs`、`git diff --check -- work/garden-state.mjs work/garden-state.test.mjs`，均通过。
- T2 失败测试已复现：相同订单连续两周期均调用 `finishSatinOrder`，原实现计数为 `2`，期望为 `1`。
- T2 状态模型：在同步快照上记录订单指纹、`iid`、需求数、拒绝时本地可见数量及时间；该结构是服务端拒绝事实，不是第二套库存。
- T2 恢复流程：识别结构化 `code=301,param.iid`，先 `gs.usr.lazySync`，再 `gs.orderFlower.enter`，然后重新生成丝绸/建材状态。
- T2 fail closed：相同订单且库存没有增加时输出 `server-confirmed-out-of-stock`、`canFinish=false`；库存变为精确不足时输出 `missing-items` 和真实 `have`。
- T2 解除规则：库存数量相对拒绝时真实增加，或订单需求/完成数/创建时间等指纹变化后，允许新状态重新评估。
- T2 日志与状态：增加 `specialOrderStockRejected`，并将 `stockRejection` 写入 `order-status.json`/`garden-status.json` 现有特殊订单结构。
- T2 已修改：`work/order-state.mjs`、`work/order-state.test.mjs`，并在既有用户改动上定点修改 `work/inspect-garden-dryrun.mjs`、`work/inspect-garden-cycle.test.mjs`。
- 已执行：`node --test work/garden-state.test.mjs work/order-state.test.mjs`（107/107 通过）。
- 已执行运行时定点回归：301 双周期收敛、普通失败建材回退、49/99 相邻保护、WebSocket 超时语义，4/4 通过。
- 已执行 6 个相关源码/测试文件的 `node --check` 与 `git diff --check`，均通过。
- 未调用真实账号写接口，未启动、停止或重启服务。
- T3 失败测试已复现：特殊订单纯 UI 投影模块不存在，卡片没有丝绸/建材独立缺货明细叶子。
- T3 最小实现：新增 `work/system/public/special-order-view.js`，将订单状态投影为类别状态和缺货文本；`app.js` 分别投影丝绸、建材，现有固定卡片增加四个独立状态/缺货叶子。
- T3 精确值规则：只显示 `missing > 0` 的需求，格式为 `名称(need/have)`；服务端确认缺货但数量非精确时显示 `名称(需N/本地可见N，非精确)`。
- 已执行：`node --test work/system-public-app.test.mjs work/system-queue-dashboard-view.test.mjs`（66/66 通过）。
- 已执行五个相关 UI 源码/测试文件的 `node --check` 与 `git diff --check`，均通过。
- 已用当前 checkout 的 43722 现有页面验证：页面标题和内容正确，四个新字段可见；切换监控分类再返回后字段保留；控制台无警告或错误；390px 窄屏卡片 `scrollWidth=clientWidth=353`。
- 页面当前真实数据展示丝绸/建材均为“可完成”、缺货均为“无”；没有调用写接口制造缺货场景，精确缺货与 301 非精确缺货由离线投影测试覆盖。
- T3 页面验证当时未启动、停止或重启服务，因此该阶段只证明静态 UI 和既有进程状态投影。
- T4 相关状态/文档/UI 回归：`node --test` 10 个相关测试文件，213/213 通过。
- T4 完整运行循环回归：`node --test work/inspect-garden-cycle.test.mjs`，192/192 通过，耗时约 186 秒。
- T4 检查：本任务 11 个相关源码/测试文件的 `node --check` 和 `git diff --check` 均通过；仅有 Git 的既有 LF/CRLF 提示。
- T4 页面最终烟测：43722 页面标题、非空内容、无框架错误覆盖层、无控制台警告/错误均通过；切换“不常用”再返回“常用”成功，四个特殊订单字段存在。
- T4 窄屏烟测：390px 视口下文档宽度未超过视口，特殊订单卡片 `scrollWidth=clientWidth=353`。
- 任务完成：本任务未调用真实账号订单写接口，也未发起启动、停止或重启服务；真实缺货页面和补足换单流程保留为需明确授权的人工验收。
- 最终只读运行时核对：服务已在本轮期间变为 PID `34576`（17:50 启动）；目标账号 `2088802400753333` 于 17:51 记录为 `user-stopped`。该生命周期变化不是本任务工具调用产生，不作为本需求验收证据。
