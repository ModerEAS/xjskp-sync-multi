# AUTO_ONLY=month-flower-scan / month-flower-buy 月度 VIP 花只读扫描与单次购买隔离门进度

- 日期：2026-12-24
- 任务：树 `tree-4d8edd577e4b1db5` / `task-175` / `month-flower-gate`
- 性质：**只改代码、测试、契约与文档；未实机、未花元宝、未连接游戏、未启停控制台、未读取或修改 runtime 账号数据、未改默认值/账号设置、未提交 Git、未建分支/worktree。**
- 依据：`docs/specs/2026-12-23-resource-maximization/vip-shop-recon.md` §3/§4/§7；当前激活客户端 541.0.21 的 `MonthFlowerCtrl` 与 `PShopNobleCell`；`work/game-pkg-latest/tar/game.js` 的 IArg / 数据 schema。

## 0. 结论

- 客户端真实购买接口是 **`gs.monthFlower.buy`，参数为 `{}`（无参数）**；客户端 `MonthFlowerCtrl.buy` 直接 `request2("gs.monthFlower.buy", {}, ...)`，IArg schema `G.GS.monthFlowerIface.IArg_buy` 也是空对象。
- 要读的字段：登录全量同步里的 `syncValue.monthFlower.flowerId` / `buyCount`，以及 `syncValue.$usrTot.openMap.shop_item_5.ext[flowerId]`（`[0]` 成本串、`[1]` 开始 Unix 秒、`[2]` 结束 Unix 秒）。
- 已实现两个默认关隔离模式：`AUTO_ONLY=month-flower-scan`（只读，0 业务请求）与 `AUTO_ONLY=month-flower-buy`（仅在全部实时条件满足时至多 1 次购买请求）。
- **本次没有实机，不能标成“已实机验证”。** 可以进入下一步受控实机只读扫描；真正下单仍须用户/lead 授权，且只允许 1 次 `gs.monthFlower.buy {}`，不在本门内使用 60 分 VIP 卡/领卡。

## 1. 接口与字段证据（客户端 541.0.21）

| 事项 | 客户端证据 | 本门采用 |
| --- | --- | --- |
| 同步字段 | `MonthFlowerCtrl._onSyncData(e){ e.monthFlower && this.setData(e.monthFlower) }`；`G.IMonthFlower = {uid,flowerId,buyCount,uTime,cTime}` | `syncValue.monthFlower.flowerId`（正整数）、`buyCount`（非负整数）；缺/非法即 blocked |
| 当时在售/价格/结束 | `MonthFlowerCtrl.getFlowerInfo()`：`openCtrl.checkAndGetExt("shop_item_5")[this.d.flowerId]`，取 `[0]` 成本串、`[1]` startTime、`[2]` endTime；`PShopNoblePanel._refreshFlower` 把成本拆为 `[priceId,priceNum]`，按 `openMap` 起止秒判断 | 只读 `$usrTot.openMap.shop_item_5.ext[String(flowerId)]`；成本串只接受恰好一组 `数字,数字`；币种必须是 `1`（元宝） |
| 购买接口 | `MonthFlowerCtrl.enter(e,r){this.request2("gs.monthFlower.enter",{},e,r)}` 与 `buy(e,r){this.request2("gs.monthFlower.buy",{},e,r)}`；`PShopNobleCell._tap_btn_buy` 先 `UT.isNoble()`、再 `checkItemEnough(priceId,priceNum)`，之后才 `monthFlowerCtrl.buy(...)` | 只调用 `gs.monthFlower.buy`，参数 `{}`；**不调用 `enter`**（见下） |
| VIP 有效 | `UT.isNoble()` → `rchgCardMgr.isValid(1)`；`RchgCardCtrl.isValid()` 读 `rchgTot.cardMap[1]` 的 `isMain` 或 `invalidTime` | 复用 `vip-timing-state.mjs` 的 `extractVipLedger`：`isMain` 真或 `invalidTime` 晚于“现在”才算有效；未知一律 blocked |
| 余额 | 元宝对应 `c_item#1`；同步里是 `$usrTot.data.dmd` | 读 `$usrTot.data.dmd`（必要时回退 `$usrTot.usr.dmd`），必须为有限非负数且 ≥ 实扣价 |
| 不碰返场/其它商品 | `gs.monthFlower.buy` 是月度花专用接口、无商品参数；返场 VIP 时光商店是另一套交易接口 | 本门代码只出现 `gs.monthFlower.buy` 一个接口；不传任何商品/数量；一次一旦确认，同一 `flowerId` 永不再买 |

