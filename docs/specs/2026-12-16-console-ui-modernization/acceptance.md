# 验收标准与结果

Status: Frozen（实现完成；自动验收已跑，人工验收 M5 待用户做）

## 自动验收

| # | 项目 | 命令 / 方法 | 结果 |
| --- | --- | --- | --- |
| A1 | 语法 + 类型门禁 | `npm run check` | 通过（2026-12-16 收尾：语法 659 个文件；类型门禁致命 0 处 / 基线 0） |
| A2 | 样式与文案断言 | `node --test work/system-ui-copy.test.mjs work/system-public-app.test.mjs work/system-public-app-ui.test.mjs` | 通过（73 通过 / 0 失败） |
| A2b | 样式架构门禁 | `node --test work/system-ui-style-architecture.test.mjs` | 通过（4 通过 / 0 失败；10 个样式文件 0 处写死颜色） |
| A3 | 队列卡片行为 | `node --test work/system-queue-dashboard-view.test.mjs work/system-queue-dashboard-cards.test.mjs work/system-queue-dashboard-patches.test.mjs work/system-queue-dashboard-renderers.test.mjs` | 通过（0 失败） |
| A4 | 卡片注册表校验 | `node --test work/system-queue-card-registry.test.mjs` | 通过（6 通过 / 0 失败） |
| A5 | 绿色包含新增前端文件 | `node --test work/system-package-plan.test.mjs` | 通过（与另外 11 个文件合计 122 通过 / 0 失败） |
| A6 | 布局自检 | 预览服务 + 浏览器脚本量每张可见卡片的包围盒 | 通过（四档宽度见下表） |

UI 测试集合计（21 个文件）：228 个用例，226 通过，2 条失败是 `system-experience-guard-view.test.mjs` 的既有红（见 notes.md）。

### A6 布局自检的判定

- 每张可见卡片宽度 ≥ 280px（1600 视口）。
- 卡片高度等于自身内容高度（没有被同一行拉高）。
- 页面没有横向溢出：`scrollWidth <= clientWidth`。
- 卡片之间不重叠，全部落在 `queue-matrix` 范围内。

### A6 结果（T4 后，2026-12-16，「常用」页 12 张卡）

| 视口宽度 | 卡片宽度范围 | 窄于 280px | 被拉高 | 重叠 | 出界 | 网格横向溢出 | 页面横向溢出 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1280 | 407–826 | 0 | 0 | 0 | 0 | 0 | 0 |
| 1600 | 355–722 | 0 | 0 | 0 | 0 | 0 | 0 |
| 1920 | 312–961 | 0 | 0 | 0 | 0 | 0 | 0 |
| 2560 | 393–1210 | 0 | 0 | 0 | 0 | 0 | 0 |

另外 1024 / 768 / 390 三档宽度页面横向溢出均为 0（窄屏只保证不溢出，不做专门适配验收）。

## 人工验收

| # | 项目 | 方法 | 结果 |
| --- | --- | --- | --- |
| M1 | 四档宽度 | 1280 / 1600 / 1920 / 2560 截图，人工看文字截断、重叠、错位 | 部分：1280、1600 已人工看图；1920、2560 只有布局自检数据，未人工看图 |
| M2 | 五个页签 | 常用 / 不常用 / 莳花纪闻 / 花笺集芳 / 组团订单 逐一打开截图 | T5 后：五个页签都能打开并截图；「不常用」「组团订单」已人工看过；「莳花纪闻」「花笺集芳」预览账号无数据，只看到空状态 |
| M3 | 开关默认值 | 与改动前逐个对照，默认开 / 默认关不变 | 未在真实系统逐个对照；本次没改任何开关逻辑，开关默认值的单元测试通过 |
| M4 | 交互 | 账号选择、任务控制按钮、刷新、对话框、toast 能正常操作 | 部分：预览环境里点过五个页签、导入对话框开关、远程访问面板；真实系统未点 |
| M5 | 真实系统 | 用户自己的账号上打开控制台看一眼（只看不点「启动循环」） | 未验证 |

## 断言改写登记

实现时每改写一条源码断言，在这里记一行：原断言 → 新断言 → 原意是否保留。空表表示还没开始。

