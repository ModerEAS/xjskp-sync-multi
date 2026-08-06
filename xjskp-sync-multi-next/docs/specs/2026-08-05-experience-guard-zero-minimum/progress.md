# 进度记录

Status: Frozen

## 2026-08-05（页面人工验收完成）

- 用户已人工确认页面验收 5 项全部通过：输入保存 `0`、显示"不设门槛"与 `-`、非法输入提示、未选中账号禁用/经验未知"待刷新"、页面无溢出或控制台错误。
- 剩余项：`npm run check` 与全量回归测试（T3 计划项，尚未运行）。
- 下一步：可选执行 `npm run check` 全量回归；需求主体验收已完成。

## 2026-08-05（补修 system-ui-copy 遗留断言）

- 问题：`work/system-ui-copy.test.mjs:461` 断言 `/min:\s*"0\.01"/`，与 T2 已改的 `queue-dashboard-view.js` 输入框 `min: "0"` 不一致，导致 `node --test work/system-ui-copy.test.mjs` 1 失败（19/20），为 T2 实施时未同步的遗留断言缺口。
- 修复：断言改为 `/min:\s*"0"/`（与实现一致，且不会误匹配 `min: "0.01"`；step 断言保持 `"0.01"` 不变）。
- 已运行命令：
  - `node --test work/system-ui-copy.test.mjs` → 20/20 通过。
  - `node --test work/system-public-app.test.mjs` → 30/30 通过（相邻回归）。
- 下一步：完成页面人工验收（保存 0、显示"不设门槛"与 `-`、非法输入提示）。

## 2026-08-05

- 用户提出：经验保护设置在控制台最小只能设置到 `0.01%`，希望允许设置到 `0%`，为 `0` 时表示不设门槛。
- 只读侦察确认影响面：
  - 核心校验 `work/experience-settlement.mjs`：`MIN_EXPERIENCE_GUARD_THRESHOLD_PERCENT = 0.01`，`isValidExperienceGuardThresholdPercent` 拒绝小于 `0.01` 的值；账号设置（`profile-store.mjs` 的 `normalizeProfileSettings` / `mergeProfileSettings`）与运行时规范化（`inspect-garden-dryrun.mjs` 复用同一校验）均自动联动，无需各自修改。
  - 前端 `work/system/public/experience-guard-view.js`：解析 `>= 0.01`、格式化 `>= 0.01`、视图归一化 `>= 0.01` 三处。
  - 前端输入框 `work/system/public/queue-dashboard-view.js`：`min: "0.01"`。
  - 前端错误提示 `work/system/public/app.js`：文案写死"最小为 0.01"。
  - 测试影响：`experience-settlement.test.mjs`、`system-experience-guard-view.test.mjs`、`system-profile-store.test.mjs`、`inspect-garden-cycle.test.mjs` 四处将 `0` 列为非法值。
- 语义确认：`0%` 时 `保护线 = ceil(requiredExp × 0 / 100) = 0`、`保护上限 = requiredExp`，门禁退化为"当前经验 + 预测上界 >= 升级所需经验才阻止"，即不预留经验、仅防溢出，符合"0 就是不设门槛"。
- 关键风险：`formatExperienceGuardThresholdPercent(null)` 中 `Number(null) === 0`，若简单放宽 `>= 0` 会把"未设置"误判为合法 `0`，必须显式排除 `null`/`undefined`/空字符串并回退默认 `0.50`。
- 用户对方案反馈：选择"0% 完全关闭门禁（连预测经验到达升级线也放行）"与"0% 显示'不设门槛'文案而非 0.00%"。
- 方案调整：门禁关闭点由"仅防溢出"改为"完全关闭"；显示由"0.00%/保护线 0/距离=剩余经验"改为"不设门槛/保护线与距离显示 `-`"。
- 保留 fail-close 安全基线：经验未知、预测未知、刷新失败、证据冲突、未预期经验停止等行为不随 0% 改变（见 spec.md"保留的安全基线"）。
- Draft 阶段仅创建需求包，未修改业务代码、未运行自动化、未操作真实账号。
- 下一步：用户已确认调整后方案，进入实现，按 T1 → T2 → T3 实施。

## 2026-08-05（实现阶段）

- 工作树已包含 T1/T2/T3 全部实现（此前会话增量完成）：
  - T1 核心：`work/experience-settlement.mjs` `MIN_EXPERIENCE_GUARD_THRESHOLD_PERCENT = 0`；`evaluateExperienceAction` 门禁加 `thresholdPercent > 0` 前置，`0%` 时 `blocked` 恒为 `false`（预测越过升级线也放行）；`work/inspect-garden-dryrun.mjs` `summarizeExperienceGuard` 的 `thresholdReached` 加 `thresholdPercent > 0` 前置，`0%` 时 thresholdLabel/reasonText 使用"不设门槛"文案。
  - T2 前端：`work/system/public/experience-guard-view.js` 解析/格式化/视图归一化放宽到 `>= 0`，`null`/`undefined`/空字符串仍回退默认 `0.50`；`0%` 时 statusText="不设门槛"、thresholdRemainingExp/remainingToProtectionExp=null（页面显示 `-`）、blocked 恒为 `false`；`work/system/public/queue-dashboard-view.js` 输入框 `min: "0"`；`work/system/public/app.js` 错误提示改为"不能小于 0，且最多保留两位小数"。
  - T3 持久化：`work/system/profile-store.mjs` 复用 `isValidExperienceGuardThresholdPercent` 自动接受 `0`，无需单独修改；运行时规范化（`inspect-garden-dryrun.mjs` `normalizeProfileSettings`）同样复用。
- 测试更新：四个测试文件将 `0` 从非法值移入合法值，新增 `0%` 门禁放行与"不设门槛"显示断言（`experience-settlement.test.mjs`、`inspect-garden-cycle.test.mjs`、`system-experience-guard-view.test.mjs`、`system-profile-store.test.mjs`）。
- 运行结果：
  - `node --test --test-name-pattern="calculateExperienceGuardThreshold|evaluateExperienceAction" work/experience-settlement.test.mjs`：7/7 通过。
  - `node --test --test-name-pattern="summarizeExperienceGuard" work/inspect-garden-cycle.test.mjs`：4/4 通过。
  - `node --test work/system-experience-guard-view.test.mjs`：6/6 通过。
  - `node --test --test-name-pattern="experience guard" work/system-profile-store.test.mjs`：2/2 通过。
  - 相关文件 `node --check` 全部通过。
- 下一步：完成页面人工验收（保存 0、显示"不设门槛"与 `-`、非法输入提示）。
