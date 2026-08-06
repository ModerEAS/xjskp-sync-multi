# 任务拆分

Status: Frozen

## Task 1：核心计算支持可配置倍数（TDD）

目标：`evaluateTeamOrderTrigger` 接受 `guardMultiplier` 参数，两处 ×2 替换为参数计算。

- 修改：`work/team-order-experience-history.mjs`
- 前置：`work/experience-settlement.mjs` 新增 `DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER = 2`、`MIN_TEAM_ORDER_GUARD_MULTIPLIER = 0`、`MAX_TEAM_ORDER_GUARD_MULTIPLIER = 10`、`isValidTeamOrderGuardMultiplier`（允许 0~10 含边界、最多 2 位小数）
- 测试：`work/team-order-experience-history.test.mjs` 新增 guardMultiplier 参数化用例（默认 2 兼容、0、1.5、2.25、边界 0/10、非法回退默认），现有 ×2 断言保持
- 验收：`node --test work/team-order-experience-history.test.mjs` 通过

## Task 2：设置项持久化与校验（profile-store 三件套）

目标：新增账号级设置项 `teamOrderGuardMultiplier`（默认 2）。

- 修改：`work/system/profile-store.mjs`（`DEFAULT_PROFILE_SETTINGS`、`PROFILE_SETTING_INPUT_KEYS`、`normalizeProfileSettings`、`mergeProfileSettings`）
- 测试：`work/system-profile-settings-state.test.mjs` 或现有 settings 校验测试补充：合法值（0、1.5、2.25、10）、非法值（-1、10.01、三位小数、字符串）merge 抛 `INVALID_PROFILE_SETTINGS`、normalize 回退默认
- 验收：相关 settings 测试通过

## Task 3：运行时侧读取与计算接入

目标：dryrun 运行时读取设置中的倍数，三处计算全部使用新倍数。

- 修改：`work/inspect-garden-dryrun.mjs`
  - 本地 `DEFAULT_PROFILE_SETTINGS` 与本地 `normalizeProfileSettings` 新增 `teamOrderGuardMultiplier`
  - 新增 `readTeamOrderGuardMultiplier()`（读设置，非法回退默认）
  - L5919-5922 capability 计算使用倍数；`experienceFields` 增加 `teamOrderGuardMultiplier`、`accountHistoricalMaxTeamExp`
  - L5415-5425 `evaluateExperienceTrigger` 调用 `evaluateTeamOrderTrigger` 时传入 `guardMultiplier`
- 测试：`work/inspect-garden-cycle.test.mjs` 补充自定义倍数场景（如设置 3 时 capability.teamOrderGuardExp = 5000×3）
- 验收：相关 cycle 测试通过

## Task 4：状态透出（residentBoard）

目标：`order-status.json` 的 `residentBoard` 透出 `teamOrderGuardMultiplier`、`teamOrderGuardExp`、`accountHistoricalMaxTeamExp`。

- 修改：`work/order-state.mjs`（`getSpecialOrderCompletionCounts` 的 residentBoard 组装处，从 `options.teamOrderCapability` 读取）
- 测试：`work/order-state.test.mjs` fixture 补充新字段
- 验收：order-state 相关测试通过

## Task 5：控制台展示与修改入口（前端）

目标：组团设置区展示倍数 + `teamOrderGuardExp`，支持修改倍数。

- 修改：
  - `work/system/public/app.js`：`buildTeamOrderSettingsView` 增加字段；新增倍数数字输入框 change 事件（复用经验保护百分比模式 L171-204，仅组团设置区展示，不改状态摘要）；`getControlIdsForSettings` 映射
  - `work/system/public/queue-dashboard-view.js`：`createTeamOrderSettings` 增加倍数输入控件与守卫经验展示（"历史最高 X × 倍数 Y = 守卫 Z"）；`patchTeamOrderSettings` 同步
- 测试：`work/system-queue-dashboard-view.test.mjs` view fixture 更新；`work/system-upper-dashboard-view.test.mjs` 如有涉及同步更新
- 验收：相关 system 前端测试通过

## Task 6：回归与文档

- 运行全部相关测试（team-order-experience-history、inspect-garden-cycle、order-state、system-queue-dashboard-view、system-server、system-profile-settings-state 等）
- 更新 `progress.md`、`acceptance.md`、`notes.md`
- 验收：无回归失败；acceptance.md 全部标记为已验证
