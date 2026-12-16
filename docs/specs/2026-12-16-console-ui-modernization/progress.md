# 开发进度

## 2026-12-16 Draft：只读侦察

- 当前任务：T0 侦察（无业务代码改动）
- 已读文件：
  - `work/system/public/index.html`、`styles.css`、`styles-base.css`、`styles-account-layout.css`、`styles-guard-summary.css`、`styles-queue-cards.css`、`styles-queue-cards-detail.css`、`styles-settings.css`、`styles-team-orders.css`、`styles-dialogs.css`、`styles-responsive.css`、`styles-action-log.css`
  - `queue-dashboard-card-base.js`、`queue-dashboard-dom.js`、`queue-dashboard-view.js`、`queue-dashboard-cards-common.js`
  - `work/system/server-static.mjs`、`work/system/server.mjs`（前 140 行）、`work/fixtures/task4-game-version-visible-server.mjs`、`work/fixtures/public-source-bundle.mjs`、`work/fixtures/queue-dashboard-test-fixture.mjs`
  - 测试：`system-ui-copy.test.mjs`（样式相关段落）、`system-public-app.test.mjs`、`system-public-app-ui.test.mjs`、`system-queue-dashboard-view.test.mjs`（前 110 行）、`system-package-plan.test.mjs`（前 70 行）
- 已运行命令：
  - `git branch --show-current` → main；`git status --short` → 空；`git worktree list` → 只有主工作区
  - 预览：`node work/fixtures/task4-game-version-visible-server.mjs --port=8791`（假账号、拦截 worker、零外部请求），浏览器截图后已关闭并删除临时目录
  - 颜色统计：10 个 CSS 文件共 213 处写死颜色
- 实测结论：1600 视口下卡片宽 176px，同一行被拉成等高（1252px / 2761px），整页 3819px
- 当前结论：方案已写进 `spec.md` / `tasks.md`，等用户确认后 Frozen
- 下一步：用户确认主题方向与范围 → 改 Status 为 Frozen → 执行 T1

## 2026-12-16 Frozen

- 用户确认：主题「深色现代」，范围「整站换肤 + 卡片架构」。
- `spec.md` / `tasks.md` / `acceptance.md` 状态改为 Frozen；T7 浅色主题移出本次范围。
- 下一步：执行 T1（令牌与基础元件）。

## 2026-12-16 T1 令牌与基础元件（完成）

- 当前任务：T1
- 已修改文件：
  - 新增 `work/system/public/styles-tokens.css`
  - 新增 `work/system-ui-style-architecture.test.mjs`
  - `work/system/public/styles.css`、`styles-base.css`、`styles-dialogs.css`
  - `work/fixtures/public-source-bundle.mjs`、`work/system-ui-copy.test.mjs`
- 已运行命令：
  - `node --test work/system-ui-style-architecture.test.mjs work/system-ui-copy.test.mjs work/system-public-app.test.mjs work/system-public-app-ui.test.mjs` → 73 通过 / 0 失败
  - `npm run check` → 语法 657 个文件通过；类型门禁致命 0 处
  - 预览服务 + 浏览器截图（1600×1000）：`t1-1600.png`
- 测试结果：先写新测试确认失败（红），再实现，再全绿。
- 当前结论：按钮、输入、药丸、面板、顶栏已改用令牌；其它样式文件仍是旧颜色，等后面的任务迁移。
- 下一步：T2 骨架（顶栏吸顶、三栏、状态摘要、监控面板）。

## 2026-12-16 T2 骨架（完成，分 T2a / T2b 两步）

- 当前任务：T2
- 已修改文件：
  - `work/system/public/styles-tokens.css`（补 --info 三件套、--text-2xl，--text-xl 改 18px）
  - `work/system/public/styles-base.css`（顶栏吸顶、标题不折行、品牌标记）
  - `work/system/public/styles-account-layout.css`、`styles-guard-summary.css`、`styles-action-log.css`、`styles-responsive.css`、`styles-dialogs.css`
  - `work/system-ui-style-architecture.test.mjs`（令牌化文件清单增加到 6 个）、`work/system-ui-copy.test.mjs`
- 已运行命令：
  - 四个样式测试文件 → 73 通过 / 0 失败
  - 预览截图 1280 / 1600 / 1920 / 2560：横向溢出均为 0；滚动 420px 后顶栏仍在视口顶部（吸顶生效）
- 测试结果：全绿。
- 当前结论：
  - 状态摘要改成指标块；监控面板改纵向弹性布局，T1 发现的「设置状态条压住卡片标题」缺陷已消除。
  - 卡片网格仍是旧的 12 列 × 占 3 列（1600 视口下每张 172px 宽），等 T4 处理。
- 下一步：T3 卡片注册表与外壳。

## 2026-12-16 T3 卡片注册表与外壳（完成）

