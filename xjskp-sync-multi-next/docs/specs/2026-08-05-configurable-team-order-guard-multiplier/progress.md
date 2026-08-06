# 进度记录

Status: Frozen

## 2026-08-05（Draft 阶段，只读侦察）

### 当前 Task

需求初始化：Draft 阶段只读侦察（未进入实现）。

### 已修改文件

无（本次为只读侦察 + 创建需求文档）。

### 已运行命令

无（未运行测试，未修改代码）。

### 侦察结论

1. **×2 倍数生产代码三处**：
   - `work/team-order-experience-history.mjs` L138、L147：`evaluateTeamOrderTrigger` 内 `historicalMax * 2`
   - `work/inspect-garden-dryrun.mjs` L5919-5922：capability 的 `experienceFields.teamOrderGuardExp`
2. **设置项新增完整模式**（参考 `experienceGuardThresholdPercent`）：
   - 常量 + 校验：`work/experience-settlement.mjs`（`DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT = 0.5`、`isValidExperienceGuardThresholdPercent`）
   - system 侧：`work/system/profile-store.mjs` 三件套（DEFAULT_PROFILE_SETTINGS / PROFILE_SETTING_INPUT_KEYS / normalize + merge）
   - 运行时侧：`work/inspect-garden-dryrun.mjs` **本地** DEFAULT_PROFILE_SETTINGS（L153-162）与**本地** normalizeProfileSettings（L198-229），与 system 侧各维护一份
   - 双写：`work/system/server.mjs` L288-298 settings API（updateProfileSettings + writeRuntimeProfileSettings），字段校验后自动透传，**无需改 server**
3. **状态透出链路已打通**：`order-status.json` 由 `logOrderStatusParsed`（inspect-garden-dryrun.mjs L2698）写入，`residentBoard` 在 `work/order-state.mjs` L277+ 组装，已通过 `options.teamOrderCapability` 透出 teamOrderOfflineReady / teamOrderTriggerProtectionEnabled / teamOrderRequiresExperienceTriggerDecision 等字段（L242-260），**但尚无 teamOrderGuardExp / 倍数**。
4. **前端展示链路**：`buildTeamOrderSettingsView`（app.js L1350-1365）→ `createTeamOrderSettings` / `patchTeamOrderSettings`（queue-dashboard-view.js L472-540），当前无倍数输入控件与守卫经验展示。
5. **测试冻结面**：team-order-experience-history.test.mjs（×2 断言）、inspect-garden-cycle.test.mjs（capability ×2 + residentBoard 透出断言）、order-state.test.mjs（fixture）、system-queue-dashboard-view.test.mjs（view fixture），共 4 个测试文件需随实现同步更新。

### 当前结论

需求可行，最小改动方案已明确（见 spec.md 技术约束与 tasks.md 6 个 Task）。默认值 2 时行为与现状完全一致，风险可控。

### 下一步

等待用户确认方案（尤其 notes.md 中 3 个待确认问题），确认后将 Status 改为 Frozen 并进入 Task 1 实现。

## 2026-08-05（方案确认，进入 Task 1）

### 当前 Task

Task 1：核心计算支持可配置倍数（TDD）

### 已确认决策

1. 倍数合法性范围：0 ~ 10（含边界），最多 2 位小数，0 表示不设守卫空间。
2. 交互形式：数字输入框，失焦/回车提交。
3. 展示位置：仅组团设置区。

### 已修改文件

- docs/specs/2026-08-05-configurable-team-order-guard-multiplier/spec.md（Draft → Frozen，校验规则定案）
- docs/specs/2026-08-05-configurable-team-order-guard-multiplier/tasks.md（Draft → Frozen）
- docs/specs/2026-08-05-configurable-team-order-guard-multiplier/acceptance.md（Draft → Frozen）
- docs/specs/2026-08-05-configurable-team-order-guard-multiplier/notes.md（Draft → Frozen，决策记录）

### 下一步

开始 Task 1：先写 guardMultiplier 参数化测试，再实现 experience-settlement.mjs 常量与校验 + team-order-experience-history.mjs 参数化。

## 2026-08-05（Task 1 完成，TDD 红绿）

### 当前 Task

Task 1：核心计算支持可配置倍数（TDD）— 已完成

### 已修改文件

- work/team-order-experience-history.test.mjs（新增 3 个 guardMultiplier 参数化用例）
- work/experience-settlement.mjs（新增 DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER=2 / MIN=0 / MAX=10 / isValidTeamOrderGuardMultiplier）
- work/team-order-experience-history.mjs（evaluateTeamOrderTrigger 新增 guardMultiplier 参数，内部归一化后替换两处 historicalMax * 2）

