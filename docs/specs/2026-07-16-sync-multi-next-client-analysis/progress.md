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

## 2026-07-17：Task 7 前置真实解析与客户端事实文档

当前 Task：受控真实客户端离线解析，并完成 Task 7 客户端事实入口文档。

已完成：

- 对副本本地 `370.0.22` 输入执行离线解析；原始 `game.js` 为 9,237,472 字节，SHA256 为 `7ea29d08cf3888970db5b3e35fa983317f3f9eb2f86c4077b2cb80795ebd2dec`。
- 发现已有同 SHA256 的旧版本目录，但其索引、snippet 和业务地图全为空；将该派生产物保留移动到 `client-analysis/quarantine/370.0.22-empty-index-20260717T033051Z/`，随后重建正式版本目录。
- 为静态字符串形式的 `gs.*` 直接调用参数补充回归测试和调用点提取，避免真实压缩客户端只发现接口而没有调用边。
- 生成正式 `game.formatted.js`、五类机器索引、`business-map.json`、3,064 个 snippet 和机器业务目录；解析耗时 1,614 ms，生成耗时 3,324 ms，总耗时 4,962 ms。
- 新增 `docs/client-business/` 的事实层入口、总体架构、平台生命周期、交叉目录、正式业务目录和限制说明；所有本地链接已校验。

已运行命令：

- 工具全量测试：`bin\\node\\node.exe --test ...`（16/16 通过）。
- 真实离线解析：`bin\\node\\node.exe client-analysis\\tools\\bin\\run-client-analysis.mjs`（成功发布 `370.0.22`）。
- 真实产物完整性脚本：验证格式化源码重解析、3,064 个范围、3,064 个 snippet 内容和 SHA256，以及业务地图统计（通过）。
- 文档相对链接检查（6 个 Markdown 文档，全部通过）。
- 副本 `npm.cmd run check`（通过）。
- 源目录 144 个文件 SHA256 与 Git 状态基线复核（通过）。

测试与验证：

- 正式地图：3,064 个节点、656 条调用边、8 个已分类域、1,911 个未分类项。
- 未启动 `43721` 或 `43722` 控制台，未读取账号凭据，未执行自动化或收益动作。
- 原 `xjskp-sync-multi` 与 Task 1 基线保持一致。

当前结论：

- Task 7 已完成其文档入口与证据可追溯性验收。
- 下一步等待用户复核，不进入 Task 8。

## 2026-07-17：Task 8 账户、资产与成长域

当前 Task：Task 8 的第一个一级客户端业务域 `account`。

已完成：

- 只读取真实 `370.0.22` 业务地图和机器索引，确认 `account` 域有 145 个节点，且覆盖控制器、界面、接口、配置表和调用点五类证据。
- 新增 `docs/client-business/02-account-assets-progression/README.md`，记录账户入口、资料修改、卡片/头像/勋章、升级/领取、状态维护、可确认阶段、未确认项及跨域边界。
- 对 `gs.usr`、`Usr*`、`c_usr*` 的抽样结论均链接到稳定 snippet 和原始字节范围；未将背包、货币或物品数据模型因名称相似强行归入账户域。
- 更新客户端事实入口和业务目录的账户文档链接。

已运行命令：

- 账户域证据预检脚本：验证 145 个地图节点、五类证据和抽样 snippet 存在（通过）。
- 源目录 144 个文件 SHA256 与 Git 状态前置复核（通过）。
- 文档回归校验：9 条账户证据的 snippet/原始范围一致，7 个客户端事实 Markdown 文档的本地链接全部有效（通过）。
- 源目录 144 个文件 SHA256 与 Git 状态后置复核（通过）。

当前结论：

- Task 8 的 `account` 一级域完成；本次不进入花园、花卉/市场或订单/任务/剧情域。
- 下一步等待用户复核。

## 2026-07-17：Task 8 花园与种植域

当前 Task：Task 8 的第二个且唯一一级客户端业务域 `garden`。

已完成：

- 只读取真实 `370.0.22` 的业务地图、机器索引和版本化 snippet，确认 `garden` 域有 111 个节点，覆盖控制器、界面、接口、配置表和调用点五类证据。
- 新增 `docs/client-business/03-garden-and-cultivation/README.md`，记录用户土地、家族/扩展土地表面、免费水/水车、配置、请求入口、阶段边界、事件/定时限制与跨域边界。
- 对控制器、配置、用户土地请求、水车请求和跨域请求的结论均标注稳定 snippet 与原始半开字节范围；参数、响应、资源规则、定时器和退出流程保持未确认。
- 更新客户端事实入口和正式业务目录的花园文档链接。