- 当前任务：T3
- 已修改文件：
  - 新增 `work/system/public/queue-card-registry.js`、`work/system-queue-card-registry.test.mjs`
  - `queue-dashboard-card-base.js`（外壳三段 + `data-card-size` / `data-card-part`）、`queue-dashboard-cards-common.js`、`-secondary.js`、`-reward.js`、`queue-dashboard-card-experience-guard.js`、`queue-dashboard-view.js`
  - `work/fixtures/public-source-bundle.mjs`（注册表排最前）
  - 测试：`system-public-app.test.mjs`、`system-public-app-ui.test.mjs`、`system-public-app-actions.test.mjs`、`system-queue-dashboard-view.test.mjs`、`system-queue-dashboard-cards.test.mjs`
- 已运行命令：
  - 新测试先红（模块不存在）→ 实现 → 全绿
  - UI 测试集（21 个文件）→ 227 个用例，225 通过，2 失败
  - `npm run check` → 语法 659 个文件通过；类型门禁致命 0 处
- 测试结果：2 条失败是 `system-experience-guard-view.test.mjs` 的既有红（`docs/specs/2026-12-09-project-slim-modules/known-red-baseline.md` 第 63 行已登记「2 条已确认既有红」；本次没改 `experience-guard-view.js` 和该测试）。
- 当前结论：17 张固定卡片全部由注册表驱动，key / 顺序 / 控件 id 不变；重渲染仍然零结构性写入。
- 踩坑：
  - 假 DOM 上用 `assert.equal` 比较元素对象时，一旦失败，Node 生成报错信息要遍历整棵元素树（每个节点都带 `ownerDocument`），会卡死。比较元素时先取 `data-*` 属性或 `id`，不要直接比对象。
  - 某个测试文件卡死时，`run_code` 会在 120 秒被截断，测试进程被丢弃；要用 `timeoutMs` 放大预算。
- 下一步：T4 卡片网格与尺寸。

## 2026-12-16 T4 卡片网格与尺寸（完成）

- 当前任务：T4
- 已修改文件：`styles-guard-summary.css`（网格与尺寸规则）、`styles-queue-cards.css`（整份改写为令牌 + 头/身/尾）、`styles-responsive.css`（去掉旧的 span 规则）；测试 `system-ui-copy.test.mjs`、`system-public-app.test.mjs`、`system-queue-dashboard-view.test.mjs`、`system-queue-card-registry.test.mjs`、`system-ui-style-architecture.test.mjs`
- 已运行命令：UI 测试集 228 个用例 → 226 通过，2 条既有红；布局自检四档宽度全部通过（见 acceptance.md A6）
- 当前结论：1600 视口下卡片宽度从 172px 变成 355–722px，没有卡片被同行拉高。
- 下一步：T5 卡片内容排版。

## 2026-12-16 T5 卡片内容排版（完成）

- 当前任务：T5
- 已修改文件：`styles-queue-cards.css`（开关两列、标题/说明分两行、状态字改中性色、花架下拉通栏）、`styles-queue-cards-detail.css`、`styles-settings.css`、`styles-team-orders.css`（全部改用令牌）、`styles-guard-summary.css`（经验保护面板并排）、`styles-tokens.css`（--backdrop）；测试两个
- 已运行命令：UI 测试集 228 个用例 → 226 通过，2 条既有红；截图人工看过「常用」「不常用」「组团订单」三个页签和导入对话框
- 当前结论：10 个样式文件全部令牌化（架构门禁清单 10 个文件，0 处写死颜色）。
- 下一步：T6 其余区域。

## 2026-12-16 T6 其余区域（完成）

- 当前任务：T6
- 改动：左栏账号、右栏日志、对话框、toast、空状态在 T2 已改用令牌，本步只做视觉复查，没有再改代码。
- 已运行命令：1024 / 768 / 390 三档宽度截图，页面横向溢出均为 0；导入对话框、远程访问面板截图
- 当前结论：没有发现需要改的问题。
- 下一步：T8 文档。

## 2026-12-16 T8 文档（完成）

- 当前任务：T8
- 新增 `docs/ui/console-ui.md`：文件分层、样式硬规矩、卡片三段结构、三种尺寸、「加一张卡片」四步、不要做的事、测试清单、本地预览命令。
- 验收：照文档在注册表里临时加了一张示例卡片（`doc-example`），跑注册表测试 6 条全绿，布局自检显示它排在「常用」页最后、宽 355px（md）、高度 82px、填进了「顾客订单」右边的空格；随后已删除，仓库里不留示例。
- 下一步：T9 收尾。

## 2026-12-16 T9 收尾（完成）

- 当前任务：T9
- 已运行命令：
  - UI 测试集（21 个文件）→ 228 个用例，226 通过，2 条既有红
  - 其余会读 `work/system/public/` 的测试（12 个文件，含绿色包计划）→ 122 通过 / 0 失败
  - `npm run check` → 语法 659 个文件通过；类型门禁致命 0 处
  - 预览服务 + 浏览器：布局自检四档宽度、五个页签、导入对话框、远程访问面板、1024/768/390 溢出检查；前后对比截图
- 当前结论：T1 ~ T6、T8、T9 完成；T7 浅色主题按用户决定不做。
- 清理：预览服务已停、临时目录已删、浏览器预览空间已关闭；仓库里没有临时脚本。
- 下一步：用户在真实系统上做 M5 人工验收；提交由用户决定。
