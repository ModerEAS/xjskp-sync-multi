# 组团订单特定花朵刷新保护进度

## 2026-07-28：Draft 与只读侦察

- 当前状态：Draft，等待用户确认冻结。
- 本次只做只读侦察和需求文档，不修改业务代码。
- 已定位动作选择点：
  `xjskp-sync-multi-next/work/team-order-runner.mjs` 当前仅根据
  `before.canSubmit` 选择 `submitOrder` 或 `refreshOrder`。
- 已确认 `before.canSubmit` 来自 `summarizeTeamOrder()`，只依赖状态、需求量和
  背包库存，没有花名保护。
- 已确认实际循环通过 `buildTeamOrderRunnerContext()` 把
  `loadFlowerNameMap()` 结果传给执行器，可使用当前真实花名进行精确匹配。
- 已确认关联冻结规格明确要求特定鲜花保护作为独立功能设计，不能暗改原库存规则。
- 相关业务文件当前没有未提交修改；工作区其他既有改动保持不动。

## 下一步

用户已确认冻结并实施，从 T1 的失败测试开始实现。

## 2026-07-28：规格冻结

- 用户明确回复“确认冻结并实施”。
- `spec.md` 和 `tasks.md` 状态已改为 Frozen。
- 实施范围保持为两个保护花名、纯判断规则、执行器动作选择、定向测试和项目检查。
- 不启动账号，不调用真实 `gs.orderTeam.*`。

## 2026-07-28：T1 保护规则纯逻辑

- 在 `team-order-state.test.mjs` 增加精确花名匹配测试，覆盖两个保护花名、普通
  花名、相似但不精确的花名、空字符串和 `null`。
- RED：`node --test work/team-order-state.test.mjs` 为 `13/14` 通过；失败用例
  `flowerName=曼珠沙华` 的实际值为 `undefined`，确认失败原因是保护函数尚不存在。
- 在 `team-order-state.mjs` 增加 `shouldRefreshProtectedTeamOrderFlower()` 和固定
  保护名单。
- GREEN：同一命令 `14/14` 通过。
- 当前真实 `work/flower-names.json` 精确确认：
  - `23088`：`曼珠沙华`
  - `23092`：`伯利恒之星`

## 2026-07-28：T2 执行器只刷新、不提交

- 在 `team-order-runner.test.mjs` 增加两项执行器回归：
  - 两个保护花名库存足够时，请求序列必须为 `refreshOrder -> recvRwd`。
  - 连续命中保护花名时，请求序列必须为
    `refreshOrder -> refreshOrder -> recvRwd`。
- RED：执行器测试 `89/91` 通过；两个失败分别观测到错误序列
  `submitOrder -> recvRwd` 和
  `refreshOrder -> submitOrder -> recvRwd`。
- 在动作选择点让保护花名优先于 `before.canSubmit`，并复用现有刷新限速器和
  `executeAction("refresh", ...)` 路径。
- 保护决策记录为 `action=protected-flower`、`status=skipped`、
  `reason=protected-flower-refresh`，不记录为 `inventory-shortage`。
- GREEN：执行器测试 `91/91` 通过；状态与执行器联合定向回归 `105/105` 通过。

## 2026-07-28：T3 回归与验证

- `npm.cmd run check`：通过。
- `npm.cmd test` 第一次全量运行：退出码 0。
- 第二次仅汇总运行：`637/638`，出现 1 项瞬时失败；该次只保留 TAP 汇总，
  未保留失败用例名。
- 第三次带失败上下文捕获运行：`638/638`，失败 0，耗时约 81.8 秒。
- 定向测试始终稳定通过，瞬时全量波动未能复现到具体用例；详情记录在
  `notes.md`，不据此修改无关测试。
- 已执行目标文件 `git diff --check`，无空白错误。
- 本轮未启动账号、未重启服务、未调用真实 `gs.orderTeam.*`。

## 当前结论

- 离线实现和定向验收已完成。
- 剩余验收仅为后续自然挑战中对真实归档的观察，不属于本轮运行授权。

## 2026-07-29：T4 归档显示保护花跳过次数

- 用户根据真实归档截图明确要求显示保护花跳过次数。
- 方案保持归档 JSON 结构不变，直接从既有
  `action=protected-flower`、`status=skipped` 事件派生汇总值。
- RED：`node --test work/team-order-archive.test.mjs` 为 `18/19` 通过；新增用例
  因 HTML 缺少 `<dt>保护花跳过次数</dt><dd>2</dd>` 按预期失败。
- GREEN：在 `team-order-archive.mjs` 的既有 `summarize()` 中增加保护花跳过计数，
  汇总表新增“保护花跳过次数”；归档定向测试为 `19/19`。
- 兼容性回归确认无保护花事件时显示 `0`。
- 状态、执行器、归档联合回归：
  `node --test work/team-order-state.test.mjs work/team-order-runner.test.mjs work/team-order-archive.test.mjs`
  为 `124/124`。
- `npm.cmd run check`：通过。
- 截图对应真实归档 `7ae5cae432562999ee1ae7a2` 中确认 1 次保护花跳过：
  序号 61、花名“伯利恒之星”、订单号 38，下一事件为同订单号的成功刷新。
- 已从该归档现有 JSON 账本重新生成对应 HTML，页面现在显示
  `保护花跳过次数：1`；账本未修改。
- 当前服务 PID `15076` 同时承载运行中的账号循环，本次未重启服务，账号任务未中断。

## 当前结论（T4）

- 源码、自动回归和截图对应真实归档均已完成。
- 当前长期运行进程仍加载修改前代码；后续新归档要自动带上该字段，需要在合适时机
  重启服务。