已运行命令：

- 花园域只读证据预检：验证 111 个地图节点、五类证据、代表性索引范围和 snippet 存在（通过）。
- 源目录 144 个文件 SHA256 与 Git 状态前置复核（通过）。
- 文档回归校验：8 条花园域抽样证据的 snippet/原始范围一致，8 个客户端事实 Markdown 文档的 114 条本地链接全部有效（通过）。
- 源目录 144 个文件 SHA256、33 条 Git 状态与复制基线复核（通过）；`git diff --check`（通过）。

当前结论：

- Task 8 的 `garden` 一级域已完成；本次不进入花卉、市场、订单、任务或剧情域。
- 后置文档链接/证据、源目录基线和差异检查已通过；未启动账号、控制台或自动化循环。

## 2026-07-17：P0 UTF-8 字节范围与发布完整性修正

当前 Task：修正真实 `370.0.22` 派生产物及其 Task 7/8 文档证据，不进入新的业务域。

已完成：

- 复核发现此前公开的索引 `start`/`end` 直接使用 Acorn UTF-16 code-unit 偏移，不能作为 `game.js` 的 UTF-8 原始字节范围；此前以该语义完成的 Task 7/8 文档范围验收已撤销。
- 解析器改以 UTF-8 原始输入的半开字节范围发布索引和 snippet；正式 `370.0.22` 已重建，包含 3,064 条索引/snippet 引用、2,326 个唯一 snippet 文件和 3,064 个业务地图节点。
- Windows 上完整 snippet 树的目录重命名会返回 `EPERM`；发布回退现已在写入 manifest 与 `latest.json` 前完成整树路径类型、文件大小和 SHA256 校验，并对复制失败/遗漏测试保持未发布状态。
- 修正 `account` 与 `garden` 两份业务文档的全部 46 条范围。每条均以当前 `snippets/index.json`、原始 `Buffer` 切片和 snippet 内容复核；花园文档同时取消从 `fml` 缩写推定“家族/扩展土地”的表述。

已运行命令：

- `npm.cmd test`（在 `client-analysis\\tools` 目录执行，22/22 通过）。
- 真实离线重建与完整性检查：3,064/3,064 范围按 UTF-8 原始 `Buffer` 切片匹配，snippet 及 SHA256 无不一致。
- 账户/花园文档校验：46/46 引用范围同时匹配当前索引和原始 `Buffer` 切片。

当前结论：

- `account` 与 `garden` 两个已完成一级域已恢复可追溯的 UTF-8 字节范围证据；未启动账号、控制台或自动化循环。
- 并行 Task 7 包已完成其余五份客户端事实文档的范围回填；连同本轮 `account`、`garden` 文档，29/29 引用范围均匹配当前索引和原始 `Buffer` 切片，Task 7 文档完整性已恢复通过。

## 2026-07-17：Task 8 花卉与花艺域

当前 Task：Task 8 的第三个且唯一一级客户端业务域 `flower`（含紧密耦合的花艺表面）。

已完成：

- 只读取真实 `370.0.22` 的业务地图、机器索引、版本化 snippet 与原始 `game.js`；确认 `flower` 域有 305 个节点，并覆盖控制器、界面、接口、配置表和调用点五类证据。
- 新增 `xjskp-sync-multi-next/docs/client-business/04-flower-and-flower-art/README.md`，记录花艺入口、花卉/花艺配置表面、花艺和精灵场位接口、初始化/进入/刷新/操作/退出边界、计时/事件限制及展示/礼盒交叉表面。
- 对 `FlowerArtCtrl`、`c_flower*`、`gs.flowerArt.makeFlowerArt`、`gs.flowerElvesPlace.*`、`FlowerGiftCtrl` 与 `FmlFlowerShowCtrl` 的抽样结论均链接到稳定 snippet 与 UTF-8 原始半开字节范围；未把市场、订单或活动名称推断为花艺流程。
- 更新客户端事实层入口；Task 8 整体仍未完成，未进入市场、订单、任务、剧情或 Task 9。

已运行命令：

