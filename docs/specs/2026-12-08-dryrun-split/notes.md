# 拆分过程中的「原代码问题」记录

> 规则：搬迁过程中**只记录、不修改**。每条都要先证原设计意图（AGENTS.md §18.4）才允许动。
> 记录人：dryrun-integrator；汇总：lead。

## 1. 水车 flush 窗口的兜底语义偏「静默兜底」

- **位置**：原 `work/inspect-garden-dryrun.mjs` 的 `getWaterwheelFlushBeforeResetMinutes`，现 `work/garden-action-time.mjs`
- **现象**：`raw === undefined || raw === ""` → 90；`Number.isFinite(value) && value >= 0` → 用 value；**其它一律 90**。
  也就是把配置设成 `-5` 或 `abc` 会**静默变成 90**，而不是 `0` 或不生效。
- **为什么没改**：这个窗口决定「水车什么时候 flush，水滴会不会白白浪费」，改语义要先证原意。
- **待办已查（2026-12-09 11:57，只读）**：结论是**没有任何断言覆盖非法值**。
  - 全仓 grep `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES` 只有 3 处引用：实现本身（`work/garden-action-time.mjs` 105–112）
    和 `work/inspect-garden-cycle.test.mjs` 的 2 处 `"0"`（3335 / 5640 行，注释写明「只为与真实时钟解耦」）。
  - **不存在** `work/inspect-garden-dryrun.test.mjs` 这个文件（大测试文件叫 `inspect-garden-cycle.test.mjs`），所以也不会有隐藏断言。
  - 实测边界值（`node -e` 直接调 `getWaterwheelFlushBeforeResetMinutes()`）：
    `undefined→90`、`""→90`、`"0"→0`、`"-5"→90`、`"abc"→90`、`"45"→45`、`" 30 "→30`、`"1e2"→100`、`"Infinity"→90`、`"NaN"→90`。
  - 也就是说**负数/非数字会被静默改成 90（窗口照常开）**，而不是关闭窗口。风险方向是「关不掉」而不是「误领」，收益上无损失。
  - **结论**：既有断言为零 ⇒ 无法用测试证明这是刻意设计；但因为风险方向无害（只会多领、不会漏领），
    **保持原行为，不补测试也不改语义**，此条转「已取证、无需动作」。

## 2. `getMinutesUntilDailyReset` 用本地时区算 0 点

- **位置**：同上，现 `work/garden-action-time.mjs`
- **现象**：用 `setHours(24,0,0,0)`（本地时区），注释说「水桶每日 0 点重置」——服务端重置是北京时间 0 点。
- **实测本机**：`Intl.DateTimeFormat().resolvedOptions().timeZone` = `Asia/Shanghai`，`getTimezoneOffset()` = -480，`TZ` 环境变量未设。
  ⇒ **本机当前无问题**。
- **风险**：若进程在别的时区跑（换机器 / 设了 `TZ` / 云端部署），窗口会算错。
- **为什么不改**：改「本地时间 → 固定 +08:00」属于行为变更，需要先确认现有测试是否依赖本地时区（`time-authority-*` 系列可能用了假时钟）。

## 3. 搬迁暴露的引用完整性问题（已处理，非 bug）

- 抽出后 8 个私有函数需要补 `export`，否则 dryrun 里 import 报 `does not provide an export named`。
- `getResourceActionNowMs` 原本是 dryrun 里唯一带 `export` 的时钟函数，且被 `work/time-authority-order-actions.test.mjs` **从 dryrun 里直接 import**。
  ⇒ 搬迁后在 dryrun 的 `export { ... }` 块里**保留再导出**，对外接口不变。
- **结论**：以后搬任何模块，都要先 grep 一遍「谁从 dryrun import 了它」，再决定要不要保留再导出。

## 4. 搬迁工具绝不能数括号（真实事故记录）

**事故**：搬 `garden-item-utils.mjs` 时，我用「逐字符数 `{` / `}` 找函数结尾」的脚本定位代码块。
目标函数 `getStructuredRequestError` 里有一行 `const message = err?.message || String(err || "")` 之后是
`message.indexOf("{")` —— **字符串字面量里的 `{` 被当成真括号**，配对从此错位，
脚本把 `work/inspect-garden-dryrun.mjs` 从 17598 行**砍到 2245 行**并写盘。

