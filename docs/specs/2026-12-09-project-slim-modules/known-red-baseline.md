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

**状态：已查明并已修复（2026-12-09 23:5x）。根因是「跑测试时的墙上时钟」，不是代码回归。**

### 根因

产品有一个**午夜临期清桶窗口**：每天 **22:30–24:00** 这 90 分钟内，
`getWaterwheelMidnightFlushState`（判定在 `work/garden-action-time.mjs`）会让水车桶**强制领取**
（临期不领就白扔了，这是产品有意为之）。

但窗口打开时，**每轮收桶上限会被顶到 60**（`inspect-garden-dryrun.mjs` 里那句
`Math.max(getWaterwheelMaxReceivesPerCycle(), 60)`），于是用例自己设的
`WATERWHEEL_MAX_RECEIVES_PER_CYCLE=1` 就失效了，会发出第 2 次 `gs.waterwheel.recv`。
用例第 171 行断言「收桶请求恰好 1 次」⇒ 失败。

⇒ **本地时间一过 22:30 就必红，之前必绿。** 这就是「上午 18 条、晚上 19 条」的全部原因。

### 为什么之前查不到

因为 **DI-1（20:10）、DI-2（20:50）、DI-3（21:31）三次读数都在 22:30 前**，
**DI-4a（23:04）、DI-4b（23:28）都在 22:30 后** —— 多出来的那条是**测量时刻跨过了那条线**，
和依赖注入无关。这条逻辑自 `b4e2d75`（2026-12-04）就存在，一直没被触发过。

### 更正此前记错的一条

**之前写的第 4 条证据是反的**：失败的是**第 171 行「收桶请求恰好 1 次」**（实测 `2 !== 1`），
**不是** `storedBucketCount`（第 174、179 行都是通过的）。
同理「全量跑绿、验收集跑红 = 跑法不同导致」也不成立 —— 本文件 4 条用例名字全以 `runGardenCycle` 开头，
带不带筛选做的事完全一样，结构上不可能有差异；那次观测只是两次测量**跨了 22:30**。

### 修复（已做）

同一个文件第 3 条用例**早就修过同一件事**（第 208 行设了 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0"`，
注释里写着「若不关窗口，用例在 22:30 之后必然失败」），**第 2 条用例漏了这行**。
本次按同样口径补上，**只加 6 行（5 行说明 + 1 行开关），没删改任何断言**。

- 修复后真实时钟（23:5x，窗口内）：**4 / 0 全绿**
- 反向取证：删掉那行 → 立刻 **3 / 1** 并报 `2 !== 1` → 加回 → 4 / 0
- 独立复核：同一文件加环境变量 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES=0` 跑 → 4 / 0；不加 → 3 / 1
- **验收集恢复为 154 / 136 / 18**，红名与原来逐条一致（修复前在窗口内是 19）

⇒ **验收集的 fail 数量重新可以作为回归信号**，不必再逐条比红名。
订单线 35 文件（224 / 209 / 15）仍是主要安全网。

### 遗留（已并入阶段二欠账第 1 项）

另有 **9 个测试文件**开了水车自动领取、引用了 `gs.waterwheel.recv`，但都**没有固定这个临期窗口**：
`water-baseline`、`water-lazysync`、`waterwheel-video`、`waterwheel-water-authority`、
`water-authority-snapshot`、`water-and-wait-errors`、`heartbeat-and-water`、
`gateway-sync-and-runtime-guards`、`heartbeat-status-refresh`。
今晚 23:04 / 23:26 两次全量读数里它们没红，说明目前没被触发，
**但理论上 22:30–24:00 都可能变成时钟敏感的隐性红**，需要逐个确认后统一加固。

详细取证见 `waterwheel-red-root-cause.md`（315 行，含假时钟对照表 F1–F6）。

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