- 花卉域只读证据预检：验证 305 个地图节点、五类证据、16 条抽样 snippet 与原始 `Buffer` 切片一致。
- 文档契约与范围校验：16/16 条花卉/花艺引用同时匹配当前 `snippets/index.json`、snippet 内容/SHA256 与原始 `Buffer` 切片；本域 Markdown 本地链接通过。
- 工具目录 `npm.cmd test`（22/22 通过）。
- 源目录 144 个文件 SHA256 与 33 条 Git 状态基线复核（通过）。

当前结论：

- Task 8 的 `flower` 一级域完成；Task 8 整体仍未完成。
- 未启动账号、控制台或自动化循环，未读取账号凭据，未执行收益动作。

## 2026-07-18：Task 8 市场与商业域

当前 Task：Task 8 的第四个且唯一一级客户端业务域 `market`。

已完成：

- 只读取真实 `370.0.22` 的业务地图、机器索引、版本化 snippet 与原始 `game.js`；确认 `market` 域有 154 个节点，覆盖控制器、界面、接口、配置表和调用点五类证据。
- 新增 `xjskp-sync-multi-next/docs/client-business/05-market-and-commerce/README.md`，记录通用商店、培养/礼包/`fml`/竞赛商店命名表面、配置、接口、初始化/进入/刷新/操作/退出边界、计时/事件限制及跨域边界。
- 对 29 条代表性市场证据逐项核对当前 `snippets/index.json`、snippet SHA256/内容与原始 `Buffer.subarray(start, end)`；购买、同步、交易和配置名称均保持为静态入口，不推断价格、支付/充值、成交、权限或资产结果。
- 更新客户端事实层入口；Task 8 整体仍未完成，未进入订单、任务、剧情或 Task 9。

已运行命令：

- 市场域只读证据预检：验证 154 个地图节点、五类证据、正式输入 SHA256/大小及 29 条抽样 snippet 与原始 `Buffer` 切片一致（通过）。
- 文档引用/范围校验：市场文档的 29 条 snippet 引用同时匹配当前索引、snippet 内容/SHA256 与原始 `Buffer` 切片；本域 Markdown 本地链接通过。
- 工具目录 `npm.cmd test`（通过）。
- 源目录 144 个文件 SHA256 与 33 条 Git 状态基线复核（通过）。

当前结论：

- Task 8 的 `market` 一级域完成；Task 8 整体仍未完成，订单、任务和剧情尚未建档。
- 未启动账号、控制台或自动化循环，未读取账号凭据，未执行收益动作，未修改 `xjskp-sync-multi`。

## 2026-07-18：Task 8 任务与成就命名表面

当前 Task：Task 8 的第六个且唯一一级客户端业务域 `task`。

已完成：

- 只读取真实 `370.0.22` 的业务地图、机器索引、版本化 snippet 与原始 `game.js`；确认 `task` 域有 124 个节点，覆盖控制器、界面、接口、配置表和调用点五类证据。
- 新增 `xjskp-sync-multi-next/docs/client-business/07-tasks-and-achievements/README.md`，记录任务与成就命名表面的入口、配置、接口、初始化/进入/刷新/操作/退出边界、事件/定时限制和跨域命名表面。
- 对控制器、界面、配置、通用任务、`fmlRace`、活动交叉和状态更新命名表面均链接版本化 snippet 与 UTF-8 原始半开字节范围；不将 `takeTask`、`finishTask`、`recv*`、`taskDone`、`updateTaskMap` 或 `refresh*` 等名称解释为接取、完成、领取、进度、条件、奖励、权限或服务端结果。
- 更新客户端事实层入口；本次只完成 `task` 一级域，`story` 仍待独立建档，未进入剧情域或 Task 9。
- 文档校验：49 处任务域引用（46 个唯一范围）逐项匹配当前 `snippets/index.json`、snippet SHA256/内容和正式 `game.js` 的 `Buffer.subarray(start, end)`；12 个客户端事实 Markdown 文档的 272 条本地链接全部有效。
- 工具目录 `npm.cmd test` 退出码为 0；源目录 144 个文件 SHA256 与 33 条 Git 状态基线复核通过；`git diff --check` 通过。

当前结论：

- Task 8 的 `task` 一级域完成；`story` 仍待，Task 8 整体仍未完成。
- 未启动账号、服务、控制台或自动化循环，未读取账号凭据，未执行收益动作，未修改 `xjskp-sync-multi`。

## 2026-07-19：Task 9 第 3 拆包——经济与变现命名表面

当前 Task：Task 9 的第 3 拆包，仅处理真实 `370.0.22` 中商店/市场边界、`Rchg`/`recharge`、礼包、`Vip`、`Ad` 与 `money`/`currency` 静态表面。

