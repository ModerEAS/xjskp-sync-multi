# AUTO_ONLY=vip-gift 每日 VIP 礼包隔离门（task-249）

- 日期：2026-12-25
- 归属：`tree-4d8edd577e4b1db5` / `task-249` / 执行 `next-free-recon`
- 性质：代码与小范围测试；**未实机、未连接账号、未改 runtime/设置、未提交**。
- 背景：10:39 快照 `vipTiming.ledger.vipActive=true`、`giftClaimedToday=false`、`bagCardCount=0`，`gift.attemptCount=0`；20:18 只读登录 `vipActive=true`，日志无 `rchgCard`/`vipTiming` 领取记录。当前激活 `c_rchg#110.dailyItems=[[1,18],[7,10]]`（18 元宝 + 10 水）；`work/experience-settlement-iface.mjs` 将 `gs.rchgCard.recv` 归为无经验。

## 1. 改动

| 文件 | 内容 |
| --- | --- |
| `work/vip-timing-line.mjs` | `maybeVipTimingAction` 新增可选 `options.giftOnly:true` 分支：只调用 `planVipDailyGift`，不调用 `planVipCardUse`。新增 `executeGiftOnlyPlan`：仅允许 `gs.rchgCard.recv {type:1}`；唯一成功口径见 §2。普通路径原样保留。 |
| `work/automation-settings-readers.mjs` | `AUTO_ONLY` 白名单加入 `vip-gift`；新增 `resolveVipGiftOnlyAutoLoop`；`assertRegularGardenCycleAllowed` 对 `vip-gift` 抛 `AUTO_ONLY_VIP_GIFT_REGULAR_CYCLE_FORBIDDEN`。 |
| `work/inspect-garden-dryrun.mjs` | 新增 `runVipGiftOnlyAutoLoop`，在登录与启动同步完成后路由（与 daily-task 同一位置，普通整轮前）；调用 `maybeVipTimingAction(...,{giftOnly:true})`，不进入 `runGardenCycle`。 |
| `work/vip-gift-auto-only.test.mjs` | 新增 6 条聚焦测试。 |

未改默认值：`AUTO_VIP_TIMING` 仍只由环境变量显式开启；账号设置/默认值/普通整轮原行为不变；未新增模块，无需改 `package-green`。

## 2. 隔离门契约与确认口径

`resolveVipGiftOnlyAutoLoop` 仅在以下全部满足时返回 enabled：

