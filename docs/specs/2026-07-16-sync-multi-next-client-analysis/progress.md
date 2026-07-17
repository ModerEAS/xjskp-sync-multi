# xjskp-sync-multi-next 安全副本与客户端源码解析进度

Status: Frozen
Date: 2026-07-16

## 2026-07-16：Draft 需求设计

当前 Task：需求侦察、方案比较和设计确认。

已完成：

- 只读检查 `xjskp-sync-multi` 目录结构和体积。
- 确认当前没有其他 `xjskp-sync-multi*` 副本。
- 确认 `runtime` 约 758 MiB，不能进入安全副本。
- 确认 `game.js` 为 9,237,472 字节的单行压缩代码。
- 初步提取客户端控制器、界面、`gs.*` 接口和配置表标识，确认客户端业务范围远大于现有自动化。
- 比较仅格式化、仅定向提取和混合解析三种方案。
- 用户批准混合解析方案。
- 用户纠正文档分类基准：必须按客户端实际业务，不得按现有自动化业务拆分。
- 用户批准客户端事实层优先、自动化对照层独立的修订设计。
- 用户批准副本安全、错误处理、测试和验收边界。
- 写入本 Draft 需求目录。

已修改文件：

- `docs/specs/2026-07-16-sync-multi-next-client-analysis/spec.md`
- `docs/specs/2026-07-16-sync-multi-next-client-analysis/tasks.md`
- `docs/specs/2026-07-16-sync-multi-next-client-analysis/acceptance.md`
- `docs/specs/2026-07-16-sync-multi-next-client-analysis/progress.md`
- `docs/specs/2026-07-16-sync-multi-next-client-analysis/notes.md`

已运行的只读检查：

- 目录和文件体积统计。
- `git log -5 --oneline --decorate`。
- 当前需求目录和历史设计文档盘点。
- 对 `game.js` 执行控制器、界面、接口和配置表标识的只读正则侦察。

测试与验证：

- 本阶段没有运行业务实现测试，因为 Draft 阶段禁止实现。
- 当前会话前序只读基线显示 `npm run check` 通过。
- 当前会话前序测试基线存在 6 个珍珠雇佣保留量相关失败，已记录到 spec 和 notes。
- 未创建 `xjskp-sync-multi-next`。
- 未修改 `xjskp-sync-multi`。
- 未启动控制台或真实账号。

当前结论：

- 需求设计已获得分段批准。
- 用户已完成文档审阅并于 2026-07-16 明确确认 `Frozen`。
- 下一步只制定并执行 Task 1“建立源目录基线并创建安全副本”的实施计划。
- Task 1 完成后停止，等待用户复核，不进入 Task 2。

## 2026-07-16：需求冻结

当前 Task：Task 1 实施计划编写。

已完成：

- 将五份需求文档状态同步为 `Frozen`。
- 重新读取 `spec.md`、`tasks.md`、`acceptance.md`、`progress.md` 和 `notes.md`。
- 只读确认当前安全复制范围为 144 个文件、158,530,404 字节。
- 明确排除 `work/game-secrets.json`，保留凭据管理程序和重置脚本。
- 明确 Task 1 不修改包名、端口、发布目录或业务代码。
- 创建 `docs/superpowers/plans/2026-07-16-sync-multi-next-safe-copy.md`，只覆盖 Task 1。

当前结论：

- Frozen 生效。
- 本轮只生成 Task 1 实施计划，尚未创建 `xjskp-sync-multi-next`。

## 2026-07-16：Task 1 安全副本

当前 Task：Task 1，建立源目录基线并创建安全副本。

已完成：

- 从当前 `xjskp-sync-multi` 文件系统状态复制 144 个允许文件，共 158,530,404 字节。
- 创建 `xjskp-sync-multi-next`。
- 创建 `copy-manifest.json` 和目标本地 `.gitignore`。
- 排除 `runtime`、`outputs`、`work/game-secrets.json`、日志、临时文件、锁和私钥类文件。
- 对每个复制文件执行源、manifest、目标三方 SHA256 校验。
- 重新比较源目录 Git 状态，未发现本 Task 引入的新差异。
- 保持目标 `package.json` 与源一致，未提前进入 Task 2。

已运行命令：