已完成：

- 只读取正式 `game.js`、版本化机器索引、业务地图和 snippet；新增 `xjskp-sync-multi-next/docs/client-business/11-economy-and-monetization-surfaces/README.md`，将多数未分类节点保留为未分类，不以自动化覆盖或命名相似性重分类。
- 市场/商店与礼包购买命名表面继续链接到 Task 8 的 `market` 文档；`account`、`order`、`task` 与活动命名交叉也保持各自域边界。
- 文档覆盖入口、配置、接口、初始化/进入/刷新/操作/退出限制、事件/计时限制与跨域边界；不把 `pay`、`Rchg`/`recharge`、`buy`、`Ad`、`Vip`、`money` 或 `currency` 名称推断为支付、充值、扣费、奖励、汇率、广告完成、权限或任何本地/服务端结果。

已运行命令：

- 经济命名表面只读预检，核对正式 `business-map.json` 中的域归属、接口/调用点和 `370.0.22` 输入锚点。
- 文档引用、UTF-8 范围、snippet SHA256 与 `Buffer.subarray(start, end)` 校验；客户端事实层链接校验；工具目录测试、源目录基线和 `git diff --check`（通过）。

当前结论：

- Task 9 第 3 拆包完成；活动域仍待独立拆包，Task 9 整体未完成。
- 未启动账号、服务、控制台或自动化循环，未读取账号凭据，未执行收益动作，未修改 `xjskp-sync-multi`。

## 2026-07-19：Task 9 第 4 拆包——活动框架与实例静态表面

当前 Task：Task 9 的最后一个拆包，仅处理真实 `370.0.22` 的通用 `activity-framework`、具体 `Act*`/`PAct*`/`gs.act*` 静态实例命名簇及版本限定边界。

已完成：

- 只读取正式 `game.js`、版本化机器索引、业务地图和 snippet；确认 `activity-framework` 有 228 个节点，包含调用点、配置表、控制器、界面和接口五类静态证据。
- 新增 `xjskp-sync-multi-next/docs/client-business/12-activity-framework-and-instances/README.md`，分别记录通用框架、具体实例命名簇、现有 `flower`/`unclassified` 归属、生命周期限制、事件/跨域限制与 `370.0.22` 输入限定。
- 不以自动化分类，不把 `Act*`、`PAct*`、`enter`、`recv`、`buy`、`giftBuy`、`get*`、`refresh*`、`sync*` 或其他 API 名推断为参与、奖励、开放时间、条件、结果、参数、响应、缓存、重试或服务端规则。

已运行命令：

- 活动命名表面只读预检，核对正式 `business-map.json` 的 228 个框架节点、五类证据、具体实例的现有归属与正式输入锚点。
- 文档引用、UTF-8 范围、snippet SHA256 与 `Buffer.subarray(start, end)` 校验；客户端事实层链接校验；工具目录测试、源目录基线和 `git diff --check`（通过）。

当前结论：

- Task 9 的社交、扩展玩法、经济和活动四个拆包均完成；Task 10 已完成冻结范围内的开发分析文档，Task 11 待执行。

## 2026-07-19：Task 10 自动化对照与优化候选（仅分析）

- 新增 `xjskp-sync-multi-next/docs/client-analysis/automation-coverage.md`、`client-vs-automation.md`、`optimization-candidates.md` 与 `implementation-risks.md`；每个对照项均链接客户端事实文档并标注副本自动化源码位置。
- 客户端业务分类保持以 `370.0.22` 的 `business-map.json` 为准；未用自动化覆盖、动作日志或名称相似性调整任何正式域或 `unclassified` 状态。
- 六个候选均可拆为独立 Draft，逐项记录预期收益、正确性风险、离线测试方式及真实账号授权要求；未实施任一候选。
- 静态核对 `copy-manifest.json` 的 144 个源文件 SHA256 与 33 条源 Git 状态基线；源文件零差异。未启动账号、服务、控制台或自动化循环，未读取凭据，未执行收益动作，未修改 `xjskp-sync-multi`。
- 未启动账号、服务、控制台或自动化循环，未读取账号凭据，未执行收益动作，未修改 `xjskp-sync-multi`。

## 2026-07-18：Task 8 订单与履约命名表面

当前 Task：Task 8 的第五个且唯一一级客户端业务域 `order`。

已完成：

