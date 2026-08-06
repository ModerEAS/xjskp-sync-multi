# 验收标准

Status: Frozen

## 自动验收

### 核心计算（Task 1）

- [x] 已验证：`evaluateTeamOrderTrigger` 不传 `guardMultiplier` 时行为与现状一致（默认 2），现有断言保持通过
- [x] 已验证：传入自定义倍数（如 3）时 `teamOrderGuardExp = historicalMax × 3`、`requiredExperienceSpace` 相应变化
- [x] 已验证：`guardMultiplier = 0` 时 `teamOrderGuardExp = 0`（守卫空间不增长）
- [x] 已验证：`guardMultiplier = 10`（上限）时计算正确
- [x] 已验证：`guardMultiplier = 2.25`（2 位小数）时计算正确
- [x] 已验证：非法倍数回退默认 2（normalize 侧）

### 设置持久化（Task 2）

- [x] 已验证：`teamOrderGuardMultiplier` 出现在 `DEFAULT_PROFILE_SETTINGS`，默认 2
- [x] 已验证：merge 接受合法倍数（0、1.5、2.25、10）
- [x] 已验证：merge 拒绝非法倍数（-1、10.01、三位小数、字符串），抛 `INVALID_PROFILE_SETTINGS` + statusCode 400
- [x] 已验证：normalize 对非法值回退默认 2

### 运行时计算（Task 3）

- [x] 已验证：默认设置下 capability `teamOrderGuardExp` 仍为 历史最高 × 2（既有断言 10000 / requiredExperienceSpace 10632 保持通过）
- [x] 已验证：设置倍数为 3 时 capability `teamOrderGuardExp = 历史最高 × 3`（15000），`evaluateTrigger` 判定同步使用新倍数（requiredExperienceSpace 15632）
- [x] 已验证：历史最高为 null 时 `teamOrderGuardExp` 仍为 null（cold 路径断言保持通过）

### 状态透出（Task 4）

- [x] 已验证：`order-status.json` 的 `residentBoard` 包含 `teamOrderGuardMultiplier`、`teamOrderGuardExp`、`accountHistoricalMaxTeamExp`（带 capability 透出原值，无 capability 回退 null）
- [x] 已验证：既有 `residentBoard` 字段（teamOrderOfflineReady 等）不回归（inspect-garden-cycle 167 pass 保持）

### 控制台展示（Task 5）

- [x] 已验证：`buildTeamOrderSettingsView` 新增 `guardMultiplier`、`guardMultiplierBusy`、`guardFormulaText`（内部读取 `accountHistoricalMaxTeamExp` 与 `teamOrderGuardExp`，任一缺失显示"暂无组团经验历史"）；仅组团设置区（`createTeamOrderSettings`），状态摘要未改
- [x] 已验证：组团设置区展示"历史最高 X × 倍数 Y = 守卫 Z"（`team-order-guard-formula` 节点，dirty 参数化测试断言 `历史最高 5000 × 2 = 10000`）
- [x] 已验证：修改倍数保存成功（change 分支复用经验保护模式，提交 `{ teamOrderGuardMultiplier }`，成功后 toast 新倍数，view 由 `profile.settings` 与 `residentBoard` 重新计算）
- [x] 已验证：非法输入（解析为 null）不发送请求，输入框回退当前设置值并 toast"团队订单守卫倍数必须在 0～10 之间，且最多保留两位小数。"
- [x] 已验证：`getControlIdsForSettings` 映射 `teamOrderGuardMultiplier → teamOrderGuardMultiplierInput`；输入框纳入 `QUEUE_VALUE_CONTROL_IDS`（草稿保护）与 CONTROL_IDS 冻结节点验证（零写入测试保持）

### 回归（Task 6）

- [x] 已验证：team-order-experience-history.test.mjs 全部通过（含 guardMultiplier 参数化用例）
- [x] 已验证：inspect-garden-cycle.test.mjs 全部通过（含注入倍数场景与既有 ×2 断言）
- [x] 已验证：order-state.test.mjs 全部通过（含 residentBoard 透出测试）
- [x] 已验证：system-queue-dashboard-view.test.mjs 全部通过（含倍数输入框草稿保护与公式展示测试）
- [x] 已验证：system-server.test.mjs、system-profile-store.test.mjs、system-profile-settings-state.test.mjs、system-public-app.test.mjs、system-team-order-archive-view.test.mjs、system-team-order-artifacts.test.mjs 全部通过（合计 343 pass 0 fail，无回归）

## 人工验收

- [ ] 未验证：启动 system 服务，控制台选中账号，组团设置区可见倍数输入框与守卫经验展示
- [ ] 未验证：将倍数改为 3 保存，刷新后展示的历史最高 × 3 计算正确
- [ ] 未验证：运行中修改倍数后，下一次 49/99 触发判定使用新倍数（查看运行日志 teamOrderExperienceTriggerDecision 的 teamOrderGuardExp）
