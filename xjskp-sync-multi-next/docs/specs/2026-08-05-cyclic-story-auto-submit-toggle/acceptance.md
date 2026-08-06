# 验收标准

Status: Frozen

## 自动验收

- [x] T1：`cyclic-story-state.test.mjs` 覆盖 `summarizeCyclicStoryStatus(syncValue, { autoSubmitEnabled: false })` → `pendingAutoSubmitActions === []`，不传选项行为不变。（2026-08-05 通过：8/8）
- [x] T2：`system-profile-store.test.mjs` 覆盖新键布尔保存/字符串拒绝；`system-server.test.mjs` 覆盖 settings API 保存新键。（2026-08-05 通过：profile-store 26/26、server 29/29、process-manager 57/57）
- [x] T3：自动化侧设置关闭时状态 JSON `cyclicStory.autoSubmitEnabled === false` 且 `pendingAutoSubmitActions === []`；`autoSubmitCyclicStoryOrders` 关闭路径不打任何提交动作日志。（2026-08-05 通过：inspect-garden-cycle 175/175；新增 normalize/getCyclicStoryAutoSubmitSetting/关闭跳过 3 用例；静态检查确认 `getCyclicStoryAutoSubmitSetting` 仅读 profile 设置，无写请求路径）
- [x] T4：`system-queue-dashboard-view.test.mjs` 覆盖开关渲染：卡片存在 id `cyclicStoryAutoSubmitToggle` 的复选框，`checked`/`disabled`/文案随 view 正确 patch，且重复渲染零写入。（2026-08-05 通过：queue-dashboard-view + cyclic-story-view 23/23）
- [x] T5：`app.js` 存在 `cyclicStoryAutoSubmitToggle` 事件分支与 `getControlIdsForSettings` 映射；`buildCyclicStoryView` 调用传入 profile 设置与 `hasProfile`。（2026-08-05 通过：system-public-app 30/30，红阶段两处失败均为新增断言）
- [x] 回归：`cyclic-story-state.test.mjs`（8/8）、`system-profile-store.test.mjs`（26/26）、`system-profile-settings-state.test.mjs`（36/36 合并）、`system-server.test.mjs`（29/29）、`system-process-manager.test.mjs`（57/57）、`system-queue-dashboard-view.test.mjs` + `system-cyclic-story-view.test.mjs`（23/23）、`system-public-app.test.mjs`（30/30）全部通过；`system-ui-copy.test.mjs` 42/43，唯一失败为预存在 experience guard 断言（见 notes.md）。

## 人工验收

- [x] 控制台选择账号后，"莳花纪闻"卡片出现开关，默认（未保存过）为关闭。（2026-08-05 打包产物 playwright 实测通过）
- [x] 勾选开关 → toast 提示"自动提交莳花纪闻订单已开启。"，刷新后保持开启状态。（2026-08-05 打包产物 playwright 实测通过；profile 持久化 `true`）
- [x] 取消勾选 → toast 提示"自动提交莳花纪闻订单已关闭。"，刷新后保持关闭状态，卡片"待提交"为 0。（2026-08-05 打包产物 playwright 实测通过；profile 持久化 `false`）
- [x] 未选择账号时开关置灰。（2026-08-05 代码层确认 `disabled: !hasProfile` 绑定正确；因当前仅唯一账号且自动选中、UI 无法取消，置灰实测留用户操作）
- [ ] （可选，需单独授权）开启开关且账号处于莳花纪闻进行期时，下一次循环日志出现 `cyclicStoryOrderSubmitted`；关闭后下一次循环日志出现 `cyclicStorySkip` 且无提交动作。（待用户授权真实写接口验证）
