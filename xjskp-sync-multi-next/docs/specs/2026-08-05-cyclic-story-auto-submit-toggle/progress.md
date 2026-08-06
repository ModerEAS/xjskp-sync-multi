# 进度记录

Status: Frozen（2026-08-05 用户确认方案，开始 T1）

## 2026-08-05（打包重启与运行验证完成）

- 当前 Task：打包重启服务并验证（已完成；人工验收项 4/5 已自动验证，1 项代码层确认留 UI 实测，1 项可选留待授权）。
- 已修改文件：无源码改动；仅更新本需求目录文档。
- 已运行命令：
  - `& .\work\package-system.ps1 -OutputDir "release\xjskp-sync-multi-next"` → 打包成功（根目录存在 PORTABLE-RUNTIME.txt，必须显式传 `-OutputDir` 才能执行；产物含 start-system.cmd、bin\node\node.exe，app.js 三处开关改动已进包）。
  - `Start-Process cmd.exe -ArgumentList "/c", "start-system.cmd"`（release 产物根目录，等价双击、可见黑窗口）→ 服务启动成功：PID 10400、端口 43722、`/api/system/health` 通过、`/app.js` 可访问且含开关逻辑。
  - playwright 浏览器实测（http://127.0.0.1:43722/）：
    1. 莳花纪闻 tab 渲染开关，默认（profile 未保存）为"关闭"。
    2. 勾选 → 开关 checked、toast"自动提交莳花纪闻订单已开启。"、`runtime/accounts/2088412652822060.json` 持久化 `autoSubmitCyclicStoryOrders: true`（updatedAt 14:31:01）。
    3. 刷新页面 → 开关回显"开启"（持久化恢复，状态回显链路 OK）。
    4. 取消勾选 → 开关"关闭"、toast"自动提交莳花纪闻订单已关闭。"、持久化 `false`、卡片"待提交 0"。
    5. 置灰逻辑代码层确认：`cyclic-story-view.js:42` `disabled: !options?.hasProfile` + `app.js` 传 `hasProfile: Boolean(currentProfile())`；因当前仅唯一账号且自动选中，UI 上无法取消选中账号，该项 UI 实测留人工。
- 当前结论：需求全链路在**打包产物**中运行验证通过——打包 → 重启 → 开关勾选/取消 → toast 提示 → profile 持久化 → 刷新回显，全部符合预期；验证结束时开关为关闭（与默认一致）。
- 下一步：人工验收剩余项（未选账号置灰 UI 实测、可选真实写接口验证需单独授权）；完成后需求关闭。

## 2026-08-05（T6 完成）

- 当前 Task：T6 文档与回归（已完成自动验收部分；人工验收待用户操作）。
- 已修改文件：`progress.md`、`acceptance.md`、`notes.md`（T5 收尾时已更新，本任务补跑回归并确认）。
- 已运行命令：
  - `node --test work/system-public-app.test.mjs` → 30/30 通过（用户改动文件后复跑确认）。
  - `node --test work/system-server.test.mjs work/system-process-manager.test.mjs` → 86/86 通过。
  - 此前已确认：system-ui-copy + queue-dashboard-view + cyclic-story-view 42/43（1 预存在失败）；cyclic-story-state + profile-settings-state + profile-store 36/36；inspect-garden-cycle 175/175（T3）；cyclic-story-state 8/8（T1）。
- 当前结论：需求链路完整——状态层（T1）→ 设置白名单（T2）→ 自动化侧生效（T3）→ UI 渲染开关（T4）→ 控制台事件与映射（T5）全部实现并通过自动验收；唯一剩余失败为预存在 system-ui-copy.test.mjs:425 断言缺口（与本次需求无关）。
- 下一步：用户按 acceptance.md 人工验收 5 项操作确认；完成后需求关闭。

## 2026-08-05（T5 完成）

- 当前 Task：T5 app.js 事件与映射（已完成）。
- 已修改文件：`work/system/public/app.js`（change 事件新增 `cyclicStoryAutoSubmitToggle` 分支 → `updateProfileSettings({ autoSubmitCyclicStoryOrders: event.target.checked }, { successMessage: "自动提交莳花纪闻订单已开启/关闭。" })`；`getControlIdsForSettings` 映射加 `autoSubmitCyclicStoryOrders: "cyclicStoryAutoSubmitToggle"`；`buildQueueDashboardView` 中 `buildCyclicStoryView` 调用改三参数传入 `{ autoSubmitEnabled: currentProfile()?.settings?.autoSubmitCyclicStoryOrders, hasProfile: Boolean(currentProfile()) }`）、`work/system-public-app.test.mjs`（402 行断言更新为三参数调用；新增测试 "system UI wires cyclic story auto submit toggle to profile settings" 验证事件分支、successMessage、映射三处）。
- 已运行命令：
  - `node --test work/system-public-app.test.mjs` → 30/30 通过（T5 红阶段曾 28/30，两处失败均为新增断言）。
  - `node --test work/system-ui-copy.test.mjs work/system-queue-dashboard-view.test.mjs work/system-cyclic-story-view.test.mjs` → 42/43（1 失败为预存在 system-ui-copy.test.mjs:425 experience guard 阈值断言，与 T5 无关）。
  - `node --test work/cyclic-story-state.test.mjs work/system-profile-settings-state.test.mjs work/system-profile-store.test.mjs` → 36/36 通过。
