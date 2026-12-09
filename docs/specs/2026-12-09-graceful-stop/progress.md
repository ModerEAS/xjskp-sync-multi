# 进度记录

## 2026-12-09（子代理 graceful-stop）

### 第一阶段：Draft（已完成）

- 只读侦察停止链路 + 写出 spec/tasks/acceptance/notes（本目录 5 份文档）
- 未改任何业务代码；任务板 task-56

### 第二阶段：Frozen 后实现（本次）

**状态：代码完成；联合回归 143/143 全绿；dryrun 补丁待 integrator 应用；人工验收未做。**

#### 已完成的 Task（对应 tasks.md）

| Task | 状态 | 证据 |
| --- | --- | --- |
| T1 `automation-errors.mjs` 动作边界 | ✅ | `automation-errors.test.mjs` 6/6 |
| T2 `automation-inflight.mjs` | ✅ | `automation-inflight.test.mjs` 10/10 |
| T3 dryrun 补丁 | ✅（待 integrator 应用） | `runtime/tmp/dryrun-patch/graceful-stop.md` |
| T4 分阶段停止 | ✅ | `system-process-manager-stop-phases.test.mjs` 6/6（三阶段 3 条 + waitForDrain 边界 3 条）+ `system-process-manager.test.mjs` 15/15 |
| T5 参数与停止报告 | ✅ | 同上 + `runtime/system/last-stop.json` 断言 |
| T6 控制台退出收尾 + /api/runtime | ✅ | `system-server.test.mjs` 15/15（含 3 条新用例） |
| T7 打包登记 | ✅ | `runtime/tmp/pkg/graceful-stop.txt`（写 `automation-inflight.mjs`） |
| T8 回归 + 交接文档 | ⚠️ 部分 | 见下「未完成」 |
| T9 9905 实机 | ⛔ 未做 | 需 lead 安排，铁律不连账号 |

#### 已运行命令（关键，全部用 `bin\node\node.exe`）

```text
--check 11 个改动文件                     全部通过
--test automation-errors.test.mjs          6/6
--test automation-inflight.test.mjs        10/10
--test system-process-manager.test.mjs          15/15
--test system-process-manager-stop-phases.test.mjs 6/6（不依赖 dryrun，他人改 dryrun 期间也能跑）
--test system-server.test.mjs              15/15
--test runtime-artifact-baseline.test.mjs  4/4（lead 要求）
runtime/tmp/_missing2.mjs                  我的新模块 0 命中（6 个可疑模块全是别人的）
```

#### 未完成 / 阻塞

1. **回归**：第一次批量回归被他人半成品（experience-guard 拆分）挡住 8 个文件；
   对方修好后**最终联合回归 143/143 全绿**（9 个进程管理测试文件 + 3 个停止测试文件 + 4 组专项）。
2. **dryrun 补丁应用**：`createStopGuardedWs` 已搬到 `work/automation-session-ws.mjs`，
   补丁按新位置写好了 4 个 Hunk，等 integrator。
   未应用前：真实自动化「发请求前落盘、启动恢复」还没生效。
3. **界面「正在收尾」提示**：本轮未做（lead 允许拆后续小任务），数据接口已就绪
   （`/api/runtime.stop` / `inflightRecovery`）。
4. **9905 实机**：未做。

#### 与计划的差异（如实）

- spec 预估「新增代码文件 3 个」，实际 **4 个**：三阶段用例原计划塞进 `system-process-manager.test.mjs`，
  会让该文件到 740 行（AGENTS §7 测试文件 >700 应拆分），所以单独拆成
  `work/system-process-manager-stop-phases.test.mjs`（6 条）。主测试文件反而回到 609 行。

#### 本阶段自我记录（如实）

- 第一版给 `waitForDrain` 传了测试注入的固定时钟（`now`），导致「时间是冻住的」→ 等待永不超时、测试挂死；
  已改成用真实 `Date.now()` 计时，报告里的 `at` 仍用注入时钟。
- 最初的 `automation-stop.test.mjs` 契约测试提醒我**不要扩展停止文件格式**；实现全程未改该契约。

---

## 2026-12-09 补做：界面「正在收尾」提示（子代理 stop-ui-hint）

### 背景

优雅停止让「点停止」变成「先把手上这条请求做完再停」（有在途请求时最长约 30 秒）。
上一轮后端已就绪，但界面什么都没显示 —— 用户点停止后按钮转圈 30 秒，会以为卡死。
本轮只做**纯前端显示**，不改后端、不改停止逻辑、不新增任何后端接口。

### 数据来源（全部是现成的）

- `state.pendingAction`：点击停止的时刻（本轮补上 `startedAt`），用来判断是否已超过约 30 秒；
- `/api/runtime` 的 `inflightRecovery`（`count` / `last`）：上次崩溃/强杀遗留的在途请求归档摘要。

### 改动文件

| 文件 | 内容 |
| --- | --- |
| `work/system/public/app-messages.js` | 新增 `buildStopPendingHint` / `buildInflightRecoveryHint`（纯函数，文案在此集中）；`setPendingAction` 记录 `startedAt`；点击停止的 toast 改成「正在收尾，最多约 30 秒…」 |
| `work/system/public/app-render.js` | `renderTask` 把 `state.pendingAction` 与 `state.runtime.inflightRecovery` 接进渲染参数（`stopHint` / `inflightHint`） |
| `work/system/public/upper-dashboard-view.js` | 任务面板渲染器新增两行提示节点的增量 patch（`patchHintLine`，隐藏时不改文案/配色） |
| `work/system/public/index.html` | 任务面板工具栏下方新增 `stopPendingHint`、`inflightRecoveryHint` 两个 `<p>` |
| `work/system/public/styles-base.css` | 复用既有行内提示条外观：把 `.game-data-sync-feedback` 的 4 组规则扩成三选择器共用，不新建视觉体系 |
| `work/system-stop-hint.test.mjs`（新增） | 6 条：文案/30 秒边界、点击记录时间与结束消失、归档提示文案、渲染器增量更新与零写入、renderTask 接线、样式复用与 HTML 节点存在 |

### 运行结果（`bin\node\node.exe`）

```text
--test work/system-stop-hint.test.mjs                          6/6 通过
--test system-public-app*.test.mjs + system-ui-copy + queue-dashboard*.test.mjs
       + system-server.test.mjs + system-upper-dashboard-view.test.mjs
                                                               151/153 通过
      红 2 条均为**既有红**（与本改动无关，任务说明里已列明不许修）：
        ① T5 connects ordinary contents…（缺 docs/specs/2026-08-03-console-static-structure-incremental-updates/tasks.md）
        ② console moves the editable experience guard fields…（既有单行写法断言）
npm run typecheck（= node tools/typecheck.mjs）               致命 0 处 / 基线 0，通过
```

### 未做 / 待人工确认

1. **界面实机截图未做**：本次铁律不允许启停 43722 端口，因此没有在真实控制台里点停止看效果（人工验收步骤见 acceptance.md §3）。
2. 「收尾超时」文案的切换精度跟随 5 秒轮询：即 30 秒后最多再等 5 秒才翻成「收尾超时，正在强制停止」（不加定时器，避免把模块级可变状态搬进拆分模块，见 AGENTS §18.12）。
3. `inflightRecovery` 提示为「只要归档目录里有记录就一直显示」，没有做「我知道了」关闭按钮；如觉噪音，下一轮再加按时间忽略。

