# 任务拆分

Status: Frozen（2026-12-16 用户确认）

每个任务结束时的固定收尾顺序：`npm run check` → 目标测试 → 预览截图 → 更新 `progress.md` / `acceptance.md`。

## T1 令牌与基础元件

- 目标：新增 `styles-tokens.css`；按钮、输入、药丸、面板、顶栏、提示条改用令牌。
- 文件：新增 `styles-tokens.css`；改 `styles.css`、`styles-base.css`、`styles-dialogs.css`、`work/fixtures/public-source-bundle.mjs`、`system-ui-copy.test.mjs`、`system-public-app.test.mjs`、`system-public-app-ui.test.mjs`。
- 验收：三个测试文件绿；`npm run check` 绿；1600 视口截图人工看过。

## T2 骨架：顶栏、三栏、状态摘要

- 目标：顶栏吸顶并分组；三栏间距与宽度统一；状态摘要改成「标签在上、数值在下」的指标块。
- 文件：`styles-base.css`、`styles-account-layout.css`、`styles-guard-summary.css`、`styles-responsive.css`、`styles-action-log.css`（1399/899 断点）、三个测试文件。
- 验收：1280 / 1600 / 1920 / 2560 四档截图无横向溢出、无文字重叠；测试绿。

## T3 卡片注册表与外壳

- 目标：新增 `queue-card-registry.js`；外壳改成头 / 身 / 尾三段并带 `data-card-size`；「常用」「不常用」两页的卡片清单改由注册表驱动。卡片内容与行为不变。
- 文件：新增 `queue-card-registry.js`、`system-queue-card-registry.test.mjs`；改 `queue-dashboard-card-base.js`、`queue-dashboard-cards-common.js`、`queue-dashboard-cards-secondary.js`、`queue-dashboard-view.js`、`work/fixtures/public-source-bundle.mjs`、四个队列测试文件。超过 8 个文件，先说明：这些文件是同一处改动的两端（注册表 ↔ 清单 ↔ 测试），拆开会出现中间态测试红。
- 验收：18 张卡的 key、顺序、控件 id 不变；重渲染仍然零结构性写入；注册表校验测试绿（key 唯一、尺寸合法、页签合法）。

## T4 卡片网格与尺寸

- 目标：`queue-matrix` 改成自适应网格；三种尺寸落地；去掉 `queue-layout-*` 编号类。
- 文件：`styles-queue-cards.css`、`styles-guard-summary.css`、`styles-responsive.css`、三个样式测试文件、`system-queue-dashboard-view.test.mjs`。
- 验收：1600 视口下每张可见卡片宽 ≥ 280px；卡片高度等于自身内容高度；测试绿。

## T5 卡片内容排版

- 目标：指标块、开关行、长文本截断、收益开关、居民订单槽位、丝绸建材 2/3/3、经验保护通栏。
- 文件：`styles-queue-cards.css`、`styles-queue-cards-detail.css`、`styles-account-layout.css`、三个样式测试文件。
- 验收：五个页签逐一截图；开关可点、文字不截断；测试绿。

## T6 其余区域

- 目标：左栏账号、右栏操作日志、组团订单、对话框、toast、空状态统一外观。
- 文件：`styles-action-log.css`、`styles-account-layout.css`、`styles-team-orders.css`、`styles-dialogs.css`、三个样式测试文件。
- 验收：导入对话框、支付宝登录对话框、toast、空状态截图；测试绿。

## T7 浅色主题（本次不做）

- 用户 2026-12-16 选定「深色现代」，浅色主题不在本次范围。
- 令牌按「加一套浅色值就能切换」的结构写，为以后留口子；本次不写浅色值、不加切换按钮。

## T8 文档

- 目标：新增 `docs/ui/console-ui.md`：样式分层、令牌清单、卡片三段结构、三种尺寸、「怎么加一张卡片」三步、测试清单。
- 验收：按文档从零加一张示例卡片（临时），排版正确，然后删掉示例。

## T9 收尾

- 目标：全量验证 + 前后对比。
- 内容：`npm run check`、全部前端测试、`system-package-plan.test.mjs`、四档宽度前后对比截图、更新 `acceptance.md` 与 `notes.md`。