**只读 login sync 的证据**：旧只读同步转储（`runtime/tmp/activity-sync-probe/` 下测试号 2026-12-09 16:02 北京时间、来自 `gs.index.login` 那一次全量同步）同时带
`syncValue.monthFlower`（当时 `flowerId=21700, buyCount=0`）与 `syncValue.$usrTot.openMap.shop_item_5.ext`（当时 21700 的窗口为 2026-11-26 00:00 → 2026-12-26 00:00 北京时间，`["1,168", 1795622400, 1798214400]`）。
本次只读地用与 `openGameWsSession` 相同的 `markNobleSessionState` + `mergeAuthoritativeWaterDropSync` 处理后，二者仍存在，`planMonthFlowerScan` 能得到 `phase=observed, flowerId=21700, buyCount=0, onSale=true, price=1×168`（未联网，仅读旧转储）。
因此本门**不调用 `gs.monthFlower.enter` 等额外只读接口**：登录回包有就够；若某次登录回包缺字段，只报 blocked，不猜、不补发请求。需要时再另立“1 次只读 refresh”方案并写明响应字段证据。

> 12-24 常见的通用登录快照只保存了 `syncTopKeys` 中的字符串 `monthFlower`，没保存值与 `openMap`；这是快照存储限制，不等于登录包缺值。第一次实机 scan 会实际确认。

## 2. 实现范围

### 2.1 修改/新增文件

- `work/month-flower-gate.mjs`（新增）：纯规划 `planMonthFlowerScan` / `planMonthFlowerBuy`、价格/背包/元宝读取、回包确认 `confirmMonthFlowerPurchase`、独立状态文件读写、`runMonthFlowerOnlyScan` / `runMonthFlowerOnlyBuy`。无模块级可变状态。
- `work/automation-settings-readers.mjs`：`assertAutoOnlyValueKnown` 白名单加入两值；新增 `resolveMonthFlowerScanAutoLoop` / `resolveMonthFlowerBuyAutoLoop`（非 once 在登录前抛 `AUTO_ONLY_MONTH_FLOWER_SCAN_UNSAFE` / `AUTO_ONLY_MONTH_FLOWER_BUY_UNSAFE`）；`assertRegularGardenCycleAllowed` 新增对应 `..._REGULAR_CYCLE_FORBIDDEN`。
- `work/inspect-garden-dryrun.mjs`：导入并新增 `runMonthFlowerScanAutoLoop` / `runMonthFlowerBuyAutoLoop`；`mainInternal` 在 `openGameWsSession`（`gs.index.login`）之后、第一条 `gs.usr.lazySync` 之前路由；结束立即 `ws.close()` 返回，不进入常规整轮；补导出。
- `work/automation-game-contract.mjs`：登记 `iface("month-flower", "gs.monthFlower.buy")`（schema 证据、`argKeys: []`，证据注释指向 `MonthFlowerCtrl.buy` 与 `IArg_buy`）。
- `work/experience-settlement-iface.mjs`：`gs.monthFlower.buy` 归入 `NO_DIRECT_EXPERIENCE_IFACES`（`none`，元宝换种子，无直接经验奖励表；若实机出现经验到账必须改 conditional）。
- `work/system/package-green.mjs`：`WORK_FILES` 加入 `month-flower-gate.mjs`。
- `work/inspect-garden-cycle.auto-only-month-flower.test.mjs`（新增）：14 条聚焦测试。
- 本文件。