### 已运行命令

- `node --test work/team-order-experience-history.test.mjs`：红阶段 9 pass 1 fail（fail 为新增 guardMultiplier 用例，预期）；绿阶段 **10 pass 0 fail**
- `node --test work/inspect-garden-cycle.test.mjs work/order-state.test.mjs`：**211 pass 0 fail**（回归无破坏）

### 当前结论

Task 1 验收达成：不传 guardMultiplier 时默认回退 2（与现状完全一致）；传入 0/2.25/10 等合法值按倍数计算；非法值（-1/10.01/1.234/字符串/null/NaN）回退默认。

### 下一步

Task 2：设置持久化（profile-store.mjs 三件套 + merge 400 拒绝 + normalize 回退）。

## 2026-08-05（Task 2 完成，子代理模式）

### 当前 Task

Task 2：设置项持久化与校验（profile-store 三件套）— 已完成

### 已修改文件

- work/system/profile-store.mjs（import 新增 2 个导出；DEFAULT_PROFILE_SETTINGS / PROFILE_SETTING_INPUT_KEYS / normalizeProfileSettings / mergeProfileSettings 新增 teamOrderGuardMultiplier 字段与校验，非法 merge 抛 INVALID_PROFILE_SETTINGS + 400）
- work/system-profile-store.test.mjs（5 处 settings deepEqual fixture 同步新增 teamOrderGuardMultiplier: 2；新增校验测试 + 按账号持久化测试）
- work/system-server.test.mjs（2 处 settings deepEqual fixture 同步新增 teamOrderGuardMultiplier: 2，因 DEFAULT_PROFILE_SETTINGS 结构变化，未降低断言强度）

### 已运行命令

- `node --test work/system-profile-store.test.mjs`：**25 pass 0 fail**
- `node --test work/system-profile-settings-state.test.mjs work/system-server.test.mjs`：**31 pass 0 fail**

### 当前结论

Task 2 验收达成：默认 2、合法倍数 [0, 0.5, 1.5, 2, 2.25, 10] merge 通过、非法倍数 [-1, 10.01, 1.234, "2", null, NaN, Infinity] merge 拒绝 400、normalize 回退默认 2、按账号持久化正确（main=3 / alt=2）。

### 下一步

Task 3：运行时侧读取与计算接入（inspect-garden-dryrun.mjs 本地 DEFAULT_PROFILE_SETTINGS + normalize + readTeamOrderGuardMultiplier + capability/experienceTrigger 使用倍数）。

## 2026-08-05（Task 3 完成，子代理模式）

### 当前 Task

Task 3：运行时侧读取与计算接入 — 已完成

### 已修改文件

- work/inspect-garden-dryrun.mjs（7 处：import 追加 DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER / isValidTeamOrderGuardMultiplier；本地 DEFAULT_PROFILE_SETTINGS 新增 teamOrderGuardMultiplier；本地 normalizeProfileSettings 新增校验回退块；新增顶层 getTeamOrderGuardMultiplier；闭包内新增 readTeamOrderGuardMultiplier（支持 options.getTeamOrderGuardMultiplier 注入，仿 readExperienceGuardThresholdPercent）；evaluateTeamOrderTrigger 调用传入 guardMultiplier；capability experienceFields 增加 teamOrderGuardMultiplier 且 teamOrderGuardExp 计算改用倍数）
- work/inspect-garden-cycle.test.mjs（新增测试 "team-order runtime applies an injected custom guard multiplier"：注入倍数 3 断言 capability.teamOrderGuardMultiplier=3、teamOrderGuardExp=15000、requiredExperienceSpace=15632、decision 同步；无注入回退默认 2）

### 已运行命令

- `node --test work/inspect-garden-cycle.test.mjs`：**167 pass 0 fail**（主代理复核独立运行一致）

### 当前结论

Task 3 验收达成：默认设置下 capability.teamOrderGuardExp 仍为历史最高 × 2（既有断言 teamOrderGuardExp=10000 / requiredExperienceSpace=10632 保持通过）；注入倍数 3 时 capability 与 evaluateTrigger 均按 × 3 计算；历史最高为 null 时仍为 null（既有 cold 路径断言 coldStartBypass 保持通过）。

### 下一步

Task 4：状态透出（order-state.mjs residentBoard 从 options.teamOrderCapability 透出 teamOrderGuardMultiplier / teamOrderGuardExp / accountHistoricalMaxTeamExp，同步 order-state.test.mjs fixture）。

## 2026-08-05（Task 4 完成，子代理模式）

### 当前 Task

Task 4：状态透出（residentBoard）— 已完成

### 已修改文件

