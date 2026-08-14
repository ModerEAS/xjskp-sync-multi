# 不确定点与风险（含 2026-08-06 三次复核）

## 2026-08-12 冻结补充

- 第 5 项前置边界已固化，主文件基线为 12,185 行。
- 逐行确认 `normalizeWaterDropAuthority` 到 `mergeAuthoritativeWaterDropSync` 并非完整纯函数簇：包含 `Date.now`、`console.log`、`mergeLandSync`、`getWaterDropStatus`、`readOwnItemValue` 等依赖，因此 Increment 1 不抽取该簇。
- 可安全迁移的是水滴展示/流转格式化：`decorateWaterDropStatus`、`compactWaterDropSnapshot`、`buildWaterDropFlow`、`buildLoopRefreshWaterDropFlow`。
- 本增量坚持“新模块不得 import 主文件”；顶层新模块必须显式加入 `WORK_FILES`。

## 2026-08-12 Increment 2 依赖结论

- `getAutoSubmitOrderActions`、`getAutoSubmitCustomerOrderActions`、`getAutoSubmitPalaceOrderActions` 已由 `order-state.mjs` 导出。
- `describeCustomerOrderAction` 已由 `run-history.mjs` 导出，`formatDateTime` 已由 `status-format.mjs` 导出。
- `runHistory` 是主会话所有的可变对象，只允许作为函数参数传入新模块。
- `writeStatusArtifacts` 继续由主入口所有并注入，避免复制重试/原子写语义和形成循环依赖。
- 抽取后 `logOrderStatusParsed` 仍在主入口拥有状态汇总和日志顺序；新模块只负责 payload 构造与落盘。
- 全量回归期间发现的 Profile 设置键漂移属于既有并行功能，修复限定为客户端规范键和测试动态数量断言，不并入订单文档职责。

## 2026-08-12 Increment 3 子代理审计结论

- 最低风险候选为 `sleepSync` + `isRetryableRenameError` + `writeStatusArtifacts`：仅依赖同步 fs 和 options，预计主文件净减约 55 行。
- 顶层新模块必须同时加入 `package.json` precheck、`package-green.mjs` 的 `WORK_FILES` 和 `system-package-plan.test.mjs` 的显式断言。
- worker 对 `fs.writeFileSync/renameSync` 的拦截按路径工作，不依赖函数定义所在模块，抽取后仍保持兼容。
- 水滴权威簇不可原样整搬；后续应让纯核心返回事件，由主文件薄包装器保持原日志顺序，并显式冻结 `Date.now` 和 `getWaterDropStatus` 时钟。

## 2026-08-12 测试可靠性补充

- Fake DOM 写记录不得直接用 `assert.deepEqual` 比较完整节点对象；节点经 `ownerDocument.writes` 与父子关系形成巨大双向图，断言失败时差异序列化可耗尽 Node heap。
- 测试断言应把节点归一化为稳定 ID/`data-*` 字段后比较，既保留精确失败信息，也避免 OOM 掩盖真实差异。
- 对正式 runtime 的测试隔离审计目前没有发现越界路径；若后续建设统一测试启动器，可再增加“临时根目录 + 随机端口 + 正式 runtime 前后只读指纹”作为纵深防御，但不应把任务外并发状态变化误判为测试副作用。

## ⚠️ 三次复核新增/修正的结论（2026-08-06）

### 修正 1：打包清单不是"逐文件显式"，新模块会自动打进绿色包（推翻了此前的风险假设）

`package-green.mjs`（90-120 行）的打包范围实际是：

- `WORK_FILES`：**显式列出的 work/ 顶层文件**（含 `inspect-garden-dryrun.mjs`、`status-format.mjs` 等，不含 `.mjs` 后缀动态发现）；
- `discoverWorkDataFiles`：仅匹配 `DATA_PATTERNS`（数据文件）；
- `discoverRelativeFiles(work/system)`：遍历**整个 `work/system/`** 目录；
- `WORK_DIRECTORIES`：遍历指定子目录。

**关键**：如果新模块放在 `work/` 顶层（如 `work/status-format-html.mjs`），它**不在** `WORK_FILES` 显式清单里 → **不会自动打进绿色包** → 绿色包运行时 `import` 失败。如果放在 `work/system/` 下，则自动包含。