**未改**：`automation-settings-defaults.mjs`、`system/profile-settings-defaults.mjs`、任何账号设置/默认值、既有 VIP 用卡门/成长之路门、其它业务默认、激活配置。没有新增依赖。

### 2.2 入口约束

- scan：`AUTO_ONLY=month-flower-scan` 且 `ACTION=auto-loop` 且 `Number(MAX_CYCLES)=1` 才路由；其余情况不启用（值不对在登录前直接拒绝）。不发业务请求。
- buy：`AUTO_ONLY=month-flower-buy` 且同 once 三元组才路由；其它情况不启用。只发本门这一条请求路径。
- 不设 `AUTO_ONLY` 时旧行为不变；本门没有账号设置键、不写默认配置。
- 本门**不自行卡本机 20:00–23:00 时间窗**：只在被显式调用时按登录回包的“当时在售窗口 + VIP 当前有效 + 元宝足够”等条件判定。12-25 20:00–23:00 的用卡时机由用户安排/既有 VIP 用卡门控制。

## 3. `AUTO_ONLY=month-flower-scan`（只读，0 业务请求）

只用登录回包（不调用 lazySync、土地刷新、心跳、月花 enter 或任何其它接口）计算白名单汇总：

1. 读取 `syncValue.monthFlower` 的 `flowerId`（正整数）与 `buyCount`（非负整数）；缺/非法记 `month-flower-missing` / `flower-id-invalid` / `buy-count-invalid`。
2. 读取 `$usrTot.openMap.shop_item_5.ext`；必须是对象；按当前 `flowerId` 取同键条目，校验数组/成本串/起止秒（开始时>0、结束>开始）；不合法记原因。
3. “现在”：优先取登录包 `$other.ms`（服务端毫秒，标 `nowSource=server`），没有才用本机 `Date.now()`（`local`）；`onSale = startAtMs <= now < endAtMs`（结束时刻属于结束边界，不算在售）。
4. 汇总 `offersOnSale`：遍历 ext 中所有窗口包含“现在”的合法条目，按 flowerId 排序，最多列 20 条（`offersOnSaleCount` 为全量计数，`offersOnSaleTruncated` 标明截断）；`invalidOfferCount` 只给计数。
5. 同时给出 `vipKnown` / `vipActive`（由 `extractVipLedger`）、`yuanbao`、`bagCount`，供实机判断是否具备购买条件。
6. `phase=observed` 只表示 monthFlower 与当前 `currentOffer` 字段都可读；“是否当时在售”看 `onSale` 与 `reasons`（不在售会记 `offer-not-on-sale`，但 still 输出价格/结束时间）。
7. 状态文件：`runtime/system/month-flower-gate/<profileId>.json` 的 `lastObservation`；**不改已有 `claims`**。没有 settings 路径（无法推导状态路径）时仍输出日志、不写文件。

白名单汇总字段（日志/状态同一套，无原始 ext、无 uid/账号/token/cookie/昵称）：

`phase, reasons, nowMs, nowSource, observedAt, monthFlowerKnown, flowerId, buyCount, extKnown, extOfferCount, invalidOfferCount, offersOnSale[{flowerId, price:{currencyId, amount}, startAtMs, endAtMs, startAt, endAt}], offersOnSaleCount, offersOnSaleTruncated, currentOffer, onSale, vipKnown, vipActive, yuanbao, bagCount`；运行还附 `step, autoOnly, at, requestAttempted:false, observationWritten`。

状态文件（`version:1`）：

```json
{
  "version": 1,
  "profileId": "<PROFILE_ID>",
  "budgetPerFlower": 1,
  "claims": [],
  "lastObservation": { "at": "ISO", "phase": "observed", "flowerId": 21700, "buyCount": 0, "...": "白名单字段" },
  "updatedAt": "ISO"
}
```

## 4. `AUTO_ONLY=month-flower-buy`（严格门 + 独立 claims 状态）

### 4.1 全部成立才 eligible（否则零请求，只写 lastObservation）

