# 控制台前端架构（work/system/public）

> 2026-12-16 重写后的结构。加卡片、改样式前先看这一页。

## 一句话

纯静态页面：HTML + CSS + ES Module，没有构建步骤，没有第三方依赖。服务端把 `work/system/public/` 原样发给浏览器。

## 文件分层

| 层 | 文件 | 职责 |
| --- | --- | --- |
| 页面骨架 | `index.html` | 所有元素的 id 都在这里；JS 只按 id 取节点 |
| 样式入口 | `styles.css` | 只有 `@import`，顺序：令牌 → 基础 → 各功能 → 响应式收尾 |
| 令牌 | `styles-tokens.css` | 颜色、间距、圆角、阴影、字号、字体、焦点环 |
| 基础元件 | `styles-base.css` | 重置、按钮、药丸、面板、顶栏、提示条 |
| 功能样式 | `styles-account-layout.css`、`styles-guard-summary.css`、`styles-queue-cards.css`、`styles-queue-cards-detail.css`、`styles-settings.css`、`styles-team-orders.css`、`styles-dialogs.css`、`styles-action-log.css` | 一个文件一个功能域 |
| 响应式 | `styles-responsive.css` | 断点；`styles-action-log.css` 末尾还有两条三栏断点 |
| 卡片注册表 | `queue-card-registry.js` | 每张卡片一条登记（key / 数据键 / 标题 / 页签 / 尺寸 / build / patch） |
| 卡片外壳 | `queue-dashboard-card-base.js` | 头 / 身 / 尾三段、状态类、待处理数 |
| 卡片实现 | `queue-dashboard-cards-*.js`、`queue-dashboard-card-experience-guard.js` | 各卡片自己的 build / patch |
| 卡片装配 | `queue-dashboard-view.js` | 按注册表建卡；render 时只打补丁 |
| 数据 | `app-*.js` | 请求、状态、构造 view（`app-queue-views*.js` 把后端状态变成每张卡的 view） |

## 样式规则（硬规矩）

1. **不写死颜色**。`#hex`、`rgb()`、`rgba()`、`hsl()` 只能出现在 `styles-tokens.css`。
   `work/system-ui-style-architecture.test.mjs` 会逐行检查。新样式文件全部改用令牌后，把文件名加进该测试的 `TOKENIZED_STYLE_FILES`。
2. 间距用 `--space-1` ~ `--space-6`，圆角用 `--radius-sm` / `--radius-md` / `--radius-lg` / `--radius-pill`，字号用 `--text-xs` ~ `--text-2xl`，阴影用 `--shadow-sm` / `--shadow-md` / `--shadow-lg`。
3. 颜色按用途选：底 `--bg`；面 `--surface` / `--surface-2` / `--surface-3`；凹陷 `--surface-sunken`；线 `--border` / `--border-strong`；字 `--text` / `--text-2` / `--text-3`；强调 `--accent` 系列；状态 `--ok` / `--warn` / `--danger` / `--info` 系列（每个状态有主色、浅色底、描边三个）。
4. 以后要做浅色主题，只需要在这里加一组 `[data-theme="light"]` 的颜色值。

## 卡片

### 三段结构

```text
.queue-card[data-queue-card=key][data-card-size=md|lg|full]
├─ header.queue-card-head[data-card-part=head]   标题 + 待处理数
├─ div.queue-card-body[data-card-part=body]      指标、开关、说明 —— 卡片自己往这里放
└─ footer.queue-card-foot[data-card-part=foot]   状态 + 规则
```

- 外壳由 `createCardShell(document, card, parts)` 创建；`parts` 决定要不要待处理数、状态行、规则行。
- 卡片内容一律 `record.body.append(...)`；规则类文字放 `record.footer`。
- render 阶段只改文字、属性、类名，不新增或删除节点（有测试断言「重渲染零结构性写入」）。

### 三种尺寸

| 尺寸 | 占格 | 适合 |
| --- | --- | --- |
| `md` | 1 格 | 少量指标、1 ~ 2 个开关 |
| `lg` | 容器至少两列宽时占 2 格 | 3 个以上开关、6 个以上指标 |
| `full` | 通栏 | 整行大面板（如经验保护） |

网格：`.queue-matrix` 用 `repeat(auto-fill, minmax(min(300px, 100%), 1fr))`，卡片用自然高度，`dense` 回填空格。

**卡片里不要写 `grid-column` 之类的布局 CSS**，占几格由登记的尺寸决定。

### 加一张卡片

1. **登记**：在 `queue-card-registry.js` 的 `COMMON_CARDS`（常用）或 `SECONDARY_CARDS`（不常用）里加一条。顺序就是页面上的顺序。
   - 简单卡片（标题 + 待处理数 + 状态 + 规则，可带指标）：
     ```js
     metricCard({ key: "free-water", data: "freeWater", title: "挑水工水滴", tab: "common", size: "md" }),
     ```
   - 复杂卡片：在对应模块里写 `createXxxCard(document, card, options)` 和 `patchXxxCard(record, view, document, options)`，再登记 `build` / `patch`。
   - 字段：`key` = 卡片标识（`data-queue-card`）；`data` = 数据键（view 里取数据的名字）；`title` = 标题；`tab` = 页签；`size` = 尺寸。
2. **接数据**：在 `app-queue-views.js` / `app-queue-views-secondary.js` 里，把后端状态整理成 `view.common.<data>` 或 `view.secondary.<data>`。
   通用卡片的 view 形状：`{ state: "idle" | "pending" | "blocked", hasData, pending, status, rule }`。
3. **跑测试**：
   ```text
   node --test work/system-queue-card-registry.test.mjs work/system-queue-dashboard-view.test.mjs work/system-queue-dashboard-cards.test.mjs work/system-queue-dashboard-patches.test.mjs work/system-queue-dashboard-renderers.test.mjs
   ```
   - 注册表测试检查：字段齐全、key 与数据键不重复、尺寸和页签合法、头 / 身 / 尾结构、占格决定。
   - `system-queue-dashboard-view.test.mjs` 里写死了「常用」页 12 张、「不常用」页 5 张的顺序和总数；加卡片后按失败提示更新那份清单。
4. **看效果**：启动预览服务（见下），切到对应页签截图。

### 不要做的事

- 不要给卡片写布局 CSS。
- 不要在 render 里重建 DOM。
- 不要把业务判断放进前端：前端只展示后端算好的结果。

## 测试

| 测试 | 管什么 |
| --- | --- |
| `work/system-ui-style-architecture.test.mjs` | 令牌齐全、加载顺序、已迁移文件不写死颜色、基础元件取令牌 |
| `work/system-queue-card-registry.test.mjs` | 登记合法、唯一、顺序、尺寸标记、三段结构、补丁数据对应、占格决定 |
| `work/system-queue-dashboard-*.test.mjs` | 每张卡片的控件、补丁行为、重渲染不重建 |
| `work/system-ui-copy.test.mjs`、`work/system-public-app*.test.mjs` | 页面文案与样式源码断言（改样式或文案时要同步改） |

## 本地预览

```text
node work/fixtures/task4-game-version-visible-server.mjs --port=8791
```

用假账号、拦截自动化 worker、不发任何游戏请求；打开 `http://127.0.0.1:8791/` 看界面。Ctrl+C 关闭并清理临时目录。
