# 不确定点 / 风险 / 待确认

Status: Frozen

## 已确认决策（2026-08-05）

1. **倍数合法性范围**：`0 ~ 10`（含边界），允许最多 2 位小数；0 表示不设守卫空间；非法值 normalize 回退 2、merge 拒绝 400。
2. **交互形式**：数字输入框，失焦/回车提交，复用经验保护百分比交互模式。
3. **展示位置**：仅组团设置区（「49/99 组团触发放行」开关下方），不改状态摘要。

## 待用户确认

（已全部确认，无遗留）

## 风险点

1. **双份设置定义**：`work/system/profile-store.mjs` 与 `work/inspect-garden-dryrun.mjs` 本地 normalize 各维护一份默认值与校验，实现时必须同步修改，漏改会导致运行时回退默认值而控制台显示异常。
2. **测试冻结面**：4 个测试文件断言了 ×2 行为，适配时不得降低断言强度（如把 10000 改成任意值），应保留精确值断言并新增参数化场景。
3. **residentBoard 结构变化**：新增 3 个字段会改变 order-status.json 结构，需检查 status-summary.mjs / 状态摘要测试是否对字段白名单敏感。
4. **运行时生效时机**：修改倍数只影响之后的触发判定；已创建的 teamOrderReservation 仍沿用旧决策，属预期行为，文档需说明。

## 测试缺口（实现时补充）

- 前端倍数输入控件的 DOM 测试（system-queue-dashboard-view.test.mjs 扩展）。
- app.js 倍数 change 事件处理（现有 system-upper-dashboard-view.test.mjs 或新增用例）。
- profile-store merge 校验的 400 路径测试（system-server.test.mjs 或 profile-store 直测）。

## 实现后复核（2026-08-05，Task 6）

风险点处置：
1. **双份设置定义** — 已同步修改 profile-store.mjs 与 inspect-garden-dryrun.mjs 两处默认值/校验，Task 2/Task 3 测试覆盖，无遗漏。
2. **测试冻结面** — ×2 精确断言全部保留，新增 guardMultiplier 参数化场景（team-order-experience-history.test.mjs）与注入倍数场景（inspect-garden-cycle.test.mjs），未降低断言强度。
3. **residentBoard 结构变化** — status-summary / 状态摘要测试字段白名单对新增 3 字段不敏感，system-team-order-archive-view / system-team-order-artifacts 冻结面零写入测试保持。
4. **运行时生效时机** — 已确认：修改倍数只影响之后的触发判定，已创建的 teamOrderReservation 沿用旧决策，属预期行为；控制台侧保存倍数后守卫经验值需等下一次 loadProfileStatus 刷新才更新，非缺陷。

测试缺口补齐：
- DOM 测试：system-queue-dashboard-view.test.mjs 已扩展（CONTROL_IDS / fixture / dirty 参数化 / tab 切换公式断言）。
- change 事件：system-public-app.test.mjs 静态校验通过，change 分支与经验保护模式同构且已在 system-queue-dashboard-view 测试覆盖渲染面。
- merge 400 路径：Task 2 已新增 system-profile-store.test.mjs / system-server.test.mjs 覆盖。

遗留：人工验收 3 项（启动 system 服务实际操作）待用户执行。

## 守卫值显示滞后 bug（2026-08-05 已修复）

**现象**：改倍数后控制台显示“历史最高 893860 × 0.02 = 89386”，守卫值不随倍数实时变化。

**结论**：
1. 运行时真实策略无问题——settings API 双写成功（runtime/settings/2088412652822060.json 已含 0.02），dryrun 每轮实时读文件，order-status.json residentBoard.teamOrderGuardExp 已按 0.02 算出 17877.2（有实际运行证据）。
2. 根因在控制台显示：守卫值取自 residentBoard 状态（dryrun 30~58s/轮写 + 前端 5s 轮询拉），倍数取自本地 profile.settings（立即生效），改倍数瞬间混合显示旧守卫值。

**修复**：buildTeamOrderSettingsView 改用 computeTeamOrderGuardExp（team-order-view.js）本地实时计算守卫值（历史最高 × 倍数），与运行时触发决策算法一致；新函数带 8 断言单测。

**经验**：展示派生值（如 守卫经验 = 历史最高 × 倍数）时应由前端本地按同一公式实时计算，不要直接展示依赖低频状态刷新的同字段，否则设置变更后显示滞后且出现“新设置 + 旧派生值”混合。