1. `syncValue.monthFlower` 合法：`flowerId` 正整数、`buyCount === 0`（非 0 记 `buy-count-not-zero`）。
2. `$usrTot.openMap.shop_item_5.ext[flowerId]` 存在；`[0]` 是合法单一成本（拒绝 `1,168;2,1` 多组、`168`、0、负数、非字符串）；币种必须 `1`（元宝），否则 `price-currency-not-yuanbao`。
3. 窗口合法且现在在 `[startAtMs, endAtMs)` 内；`now` 规则同 scan（服务端 `$other.ms` 优先）。
4. 价格 `amount <= maxPrice`；不满足记 `price-exceeds-max`。
5. 若设了 `MONTH_FLOWER_EXPECTED_ID`：必须等于当前 `flowerId`（不等 `expected-id-mismatch`；非法值 `expected-id-invalid`）。
6. VIP：`extractVipLedger` 判 `vipKnown` 且 `vipActive`；未知 `vip-unknown`、无效 `vip-inactive`（`isMain` 真或 `invalidTime` 晚于 now 才算有效）。
7. 元宝：`$usrTot.data.dmd`（必要时 `$usrTot.usr.dmd`）为有限非负数且 `>= 实扣价`（默认价 168 即 ≥168；未知 `yuanbao-unknown`，不足 `yuanbao-insufficient`）。
8. 状态文件路径可用、可读、`version===1`、`claims` 为数组；**不存在任何 `phase !== "confirmed"` 的 claim**（否则 `state-blocked`，带 `attemptPhase` 与 `prior-non-confirmed-attempt`）；**当前 `flowerId` 不在已 confirmed 列表**（否则 `flower-already-confirmed`）。`pending/in-flight/rejected/delivery-unknown` 的残留会永久阻塞后续全部月花购买；confirmed 的不同 flowerId 可在下一次 once 另起一次尝试。
9. 状态文件可原子写入 pending；再写 in-flight 成功。写失败则零请求返回 `state-write-failed`。

### 4.2 环境变量（只这两个可调；没有提高次数的 env）

| env | 缺省 | 合法值 | 说明 |
| --- | --- | --- | --- |
| `MONTH_FLOWER_EXPECTED_ID` | 不设（不比对 ID） | 正整数 | 设了就必须等于当前 `monthFlower.flowerId`；**建议实机前用刚 scan 到的 ID 显式设置**（12-26 要换成新 scan 的 ID） |
| `MONTH_FLOWER_MAX_PRICE` | `168` | 正整数 | 实扣价必须 ≤ 此值；高于上限直接零请求。跨档新款价格未实时确认前不要盲目调高 |

“单次/多颗”约束是写死的，不通过 env 放开：`budgetPerFlower: 1`、`MONTH_FLOWER_MAX_PURCHASES = 1`；一次 once 最多一条请求；同一 `flowerId` 一旦 confirmed 再也不会请求；参数只能是空对象、不能带数量/其它商品。

### 4.3 状态机（每次尝试一条 claim）

1. 判定 eligible 后读状态（无文件→`claims: []`）；先检查是否有非 confirmed 残留、同 flowerId 已 confirmed。
2. 构造 claim：`{ attemptId, phase:"pending", iface:"gs.monthFlower.buy", args:{}, budget:1, flowerId, target:{flowerId, price:{currencyId,amount}, startAtMs, endAtMs, buyCountBefore, bagCountBefore}, createdAt, updatedAt, sentAt:null, completedAt:null }`，push 进 `claims`，原子写文件（pending 先落盘）。
3. 同一 claim 改 `phase:"in-flight"`、`sentAt`，再次原子写。
4. **只发一次** `request("gs.monthFlower.buy", {}, "monthFlowerBuy")`（`requestSync` 清洗回包；不设重试循环、不自动重连重试）。
5. 结案（写回同一 claim）：
   - 回包 `value.monthFlower`：`buyCount` 为整数且 `> buyCountBefore(0)` 且 `>=1`，若带 `flowerId` 必须等于目标 → `confirmed` / `confirmation:"buyCount"`（只有 ID 匹配或未提供 ID 才认）。
   - 或回包 `$usrTot.data.bag[String(flowerId)]`（同 `itemMap` 读取规则）为整数且 **严格大于购买前背包数量**（购买前必须是已知非负整数） → `confirmed` / `confirmation:"bag-count"`。
   - 抛错类别为 `automationClassification.category === "business-rejected"` → `rejected`；其它异常/超时/无回包/回包不能明确确认 → `delivery-unknown`（`responseUnconfirmed:true`）。**全部都不重试**。
   - 结案写盘失败：磁盘停留在 in-flight（或 pending），下一次仍会被“非 confirmed 残留”阻塞；返回 `stateWriteFailed:true`。不会重发。