- `AUTO_ONLY=vip-gift`（唯一值；其它 resolver 不因此启用，未知值仍由 `assertAutoOnlyValueKnown` 拒绝）
- `ACTION=auto-loop` 且 `Number(MAX_CYCLES)===1`
- `AUTO_VIP_TIMING=1`（或现有 `isVipTimingEnabled` 接受的真值；默认仍关，本门再要求一次显式打开）
- `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` 显式安全整数且 `>=3000`
- `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 显式安全整数且 `5..8`（启动同步 3 条 + 唯一礼包 1 条 = 4，至少留 1 条余量；0/缺省/过宽值拒绝）

任一不满足在登录前抛 `AUTO_ONLY_VIP_GIFT_UNSAFE`，零业务请求。

调用链：登录 → 启动同步（lazySync 1 + usrLand.refresh 1 + 经验保护同步，沿用现有启动逻辑）→ `maybeVipTimingAction({giftOnly:true})` → 关闭 WS 返回。**不调用 `runGardenCycle`、`planVipCardUse`、`gs.bag.use`、`gs.mail.getList` 或配对 `lazySync`**；唯一可能发出的业务请求是 `gs.rchgCard.recv {type:1}`（实发前仍要过 `planVipDailyGift`）。

状态沿用 `runtime/system/vip-timing/<profileId>.json` 的 `vipTiming`（未触碰真实文件）：

- 先过 `planVipDailyGift`：未知 `vipActive` / `vipActive=false` / `giftClaimedToday=true` / `giftClaimedToday=null` / 已有 pending / 同日后门阻断 → 零请求。
- 发前写 pending；异常或 `pending` 遗留经现有 `recoverVipTimingPending` 记 unknown，不重发；giftOnly 分支对当日 failed 尝试一律拒绝重试（即使原 30 分钟冷却已过也返回 `failed-today-no-retry`；普通线不变）。
- **`confirmed` 只由合并回包后的 `extractVipLedger(sync,{nowMs}).vipKnown===true && giftClaimedToday===true` 得出**（`receiveTime` 落在本地今天）；仅请求返回而账本未明确今天已领时，结果 `confirmed=false`、`reason=unconfirmed`，状态记 `unknown`，当日 `hasBlockingAttemptToday` 阻断重发，不把缺失/未知当成功。
- `result.accepted` 仅表示请求有返回（供日志区分），成功与否必须看 `result.confirmed` 与状态 `attempts[].outcome=success`。
- 成功后写 `lastSuccessDay`，同日再调用 `duplicate-today` 零业务；跨本地自然日且服务端 `receiveTime` 仍是旧日期时可再次按门领取（VIP 仍生效前提下）。

## 3. 实机所需精确 env（本轮未执行）

```text
AUTO_ONLY=vip-gift
AUTO_VIP_TIMING=1
ACTION=auto-loop
MAX_CYCLES=1
AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000
AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=6
```

基础控制台仍按既有纪律带 `AUTO_HANDLE_MATERIAL_SHOP=0`；只跑一次 `once`，不跑 loop/普通轮。建议仅当只读确认 `vipActive=true && giftClaimedToday=false` 才放行；期望最多 1 条 `gs.rchgCard.recv {type:1}`，无 `gs.bag.use`，过 0 点不补领。

## 4. 本次测试（未实机）

- `node --test work/vip-gift-auto-only.test.mjs`：**6/6 通过**（resolver/普通轮/未知、零业务负例、正例恰好 1 次 recv 且无 bag.use、回包缺账本不算成功并阻断、pending/failed 不重发且 failed 冷却后当日仍不重试、跨日）。
- `node --test work/vip-timing.test.mjs work/inspect-garden-cycle.auto-only-daily-task.test.mjs work/inspect-garden-cycle.auto-only-sign-scan.test.mjs work/sign-scan.test.mjs`：**40/40 通过**。
- `npm run typecheck`：致命 0 / 基线 0；`npm run check`：语法 728 文件通过、类型致命 0；`node --check` 4 个改动/新增文件通过；`git diff --check` 通过。

## 5. 剩余风险

- 未实机验证：`gs.rchgCard.recv {type:1}` 的真实回包是否包含可合并的 `rchgTot.cardMap[1].receiveTime` 未实测；若只返回 `{}` 或仅部分字段，本门会按 `unconfirmed` → `unknown` 安全失败（今日可能漏领，不重复发），不会伪报成功。
- 服务端计时/每日重置边界仍沿用原 VIP 调研假设（本地自然日 + 现有 `receiveTime` 口径）；本门不扩大确认口径。
- 状态目录目前按既有 `resolveVipTimingStatePath` 解析；本次未读取/写入真实状态。若实机前已有其它状态，仍按现有 pending/冷却阻断逻辑处理。
- 未新增任何默认开关；`AUTO_VIP_TIMING` 仍为全局 VIP 时序总开关，隔离门在 `AUTO_ONLY=vip-gift` 下才走只领礼包分支；不可直接打开普通整轮代替。

## 6. 实机验证：账本已领，门安全零请求（2026-12-25 21:43）

- lead 复核并提交 `34c342a`（5 文件、+440/-3）；亲自复跑新门6 + 相关旧回归共23/23通过；尚未跑全量（之后补）。实机 B 段按本节执行，未跑普通整轮。
- 测试号只一次 `AUTO_ONLY=vip-gift` + `AUTO_VIP_TIMING=1` + `ACTION=auto-loop` + `MAX_CYCLES=1` + 队列 min=3000/max=6；worker exit0/completed，队列3/6仅启动同步（lazySync→refresh→lazySync），间隔3009/3010ms，**0次 `gs.rchgCard.recv`、0次 `gs.bag.use`、无其它业务**。
- 原因：最新登录账本 `vipKnown=true/vipActive=true/vipStatus=active/giftClaimedToday=true/bagKnown=true/bagCardCount=0`，门正确输出 `phase=skipped/reason=claimed-today/requestAttempted=false/confirmed=false`（skipped 非 unknown）；未创建/更新 vip-timing 状态、无 attempt。
- 现读真实资源与 10:39 旧快照比：元宝 **1315→1333（+18）**、水滴 **638→648（+10）**；金币93065、珍珠7940、花坊币609、丝缎50、建材0、雇佣书82、花材21/16/2、等级15/经验28117未变。与实际每日礼包配置18元宝+10水一致，说明在本次登录前已由其它自动权益/先前流程入账；**本次隔离门没有新领取动作，不冒充本次到账**。20:18只读时元宝已1333，与本次一致。
- 20:12 领60分卡后自动 VIP 生效；20:18月花只读亦vipActive=true。每日礼包由系统自动到账/已领迹象支持，无需再重领。门对“已领”路径实机通过；“未领→唯一recv→账本确认”正向仅单测通过，仍待有未领日的受控实机复核。
- 结束已恢复基础控制台两个 `HANDLE=0`、两号 stopped、主号未动、git干净。未 push。
