# 控制台重构（Console Redesign）— 正式版改造 Spec

- 状态：Draft
- 创建日期：2026-08-06
- 最后更新：2026-08-06
- 需求发起：用户反馈"控制台在控制和展示方面很零散，希望重构控制台页面，设计更合理更好看的原型"
- 本次主题：**按照现在的原型对照原正式版控制台，制定正式版控制台页面（重点是「自动化监控」）的改造规格**

## 1. 参考基准（双源约定）

- **展示目标（改造基准）**：原型 `docs/specs/2026-08-06-console-redesign/prototype/`
  （`index.html` / `app.js` / `styles.css`），其中「自动化监控」三块展示已按正式版对齐。
- **改造对象（现有实现）**：正式版 `release/xjskp-sync-multi-next/work/system/public/`
  （`index.html` / `app.js` / `queue-dashboard-view.js` / `queue-collections-view.js` / `cyclic-story-view.js` / `team-order-view.js` / `team-order-archive-view.js` / `styles.css` / `dom-patch.js` / `upper-dashboard-view.js` / `keyed-collections-view.js`）。
- **约定**：用户明确「现有控制台」指**正式版**，原型只是原型。一切展示方式以正式版为参考源，原型用于沉淀改造后的视觉/结构目标。

## 2. 背景

### 2.1 宏观背景

当前正式版控制台为单页布局，所有功能平铺在同一页面：

- 顶栏集中展示端口 / PID / 刷新时间 / 运行锁 / 游戏版本等 meta 信息
- 左侧为账号面板（账号启动向导 + 账号列表 + 重置凭据）
- 右侧自上而下为：任务控制面板、状态摘要面板（土地/水滴/资源/风险）、自动化监控面板（队列标签页 + 队列矩阵 + 组团订单控制台）

既有问题：

1. 信息架构扁平，没有分层导航，内容拥挤。
2. 状态摘要以纯文本为主，缺少 KPI 卡片、进度条等可视化。
3. 队列监控卡片全部平铺，主次不分。
4. 设置类功能与日常操作混排。

### 2.2 已完成的原型迭代

原型已按正式版数据契约与展示方式完成多轮迭代，其中「自动化监控」三块展示已对齐正式版：

1. **常用 · 普通居民订单 6 槽位**：`普通居民订单` 卡片内渲染 6 个槽位，槽位状态 = ready（显示 `名称*数量` 需求）/ video / refill（补位倒计时）/ blocked（等待刷新）/ empty（空槽位）。
2. **莳花纪闻**：整行大卡片 = `.queue-stats` 统计区（待提交/阶段/阶段剩余/当前订单/集芳笺/经验订单）+ 自动提交开关 + `story-phase-status` 阶段状态文案 + 3 个提交面板（ready/cooling/shortage/waiting）+ 空态。
3. **组团订单**：整宽卡片 = 标题（含「最近 7 天 · N 条」计数）+ 说明 + 49/99 放行 / 元宝续次放行 / 守卫倍数保护控制 + 按天分组归档列表（`.team-order-day-group`，每项含时间、续开 badge、提交/刷新/跳过、经验/金币、详情链接）。

## 3. 目标

将**正式版控制台**按原型展示方式重构，具体为：

- **自动化监控页面**（优先级最高）：
  1. 常用 tab 的「普通居民订单」卡片改造为 6 槽位展示，槽位状态与需求格式对齐正式版 `queue-collections-view.js`。
  2. 莳花纪闻 tab 改为整行大卡片（统计区 + 自动提交 + 阶段状态 + 3 提交面板 + 空态）。
  3. 组团订单 tab 改为整宽卡片（保护控制 + 最近 7 天按天分组归档 + 详情链接）。
- 保持后端 API 与数据源不变，前端渲染层最小改动。
- 复用现有渲染架构（View 对象 + renderer + `dom-patch.js` 原子更新），不引入框架/构建工具。

## 4. 非目标

- 本次不改动后端 API 与数据源（`server.mjs`、`status-summary.mjs`、各 `*-view.js` 的数据契约）。
- 本次不改变自动化业务逻辑。
- 本次不引入前端框架、构建工具或新依赖（保持原生 HTML/CSS/JS）。
- 本次不处理手机端/平板端适配（桌面优先）。
- 本次不改动账号面板、任务控制、状态摘要、设置等非本次范围页面；如必须动，先停止并说明影响范围。

## 5. 用户流程