6. 终态后，下一次 once：只有全部 confirmed 且是**新的 flowerId**（例如 12-26 00:00 后月度花换成下一款、服务端 `buyCount=0`、VIP 仍有效、元宝够、价格在上限内）才可新增第二条 claim。旧 flowerId 永不再发（即使服务端误把它的 `buyCount` 显示回 0，也会被 `flower-already-confirmed` 挡住）。失败/未知或任何 pending 残留仍永久阻断。

### 4.4 种子后续

买到的只是背包里的种子（如当前 `c_item#21700`）；**打开/培育/种植不在本门**，本门只负责下单与报告 `confirmed/rejected/delivery-unknown`，不发任何后续请求，也不会自动处理“买的是种子”的后续动作。

## 5. 测试与门禁（均为离线，无游戏请求）

| 命令 | 结果 |
| --- | --- |
| `node --test work/inspect-garden-cycle.auto-only-month-flower.test.mjs` | **14 passed / 0 failed**（解析器/守卫、价格解析、scan 白名单与边界、buy 全条件/价格上限/期望 ID/VIP/元宝、buyCount 与背包增量确认、pending→in-flight→confirmed 落盘顺序、combo 跨档两款、失败/超时/空回包不重试、pending 残留/损坏状态/无状态路径零请求、不满足不发且不建 claim、scan 零请求且保留已有 claims、契约/经验归类/打包/路由顺序） |
| `node --test work/automation-game-contract.test.mjs work/experience-settlement.test.mjs work/runtime-artifact-baseline.test.mjs work/system-check-script.test.mjs` | **23 passed**（含“production 接口引用与契约精确相等”） |
| `node --test work/inspect-garden-cycle.auto-only-roadgrow-box60.test.mjs work/inspect-garden-cycle.auto-only-roadgrow-scan.test.mjs work/inspect-garden-cycle.auto-only-roadgrow-claim.test.mjs work/inspect-garden-cycle.startup-guards.test.mjs` | **36 passed**（相邻 AUTO_ONLY 门回归） |
| `npm run check` | 通过：语法 711 个文件；类型门禁致命 0 处 / 基线 0 |
| `npm run typecheck` | 通过：致命 0 处 / 基线 0 |

补充离线核对（未联网）：把 12-09 的登录同步转储按 `openGameWsSession` 的 `markNobleSessionState` + `mergeAuthoritativeWaterDropSync` 处理后，`planMonthFlowerScan` 得到 `observed`，`flowerId=21700`、`buyCount=0`、`onSale=true`、`price={currencyId:1,amount:168}`、`endAt=2026-12-26T00:00:00+08:00`。这只证明“旧登录快照形状能读”，**不是 12-24 实时值**；该旧快照里 VIP 已失效（`vipActive:false`）。

## 6. 实机建议（未执行；是否可实机）

**可以进入受控实机：先只读 `month-flower-scan`（0 业务请求）；购买仍需明确授权，且请求预算严格 1 次 `gs.monthFlower.buy {}`。今天（12-24）不买、不花元宝；按计划 12-25 20:00–23:00 用卡后再走。**

