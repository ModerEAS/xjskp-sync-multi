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
