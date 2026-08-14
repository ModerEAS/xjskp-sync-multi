# 进度记录

## 2026-08-06

- 阶段：Draft / 只读侦察 + 原型产出
- 已侦察文件：
  - `work/system/public/index.html`（单页布局结构）
  - `work/system/public/app.js`（视图渲染器与数据契约）
  - `work/system/public/styles.css`（现有设计语言：深色青色主题）
  - `work/system/public/upper-dashboard-view.js`（状态摘要 / KPI）
  - `work/system/public/queue-dashboard-view.js`（队列矩阵）
  - `work/system/public/keyed-collections-view.js`（账号列表卡片）
- 结论：现有控制台信息架构扁平、控制和展示零散；需要重构为侧边栏导航 + 分视图的运营控制台结构。

## 2026-08-06（下午）

- 已产出高保真静态原型：
  - `docs/specs/2026-08-06-console-redesign/prototype/index.html`
  - `docs/specs/2026-08-06-console-redesign/prototype/styles.css`
  - `docs/specs/2026-08-06-console-redesign/prototype/app.js`
- 原型结构：侧边栏主导航（总览/任务控制/自动化监控/订单记录/设置）+ 顶部全局状态条 + 账号全局上下文切换。
- 预览方式：`python -m http.server 8756` 后访问 `http://localhost:8756/index.html`。

## 2026-08-06（晚间 · 按用户约束迭代）

用户提出两条约束，已应用到原型：

1. **所有数字按中文习惯四位一组**（如 `1,2480`、`128,4560`），已实现 `cn4()` 格式化函数并在总览/任务/订单/账号条全站统一。
2. **账号切换改为大 Tab 按钮**（替代下拉框），置于内容区顶部全局账号条中，字号加大便于点击；账号数据相互隔离，点击 Tab 后 KPI/资源/土地/任务/订单/设置等全部视图状态立即联动切换。

- 已给总览、任务控制、订单、设置各数据元素加 `id`，实现按账号整体刷新。
- 数据模型：`ACCOUNTS`（alpha/beta/gamma）每账号独立字段，含订单记录隔离。
- 验证：`cn4()` 输出正确（`12480→1,2480`、`1284560→128,4560`、`1240000→124,0000`）。

## 2026-08-06（夜间 · 总览第二行四列迭代）

用户要求总览第二行改为四列：

1. **土地概况**：可收获土地、下一批成熟（保留进度条）。
2. **水资源概况**（新）：水滴数、水车剩余桶数、水车下一桶状况（是否视频）、挑水工剩余桶数。
3. **雇佣概况**（新）：雇佣卡、雇佣槽位（已雇佣/总槽位）、珍珠（珍珠从原"资源"移入）。
4. **资产概况**（新）：金币、元宝、花坊币（新增）、建材/绸缎。

- 已将 `.grid.three` 改为 `.grid.four`（新增 `repeat(4, 1fr)` 样式，窄屏 1200px 降为 2 列）。
- 数据模型增加 `waterTotal/waterCart/waterVideo/waterCarrier`、`hireSlots`、`flower` 字段，`water1/water2` 移除。

## 2026-08-06（夜间 · 水滴数上限显示）

用户要求水滴数按「现有/最高可拥有」显示，非 VIP 上限为 65。

- 数据字段 `waterTotal` 改为 `waterNow + waterMax`（非 VIP 上限 65）。
- 展示格式：`现有 / 65`（如 `48 / 65`），该数值小无需 `cn4()` 分组。

## 2026-08-06（夜间 · 移除队列健康卡片）

- 用户对"队列健康"概念提出疑问并确认去掉该卡片。
- 已删除总览页"队列健康"卡片（活跃队列/完成率/失败队列/跳过次数）及 `ACCOUNTS` 中的 `qh` 数据字段、渲染逻辑；"风险预警"卡片由 `grid two` 改为独占一行的独立卡片。
- 顺带修复：beta 账号 `waterTotal: 1340` 旧字段未随水滴数改造更新，已改为 `waterNow: 26 / waterMax: 65`。

## 2026-08-06（夜间 · KPI 子描述按数据可用性裁剪）

