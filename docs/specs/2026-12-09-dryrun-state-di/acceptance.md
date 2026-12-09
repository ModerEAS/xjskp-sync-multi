# 验收记录：dryrun 状态依赖注入化

> 自动验收 / 人工验收分开记。未验证的绝不标通过。

## DI-1（福利宝箱冷却表）

### 自动验收（全部实测）

| 验收项 | 命令 | 结果 |
| --- | --- | --- |
| 验收集红名零变化 | `node --test --test-name-pattern=runGardenCycle work/inspect-garden-cycle.*.test.mjs` | ✅ 154 / 136 / 18，新增 0 / 消失 0 / 顺序一致 |
| 全量红名零变化 | `node --test work/inspect-garden-cycle.*.test.mjs` | ✅ 225 / 198 / 27，新增 0 / 消失 0 / 顺序一致 |
| 专项用例 | `node --test work/benefit-box-line.test.mjs` | ✅ 6 / 6 |
| 领域回归 | `benefit-box-state` + `system-action-log` + `runtime-setting-resolvers` + 新增用例 | ✅ 40 / 40 |
| 打包闭包 | `system-package-plan.test.mjs` | ✅ 7 / 7 |
| 运行期产物基线 | `runtime-artifact-baseline.test.mjs` | ✅ 4 / 4 |
| 游戏接口契约 | `automation-game-contract.test.mjs` | ✅ 6 / 6 |
| 类型门禁 | `node tools/typecheck.mjs` | ✅ 致命 0 / 基线 0 |
| 语法检查 | `node --check` 4 个文件 | ✅ 4 / 4 |
| 反向对照 | 移出 `work/automation-state.mjs` | ✅ 1/0/1（全红）→ 移回 6/6 全绿 |
| 对外导出数 | `import("work/inspect-garden-dryrun.mjs")` | ✅ 仍 50 个 |
| 循环依赖 | 静态遍历 work/*.mjs import 闭包 | ✅ 无 |

### 人工验收（未做）

- ❌ **实机验证未做**。本批是纯内部重构（不发任何新请求、不改任何默认值、冷却毫秒数不变），
  按 §18.5「未跑过真机的功能不进生产」——但本批不涉及新功能，只在既有链路上把全局变量改成参数。
  若 lead 要求实机，需在 9905 上跑一次 once 观察 `benefitBoxReceiveError` 与 `benefitBoxActionFailed` 日志字段是否与改前一致。

### 未验证 / 已知缺口

- 多账号共用同一份状态的口径**未被测试覆盖**（现状是所有账号共用一份 `automationState`，与改前的全局变量语义一致，但没有对应用例）。
- 崩溃重启后冷却清空的行为**未被测试覆盖**（现状：内存态，重启即清，与改前一致）。

## DI-2（里程碑档位冷却表 + 每日任务两处状态）

### 自动验收（全部实测，两次写盘各跑一遍）

| 验收项 | 命令 | 第一次写盘（里程碑） | 第二次写盘（每日任务） |
| --- | --- | --- | --- |
| 验收集红名零变化 | `node --test --test-name-pattern=runGardenCycle work/inspect-garden-cycle.*.test.mjs` | ✅ 154 / 136 / 18，新增 0 / 消失 0 / 顺序一致 | ✅ 154 / 136 / 18，同上 |
| 全量红名零变化 | `node --test work/inspect-garden-cycle.*.test.mjs` | ✅ 225 / 198 / 27，新增 0 / 消失 0 / 顺序一致 | ✅ 225 / 198 / 27，同上 |
| 专项用例 | `node --test work/order-milestone-line.test.mjs` / `work/daily-task-line.test.mjs` | ✅ 5 / 5 | ✅ 8 / 8 |
| 领域回归 | 两份专项用例 + `benefit-box-line` + `daily-task-state` + 既有里程碑测试 | ✅ 17 / 17 | ✅ 39 / 39 |
| 打包闭包 | `system-package-plan.test.mjs` | — | ✅ 7 / 7（DI-2 合计 17 / 17） |
| 运行期产物基线 | `runtime-artifact-baseline.test.mjs` | — | ✅ 4 / 4 |
| 游戏接口契约 | `automation-game-contract.test.mjs` | — | ✅ 6 / 6 |
| 类型门禁 | `node tools/typecheck.mjs` | ✅ 致命 0 / 基线 0 | ✅ 致命 0 / 基线 0 |
| 语法检查 | `node --check` | ✅ 5 / 5 | ✅ 6 / 6 |
| 反向对照 | 移出 `work/automation-state.mjs` / `work/daily-task-line.mjs` | ✅ 2/0/2（全红）→ 移回 11/11 全绿 | ✅ 1/0/1（全红）→ 移回 8/8 全绿 |
| 对外导出数 | `import("work/inspect-garden-dryrun.mjs")` | ✅ 仍 50 个 | ✅ 仍 50 个 |
| 打包清单同步 | `node runtime/tmp/merge-pkg.mjs` | ✅ closure +1 / package.json +1 | ✅ closure +1 / package.json +1 |

### 人工验收（未做）

- ❌ **实机验证未做**。本批与 DI-1 同性质：纯内部重构（不发任何新请求、不改任何默认值、
  冷却与节流毫秒数一字未动），只在既有链路上把两个全局变量改成参数。
  若 lead 要求实机，需在 9905 上跑一次 once，观察 `dailyTaskEnterSkip` / `dailyTaskActionFailed` /
  `orderMilestoneActionFailed` 三类日志字段是否与改前一致。

### 未验证 / 已知缺口

- `autoHandleDailyTasks` 走「进入失败」分支时**只打日志、不写冷却**（原行为如此，本批未改）。
  这意味着如果进面板连续失败，只有 5 分钟节流在挡，而不是 10 分钟冷却。**属于原设计，已记录不改**（§18.4）。
- 每日任务专项用例只覆盖「当日任务数据」与「隔日数据」两种同步包形状，
  未覆盖 `taskTot.dly` 完全缺失、`score` 缺失（走自算下限）等稀有形状——这些由既有 `daily-task-state.test.mjs` 覆盖。
- 多账号共用同一份 `automationState` 的口径仍未覆盖（与 DI-1 相同）。
