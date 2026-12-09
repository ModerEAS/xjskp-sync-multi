# 9905 实机验证 Runbook（四个新领取功能）

> 用途：等 9905 重新登录后，照这份清单一步步跑，每步都有「通过判据」和「失败怎么办」。
> 铁律：只碰 9905，请求间隔 >= 3 秒，只跑 once 不跑 loop，不遍历历史。

## 前置（必须先满足，否则全部跳过）

1. 9905 登录有效（最近一次同步在 24 小时内）。判据：`runtime/status/2088422287159905/garden-status.json` 的 mtime 是今天。
2. 控制台起来（`http://127.0.0.1:43722/api/health` 返回 ok）。
3. 另一个号（2088452519744405）保持 desiredState=stopped。**验证期间绝不能两个号同时跑。**
4. 验证前先记录基线：
   - `runtime/system/desired-runs/2088422287159905.json` 备份一份；
   - 账号设置的 5 个新开关当前值（应全部 false）；
   - `runtime/status/2088422287159905/garden-status.json` 以及 order-status 备份。

## 阶段 A：默认关 → 必须零请求（最重要，先做）

**做法**：5 个开关全部保持关闭，跑一次 once。

**判据（全部满足才算过）**：
- 日志里出现 `collectionPlan` 的 status 是 `disabled`；
- 日志里 `collectionClaimedCount` / `signClaimedCount` / `taskExtraClaimedCount` 全是 0；
- 搜日志里**没有**这四类请求：`gs.collectRwd.recv`、`gs.sign.`、`gs.taskWeek.recv`、`gs.roadGrow.recvBox`；
- 轮次汇总里有这四个状态字段且都是「关闭」文案。

**失败处理**：任何一个请求出现 → 立刻停，说明「fail-closed 没生效」，这是最严重的一类 bug（会误领），必须回滚默认值再查。

## 阶段 B：单开一个 → 确认真能领到

**顺序（一次只开一个，跑一次 once，间隔 >= 3 秒）**：
1. `claimDailySignReward`（签到，收益最确定）
2. `claimTaskWeekReward`（周活跃）
3. `claimRoadGrowBoxReward`（成长宝箱）
4. `claimCollectionTierReward`（花艺三线）

**每个的判据**：
- 日志出现对应接口的请求，且**发出次数 <= 单轮上限**（签到/花艺每轮 <= 5）；
- 领后账本变了（`$usrTot.sign.doneCount` / `taskTot.week.recvMap` / `roadGrow.gradeRecord` / `collectRwdTot.rwdMap[type].recvIds` 至少一项变化）；
- 没有 90000 会话过期、没有被服务端判异常的错误码。

**失败处理**：
- 90000 会话过期 → 登录失效，回阶段前置重新登录，**不要重试**；
- 参数被拒（接口返回错误）→ 记录原始错误码，**关回开关**，去查客户端 IArg 是否拼错；
- 报「账本读不出」→ 说明同步包里没有那个账本，记下 `shareTot`/`collectRwdTot` 的真实结构，回来改解析路径。

## 阶段 C：重复跑 → 必须不再请求

**做法**：把阶段 B 打开的开关保持打开，**再跑一次 once**。

**判据（这是防封号的核心）**：
- 第二轮日志里**同类接口请求数为 0**（因为账本已显示领过）；
- 若出现请求但被本地拦下，日志应显示「已领」而不是真的发出去。

**失败处理**：第二轮还在发 → 立刻关开关停止，说明「领过不再领」没做对，会天天重复领被服务端当异常。

## 阶段 D：恢复原状

1. 5 个开关**全部关回 false**；
2. 9905 的 desiredState 恢复成团对我交给你的原值（按前置里备份的那份）；
3. 把阶段 A~C 的日志摘出来，逐条写进 `docs/specs/2026-12-09-.../acceptance.md`。

## 顺带要取证的两件事（只读，不领）

1. `shareTot` 的真实结构（现在只见过空对象）→ 决定视频额度门控会不会退化成「永远放行」；
2. `collectRwdTot.rwdMap` 到底在不在同步包里 → 决定花艺三线能不能判「攒到第几档」。
这两条只要跑一次同步并打印同步包顶层键与对应子结构即可，**不需要发任何领取请求**。