用户要求：能获取到的子描述才展示，获取不到的去掉。侦察现有系统后：

| KPI 子描述 | 现有系统数据 | 结论 |
|---|---|---|
| 当前周期副题"第 4 步 · 正在执行" | 仅有内部英文步骤名（如 `loopStatusRefresh`），无中文步骤序号描述 | **移除** |
| 双倍金币副题"今日收益 +32.6%" | 仅 `doubleGoldRemainingText`（剩余时间），无今日收益统计 | **移除** |

- 保留：任务状态副题（可由 `startedAt` 计算运行时长）、风险副题（可由 `risk.cycleErrorCount`/`statusAgeText` 生成）。
- 已删除 `cycleSub`/`doubleSub` 字段与渲染逻辑；"当前周期 / 步骤"标签改为"当前周期"。

## 2026-08-06（夜间 · 任务控制移除检查游戏版本按钮）

- 用户要求任务控制页不需要"检查游戏版本"按钮，已删除该按钮（无 `id` 绑定，无其他关联代码）。

## 2026-08-06（夜间 · 任务控制新增自定义控制项集中卡片）

用户要求把分散在各队列卡片/视图的自定义控制项集中到任务控制页。已对照现有系统控制项逐一确认：

| 控制项 | 现有系统控件/字段 |
|---|---|
| 经验保护百分比 | `experienceGuardThresholdInput`（默认 0.5%，0 不设门槛） |
| 等级提升自动提交普通居民订单 | `ordinaryAutoSubmitToggle` |
| 上架花艺 | `flowerRackTargetSelect`（none/305101/301722/302003） |
| 珍珠雇佣卡保留量 | `pearlHireItemReserveInput`（默认 100 张） |
| 材料商城午夜前自动刷新购买 | `materialShopMidnightRefreshToggle` + `materialShopRefreshWindowStartInput`（默认 23:50）+ `materialShopRefreshMaxCostSelect`（0/1/2/4/8/12/16） |
| 自动提交莳花纪闻订单 | `cyclicStoryAutoSubmitToggle` |
| 49/99 触发放行、元宝续次数放行、守卫倍数 | `teamOrderTriggerProtectionEnabled` / `teamOrderPaidRenewProtectionEnabled` / `teamOrderGuardMultiplier`（默认 2，0-10） |

- 任务控制视图新增"自定义控制项"卡片，复用 `.setting-group/.setting-item/.toggle/.input` 样式；补 `select.input` 样式。
- `ACCOUNTS` 每账号新增 `ctl` 对象（三个账号取值各异），`applyAccount` 联动渲染。
- 待办：等待用户审阅原型 → 确认后 Frozen → Task 3 正式重构。

## 2026-08-06（夜间 · 移除自定义控制项小字说明）

用户要求移除刚新增的"自定义控制项"卡片下的小字说明：

- 删除自定义控制项卡片 10 处 `s-desc` 说明（经验保护、自动提交订单、上架花艺、珍珠保留、材料商城、莳花纪闻、组团控制等）。
- 其余区域小字说明**保留**：总览 KPI 副题（`kpi-task-sub`/`kpi-risk-sub`）、组团订单保护 3 处 `g-desc`、设置页 6 处 `s-desc`（含 `cred-account`）。
- 中途曾误删全部小字说明，已回滚恢复，最终仅保留自定义控制项的删除。

效果：仅"自定义控制项"卡片不再有灰色小字，其余区域照旧。lint 0 错误，预览已刷新。

## 2026-08-06（深夜 · 移除任务控制页"当前任务/账号信息"面板）

用户要求任务控制页不需要"当前任务"与"账号信息"面板：

- 删除 `index.html` 中 `<div class="grid two">` 下两个卡片（`ti-*` 表格、`ai-*` 表格，含 `ai-reset` 按钮）。
- 删除 `app.js`：三个账号的 `ti` 数据对象、`aiCred`/`aiCredClass` 字段及 `applyAccount` 中对应渲染逻辑。
- 保留：侧栏账号卡使用的 `server`/`level`/`exp`/`expMax` 字段。

效果：任务控制页现在只有"启动向导 + 自定义控制项"，更简洁。lint 0 错误，预览已刷新。

