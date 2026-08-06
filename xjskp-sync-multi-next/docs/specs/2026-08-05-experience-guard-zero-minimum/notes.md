# 侦察记录与风险

Status: Frozen

## 用户确认（2026-08-05）

- 用户选择：`0%` = 完全关闭经验保护门禁（预测越过升级线也放行），并显示"不设门槛"文案而非 `0.00%`。
- "完全关闭"边界：仅关闭基于保护线的判定（`evaluateExperienceAction` 的 blocked、`summarizeExperienceGuard` 的 thresholdReached）；经验未知/预测未知/刷新失败/未预期经验等 fail-close 行为保留，属安全基线而非门槛，若后续要求一并关闭需重新评估溢出风险。
- 显示实现：前端 `buildExperienceGuardView` 在 `thresholdPercent === 0` 时返回 statusText="不设门槛"、thresholdRemainingExp=null、remainingToProtectionExp=null（页面显示 `-`）；运行时 reasonText/blockedText 使用"不设门槛"文案，不出现 `0.00%`。

## 侦察结论

- 核心校验只需改一处常量 `MIN_EXPERIENCE_GUARD_THRESHOLD_PERCENT`，账号设置、设置 API、运行时规范化全部复用 `isValidExperienceGuardThresholdPercent`，无需逐层修改。
- 门禁公式无需改动：`calculateExperienceGuardThreshold(requiredExp, 0)` 天然产出 `thresholdRemainingExp = 0`、`protectionLimitExp = requiredExp`。
- 前端需同步放开 `experience-guard-view.js` 三处 `>= 0.01`、输入框 `min` 和错误提示文案。

## 已冻结解释

- "0 就是不设门槛"解释为：`0%` 完全关闭经验保护门禁，不预留任何经验，保护线为 `0`；经验与预测均已知时 `blocked` 恒为 `false`，预测经验越过升级线的动作也放行。
- "完全关闭"仅关闭基于保护线的判定（`evaluateExperienceAction` 的 blocked、`summarizeExperienceGuard` 的 thresholdReached）；经验未知、预测未知、刷新失败、证据冲突、未预期经验停止等 fail-close 行为保留，属安全基线而非门槛。

## 风险与验证要求

- 必须区分"合法 `0`"与"未设置/空值"：`formatExperienceGuardThresholdPercent(null/undefined/"")` 与 `buildExperienceGuardView` 归一化必须继续回退默认 `0.50`，不能因 `Number(null) === 0` 而显示 `0.00`；需用测试冻结该行为。
- 测试中多处将 `0` 列为非法值，需同步调整四处测试文件；漏改会导致测试失败或验收口径不一致。
- 当前工作树已有游戏版本、控制台和其他业务的未提交改动，实施时只做增量补丁，不覆盖或回退这些改动。
- 仅通过静态测试无法证明页面输入交互，T3 之后需使用应用内浏览器验证实际渲染与保存。
- 不以真实账号收益动作作为测试手段；核心门禁使用纯函数和模拟状态覆盖。
