# 任务拆分

Status: Frozen

## T1 核心校验与门禁支持 0%

目标：先用失败测试冻结 `0` 为合法值、`0%` 保护线为 `0`、动作门禁完全关闭（预测越过升级线也放行），再让核心计算与门禁接受 `0`。

涉及：

- `work/experience-settlement.mjs`：`MIN_EXPERIENCE_GUARD_THRESHOLD_PERCENT` 改为 `0`；`evaluateExperienceAction` 门禁判定加 `thresholdPercent > 0` 前置条件。
- `work/inspect-garden-dryrun.mjs`：`summarizeExperienceGuard` 的 `thresholdReached` 加 `thresholdPercent > 0` 前置条件；`0%` 时 reasonText/blockedText 使用"不设门槛"文案。
- `work/experience-settlement.test.mjs`：新增 `0` 合法用例与 `0%` 门禁放行断言，非法值列表移除 `0`。
- `work/inspect-garden-cycle.test.mjs`：新增 `0%` 状态汇总断言（blocked 为 false、reasonText 含"不设门槛"）。

验收：`node --test --test-name-pattern="calculateExperienceGuardThreshold|evaluateExperienceAction" work/experience-settlement.test.mjs` 与 `node --test --test-name-pattern="summarizeExperienceGuard" work/inspect-garden-cycle.test.mjs` 全部通过。

## T2 前端视图与输入支持 0%

目标：先增加失败测试，再让前端解析、格式化、视图归一化接受 `0`，`0%` 时状态显示"不设门槛"、保护线与距离显示 `-`，输入框 `min` 改为 `0`，错误提示文案更新。

涉及：

- `work/system/public/experience-guard-view.js`：解析与格式化放宽到 `>= 0`，但 `null`/`undefined`/空字符串仍回退默认 `0.50`；`0%` 时 statusText 为"不设门槛"，thresholdRemainingExp/remainingToProtectionExp 为 `null`，blocked 恒为 `false`。
- `work/system/public/queue-dashboard-view.js`：输入框 `min` 改为 `"0"`。
- `work/system/public/app.js`：错误提示文案不再写死 `0.01`。
- `work/system-experience-guard-view.test.mjs`：合法/非法输入列表、格式化断言与 `0%` 视图断言更新。

验收：`node --test work/system-experience-guard-view.test.mjs` 全部通过；相关文件 `node --check` 通过。

## T3 配置持久化与回归

目标：先增加失败测试，再让账号设置与运行时规范化接受 `0`，运行全量相关回归。

涉及：

- `work/system-profile-store.test.mjs`：合法值加入 `0`，非法值移除 `0`。
- `work/inspect-garden-cycle.test.mjs`：运行时规范化非法列表移除 `0`，增加 `0` 合法断言。
- 回归：`npm test`、`npm run check`、相关文件 `node --check`。

验收：相关定向测试与全量回归通过，`git diff --check` 无新增问题。