## 2026-08-06（深夜 · 自定义控制项分组 + 名称凝练 + 紧凑布局）

用户要求：自定义控制项名称文字凝练、按业务关系分组放置、每项不要占据一整行。

- **凝练名称**：经验保护百分比→保护阈值；等级提升自动提交普通居民订单→普通订单自动提交；珍珠雇佣卡保留量→珍珠卡保留量；材料商城午夜前自动刷新购买→午夜自动刷新；材料商城最大花费→最大花费；自动提交莳花纪闻订单→莳花纪闻自动提交；49/99 组团触发放行→49/99 触发放行；元宝续次数放行→元宝续次放行；组团经验守卫倍数→守卫倍数；上架花艺保持不变。
- **分组**（依据现有系统控制块归属）：
  1. 经验保护：保护阈值
  2. 自动订单：普通订单自动提交、莳花纪闻自动提交
  3. 花艺 / 珍珠：上架花艺、珍珠卡保留量
  4. 材料商城：午夜自动刷新、最大花费
  5. 组团订单：49/99 触发放行、元宝续次放行、守卫倍数
- **紧凑布局**：新增 `.ctl-group/.ctl-group-title/.ctl-grid/.ctl-item/.ctl-ctrl/.ctl-unit` 样式，`ctl-grid` 用 `repeat(auto-fill, minmax(230px, 1fr))`，每项横向一行内并列"名称+控件"，多列排布，不再独占整行。
- 控件 `id`（`ctl-*`）全部保留，`app.js` 无需改动。
- 效果：5 个分组卡片，10 项紧凑多列排列。lint 0 错误，预览已刷新。

## 2026-08-06（深夜 · 总览页重构：土地和水资源合并 / 资产重排 / 新增订单概况）

用户对总览页提出三项调整，已应用到原型：

1. **水资源概况合并入土地概况**：卡片标题改为「土地和水资源」，水资源 4 行（水滴数、水车剩余桶数、下一桶视频、挑水工剩余桶数）移入土地卡片下方，土地进度条保留。
2. **资产概况重排**：调整为 金币、元宝、花坊币、珍珠、雇佣卡、建材/绸缎 六行；珍珠、雇佣卡从原「雇佣概况」卡片移入资产卡片，雇佣卡片仅保留雇佣槽位。
3. **新增「订单概况」卡片**（数据源参照现有系统 `satinCompleted/satinLimit`、`materialCompleted/materialLimit`、`materialCooldown/satinCooldown`、视频订单判定）：
   - 建材 · 当日完成：`18 / 40`；建材 · 下一单：冷却中显示剩余冷却时间（`约 12 分钟后`）、可提交显示 `可提交`、视频订单显示 `视频订单`
   - 绸缎 · 当日完成：`25 / 30`；绸缎 · 下一单：同上三态
- 新增 `ACCOUNTS` 字段 `ordMaterial`/`ordMaterialNext`/`ordSatin`/`ordSatinNext`（三个账号取值各异，覆盖冷却/可提交/视频订单三态），`applyAccount` 补充渲染。
- 效果：总览第二行四列 = 土地和水资源 / 雇佣 / 资产 / 订单概况。lint 0 错误，预览已刷新。

## 2026-08-06（深夜 · 雇佣槽位并入订单概况）

用户要求把雇佣槽位合并到订单概况下：

- 删除「雇佣概况」卡片（仅剩雇佣槽位一行），雇佣槽位行（`res-hire-slots`，ID 保留）移入「订单概况」卡片末尾。
- 总览第二行由四列改为三列：土地和水资源 / 资产概况 / 订单概况；`grid four` 类改为 `grid three`（CSS 中 `.grid.four` 定义保留不删，已无引用）。
- `app.js` 无需改动（`res-hire-slots` ID 未变）。
- 效果：lint 0 错误，预览已刷新。

## 2026-08-06（深夜 · 任务控制页 4 项调整）

用户要求调整任务控制页：

