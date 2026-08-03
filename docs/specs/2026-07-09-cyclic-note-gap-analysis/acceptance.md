# 花笺集芳旧文档处理与实现差异分析验收

Status: Draft
Date: 2026-07-09

## 自动验收

规格已按用户确认冻结，当前已完成 Task 4：前端隐藏 `exists && !active` 花笺卡片；Task 5：补齐花笺队列规则文案；Task 6：目标测试验证。

最新包同步已完成：

- `latestAppVersion=370.0.22`
- `packageAppVersion=370.0.22`
- `gameJsSha256=7ea29d08cf3888970db5b3e35fa983317f3f9eb2f86c4077b2cb80795ebd2dec`
- `resourceVersion=9dc40`
- `configPath=work/g-data.9dc40.text`
- `outputs/latest-static-config-sync.json` 已生成，但 `outputs/` 被忽略

已运行：

```powershell
cd xjskp-sync-multi
node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs
```

结果：36/36 pass。

语法检查：

```powershell
cd xjskp-sync-multi
npm run check
```

结果：通过。

扩展目标测试：

```powershell
cd xjskp-sync-multi
node --test work/cyclic-note-state.test.mjs work/garden-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs
```

结果：197 tests，191 pass，6 fail。失败项属于 session-expired 时间格式、免费水、珍珠相关既有风险，本阶段不修复。

后续进入实现或修复阶段后，建议至少运行：

```powershell
cd xjskp-sync-multi
node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs
npm run check
```

## 人工验收

- [ ] `docs/specs/2026-07-09-cyclic-note-gap-analysis/` 已创建。
- [ ] `spec.md`、`tasks.md`、`acceptance.md`、`progress.md`、`notes.md` 均存在。
- [ ] `spec.md` 状态为 `Status: Frozen`。
- [ ] `tasks.md`、`acceptance.md`、`progress.md`、`notes.md` 保持需求包工作文档状态，不冒充实现完成。
- [ ] 文档说明本阶段未修改业务代码。
- [ ] 文档记录旧文档路径和处理建议。
- [ ] 文档记录花笺集芳当前实现盘点。
- [ ] 文档记录已发现的需求与实现差异。
- [ ] 文档记录用户已确认的问题。
- [ ] 文档给出推荐任务拆分。

## Task 4 验收

- [x] `spec.md` 已冻结为 `Status: Frozen`。
- [x] active 或队列行存在时显示花笺卡片的入口保留。
- [x] `exists === true` 但 `active !== true` 且无队列行时，不再由 `exists` 触发常驻“花笺集芳”卡片。
- [x] 前端测试已删除/替换对 `cyclicNote?.exists === true` 展示条件的断言。
- [x] `node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs` 通过 36/36。
- [x] `npm run check` 通过。
- [x] Task 5 队列规则文案补齐已完成。

## Task 5 验收

- [x] 队列行 `rule` 覆盖 refresh：明确不刷新星级。
- [x] 队列行 `rule` 覆盖 unlock：明确不解锁。
- [x] 队列行 `rule` 覆盖 direct finish：明确不立即完成。
- [x] 队列行 `rule` 覆盖 gift：明确不买礼包。
- [x] 队列行 `rule` 覆盖 box：明确不领宝箱。
- [x] 队列行 `rule` 覆盖 shop：明确不进商店兑换。
- [x] 状态 JSON 的 `cyclicNote.autoReceiveRule` 与自动化队列行安全文案不互相矛盾。
- [x] `node --test --test-name-pattern "runGardenCycle writes active cyclic note status JSON and automation queue details" work/inspect-garden-cycle.test.mjs` 先失败后通过。
- [x] `node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs` 通过 36/36。
- [x] `npm run check` 通过。

## Task 6 验收

- [x] 已执行 `node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs`。
- [x] 花笺状态与前端目标测试通过：36/36 pass。
- [x] 已执行 `npm run check`。
- [x] 语法检查通过。
- [x] 本轮未发现需要修复的花笺差异相关失败。
- [x] 未启动控制台服务。
- [x] 未执行收益动作。
- [x] 扩展目标测试已运行，结果仍为 197 tests，191 pass，6 fail。
- [ ] 扩展目标测试的 6 个非花笺失败尚未修复，仍按现有工作区风险处理。

## 功能验收基准

以下是后续用户明确确认冻结后实现/修复阶段的功能验收基准，本阶段不标记为通过：

- [x] active 阶段显示“花笺集芳”自动化卡片。
- [x] `exists === true` 但 `active !== true` 且无队列行时不显示常驻“花笺集芳”卡片。
- [x] 最多展示当前 3 个任务槽。
- [ ] 只调用 `gs.actCyclicNote.recvTaskRwd` 领取已完成未领取任务。
- [ ] 不调用刷新星级、解锁、立即完成、礼包、宝箱、商店兑换相关接口。
- [ ] 领取前经过经验保护。
- [ ] 领取后刷新活动状态。

## 当前结论

当前已完成 Task 4 前端显示条件修复、Task 5 队列规则文案补齐、Task 6 目标测试验证和扩展目标测试记录。

## 后续验证边界

- 允许下一阶段先运行目标测试。
- 不启动控制台服务。
- 目标测试失败时，只修复与花笺差异直接相关的问题。
- 其他失败记录为现有工作区风险，不在花笺差异修复任务中处理。
- 最新包实时同步已完成到 `370.0.22`。
- `npm run sync-config` 的 PowerShell 模块自动加载问题仍可单独处理；本轮通过显式 `Import-Module Microsoft.PowerShell.Security` 后直接执行同步脚本完成。
