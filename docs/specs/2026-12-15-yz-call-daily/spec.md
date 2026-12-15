# 为紫打call 每日免费道具自动领取（2026-12-15）

Status: 已实现 + 9905 实机验证通过；开关默认关闭（用户确认后再开）。

## 1. 需求

用户 2026-12-15：「为紫打call + 邮件自动领取开关」。为紫打call 是当时在期 20 个活动里**唯一「点一下就到账」的纯领取**
（9905 报告 §4.2 已记录：batch 122，每日 1 次，剩约 59 天），当时未接入自动化。

## 2. 依据（只读侦察，未连账号）

- 活动手册 `docs/specs/2026-12-09-gameplay-handbook/activities.md` §4.3：
  - `gs.actYzCall.dailyRecv { batchId }` 是**纯领取**；客户端面板 `_initUI` 进界面就自动调 `_dailyRecv`，
    判据是 `ext.yzCallData.drTime`（今天领过就跳过）；
  - 奖励：每日免费 **荧光棒 ×3**（道具 1034），当天不领作废；
  - 档位奖必须先 `draw` 投棒（消耗道具），本工程**不做**投棒。
- 活动实例在同步包 `actTot.map[batchId]`：`tmpType=5801`，活动期 `bms/ems`。
  9905 实抓 dump（`runtime/tmp/activity-sync-probe/actTot-dump.json`）确认：`batchId=122, tmpId=58010001, tmpType=5801`。
- **「今天领没领」的服务端标记 `drTime` 不在同步包里** ⇒ 用本地账本按天记一次（见 §4 风险 1）。

## 3. 实现范围

| 文件 | 改动 |
| --- | --- |
| `work/act-yz-call-line.mjs`（新） | 活动定位、当天一次、**跨进程落盘账本**、失败当天停、致命错误上抛 |
| `work/act-yz-call-line.test.mjs`（新） | 12 条：开关/定位/不在期/当日一次/跨天/失败停/上抛/时区/落盘跨进程 2 条 |
| `work/automation-settings-defaults.mjs`、`work/automation-settings-normalize.mjs` | 开关 `claimYzCallDailyRewards`：默认 **false**、`=== true` 才开 |
| `work/system/profile-settings-defaults.mjs`、`profile-settings-merge.mjs` | 系统层同一开关：默认 + normalize + merge 逐键（**两处默认值一致**） |
| `work/automation-state.mjs` | 进程内账本 `yzCallDailyLedger` |
| `work/automation-game-contract.mjs` | 契约登记 `gs.actYzCall.dailyRecv`（参数 `batchId`） |
| `work/experience-settlement-iface.mjs` | 归 `NO_DIRECT_EXPERIENCE_IFACES`（道具不产经验 → `settlementKind=none`） |
| `work/system/package-green.mjs` | WORK_FILES 加新模块 |
| `work/inspect-garden-dryrun.mjs` | 接线：mailClaim 之后、orderMilestones 之前，每轮调一次 |
| `work/system/setting-availability.mjs` | 开关条目（wired:true、probe=`autoClaimYzCallDaily`） |
| `work/system/public/*`、`work/fixtures/public-app-test-harness.mjs` | 控制台卡片「为紫打call 每日免费道具」+ 视图 + 文案 + 夹具 |

## 4. 风险与取舍

1. **拿不到服务端「今天领没领」标记** ⇒ 本地账本按上海自然日、按 batchId 记一次；
   进程内 Map + **落盘**（`runtime/status/<profileId>/yz-call-daily.json`）——once 模式每次新进程，只靠内存会重发。
   宁可漏一天也不重发；服务端对重复领取本身也是幂等拒绝。
2. **活动期判断用同步包 `bms/ems`**，不用本地时间猜（手册 §2.2 明确：静态配置没有活动期）。
3. 不做投棒（`draw`）与档位奖 —— 那需要消耗道具、且有每日 20/活动期 345 上限，属另一类动作，未纳入本次。
4. 开关默认关；9905 临时打开验证后**已恢复 false**。

## 5. 验收

- 自动：`act-yz-call-line.test.mjs` 12/12；契约/打包/设置协议/界面/看板测试全绿；类型门禁 0 致命；全量红名与基线一致。
- 实机：见 `report.md`（4 次 once）。