1. **经验保护提示**：分组标题后新增 `exp-upgrade-hint`（距升级还需 X 经验），保护阈值 label 后新增 `exp-guard-hint`（距保护线 X）。由 app.js 动态计算（距升级 = expMax - exp；距保护线 = expMax×(1-阈值%) - exp，≤0 显示"保护已生效"），并在 `ctl-exp-guard` change 时实时刷新。
2. **上架花艺选项显示花瓶+花朵**：选项改为系统真实全名，如「丹青瓷瓶：轻紫大花葱 + 蓝叶苏铁 + 粉鹤芋」；select 宽度 140px→210px。
3. **名称纠正**：「珍珠卡保留量」→「雇佣卡保留量」；分组标题「花艺 / 珍珠」→「花艺 / 雇佣」（ID `ctl-pearl-reserve` 保留）。
4. **label 与控件间距**：`.ctl-item` 由 `justify-content: space-between` 改为 `flex-start` + gap 10px，消除名称与控件相距过远的歧义；新增 `.ctl-hint` 样式（12px、accent-2 色、nowrap）。

app.js 新增：`expUpgradeHint()`/`expGuardHint()` 辅助函数、`currentAccountKey` 全局变量、`ctl-exp-guard` change 监听。lint 0 错误，预览已刷新。

## 2026-08-06（深夜 · 总览订单概况 + 自动化监控三块重构）

用户要求：总览订单概况加「当日已提交居民订单数」；自动化监控参考现有控制台展示方式重构（常用=6 个普通居民订单槽位、莳花纪闻、组团订单）。

改动内容（参照现有系统 `queue-dashboard-view.js` / `cyclic-story-view.js` / `team-order-view.js` 展示方式）：

1. **总览-订单概况**：新增「🏠 居民订单 · 当日已提交」行 `#ord-resident`；三账号 `ordResident`：`28/60`、`12/60`、`0/60`。
2. **常用-普通居民订单卡片**：qc-body 改「今日完成 X · 可提交 Y/Z」；新增 `.ordinary-resident-order-slots` 6 槽位容器（3 列网格，参照现有控制台槽位：ready 显示需求、video/refill/blocked/empty 显示状态文本），数据 `ordinarySlots` 六项，渲染函数 `renderOrdinarySlots()`。
3. **莳花纪闻**：单卡片扩展为整行大卡片——`.queue-stats` 统计区（待提交/阶段/阶段剩余/当前订单/集芳笺/经验订单）+ 自动提交开关 + 3 个 `.cyclic-story-order-panel`（提交面板 N + 状态 badge；花朵名×数量 + 花朵 ID；指标：需求/库存、冷却、残页、经验、金币）+ 规则注释。数据 `cyclicStory`（stats/auto/stage/orders），渲染函数 `renderCyclicStory()`。
4. **组团订单**：修复原面板无 `id="tab-team"` 无法切换的问题，改造为整宽卡片——标题含「最近 7 天 · N 条」计数、说明、保护控制 3 行（原样保留）、按天分组归档列表 `.team-order-day-group`（日期·条数 + 4 列 grid，每项：完成时间、续开 badge（元宝续开/普通轮）、提交/刷新/跳过、经验/金币）。数据 `teamArchive`（total/days），渲染函数 `renderTeamArchive()`，空数据时显示「暂无组团订单完成记录」。
5. **tab 切换**：`querySelectorAll('.queue-grid')` 改为 `[data-queue-panel]`，四个面板统一加 `data-queue-panel` 属性。

三账号样例覆盖：alpha（正常运行：多状态槽位、阶段2就绪+冷却+库存不足、归档12条）；beta（待命：槽位部分运行、冷却中订单、归档6条）；gamma（凭据错误：槽位全空、阶段1未运行、无归档）。`node --check` 语法通过，lint 0 错误，预览已刷新。

## 2026-08-06（深夜 · 自动化监控三块按正式版控制台对齐）

用户澄清：「现有控制台」指**正式版**（`release/xjskp-sync-multi-next/work/system/public/`），不是本原型。据此将自动化监控三块逐项对照正式版源码（`queue-collections-view.js` / `cyclic-story-view.js` / `team-order-archive-view.js` / `styles.css`）修正：