- Task 1 红态验收检查。
- PowerShell 只读预检。
- PowerShell 分阶段复制、manifest 生成和原子发布。
- PowerShell 源/目标逐文件 SHA256 验证。

测试结果：

- 复制前验收：按预期失败，目标不存在。
- 复制后验收：通过。
- 源目录不变检查：通过。
- 排除项检查：通过。
- 业务测试：未运行，本 Task 不修改业务代码。

当前结论：

- Task 1 完成。
- 下一步等待用户复核，不进入 Task 2。

## 2026-07-17：Task 2 副本身份与端口隔离

当前 Task：Task 2，副本身份与端口隔离。

已完成：

- 将副本包名更新为 `xjskp-sync-multi-next`。
- 将副本控制台默认端口更新为 `43722`，与原包 `43721` 隔离。
- 将绿色包默认目录和六个根转发入口统一到 `release\\xjskp-sync-multi-next`。
- 更新 portable marker、启动/打包窗口标题及面向使用者的发布目录说明。
- 新增身份静态测试，并更新入口与绿色包默认目录测试。
- 保持所有根目录 `.cmd` 文件 CRLF。

已运行命令：

- `node --test work/system-identity.test.mjs work/system-entrypoint-scripts.test.mjs work/system-package-plan.test.mjs`（红态：5 项失败，覆盖旧包名、旧发布目录、旧端口和旧默认目录）。
- `node --test work/system-identity.test.mjs work/system-entrypoint-scripts.test.mjs work/system-package-plan.test.mjs`（绿态：12/12 通过）。
- `npm run check`（通过）。
- 副本运行身份静态检查、`.cmd` CRLF 检查和源目录 SHA256/Git 状态基线复核（通过）。

测试与验证：

- 未启动 `43721` 或 `43722` 控制台。
- 未读取账号凭据，未执行自动化或收益动作。
- 源目录基线 144 个文件 SHA256 与 Git 状态比较通过，未被本 Task 修改。

当前结论：

- Task 2 完成。
- 下一步等待用户复核，不进入 Task 3。

## 2026-07-17：Task 2 审查修正

当前 Task：Task 2 审查修正，不进入 Task 3。

已完成：

- 修正实施计划 Step 6 的旧身份搜索：改用 `xjskp-sync-multi(?!-next)` 和 `43721`，避免新包名的前缀误报。
- 补强身份静态测试，确认 `listen(preferredPort = DEFAULT_PORT)` 与 CLI 的 `XJSKP_SYSTEM_PORT || DEFAULT_PORT` 均继续引用端口常量。

已运行命令：

- `node --test work/system-identity.test.mjs work/system-entrypoint-scripts.test.mjs work/system-package-plan.test.mjs`（12/12 通过）。
- `npm run check`（通过）。
- 修正后的 Step 6 静态命令、根 `.cmd` CRLF 检查和源目录 144 文件 SHA256/Git 状态基线复核（均通过）。

当前结论：

- Task 2 审查问题已修正并复验。
- 未启动控制台、未读取账号凭据、未执行自动化或收益动作；下一步等待用户复核。

## 2026-07-17：Task 3 隔离客户端解析工具骨架

当前 Task：Task 3，建立隔离的客户端解析工具骨架。

已完成：

- 在副本 `client-analysis/tools` 新增独立 ESM 工具包，Node.js 约束为 `>=22`。
- 使用精确依赖 `acorn@8.17.0`、`acorn-walk@8.3.5`、`astring@1.9.0`，并生成 lockfile v3。
- 新增 `parseJavaScript`、`walkJavaScript`、`formatJavaScript` 公开入口及带源位置的 `ClientAnalysisSyntaxError`。
- 新增压缩 JavaScript fixture，覆盖 parse、walk、format/reparse、语法错误位置和根依赖隔离。

已运行命令：

- 144 个源文件 SHA256 与源目录 Git 状态前置检查（通过）。
- `bin\\node\\node.exe --test client-analysis\\tools\\test\\ast-tools.test.mjs`（红态：预期 `ERR_MODULE_NOT_FOUND`）。
- `npm.cmd install --package-lock-only --ignore-scripts`、`npm.cmd ci --ignore-scripts`（通过）。
- `bin\\node\\node.exe --test client-analysis\\tools\\test\\ast-tools.test.mjs`、`npm.cmd test`（均为 4/4 通过）。
- 根包依赖静态检查、`node_modules` 忽略检查及 lockfile v3 三个直接包检查（通过）。

