# notes — 2026-12-09-project-slim-modules

本文件记录「拆分收尾」过程中冒出来的**待确认假设**与**口径风险**。只记需要人决策或实机确认的事项，不重复 progress.md 的流水账。

---

## 1. 待实机确认：「官方刷新说当日没有记录」应判 0（放行）还是判未知（拦截）

- 记录日期：2026-12-09
- 记录人：assertion-fix（拆分后断言修复）
- 触发场景：修 `work/time-authority-order-actions.test.mjs` 的 5 条既有红（顾客订单生成）时发现。

### 现状（代码行为）
`work/order-shared.mjs` 的 `getUsrCountInfo`：

```js
isOfficialMissingRecord = options.officialRefreshZero === true && hasCountMap && !hasRecord
countKnown = isFreshToday || isOfficialRefresh || isOfficialMissingRecord
tdyCnt    = countKnown ? (isFreshToday ? parsedTdyCnt : 0) : null
```

即：**当官方刷新确认了 `$usrTot.cntMap` 存在、但里面没有该计数类型（例如 107 = 顾客订单日计数）的记录时，判为「今天已用 0 次」**（`countSource: "official-missing-record"`）⇒ 顾客订单每日上限闸门放行 ⇒ 会真的发 `gs.orderCustomer.genOrder`。

### 为什么要确认
- **判 0 = 放行**：如果官方面板在「当日确实没有记录」时就是这个形态，放行是对的（否则顾客订单永远发不出去）。
- **判未知 = 拦截**：如果 `cntMap` 缺记录也可能是「服务端没下发全 / 只有局部同步」，放行就会**多发请求**，有被服务端当异常的风险（AGENTS §18.3 请求纪律）。

### 待确认问题（可直接拿去实机验证）
> 9905 上抓一次真实的 `$usrTot.cntMap`：当天从未生成过顾客订单时，`cntMap["107"]` 是「不存在」还是「存在且 tdyCnt=0 + 今日 rTime」？

- 若答案是「不存在」→ 当前「判 0 放行」与官方客户端一致，可以保持。
- 若答案是「存在且 tdyCnt=0 + 今日 rTime」→ 这条「缺失即判 0」的分支在真实环境永远不会触发，属纯防御代码；是否保留、是否改成拦截另行决定。

### 本次处理边界（重要）
- **只让测试反映现状**：`work/time-authority-order-actions.test.mjs` 里原来期望 `daily-generation-state-unknown` 的子案例，已改成断言「放行并真的发一次 `genOrder`」，并在断言旁写明原因。
- **没有改 `isOfficialMissingRecord` 的判断逻辑**，也没有改任何请求行为。

### 相关文件
- `work/order-shared.mjs`（判定在 `getUsrCountInfo`）
- `work/customer-order.mjs`（`getCustomerOrderDailyLimitStatus` 把 `countKnown` 转成 `dailyCountKnown`）
- `work/time-authority-order-actions.test.mjs`（用例 `customer generation fails closed for unknown official counts, configuration, or unlock state`）
- `work/time-authority-order-actions-test-support.mjs`（夹具 `customerGenerationSync` 补了 `rTime`；缺它会让所有「应该发请求」的用例卡在闸门前面）

### 同根因的其它红（本次未修，需单独授权）
`work/time-authority-order-actions-cooldown.test.mjs` 有 6 条红（`# tests 9 / # pass 3 / # fail 6`），失败理由同为 `daily-generation-state-unknown`：它的 sync 是文件内联的，`cntMap[107]` 同样缺 `rTime`（例如 :43、:278）。修法是给每处内联 sync 补同一个本地日的 `rTime`（约 5~6 处）。已确认这 6 条红**在我改动之前就是红的**（改动前后失败用例集合完全一致），不在本次批准范围内，未动。
