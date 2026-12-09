# 全量测试基线（2026-12-09 17:30 实测）

> 用途：判定「本次改动有没有引入新红」。任何一次改动后跑全量，**只与这份对比红名**。
> 命令：`bin\node\node.exe --test --test-timeout=120000 <runtime/tmp/_testlist.mjs 列出的 265 个文件>`
> （不要直接跑 `node --test work/`，会把大集成测试一并带上）

## 数字

| 项 | 值 |
| --- | --- |
| 测试文件 | 265 |
| tests | **2203** |
| pass | **2173** |
| fail | **30** |

## 30 条红的构成（全部为改动前就已存在）

| 组 | 条数 | 说明 |
| --- | ---: | --- |
| `runGardenCycle` 验收集 | 18 | 红名逐条稳定，拆分前就有 |
| 未进验收集的用例 | 9 | 已定性为「本来就红」（三个版本错误签名逐字相同） |
| `system-experience-guard-view` | 2 | 已确认既有红 |
| `time-authority-order-actions` 的源码断言 | 1 | **本次已修**（改用拼接夹具），修后 19/19 |

## 修后基线

**fail = 29**。若下次跑出 >29 或出现下表中没有的红名，即为新红。

## 附：18 条 runGardenCycle 红名（务必逐条比对，不要只看数量）

```
customer-order due event at a later serial cycle boundary
keeps refreshed inactive flower art list ... partial flower art data
generates customer orders before deciding there are no customer orders
keeps generating customer orders when existing orders do not fill the customer limit
does not receive a replacement cyclic note task in the same callback cycle
receives one ready cyclic note task from its callback sync
submits one ready cyclic story order and re-enters after success
highest experience strategy submits only the initial enter winner
submits ordinary resident orders beyond resident main task remaining progress
rechecks free speed-up after mid-cycle actions even without watering
rechecks a newly enabled 49/99 protection switch before an unsent resident action
releases the exact trigger reservation when the resident request fails
uses the explicit current satin task without enter
refreshes a missing special-order time once and does not submit an incomplete result
tries decorate at trigger-adjacent total when satin fails
submits a current satin task without enter and replans decorate from the satin response
keeps a completed decorate response and does not revive the old task next cycle
refreshes a missing special-order time once per Shanghai calendar day
```

## 附：第 19 条 runGardenCycle 红（DI-4a 期间出现，未定位）

```
runGardenCycle consumes exactly one local bucket when the receive advances the daily claim count
```

**状态：未定性，单独跟踪。** 2026-12-09 22:30 前后开始出现；当天上午 DI-1/2/3 三次跑都是 18 条、
不含它，DI-4a 收尾跑变成 19 条。

已取证的 4 条（都不支持「依赖注入改坏了」这个说法）：

1. 拿 DI 开始前的版本（提交 `ac89963`，主文件 8980 行）单文件回跑 → **同样红**；
2. 单独跑这一条（`--test-name-pattern`）→ **同样红**，排除「跨用例状态串」；
3. 在测试进程内直接探 `readVideoRewardAutomationSettings()` → `{enabled:false, source:"profile-setting"}`，
   **设置读取链路正常**（日志里那些 `settingSource:"default"` 不是「设置没关」造成的）；
4. 失败的断言是 `statusJson.waterwheel.storedBucketCount`（期望 1），
   **不是收桶请求发了两次**（`gs.waterwheel.recv` 计数那条断言是通过的）。

补充：也不是当天新加的两个默认开开关引起的 —— 在隔离副本里补上
`claimLevelUpShareReward: false` / `claimFlowerArtFirstShareReward: false` 重跑，照样红。

⇒ **验收集基线按 18~19 条记**。查清之前不要拿验收集的 fail 数量当回归信号，
要么逐条比红名，要么用订单线 35 文件（224 / 209 / 15）当安全网。

---

## 附：9 条未覆盖集的既有红

```
experience action blocking is visible in cycle errors and module health
experience regression lets an active team order settle atomically before blocking ordinary rewards
waitWithOnlineHeartTick generates customer orders during wait when next generation time expires
waitWithOnlineHeartTick returns immediately after generated customer orders are processed
waitWithOnlineHeartTick stops a partial mature harvest at the experience boundary
waitWithOnlineHeartTick syncs fresh status documents every five seconds without running cycle actions
waitWithOnlineHeartTick writes loop refresh snapshots without overwriting last action flow
per-order team checkpoints rethrow fatal errors before later resident-order actions
waitWithOnlineHeartTick records status refresh errors without aborting loop
```