| 原断言（文件:行） | 新断言 | 原意 | 备注 |
| --- | --- | --- | --- |
| system-ui-copy.test.mjs:72 | `.shell { padding: var(--space-4) 0 var(--space-6) }` | 保留：外壳上下留白 | 数值从 16px/22px 改成间距令牌 |
| system-ui-copy.test.mjs:73 | `.topbar { margin-bottom: var(--space-3) }` | 保留：顶栏与内容之间留白 | 10px 改成间距令牌 |
| system-ui-copy.test.mjs:73 | `.topbar { margin-bottom: var(--space-4) }` | 保留：顶栏与内容之间留白 | T2 顶栏吸顶后留白从 --space-3 改成 --space-4 |
| system-ui-copy.test.mjs:74 | `.task-panel { gap: var(--space-3) }` | 保留：任务面板内部间距 | 10px 改成间距令牌 |
| system-ui-copy.test.mjs:134 | `.wizard-panel { padding: var(--space-3) }` | 保留：向导面板内边距 | 10px 12px 改成间距令牌 |
| system-ui-copy.test.mjs:102 | `.summary-columns { gap: var(--space-3) }` | 保留：摘要分组间距 | 8px 改成间距令牌 |
| system-ui-copy.test.mjs:105 | `.summary-panel .metric-grid { repeat(auto-fit, minmax(104px, 1fr)) }` | 保留：土地指标块自适应列数 | 最小宽度 86px → 104px，适配「标签在上、数值在下」 |
| system-ui-copy.test.mjs:106 | `.resource-grid, .risk-grid { repeat(4, minmax(0, 1fr)) }` | 保留：资源/风险指标块列数 | 从「最小 118px 自适应」改成固定 4 列，7 个资源排成 4+3 |
| system-ui-copy.test.mjs:110 | `.summary-panel .metric, … { display: grid }` | **有意改变**：指标块从「左标签右数值」改成「上标签下数值」 | 用户要求界面更现代；原意「摘要是紧凑指标块」保留 |
| system-ui-copy.test.mjs:111 | `.summary-panel .metric strong, … { overflow-wrap: anywhere }` | 保留：数值长文本可折行 | 选择器并入土地那组（无 metric 类名） |
| system-ui-copy.test.mjs:107 | `.land-section .countdown { grid-column: 2 }` | 保留：倒计时在土地指标块下方 | 从通栏改成只占指标列，不再顶到组名下面 |
| system-public-app-actions.test.mjs:177-178 | `.dashboard-grid { gap: var(--space-4) }`、`.console-column { display: grid; gap: var(--space-4) }` | 保留：栏间与栏内留白一致 | 16px 改成间距令牌（T2 改动，T3 补登记） |
| system-public-app.test.mjs:536 | `function createQueueCards(` | 保留：常用页卡片由统一的装配函数创建 | 装配函数从 `createCommonCards` 换成注册表的 `createQueueCards` |
| system-public-app-ui.test.mjs:35 | `patchQueueCards(COMMON_CARDS, common, view.common, document, renderOptions)` | 保留：常用页卡片按清单统一打补丁 | 同上 |
| system-public-app-ui.test.mjs:142 | （未改）`"flower-rack" … rule: "note"` | 保留：花架卡片的规则用 note 样式 | 源码拼接顺序调整：注册表排在最前，断言仍成立 |
| system-public-app.test.mjs:178-182 | `key: "waterwheel" … build: createWaterwheelCard … key: "video-reward" … key: "satin-material" …`、`key: "video-reward" … patch: patchVideoRewardCard` | 保留：卡片顺序（水车 → 看视频奖励 → 丝绸建材）与补丁对应关系 | 从旧的对象字面量改成注册表登记 |
| system-queue-dashboard-view.test.mjs:55-62 | `cards[11].getAttribute("data-card-size") === "md"`、`cards[12] … === "lg"` | 保留：顾客订单占 1 格、花架金币占 2 格 | 占格来源从 `queue-layout-*` 类名换成注册表尺寸；原 CSS「span 6」断言暂删，T4 用新网格规则重新断言 |
| system-queue-dashboard-view.test.mjs:188/196/265 | `findByAttribute(card, "data-card-part", "body").children.find(…)` | 保留：指标块、收益开关在卡片里 | 卡片外壳改成头/身/尾三段，内容在「身」里 |
| system-queue-dashboard-cards.test.mjs:29 | `label.parentNode === findByAttribute(card, "data-card-part", "body")` | 保留：开关行属于这张卡片 | 同上 |
| system-ui-copy.test.mjs:173 | `.queue-matrix { grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr)) }` | **有意改变**：卡片网格从「固定 12 列、每张占 3 列」改成「按容器宽度自动定列数」 | 原做法在 750px 宽的中间栏里只给每张卡 176px，是「又窄又高」的根因 |
| system-ui-copy.test.mjs:232 | `.queue-card[data-card-size="full"] { grid-column: 1 / -1 }` + `@container cards (min-width: 612px) { … "lg" … span 2 }` | 保留：卡片按登记的尺寸占格 | 尺寸由注册表给出，CSS 只负责落地 |
| system-ui-copy.test.mjs:235-236 | （删除） | 意图迁移 | 「丝绸建材、材料商城不占两倍宽」改由 `system-queue-card-registry.test.mjs` 的尺寸断言守住；旧选择器已不存在，原断言永远不会失败 |
| system-ui-copy.test.mjs:443-445 | `.queue-matrix { gap: var(--space-4) }`（超宽屏）；两条负向断言删除 | 保留：超宽屏卡片区更松；意图同上迁移 | 2100px 断点不再重设列数（自动列数已覆盖） |
| system-public-app.test.mjs:531-533 | 同上的 full / lg 两条规则；两条负向断言删除 | 同上 | 同上 |
| system-queue-dashboard-view.test.mjs:29（标题） | 标题改为「…registered as a two-cell card」 | 保留：花架金币是「不常用」页第一张、占 2 格 | 原来叫「占半行」，现在两列网格里 2 格就是通栏 |
| system-ui-copy.test.mjs:593 | `.experience-guard-queue-card .experience-guard-panel { repeat(auto-fit, minmax(200px, 1fr)) }` + 模式单选通栏 | **有意改变**：经验保护卡改成通栏后，小字段并排 | 原来通栏卡里也挤成一列 |
| system-ui-copy.test.mjs:401/405/411 | `gap: var(--space-1)`、`padding: 3px var(--space-1)`、`font-size: var(--text-xs)` | 保留：收益开关组的紧凑排布 | 4px / 11px 改成令牌 |

## 明确不验收

- 手机端：只保证不横向溢出，不做专门的适配验收。