- 只读取真实 `370.0.22` 的业务地图、机器索引、版本化 snippet 与原始 `game.js`；确认 `order` 域有 64 个节点，覆盖控制器、界面、接口、配置表和调用点五类证据。
- 新增 `docs/client-business/06-orders-and-fulfillment/README.md`，记录客户、宫廷和团队订单命名表面、配置、请求入口、初始化/进入/刷新/操作/退出边界、事件/定时限制和跨域命名表面。
- 对控制器、界面、配置、客户/宫廷/团队接口及活动交叉表面均链接稳定 snippet 与 UTF-8 原始半开字节范围；不将 `finishOrder`、`submitOrder`、`recvRwd`、`convertMoney` 等名称解释为订单提交、奖励结算、交付成功、价格、权限或服务端结果。
- 更新客户端事实层入口；本次只完成 `order` 一级域，未进入任务、剧情或 Task 9。

当前结论：

- Task 8 的 `order` 一级域完成；Task 8 整体仍未完成，剧情等其余核心域尚未建档。
- 未启动账号、控制台或自动化循环，未读取账号凭据，未执行收益动作，未修改 `xjskp-sync-multi`。

## 2026-07-18：Task 8 story 与叙事命名表面

当前 Task：Task 8 的第七个且最后一个唯一一级客户端业务域 `story`。

已完成：

- 只读取真实 `370.0.22` 的业务地图、机器索引、版本化 snippet 与原始 `game.js`；确认 `story` 域有 22 个节点、18 个唯一范围，覆盖控制器、界面、接口、配置表和调用点五类证据。
- 新增 `xjskp-sync-multi-next/docs/client-business/08-story-and-narrative/README.md`，记录 `story` 的入口、数据/配置、静态接口名、初始化/进入/刷新/操作/退出边界、事件/定时限制和跨域命名表面。
- 对 18 个唯一范围逐项核对当前 `snippets/index.json`、snippet 内容/SHA256 与正式 `game.js` 的 `Buffer.subarray(start, end)`；`recv`、`resetGiftCd`、`enter`、`unlock` 及 `Gift` 等均仅保持为静态标识或请求名，不推断剧情完成、奖励、解锁、选项、权限或服务端结果。
- 更新客户端事实层入口；Task 8 的七个一级域现已全部建档，Task 9 未开始。

已运行命令：

- story 域只读证据预检：验证 22 个地图节点、五类证据、18 个唯一范围及正式输入 SHA256/大小（通过）。
- 文档引用/范围校验：story 文档的所有 snippet 引用同时匹配当前索引、snippet 内容/SHA256 与正式 `Buffer` 切片；本域 Markdown 本地链接通过。
- 工具目录 `npm.cmd test`（通过）。
- 源目录 144 个文件 SHA256 与 33 条 Git 状态基线复核（通过）；`git diff --check`（通过）。

当前结论：

- Task 8 的 `story` 一级域完成，Task 8 整体完成；Task 9 尚未开始。
- 未启动账号、服务、控制台或自动化循环，未读取账号凭据，未执行收益动作，未修改 `xjskp-sync-multi`。

## 2026-07-18：Task 9 第 1 拆包——社交关系、展示与拍照命名表面

当前 Task：Task 9 的第 1 拆包，仅处理真实客户端可发现的 `fml`、`frd`、聊天、展示/分享、拍照和 `room` 表面。

已完成：

- 只读取真实 `370.0.22` 的业务地图、机器索引、版本化 snippet 与原始 `game.js`；确认正式一级域中没有独立 `social` 域，故不重分类缩写或命名空间。
- 新增 `xjskp-sync-multi-next/docs/client-business/09-social-family-and-sharing/README.md`，记录入口、数据/配置、接口、初始化/进入/刷新/操作/退出边界、事件/定时限制和跨域命名表面。
- 对 20 个唯一范围逐项核对当前 `snippets/index.json`、snippet 内容/SHA256 与正式 `Buffer.subarray(start, end)`；不将名称/API 推断为社交关系、权限、消息送达、上传/拍照保存或服务端结果。
- 更新客户端事实层入口；本次仅完成 Task 9 第 1 拆包，扩展玩法、经济和活动等其余 Task 9 域未进入。

当前结论：

- Task 9 第 1 拆包完成；其余 Task 9 域尚未开始。
- 未启动账号、服务、控制台或自动化循环，未读取账号凭据，未执行收益动作，未修改 `xjskp-sync-multi`。

## 2026-07-18：Task 9 第 2 拆包——扩展玩法与个性化命名表面