→ 原"打包清单遗漏"风险**仍然存在但更精确**：**顶层新模块必须显式加入 `WORK_FILES`**；放 `work/system/` 则自动带上。这是 Task 1/2 验收的硬项。

### 修正 2：`writeStatusArtifacts` 是"既有导出 + 无共享状态"，可作为新模块的落盘注入，不构成阻塞

- 定义 1143-1194：纯局部变量 + `options.fsModule`（默认 `fs`）+ `isRetryableRenameError` + `sleepSync`，**无共享单例**；
- 已在文件尾部导出块中（`export { ... writeStatusArtifacts }`）；
- 新模块可用 `options.fsModule` 或直接 import 原文件的 `writeStatusArtifacts` 落盘（worker 拦截按 `STATUS_*_PATH` 路径匹配，与模块位置无关）。
- 注意：`isRetryableRenameError`/`sleepSync` 是原文件内部函数，若新模块要复用，需一并迁移或注入。

### 新问题 1：`status-format.mjs` 已导出 `formatDuration`，`fmtDuration` 只是别名，重复外抽无收益

- `status-format.mjs` 已导出：`formatDateTime`、`formatDuration`、`formatWanNumber`、`formatAccountLevelProgress`、`loadFlowerNameMap`、`flowerName`、`formatFlowerLabel`。
- `inspect-garden-dryrun.mjs` 的 `fmtDuration(ms)` 内部就是 `formatDuration(ms)`（8833）；`formatMaturitySeconds`/`formatPlainSeconds` 也调用 `formatDuration`。
- **结论**：Task 1 若抽 `fmtDuration`/`formatMaturitySeconds`/`formatPlainSeconds` 到新模块，它们依赖 `formatDuration`——但 `formatDuration` 已从 `status-format.mjs` 导出，新模块直接 import `status-format.mjs` 即可，**不会产生循环依赖**。**真正能干净外抽的是 `escHtml`/`mdCell`（不依赖 status-format，纯字符串）+ 2 个 duration 别名**。收益比预估更小（约 100-150 行）。

### 新问题 2：`escHtml`/`mdCell` 若外抽，原文件需加 import——新增"顶层循环依赖"风险点

`escHtml`/`mdCell` 被原文件 140+22 处调用。抽走后原文件顶部加 `import { escHtml, mdCell } from "./status-format-html.mjs"`。**这使原文件 import 新模块 + 新模块（若 import 原文件）= 循环依赖**。但本方案中新模块**只 import `status-format.mjs`（无环）**，所以无环。**风险点必须固化为硬约束：新模块禁止 import 原文件**。

### 新问题 3：`decorateWaterDropStatus` 等被多簇复用，不能"整簇搬"（三次复核再次确认）

- `decorateWaterDropStatus`（2598）：5 处引用，含 `runGardenCycle` 10452、`printSummary` 11047 —— 状态簇外；
- `buildWaterDropFlow`（3 处）、`decorateFlowerRows`（2648）、`decoratePlantingBlocker`（10834/10848）、`plantingBlockerReasonText`（10717/10761/10829/10843）、`compactFmlLandRows`（3966/5003）—— 全部状态簇外。
- 与二次斟酌结论一致：**不能只按"writeStatusDocuments 内部调用"搬**。

### 新问题 4：水滴权威簇需要更精确的清单，才能确认"无副作用、可独立"

三次复核尚未逐行核对该簇每个函数体内是否有 `fs`/`console`/`Date`/`process.env` 副作用。虽然函数名暗示纯状态变换，但**在实现前必须逐行核对**（见 tasks.md 的硬约束）。若发现个别函数依赖 `logWaterDropBaselineEvent`（内部 `console.log`）等副作用，需拆分"纯函数"与"日志函数"。

---

## 二次斟酌新增的核心风险（2026-08-06，保留）

### 1. 原 Task 1"整簇搬走 writeStatusDocuments"方案被否定

