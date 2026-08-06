# 任务拆分

Status: Frozen（2026-08-05 用户确认全部决策点；每次只执行一个 Task）

## T1 状态层支持开关选项

- 目标：`summarizeCyclicStoryStatus(syncValue, options)` 支持 `options.autoSubmitEnabled === false` 时 `pendingAutoSubmitActions` 置空。
- 改动文件：`work/cyclic-story-state.mjs`。
- 验收：`work/cyclic-story-state.test.mjs` 新增用例：传 `{ autoSubmitEnabled: false }` 时 `pendingAutoSubmitActions` 为 `[]`；不传选项时与现状一致。

## T2 设置白名单加入新键

- 目标：`autoSubmitCyclicStoryOrders` 进入账号设置体系。
- 改动文件：`work/system/profile-store.mjs`（`DEFAULT_PROFILE_SETTINGS` 加 `autoSubmitCyclicStoryOrders: false`；`PROFILE_SETTING_INPUT_KEYS` 加 `"autoSubmitCyclicStoryOrders"`）。
- 验收：`work/system-profile-store.test.mjs` 新增用例：`mergeProfileSettings` 可保存布尔真值、拒绝字符串；`work/system-server.test.mjs` 新增用例：`POST /api/profiles/:id/settings` 可保存该键。

## T3 自动化侧读取开关并生效

- 目标：开关关闭时跳过莳花提交，状态 JSON 暴露 `autoSubmitEnabled`。
- 改动文件：`work/inspect-garden-dryrun.mjs`：
  1. `normalizeProfileSettings` 解析 `autoSubmitCyclicStoryOrders`（布尔，默认 false）。
  2. 新增 `getCyclicStoryAutoSubmitSetting()` 返回 `{ enabled, reason, source }`。
  3. 状态组装处 `summarizeCyclicStoryStatus(syncValue, { autoSubmitEnabled })`，`cyclicStoryActions` 关闭时为空，队列行与状态 JSON `cyclicStory` 段暴露 `autoSubmitEnabled`。
  4. `autoSubmitCyclicStoryOrders` 开头判断：关闭时打 `cyclicStorySkip` 日志并返回空结果。
- 验收：相关单测（`inspect-garden-cycle.test.mjs` 或现有状态组装测试）覆盖关闭行为；静态检查确认无写请求路径。

## T4 UI 卡片渲染开关

- 目标："莳花纪闻"卡片出现开关并正确回显。
- 改动文件：`work/system/public/cyclic-story-view.js`：
  - `buildCyclicStoryView(row, fallback, options)` 增加 `autoSubmitEnabled`、`enabledText`、`disabled` 字段（来源优先级：row/status 的 `autoSubmitEnabled` → `options.autoSubmitEnabled`）。
  - `createCardNodes` 新增 `queue-switch` 复选框（id `cyclicStoryAutoSubmitToggle`），render 中 patch `checked`/`disabled`/状态文案。
- 验收：`work/system-queue-dashboard-view.test.mjs` 新增用例覆盖开关渲染与零写入补丁。

## T5 app.js 事件与映射

- 目标：勾选/取消调用设置接口，失败回滚刷新正确控件。
- 改动文件：`work/system/public/app.js`：
  1. 事件监听 `cyclicStoryAutoSubmitToggle` → `updateProfileSettings({ autoSubmitCyclicStoryOrders: checked }, { successMessage })`。
  2. `getControlIdsForSettings` 映射 `autoSubmitCyclicStoryOrders: "cyclicStoryAutoSubmitToggle"`。
  3. `buildQueueDashboardView` 中 `buildCyclicStoryView` 调用传入 `{ autoSubmitEnabled: profile 设置值, hasProfile }`。
- 验收：控制台人工验收步骤见 acceptance.md；相关 UI 测试通过。

## T6 文档与回归

- 目标：更新需求文档，运行相关回归测试。
- 改动文件：`progress.md`、`acceptance.md`、`notes.md`。
- 验收：全部验收项标记完成或说明原因。