**怎么发现的**：写完立刻跑 `node --check` 通过（因为截断处恰好在语法边界），
但紧接着的测试全部报错、`import` 只拿到 1 个导出 —— 才发现行数荒唐。
**教训：语法检查通过 ≠ 文件完整**。

**恢复**：`git checkout -- work/inspect-garden-dryrun.mjs` 回到 HEAD（17446 行），
再把当天合的两个 patch（level-guard-relax 14 hunk / art-first-share 6 段）逐条重放，
按标识符出现次数复核（见 §5）。**零数据丢失**。

**从那天起的强制流程（五步，一步都不能省）**：

1. **备份**：`fs.copyFileSync(dryrun, "runtime/tmp/dryrun-backup-<yyyymmdd-hhmmss>.mjs")`，并断言备份与源逐字节相同；
2. **精确锚点整段匹配**：把要动的整段原文逐字写进脚本，`assert(src.split(block).length === 2)`（出现且只出现一次）；
   **禁止数括号、禁止按行号猜边界**；
3. **写临时文件 + 死值断言**：先写 `runtime/tmp/dryrun.new.mjs`，对它跑 `node --check`，
   再断言 `实测行数 === 预期行数`（预期值是「上一次实测 − 搬走行数 + 新增 import 行数」算出的**写死的数字**，
   差 1 行就中止并回滚）；
4. **原子替换**：`fs.renameSync(tmp, dryrun)`；
5. **立刻复验**：`runtime/tmp/_measure.mjs` 重新量 bytes/chars/lines/sha256，跑该模块相关测试，报「预期 vs 实际」。

**行数测量口径（本项目已因此吵过一次）**：

- **必须**用 `bin\node\node.exe runtime/tmp/_measure.mjs <文件>`，它的 `lines` 是 `wc -l` 口径（数换行符）；
- **禁止**用 PowerShell `(Get-Content $f).Count` —— 它按非 UTF-8 解码，中文双字节会把紧跟的换行吞掉，
  实测同一个文件少算 237 行；
- `bytes` 与 `chars` 是两个不同数字（中文 1 字 = 3 字节），报「字节」时不要报字符数。

## 5. 拆分进度（第一批）

| 模块 | 声明数 | 行数（模块） | 状态 |
| --- | ---: | ---: | --- |
| garden-resource-status.mjs | 6 | 36 | ⏳ |
| garden-item-utils.mjs | 10（7 + 3 内部辅助） | 132 | ✅ 已搬并回归 |
| garden-action-time.mjs | 9 | 131 | ✅ 已搬并回归 |
| garden-plant-context.mjs | 1 | 206 | ⏳ |

第二批（已完成，见 §7）：`automation-errors.mjs` / `game-protocol-codec.mjs` / `game-protocol-gateway.mjs`

## 6. 「逐字搬对了」不等于「import 补齐了」——formatDateTime 事故（2026-12-09）

**现象**：automation-errors.mjs 搬完、node --check 通过、逐字校验 18/18 全绿，但一跑测试就 ReferenceError: formatDateTime is not defined。

**原因**：buildAutomationStoppedSummary 里用了 formatDateTime，它在 dryrun 里是顶层 import（来自 ./status-format.mjs），不在这 18 个声明的文本块里 —— 逐字比对只覆盖「被搬的那段」，**覆盖不到「那段代码依赖了谁」**。

**为什么 node --check 抓不到**：语法检查不解析自由变量。

**怎么修的**：lead 在 automation-errors.mjs 顶部补了 import { formatDateTime } from "./status-format.mjs";

**从这次起追加的强制步骤（第 6 步）**：
6. **自由标识符扫描**：搬完对 dryrun 跑 runtime/tmp/_missing2.mjs（扫描脚本，比对 HEAD 顶层名字集合），凡是「用了但没在本文件声明/import」的名字必须为 0。注意它会**误报注释里提到的名字**（例如本模块注释写了 summarizeExperienceGuard），**每一条都要人工回读确认是注释还是真代码**，不能直接当 bug 修。

