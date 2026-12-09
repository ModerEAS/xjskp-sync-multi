# 任务拆分（WebUI 开关连锁重构）

Status: Draft
关联: spec.md
约束: 本文所有 Task 都在用户把 spec 改为 **Frozen** 之后才允许执行。Draft 阶段只读。

---

## 阶段 0：前置确认（不可自动完成）

### T0-1 确认水车 4 种组合的实机语义

- 目标：确认「share(9) 之后再 skip + recv」服务端是否真的**同时发 30 与基础 3–7**。
  当前只有代码路径证据（inspect-garden-dryrun.mjs:4457-4519），**没有实机证据**；
  客户端的二选一实现（game.js PWaterWheelAdDlg）反证「单桶只发一份」。
- 方式：需用户授权独占一个测试账号，跑 1 轮 once，观察 waterwheelVideoBucketSkip 与 videoShareClaim 日志 + 水滴增量。
- 验收：同一次桶循环里出现 videoShareClaim(shareId=9, ok:true)，且随后水滴增量 ≈ 3–7（或 ≈ 30+3–7）。
- 阻塞：**未确认前，UI 单选组选项 2 的收益文案只能写「约」，且必须标注「未实机验证」。**

### T0-2 确认 claimWaterwheelVideoReward=false 时的 env 回退是否保留

- 目标：inspect-garden-dryrun.mjs:14664-14673 在账号设置显式 false 时仍回退 env（fail-open）。
- 决策人：用户。选项 A 保留（向后兼容）/ 选项 B 改成严格读账号设置（与其它 6 项一致）。
- 影响：选 B 需改 dryrun + 补 1 条回归测试；选 A 则 UI 必须显示「env 覆盖中」。

---

## 阶段 1：模型层（纯函数，可 TDD）

### T1 新增 work/system/public/switch-chain-model.js

- 目标：把 31 个开关的关系网从 1136 行的 DOM 模块里抽出来，做成可测试纯函数。
- 内容（3 个导出）：
  1. buildSwitchGroups(settings) → 6 组视图（父子层级、互斥组选项、disabled 推导）；
  2. estimateWaterwheelDaily(settings, view) → 桶数/单桶区间/日限/合计文案；
  3. collectSwitchNotices(settings) → [{ key, level, text }]（未接线 / 默认值漂移 / env 覆盖）。
- 验收：文件 ≤ 300 行；不 import 任何 DOM；纯函数（同入参同出参）。
- 依赖：无。

### T2 work/system-switch-chain-model.test.mjs

- 目标：先写测试再写实现（TDD）。
- 必须覆盖：
  - 水车 4 种组合的映射与文案分支（skip × reward）；
  - 从属关系 7 组：residentOrderDailyTarget←autoSubmitOrdinary、mailClaimRespectExperienceGuard←claimMailRewards、
    flowerRackAutoSelectTargetArt←flowerRackTargetArtId、materialShop 两项←materialShopMidnightRefreshEnabled、
    cyclicStoryOnlyHighest←autoSubmitCyclicStory、autoCompleteCyclicNoteHighest←autoHandleCyclicNote、
    teamOrderPaidRenew←teamOrderTrigger；
  - collectSwitchNotices 三类：商城水滴礼包（无候选）、双倍金币（花架/团队单依赖）、经验保护（横切）；
  - 缺数据时输出 - 而不是 NaN/0。
- 验收：bin\\node\\node.exe --test work/system-switch-chain-model.test.mjs 全绿；失败用例必须在实现前红一次。

---

## 阶段 2：水车卡（改动最敏感，先做）

### T3 queue-dashboard-view.js：水车卡改单选组

- 目标：把 3 个开关（父 + 2 子）改成「父 checkbox + 1 个 4 选 1 radio 组 + 本轮预计行」。
- 保留：waterwheelBucketReceiveToggle 这个 id（被 PROFILE_SETTINGS_CONTROL_IDS 与测试引用）。
- 移除：waterwheelVideoBucketSkipToggle / waterwheelVideoRewardToggle 两个 checkbox（改由 radio 组承载）。
- 验收：DOM 里只有 1 个 checkbox + 4 个 radio；新 id 形如 waterwheelVideoBucketMode1..4。

### T4 app.js：复合控件 + 事件 + 视图字段

- 目标：
  1. 新增 PROFILE_SETTINGS_COMPOSITE_CONTROLS（1 控件 ↔ 2 键）；
  2. applyProfileSettingsControlStates 为单选组算「任一键不可改则整组禁用」；
  3. change 事件一次提交 updateProfileSettings({ skipWaterwheelVideoBuckets, claimWaterwheelVideoReward })，只弹 1 个 toast；
  4. buildWaterwheelQueueView 增加 videoBucketMode 与 estimateText 字段。
- 验收：切换 4 个选项 → 两键同步变化；只弹 1 个 toast；无中间态回跳。

### T5 styles.css：3 个新 class

- .queue-radio-group（单选卡片列表）、.queue-switch-tree（从属缩进 + 左侧竖线）、.queue-switch-warning（⚠ 徽标）。
- 验收：与现有 .queue-switch（styles.css:1252 附近）视觉一致；不引入新主题。

---

## 阶段 3：其余卡片（按组推进，一组一 Task）

### T6 B 组：免视频奖励卡（7 → 6 项 + 依赖提示 + 无候选标注）
### T7 C 组：订单卡（顾客 mask 说明、居民父/子、团队单父/子 + 双倍金币依赖）
### T8 E 组：花架 / 珍珠 / 材料商城（父/子 + env 覆盖提示 + 「无总开关」说明）
### T9 F 组：莳花纪闻 / 花笺集芳 / 邮件 / 等级奖励补领（视觉层级 + 默认值标注）
### T10 D 组：经验保护卡 + 12 处「受经验保护约束」徽标

- 每个 Task 独立验收：该组卡片 DOM 结构 + 文案 + 不破坏其它组。
- 依赖：T1/T2 完成（模型层是唯一事实源）。
- 注意：T3–T10 都在改 queue-dashboard-view.js 与 app.js 的**同一文件**，必须串行合并，不要并行写。

---

## 阶段 4：同步断言与收尾

### T11 更新被文案锁定的测试

- work/system-queue-dashboard-view.test.mjs（244/253/278/383/449/495/501/1037）
- work/system-public-app.test.mjs（20/185/268/279）
- work/system-ui-copy.test.mjs
- 验收：四个文件全绿；**不允许删断言**，只允许按新结构改写。

### T12 修正 spec.md §4.2 的 10 处注释/文案漂移

- 只改注释与描述字符串，不改任何逻辑。
- 验收：改动 diff 中不含 if / === / ?? 之类的逻辑变更。

### T13 人工验收（T0-1 结论回填）

- 按 acceptance.md 的 6 条人工项在浏览器里逐条过；把「未实机验证」标注按 T0-1 结论更新。

---

## 顺序与依赖

~~~
T0-1 ──┐
T0-2 ──┼──> T1 ──> T2 ──> T3 ──> T4 ──> T5 ──> (T6..T10 串行) ──> T11 ──> T12 ──> T13
       └──────────────────────────────────────────────────────────────┘
~~~

- T0-1/T0-2 需要用户授权，**不阻塞 T1/T2 开工**（模型层先把「未验证」做成数据字段）。