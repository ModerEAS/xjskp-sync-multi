# 水车水桶领取与视频桶跳过开关规格

Status: Frozen
Date: 2026-08-09

## 背景

当前自动化通过 `runGardenCycle` → `autoReceiveWaterwheelBuckets` 处理水车：当存在需要补种或浇水的土地组、权威水滴快照确认不足且下一桶不是视频桶时，会调用 `gs.waterwheel.recv` 领取水桶中的水滴。

现有 `AUTO_HANDLE_WATERWHEEL=0` 是进程级兼容开关，关闭后连水车状态刷新都会跳过；控制台没有账号级的“只关闭水桶领取、仍保留状态展示”入口。用户需要在 `xjskp-sync-multi-next` 控制台中为每个账号独立控制是否领取水车水桶，并在该父开关下继续控制是否跳过视频桶。所有视频桶行为必须来自游戏官方客户端源代码，不按接口名猜测。

## 目标

- 在控制台“自动化监控 / 常用 / 水车水滴”卡片增加账号级“领取水车水桶”开关。
- 在父开关下增加账号级“跳过视频桶”子开关；父开关关闭时子开关置灰但保留已保存值。
- 开关默认开启，保持现有账号和直接运行场景的水车领取行为不变。
- “跳过视频桶”默认关闭，保持当前“遇到视频桶停止并保留”的行为不变。
- 开关按账号保存，保存后下一轮自动化循环生效，无需重启系统。
- 父开关关闭时不调用 `gs.waterwheel.recv/skip`，但继续保留水车状态同步、水滴/水桶数量及下一桶信息展示。
- 队列状态、待处理数量、日志和状态 JSON 明确反映开关状态，不出现“界面已关闭但仍领取”或“界面显示待领取但执行被关闭”的不一致。
- 子开关开启且当前确需补水时，按官方客户端“普通领取”顺序对当前视频桶执行 `gs.waterwheel.skip({}) → gs.waterwheel.recv({})`，跳过视频要求并领取该桶的基础 3–7 水滴。

## 非目标

- 不改变现有补水门禁：仍只在权威水滴不足且存在目标土地组时领取；门禁通过后，非视频桶直接 `recv`，视频桶仅在子开关开启时走 `skip → recv`。
- 不实现观看视频或 `UT.share(9, { opType: 1 })` 的 30 水滴奖励路径；“跳过视频桶”表示跳过当前桶的视频要求，然后通过 `recv` 领取当前桶的基础水滴，不是放弃当前桶。
- 不改变挑水工免费水 `gs.freeWater.recv` 的独立规则。
- 不改变种植、浇水、权威水滴快照和领取后同步校验规则。
- 不删除或改变进程级兼容开关 `AUTO_HANDLE_WATERWHEEL` 的既有语义。
- Draft 阶段不修改业务代码，不启动服务，不操作真实账号。

## 用户流程

1. 打开控制台并选择账号。
2. 进入“自动化监控” → “常用” → “水车水滴”卡片。
3. 卡片显示“领取水车水桶”复选框及“开启/关闭”状态。
4. 父开关下方显示缩进的“跳过视频桶”子开关。
5. 父开关开启、子开关关闭：下一桶是视频桶时保留视频桶，本轮不调用 `skip/recv`。
6. 父开关开启、子开关开启：确需补水且下一桶是视频桶时，对当前桶严格执行 `skip` 成功后 `recv`，领取当前桶的基础 3–7 水滴。
7. 父开关关闭：下一轮不调用 `gs.waterwheel.recv` 或 `gs.waterwheel.skip`；子开关置灰；卡片仍更新水滴、水桶和下一桶信息。
8. 未选择账号时两个开关均置灰，不允许操作。

## 业务规则