## 7. 第二批搬迁结果 + 一个被契约门禁挡下来的教训（2026-12-09）

| 模块 | 行数 | 声明 | 逐字校验 | 备注 |
| --- | ---: | ---: | --- | --- |
| automation-errors.mjs | 271 | 18 | 18/18 | 需要补 formatDateTime import（见 §6） |
| game-protocol-codec.mjs | 211 | 22 | 22/22 | 纯编解码零 IO，可脱离 ws 单测 |
| game-protocol-gateway.mjs | 92 | 2 | 2/2 | requestSync + mergeAccountGatewaySync |

dryrun：17117 → 16879（automation-errors）→ 16710（codec）→ **16636**（gateway）。

**教训（值得单独记）**：gateway 第一次搬完时 work/runtime-artifact-baseline.test.mjs 第 38 个用例变红。它断言的是 dryrun 源码里**必须出现 requestSync 的函数签名和 ws.request( 调用原文** —— 这是防「有人悄悄绕过请求节流 / 剥离 system-log tee」的门禁。

处理方式（lead 定的 option B）：**不放宽正则、不删断言**，改成**双文件断言**：
- 签名与 ws.request( 那两条正则，改为对 work/game-protocol-gateway.mjs 断言（定义在哪就去哪查）；
- 再加一条「dryrun 里必须仍然出现 requestSync(」（证明接缝没被绕过）。

**并且必须证明门禁真的还会咬人**：把 game-protocol-gateway.mjs 临时移出 work/ 再跑 —— 结果 `not ok 2 - production request cadence and system-log tee seams remain guarded`（3 通过 1 失败）；移回来立刻 4/4 全绿。这条「负向对照」以后每个门禁类改动都要做。

**网关没搬完的部分**：createExperienceGuardedWs / createAutomationAccountCommandGateway 留在 dryrun。原因：它们依赖 13 个经验保护摘要层函数（summarizeExperienceGuard / summarizeAccountLevel / resolveProtectedActionSettlement …）。现在搬会让「网关层」反向依赖「经验保护层」，成环 + 层次倒置。⇒ 归入第 2 步「经验保护线」一起搬。

## 8. 派生的排查纪律：换文件做对照实验时，绝不能同时跑测试

**事故**：为定位「138 个 cycle 用例里 105 个突然变红」，我一边把 HEAD 版 dryrun 单文件副本换进工作区，一边还有后台测试任务在跑。结果拿到了「33 通过 / 105 失败」这种**物理上不成立的读数**，白白花了半小时怀疑 share-quota.mjs。

**实测澄清**：

- 用「单文件副本换入 → 跑 → 换回」的方式逐层比对，runGardenCycle 全部 138 个用例在 **HEAD 版**、**automation-errors 版**、**codec 版**、**当前 gateway 版** 上读数完全一致：138 tests / 120 pass / 18 fail；
- 单独跑那一个「水车非视频桶低于阈值」用例，四个版本都是 1 pass / 0 fail；
- 5 个 time-authority-order-actions 的顾客订单失败用例，在 HEAD 版上同样失败（即搬迁前就有）。

**结论**：105 个失败是**并发读写同一文件造成的假象**，不是回归。
**纪律**：① 换文件期间不许跑测试；② 报「回归」之前必须做同版本的对照实验；③ 与其它 Agent 并发改动的模块比较时，只能做「同一时刻的相对比较」，不能拿几十分钟前的旧基线说事。
## 9. 按源码文本断言的不对称风险（2026-12-09 与用户讨论后定规矩）

背景：拆分后大量测试「按源码文本做正则断言」，需要把断言从「切一段」改成「查全文」。

### 关键区分
- **截短真代码** → 跑不起来，`node --check` 与单测必然报警。用户判断正确，这类不需要额外规矩。
- **截短「测试里的字符串副本」** → 代码一行没少，测试照跑，「跑不起来」这道防线**根本不会触发**。

### 风险是不对称的
| 断言类型 | 片段选短 | 片段选长 |
| --- | --- | --- |
| 正面（必须包含 X） | 假红（能发现） | 可能假绿 |
| **负面（必须不含 X）** | **假绿（致命）** | 假红（能发现） |

⇒ **假绿是致命的**：代码坏了、测试还是绿的，没人会去查。

### 三条规矩（按优先级）
1. **别切**：优先在「拼接源」里数出现次数 —— `assert.equal(countOccurrences(source, "xxx"), 1)`。
   位置无关，**短了变 0、长了变 2，两个方向都响亮失败**，不会静默。
2. 必须切时：边界只用**唯一字符串锚点**，禁止用「下一条声明」这类会随搬家漂移的边界，**禁止数花括号**。
3. 必须切时：加**形状守卫**，例如 `assert.match(extracted, /\}\s*$/)`，边界退化时直接报错而不是静默截短。

### 今天的一个真实案例
`cyclic-note-flow.test.mjs` 用 `MAX_MATERIAL_SHOP_REFRESH_ATTEMPTS_PER_CYCLE` 当结束边界，该常量搬走后 `indexOf` 返回 -1 → 片段拖到文件尾 → 负面断言误伤变红。
**这次是变红（运气好）**；若方向反过来截短，就是静默假绿。已改成「下一个顶格声明」锚点 + `}` 结尾守卫。
## 10. ⚠️ ESM 单例陷阱：模块级可变状态一律留在主文件（2026-12-09 第 3 批踩到，重要）

### 现象
把 `runHistory`（`createRunHistory()` 单例）与 `lastOnlineHeartTickAttemptAtMs`（模块级 `let`）随搬迁一起挪进新模块后，
`--test-name-pattern=runGardenCycle` 从 **138 / 120 pass / 18 fail** 变成 **138 / 109 pass / 29 fail**（新增 11 条红：心跳节流、团队订单、珍珠、花架、收获）。

### 根因
测试用 `import('./inspect-garden-dryrun.mjs?cache-bust=...')` 换取「全新模块实例」做用例隔离。
但 **ESM 的依赖模块是单例** —— 主文件被 cache-bust 出多份，**它 import 的依赖模块仍然只有一份**。
⇒ 把可变状态搬进依赖模块 = 所有用例共享同一份状态 = 跨用例污染。

### 判定方法（很灵，记下来）
**那个用例单独跑是通过的，整组跑才红** ⇒ 一定是跨用例状态泄漏，不是逻辑错。

### 纪律（后续所有搬迁必须遵守）
1. **模块级可变状态一律留在 `inspect-garden-dryrun.mjs`**：`let`、`new Map()` 缓存、`createXxx()` 工厂单例，全部不搬；
2. 新模块只允许放：**纯函数 / 类定义 / 只读常量**；
3. 想把状态搬出去，必须先改成**显式传参（依赖注入）**——那属于行为改造，**不是搬迁**，要另立任务；
4. 每搬完一批，除了跑基线数字，**还要留意「某用例单独跑过、整组跑红」这种模式**。
## 11. 三种「红」的信号含义（判定口诀，2026-12-09 全部实测得出）

搬迁过程中看到一批用例变红，**先看红的分布，不要先看代码**：

| 现象 | 结论 | 处理 |
| --- | --- | --- |
| **单独跑通过、整组跑红** | 跨用例**状态泄漏**（ESM 依赖模块是单例，见 §10） | 检查是否把模块级可变状态搬进了新模块 |
| **整组全红**（一个都不剩） | **模块加载失败 / 顶层引用错误**（漏 import、语法错、循环依赖） | 直接看 `node --check` 与类型门禁 |
| **部分红**（红几条绿几条） | **逻辑或状态问题** | 逐个查那几条依赖的判定 |

口诀：**全红是装载问题，蹭红是状态问题，半红是逻辑问题。**

## 12. ⭐ 类型门禁已上线，优先用它，别再手写扫描器（2026-12-09）

`tools/typecheck.mjs`（`npm run typecheck`）已经能静态、完整地抓住「找不到名字 / 模块 / 导出」这一类，
**基线现在是 0 条 = 任何一条新增都立刻失败**。耗时约 15 秒。

它覆盖了此前两个土办法扫描器的全部职责：
- `runtime/tmp/_missing2.mjs`：只比对「dryrun 顶层名字」，**名字搬进新模块后就漏报**（第 4 批实测漏了 6 个 import，138 个用例全红）；
- `runtime/tmp/check-imports.mjs`：比对全部模块导出名，能补上上面这个盲区。

**今后每次写文件之前先跑 `npm run typecheck`**：15 秒，比跑 138 个慢用例（几分钟）快一个数量级，而且**不需要运行任何业务代码**。

## 13. `waitWithOnlineHeartTick` 的「零延迟空转」（2026-12-09 已修，属真实缺陷）

- **位置**：`work/inspect-garden-dryrun.mjs` 的 `waitWithOnlineHeartTick`（循环体 `waitMs` 计算与等待）
- **现象**：`waitMs = min(剩余时间, 心跳到期, 权威快照到期, 资产同步到期, 顾客单到期)` 恰好为 0 时，
  旧写法 `if (waitMs > 0 || remainingMs <= 0) await 等待(waitMs)` **既不等待也不推进时间** ⇒ 空转。
- **发现路径（值得复用）**：不是读代码看出来的，是**在循环里每轮打印四个到期时间**看出来的：
  `nowMs=0 waitMs=0 heart=60000 auth=30000 asset=10000 cust=0` 每轮一模一样 ⇒ 立刻定位。
  **排障手法：不要猜，把每一轮的决策输入打出来。**
- **为什么会出现 `cust=0` 一直不消失**：`customerOrderScheduler.dueInMs()` 返回 0（"现在就该生成"），
  但 `beginGeneration()` 的 4 道闸（in-flight / invalid-clock / next-generation-time-invalid / decision.due !== true）
  会**在发请求之前**返回 false，而这几条路径**不写 retryAt/healthCheck** ⇒ 下一轮仍报 0。
- **影响（已取证）**：**不是请求风暴** —— `refreshCustomerOrders` 里唯一的 `requestSync(` 在 L6566，
  位于 `beginGeneration()`（L6508）成功之后；被拦下的路径直接 return，不发任何请求。
  真实影响是：**白烧 CPU + 日志刷屏**，一直持续到本周期剩余时间耗尽（`totalMs = getLoopSleepSeconds() * 1000`）。
- **修法（最小改动，未动任何调度语义）**：每轮至少让出 1ms ——
  `const delayMs = waitMs > 0 ? waitMs : Math.min(1, remainingMs);` 然后无条件 `await waitForAutomationDelay(delayMs, ...)`。
- **回归**：`work/inspect-garden-cycle.heartbeat-and-water.test.mjs` 新增
  「waitWithOnlineHeartTick never busy-spins when a due-now scheduler does nothing」，断言：等待次数 ≤ 总毫秒数+5、
  每次等待 ≥1ms、注入时钟必须被推进到周期结束。**修复前该用例 `test timed out after 15000ms`，修复后通过；整文件 6/6。**

## 14. 拆分产出的「验收集」只覆盖 62% —— 82/85 条用例从没跑过（2026-12-09 补测）

- `--test-name-pattern=runGardenCycle` 只覆盖名字含该串的用例（135–138 条）；59 个文件里其实有 **220 条**真用例。
- 本次对 59 个文件**逐个单跑（不带过滤）**摸清了剩下 85 条的状态（详见 progress.md 的表）。
- **教训**：把「验收基线」直接等同于「某个 filter 能跑到的用例」会留下盲区 —— 上面第 9 条的死循环就藏在这 85 条里。
  以后任何"基线"都必须写明**过滤条件**，并定期跑一次不过滤的全量对账。

## 15. 跨用例共享状态：经验保护状态文件（2026-12-09 发现，测试侧已隔离，业务侧未动）

- **现象**：`work/inspect-garden-cycle.team-runtime-session.test.mjs` 里"该抛的致命错误没抛"，逐层剥出根因之一是
  `experience-guard-account-identity-mismatch`。
- **机理**：经验保护状态路径 = `dirname(dirname(PROFILE_SETTINGS_PATH))/system/experience-guards/<profileId>.json`；
  用例把 `profile-settings.json` 直接放到 `mkdtemp` 目录下 ⇒ 祖父目录是**系统临时目录** ⇒
  所有用同一 `PROFILE_ID`（夹具默认 `cycle-test-account`）的用例**共用同一个状态文件**。
  实测该文件确实存在（`%TEMP%/system/experience-guards/cycle-test-account.json`），一旦被某次运行写成"带账号身份的合法状态"，
  之后的"无身份同步包"用例就一律被判 invalid。
- **处理**：只在该用例里显式设 `EXPERIENCE_GUARD_STATE_PATH` 指到自己的临时目录（**测试隔离，不改业务逻辑**）。
- **风险**：凡是「settings 直接放 mkdtemp 根」+「会触发经验保护」的用例都可能互相污染。**未全仓排查，留给后续任务。**

## 16. `system-package-plan` 的打包闭包扫描器会把**注释里的 import()** 当成真 import（2026-12-09 已绕过，工具侧未改）

- **位置**：`work/system-package-plan.test.mjs` 的 `getRelativeRuntimeSpecifiers`（约 L11-22），三条正则直接扫源码原文，**不剥离注释与字符串**。
- **现象**：`work/automation-session-ws.mjs` 顶部注释里写了 `import("...dryrun.mjs?cache-bust")`（说明「为什么状态不能搬」），
  扫描器把它当成真的相对 import，解析出 `work/...dryrun.mjs` 不在打包清单里 ⇒ 该用例红（6/7）。
- **已做的绕过（只动注释，不动扫描器与断言）**：把那句注释改成「给 dryrun 加 ?cache-bust 查询串再动态 import」。
- **建议的工具侧根治方案（本次**未实施**，等 lead 决定）**：
  扫描前先做一次「去注释 + 去字符串字面量」的预处理（或至少把 `//` 到行尾、`/* */` 块剥掉），再跑三条正则。
  风险：扫描器要处理的正是 import 里的字符串，粗暴去字符串会把真 import 的 specifier 也删掉；
  更稳的做法是**只在剥掉注释后再扫**（字符串里的 import 文字本来就是误报源，但真 import 的 specifier 是字符串，必须保留）。
  折中方案：剥注释 + 要求 match 前面是行首或空白（排除被字符串包围的情形），并补一条负向用例（注释里放 import 不应被扫到）。
- **教训**：凡是「用正则扫源码」的检查，都必须有一条「注释里写同样的文本不应触发」的负向用例。

## 17. `per-order team checkpoints rethrow fatal errors…` 与 team-runtime-session 那条红**同根因**（2026-12-09 发现，未修）

- **位置**：`work/inspect-garden-cycle.team-checkpoint-fatal.test.mjs` 第 3 条用例。
- **现象**：`Missing expected rejection: special session-expired` —— 与 2026-12-09 修掉的
  `inspect-garden-cycle.team-runtime-session.test.mjs` 那条**逐字相同的错误签名**。
- **已定位的根因（只读推断 + 对拍验证）**：该用例的 satin/decorate 夹具缺 `cTime`/`cdTime`；
  `validateResidentOrderAuthority` 自 b4e2d75（2026-12-04）起把这两个字段判为必填 ⇒ 订单状态「不完整」⇒
  永远走不到 `gs.orderTeam.submitOrder` ⇒ 该抛的致命错误根本没机会抛出来。
  另外经验保护状态在测试间共享（见 §15）也可能叠加影响。
- **对拍证据**：在 HEAD 686caa7、拆分提交 9dd71d5、拆分前 372b5503 三个版本的 dryrun 副本上跑，
  **红名与错误信息完全一致** ⇒ 与拆分/搬迁无关，是历史遗留。
- **状态**：**按规矩只记录、不修改。** 若要修，与 team-runtime-session 那条一起处理（同一套夹具改法）。