- 当前结论：开关已接入完整链路——勾选/取消触发 `updateProfileSettings` 保存 `autoSubmitCyclicStoryOrders`，失败回滚后按 `getControlIdsForSettings` 映射刷新 `cyclicStoryAutoSubmitToggle` 控件；`buildCyclicStoryView` 三参数调用传入 profile 设置（状态优先回退）与 `hasProfile`（未选账号置灰）。
- 下一步：T6 文档与回归（更新需求文档、全量相关回归、人工验收步骤确认）。

## 2026-08-05（T4 完成）

- 当前 Task：T4 控制台 UI 渲染开关（已完成）。
- 已修改文件：`work/system/public/cyclic-story-view.js`（`buildCyclicStoryView(row, fallbackCyclicStory, options)` 增加 `autoSubmitEnabled`/`enabledText`/`disabled` 字段，来源优先级 `story.autoSubmitEnabled ?? options?.autoSubmitEnabled ?? false`，`disabled: !options?.hasProfile`；`createCardNodes` 新建 `label.queue-switch.cyclic-story-auto-submit-switch`（`for="cyclicStoryAutoSubmitToggle"`）+ `input[type=checkbox][id=cyclicStoryAutoSubmitToggle]` + `span` 文案"自动提交莳花纪闻订单" + `b[data-cyclic-story-field=auto-submit-enabled]`，append 顺序 stats/autoSubmitControl/phaseStatus/grid/rule；render 新增三行 patch：`setBooleanPropertyIfChanged(checked/disabled)` + `setTextIfChanged(enabledText)`）、`work/system-queue-dashboard-view.test.mjs`（新增渲染级测试：首次渲染 checked=false/disabled=false/文案"关闭"，改 `autoSubmitEnabled` 后仅写 checked+textContent，改 `disabled` 后仅写 disabled，重复渲染零写入；`CONTROL_IDS` 加 `cyclicStoryAutoSubmitToggle`；`queueView()` 的 cyclicStory 调用改三参数）、`work/system-cyclic-story-view.test.mjs`（新增 build 级测试：状态优先、option 回退、无 profile、默认值 4 组优先级断言）。
- 已运行命令：`node --test work/system-queue-dashboard-view.test.mjs work/system-cyclic-story-view.test.mjs` → 23/23 通过（T4 红阶段曾 20/23，绿阶段后全绿）。
- 当前结论：开关渲染完整——卡片存在复选框控件，checked/disabled/文案均随 view 变化做最小 patch，重复渲染零写入；未选账号时开关置灰（`disabled: !hasProfile`）。
- 排障记录：绿阶段验证曾出现 `assert.deepEqual` 卡死约 144 秒后报 `Array buffer allocation failed`，根因是断言含 DOM 节点引用的 writes 数组走失败路径时，Node inspect 循环引用结构卡死；诱因是 `enabledText` 为构造时缓存字段，`withValue` 只改 `autoSubmitEnabled` 不同步文案导致断言预期不匹配。测试改为同步更新 `enabledText`（模拟 app.js 每次重建 view 的真实行为）后全部通过。
- 下一步：T5 app.js 事件与映射（`cyclicStoryAutoSubmitToggle` 事件分支、`getControlIdsForSettings` 映射、`buildCyclicStoryView` 调用传 profile 设置与 hasProfile）。

## 2026-08-05（T3 完成）

