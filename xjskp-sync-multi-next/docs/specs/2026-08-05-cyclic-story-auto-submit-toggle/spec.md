# 莳花纪闻自动提交开关规格

Status: Frozen
Date: 2026-08-05

## 背景

`2026-08-04-cyclic-story-auto-submit` 已实现"莳花纪闻"（`cyclicStory`，活动 `actCyclicStory`，tmpType `4003`）订单自动提交。当前自动化循环（`runAutoCycle` → `autoSubmitCyclicStoryOrders`）**无条件执行**提交动作：只要活动存在、phase 为 2 且订单就绪就提交，每轮最多 3 单，不刷新/不付费。

控制台"自动化监控 / 活动 / 莳花纪闻"卡片目前只有状态展示，没有控制入口。用户无法按账号暂停莳花纪闻自动提交。

## 目标

- 在控制台"莳花纪闻"卡片内新增一个账号级开关，控制该账号的自动化循环是否执行莳花纪闻订单自动提交。
- 开关默认关闭，与已有 `autoSubmitOrdinaryResidentOrdersForLevelUp` 开关默认值一致。
- 开关状态按账号保存，保存后下一次循环立即生效，无需重启系统。
- 开关关闭时：不执行任何 `gs.actCyclicStory.recvOrderRwd` 写请求；状态 JSON 与卡片中的"待提交"计数为 0；卡片展示关闭状态。
- 开关状态在卡片上可见：开启显示"开启"，关闭显示"关闭"。

## 非目标

- 不改变莳花纪闻提交的业务规则（阶段 2 判断、冷却、库存、每轮最多 3 单、不刷新/付费、经验保护）。
- 不修改 `getAutoSubmitCyclicStoryActions` 的纯函数行为（它继续按状态计算"可提交动作"，开关只在状态汇总与执行层生效）。
- 不改变其他活动/订单/种植的自动化行为。
- 不新增环境变量或命令行开关（沿用现有账号设置文件 `PROFILE_SETTINGS_PATH` 链路）。
- 不启动、停止或操作真实账号来验证本需求。

## 用户流程

1. 打开控制台 → "自动化监控" → 活动区域"莳花纪闻"卡片。
2. 卡片上出现"自动提交莳花纪闻订单"复选框开关。
3. 勾选 = 开启：下一次自动化循环开始提交就绪订单；卡片显示"开启"。
4. 取消勾选 = 关闭：下一次循环跳过莳花提交；卡片显示"关闭"，待提交计数为 0。
5. 未选择账号时开关置灰不可操作。

## 业务规则

| 项 | 规则 |
| --- | --- |
| 设置键 | `autoSubmitCyclicStoryOrders`（布尔，默认 `false`） |
| UI 控件 id | `cyclicStoryAutoSubmitToggle` |
| 关闭行为 | 自动化侧跳过 `autoSubmitCyclicStoryOrders` 执行并打 `cyclicStorySkip` 日志；状态 JSON 的 `pendingAutoSubmitActions` 置空；队列行 `pending` 为 0、`state` 为 idle |
| 状态来源优先级 | 服务端状态 `cyclicStory.autoSubmitEnabled`（自动化侧读取的设置真值）优先，其次本地 profile 设置 |
| 无账号 | 开关 `disabled`，不可操作 |
| 保存链路 | 复用现有 `updateProfileSettings` → `POST /api/profiles/:id/settings` → `PROFILE_SETTING_INPUT_KEYS` 白名单 → runtime settings 文件 → 自动化 `readProfileAutomationSettings()` |

## 技术约束

- 状态层：`summarizeCyclicStoryStatus(syncValue, options)` 增加 `options.autoSubmitEnabled`，为 `false` 时 `status.pendingAutoSubmitActions = []`；缺省保持现有行为（视为开启），不影响其他调用点。
- 自动化层：`normalizeProfileSettings`（inspect-garden-dryrun.mjs 本地版）解析新键；新增 `getCyclicStoryAutoSubmitSetting()` 返回 `{ enabled, reason, source }`；`autoSubmitCyclicStoryOrders` 开头判断关闭即返回空结果；状态 JSON `cyclicStory` 段暴露 `autoSubmitEnabled`。
- UI 层：`buildCyclicStoryView` 增加 `options`（`autoSubmitEnabled`、`hasProfile`）；卡片节点新增 `queue-switch` 复选框（复用现有样式与 `dom-patch` 渲染模式）；`app.js` 增加事件监听与 `getControlIdsForSettings` 映射。
- 复用现有 `queue-switch` 样式，不新增 CSS。
- 设置键加入 `DEFAULT_PROFILE_SETTINGS` 与 `PROFILE_SETTING_INPUT_KEYS`。

## 验收标准摘要

- [ ] 状态层：`summarizeCyclicStoryStatus(syncValue, { autoSubmitEnabled: false })` 的 `pendingAutoSubmitActions` 为 `[]`；不传选项时行为不变。
- [ ] 设置层：新键可经 `mergeProfileSettings` 保存（布尔校验），未知键仍被拒绝。
- [ ] 自动化层：设置关闭时 `autoSubmitCyclicStoryOrders` 不发送写请求并打跳过日志；状态 JSON 暴露 `autoSubmitEnabled`。
- [ ] UI 层：卡片渲染出开关，勾选/取消调用设置接口，状态回显正确，无账号时禁用。
- [ ] 回归：现有莳花纪闻、普通居民订单开关相关测试全部通过。

## 风险点

- `summarizeCyclicStoryStatus` 有多个调用点（inspect-garden-dryrun.mjs 第 4663、8973、11094、11144、11201 行等），改动必须保持缺省行为不变。
- `...cyclicStoryStatus` 展开会覆盖状态 JSON 中手工声明的 `pendingAutoSubmitActions`，因此开关必须在状态层生效，而非只改执行函数。
- 工作区已有未提交修改；实现只做定点增量，不覆盖或整理既有改动。
- 真实账号写接口不可用离线测试冒充；验收以单测与静态检查为主。