当前 Task：Task 9 的第 2 拆包，仅处理真实客户端可发现的精灵、珍珠、动物园、装扮与时装表面。

已完成：

- 只读取真实 `370.0.22` 的业务地图、机器索引、版本化 snippet 与正式输入；`FlowerElves` 67 个匹配节点保持在既有 `flower` 域，`Pearl`、`Zoo`、`Fashion`、`Decorate` 的其余未分类/跨域表面未被人为重分类。
- 新增 `xjskp-sync-multi-next/docs/client-business/10-extended-gameplay-and-customization/README.md`，记录精灵的既有域链接，以及珍珠、动物园、装扮/时装的控制器、配置、请求名、阶段边界、事件/定时限制与经济/活动排除边界。
- 对 34 个唯一 UTF-8 原始范围逐项核对当前 `snippets/index.json`、snippet 内容/SHA256 与正式 `game.js` 的 `Buffer.subarray(start, end)`；不将 `draw`、`hire`、`unlock`、`feed`、`read`、`equip`、`build`、`recv`、`refresh` 等名称解释为实际玩法、奖励、消耗、条件、概率、权限、计时、事件或服务端结果。
- 更新客户端事实层入口；本次不进入 Task 9 的经济或活动拆包。

已运行命令：

- 扩展玩法域只读证据预检：验证精灵、珍珠、动物园、时装与装扮节点的实际域归属、34 个抽样范围及正式输入 SHA256/大小（通过）。
- 文档引用/范围校验：34 条 snippet 引用同时匹配当前索引、snippet 内容/SHA256 与正式 `Buffer` 切片；客户端事实层 Markdown 本地链接通过。
- 工具目录 `npm.cmd test`（通过）。
- 源目录 `xjskp-sync-multi` 的任务前 SHA256 基线复核通过；`git diff --check`（通过）。

当前结论：

- Task 9 第 2 拆包完成；经济与活动域仍待独立拆包，Task 9 整体未完成。
- 未启动账号、服务、控制台或自动化循环，未读取账号凭据，未执行收益动作，未修改 `xjskp-sync-multi`。

## 2026-07-19：Task 11 初次验收（历史记录，已由最终重跑取代）

当前 Task：Task 11，仅对当前本地真实 `370.0.22` 执行离线解析、产物/文档/测试验收和必要状态记录。

已完成：

- 前置核对 `xjskp-sync-multi-next/work/game-pkg-latest/tar/game.js`：9,237,472 字节，SHA256 `7ea29d08cf3888970db5b3e35fa983317f3f9eb2f86c4077b2cb80795ebd2dec`；正式 `latest.json` 和 `manifest.json` 的版本、大小、输入哈希一致。
- 因正式同版本同哈希命令只会返回 `existing`，在两个独立系统临时根目录将副本 `work/` 以只读来源挂接，分别调用当前 `client-analysis/tools/src/run.mjs` 的 `runClientAnalysis`。两次都实际创建新的 `client-analysis/versions/370.0.22` 并返回 `status=published`、退出码 0；没有覆盖、移动或删除正式版本目录。
- 第一次工具性能：解析 1,388 ms、生成 3,223 ms、总耗时 4,641 ms；进程壁钟 4,951 ms，`process.resourceUsage().maxRSS` 峰值 928.54 MiB。
- 第二次工具性能：解析 1,222 ms、生成 2,353 ms、总耗时 3,605 ms；进程壁钟 3,634 ms，峰值 919.18 MiB。
- 正式版本和两次完整构建的 `generated/`、`generated-reports/` 共 2,336 个文件，逐相对路径和 SHA256 比较均为零差异；三者聚合 SHA256 均为 `73dcf198359037b2077d75ab5ed9304615e9bcab4c3861a3ac8a7fd74bb022e2`。其中正式 `generated/` 为 2,335 个文件，Task 11 前后聚合 SHA256 保持 `344d55762409874b423498b644c0885a22477cef1f1b1a6dc10f88dd6c7834ac`。
- 机器索引计数与 manifest 一致：236 controllers、1,245 dialogs、651 interfaces、276 config tables、656 call sites、0 unresolved；3,064 条 snippet 索引均匹配 UTF-8 原始 `Buffer.subarray(start, end)` 和 SHA256，2,326 个唯一 snippet 文件无缺失或孤儿。
- 业务地图验证通过：3,064 个唯一节点、656 条边、8 个域、1,911 个 `no-client-domain-evidence` 未分类节点；边端点有效，所有节点恰好进入业务域或 `unclassified`。
- 副本 `docs/` 下 21 份 Markdown 共 503 个本地链接全部存在，其中 373 个为版本化 snippet 链接；平台、核心业务、社交、扩展玩法和活动文档抽样仍保持客户端静态证据与未确认边界，不以自动化覆盖重分类。
- 14,172,933 字节 `game.formatted.js` 重新解析为 AST `Program`，退出码 0；耗时 1,348 ms，峰值内存 708.09 MiB。
- 原 `xjskp-sync-multi` 144/144 个基线文件的大小和 SHA256 一致，33/33 条 Git 状态与 `copy-manifest.json` 基线一致。