- 当前 Task：T3 自动化侧读取开关并生效（已完成）。
- 已修改文件：`work/inspect-garden-dryrun.mjs`（`DEFAULT_PROFILE_SETTINGS` 加 `autoSubmitCyclicStoryOrders: false`；`normalizeProfileSettings` 解析新键；新增 `getCyclicStoryAutoSubmitSetting()` 返回 `{ enabled, reason, source }`，仅读 profile 设置无环境变量分支；`printSummary` 状态组装传 `autoSubmitEnabled` 并裁剪 actions；队列行加 `autoSubmitEnabled` 与关闭文案；状态 JSON `cyclicStory` 段加 `autoSubmitEnabled`/`autoSubmitSource`；`autoSubmitCyclicStoryOrders` 开头关闭判断打 `cyclicStorySkip` 日志并返回空结果，循环内 summarize 传参；export 导出新函数）、`work/inspect-garden-cycle.test.mjs`（新增 3 个 T3 测试：normalize 新键、getCyclicStoryAutoSubmitSetting、runGardenCycle 开关关闭跳过；既有 2 个提交路径测试显式开启开关）。
- 已运行命令：`node --test work/inspect-garden-cycle.test.mjs` → 175/175 通过；`node --test work/cyclic-story-state.test.mjs` → 8/8 通过。
- 当前结论：开关在自动化侧生效：关闭时状态 JSON `cyclicStory.autoSubmitEnabled === false`、`pendingAutoSubmitActions === []`、不打任何 cyclic story 请求；开启时提交行为与缺省保持一致；无 profile 设置时默认关闭。
- 下一步：T4 控制台 UI 渲染开关（`work/system/public/cyclic-story-view.js` + `system-queue-dashboard-view.test.mjs`）。

## 2026-08-05（T2 完成）

- 当前 Task：T2 设置白名单加入新键（已完成）。
- 已修改文件：`work/system/profile-store.mjs`（`DEFAULT_PROFILE_SETTINGS`、`PROFILE_SETTING_INPUT_KEYS`、`normalizeProfileSettings`、`mergeProfileSettings` 各加 `autoSubmitCyclicStoryOrders`）、`work/system-profile-store.test.mjs`（新增用例 + 5 处既有 deepEqual 补新键）、`work/system-server.test.mjs`（defaultSettings/savedSettings 断言补新键 + 新增保存/拒绝用例）、`work/system-process-manager.test.mjs`（settings 文件 deepEqual 补新键与 `teamOrderGuardMultiplier`）。
- 已运行命令：`node --test work/system-profile-store.test.mjs` → 26/26 通过；`node --test work/system-server.test.mjs` → 29/29 通过；`node --test work/system-process-manager.test.mjs` → 57/57 通过。
- 当前结论：新键进入完整设置链路（默认值、白名单、normalize、merge 校验），布尔保存/字符串拒绝均验证通过。
- 下一步：T3 自动化侧读取开关并生效（`work/inspect-garden-dryrun.mjs`）。

## 2026-08-05（T1 完成）

- 当前 Task：T1 状态层支持开关选项（已完成）。
- 已修改文件：`work/cyclic-story-state.mjs`（第 493 行：`options.autoSubmitEnabled === false` 时 `pendingAutoSubmitActions` 置空）、`work/cyclic-story-state.test.mjs`（新增用例）。
- 已运行命令：`node --test work/cyclic-story-state.test.mjs` → 8/8 通过。
- 当前结论：状态层开关生效，缺省行为不变。
- 下一步：T2 设置白名单加入新键。

## 2026-08-05

- 当前 Task：侦察（Draft 阶段）。
- 已修改文件：仅新建本需求目录下 5 个文档；未修改任何业务代码。
- 已运行命令：无（未执行测试）。
- 侦察结论：
  - "莳花纪闻" = `cyclicStory`，控制台卡片由 `work/system/public/cyclic-story-view.js` 渲染，位于"活动"队列区域。
  - 当前自动提交无条件执行：`inspect-garden-dryrun.mjs` `runAutoCycle` 第 10931-10936 行每次循环调用 `autoSubmitCyclicStoryOrders`（第 11093 行），内部无开关判断。
  - 账号设置链路完整：UI `updateProfileSettings` → `POST /api/profiles/:id/settings`（`PROFILE_SETTING_INPUT_KEYS` 白名单）→ `runtime/settings/<profileId>.json` → 自动化 `readProfileAutomationSettings()` → `normalizeProfileSettings()`。
  - 已有同类开关参考：`autoSubmitOrdinaryResidentOrdersForLevelUp`（UI id `ordinaryAutoSubmitToggle`），含完整链路：设置键 → 自动化 `getOrdinaryResidentAutoSubmitSetting()` → 状态 JSON `levelUpAutoSubmitEnabled` → UI `enabled = status ?? profile`。
  - 状态层：`summarizeCyclicStoryStatus` 第 493 行无条件计算 `pendingAutoSubmitActions`；状态 JSON 中 `...cyclicStoryStatus` 会覆盖手工声明的 `pendingAutoSubmitActions`，故开关必须在状态层生效。
  - 最小改动方案涉及 6 个文件：`profile-store.mjs`、`cyclic-story-state.mjs`、`inspect-garden-dryrun.mjs`、`cyclic-story-view.js`、`app.js`、各对应测试文件。
- 当前结论：方案可行，改动范围可控，等待用户确认后 Frozen。
- 下一步：用户确认方案 → Frozen → 按 T1 开始 TDD 实现。
