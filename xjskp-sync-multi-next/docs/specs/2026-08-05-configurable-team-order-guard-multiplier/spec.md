# 可配置团队订单守卫倍数与守卫经验展示

Status: Frozen

## 背景

当前组团订单经验守卫公式为：

```text
teamOrderGuardExp = 账号历史最高单次团队订单经验 × 2
```

其中倍数 `2` 硬编码在三处生产代码：

- `work/team-order-experience-history.mjs` L138、L147（`evaluateTeamOrderTrigger` 核心计算）
- `work/inspect-garden-dryrun.mjs` L5919-5922（运行时 capability 展示计算）

控制台（system 面板）当前不展示 `teamOrderGuardExp`，也无法修改倍数。

## 目标

1. 新增账号级设置项 `teamOrderGuardMultiplier`（守卫倍数），默认 `2`，行为与现状完全一致。
2. 控制台（system 前端）可以修改该倍数，修改后按新倍数重新计算 `teamOrderGuardExp` 并展示在控制台组团设置区。
3. `teamOrderGuardExp` 的计算、触发判定（`requiredExperienceSpace`）、capability 展示三处全部使用可配置倍数。

## 非目标

- 不改变 49/99 组团触发放行开关（`teamOrderTriggerProtectionEnabled`）的既有逻辑。
- 不改变双倍金币剩余时间（`TEAM_ORDER_DOUBLE_GOLD_MIN_REMAINING_MS`）门槛。
- 不改变经验保护百分比（`experienceGuardThresholdPercent`）逻辑。
- 不引入新的依赖，不做无关重构。

## 用户流程

1. 用户在控制台选中账号，进入组团订单设置区。
2. 看到当前守卫倍数（默认 2）与计算出的 `teamOrderGuardExp`（如"历史最高 5000 × 2 = 10000"）。
3. 在数字输入框中修改倍数（失焦/回车提交，复用经验保护百分比交互模式）。
4. 后端校验合法性，通过后写入账号设置（profiles JSON + runtime settings JSON 双写）。
5. 控制台按新倍数重新计算并显示 `teamOrderGuardExp`；运行时组团触发判定同步生效。

## 业务规则

- `teamOrderGuardExp = accountHistoricalMaxFinalExp × teamOrderGuardMultiplier`。
- 历史最高经验为 null（尚无完成记录）时，`teamOrderGuardExp` 为 null，不受倍数影响。
- `requiredExperienceSpace = minimumRemainingExp + triggeringResidentOrderMaxExp + teamOrderGuardExp`（公式不变，仅倍数可配）。
- 倍数合法性校验规则（已确认）：
  - 允许范围 `0 ~ 10`（含边界），0 表示不设守卫空间（teamOrderGuardExp 恒为 0）；
  - 允许最多 2 位小数（如 1.5、2.25）；
  - 非法输入（超范围、超过 2 位小数、非数字）回退默认值 `2`（normalize 侧）或拒绝保存返回 400 `INVALID_PROFILE_SETTINGS`（merge 侧）。

## 技术约束

- 设置项遵循既有 `experienceGuardThresholdPercent` 模式：
  - 常量与校验函数放 `work/experience-settlement.mjs`（`DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER = 2`、`isValidTeamOrderGuardMultiplier`）；
  - `work/system/profile-store.mjs` 三件套（`DEFAULT_PROFILE_SETTINGS`、`PROFILE_SETTING_INPUT_KEYS`、`normalizeProfileSettings` / `mergeProfileSettings`）；
  - `work/inspect-garden-dryrun.mjs` 本地 `DEFAULT_PROFILE_SETTINGS` 与本地 `normalizeProfileSettings` 同步新增（运行时侧读取）；
  - 双写链路 `server.mjs` settings API 无需改动，字段在 profile-store 校验后自动透传。
- `evaluateTeamOrderTrigger` 增加参数 `guardMultiplier`（默认 `DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER`），保持向后兼容。
- 前端新增数字输入控件，复用经验保护百分比的 change 事件 + `updateProfileSettings` 模式。

## 验收标准摘要

- [ ] 默认设置下 `teamOrderGuardExp = 历史最高 × 2` 行为不变，现有测试仅需适配断言。
- [ ] 修改倍数后：设置持久化成功、运行时与 capability 计算使用新倍数、控制台展示新 `teamOrderGuardExp`。
- [ ] 非法倍数：normalize 回退 2；merge 校验拒绝并返回 400 `INVALID_PROFILE_SETTINGS`。
- [ ] 历史最高为 null 时 `teamOrderGuardExp` 保持 null。
- [ ] 控制台组团设置区（仅此处，不改状态摘要）展示倍数与 `teamOrderGuardExp`（含"历史最高 × 倍数"说明），并支持数字输入框修改倍数。

## 风险点

- 前端 `residentBoard` 数据需要新增透出字段（`teamOrderGuardExp`、`teamOrderGuardMultiplier`），涉及 order-state.mjs 与状态文档结构变化，需同步检查状态摘要测试。
- 现有 4 个测试文件冻结了 ×2 行为（team-order-experience-history.test.mjs、inspect-garden-cycle.test.mjs、order-state.test.mjs、system-queue-dashboard-view.test.mjs），需随实现更新。
- 控制台修改倍数只对"之后"的触发判定生效，正在进行的组团预留（reservation）不受影响。