已运行命令：

- PowerShell/Node 源基线与正式 `generated/` 逐文件 SHA256 指纹脚本（退出码 0）。
- 两次 `xjskp-sync-multi-next\\bin\\node\\node.exe --input-type=module -e "<调用当前 runClientAnalysis，rootDir 为独立临时根>"`（两次退出码均为 0、两次均为 `published`）。
- PowerShell 三树相对路径与 SHA256 比较脚本（退出码 0，正式/第一次/第二次三组两两零差异）。
- Node manifest/latest/机器索引/snippet/业务地图/文档链接完整性脚本（结构、内容和链接检查通过；因两个 Frozen spec 产物缺口按预期退出码 2）。
- 修正为与 `indexer.mjs` 相同比较器的索引稳定排序检查（退出码 0；初版外部检查器曾错误按包含数字的拼接字符串排序，产生 20 个假阳性，已明确撤销，产物本身无排序违例）。
- Node 格式化源码重解析命令（退出码 0）。
- `npm.cmd test`（`client-analysis/tools`，22/22 通过，退出码 0）。
- `npm.cmd run check`（副本根目录，退出码 0）。
- `npm.cmd test` 与 `node --test --test-reporter=dot 'work/*.test.mjs'`（均完整执行 394 项；388 通过、6 失败，退出码 1）。
- `git diff --check`、状态文档链接复核和 Task 11 后置源基线复核（见最终终检记录）。

测试失败分类：

- 6 个失败全部位于珍珠雇佣链路：`inspect-garden-cycle.test.mjs` 3 个、`pearl-state.test.mjs` 3 个。
- 实现仍为 `PEARL_HIRE_ITEM_RESERVE_COUNT = 20`，失败测试仍按 6 张保留量或基于 6 张保留量的雇佣动作断言；与 Frozen spec 记录的任务前 6 个既有失败一致。
- 新增失败为 0；没有删除、跳过测试或降低断言，本 Task 未修改珍珠实现或测试。

当时未通过项（现均已关闭）：

- 已关闭 P1：当时正式和两次新构建的 `manifest.json` 没有 Frozen spec 要求的“各产物 SHA256”；当前最终实现已由 2,337 项 `artifacts` 清单自证。
- 已关闭 P1：当时缺少 Frozen spec 要求的 `generated-reports/unclassified.md`；当前最终实现已确定性生成 1,911 项未分类全文报告。

已修改文件：

- `docs/specs/2026-07-16-sync-multi-next-client-analysis/acceptance.md`
- `docs/specs/2026-07-16-sync-multi-next-client-analysis/progress.md`
- `docs/specs/2026-07-16-sync-multi-next-client-analysis/notes.md`

当前结论：

- Task 11 的双次完整离线构建、确定性、证据链、链接、格式化源码、工具测试、副本静态检查、既有失败分类和源目录不变均通过。
- 当时两个 P1 产物契约缺口未通过；该历史结论已由后续最终实现及本日连续两次正式受控重建解除。
- 未启动账号、控制台、服务或自动化，未读取凭据，未执行收益动作，未修改 `xjskp-sync-multi`，未提交代码。

## 2026-07-19：Task 11 最终实现连续正式重跑与验收通过

当前 Task：使用当前最终工具对正式 `370.0.22` 连续执行两次同源受控重建，完成全部最终门禁并收口根状态文档。

已完成：