1. **普通居民订单需求格式**：`荔枝 * 2` → `荔枝*2`（与正式版无空格格式一致，4 处数据）。
2. **莳花纪闻**：移除自动开关行内「阶段 badge」（阶段已在统计区，重复展示）；改为正式版结构——自动开关行右侧显示开关状态文本（`story-auto-state` 开启/关闭）+ 开关行下新增 `small.story-phase-status`（阶段状态文案，如「可提交冷却结束且库存充足的订单」）；订单面板改为 `section.cyclic-story-order-panel`（header 内 strong「提交面板 N」+ 胶囊状态 span，正式版语义），状态类 ready/cooling/shortage/waiting（冷却/等待为灰色胶囊、就绪绿色、库存不足黄色），`shortage` 面板的「需求/库存」指标格加红色强调类；面板新增空态 `p.cyclic-story-empty-message`（无订单时显示，如 gamma 的「活动开始后刷新订单」，不再渲染花朵/指标）。
3. **组团订单**：归档项头部改为正式版 `.team-order-card-heading`（time+续开 badge 左侧、右侧「详情」链接）；数据加 `htmlName` 模拟详情可用，无 `htmlName` 显示「详情不可用」灰色禁用链接；新增 `.team-order-detail-link`（+`.disabled`）样式。

数据模型调整：`cyclicStory.stage` → `phaseStatus`；`orders` 由 `status:[文本,类]` 改为 `{label, kind, statusText, messageText?, flower, id, metrics}`。gamma 三面板为 `kind:'waiting'` + `messageText`。验证：lint 0 错误、`node --check` 通过、预览已刷新。

## 2026-08-06（深夜 · 生成正式版改造 spec 文档）

用户要求：按照现在的原型对照原正式版控制台，生成一份改造 spec 文档，为正式控制台页面重构做准备。

- 本次为只读侦察 + 文档产出，未修改业务代码。
- 已完整核对正式版 `release/xjskp-sync-multi-next/work/system/public/` 关键实现：
  - `index.html`：monitor-panel 骨架（queueTabs 4 tab / queueMatrix / teamOrderPanel / automationStopBanner）。
  - `app.js`：`renderQueue` 数据流、`QUEUE_MODULE_GROUPS`、`buildOrdinaryResidentSlotsView`（6 槽位 boxId 1-6）、`buildCyclicStoryView`、`buildTeamOrderSettingsView`（49/99 放行、元宝续开、守卫倍数）、`renderTeamOrders`（按 profileId 过滤）、`getRecentCompletedTeamOrderGroups`（TEAM_ORDER_VISIBLE_DAY_COUNT=7）、`formatWanNumber`。
  - `queue-dashboard-view.js`：queue-card + queue-layout-common/secondary/activities-N、patchQueueState 三态、queue-stats 指标结构。
  - `queue-collections-view.js`：ordinaryResidentSlotsHost 6 槽位渲染（empty/refill/video/order + 需求 `名称*数量`）、cyclicNoteHost。
  - `cyclic-story-view.js`：buildCyclicStoryView 完整契约（phase 0-4、slots[3]、autoSubmitEnabled、shortage 状态）。
  - `team-order-archive-view.js`：createTeamOrderArchiveRenderer 四态（loading/error/empty/groups）+ 详情链接 `/artifacts/{profileId}/team-orders/{htmlName}`。
  - `dom-patch.js`：setTextIfChanged / setBooleanPropertyIfChanged / toggleClassIfChanged 等原子更新 API。
- 已产出/更新文档：
  - `spec.md`：重写为「正式版改造 Spec」，含双源基准、数据契约（7.x）、三块 UI 规格、技术方案、风险点。
  - `tasks.md`：拆分阶段 B（Task 3 三块改造 / Task 4 样式对齐 / Task 5 数据契约校准与回归）。
  - `notes.md`：新增正式版改造专项不确定点（phaseStatus 文本、htmlName 规则、7 天缓存、数据来源、scope）。
  - `acceptance.md`：补充正式版改造验收项（#16-21）。
- 结论：侦察充分，正式版已具备三块渲染能力，改造以校准数据流与样式为主；文档状态保持 Draft，等待用户确认后 Frozen。下一步：请用户审阅 spec 并确认改造范围（是否仅自动化监控三块）。
