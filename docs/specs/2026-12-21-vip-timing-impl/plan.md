# 一日 VIP 卡时机与每日 VIP 礼包：实现方案（task-128）

- 日期：2026-12-21
- 状态：已实现，自动化测试通过；**未实机验证**（默认关闭）。
- 依据：`docs/specs/2026-12-21-vip-timing/plan.md`（只读研究）。本文不记录账号标识、昵称、本机路径或凭据。

## 1. 目标与非目标

目标：在**默认关闭**的前提下，新增两个受控动作：
1. 用卡 `gs.bag.use {iid:1008,num:1}`：仅本地 20:00–23:00 窗口（含 20:00、不含 23:00）、服务端账本确认背包 1008 数量 > 0、服务端 VIP 卡账本明确当前无生效 VIP、当日防重/冷却通过时，发一次。
2. 每日 VIP 礼包 `gs.rchgCard.recv {type:1}`：仅服务端 VIP 卡账本明确当前 VIP 生效、当日未领（`receiveTime` 不在本地今日）、当日防重/冷却通过时，发一次。

非目标：不买卡、不花元宝、不领 VIP 等级奖励、不买 VIP 商店、不做 NPC 贸易/管家/珍珠第 4 位；不新增账号设置键；不改既有默认开关；不自动实机。

## 2. 模块与开关

| 文件 | 职责 |
| --- | --- |
| `work/vip-timing-state.mjs` | 常量、开关/窗口解析、服务端账本提取（背包 1008 与 `rchgTot.cardMap["1"]`）、纯判定函数、两阶段状态落盘、状态摘要与脱敏状态段 |
| `work/vip-timing-line.mjs` | dryrun 周期薄适配层：单轮至多 1 次请求、发前 pending 落盘、请求、结果结案、回包合并、写 `automationState.vipTiming` |
| `work/vip-timing.test.mjs` | 核心行为/边界/防重/崩溃恢复/冷却/脱敏测试（12 条） |

### env 开关（默认全部关闭）

| env | 默认 | 说明 |
| --- | --- | --- |
| `AUTO_VIP_TIMING` | 未设置=关 | 仅 `1`/`true`/`on`/`yes`（大小写不敏感）开启；同时控制用卡与每日礼包；不新增账号设置键 |
| `AUTO_VIP_TIMING_USE_START_MINUTE` | `1200` | 用卡窗口开始（本地分钟，0–1439）；与 END 必须成对配置 |
| `AUTO_VIP_TIMING_USE_END_MINUTE` | `1380` | 用卡窗口结束（本地分钟，不包含；1–1440） |
| `VIP_TIMING_STATE_PATH` | 自动推导 | 可选状态文件覆盖；默认由 `PROFILE_SETTINGS_PATH` 推导 `runtime/system/vip-timing/<profileId>.json` |

窗口配置非法（缺一端、非整数、越界、start>=end）时 fail-closed，记 `window-config-invalid`，不发请求；默认窗口固定为 20:00–23:00（半开区间）。

## 3. 账本与判定（保守语义）

- 背包 1008：读 `$usrTot.data.bag`（回退 `$usrTot.usr` / `$usrTot` 的 `bag`/`itemMap`）。账本缺失、背包字段非对象、数量非有限非负数 → `bag-unknown`；数量为 0/缺键 → `no-card`；仅数量 > 0 才可能用卡。
- VIP 卡账本：只读 `rchgTot.cardMap["1"]`（并识别 `$nobleState` 合成字段：`unknown` → 未知；`known-none` → 判定为无 VIP）。`cardMap` 缺失/非对象/条目非对象/`isMain` 非法值/`invalidTime` 非空但无法解析 → `vip-unknown`，用卡与礼包都不发。
- 生效判定沿用客户端 `isValid` 口径：`isMain === true`（或 `1`）直接生效；否则 `invalidTime` 为合法时间且 > 当前时间 → 生效；`invalidTime` 缺失/0/已过期 → 当前无生效 VIP；仅用卡在后一种情况允许。
- 每日礼包已领判定沿用客户端 `hasReceived` 口径：`receiveTime` 缺失/0/空 → 视为今日未领；合法时间且本地自然日 == 今日 → `claimed-today`；其他合法日期 → 今日未领；非空但无法解析 → `gift-ledger-unknown` 不发。
- 数值时间戳兼容毫秒（≥1e11）与秒（×1000）；字符串用 `Date.parse`。所有日期判定用**本机本地时区**。

