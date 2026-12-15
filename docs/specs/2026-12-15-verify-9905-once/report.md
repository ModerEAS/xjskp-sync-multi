# 9905 实机验证报告（2026-12-15）

- 触发：用户要求「用 9905 那个号测试一遍，可能有回归礼包之类的，检查下看看」
- 账号：9905（`2088000000000001`）。**主号 `2088000000000002` 全程未碰**（desiredState 一直是 stopped）。
- 结论：**一次 once 跑通**（exitCode 0 / 38 秒 / 无会话过期 / 状态文档正常）；**9905 不是回归玩家**，没有回归福利可领。

## 1. 环境与前置

| 项 | 起控制台之前 | 验完 |
| --- | --- | --- |
| 控制台 | 未运行 | 起于 20:03（pid 13200）→ 已关、lock 已删 |
| 9905 desiredState | stopped/stopped | stopped/stopped（一致） |
| 主号 desiredState | stopped/stopped | stopped/stopped（未动） |
| 9905 开关 | 水车领桶 true；9 个看视频/分享 true；循环便签 false；邮件自动领 false | 未变 |
| 9905 状态文件 | 12-08 23:04 | 12-15 20:05（已更新） |

基线存于 `runtime/tmp/verify-9905-20261215/baseline.json`。

## 2. 做了什么

1. 记录基线（desired-runs / 开关 / 状态文件 mtime 与大小）。
2. 后台起控制台：`node work/system/server.mjs --port=43722`（没带 `--open`）。
3. 健康检查 + 核对两个账号 desiredState 与基线一致。
4. `POST /api/profiles/2088000000000001/once`（带 `x-xjskp-session-token`，令牌不落盘）。
5. 读日志、状态文件、cycleSummary。
6. 只读探针确认回归福利字段（登录链 8 个请求，**业务请求 0 个**）。
7. 关控制台，删除被强杀残留的 `server.lock.json`，确认 node 进程 0。

## 3. once 结果

- 耗时 **38 秒**（20:04:56 → 20:05:30），`exitCode 0`，`reason=completed`，`category=normal`。
- 日志 2765 行、**97 种 step**；从登录链到 `cycleSummary` 全链路走完。
- 状态文档 4 份全部提交（`artifactCompletion` 全 `complete`）：`garden-status.json/html/md`、`order-status.json`。
- **没有** `90000` / `sessionExpired` / `expired` / `reconnect`。
- 7 条 error/fail 逐条定性（都不是异常）：

| # | step | 定性 |
| --- | --- | --- |
| 1 | videoShareClaimFailed shareId=9 | 服务端 `freeWater_tips1` 水滴已领取 → 幂等拒绝 |
| 2 | videoShareClaimFailed shareId=13 | 服务端 `freeWater_tips2` 不可补领尚未达到领取时间 → 正常 |
| 3 | videoShareClaimFailed shareId=14 | 服务端 `$fml_notJoined` 未加入任何公会 → 正常 |
| 4 | customerOrderRejectCompleted | 正常业务动作（没货，按官方按钮拒绝顾客订单） |
| 5 | customerOrderGenAfterReject | 冷却中跳过（`nextGenTime` 20:10:04） |
| 6 | fmlLandScanError | `gs.fml.enter` code 109（没公会），已设 900 秒冷却；**这就是 cycleErrorCount=1 那条** |
| 7 | materialShopHandleError | `gs.materialShop.enter` code 308 → 既有行为 |

## 4. 回归福利 / 礼包类检查

### 4.1 回归福利（sys_playerBack）

- 游戏数据里确有「回归福利」系统：`sys_playerBack`（回归签到 / 回归密令 / 召回码）。
- 客户端 `PlayerBackSignCtrl._onSyncData` 从同步包顶层 **`playerBackTot`** 读取回归数据 —— 有这个字段才会显示回归签到。
- **今天的同步包（46 个顶层键）里没有 `playerBackTot`**，和 12-09 完全一致（46 个键一个没多一个没少）。
  ⇒ **9905 目前不是回归玩家，没有回归福利可领。**
- 注：`$usrTot.openMap.sys_playerBack`（lvl 30、closed 0）只是「系统解锁」，不代表有资格。

### 4.2 在期活动（20 个）

- 20 个活动在期；名字里带「礼包」的 4 个：热卖礼包第十九期、精灵花抽奖礼包17期、五星时装抽奖礼包17期、蝴蝶兰联动礼包 → 全是**付费商店/抽奖**，按 §18.1 不做。
- 唯一「点一下就到账」的纯领取是 **为紫打call**（batch 122，每日 1 次，剩约 59 天）—— 12-09 已发现，**至今未接入自动化**。
- 530.0.16 新增活动（蝴蝶兰联动抽奖、巧理花庭、小动物百戏台、圣诞/新年等）定时任务报告已定性：抽奖/小游戏/SDK/付费 → 不做。

## 5. 没做 / 待定

| 项 | 说明 |
| --- | --- |
| 为紫打call 接入自动化 | 未做。每天 1 次纯领取，要做得按 §18.2 / §18.5 走「默认关 + 实机验证」。待用户决定 |
| 邮件自动领 | 9905 `claimMailRewards=false`（关闭）→ 邮件里若有东西没领。是否要开，待决定 |
| 新活动 | 按 §18.1 不做 |

## 6. 证据在哪

- `runtime/logs/2088000000000001/auto-plant-20261215-200456.log`（一次运行日志）
- `runtime/status/2088000000000001/garden-status.{json,html,md}`、`order-status.json`（12-15 20:05）
- `runtime/tmp/verify-9905-20261215/baseline.json`（起控制台前基线）
- `runtime/tmp/activity-sync-probe/actTot-dump.json`（12-15 20:08 只读探针同步包 dump；12-09 旧版备份为 `actTot-dump-1209.json.bak`）