1. 打开正式版控制台 → 默认进入「常用」tab。
2. 在「常用」tab 查看 6 个普通居民订单槽位：每个槽位直观显示可完成（需求 `名称*数量`）、视频订单、补位倒计时、等待刷新、空槽位。
3. 切换到「莳花纪闻」tab：查看统计区、自动提交开关、阶段状态、3 个提交面板（就绪可提交 / 冷却中 / 库存不足 / 等待）。
4. 切换到「组团订单」tab：查看保护控制（49/99 放行、元宝续次放行、守卫倍数）与最近 7 天按天分组归档；点击详情链接跳转归档详情。
5. 全程数据随选中账号联动，空状态 / 错误状态正常展示。

## 6. 业务规则

- **账号上下文**：所有队列视图基于当前选中账号，切换账号时队列状态、莳花纪闻、组团归档同步切换。
- **普通居民槽位**：固定 6 槽位，映射 `boxId 1-6`；状态机 = empty / refill / video / order（order 细分 ready / blocked）。
- **需求格式**：`名称*数量`，无空格（与正式版一致）。
- **莳花纪闻阶段**：0 未开放 / 1 预告期 / 2 进行期 / 3 兑换期 / 4 已结束 / unknown；阶段状态文案来自阶段 + 订单状态推导。
- **组团归档**：仅显示最近 7 天（`TEAM_ORDER_VISIBLE_DAY_COUNT = 7`）完成记录，按天分组；每项含 `time + badge(元宝续开/普通轮) + htmlName→详情链接`。
- **数字格式化**：经验/金币等大数值用 `formatWanNumber`（万位缩写）。

## 7. 数据契约（正式版现状，改造实现依据）

### 7.1 队列总览（`status.queue`）

- 周期 / 步骤：`view.cycle` / `view.step`。
- 卡片状态机：`pending / idle / blocked`（`patchQueueState` 类切换）。
- 卡片布局类：`queue-card queue-layout-common-N`（N=1..7）、`queue-layout-secondary-N`（N=1..6）、`queue-layout-activities-1`。
- 指标结构：`.queue-stats > .queue-stat`（label + strong），支持 metric / pairMetric（`a/b`）/ videoMetric / prefixedMetric / wrappedMetric。

### 7.2 普通居民订单（`gardenData.ordinaryResidentOrders.orders`）

- 每订单字段：`boxId`、`refillPending`、`cdTime`、`remainingMs`、`isVideo`、`canFinish`、`requirements[]`（`itemId` / `name` / `need`）。
- `buildOrdinaryResidentSlotsView` 输出 `{ slots[6] }`，每槽位：`{ boxId, mode: empty|refill|video|order, state, statusText, remainingSeconds, serviceWaiting, requirements }`。
- `queue-collections-view.js` 渲染：empty「空槽位」/ refill「等待补位 x 秒」/ video「视频订单」/ order 需求 `名称*数量`，blocked「等待刷新」；容器 `#ordinaryResidentSlotsHost`。
- 卡片头部控件：`ordinaryAutoSubmitToggle`（等级提升自动提交）、`ordinary-enabled` 状态文本；指标：今日完成 / 可完成（可完成/总数）/ 放行原因。

### 7.3 莳花纪闻（`cyclicStory` / `gardenData.cyclicStory`）

- `buildCyclicStoryView` 输出 View：`{ cardState, pendingCount, phase, phaseText, phaseStatus, phaseRemaining, orderCount, scoreItemName("花史残页"), score, expCurrent, expMax, slots[3], autoSubmitEnabled, enabledText, disabled }`。
- 每提交面板 slot：`{ mode: order|inactive|empty, state: ready|cooling|shortage|unknown, statusKind: generic|cooling|shortage, statusText, messageText, flowerName, flowerId, cost, have, missing, cooldown, page, experience, gold }`。
- 结构：`.queue-stats` 统计区 + `.story-auto-row` 自动提交开关 + `.story-phase-status` 阶段状态 + 3 个 `section.cyclic-story-order-panel`（header：strong「提交面板 N」+ 胶囊状态 span）+ 空态 `p.cyclic-story-empty-message` + `.cyclic-note` 规则说明。
- 状态类：ready 绿色 / cooling、waiting 灰色 / shortage 黄色（库存不足）；shortage 面板「需求/库存」指标加红色强调类。

### 7.4 组团订单（`team-orders` API + 设置）

- 设置视图 `buildTeamOrderSettingsView`：`{ hasProfile, triggerReleaseEnabled, triggerMode: protected|forced|released, doubleGoldRemaining, paidRenewReleaseEnabled, guardMultiplier, guardMultiplierBusy, guardFormulaText }`。
- 归档渲染 `createTeamOrderArchiveRenderer`：view `{ loading, error, profileId, dayCount, visibleCount, groups: [{dateLabel, count, items}] }`，四态 loading / error / empty / groups。
- 每归档 item：`{ runId, finishedAt, timeText, paidRenew, renewalText, htmlName, submittedCount, refreshedCount, skippedCount, exp, gold }`。
- 详情链接：`/artifacts/{profileId}/team-orders/{htmlName}`；无 `htmlName` 或 `profileId` 时显示「详情不可用」（灰色禁用链接 `.team-order-detail-link.disabled`）。
- `getRecentCompletedTeamOrderGroups(items)` 按天分组，最多 7 天。
- 保护控制 DOM：`#teamOrderProtectionControl`（49/99 触发放行、元宝续次数放行、守卫倍数）。

