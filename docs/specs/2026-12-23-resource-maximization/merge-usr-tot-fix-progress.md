# oi.bd 绝对值与 oi.bi/bo 展示增量去重修复：进度与验收说明

- 日期：2026-12-24（Asia/Shanghai）
- 任务树：`tree-4d8edd577e4b1db5` / 团队任务 `task-147`
- 执行：`merge-usr-tot-fix`
- 状态：**代码、聚焦测试、相关回归与门禁完成；未实机验证**
- 边界：仅在 `main` 工作，未建 worktree、未切换分支；未 `git add/commit/push`；未启动或停止控制台、未连接账号、未运行 once、未修改 `runtime` 或账号设置，未触碰主号。

## 1. 问题与依据

依据 `pearl-accounting.md`：官方客户端处理 `$usrTot.oi` 时只把 `bd` 作为绝对值写回背包（`_updateBag`）；`bi`/`bo` 是物品变化展示量，不再叠加到余额。工具原实现却按「`data.bag` 绝对值 → `itemAddChg` 增量 → `oi.bd` 绝对值 → `oi.bi`/`oi.bo` 增量」顺序合并：同一次响应中某物品同时出现在 `oi.bd` 与 `oi.bi`/`oi.bo` 时，展示量会被重复计入。

合成输入（非原始回包，只用于复现合并问题）：基础珍珠 7700，`$usrTot.oi = { bd: { 1006: 7940 }, bi: { 1006: 240 } }`：

| 结果 | 数值 | 说明 |
| --- | ---: | --- |
| 修复前本地余额 | 8180 | 先设 7940，再把展示增量 240 加上，虚增 240 |
| 修复后本地余额（预期） | 7940 | 只采用 `bd` 绝对值；这次改动不主张 7940 已被实机证实 |

## 2. 改动

1. `work/garden-state-merge-base.mjs`（`mergeUsrTot`）
   - 新增 `oiBdItemIds = itemIdsInMaps(updateUsr.oi?.bd)`。
   - 遍历 `oi.bi`、`oi.bo` 时，若 `String(id)` 已在本响应的 `oi.bd` 中则跳过该展示增量。
   - 仅跳过同一响应里同时被 `bd` 覆盖的物品；其他逻辑（`data.bag`、`itemAddChg`、纯 `bi`/`bo`、纯 `bd`）未改。
2. `work/garden-state.test.mjs`：新增 6 条回归用例（均经 `mergeGameSync` 入口）：
   - 同一嵌套 `$usrTot.oi` 内 `bd[1006]=7940` + `bi[1006]=240`：期望 7940，修复前实际 8180。
   - 同一嵌套 `$usrTot.oi` 内 `bd[300808]=1` + `bo[300808]=-1`（基础 2）：期望 1，修复前实际 0。
   - 根级 `oi.bd[1006]=7940` + 嵌套 `$usrTot.oi.bi[1006]=240`：期望 7940，修复前实际 8180（覆盖 `getUsrMergeUpdate` 汇总根级/嵌套 `oi` 的路径）。
   - 同一响应 `bd[1006]=7940`、`bi[1006]=240`、`bi[23015]=2`（基础 5）：珍珠 7940、其它物品 7，确认不被全面跳过。
   - 纯 `bi`-only：基础 7700 + `bi[1006]=240` → 7940（始终通过，守住原有增量语义）。
   - 纯 `bd`-only：基础 7700 + `bd[1006]=7940` → 7940（始终通过，守住原有绝对值语义）。
3. `docs/specs/2026-12-23-resource-maximization/merge-usr-tot-fix-progress.md`：本文件。

## 3. 测试与门禁

| 命令 / 范围 | 结果 |
| --- | --- |
| 改动前基线 `node --test work/garden-state.test.mjs` | 原有 19 条通过 |
| 先加测试、未改实现时（TDD 红灯） | 25 条中 4 条按预期失败（`bd+bi` 实际 8180/期望 7940；`bd+bo` 实际 0/期望 1；根级 `bd`+嵌套 `bi` 实际 8180/期望 7940；混合响应 8180/期望 7940），2 条纯 `bi` / 纯 `bd` 边界通过 |
| 修复后 `node --test work/garden-state.test.mjs` | **25 / 25 通过，0 失败** |
| 相关套件：`work/garden-state.*.test.mjs` + `work/pearl-state.test.mjs` + `work/inspect-garden-cycle.pearl-*.test.mjs`（11 个文件） | **107 条：106 通过，1 失败**。失败为既有红 `runGardenCycle rechecks free speed-up after mid-cycle actions even without watering`（实际请求序列缺 `gs.shopCultivate.enter`，单独运行也失败；见 `docs/specs/2026-12-09-project-slim-modules/known-red-baseline.md:82`，与本次 `oi` 合并改动无关） |
| 其余使用 `mergeGameSync` 的 11 个相关测试文件（noble-starvation、special-order-explicit-task、waterwheel-state、team-order-runner-*） | **129 / 129 通过** |
| `npm run typecheck` | 通过；致命（TS2304/TS2552/TS2307/TS2305/TS2724/TS2614）0 处，基线 0 |
| `npm run check`（check-all） | 通过；699 个文件 `node --check` 全通过，类型门禁致命 0 处 / 基线 0 |

原有用例继续覆盖并全部通过：`data.bag` 绝对值、`itemAddChg`（直接 itemMap 与 `itemAddRcdList`、去重与扣减到 0）、`oi.bi`/`oi.bo` 与 `itemAddChg` 去重、`oi.bd` 单独绝对值、经验相关解析和 `mergeExperienceSync`。

## 4. 未验证与残余风险

- **仍未验证权威余额。** 本轮没有原始回包，`7700`、`7940`、`240` 只是对账文档中的合成复算输入；修改后只是让本地合并规则与官方客户端语义一致，不能把 7940 当作服务端已确认余额。需原始 `$usrTot.oi` 回包或独立只读余额确认后才能把本轮收益从「待确认」改记为 240。
- 上一轮（04:06）本地可能多计的 200 属于历史账务修正，本次未改任何持久化状态或账本数据。
- 本次边界不允许实机验证；因此只完成了纯内存/单元测试与静态门禁，没有执行任何游戏请求。
- 未发现与本次改动相关的新增风险；已知的 1 条常规周期红与本次无关。

## 5. 结论与下一步

- `task-147` 的代码修复与最小回归测试已完成：同一次响应中 `oi.bd` 与 `oi.bi`/`oi.bo` 对同一物品不再重复计入；纯 `bi`（或 `bo`）增量、纯 `bd` 绝对值、`data.bag`、`itemAddChg` 和其它物品的既有语义保持。
- 下一步（由主线安排、另行授权）：用测试号受控核实一次原始回包或独立余额，确认 `$usrTot.oi.bd[1006]` 是否确为 7940、`bi[1006]` 是否为展示量；随后再决定是否按对账文档修正 04:06 本地多计的 200。本任务未执行这些实机步骤。