- work/order-state.mjs（getSpecialOrderCompletionCounts 的 out.residentBoard 组装处，在 teamOrderRequiresExperienceTriggerDecision 之后新增 teamOrderGuardMultiplier / teamOrderGuardExp / accountHistoricalMaxTeamExp 3 个字段，从 options.teamOrderCapability 读取，?? null 回退）
- work/order-state.test.mjs（新增测试 "resident board exposes team-order guard fields from capability"：带 capability 时透出原值（3 / 15000 / 5000），无 capability 时回退 null）

### 已运行命令

- `node --test work/order-state.test.mjs`：**46 pass 0 fail**
- `node --test work/inspect-garden-cycle.test.mjs`：**167 pass 0 fail**（既有 residentBoard 字段级断言无回归；主代理复核独立运行 order-state + cycle 合计 213 pass 一致）

### 当前结论

Task 4 验收达成：order-status.json 的 residentBoard 现包含 teamOrderGuardMultiplier / teamOrderGuardExp / accountHistoricalMaxTeamExp；既有 residentBoard 字段（teamOrderOfflineReady / teamOrderTriggerProtectionEnabled 等）无回归。链路为 capability → logOrderStatusParsed → summarizeOrderFlowerStatus → residentBoard，dryrun 侧无需改动。

### 下一步

Task 5：控制台展示与修改入口（前端 app.js buildTeamOrderSettingsView + 倍数数字输入框 + queue-dashboard-view.js createTeamOrderSettings/patchTeamOrderSettings，复用经验保护百分比模式 L171-204）。

## 2026-08-05（Task 5 完成，子代理模式）

### 当前 Task

Task 5：控制台展示与修改入口（前端）— 已完成

### 已修改文件

- work/system/public/team-order-view.js（新增 DEFAULT_TEAM_ORDER_GUARD_MULTIPLIER=2 / MAX=10 常量与 parseTeamOrderGuardMultiplierInput（正则 0~10 最多 2 位小数）/ formatTeamOrderGuardMultiplier，仿 experience-guard-view.js 同构）
- work/system/public/app.js（import 追加 2 个导出；新增 teamOrderGuardSettingsPendingProfileId；QUEUE_VALUE_CONTROL_IDS 追加 teamOrderGuardMultiplierInput；change 事件新增 teamOrderGuardMultiplierInput 分支（复用经验保护百分比模式，非法回填+toast 不提交，合法置 pending 提交 { teamOrderGuardMultiplier }）；getControlIdsForSettings 追加映射；buildTeamOrderSettingsView 新增 guardMultiplier / guardMultiplierBusy / guardFormulaText（"历史最高 X × 倍数 Y = 守卫 Z"，历史缺失显示"暂无组团经验历史"））
- work/system/public/queue-dashboard-view.js（createTeamOrderSettings 新增倍数数字输入框（type=number min=0 max=10 step=0.01）+ 说明文字 + team-order-guard-formula 展示节点；patchTeamOrderSettings 签名追加 document/options，patchDraftValue 回填倍数、aria-busy、formula 文本；render 调用处同步传参）
- work/system-queue-dashboard-view.test.mjs（CONTROL_IDS 追加 teamOrderGuardMultiplierInput；queueView() fixture teamOrderSettings 追加 guardMultiplier/guardMultiplierBusy/guardFormulaText；dirty 参数化 cases 追加 teamOrderGuardMultiplierInput 场景（草稿 3 不被轮询回写、相邻 formula 更新、force 写回 serverValue 2）；tab 切换测试追加 formula 文本更新断言）

### 已运行命令

- `node --test work/system-queue-dashboard-view.test.mjs`：**10 pass 0 fail**（子代理 TDD 红→绿）
- `node --test work/system-queue-dashboard-view.test.mjs work/system-server.test.mjs work/system-team-order-artifacts.test.mjs`：**54 pass 0 fail**（主代理独立复核；首次组合运行曾偶发 1 fail，重跑两次均全绿，归因 system-server 并发端口时序，非本次改动引入）

### 当前结论

Task 5 验收达成：组团设置区展示"历史最高 X × 倍数 Y = 守卫 Z"与倍数输入框；change 提交新倍数并 toast 成功；非法输入不发送请求回退当前值；输入框纳入草稿保护与冻结节点验证；system-upper-dashboard-view 无 teamOrderSettings 涉及无需同步。

### 下一步

Task 6：回归与文档（team-order-experience-history / inspect-garden-cycle / order-state / system-queue-dashboard-view / system-server / system-profile-settings-state 全量测试 + 更新 acceptance.md 回归项与 notes.md）。