测试与验证：

- 根包未新增 `acorn`、`acorn-walk` 或 `astring` 依赖。
- 工具 `node_modules` 保持本地忽略，未纳入提交。
- Task 完成后再次复核源目录 144 个文件 SHA256 与 Git 状态，未被本 Task 修改。
- 未读取真实 `game.js`，未创建版本目录，未启动控制台、未读取账号凭据、未执行自动化或收益动作。

当前结论：

- Task 3 完成。
- 下一步等待用户复核，不进入 Task 4。

## 2026-07-17：Task 4 输入校验与原子发布

当前 Task：Task 4，输入校验、版本目录和原子发布。

已完成：

- 新增 `readClientInput({ rootDir })`，读取 fixture 的版本 JSON 与 `game.js`，返回版本、路径、字节大小、SHA256 和源文本；缺失或无效输入抛带路径的 `ClientAnalysisInputError`。
- 新增 `publishClientVersion(...)`，按版本目录发布 fixture 构建结果，manifest 写入临时目录后原子移动；`latest.json` 采用临时文件后原子替换。
- 同版本且同 SHA256 返回 `existing`；同版本不同 SHA256 抛出 `CLIENT_ANALYSIS_VERSION_CONFLICT`，不改变既有 `latest.json`。
- 仅使用临时 fixture 根目录；未读取真实客户端 `game.js`，未创建副本实际 `client-analysis/versions/` 或 `latest.json`。

已运行命令：

- 144 个源文件 SHA256 与源目录 Git 状态前置检查（通过）。
- `bin\\node\\node.exe --test client-analysis\\tools\\test\\publish.test.mjs`（红态：预期 `ERR_MODULE_NOT_FOUND`）。
- `bin\\node\\node.exe --test client-analysis\\tools\\test\\publish.test.mjs`（绿态：4/4 通过）。
- `bin\\node\\node.exe --test client-analysis\\tools\\test\\ast-tools.test.mjs client-analysis\\tools\\test\\publish.test.mjs` 与工具目录 `npm.cmd test`（均为 8/8 通过）。
- 根依赖、真实版本目录和 `latest.json` 静态检查，以及源目录 SHA256/Git 状态复核（均通过）。

测试与验证：

- fixture 覆盖缺少版本或 `game.js`、成功发布、同输入幂等、同版本冲突和 build 失败隔离。
- 发布回调必须在临时目录创建 `generated/`，否则不进入正式版本目录。
- 未启动控制台、未读取账号凭据、未执行自动化或收益动作。

当前结论：

- Task 4 完成。
- 下一步等待用户复核，不进入 Task 5。

## 2026-07-17：Task 5 格式化与基础机器索引

当前 Task：Task 5，fixture 格式化、基础机器索引与 snippet。

已完成：

- 新增 `buildBasicIndex({ source, ast })`，从只读 AST 与原始 source slice 提取控制器、界面、静态 `gs.*` 接口、`c_*` 配置表、调用位置和动态 unresolved。
- 新增稳定排序去重、原始 `start`/`end` 范围和动态计算属性 `dynamic-computed-property` 原因。
- 新增 SHA256 前 16 位命名的稳定 snippet 及 `snippets/index.json`。
- 新增 `writeGeneratedArtifacts(...)`，在 Task 4 的 fixture 发布回调中写入格式化源码、六类索引和 snippets；格式化源码再次解析通过。
- 仅使用临时 fixture，未读取或发布真实 `game.js`，未创建副本实际 `client-analysis/versions/` 或 `latest.json`。

已运行命令：

- `bin\\node\\node.exe --test client-analysis\\tools\\test\\indexer.test.mjs`（红态：预期 `ERR_MODULE_NOT_FOUND`）。
- `bin\\node\\node.exe --test client-analysis\\tools\\test\\indexer.test.mjs`（绿态：3/3 通过）。
- `bin\\node\\node.exe --test client-analysis\\tools\\test\\ast-tools.test.mjs client-analysis\\tools\\test\\publish.test.mjs client-analysis\\tools\\test\\indexer.test.mjs`（11/11 通过）。
- 源目录 144 文件 SHA256 清单复核、真实版本目录 absence 检查及本任务路径 `git diff --check`（通过）。