- 35 个计划抽取函数中，多数被状态簇外复用（escHtml 12 处、buildWaterDecision 6 处、decorateWaterDropStatus、buildWaterDropFlow、decoratePlantingBlocker、plantingBlockerReasonText、compactFmlLandRows、decorateFlowerRows 等）；
- 结构性矛盾：`writeStatusDocuments` 依赖主循环内部配置函数（`getPlantWaterRefillContext`、`getStatusMode`、`getMaterialShopMidnightRefreshOptions`、`getFmlLandScanIntervalMs`、`getPearlMaxHiresPerCycle`、`getPearlHireItemReserveCount`、`getOrdinaryResidentAutoSubmitSetting`、`getCyclicStoryAutoSubmitSetting` 等 8+ 个）——若新模块 import 原文件则违反"新模块不得 import 原文件"，若全迁则改动面失控。**主簇拆分结构性冲突，放弃**。

### 2. 入口路径与打包契约

- `process-manager.mjs`、`runtime-lock.mjs`、`package-green.mjs` 按 `work/inspect-garden-dryrun.mjs` 识别/启动/打包；
- `automation-worker.mjs` 用 `await import("../inspect-garden-dryrun.mjs")` 且只取 `runAutomationSession`；
- → 原文件必须**始终存在且是唯一入口**，拆分只能"往里藏"，不能"往外拆成入口"。

### 3. `writeOrderStatusDocument`（2686-2729）是更干净候选

纯 JSON 落盘，依赖 `getAutoSubmit*`/`describeCustomerOrderAction`/`formatDateTime`/`writeStatusArtifacts`，不用 escHtml/mdCell。但依赖 `getAutoSubmit*`（原文件内部）→ 需构造参数注入或先抽 `getAutoSubmit*`。**未解决"新模块 import 原文件"前不可直接做**。

### 4. worker 状态写拦截按路径匹配，与模块位置无关（好消息）

`automation-worker.mjs` 的 `installAsyncStatusArtifactWriter` monkey-patch `fs.writeFileSync/renameSync`，按 `STATUS_*_PATH` 目标路径匹配。新模块只要用相同 `.tmp` + rename 落盘模式即被拦截，**不构成拆分障碍**。

### 5. `schemas` 顶层执行（730 行 `const schemas = extractSchemas()`）

`extractSchemas` 文件加载时立即 `fs.readFileSync(schemaGameJsPath)`。若相关代码被搬走，新模块必须能拿到 `schemaGameJsPath`（环境变量），否则模块加载即崩。**拆分时需确保环境依赖完整**。

### 6. 其他超大文件（系统性）

`order-state.mjs` 1,651、`team-order-runner.mjs` 2,584、`team-order-archive.mjs` 1,102、`experience-settlement.mjs` 1,003、`app.js` 2,060、`styles.css` 2,119、`process-manager.mjs` 1,741。只拆主文件不根治，需明确本次范围。

---

## 三次复核后最可行的路径（按风险从低到高）

1. **Task A：`escHtml`/`mdCell` 外抽**到 `work/status-format-html.mjs`（或并入 `status-format.mjs`），新模块只 import `status-format.mjs`（无环）。收益约 100-150 行，零行为风险。
2. **Task B：水滴权威纯函数簇**抽到 `work/water-drop-authority.mjs`——实现前必须逐行核对无副作用。
3. **Task C：`writeOrderStatusDocument`**——需先解决 `getAutoSubmit*` 依赖解耦，评估不过则放弃。
4. **Task D：分区注释 + 模块摘要兜底**。
5. **Task E：文档收尾**。

## 需要用户确认的问题（三次复核后）

- 是否接受"收益很小（每次 ~100-300 行）但零风险"的低风险增量路径？若期望"显著缩小 11,907 行"，则需接受更高的循环依赖处理成本（重构配置读取层 / 依赖注入），是另一个量级的工作。
- 是否同意新模块**放 `work/system/` 下自动打包**，或**放 `work/` 顶层并手工加入 `WORK_FILES`**？默认建议放 `work/` 顶层 + 显式加入清单（更贴近现有 `*-state.mjs` 布局）。
- 是否同意本次范围**仅主文件**，不扩到 `order-state`/`team-order-runner`/`process-manager` 等？

## 原记录保留（略）

（二次斟酌的详细函数引用表、结构性矛盾分析见上一版，此处已合并。）

## 测试缺口（更新）

- 对 `writeStatusDocuments` 本身无直接单元测试；若改走低风险路径，测试缺口变为"为 `work/status-format-html.mjs` 新增 escHtml/mdCell 单元测试 + 为水滴权威簇新增纯函数测试"。