| 项 | 规则 |
| --- | --- |
| 设置键 | `autoReceiveWaterwheelBuckets` |
| 类型与默认值 | 布尔；默认 `true`，兼容当前行为 |
| UI 控件 id | `waterwheelBucketReceiveToggle` |
| 子设置键 | `skipWaterwheelVideoBuckets` |
| 子设置类型与默认值 | 布尔；默认 `false`，兼容当前“视频桶保留不领取”行为 |
| 子 UI 控件 id | `waterwheelVideoBucketSkipToggle` |
| 父子关系 | 父开关关闭或无账号时子开关 disabled；disabled 不覆盖子开关已保存值 |
| 开启行为 | 继续执行现有 `autoReceiveWaterwheelBuckets` 补水门禁；门禁通过后，普通桶直接 `recv`，视频桶按子开关决定保留或执行 `skip → recv` |
| 父开关关闭行为 | 本轮水车领取/视频桶跳过动作数和待处理数为 0；不调用 `gs.waterwheel.recv/skip`；记录结构化跳过原因 `profile-setting-disabled` |
| 视频桶识别 | 官方客户端规则：`advList.includes((count || 0) + 1)` |
| 子开关关闭行为 | 当前桶为视频桶时不调用 `skip/recv`，原因 `next-bucket-video-retained` |
| 子开关开启行为 | 仅在父开关开启且现有补水门禁通过时，对当前视频桶执行 `skip({})`；skip 成功回调后立即执行 `recv({})` 领取当前桶基础水滴 |
| 动作计数 | `skip → recv` 作为一次“视频桶基础领取”复合动作；只有 recv 通过现有同步校验后才计入 `receivedCount`，可另记 `videoBaseReceivedCount` |
| 状态同步 | 关闭领取开关不禁止 `gs.waterwheel.enter`/既有只读状态刷新，水滴、水桶、下一桶继续展示 |
| 挑水工免费水 | 独立于本开关；仍按现有时间窗、权威水滴不足和每日次数规则执行 |
| 种植/浇水 | 不绕过现有水滴门禁；若关闭水桶领取后其他来源仍不足，继续按现有缺水规则跳过 |
| 旧环境变量 | `AUTO_HANDLE_WATERWHEEL=0` 仍是更强的进程级总禁用；它只覆盖运行时实际生效值，不改写账号保存值 |
| 配置与生效状态 | `configuredAutoReceiveEnabled` 来自 profile；`effectiveAutoReceiveEnabled = configuredAutoReceiveEnabled && AUTO_HANDLE_WATERWHEEL !== "0"`；关闭原因区分 `profile-setting-disabled` 与 `runtime-disabled` |
| 子开关配置与生效状态 | `configuredSkipVideoBucketsEnabled` 来自 profile；`effectiveSkipVideoBucketsEnabled = effectiveAutoReceiveEnabled && configuredSkipVideoBucketsEnabled`；父关闭只让子功能不生效，不覆盖保存值 |
| UI 勾选值来源 | 两个复选框只回显当前 profile 的保存值；自动化状态只用于展示实际生效状态/关闭原因，不能反向覆盖复选框 |
| 保存链路 | `updateProfileSettings` → `POST /api/profiles/:id/settings` → 设置白名单 → runtime settings 文件 → `readProfileAutomationSettings()` |

## 官方客户端实现基线

- 基线：当前项目最新已下载的支付宝游戏中心官方包 `391.0.25`，本地清单与 `latest-game-info.json` 均标识该版本；本次没有重新联网查询 2026-08-09 是否又发布了更新版本。
- `WaterwheelCtrl` 的 `enter/recv/skip` 均使用空参数 `{}`；`skip` 是独立服务端写接口。
- `BucketMgr._removeBucket` 使用 `advList.includes((count || 0) + 1)` 识别视频桶。
- 普通桶直接 `recv`。视频桶在无法走视频路径时，官方客户端执行 `skip(success => recv())`，领取当前视频桶的普通基础水滴。
- `PWaterWheelAdDlg` 同时展示 `_normalRwdStr=3~7` 与 `_adRewardNum=30`；`_tap_btn_get` 对应普通领取，严格执行 `skip` 成功后再 `recv`。关闭弹窗且未领取时只执行 `skip`；视频奖励按钮走 `UT.share(9, { opType: 1 })`，不是 `recv`。
- 当前配置 `c_share[9]` 的视频奖励为 30 水滴、每日上限 6 次；普通桶配置为 3–7 水滴。自动化本需求不模拟视频/分享奖励。
- 完整证据、字节位置、哈希和推导边界见 `official-client-analysis.md`。

## 技术约束

