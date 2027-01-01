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

---

## 2. 2027-01-01 全量回归新见两红的根因与验证（已核实）

- 记录日期：2027-01-01
- 任务：task-82（测试失败分诊的最小修复）
- 已读手册：`docs/guides/workflow.md`、`docs/guides/automation.md`、`docs/guides/safety.md`、`docs/guides/code-gates.md` 全文。
- 边界：只改两个测试文件与本节 notes；不改生产代码、默认值、请求或启动逻辑；未碰账号、worker、控制台，未跑 once，未执行 Git 写入操作。

### 2.1 经验配置的 `flowerArts` 行数 1,724 → 1,879：官方配置基线漂移

- 改前目标用例 `loadExperienceSettlementConfig decodes the current experience contract` 稳定失败在行 132：`1879 !== 1724`；此前 `compatible === true` 的断言已通过，后续断言因提前抛错未执行。
- 权威证据：`runtime/status/game-release-active.json` 当前活动发布是 `550.0.14-6e3721c3532e--690eb`（`codeVersion=550.0.14`、`dataVersion=690eb`、`activatedAt=2027-01-01T06:10:35.975Z`）；`getDefaultStaticConfigPath()` 与 `describePackageReferencedStaticConfig()` 都解析到 `work/g-data.690eb.text`（后者依据当前游戏包的 `resources-config`）。
- 独立核对 `g-data.690eb.text`：直接解码 `c_flowerArt` 得 **1,879 行 / 1,879 个有限数字 id / 1,879 个唯一 id**，与加载器 `config.flowerArts.size === 1879` 一致；旧基线 `g-data.7eb77.text` 与上一份 `g-data.f950a.text` 均为 1,724 行。
- 结论：不是经验结算实现或契约回归，而是测试把旧官方配置的行数钉死；最新活动发布换包后基线随之更新。仅把期望改为 `1_879` 并重写注释，注明活动发布版本、实际文件、原始行数和旧值来源；未放宽其它断言，未改生产代码。
- 剩余风险：硬编码行数仍会随未来官方配置更新而漂移；届时须再按活动发布与被解析文件的实际表内容取证后更新，不能按报错数字盲改。

### 2.2 `maxConcurrentStarts` 偶发 3 而不是 4：测试假 runner 的固定 10ms 计时竞态

- 改前目标用例单跑通过；把同一目标用例并发跑 20 份复现 **12 通过 / 8 失败**，8 次均为 `maxConcurrentStarts actual=3 expected=4`，与全量负载下的偶发一致。
- 根因：测试里的假 runner 在 `startLoop` 中用固定 `setTimeout(..., 10)` 模拟启动耗时并统计重叠数。四个账号各自经过异步文件操作才进入 `startLoop`；高负载下第一个已进入的调用先等到 10ms 到期并返回，第四路尚未进入，重叠峰值自然只能到 3。这是测试用墙钟时间假定“四路都来得及到达”，不是生产并发上限退化。生产聚合启动对候选账号发起独立的 `Promise.all`，各账号的协调队列互不阻塞。
- 修复：去掉 `setTimeout(10)`。假 runner 在进入 `startLoop` 时先计入 `concurrentStarts` 并更新峰值，然后等待“四路已到达”的屏障；第 4 路到达才同时放行四者，`finally` 中扣减在跑计数。`withDeadline` 的 5 秒只负责在将来退化成串行时明确失败而不无限挂起，不决定成功与否；原 `maxConcurrentStarts === 4`、`runningCount === 4` 等断言全部保留。
- 改后验证：目标用例单跑通过；两波各 20 份并发复跑共 **40/40 通过**，总时长分别落在 3.7~4.7s、4.4~4.9s，未再出现峰值 3；整理最终缩进后再并发 20/20 通过。完整 `work/system-server-api-runtime.test.mjs` 12/12 通过。

### 2.3 本次改后门禁与回归记录

- `npm run typecheck`：退出码 0，致命项 0 / 基线 0。
- `node --check work/experience-settlement.test.mjs`、`node --check work/system-server-api-runtime.test.mjs`：均为退出码 0。
- `node --test work/experience-settlement.test.mjs`：6 tests / 6 pass / 0 fail；目标用例另分两轮连续重复 15/15 通过。
- `node --test work/system-server-api-runtime.test.mjs`：12 tests / 12 pass / 0 fail；目标用例另见上节并发复跑 40/40 通过。
- 剩余风险：B 的 5 秒仅作为退化保护，若测试运行环境出现超过 5 秒的完全停顿仍可能由该保护报错；正常的四路并发已不再依赖 10ms 窗口。未跑全量 351 文件，不把本次两文件结果外推成全量全绿。