## 2026-08-05（Task 6 完成，需求全部落地）

### 当前 Task

Task 6：回归与文档 — 已完成，需求全部 6 个 Task 收尾

### 已修改文件

- docs/specs/2026-08-05-configurable-team-order-guard-multiplier/acceptance.md（回归 5 项全部勾选已验证）
- docs/specs/2026-08-05-configurable-team-order-guard-multiplier/notes.md（风险点处置与测试缺口补齐记录）

### 已运行命令

- `node --test work/team-order-experience-history.test.mjs work/order-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-queue-dashboard-view.test.mjs work/system-public-app.test.mjs work/system-team-order-archive-view.test.mjs work/system-team-order-artifacts.test.mjs work/system-profile-store.test.mjs work/system-profile-settings-state.test.mjs`：**314 pass 0 fail**
- `node --test work/system-server.test.mjs`：**29 pass 0 fail**
- 合计 **343 pass 0 fail**，无回归

### 当前结论

需求全部落地：
- Task 1：核心计算 guardMultiplier 参数化（experience-settlement.mjs 常量/校验 + team-order-experience-history.mjs）
- Task 2：设置持久化（profile-store 三件套，非法 merge 400 / normalize 回退 2）
- Task 3：运行时侧读取与计算接入（dryrun 本地设置 + readTeamOrderGuardMultiplier 注入模式）
- Task 4：状态透出 residentBoard（teamOrderGuardMultiplier / teamOrderGuardExp / accountHistoricalMaxTeamExp）
- Task 5：控制台展示与修改入口（倍数输入框 + "历史最高 X × 倍数 Y = 守卫 Z"）
- Task 6：全量回归 343 pass 0 fail，文档收尾

默认倍数 2 时行为与现状完全一致；0 表示不设守卫空间；非法输入控制台不提交、设置侧 400/回退。人工验收项（启动 system 服务实际操作）仍待用户执行，见 acceptance.md。

### 下一步

等待用户执行人工验收（acceptance.md 人工验收 3 项）：启动 system 服务 → 组团设置区查看守卫输入框与展示 → 改倍数 3 保存并刷新 → 观察运行日志 teamOrderExperienceTriggerDecision 使用新倍数。

## 2026-08-05（bug 修复：守卫值不随倍数实时更新）

### 当前 Task

用户反馈：改倍数后控制台显示“历史最高 893860 × 0.02 = 89386”不实时更新，并要求同时核查循环任务真实策略。

### 根因分析（只读侦察）

- **运行时真实策略确认正确，无需修改**：
  - settings API 双写（profileStore + runtimeSettingsStore）→ runtime/settings/{profileId}.json 已含 teamOrderGuardMultiplier: 0.02 ✓
  - dryrun 每轮 readProfileAutomationSettings() 实时读文件（inspect-garden-dryrun.mjs L243-268），evaluateExperienceTrigger（L5445）/ capability（L5933、L5944）实时调用 readTeamOrderGuardMultiplier() ✓
  - 实际运行证据：runtime/status/2088412652822060/order-status.json 的 residentBoard.teamOrderGuardExp = 17877.2（= 893860 × 0.02）✓
- **控制台显示滞后**：buildTeamOrderSettingsView（app.js）中倍数取自本地 profile.settings（改后立即生效），守卫值取自 residentBoard.teamOrderGuardExp（order-status.json 状态，dryrun 30~58s/轮写入 + 前端 5s 轮询拉取）→ 改倍数瞬间显示“新倍数 + 旧守卫值”混合值。

### 已修改文件

- work/system/public/team-order-view.js（新增 computeTeamOrderGuardExp：历史最高 × 倍数本地计算，null/非法回退）
- work/system/public/app.js（buildTeamOrderSettingsView 改用 computeTeamOrderGuardExp 本地实时计算守卫值）
- work/system-team-order-view.test.mjs（新增 computeTeamOrderGuardExp 测试 8 断言）

### 已运行命令

- `node --test work/system-team-order-view.test.mjs work/system-queue-dashboard-view.test.mjs work/system-public-app.test.mjs work/system-upper-dashboard-view.test.mjs`：**49 pass 0 fail**（先红灯后转绿）
- 全量相关回归（11 文件）：**324 pass 0 fail**；system-server 单独：**29 pass 0 fail**；合计 **353 pass 0 fail**

### 当前结论

守卫值改为前端本地实时计算（历史最高 × 倍数，与运行时触发决策算法一致），改倍数后立即显示新守卫值，不再依赖状态刷新；运行时真实策略经核查始终实时读文件，无问题。

### 下一步

等待用户人工验收；若控制台已部署新代码，可直接改倍数验证显示实时更新。