## 4. 请求纪律与状态落盘

- 单轮至多 1 次请求：优先用卡；同轮用卡成功后不再并发礼包，下一轮由新回包/同步账本判定礼包（订单顺序、每轮 1 次）。
- 两阶段：请求前先同步写 `pending`，写盘失败则 `state-write-failed` 不发；请求后写 `attempts` 并清 `pending`。
- 崩溃恢复：状态里遗留 `pending` 时绝不重发，恢复为 `unknown` 并进入 30 分钟冷却；状态文件损坏 → `state-corrupted`，零请求。
- 冷却：失败或结果未知后 30 分钟冷却；请求抛错记 `failed`，不重试本轮的同一请求。
- 防重：用卡/礼包各自记录 `lastSuccessDay` 与 `attempts[].day`；当日 success/unknown 阻断再次发送；礼包跨日按新本地日重新判定（仍需账本 `receiveTime` 不在今日）。
- 状态文件保留最近 50 条尝试；只包含动作类型、时间、结果枚举、脱敏错误（连续 ≥6 位数字替换为 `***`，≤200 字符）。

## 5. 契约、经验归类、打包与状态展示

- `work/automation-game-contract.mjs`：
  - `gs.bag.use`：`argSchema=G.GS.usrIface.IArg_use`，`argKeys=[iid,num]`，`ignoredArgKeys=[useDstValue]`（客户端 schema 为 `{iid,num,useDstValue}`；本实现仅发 `{iid:1008,num:1}`）。
  - `gs.rchgCard.recv`：客户端 `game.js` 字面量 `request2("gs.rchgCard.recv",{type:this.data.type})`；最新 game.js/g-data 未检索到对应 IArg schema，按 `literal` 登记，实际参数 `{type:1}`。
- `work/experience-settlement-iface.mjs`：两者加入 `NO_DIRECT_EXPERIENCE_IFACES`（`none`）：用卡只改 VIP 生效时间，礼包只给元宝/水滴，均不直接结算经验。
- `work/system/package-green.mjs`：`WORK_FILES` 增加 `vip-timing-state.mjs`、`vip-timing-line.mjs`；`RUNTIME_DIRS_TO_PRESERVE` 增加 `system/vip-timing`。
- `work/inspect-garden-dryrun.mjs`：周期中 `maybeOrderCultivationAction` 之后调用 `maybeVipTimingAction`，合并回包后的 `syncValue`。
- `work/automation-state.mjs`：新增 `vipTiming: null` 字段及 JSDoc；由适配层写入最近一轮脱敏结果。
- `work/status-document-store.mjs`：新增顶层 `vipTiming` 段（只读加载状态与账本摘要，不含原始回包、token、账号值）。

## 6. 实机验证步骤（现在不做；等测试号有卡且获授权）

1. 默认关闭：不设 `AUTO_VIP_TIMING`，只跑一次受控 `once`，确认 `vipTiming.enabled=false`、`envDisabled=true`、零请求、无状态文件。
2. 等测试号背包有 1008 后，先在本地 20:00–23:00 窗口内显式设置 `AUTO_VIP_TIMING=1`（其余 env 默认），只跑一次 `once`，预期最多 1 条 `gs.bag.use`；若回包带来生效 VIP，下一轮/下一次受控调用最多 1 条 `gs.rchgCard.recv`；总计**请求预算 ≤2**（两个接口各 1 次），间隔 ≥3 秒，不跑 loop。
3. 核对 `runtime/status/<测试号>/garden-status.json` 的 `vipTiming.lastRound`、`ledger` 与状态文件：确认 `pending=null`、attempts 记录正确、状态目录按预期生成。
4. 再跑一轮确认不重复请求（用卡当日 dup，礼包当日 dup/账本 `receiveTime` 今日）。
5. 任一失败/未知结果立即停手，核对冷却与 pending，不连发补试。
6. 验证通过前不得把默认值改为开启，不得进生产。

## 7. 当前证据边界

配置/客户端证据来自只读 plan 与本地客户端静态检索；服务端实际计时（+24h 还是自然日）、跨时区/服务器重置、`receiveTime`/`invalidTime` 的单位与更新时机、`gs.bag.use` 省略 `useDstValue` 是否被服务端接受、两接口真实回包字段均**未实机验证**。详见 `notes.md` 与 `acceptance.md`。