### 7.5 渲染基础设施

- `dom-patch.js`：`setTextIfChanged` / `setBooleanPropertyIfChanged` / `toggleClassIfChanged` / `setAttributeIfChanged` / `setValueIfChanged`。
- 列表渲染：`createKeyedList + reconcile + LIS`（`keyed-collections-view.js` / `queue-collections-view.js`）。

## 8. UI 规格（三块改造明细）

### 8.1 常用 · 普通居民订单 6 槽位

- 卡片标题「普通居民订单」，保留自动提交开关与状态文本。
- 卡片内新增 6 槽位容器（`#ordinaryResidentSlotsHost`，已存在），3 列网格。
- 槽位渲染优先级：video > refill > ready > blocked > empty。
  - ready：需求 chips（`名称*数量`）。
  - refill：`等待补位 X 秒`（服务端补位时 `等待服务端补位`）。
  - video：`视频订单`。
  - blocked：`等待刷新`。
  - empty：`空槽位`。

### 8.2 莳花纪闻

- 单卡片占满整行（`queue-layout-activities-1`），`data-queue-card="cyclic-story"`。
- 统计区 `.queue-stats`：待提交 / 阶段 / 阶段剩余 / 当前订单 / 集芳笺 / 经验订单。
- `.story-auto-row`：自动提交开关 + 状态文本（开启/关闭）。
- `.story-phase-status`：阶段状态文案（如「可提交冷却结束且库存充足的订单」）。
- 3 个提交面板 + 空态消息（无订单时不渲染花朵/指标，显示如「活动开始后刷新订单」）。

### 8.3 组团订单

- 整宽面板（`#teamOrderPanel`），标题「组团订单挑战」+ 说明（仅显示最近 7 天的完成记录）。
- 保护控制 3 行（49/99 触发放行、元宝续次数放行、守卫倍数）原样保留。
- 归档区按天分组：`.team-order-day-group`（日期 · 条数）+ 每项 `.team-order-card-heading`（左侧 time + 续开 badge，右侧详情链接）+ 指标（提交/刷新/跳过 + 经验/金币）。
- 空数据：显示「暂无组团订单完成记录」。

## 9. 技术方案

- 保持「View 对象 + renderer + `dom-patch.js`」架构。
- `queue-dashboard-view.js` 已具备三块所需渲染能力（ordinary 卡片含 `ordinaryResidentSlotsHost`、cyclic story renderer、team order settings、archive renderer），改造以**校准数据流与样式**为主：
  1. `app.js` 的 `renderQueue` 数据流已调用上述 renderer，确认 view 字段映射正确。
  2. `styles.css` 补齐三块展示所需的槽位 / 面板 / 归档样式（对齐原型最终视觉）。
  3. `index.html` 保持现有骨架（monitor-panel / queueTabs / queueMatrix / teamOrderPanel），必要时小范围调整 DOM 容器。
- 优先复用现有 CSS 类（`queue-card` / `queue-stats` / `queue-stat` / `queue-switch` 等），新增样式集中在槽位、莳花纪闻面板、组团归档。
- 多账号联动沿用现有 `state.selectedProfileId` 过滤机制（`items.filter(item => item.profileId === state.selectedProfileId)`）。

## 10. 验收标准摘要

见 `acceptance.md`。要点：

- 常用 tab 显示 6 槽位，覆盖 5 种状态展示，需求格式无空格。
- 莳花纪闻整行大卡片：统计区 / 自动开关 / 阶段状态 / 3 面板 / 空态齐全。
- 组团订单：保护控制 + 7 天分组归档 + 详情链接（含不可用态）。
- 切换账号联动正确；空状态 / 错误状态正常；lint 与 `node --check` 通过。

## 11. 风险点

- `app.js` 单文件较大（约 2000 行），改造时尽量只改 view 字段映射与 renderer 调用，避免大范围重构。
- 部分展示字段来源未在本次侦察中逐一核对（如 `phaseStatus` 文本推导、`htmlName` 拼接规则、7 天缓存），实现前需对照正式版源码确认。
- 详情链接依赖 `htmlName` / `profileId`，异常时需保证「详情不可用」兜底。
- 原型为静态模拟数据，字段名可能与真实数据存在细微差异，实现阶段需校准。