1. 先用既有 60 分 VIP 卡门/用卡流程使一天 VIP 生效（不在本门范围；本门只从下一次登录 sync 的 `rchgTot.cardMap[1]`/`$nobleState` 判断有效）。**用卡前不要跑 buy**。
2. 在 12-25 20:00–23:00（北京时间）跑一次 `AUTO_ONLY=month-flower-scan ACTION=auto-loop MAX_CYCLES=1`：预期 0 业务请求，返回 `flowerId/buyCount/offersOnSale/currentOffer.price/startAt/endAt/onSale/vipKnown/vipActive/yuanbao`。核对：当时 flowerId 是否仍为 21700（或服务端实际值）、buyCount=0、价格≤168、处于窗口内、VIP 有效、元宝充足。若字段缺失/phase=blocked，不买，把原因带回。
3. 授权支出后，用本次 scan 结果设置 `MONTH_FLOWER_EXPECTED_ID=<当前ID>`（建议同时 `MONTH_FLOWER_MAX_PRICE=168`），跑一次 `AUTO_ONLY=month-flower-buy ACTION=auto-loop MAX_CYCLES=1`。预算：最多 1 个业务请求 `gs.monthFlower.buy {}`。看返回/独立状态文件 `runtime/system/month-flower-gate/<测试号>.json` 的 `claims.at(-1).phase`：
   - `confirmed`：停手，记录背包/元宝/成果；不再跑同款。
   - `rejected`/`delivery-unknown`：**绝不重跑**；先核对状态与背包/账本，再决定是否另立方案。
4. 12-26 00:00 之后（换档后）：重新只读 scan，确认**实际新 flowerId**（不要猜、不要复用旧 ID）、`buyCount=0`、新窗口、价格与 VIP 仍有效；把 `MONTH_FLOWER_EXPECTED_ID` 改成新 ID、按需要设 `MONTH_FLOWER_MAX_PRICE`，再跑一次 buy。因 21700 已 confirmed 且新 ID 不同，本门允许第二条 claim 再买 1 颗；若服务端没换花或 `buyCount` 没清零，会在零请求下 blocked（不绕过）。
5. 若 12-26 新花价格超过上限或 VIP 已失效，按对应 reason 报告，**不要扩大上限/换接口去补买**。

实机前还要先确认：**目前没有真正运行过本门**，没有产生任何 `runtime/system/month-flower-gate/` 真实状态文件（测试状态全在临时目录并已清理）；本门默认关闭，不会在常规轮次中自行购买。

## 7. 风险与待定

- **登录包当前值未实测**：只有 12-09 的完整转储证过 `monthFlower` 与 `openMap ext` 随 `gs.index.login` 下发；12-24 快照未保存二者值。第一次实机 scan 必须确认；缺失时本门 blocked（不猜、不补发请求）。
- **购买回包形状未实测**：客户端只证明请求名与参数；本门只认 `monthFlower.buyCount` 增长或背包种子严格增量。若服务端只推同步不返回二者，会保守记 `delivery-unknown` 并永不重试（宁可漏一次也不重发）；需人工按背包/账本复核，不得直接重跑。
- **换档**：`12-26 00:00` 换新 `flowerId`、`buyCount` 清零、新价格/新窗口都未实时验证；必须 scan 后再买。若换档延迟或沿用旧 ID（buyCount=1），本门零请求 blocked。
- **VIP 判定**来自 sync（`rchgTot.cardMap[1]` 的 `isMain` 或 `invalidTime > now`），依赖登录后的 `$nobleState`；用卡后必须重新登录/重开一次会话让 sync 反映生效。同步缺失或字段不合法按 unknown 阻断。
- 时间：用 `$other.ms`（服务端毫秒）优先；没有时才本机 `Date.now()`。ext 的起止是 Unix 秒，代码乘 1000 转毫秒再比较；不存在时区换算。
- 状态文件是 v1 schema（`claims` 数组）；旧 `probe` 形状或损坏文件会被 `state-claims-invalid`/`state-claim-invalid` 拒绝且零请求（本门此前未实机，无旧状态需迁移）。
- 本门不主动做“打开种子/培育/种植”；这些动作以后另立门，需重新确认接口与请求预算。