- 设置层必须同时更新控制台侧和自动化侧的 `DEFAULT_PROFILE_SETTINGS`/`normalizeProfileSettings`：父开关默认 `true`，子开关默认 `false`。
- `PROFILE_SETTING_INPUT_KEYS` 必须加入两个新键；`mergeProfileSettings` 只接受布尔值，其他类型返回 `INVALID_PROFILE_SETTINGS`。
- 执行层在任何 `gs.waterwheel.recv` 请求前读取账号设置并短路，关闭路径不得进入领取和领取后同步轮询。
- `WATERWHEEL_IFACES` 增加 `skip`；视频桶基础领取必须建模为有序复合动作 `skip → recv`，不能直接对视频桶调用 recv。
- skip 本身不计领取成功，也不要求 `count` 或水滴增加；只要 skip 请求按官方接口成功，立即对同一桶调用 recv。
- skip 响应需要先合并到同步状态，但不能把它解释成已消耗一桶或已增加水滴。
- recv 之后复用现有 `getWaterwheelReceiveSyncState`、权威水滴刷新和 3–7 基础水滴差值校验；只有 recv 确认应用后才计入领取。
- skip 成功而 recv 失败时停止本轮并记录复合动作的失败阶段，本轮不得重复 skip；下一轮必须先 `enter` 刷新。如果服务器仍将该桶标记为视频桶，可重新执行完整 `skip → recv`；如果已变成普通可领状态，则直接 `recv`，不得预设 skip 一定改变 `advList`。
- 状态汇总层在关闭时将 `pendingWaterwheelActions` 与水车队列行 `pending` 归零，并同时暴露配置值、实际生效值、设置来源和结构化关闭原因。
- UI 复用现有 `queue-switch` 和增量 DOM patch 模式；允许增加最小的子级缩进/禁用样式，不用整卡 `innerHTML` 重绘。
- 子开关主文案保留“跳过视频桶”，必须紧邻说明“跳过视频观看，领取当前桶基础 3–7 水滴；不是丢弃该桶”，避免把 skip 误读为推进到下一桶。
- 仅在 `xjskp-sync-multi-next` 内定点修改；不向 `xjskp-sync-multi`、`xjskp-auto-system` 或其他副本同步。

## 验收标准摘要

- [ ] 父开关默认 `true`、子开关默认 `false`，均可按账号保存布尔值，非布尔输入被拒绝。
- [ ] 父开关关闭时，自动化不发送 `gs.waterwheel.recv/skip`，动作数和待处理数为 0，并记录明确跳过原因。
- [ ] 开关开启时，现有非视频桶领取门禁和领取后同步行为不变。
- [ ] 子开关关闭时遇到视频桶继续保留；子开关开启时严格按官方 `skip → recv` 顺序领取当前视频桶的基础 3–7 水滴。
- [ ] skip 成功不单独计为领取；只有随后 recv 通过同步校验才计入 `receivedCount`。
- [ ] 开关关闭时，水车状态刷新和卡片资源信息仍正常更新。
- [ ] 挑水工免费水、种植、浇水逻辑不被该开关直接关闭或绕过。
- [ ] UI 可保存、回显、失败回滚；未选账号时置灰。
- [ ] 相关定向测试、`npm run check`、`npm test` 通过；运行验证需另行遵守可见控制台和真实账号授权边界。

## 风险点

- 水车状态刷新和水桶领取目前同时受 `AUTO_HANDLE_WATERWHEEL` 影响；新账号开关只能包住领取路径，不能误包住只读状态刷新路径。
- `printSummary` 当前直接通过 `getAutoWaterwheelActions(waterwheelStatus)` 生成待领取数；只改执行函数会造成界面仍显示待领取，必须同步裁剪状态动作。
- 官方客户端只在 skip 成功回调中调用 recv，没有要求 skip 先推进 `count`；因此实现不能把 skip 解释成“丢弃一桶并移动到下一桶”。
- skip 成功但 recv 失败会形成部分完成状态；实现必须记录失败阶段并停止本轮，下一轮通过 `enter` 刷新后按服务端返回的当前桶状态重新规划，不预设一定直接 recv 或再次 skip。
- 官方弹窗的异常/关闭清理可能再次调用 skip，但服务端异常字段未被静态源码确认；自动化采用“本轮失败即停止、下轮先 enter 后重判”的安全策略，不机械复制 UI 清理副作用。
- `inspect-garden-dryrun.mjs` 为超大文件，后续实现必须围绕稳定函数边界定点修改，不做无关拆分或重构。
- 工作区已有用户文件和未提交内容；后续实现不得清理、覆盖或格式化无关改动。