测试与验证：

- fixture 覆盖 `FooCtrl`、`PBarDlg`、`gs.usrLand.plantBatch`、`c_flower` 和动态 `gs[name]`。
- 每类 JSON 项都有 `name`、`start`、`end`；动态调用写入 `unresolved.json`。
- 未启动控制台、未读取账号凭据、未执行自动化或收益动作。

当前结论：

- Task 5 完成。
- 下一步等待用户复核，不进入 Task 6。

## 2026-07-17：Task 6 客户端业务地图

当前 Task：Task 6，fixture 客户端业务地图和机器目录草案。

已完成：

- 新增纯函数 `buildBusinessMap(indexes)`，将控制器、界面、接口、配置表和调用点转换为稳定排序的证据节点与调用边。
- 每个发现项均分配至客户端业务域或带 `no-client-domain-evidence` 原因的 `unclassified`。
- 业务域输出证据类型、节点清单和发现/已分类/未分类统计。
- 将 `ActCtrl`、`PAct*Dlg`、`gs.act.*`、`c_act` 归为 `activity-framework`；将带业务前缀的 `*Act*` 识别为 `activity-instance:<名称>`。
- Task 5 fixture 发布回调新增 `generated/business-map.json` 和 `generated-reports/business-catalog.md`；未写入人工 `docs/client-business/`。
- 仅使用临时 fixture，未读取或发布真实 `game.js`，未创建副本实际 `client-analysis/versions/` 或 `latest.json`。

已运行命令：

- `bin\\node\\node.exe --test client-analysis\\tools\\test\\business-map.test.mjs`（红态：预期 `ERR_MODULE_NOT_FOUND`）。
- `bin\\node\\node.exe --test test\\ast-tools.test.mjs test\\publish.test.mjs test\\indexer.test.mjs test\\business-map.test.mjs`（绿态：13/13 通过）。
- 工具目录 `npm.cmd test`（13/13 通过）。
- 源目录 144 文件 SHA256 聚合清单复核及本任务路径 `git diff --check`（通过）。

测试与验证：

- fixture 覆盖稳定排序、接口调用边、花园域的多类客户端证据、未分类原因、通用活动框架与花卉活动实例。
- 未启动控制台、未读取账号凭据、未执行自动化或收益动作。

当前结论：

- Task 6 完成。
- 下一步等待用户复核，不进入 Task 7。

## 2026-07-17：Task 6 审查修正

当前 Task：Task 6 P1 未分类原因统计修正。

已完成：

- 将 Task 5 的 `unresolved` 发现项纳入业务地图节点，避免静默遗漏。
- 保留未分类节点的 `reason`，区分 `no-client-domain-evidence` 与 `missing-static-evidence`。
- 新增 `statistics.unclassifiedByReason`，以原因名称稳定排序并逐项统计。

已运行命令：

- `bin\\node\\node.exe --test test\\business-map.test.mjs`（红态：预期发现项数量 15 小于 16）。
- `bin\\node\\node.exe --test test\\ast-tools.test.mjs test\\publish.test.mjs test\\indexer.test.mjs test\\business-map.test.mjs`（13/13 通过）。
- 工具目录 `npm.cmd test`（13/13 通过）。
- 源目录 144 文件 SHA256 聚合清单复核（通过）。

当前结论：

- Task 6 P1 审查问题已修正；未进入 Task 7。

## 2026-07-17：Task 6 未解析证据来源修正

当前 Task：Task 6 P1 未解析节点原因保留。

已完成：

- `unresolved` 节点同时保留地图分类原因 `reason=missing-static-evidence` 与输入索引原因 `sourceReason`。
- fixture 明确断言动态计算属性的 `sourceReason=dynamic-computed-property`。

已运行命令：

- `bin\\node\\node.exe --test test\\business-map.test.mjs`（红态：预期 `sourceReason` 为 `undefined`）。
- `bin\\node\\node.exe --test test\\ast-tools.test.mjs test\\publish.test.mjs test\\indexer.test.mjs test\\business-map.test.mjs`（13/13 通过）。
- 工具目录 `npm.cmd test`（13/13 通过）。

当前结论：

- Task 6 P1 审查问题已修正；未进入 Task 7。