- 在 `xjskp-sync-multi-next/client-analysis/tools` 连续两次执行 `npm run analyze:rebuild-same-source`。两次均退出码 0、`status=rebuilt`，并分别把旧正式版本归档为 `7ea29d08cf38-20016819-b368-4bc9-94d7-cbbee91d09e8` 和 `7ea29d08cf38-8135d16e-5f9d-4c41-a6f1-e1d469a2c7f0`；backup 总数由 3 增至 5，未删除任何 backup。
- 第一次性能：解析 1,313 ms、生成 2,652 ms、工具总耗时 3,991 ms、外部壁钟 6,132 ms、Node 峰值工作集 935.35 MiB。第二次性能：解析 1,236 ms、生成 3,019 ms、工具总耗时 4,283 ms、外部壁钟 6,146 ms、峰值 934.41 MiB。
- 对两级相邻版本 `B1 -> B2`、`B2 -> 新正式` 分别检查 `generated/` 与 `generated-reports/`：每份均有 2,337 个文件，逐相对路径、大小、SHA256 零差异；三份 manifest 的 `artifacts` 数组完全一致且均与各自磁盘一致，清单聚合 SHA256 为 `701165a71d32b1b74834e7f60055a062acb71c18fde3de1acbde9c0c1b3c9f2b`。
- 三份 `generated-reports/unclassified.md` 全文一致：238,713 字节，SHA256 `fabf4105f6c705e0c992d75767059af128fd321833f0bf6816ad2e7c228587c7`；报告共 1,911 行未分类节点，原因统计与 business map、manifest 一致。
- 正式 manifest 有 2,337 个 artifact；`latest.json`、manifest 和输入均锚定版本 `370.0.22`、9,237,472 字节、SHA256 `7ea29d08cf3888970db5b3e35fa983317f3f9eb2f86c4077b2cb80795ebd2dec`。
- 验证五类索引：236 controllers、1,245 dialogs、651 interfaces、276 config tables、656 call sites，`unresolved=0`；3,064 条 snippet 索引的 UTF-8 原始范围、内容和 SHA256 全匹配，2,326 个唯一 snippet 文件无缺失或孤儿。
- 验证业务地图：3,064 节点、656 边、8 域、1,153 已分类、1,911 未分类；边端点有效，每个节点恰好进入一个正式域或 `unclassified`。
- 验证副本 `docs/` 下 21 份 Markdown 的 503 个本地链接全部有效，其中 373 个指向版本化 snippet。
- 重新解析 14,172,933 字节 `game.formatted.js` 为 AST `Program`：解析 1,287 ms、壁钟 1,309 ms、峰值内存 704.55 MiB。
- 工具目录 `npm test` 为 32/32 通过；副本 `npm run check` 退出码 0。
- 副本全量测试完整执行两次（标准 TAP 与 `dot` reporter，测试集合相同）：394 项中 388 通过、6 失败。失败仍为 `inspect-garden-cycle.test.mjs` 3 个和 `pearl-state.test.mjs` 3 个珍珠雇佣断言；实现仍为 `PEARL_HIRE_ITEM_RESERVE_COUNT = 20`，测试仍按保留 6 张或由该保留量推导的动作断言。与冻结前基线相同，新增失败 0。
- 原 `xjskp-sync-multi` 的 144/144 个清单文件大小/SHA256 一致，33/33 条 Git 状态与 `copy-manifest.json` 精确一致；`git diff --check` 退出码 0。

验证过程说明：

- 第一次性能监控包装器因 PowerShell 异步回调缺少 runspace 在 npm 实际重建前退出；后置只读检查确认正式 manifest 时间、backup 数和进程均未变化。随后改用稳定的重定向监控方式，连续完成上述两次有效重建。该失败尝试不计入两次有效重建指标。
- 外部门禁初版曾错误要求 `(name,start,end)` 在五类索引间全局唯一；同一 `gs.*` 范围合法同时属于 interface 和 call-site。修正为多重集合计数一致后完整门禁退出码 0，产物无排序或重复异常。
- 两个预存 `versions/.370.0.22.tmp-*-probe-*` 探针目录继续保留；本 Task 按要求不删除任何 backup 或临时目录。

已修改文件：

- `docs/specs/2026-07-16-sync-multi-next-client-analysis/acceptance.md`
- `docs/specs/2026-07-16-sync-multi-next-client-analysis/progress.md`
- `docs/specs/2026-07-16-sync-multi-next-client-analysis/notes.md`

当前结论：

- 此前 manifest 缺少 artifact 清单和缺少 `generated-reports/unclassified.md` 的两个 P1 已关闭。
- Task 11 和本需求最终验收通过；6 个珍珠雇佣失败继续作为独立冻结前基线风险记录，新增失败为 0。
- 未启动账号、服务、控制台或自动化，未读取凭据，未执行收益动作，未修改 `xjskp-sync-multi`，未提交代码。
