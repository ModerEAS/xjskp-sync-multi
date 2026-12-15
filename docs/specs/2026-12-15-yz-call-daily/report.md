# 为紫打call 实机验证报告（2026-12-15/16）

- 账号：9905（`2088000000000001`）。**主号 `2088000000000002` 全程未碰**：settings 与基线逐字段一致（revision 9→9）。
- 方式：控制台 `node work/system/server.mjs --port=43722`（后台起、验完关、lock 已删、node 进程 0）；
  `POST /api/profiles/2088000000000001/once` × 4（带 `/api/session` 拿的临时令牌，不落盘）。
- 备份/证据：`runtime/tmp/yzcall-verify/{9905-before,main-before}.json`；
  日志：`runtime/logs/2088000000000001/auto-plant-20261215-235554.log` 等；账本：`runtime/status/2088000000000001/yz-call-daily.json`。

## 1. 四次 once 结果（时间线）

| # | 时间 | 日志 | 结果 |
| ---: | --- | --- | --- |
| 1 | 12-15 23:55 | `auto-plant-20261215-235554.log` | `yzCallDailyRecv {batchId:122, claimed:true, dayKey:2026-12-15}` ✅ 真实领到 |
| 2 | 12-15 23:56 | `auto-plant-20261215-235655.log` | **又发了一次**（`claimed:true`）→ 发现「跨进程账本没落盘」→ 修（见 §2） |
| 3 | 12-16 00:00 | `auto-plant-20261216-000013.log` | `yzCallDailyRecv {batchId:122, claimed:true, dayKey:2026-12-16}` ✅ 跨天新的一天，再领一次正确 |
| 4 | 12-16 00:01 | `auto-plant-20261216-000132.log` | `yzCallSkip {batchId:122, reason:already-claimed-today, dayKey:2026-12-16}` —— **无请求** ✅ 同日不再发 |

经验归类也生效：每次领取前日志都有 `experienceSettlementAudit {iface:"gs.actYzCall.dailyRecv", settlementKind:"none"}`（道具不产经验，经验保护不拦）。

## 2. 实机发现并修掉的问题

**跨进程重复请求**（第 2 次 once 暴露）：第 1 版账本只在进程内 `Map`，而 once 模式每次都是新进程 ⇒ 同一天第二次 once 又发了一次 `dailyRecv`。
修法：账本落盘到 `runtime/status/<profileId>/yz-call-daily.json`（从 `TEAM_ORDER_STOP_PATH` 同目录推导），读时合并内存账本；
新增 2 条「模拟新进程」测试（成功/失败两种落盘）。第 4 次 once 已证明同一天新进程会跳过、零请求。

> 第 2 次那次重复请求服务端是幂等拒绝（没有多发奖励）；如实记录，未掩饰。

## 3. 开关与收尾

| 项 | 起之前 | 验完 |
| --- | --- | --- |
| 9905 `claimYzCallDailyRewards` | 无该键（默认 false） | false（revision 8；只多此键，其余 settings 与基线一致） |
| 主号 settings | revision 9 | revision 9（未变） |
| 控制台 | 未运行 | 已关、lock 已删、无 node 残留 |
| 账本文件 | 无 | `{batchId:122, dayKey:"2026-12-16", ok:true}`（保留） |

## 4. 结论与待办

- 为紫打call 每日免费道具：**功能可用、默认关**；打开后每天最多一次请求，跨进程也不重发，失败当天停。
- 邮件自动领取：已实现（默认关）+ 开关可见，本次**未实机验证** → 保持默认关，待下次 9905 验证后再决定是否默认开。
