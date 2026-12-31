已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md、docs/guides/splitting.md。

# 四类金币流程只在双倍金币窗口内结算（r128）

Status: Frozen（用户明确提出新要求；lead 指派 task=double-gold-only-four-flows-r128，tree=tree-4d8edd577e4b1db5）。本轮只做离线代码、单测、文档；不做实机、不改设置、不启停。

## 用户原话

> 要求顾客订单、花艺、居民订单、宫廷订单都要做双倍金币，请及时观看视频领取双倍金币

## 目标

- 四类会产生金币结算的自动动作，只有在 `videoDouble.eTime` 仍有效且剩余不少于既有安全余量时才允许发请求；未开启、已到期或剩余不足余量一律不完成、不收取金币。
- 等待期间允许没有金币结算的准备动作继续：制作花艺、顾客单制作花艺、花架上架等。不要阻塞其他流程。
- 用户指向的是双倍金币 buff；本轮不把免广告卡等其它 2 倍来源当作双倍金币生效。
- 复用既有 `customerDoubleGoldGate`、`getDoubleGoldStatus`、`PALACE_DOUBLE_GOLD_MIN_REMAINING_MS`、`FLOWER_RACK_DOUBLE_GOLD_MIN_REMAINING_MS`，不建第二套阈值；不改任何账号设置默认值。

## 范围与非目标

| 流程 | 金币结算动作（阻塞） | 继续允许的准备/非金币动作（不阻塞） |
| --- | --- | --- |
| 顾客订单 | `gs.orderCustomer.finishOrder` | `gs.orderCustomer.rejectOrder` 不产生金币；`gs.flowerArt.makeFlowerArt` 只消耗花材并产出花艺库存，是准备动作 |
| 居民订单（普通） | `gs.orderFlower.finishOrder`（普通居民单） | 视频单走 `gs.usr.share` 且奖励为 videoRwd，不是本轮点名的普通居民单；丝绸/装饰特殊单是不同接口 |
| 宫廷订单 | `gs.orderPalace.finishOrder` | 无自动准备动作；仅完成受闸 |
| 花艺（花架） | `gs.flowerRack.recvSellMoney`（唯一花架金币入账动作） | `gs.flowerArt.makeFlowerArt`（制作）、`gs.flowerRack.sellOneKey`（上架，开始 240s/件倒计时，不结算金币）继续 |

- 不改：视频订单、特殊订单（satin/decorate）、`gs.orderFlower.recvOrderRwd` 里程碑、团队订单、主线任务、其他系统。
- 不改：默认设置值、退避阶梯、轮询间隔、请求顺序、发前 pending、经验 guard、权威刷新。
- 不改真实视频播放或新增视频接口；若“及时续双倍”必须真实播放视频或新接口，本轮只交证据与建议。

## 业务规则

1. 顾客订单：`summarizeOrderCustomerStatus` 继续用 `customerDoubleGoldGate(sync,{nowMs,...})`（阈值 60,000ms，`remainingMs >= minRemainingMs` 视为 ready）。原本可完成的订单若 `gate.ready !== true` 改为 `waiting-double-gold`、`canFinish=false`；`make-art-ready` 与拒绝动作保持可用。
2. 居民普通订单：`summarizeOrderFlowerStatus` 顶层输出 `doubleGoldGate`（复用 `customerDoubleGoldGate`，默认 60,000ms），原本 `canFinish` 的普通非视频订单在 gate 未 ready 时改为 `waiting-double-gold`、`canFinish=false`。`getOrdinaryResidentPreflightActions` 因而不再生成提交动作；视频/特殊订单分支不变。
3. 宫廷订单：`summarizeOrderPalaceStatus` 默认强制执行双倍闸（`ignoreDoubleGold` 默认 false）；`garden-palace-order-line` 与 `order-status-log` 的 env 判定改为 `PALACE_ORDER_REQUIRE_DOUBLE_GOLD === "0"` 才忽略，未设或 `=1` 都强制。保留 `=0` 作为显式应急出口，不新增设置。
4. 花艺（花架）：`summarizeFlowerRackStatus` 的 `doubleGoldGate.ready` 保持既有 `>` 60,000ms 严格语义。未 ready 时不生成 `recvSellMoney`；被门拦住的 collectable 花架不得进入 `emptyOrCollectedRows`/上架计划（否则会对仍有待收金币的花架上架）。实际空位仍可 `makeFlowerArt`/`sellOneKey`。`blockedCollectableCount` 计入状态。
5. 时间：使用本次调用实际传入的 `nowMs`（订单取 `resolveResourceActionTime` 的快照；花架沿用 own `nowMs ?? Date.now()`），不用缓存的 active 布尔；到达到期边界下一次汇总即拒绝/放行。

## 有界脱敏 skip 日志（新增固定 step）

固定字段：`step`、`cycle`、`reason:"double-gold-not-ready"`、`gateActive`、`remainingMs`、`minRemainingMs`、`skippedCount`；普通单加 `waitingCount`，顾客/普通带 `phase`。不输出金币、花材、钻石等任何余额，不输出账号标识、原始 eTime 文本或原始错误。每个状态解析/动作计划每轮至多一条，不逐动作放大。

- `customerOrderDoubleGoldSkip`
- `ordinaryResidentOrderDoubleGoldSkip`
- `palaceOrderDoubleGoldSkip`
- `flowerRackDoubleGoldSkip`

## 视频续期（第二半）证据边界与决定

- 读 `work/video-share-line.mjs`、`work/automation-settings-readers.mjs`、`docs/specs/2026-12-29-doublegold-renewal-r88/findings.md`、今日测试号日志（只抽取字段，不贴原值）。
- 既有证据：buff active 时提前续期会被服务端 `$dataErr` 拒绝；active 期间 `shouldClaimDoubleGoldVideo` 返回 false 并输出 `videoShareDoubleGoldSkipped`。今日测试号日志：cycle62–71 剩余 449,290→41,636ms 全部跳过；cycle72 到期后第一次 `videoShareClaimFailed`（shareId 11，结构错误 5201）→ `videoShareClaimCooldown` cooldownMs=86,400,000、consecutiveFailures=4。到期后的尝试就是下一轮首次，不存在门控额外拖延。
- 决定：不改 `shouldClaimDoubleGoldVideo`、不改阈值/退避/请求频率/设置，不伪造观看。5201 语义未知，不能保证修好；如要“及时”稳定生效需真实客户端看视频或官方新接口，本期停下交建议。
- 旁路发现（仅记录，未改）：`claimConfiguredVideoShares` 的旧 env `AUTO_CLAIM_SHARE_IDS` 兜底会追加 targets，未经过 `shouldClaimDoubleGoldVideo`；当前日志 share11 来源为 `claimDoubleGoldVideo` 设置路径。是否统一旧 env 门下轮单独决策，避免在无实机授权时改请求路径。

## 风险与待实机

- 单测/静态检查只能证明动作筛选与本地门控；服务端实际倍率、跨网络延迟的临界点、真实播放要求无法离线证明。
- 待实机（由 lead 另行授权与排期）：仅测试号，四类在无 buff 窗口 0 请求；buff 有效期内完成/收取到账符合双倍；等待期制作/上架继续；宫廷默认等待；到期/不足 1 分钟边界；不碰主号。本轮未实机。