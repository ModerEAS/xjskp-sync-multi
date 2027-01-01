已读手册：docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md、docs/guides/splitting.md（2027-01-01 第31批完整重读；另读 dryrun-split progress/notes 及 phase-one-batch-history §18.14–§18.22）。

# 进度

## 2026-12-09

### 已完成

| 时间 | 内容 | 结果 |
| --- | --- | --- |
| 上午 | 锚点审计 + 冲突矩阵（55 个声明逐行算范围 vs 三个待合 patch 锚点） | 结论：第一批四个模块与所有 patch 锚点零冲突，可先拆分 |
| 10:47 | **第一批四个底座模块搬完** | dryrun 17597 → **16739 行**（-858）；4 个新模块合计 993 行 |
| 10:47 | 逐字节校验 | **58/58 声明与原文件完全一致** |
| 10:47 | 回归对比 | 152/152、137(119)，经验三件套、契约 4/4、打包 7/7 —— **全部与搬前一致** |
| 10:56 | **A. 花艺三线接线** | 6/6 hunk；16739 → **16808 行**（+69）；默认值 false；主循环调用在等级奖励之后 |

### 搬迁方法（已验证有效，后续所有批次照此执行）

见 spec.md 的「拆分方法」一节。核心是**五步 + 死值断言 + 原子替换**，且**用唯一字符串锚点整段匹配，绝不用括号配对等启发式**。

### 自动回滚记录（防错机制生效证据）

第一批共触发 **4 次自动回滚**，全部「未写盘」：
- 物品工具第 1 次：行数差 1（-108 vs 预期 -107）
- 种植上下文第 1 次：多行 new Set(...) 被当单行 const 截断 → 语法错
- 种植上下文第 2、3 次：改用「下一个顶格行」「找分号结尾」仍错
- 种植上下文第 4 次：正确

### 关键经验（来自实际踩坑）

**逐字校验只能证明「搬过去的内容是对的」，不能证明「需要搬的都搬了」。** 后者必须靠跑测试。
实例：
1. PLANT_LAND_GROUP_WINDOW_SECONDS 定义留在原文件但被 5 处使用 → 搬后 5 处 is not defined；
2. getWaterDropAuthority / isActionableWaterDropAuthority 被用到但没进 import → 运行期崩。

### 未达标项

work/garden-plant-context.mjs **612 行**（> 500 上限）。计划在四份接线全部落完并提交后，再做一轮拆分。

### 下一步

1. B 签到接线 → C 周活跃+宝箱 → D 视频额度门控；
2. 全部接线跑绿后提交（当前未提交文件 46 个）；
3. 拆 garden-plant-context.mjs；
4. 第二批底座：automation-errors / game-protocol-codec / game-protocol-gateway。

### 第二批（底座第二批）——已完成

| 时间 | 内容 | 结果 |
| --- | --- | --- |
| 11:2x | automation-errors.mjs 搬出 | dryrun 17117 → 16879；18 个声明逐字 18/18；补 `formatDateTime` import（见 notes §6） |
| 11:3x | game-protocol-codec.mjs 搬出 | 16879 → 16710；22 项逐字 22/22；`node --check` 通过 |
| 11:51 | game-protocol-gateway.mjs 搬出 | 16710 → **16636**；`requestSync` + `mergeAccountGatewaySync` 逐字 2/2 |
| 11:55 | 门禁返工（lead 定的 option B） | `runtime-artifact-baseline.test.mjs` 第 38 用例改为**双文件断言**（定义查网关模块、dryrun 必须仍调 `requestSync(`） |
| 11:56 | 门禁负向对照 | 移走 `game-protocol-gateway.mjs` → `not ok 2 … remain guarded`（3 通过 1 失败）；移回 → 4/4 全绿 |

**回归读数（与搬前逐项一致）**

| 测试 | 读数 |
| --- | --- |
| `inspect-garden-cycle` 的 `runGardenCycle` 子集 | 138 tests / 120 pass / 18 fail（**与已知红基线完全一致**） |
| `runtime-artifact-baseline` | 4/4 |
| `automation-game-contract` | 6/6 |
| `automation-module-health` | 4/4 |
| `plant-fill-plan` | 5/5 |
| `automation-stop` / `automation-stop-finalizer` / `…-retry` | 7/7、5/5、3/3 |
| `time-authority-order-actions` | 10 tests / 5 pass / 5 fail（**用 HEAD 版 dryrun 对照，搬前同样红**） |

### 一次「假回归」的排查结论（重要，已写进 notes §8）

曾读到 `runGardenCycle` 变成 33 通过 / 105 失败，一度怀疑 `share-quota.mjs`。
实测是**并发读写同一文件**造成的假象：换入 HEAD 副本期间后台测试还在跑。
用「单文件副本换入 → 跑 → 换回」逐层对照，HEAD / automation-errors / codec / gateway 四个版本读数**完全一致**。
纪律：换文件期间不许跑测试；报回归前必须做同版本对照。

### 第二步侦察（只读，待 lead 批准）

- 产出 `docs/specs/2026-12-08-dryrun-split/step2-boundaries.md`：14 批搬迁顺序 + 每批模块名/声明数/行数/依赖方向/必跑测试/风险。
- 关键结论：**按当前依赖方向，1→14 顺序搬不会成环**；网关两个函数必须随经验保护线同批搬。
- 未改任何业务代码。

### 下一步

1. 等 lead 批准第二步边界清单 → 从第 1 批（设置与默认值）开始搬；
2. 每批搬完单独提交（lead 统一提交）；
3. 第三步：拆 `inspect-garden-cycle.test.mjs`（17894 行）。

## 2026-12-09 下午：第三步（业务域拆分）第 1 批

### 第 1 批：设置与默认值 —— 已完成（含三刀再拆）

| 步骤 | dryrun 行数 (wc -l) | 逐字校验 | 说明 |
| --- | ---: | --- | --- |
| 搬出前 | 16636 | — | 底座第二批（gateway）完成后 |
| 搬出 50 个声明 | 16052 | **50/50** | 先建成单文件 `automation-settings-defaults.mjs`（682 行，超 500 上限） |
| 三刀再拆 | **16056** | **50/50** | dryrun 只改 import 块（47→51 行，+4） |

**三件各自行数（最终）**：

| 模块 | 行数 | sha256 | 职责 |
| --- | ---: | --- | --- |
| `work/automation-settings-defaults.mjs` | **131** | `27f9cf77…` | 数据层：`DEFAULT_PROFILE_SETTINGS` + 全部默认值/常量 |
| `work/automation-settings-normalize.mjs` | **166** | `7ded3e33…` | 规范化层：`normalizeProfileSettings` / `readRaw…` / `read…` + 两个 `normalize*` |
| `work/automation-settings-readers.mjs` | **425** | `ca87deaa…` | 读取器层：35 个 `get*` / `format*` / `should*` |

**分层依赖（无环）**：defaults → normalize → readers → dryrun。

**两个必须记住的坑**：

1. **`fs` 没跟着搬**（今天第 7 个「搬走就丢作用域」事故）：`readProfileAutomationSettings` 用 `fs.readFileSync`，
   `fs` 是 dryrun 的顶层 import 不在搬迁清单里 ⇒ 48 个 cycle 用例瞬红，日志全是 `profileSettingsReadWarning / fs is not defined`。
   补 `import fs from "node:fs"` 后回到基线。**`_missing2.mjs` 当时没报它**（它只比对 dryrun 顶层声明的名字，不覆盖 Node 内建模块）⇒ 必须另外靠跑测试。
2. **normalize ↔ readers 循环依赖**：`normalizeResidentOrderDailyTarget` / `normalizePearlHireItemReserveCount` 原在 readers，
   但 `normalizeProfileSettings` 要调用它们 ⇒ 若让 normalize 反过来 import readers 就成环。
   **解法：把这两个函数从 readers 挪进 normalize**（语义上也属于规范化层）。这次挪完没再报 `is not defined`。

**测试数字（每步都跑）**：

| 测试 | 读数 |
| --- | --- |
| `inspect-garden-cycle --test-name-pattern=runGardenCycle` | **138 tests / 120 pass / 18 fail**（= 已知红基线，18 条同名） |
| `work/system/setting-availability.test.mjs` | **6/6**（只改读取路径为 4 个文件，断言零改动） |
| `work/system/profile-store.test.mjs` / `system-profile-settings-service` / `system-profile-start-coordination` | 28/28、21/21、17/17 |
| `runtime-artifact-baseline` / `automation-game-contract` / `automation-module-health` / `plant-fill-plan` | 4/4、6/6、4/4、5/5 |
| `time-authority-order-actions` | 10 / 5 pass / 5 fail（已知既有红，HEAD 版对照已证） |

### 下一批从这里接（第 2 批：配置表与等级表读取）

- **从 `loadShopGiftbagConfigRows` 开始**（动手前先 `_measure.mjs` 重新量 dryrun）；
- 目标模块：`automation-config-cache.mjs`；
- 候选 19 个声明（约 142 行）：`loadShopGiftbagConfigRows`、`loadShareConfigRows`、`checkVideoShareQuota`、`loadAccountLevelRows`、`summarizeAccountLevel`、`roundPercent`、`cachedAccountLevelConfigPath`、`cachedAccountLevelRows`、`cShopGiftbagRowsCache`、`cShareRowsCache`、`cfg`、`validateConfig`、`firstFiniteNumber`、`isSafePositiveCyclicNoteBatchId`、`parseNumberList`、`parseTimeMs`、`compactCustomerNpcIdList`、`readPath`、`getExistingCustomerNpcIdSet`；
- ⚠️ **`cfg` / `validateConfig` 依赖 `postJson` / `webgw`（第 3 批会话层）**，搬早会成环；动手前先用 `_missing2` 实测依赖，
  必要时把 `postJson/postForm/webgw/gwRequest` 提前到第 2 批一起搬。

### 第 3、4 批（未开始）

- 第 3 批 `automation-session-ws.mjs`：`GameWs` + 请求/心跳/日志 tee/工具（44 声明 / 471 行）；
- 第 4 批 `automation-experience-guard-line.mjs`：经验保护 17 声明 / 582 行，**并须把留在 dryrun 的 `createExperienceGuardedWs` / `createAutomationAccountCommandGateway` 一起搬走**（唯一解除网关层反向依赖的时机）。

### 第 2 批：配置表与 HTTP 原语 —— 已完成

| 模块 | 行数 | 声明 | 内容 |
| --- | ---: | ---: | --- |
| `work/automation-config-cache.mjs` | **125** | 11 | c_shop_giftbag / c_share / c_lvl 三张静态表的读取与缓存 |
| `work/automation-http-client.mjs` | **71** | 6 | `cfg` env 配置 + `postJson` / `postForm` / `webgw` / `gwRequest` |

- dryrun：15905 → **15596**？否，第 2 批是 16056 → **15905**（-151 净减：删 168 行、加 17 行 import）
- 逐字校验 **17/17**；`_missing2` 只报 `GameWs`（出现在注释「与 ws 长连接（GameWs）无关」里，误报）
- 测试：cycle **138/120/18**（基线）；baseline 4/4、game-contract 6/6、module-health 4/4、setting-availability 6/6

**为什么把 `postJson`/`webgw` 提前搬**：`cfg`/`validateConfig` 依赖它们，按原顺序会成 cfg→session→config 的环。lead 已预授权重排。

### 第 3 批：会话/网络层 —— 已完成（重做过一次）

| 模块 | 行数 | 声明 | 内容 |
| --- | ---: | ---: | --- |
| `work/automation-session-ws.mjs` | **377** | 35 | `GameWs` 类、登录/区服解析、心跳间隔、日志 tee、纯工具 |

- dryrun：15905 → **15596**（删 342 行、加 33 行 import）
- 逐字校验 **35/35**；`_missing2` 报的 3 个名字（runHistory / lastOnlineHeartTickAttemptAtMs / refreshOnlineState）全是我自己写的 header 注释，误报

#### ⚠️ 这一批踩到一个**新的、非常重要的坑**（必须记住）

**第一次做的时候我把 `runHistory`（`createRunHistory()` 单例）和 `lastOnlineHeartTickAttemptAtMs`（模块级 `let`）也搬进了模块 ⇒ cycle 从 138/120/18 变成 138/109/29（11 个用例变红）。**

根因：测试用 `await import('./inspect-garden-dryrun.mjs?cache-bust=...')` 换取「**全新模块状态**」来做隔离，
但 **ESM 依赖模块是单例** —— 把这些可变状态搬进依赖模块，就等于把所有用例的状态合并成一份，
心跳节流（`lastOnlineHeartTickAttemptAtMs`）和运行历史（`runHistory`）在用例之间互相污染。

**判定方法**（可复用）：单独跑那个用例是 **1 pass**，整组跑才红 ⇒ 一定是跨用例状态泄漏，不是逻辑错。

**规则（写进纪律）**：
> **搬迁时，模块级可变状态（`let`、`new Map()` 缓存、工厂单例）一律留在 dryrun 本体，只搬纯函数/类/常量。**
> 想搬状态必须先把状态改成显式传参（DI），那是行为改造，不是搬迁。

#### 顺带修的门禁

`runtime-artifact-baseline` 第 38 条里关于日志 tee 的两条正则（`fs.appendFileSync(logPath,` 和 `wrap("log")...`）
原本断言 dryrun 源码，tee 搬走后变红 ⇒ 与 gateway 同样处理：**正则原文不动**，改成对 `automation-session-ws.mjs` 断言。

**负向对照**：把 `automation-session-ws.mjs` 移出 `work/` → `not ok 2`（3 通过 1 失败）；移回 → **4/4 全绿**。

### 下一批从这里接

- **第 4 批：经验保护线**，从 `summarizeExperienceGuard` 开始；
- 目标模块：`automation-experience-guard-line.mjs`；
- 必须一起搬：`createExperienceGuardedWs` / `createAutomationAccountCommandGateway`（解除网关层反向依赖的唯一时机）；
- ⚠️ 三个阻塞依赖要么一起搬、要么留：`summarizeLand`（dryrun 本地包装，3 行）、
  `TEAM_TRIGGER_RESIDENT_ORDER_IFACES`（5 行常量）、`writeStatusDocuments`（第 13 批，太大不能现在搬）；
  建议把前两个随第 4 批一起搬，`writeExperienceGuardStopStatus` 留在 dryrun 等第 13 批。
- 状态纪律：`runHistory` / `lastOnlineHeartTickAttemptAtMs` / `lastFmlLandScanAttemptAtMs` / `statusDocumentContextCache` 等**一律不搬**。

### 第 4 批：经验保护线 + 订单授权校验 —— 已完成

| 模块 | 行数 | 声明 | 内容 |
| --- | ---: | ---: | --- |
| `work/automation-experience-guard-line.mjs` | **377** | 12 | 布防阈值、结算证据、动作拦截判定（含 `summarizeLand` 包装） |
| `work/automation-experience-guard-ws.mjs` | **300** | 6 | `createExperienceGuardedWs` / `createAutomationAccountCommandGateway` + 结算快照 |
| `work/automation-order-authority.mjs` | **198** | 6 | 订单动作权威刷新与提交校验（`validateResidentOrderAfterAuthorityRefresh` 等） |

- dryrun：15596 → **14833**（删 787 行、加 24 行 import）
- 逐字校验 **24/24**（12 + 6 + 6）
- `DEFAULT_PROFILE_SETTINGS` 等字面值零改动（本批未涉及）

**为什么多出第三个模块**：`createAutomationAccountCommandGateway` 依赖 `validateResidentOrderAfterAuthorityRefresh`，
后者又依赖 `parseTimeMs` / `requestResidentOrderAction` / 两个 authorityIdentity（共 183 行，属订单域）。
若不一起搬，要么 guard-ws 反向 import dryrun（循环），要么把网关函数留在 dryrun 违背本批目标。
⇒ 单独立 `automation-order-authority.mjs`，语义上就是「订单动作的权威刷新校验」，与经验保护同属「提交前把关」层。

**本批踩坑（第 3 类，与前两类不同）**：

1. **搬走就丢作用域（第 8 次）**：`automation-experience-guard-ws.mjs` 里用了 `summarizeLand` / `buildExperienceSettlementAudit` / `classifyAutomationExperienceInterface` / `isAuthorizedTeamColdStartRequest` / `logExperienceGuardActionSkip` / `refreshExperienceGuardSync`，全部漏 import ⇒ 整组 138 个 cycle 用例**全红**（不是部分红）。
   判定信号：**全部用例都红** ⇒ 一定是模块加载/顶层引用错误，不是逻辑错。
2. **`_missing2.mjs` 抓不到这类问题**：它只比对「dryrun 顶层名字」，而这些名字已经搬进**新模块**，不在 dryrun 顶层了。
   ⇒ **新增自制检查器 `runtime/tmp/check-imports.mjs`**：扫描 `work/**/*.mjs` 全部导出名，找出「本文件用到、但不是本地声明/本地 import」的名字。
   它今天直接定位了上面 6 个漏 import。**以后每批都跑它**（与 `_missing2` 互补：一个管「从 dryrun 搬走的名字」，一个管「从任何模块导出的名字」）。
3. **行数死值断言抓到我自己算错**：三块 import 我按 22 行算，实际 24 行（每块 = 注释 + `import {` + n 名 + `}`），
   断言把这次计算错误挡在写盘前。

**测试数字（终版）**：

| 测试 | 读数 |
| --- | --- |
| `runGardenCycle` | **138 tests / 120 pass / 18 fail**（基线，18 条同名） |
| `runtime-artifact-baseline` | **4/4** |
| `automation-game-contract` | 6/6 |
| `setting-availability` | 6/6 |
| `account-command-gateway`（6 个文件） | **48/48**（lead 指定的基线） |

### 第 5 批从这里接（水车/水滴线）

**当前 dryrun：14833 行，sha256 `f3f8bd12f75d45e1bec01a719b064ab208c0e8863f253a2b404ff64504a3a6e0`**

- 从 `getWaterwheelAutomationSetting`（在 `automation-settings-readers.mjs`，已搬走）之后的**水车运行时**开始：
  即 dryrun 里的 `refreshWaterwheelState` / `refreshWaterwheelInventoryState` / `applyWaterwheelConservativeCredit` / `waitForWaterwheelReceiveSync` / `autoReceiveWaterwheelBuckets`（602 行）/ `autoReceiveFreeWaterDrops`（275 行）；
- 目标模块：`garden-waterwheel-line.mjs`，预计 39 声明 / 约 1500 行 ⇒ **必须再切 2 个子模块**：
  - `garden-waterdrop-authority.mjs`（水滴权威：`setWaterDropAuthority` … `mergeAuthoritativeWaterDropSync`，约 400 行）
  - `garden-waterwheel-receive.mjs`（水车收桶：`autoReceiveWaterwheelBuckets` / `autoReceiveFreeWaterDrops` / `waitForWaterwheelReceiveSync`，约 1100 行）
- ⚠️ 同样纪律：**模块级可变状态不搬**（如 `waterwheelReceiveState` 之类若有 `let`，一律留 dryrun）。

### 补丁应用：graceful-stop（4 hunk）—— 已完成并验证链路

来源：`runtime/tmp/dryrun-patch/graceful-stop.md`（spec：`docs/specs/2026-12-09-graceful-stop/`）

| hunk | 文件 | 内容 |
| --- | --- | --- |
| 1 | `work/automation-session-ws.mjs` | 补 `automation-inflight.mjs` 的 6 个导入 |
| 2 | `work/automation-session-ws.mjs` | 替换 `createStopGuardedWs`：请求前落盘 sent → 回包后 settled；新增 `resolveInflightFilePath` / `recoverInflightOnStartup` / `clearInflightForSession` |
| 3 | `work/inspect-garden-dryrun.mjs` | 补导入 `recoverInflightOnStartup` / `clearInflightForSession` |
| 4 | `work/inspect-garden-dryrun.mjs` | `main` 拆成 `main`（try/finally 清理）+ `mainInternal`（启动恢复 + 原逻辑） |

**文件变化**：dryrun 14833 → **14848**（+15）；`automation-session-ws.mjs` 377 → **484 行**（仍 <500）。

#### 链路已专门验证（`runtime/tmp/_inflight-e2e.mjs`，用假 ws、不连账号）

```
请求进行中读到: {"version":1,"profileId":"9905","iface":"gs.usrLand.water","argFingerprint":"sha256:5ca387…","pid":…,"phase":"sent"}
回包后:          {…"phase":"settled","ok":true}
清理返回: true   清理后记录: null
启动恢复: {"step":"inflightRecovered","iface":"gs.usr.heartTick","note":"上次请求结果未知，按已尝试处理，绝不自动重发"}
恢复后原记录已移走: 是
E2E PASS
```

**安全要求验证**：传入的参数里故意塞了 `TOKEN_SENTINEL: "SECRET-SHOULD-NOT-APPEAR"` 和 token 字符串，
落盘文件里**只有 iface + sha256 指纹 + pid + 时间**，`含 SECRET? false`、`含 gsTokenSECRET? false` —— 符合「绝不写 token/参数原文」的硬要求。

**测试**：

| 测试 | 读数 |
| --- | --- |
| `automation-inflight.test.mjs` | **10/10** |
| `automation-errors.test.mjs` | **6/6** |
| `inspect-garden-cycle` 的 `runGardenCycle` | **138 / 120 pass / 18 fail**（基线未变） |
| `tools/typecheck.mjs` | **致命 0 处 / 基线 0，通过**（16s） |

`merge-pkg.mjs` 已把 `automation-inflight.mjs` 加入闭包与 `package.json` 的 check。

### 检查器更替（重要）

类型门禁 `bin\node\node.exe tools\typecheck.mjs` 已上线：**15 秒、静态、能抓「找不到名字/模块/导出」、基线 0**。
它是 `_missing2.mjs` + 我写的 `check-imports.mjs` 的**超集**，所以从第 5 批起：

1. **写盘前先跑 `tools/typecheck.mjs`**（比跑 138 个慢用例快一个数量级）；
2. 再跑 `_missing2.mjs`（它专门管「从 dryrun 搬走的名字」，历史上真抓到过 bug）；
3. `check-imports.mjs` 保留但不再维护升级。

### 三行判定口诀（来自实际踩坑）

> **全红是装载问题，蹭红是状态问题，半红是逻辑问题。**
> - 单独过 / 整组红 ⇒ 状态泄漏（ESM 单例）
> - 整组全红 ⇒ 模块加载/顶层引用错（漏 import、语法错、循环依赖）
> - 部分红 ⇒ 逻辑或状态问题

### 第 5 批：水滴权威 + 水车状态（半步完成，收水桶函数按纪律留后）

| 模块 | 行数 | 声明 | 内容 |
| --- | ---: | ---: | --- |
| `work/garden-waterdrop-authority.mjs` | **319** | 19 | 水滴权威判定：哪种来源的水滴数能信、合并残留怎么降级 |
| `work/garden-waterwheel-state.mjs` | **298** | 12 | 水车状态刷新 + 保守入账 + 收桶等待 |

- dryrun：14848 → **14294**（删 574 行、加 20 行 import）
- 逐字校验 **31/31**（19 + 12）
- 类型门禁：**致命 0 / 基线 0，通过**（本批新增 2 处 `requestSync` 漏 import，门禁直接点出，运行前就修掉了）

**测试数字**：

| 测试 | 读数 |
| --- | --- |
| `runGardenCycle` | **138 / 120 pass / 18 fail**（基线未变） |
| `runtime-artifact-baseline` | 4/4 |
| `automation-game-contract` | 6/6 |
| `waterwheel-state` | 17/17 |
| `waterwheel-bucket-state` | 9/9 |
| `water-drop-status` / `free-water-state` / `plant-fill-plan` | 3/3、3/3、5/5 |

#### 为什么「收水桶」那两个大函数**这批没搬**（如实说明）

`autoReceiveWaterwheelBuckets`（**602 行**）与 `autoReceiveFreeWaterDrops`（**275 行**）依赖 7 个仍在 dryrun 的辅助函数，其中两个**踩了「模块级可变状态」纪律**：

| 依赖 | 为什么搬不走 |
| --- | --- |
| `claimVideoShareWithThrottle`（22 行） | 依赖模块级状态 `VIDEO_SHARE_CLAIM_CACHE`（第 12 批「领取线」才会处理） |
| `readStatusDocumentContext`（13 行） | 依赖 `statusDocumentContextCache` + `STATUS_DOCUMENT_CONTEXT_CACHE_TTL_MS`（第 13 批「状态文档」才会处理） |
| `refreshLandForPotentialWaterAuthority`（11 行） | 依赖 `shouldRefreshLandForPotentialWaterAuthority`（第 9 批「土地种植线」） |
| `refreshLand` / `isPlantWaterEnoughForRefill` / `logWaterRefillSkip` / `logWaterEnoughNoReceive`（81 行） | 属土地种植线，本可一起搬，但被上面三条卡住 |

**结论**：这两个函数若现在搬，新模块就得反过来 `import` dryrun 内部状态 → **循环依赖**。
按「不产生环」的硬约束，**留到第 12、13 批之后再搬**（届时它们的依赖都已在独立模块里）。

### 第 6–8 批：花架线 / 材料商店线 / 珍珠线（一次做完、一次汇报）

lead 授权「6–8 批可以连着做、最后报一次」。

| 批次 | 模块 | 行数 | 顶层声明 | 内容 |
| --- | --- | ---: | ---: | --- |
| 6 | `work/garden-flower-rack-line.mjs` | **244** | 2 | 花架线：`autoHandleFlowerRack` + 本地增量 `flowerRackActionLocalDeltas` |
| 7 | `work/garden-material-shop-line.mjs` | **329** | 2 | 材料商店线：`autoHandleMaterialShop` + 午夜刷新选项 |
| 8 | `work/garden-pearl-line.mjs` | **343** | 3 | 珍珠线：`autoHandlePearl` + 珍珠状态序列化 + 珍珠雇佣道具刷新 |
| 附带 | `work/automation-sync-refresh.mjs` | **58** | 1 | 同步包增量刷新 `refreshLazySync`（被上面三条共用，单独成文件避免环） |
| 附带 | `work/garden-item-utils.mjs` | 132 → **157** | +2 | 本地道具增量兜底（`applyLocalItemDeltasForUnchanged` 等），属道具域不另开文件 |

- dryrun：**14294 → 13388 →（补漏 import 后）13389 行**；本批删 928 行、加 23 行 import
- 逐字校验：**8/8 顶层声明**在搬迁前文件里逐字命中（含 `export ` 前缀归一化）
- 参数与接线：`work/system/package-green.mjs` + `package.json` 由 `runtime/tmp/merge-pkg.mjs` 自动补 4 个文件

**测试数字**：

| 测试 | 读数 |
| --- | --- |
| `runGardenCycle`（拆成 59 个文件后） | 真用例 **138 条 / 120 通过 / 18 失败**（与已知红基线同名同数） |
| `runtime-artifact-baseline` | 4/4 |
| `flower-rack-state` / `-auto-select` / `-non-double-gold` / `-target-art` | 17/17、7/7、8/8、11/11 |
| `material-shop-state` / `pearl-state` / `waterwheel-state` / `plant-fill-plan` | 11/11、10/10、17/17、5/5 |
| 类型门禁 | **致命 0 / 基线 0，通过**（约 14 秒） |

> 注：59 个文件一起跑时 TAP 会多出 **16 条「文件级条目」**（那 16 个文件里没有名字含 `runGardenCycle` 的用例，Node 把文件本身也计一条）。
> 所以原始读数是 `154 tests / 136 pass / 18 fail`，减掉 16 条文件级条目 = **138 / 120 / 18**，与 lead 的验收基准一致。

#### 本批真实事故：漏了一个 import，被类型门禁 15 秒抓到

`serializePearlStatus` 搬进 `garden-pearl-line.mjs:26` 后，dryrun 顶部 import 块只写了 `autoHandlePearl`，
第 10065 行 `...serializePearlStatus(pearlStatus)` 仍在调用 → 运行期 `ReferenceError`，138 个用例整组红。

- 门禁输出直接点名：`inspect-garden-dryrun.mjs:10065 找不到名字 serializePearlStatus`。
- 修法：备份 → 精确字面量锚点命中 1 次 → 行数 13389 → 13390（**差 +1 与硬编码预期一致**）→ `node --check` → 原子替换 → 门禁复跑绿。

**为什么我自己的土扫描器没抓到（值得记）**：`runtime/tmp/_dryrun-missing.mjs` 的正则把 `.` 当成「属性访问」跳过，
而这里的调用点是**展开运算符 `...serializePearlStatus(`**，前面正好是点号 → 被误判成 `x.serializePearlStatus` 而跳过。
**结论：土扫描器不可靠，以 `node tools/typecheck.mjs` 为唯一准绳。**（同日另一个代理也被 `...` 坑过，修法是扫描前先把 `...` 换成空格。）

**流程教训（已写进 `AGENTS.md §18.11`）**：批次收尾必须以「交付时门禁绿」为准，不能以「我改的时候跑过一次绿」为准。
收尾顺序固定为：**类型门禁 → `node --check` → 目标测试 → 汇报**。

#### 两处「源文本正则断言」永久失效的修复（不是搬迁造成，早已红）

搬完花架线后 `work/cyclic-note-flow.test.mjs` 变红。顺带查出同一类问题共 3 条：

| 用例 | 位置 | 判定 |
| --- | --- | --- |
| cyclic-note routes preserve full flower-rack batches… | `work/cyclic-note-flow.test.mjs` | 真·搬迁导致（断言读 dryrun 源文本找 `autoHandleFlowerRack`，函数已搬走）→ 改「读哪个文件」，断言不动 |
| runAutomationSession creates one team runtime… | `work/inspect-garden-cycle.team-runtime-session.test.mjs` | **早已红**：正则要求 `{ teamOrderRuntime, accountScheduler })` 且必须同行/紧随闭合，但调用点从 `b4e2d75`（2026-12-04）起就是 **4 个选项、跨 5 行** → 该正则**从未命中过任何历史版本** |
| automation loop wires one account scheduler… | `work/account-scheduler.test.mjs` | 同上，同一个失效正则 |

**取证方法（可复核）**：把旧正则依次套在 `git rev-list --all -- work/inspect-garden-dryrun.mjs` 的 6 个历史版本上 —— **6/6 全部不命中**；
再用 `git show HEAD:work/inspect-garden-dryrun.mjs` 做单文件副本、把两个测试文件的 import 指过去跑 —— **同样的红**。
所以这两条是「写下就红」的历史遗留，与本次拆分无关（lead 最初判断是搬迁导致，这条结论在此更正）。

**修法（不放宽断言，只去掉永久失效的尾部条件）**：

- 原正则（A）：`/runGardenCycle\(ws,\s*gsToken,\s*syncValue,\s*cycle,\s*\{\s*teamOrderRuntime,\s*accountScheduler\s*\}\)/`
- 原正则（B）：`/runGardenCycle\([^\n]+\{ teamOrderRuntime, accountScheduler \}\)/`
- 新正则：`/runGardenCycle\(ws,\s*gsToken,\s*syncValue,\s*cycle,\s*\{\s*teamOrderRuntime,\s*accountScheduler,/`

**意图为什么没变**：「自动化会话创建**一个**团队运行时并在多次周期调用间**复用**」= ① `const teamOrderRuntime = createTeamOrderSessionRuntime(syncValue`
（此断言原样保留）② 每个周期把**同一个** `teamOrderRuntime` 与 `accountScheduler` 一起传给 `runGardenCycle`。
新正则仍然要求这两个名字**相邻、按此顺序**出现在选项对象开头，只是不再要求「对象到此闭合」。

**负对照（5 条，全部证明还会咬）**：

| 人为破坏 | 新正则 |
| --- | --- |
| 删掉 `teamOrderRuntime,` 行 | false ✅ |
| 删掉 `accountScheduler,` 行 | false ✅ |
| 两行都删 | false ✅ |
| 改成 `teamOrderRuntime: undefined,`（不再是同一对象的简写传参） | false ✅ |
| 两行调换顺序 | false ✅ |

结果：`account-scheduler.test.mjs` 5/5 绿；`team-runtime-session.test.mjs` 该条转绿。

**同文件里还剩一条红，如实说明：不是我的、也不在 18 条基线里。**
`real team runtime stops per-order fatal checkpoints before resync or later actions`（`Missing expected rejection: special session-expired…`）
在 **HEAD 版 dryrun + 第 2 批备份（16636 行）** 上都复现同样的红，且它所在文件没有名字含 `runGardenCycle` 的用例，
所以从未进入 138 条验收集。**本次未修**（属行为问题，不是搬迁问题，需要单独定位）。

#### `cyclic-note-flow.test.mjs` 的两处适配（只改「读哪个文件」）

1. `autoHandleFlowerRack` 的源文本改从 `work/garden-flower-rack-line.mjs` 读；**四条断言逐字未动**。
   负对照：把该模块里被断言的 `const plannedActions = status.actions;` 改名 → 测试变红；字节还原 → 恢复绿。
2. `extractFunctionSource` 的边界规则补一条：目标函数可能是**所在文件的最后一个顶层声明**（搬进独立模块后很常见），
   此时以**文件结尾**为边界；原有的「必须以右花括号收尾」守卫保留，截短照样报错。

### 终局路线（第 9 批往后怎么收尾）

按 `§18.13`：判据是「一个文件住着几个功能域」，不是行数。所以终点不是把 dryrun 压到某个行数，而是**把不同功能域分开**。

#### 第 9–14 批的搬迁顺序（与 dryrun 里的实际排列一致，避免来回改同一片）

| 批次 | 域 | 主要声明（当前行数） | 目标文件 |
| ---: | --- | --- | --- |
| 9 | 土地种植 | `plantEmptyLands` 50、`plantEmptyLandsImmediateFill` 133、`waterSeededLands` 90、`waterSeededLandGroup` 179、`waterOneSeededLand` 59、`harvestMatureLands` 65、`speedUpNearMature` 16、`handleTimeCriticalGrowth` 47、`refreshLand` 29 | `garden-plant-land-line.mjs` 等 |
| 10 | 顾客订单 | `autoSubmitCustomerOrders` 807、`refreshCustomerOrders` 336、`getCustomerOrder*` 约 20 个纯函数 | `customer-order-line.mjs` |
| 11 | 订单线（特殊/居民/宫廷/主线/花艺订单） | `autoSubmitSpecialOrders` 342、`autoSubmitOrdinaryResidentOrders` 225、`autoSubmitPalaceOrders` 123、`autoSubmitMainTasks` 76、`autoSubmitCyclicStoryOrders` 170 | `order-submit-*.mjs` |
| 12 | 领取线（签到/宝箱/邮件/里程碑/视频分享/福利袋） | `autoHandleDailyTasks` 162、`autoClaimMails` 128、`autoReceiveOrderMilestones` 133、`autoReceiveBenefitBox` 96、`claimFreeGiftbagsOnce` 136、`claimConfiguredVideoShares` 85 | `claim-*.mjs`（**带状态的那几个留在主文件**，见下） |
| 13 | 状态文档（纯格式化部分） | `landStatusText`、`format*` 系列、`getNextMatureTime`、`decorateDoubleGoldStatus`、`projectStatusDocumentContext` 等 | `status-document-format.mjs` |
| 14 | 团队订单运行时 | `createTeamOrderSessionRuntime` 798、`handleTeamOrderCheckpoint` 78 | `team-order-runtime.mjs` |

#### 搬完之后 dryrun 里还剩什么（预估 4000–5000 行，属**一个**功能域：周期编排 + 状态宿主）

1. **编排骨架**：`runGardenCycle`（1509）、`mainInternal`（645）、`main`、`openGameWsSession`、`reopenGameWsSessionWithRetry` ≈ 2400 行
   —— 这是「一轮周期怎么走」的唯一入口，**不该再拆**。
2. **状态文档写出**：`writeStatusDocuments`（1637）、`printSummary`（139）及状态文档上下文缓存 ≈ 1900 行
   —— 卡在 `statusDocumentContextCache` 这个模块级可变状态上（见下），**只能整体留**。
3. **状态宿主**（`§18.12` 硬规矩：模块级可变状态一律留主文件）：
   `runHistory`、`lastOnlineHeartTickAttemptAtMs`、`statusDocumentContextCache`、`VIDEO_SHARE_CLAIM_CACHE`、`FREE_GIFTBAG_CACHE`、
   `dailyTaskEnterAttemptAtMs`/`dailyTaskFailureUntil`、`SIGN_CLAIM_TRACKER`、`benefitBoxFailureUntil`、`mailFailureCooldown`、
   `orderMilestoneFailureUntil`、`videoOrderFailureUntil`、`LEVEL_REWARD_CLAIM_TRACKER`、`TASK_EXTRA_CLAIM_TRACKER`、`COLLECTION_CLAIM_TRACKER`、
   `activeAutomationModuleHealth`、`lastGardenArtifactCompletion` 以及**持有它们的函数**（约 800 行）。
   → 想把这些搬走，必须先改成**显式传参（依赖注入）**，那是行为改造，要另立任务 + 实机验证，**不算搬迁**。
4. **收水桶两个大函数**：`autoReceiveWaterwheelBuckets`（603）+ `autoReceiveFreeWaterDrops`（276）
   —— 被上面 3 里的 `claimVideoShareWithThrottle`、`readStatusDocumentContext` 与第 9 批的土地刷新卡住，**排在第 12、13 批之后搬**。

#### 验收方法（每一批都照此执行）

1. **写盘前**跑 `bin\node\node.exe tools/typecheck.mjs`（约 15 秒）；
2. 精确字面量锚点 + **硬编码行数差**断言，`node --check` 后才原子替换；
3. **收尾再跑一次** typecheck（这次才算数）；
4. `--test-name-pattern=runGardenCycle` 跑 59 个文件：真用例必须仍是 **138 / 120 / 18**，18 条红名逐条相同；
5. 该批涉及的领域测试 + `runtime-artifact-baseline`（4/4）；
6. 源文本断言条（两种）：**只改「读哪个文件」，不改断言**；确属永久失效的，必须拿出「历史版本全部不命中」的证据再改，并附负对照。

#### 什么情况算「拆完了」

- dryrun 里只剩「周期编排 + 状态宿主 + 状态文档写出」三件事，且三者互不干扰编辑；
- 新增/修改任一业务功能，**不需要打开 dryrun**（改花架只开花架文件，改珍珠只开珍珠文件）；
- 类型门禁 0 致命、138/120/18 基线不变、无循环依赖、单分支无工作树。

## 2026-12-09 16:00 事故修复：`waitWithOnlineHeartTick` 零延迟空转

> 这条**不是搬迁**，是搬迁过程中摸清「验收集盲区」时挖出来的真实缺陷。详见 `notes.md` §9。

### 发现路径

对 59 个文件**逐个单跑（不带 filter）**时，`inspect-garden-cycle.heartbeat-and-water.test.mjs` 每次跑满 45 秒后被取消。
在循环里每轮打印「四个调度器的到期时间」后立刻定位：`nowMs=0 waitMs=0 heart=60000 auth=30000 asset=10000 cust=0`，每轮完全一样 ⇒ 空转死循环。

### 修复（两版，第一版被自己的回归打回）

| 版本 | 做法 | 结果 |
| --- | --- | --- |
| v1 | 无条件每轮至少等 1ms | ❌ 打回：`heartbeat-mature-harvest` 断言「心跳在 0ms、快照在 5000ms」的精确时间线被我多加的 1ms 破坏 |
| **v2（现行）** | 只在「上一轮结束后时钟没有前进」时补 1ms；第一轮不等待 | ✅ 空转消失，既有时间线不变 |

- 原等待守卫 `if (waitMs > 0 || remainingMs <= 0) await 等待(waitMs)` **一字未动**；
- 调度语义（`dueInMs` / `isDue` / `beginGeneration`）**一行未动**；
- 主文件 13393 → **13398 行**。

### 回归测试

`work/inspect-garden-cycle.heartbeat-and-water.test.mjs` 新增
`waitWithOnlineHeartTick never busy-spins when a due-now scheduler does nothing`：
断言 ① 等待次数 ≤ 总毫秒数+5；② **每次等待 ≥1ms**；③ 注入时钟必须被推进到周期结束。
**修复前**：`test timed out after 15000ms`；**修复后**：整文件 **6/6 全绿**。

### 验证

| 检查 | 结果 |
| --- | --- |
| 类型门禁 | 致命 0 / 基线 0 ✅ |
| 59 文件 `runGardenCycle` | 154 / 136 / 18（= 138/120/18），红名 **新增 0、消失 0** |
| `heartbeat-and-water` | 6/6 |
| `heartbeat-mature-harvest` 第 1 条（时间线断言） | 恢复绿 |

### ⚠️ 否决一条我自己的推测（留档防误导）

我曾推测「7 条 heartbeat 相关红是同一条死循环的连带受害，修完会一起绿」。
**实测：没有。** 只有 `heartbeat-and-water` 那一条是真死循环；其余
（`heartbeat-customer-orders` 2、`heartbeat-status-refresh` 2、`heartbeat-mature-harvest` 1、`water-and-wait-errors` 1）
是各自独立的断言不匹配，与空转无关。**之前那个推测是错的。**

## 验收集盲区清理：59 个文件里 220 条用例，验收集只覆盖 135 条

`--test-name-pattern=runGardenCycle` 只挑名字含该串的用例。实测 59 个文件共 **220 条**真用例，
其中 **135 条**进入验收集，**85 条从未跑过**。

### 85 条未覆盖用例的现状（2026-12-09 16:05 实测）

| 状态 | 条数 |
| --- | ---: |
| 通过 | **76** |
| 失败 | **9** |
| 卡住不返回 | **0** |

**9 条红逐一列名**：

| 文件 | 用例 |
| --- | --- |
| `cyclic-note-experience` | experience action blocking is visible in cycle errors and module health |
| `experience-guard-atomicity` | experience regression lets an active team order settle atomically before blocking ordinary rewards |
| `heartbeat-customer-orders` | waitWithOnlineHeartTick generates customer orders during wait when next generation time expires |
| `heartbeat-customer-orders` | waitWithOnlineHeartTick returns immediately after generated customer orders are processed |
| `heartbeat-mature-harvest` | waitWithOnlineHeartTick stops a partial mature harvest at the experience boundary |
| `heartbeat-status-refresh` | waitWithOnlineHeartTick syncs fresh status documents every five seconds without running cycle actions |
| `heartbeat-status-refresh` | waitWithOnlineHeartTick writes loop refresh snapshots without overwriting last action flow |
| `team-checkpoint-fatal` | per-order team checkpoints rethrow fatal errors before later resident-order actions |
| `water-and-wait-errors` | waitWithOnlineHeartTick records status refresh errors without aborting loop |

**并发偶发（不是缺陷）**：3 路并发单跑时 `resident-order-daily-target` / `special-orders` / `team-runtime-session`
各有 1 次 `cancelled=1`；逐个单跑分别为 3/3、4 条中 1 绿 3 红、4/4，均正常。

### 建议（待 lead 定）

1. 这 9 条红**都不是搬迁造成的**（搬迁只改位置），但需要逐条定性「本来是否就红」；
   方法已验证可靠：`git show HEAD:work/inspect-garden-dryrun.mjs` 做单文件副本 + 把测试文件 import 指过去跑。
2. **验收集口径建议改为 220 条全量**，而不是 `runGardenCycle` filter 的 138 条。

## 验收集口径：从「138 条 filter 子集」改为「220 条全量」

### 一条命令跑全量（59 个文件的全部 220 条用例）

```powershell
# 全量（220 条，约 2 分钟，3 路并发更快；串行单跑每个文件都要重新加载被測源码，反而慢）
bin\node\node.exe --test work/inspect-garden-cycle.*.test.mjs
```

```powershell
# 只要「验收集」那 135–138 条（历史口径，用作对账，**不再当作唯一验收依据**）
bin\node\node.exe --test --test-name-pattern=runGardenCycle work/inspect-garden-cycle.*.test.mjs
```

### 为什么改口径

`--test-name-pattern=runGardenCycle` 只挑名字含该串的用例，**220 条里只覆盖 135 条（61%）**。
剩下 85 条从来没跑过 —— 2026-12-09 的死循环（`waitWithOnlineHeartTick` 零延迟空转）就藏在其中。
**任何「基线」都必须写明过滤条件；跨批次比较时，「filter 口径」与「全量口径」要分开记。**

### 两套口径的当前读数（2026-12-09 第 9 批前后一致）

| 口径 | 条数 | 通过 | 失败 |
| --- | ---: | ---: | ---: |
| `--test-name-pattern=runGardenCycle`（含 16 条文件级条目） | 154 | 136 | 18 |
| 同上，扣掉文件级条目 = **真用例** | **138** | **120** | **18** |
| **全量（59 个文件的全部用例，2026-12-09 第 9 批后实测）** | **225** | **198** | **27** |

> 全量口径 27 条红 = 验收集 18 条红 + 未覆盖集 9 条红，**两者互不重叠**，可以相加对上。
> 静态 `test()` 声明数是 **222**；Node 报 225 是因为个别用例内部还有子测试/动态断言路径。
> 数字会随「新增回归用例」变化，所以**跨批次只比较红名，不比较总数**。

### 第 9 批：土地种植线（土地/资产刷新 + 播种/浇水/催熟/收获）

| 模块 | 行数 | 顶层声明 | 内容 |
| --- | ---: | ---: | --- |
| `work/garden-land-refresh-line.mjs` | **271** | 10 | 土地刷新、种植前背包刷新、状态快照、资产同步、FML 土地状态、水滴数保底 |
| `work/garden-land-plant-line.mjs` | **904** | 25 | 播种（含立即补种）、浇水（分组/单块）、催熟加速、成熟收获、种植受阻说明、鲜花升级指纹 |

- dryrun：**13398 → 12300 行**（删 1128 行、加 30 行 import），之后补 `getNearMatureLandRows` 再导出 **12303 行**
- 逐字校验：**43/43 段**（按顶层声明切片，两侧去掉行首 `export ` 后比对）
- 类型门禁：**致命 0 / 基线 0**（本批第一次跑抓到 `mergeLandSync` 漏 import 两处，15 秒定位，已补）

**测试数字（前后完全一致）**：

| 检查 | 搬前 | 搬后 |
| --- | --- | --- |
| `runGardenCycle` 59 文件 | 154 / 136 / 18 | **154 / 136 / 18**（红名**新增 0、消失 0**） |
| 全量 225 条 | — | 225 / 198 / 27（27 = 验收集 18 + 未覆盖集 9） |
| `plant-fill-plan` / `time-authority-resource-actions` / `runtime-artifact-baseline` | — | 5/5、5/5、4/4 |

**这一批踩到的两个坑（都已修）**：

1. **spec 的 header/imports 必须传字符串**，传数组会被 `Array.prototype.toString()` 用逗号拼成一行（第一次生成的两个模块 `node --check` 直接失败，未写盘）。
2. **`mergeLandSync` 是 dryrun 里的局部别名**（`import { mergeGameSync as mergeLandSync }`），新模块必须自己起同样的别名，否则运行期 `ReferenceError`。类型门禁 15 秒抓到 11 处，比跑 138 个慢用例快一个数量级。
3. **`getNearMatureLandRows` 原本是 dryrun 的直接 `export function`**，搬走后 dryrun 的导出数从 50 掉到 49；
   `work/time-authority-resource-actions.test.mjs` 直接从 dryrun import 它 ⇒ 必须在 dryrun 里**补 import + 补再导出**。
   **教训：搬「直接 export 的函数」（不在 export 块里的）时要单独核对对外导出清单。**

### 9 条未覆盖红的定性（挑 3 条做对照实验，2026-12-09 第 9 批期间）

**方法**（可复核）：`git show <rev>:work/inspect-garden-dryrun.mjs` 取单文件副本到 `runtime/tmp/probe9/`，
把相对 import 重写成 `../../../work/*`，测试文件也同步改写后跑同一批断言。**只用只读手段，不建工作树、不建分支。**

| 用例 | HEAD（686caa7，13398 行） | 拆分提交 9dd71d5（14848 行） | 拆分前 372b5503（14849 行） | 结论 |
| --- | --- | --- | --- | --- |
| `per-order team checkpoints rethrow fatal errors before later resident-order actions` | 红（1/3） | 红（同名） | 红（同名） | **本来就红** |
| `experience regression lets an active team order settle atomically before blocking ordinary rewards` | 红（1/3） | 红（同名） | 红（同名） | **本来就红** |
| `waitWithOnlineHeartTick generates customer orders during wait when next generation time expires`（同文件 2 条） | 红（2/2） | 红（同名 2 条） | 红（同名 2 条） | **本来就红** |

**三个版本的失败信息完全一致**（逐字相同）：

- teamfatal：`Missing expected rejection: special session-expired`
  （和 2026-12-09 修掉的 team-runtime-session 那条**同一个签名** —— 夹具缺 `cTime`/`cdTime` 导致订单状态不完整、永远走不到 submitOrder）
- egatomic：`Expected values to be strictly deep-equal`，实际比预期多一条 `gs.usr.lazySync`（请求序列多了一次）
- hbcust：`Expected values to be strictly deep-equal`，请求序列从 `gs.usr.heartTick @ 0` 开始就不一致

**结论：这 3 条（共 4 个用例）在拆分开始之前就已经是红的，不是拆分引入，也不是搬迁引入。**
按规矩**只记录、不修改**。

### 第 10 批：顾客订单线（状态/纯函数层 + 刷新）

| 模块 | 行数 | 顶层声明 | 内容 |
| --- | ---: | ---: | --- |
| `work/customer-order-state.mjs` | **776** | 33 | 时间上下文、发布板队列快照、NPC 方案与校验、艺术权威/条目更新、生成状态、错误分类、本地增量步骤 |
| `work/customer-order-refresh.mjs` | **365** | 1 | `refreshCustomerOrders`（生成请求 → 调度器记账 → 本地道具增量合并） |

- dryrun：**12303 → 11245 行**（删 1083 行、加 23 行 import，另补 2 行再导出）
- 逐字校验：**34/34 段**
- 类型门禁：**致命 0 / 基线 0**；`system-package-plan` **7/7**

**测试数字（前后完全一致）**：

| 检查 | 搬前 | 搬后 |
| --- | --- | --- |
| `runGardenCycle` 59 文件 | 154 / 136 / 18 | **154 / 136 / 18**（红名**新增 0、消失 0**） |
| `customer-order-flower-currency-runtime` | — | 11/11 |
| `customer-order-t4` | — | 8/8 |
| `runtime-setting-resolvers`（直接从 dryrun import 再导出函数） | — | 7/7 |
| `runtime-artifact-baseline` | — | 4/4 |
| `customer-order-generation` | 2/4（2 条属 18 条已知红） | 2/4（同两条） |

#### 为什么 `autoSubmitCustomerOrders`（807 行）这批没搬（如实说明）

它引用 **4 处 `runHistory`**（`recordCustomerOrderCheck` / `recordCustomerOrderSubmission`），
而 `runHistory` 是 `const runHistory = createRunHistory(...)`（**模块级可变状态**，§18.12 硬规矩：一律留主文件）。
连带它还引用 `logOrderStatusParsed`（122 行，同样吃 `runHistory`）与 `refreshFlowerArtActivation`（花艺域）。

**结论**：`autoSubmitCustomerOrders` 要搬，必须先让 `runHistory` 改成显式传参（DI）—— 那属于行为改造，
另立任务 + 实机验证，本阶段不做。它连同 `logOrderStatusParsed` 留在主文件，记入「临时待拆清单」。

#### 本批踩到的两个坑（都已修）

1. **跨模块依赖要靠门禁抓**：`refreshCustomerOrders` 从同批的 `customer-order-state.mjs` 里用了 13 个名字
   （含 `getExistingCustomerNpcIdSet`），我的静态分析只算了「批次内 vs dryrun」，**没算「批内两个模块之间」** ⇒ 门禁报 3 处。
2. **`fs` / `mergeLandSync` 又各漏一次**：`readPath` 用 `fs.readFileSync`（新模块要自己 `import fs from "node:fs"`）；
   `refreshCustomerOrders` 用 `mergeLandSync`（dryrun 的局部别名 `import { mergeGameSync as mergeLandSync }`）。
   **门禁 3 处、15 秒定位，未进任何测试。**
3. **`getCustomerOrderFlowerCurrencyRewardReleaseSetting` 是 dryrun 的直接 export**，
   `inspect-garden-cycle.runtime-setting-resolvers.test.mjs` 直接从 dryrun import 它 ⇒ 必须补再导出（导出数保持 50）。
   **这是第 2 次踩「直接 export 函数」这个坑（第 9 批是 `getNearMatureLandRows`）**，
   已固化成检查项：**搬完后对 `export function X` 形式的名字逐个核对测试是否从 dryrun import**。

### 临时超标待拆清单（累积记录，等全部拆完统一收尾）

> `§18.13` 已把判据改为「一个文件住着几个功能域」，**行数不再是待办理由**。下表只保留「是否还有多个域混住」这一个判据。

| 模块/函数 | 当前行数 | 有几个功能域 | 下一步 |
| --- | ---: | --- | --- |
| `work/level-up-share-reward.mjs` | 533 | **1 个**（升级分享奖励） | 按 §18.13 **不再拆** |
| `work/garden-team-order-runtime.mjs`（第 11 批新出） | 952 | **1 个**（团队订单运行时：会话工厂 + 上下文 + 检查点） | 按 §18.13 **不再拆** |
| `autoReceiveWaterwheelBuckets`（仍在 dryrun） | 603 | **1 个**（收水车桶） | 仍被两处挡住：`claimVideoShareWithThrottle`（吃 `VIDEO_SHARE_CLAIM_CACHE`）与 `isWaterwheelVideoRewardEnabledForCycle`。**第 12 批实测：这两个不搬走它就搬不动**，等 DI 化或第 13 批后再整体搬 |
| `autoSubmitCustomerOrders`（仍在 dryrun） | 807 | **1 个**（顾客订单提交） | 被 `runHistory` 模块级状态挡住，需先 DI 化，本阶段不搬 |
| `autoSubmitSpecialOrders`（仍在 dryrun） | 342 | **1 个**（特殊订单提交） | 吃 `videoOrderFailureUntil` + `isVideoActionCoolingDown` + `logOrderStatusParsed`，同上 |
| `autoSubmitOrdinaryResidentOrders`（仍在 dryrun） | 227 | **1 个**（居民订单提交） | 吃 `logOrderStatusParsed`（→ `runHistory`）+ `handleTeamOrderCheckpoint`，同上 |
| `logOrderStatusParsed`（仍在 dryrun） | 122 | **1 个**（订单状态解析日志） | 吃 `runHistory`，本阶段不搬；**它是订单线 3 个提交函数的共同阻塞点** |
| `writeStatusDocuments` + `printSummary`（仍在 dryrun） | 1637 + 139 | **1 个**（状态文档写出） | 吃 `statusDocumentContextCache` 等模块级状态，属第 13 批；纯格式化子函数（`landStatusText`/`getNextMatureTime`/`decorateDoubleGoldStatus` 等 8 个，约 70 行）**可以搬** |
| `work/inspect-garden-dryrun.mjs` | **8979** | **仍有多个域**（周期编排 + 状态宿主 + 22 个状态绑定函数） | **纯搬迁已到此为止**（详见本文末尾「纯搬迁到此为止」一节）；再瘦身只能走 `docs/specs/2026-12-09-dryrun-state-di/spec.md`（DI 化，Draft 待确认） |

### 第 11 批：订单线（特殊订单刷新 / 宫廷订单+主线任务 / 团队订单运行时 / 轮回剧情）

| 模块 | 行数 | 顶层声明 | 内容 |
| --- | ---: | ---: | --- |
| `work/garden-special-order-refresh.mjs` | **141** | 7 | 订单花进入、自然日跨天补刷、特殊订单库存真值刷新 |
| `work/garden-palace-order-line.mjs` | **264** | 4 | 刷新宫廷订单、标记完成、自动提交宫廷订单、自动提交主线任务 |
| `work/garden-team-order-runtime.mjs` | **952** | 3 | `createTeamOrderSessionRuntime`（797）+ `handleTeamOrderCheckpoint`（77）+ `buildTeamOrderRunnerContext`（12） |
| `work/garden-cyclic-story-line.mjs` | **364** | 5 | 轮回便签批号守卫、便签状态刷新、花艺激活、轮回剧情状态、自动提交轮回剧情订单 |

- dryrun：**11245 → 9684 行**（删 1582 行、加 21 行 import）；第 12 批继续降到 **9296 行**
- 逐字校验：**19/19 段**（按顶层声明切片，两侧剥掉行首 `export ` 后逐字节比对）
- 类型门禁：**致命 0 / 基线 0**
- `merge-pkg.mjs`：closure additions **4**、package.json added **4**
- dryrun 对外导出仍是 **50 个**（`refreshSpecialOrders` / `createTeamOrderSessionRuntime` / `buildTeamOrderRunnerContext` 三个原名仍在 export 块里，靠 import 后自动满足，未改 export 块）

**测试数字（前后完全一致）**：

| 检查 | 搬前 | 搬后 |
| --- | --- | --- |
| `runGardenCycle` 59 文件（含 16 条文件级条目） | 154 / 136 / 18 | **154 / 136 / 18**（18 条红名**新增 0、消失 0、顺序完全一致**） |
| 全量 225 条 | 225 / 198 / 27 | **225 / 198 / 27**（27 条红名**新增 0、消失 0、顺序完全一致**） |
| 领域测试 21 个文件 | — | **116 / 104 / 12**（12 条红**全部落在已定性红集内**，逐条核对通过） |
| `system-package-plan` / `runtime-artifact-baseline` / `automation-game-contract` | — | **7/7、4/4、6/6 = 17/17** |

**这批没搬成 / 主动没搬的（如实说明）**：

1. **`autoSubmitSpecialOrders`（342 行）搬不动**：吃 `videoOrderFailureUntil`（`Map`）、`isVideoActionCoolingDown`、
   `videoOrderCooldownKey`、`VIDEO_ORDER_FAILURE_COOLDOWN_MS`、`logOrderStatusParsed`。
   前四个是**模块级可变状态的持有者**（第 18.12 条），按硬规矩只能留主文件。
2. **`autoSubmitOrdinaryResidentOrders`（227 行）搬不动**：吃 `logOrderStatusParsed`（→ `runHistory`）、
   `getOrdinaryResidentOrderGateReason`、`getOrdinaryResidentPreflightActions`、`handleTeamOrderCheckpoint`。
3. **`logOrderStatusParsed`（122 行）是订单线 3 个提交函数的共同阻塞点**：它吃 `runHistory` + `compactFlowerOrderStatus`。
   `runHistory` 是 `const runHistory = createRunHistory(...)`（模块级可变状态）⇒ 同样只能留主文件。
   **三个函数一起记入「临时超标待拆清单」**，等 DI 化单独任务。
4. **`handleTeamOrderCheckpoint` 差点搬不了**：它调用 `createTeamOrderSessionRuntime` 与 `buildTeamOrderRunnerContext`。
   如果只搬它一个，就会变成「新模块 → import dryrun」的**反向依赖（循环）**。
   **本批把三个一起搬进 `garden-team-order-runtime.mjs`，循环依赖消失** —— 这也是唯一可行的解法。

#### 本批踩到的方法论问题（已解决，写下来防复发）

**问题：静态「自由变量分析」会漏判模块级可变状态。**

我写的分析器只把 `let` / `var` 当成状态，对下面这些形态**一律漏判**（第 12 批复核时才发现）：

| 形态 | 例子 | 漏判原因 |
| --- | --- | --- |
| `const X = new Map()` | `mailFailureCooldown`、`dailyTaskFailureUntil`、`benefitBoxFailureUntil`、`orderMilestoneFailureUntil` | 字面量是 `const` |
| `const X = { value: false }` | `VIDEO_ORDER_PATH_B_WARNED`、`FREE_GIFTBAG_ENTER_KEYS_LOGGED` | 字面量是 `const`（字段会变） |
| `const X = createYyyTracker()` | `SIGN_CLAIM_TRACKER`、`LEVEL_REWARD_CLAIM_TRACKER`、`TASK_EXTRA_CLAIM_TRACKER`、`COLLECTION_CLAIM_TRACKER` | 字面量是 `const` |

**修法（第 12 批起采用）**：判定公式改成
「`let` / `var` **或** `new Map()` **或** `new Set()` **或** `{ value: ... }` **或** `= createXxx(...)` **或** 体内写 `value = true|false`」
一律视为状态。
**第 12 批复核：旧判据给出的「可搬 22 个」里，有 5 个其实是状态宿主**
（`VIDEO_ORDER_PATH_B_WARNED`、`FREE_GIFTBAG_ENTER_KEYS_LOGGED`、`dailyTaskFailureUntil`、`LEVEL_REWARD_CLAIM_TRACKER`，以及函数内部的 `new Set()` 判据）。
**教训：状态判定不能只认关键字，要认「持有可变数据的表达式形态」。**

### 第 12 批：领取线（免费水滴 / 分享奖励）

| 模块 | 行数 | 顶层声明 | 内容 |
| --- | ---: | ---: | --- |
| `work/garden-free-water-receive-line.mjs` | **305** | 1 | `autoReceiveFreeWaterDrops`（275 行正文 + 文件头/import） |
| `work/garden-share-reward-line.mjs` | **143** | 3 | 旧 env shareId 兜底清单、首次制作花艺品分享奖励、升级弹窗分享奖励 |

- dryrun：**9684 → 9296 行**（删 396 行、加 8 行 import）
- 逐字校验：**4/4 段**；当前 dryrun 里这 4 个名字的顶层声明**已全部不存在**（反向校验通过）
- 类型门禁：**致命 0 / 基线 0**
- `merge-pkg.mjs`：closure additions **2**、package.json added **2**
- dryrun 对外导出仍是 **50 个**；export 块具名条目 **46 个**

**测试数字（前后完全一致）**：

| 检查 | 搬前 | 搬后 |
| --- | --- | --- |
| `runGardenCycle` 59 文件 | 154 / 136 / 18 | **154 / 136 / 18**（18 条红名**新增 0、消失 0、顺序完全一致**） |
| 全量 225 条 | 225 / 198 / 27 | **225 / 198 / 27**（27 条红名**新增 0、消失 0、顺序完全一致**） |
| 领域测试（水滴/分享/视频/水车，实存 12 个文件） | — | **99 / 98 / 1**（1 条 = `waitWithOnlineHeartTick records status refresh errors...`，属已定性红集） |

#### 关于「领取线」只搬出 2 个模块（**这是本批最重要的结论**）

终局路线原本把「签到 / 宝箱 / 邮件 / 里程碑 / 福利袋 / 视频分享」全列进第 12 批，
**实测：这些一个都搬不动**，因为每一个都直接持有模块级可变状态（第 18.12 条硬规矩：一律留主文件）。

| 声明 | 行数 | 状态阻塞物 |
| --- | ---: | --- |
| `autoHandleDailyTasks` | 162 | `dailyTaskEnterAttemptAtMs`（`let`）+ `dailyTaskFailureUntil`（`Map`） |
| `claimFreeGiftbagsOnce` | 136 | `FREE_GIFTBAG_CACHE`（`Map`）+ `FREE_GIFTBAG_ENTER_KEYS_LOGGED`（可变标志对象） |
| `autoReceiveOrderMilestones` | 133 | `orderMilestoneFailureUntil`（`Map`） |
| `autoClaimMails` | 128 | `mailFailureCooldown`（`createMailFailureCooldown(...)` 单例） |
| `autoReceiveBenefitBox` | 96 | `benefitBoxFailureUntil`（`Map`） |
| `claimConfiguredVideoShares` | 85 | `claimVideoShareWithThrottle`（→ `VIDEO_SHARE_CLAIM_CACHE`）+ `getLegacyShareIdTargets` |
| `claimDailySignOnce` | 38 | `SIGN_CLAIM_TRACKER`（`createSignClaimTracker()`） |
| `claimLevelRewardsOnce` | 28 | `LEVEL_REWARD_CLAIM_TRACKER`（`createLevelRewardClaimTracker()`） |
| `claimTaskExtraRewardsOnce` | 26 | `TASK_EXTRA_CLAIM_TRACKER`（`createTaskExtraClaimTracker()`） |
| `claimCollectionTiersOnce` | 22 | `COLLECTION_CLAIM_TRACKER`（`createCollectionClaimTracker()`） |

**结论：领取线剩下的 854 行，必须等「模块级状态 DI 化」这个单独任务做完才能搬。**
本轮按规矩**只记录、不硬搬**，全部留在主文件并记入「临时超标待拆清单」。

#### 为什么本批换了执行器（`batch12-run.mjs`，支持「整段范围搬运」）

原来 `batch-run.mjs` 是按**单个声明**切片搬运。第 12 批的两段源码里，
`getLegacyShareIdTargets` 与 `maybeFlowerArtFirstShareRewardAction` 之间夹着 **32 行 JSDoc**（两段，
分别是「升级弹窗分享」和「花艺品首分享」的证据说明）；
按单声明切片会把这两段 JSDoc **留在 dryrun 里变成孤儿注释**。

**改法**：新执行器接受 `moves: [{ startDecl, endDecl, exportDecls }]`，块 = 首声明（含其紧贴上方注释）→ 末声明末尾，
**逐字节原样搬运**，只给 `exportDecls` 里列的顶层声明加 `export ` 前缀。
锚点唯一性检查仍然在（整段原文必须在文件里恰好出现一次）。

**顺带发现的原文件问题（只记录、未改）**：dryrun 里「升级弹窗分享」那段 JSDoc 排在
「首次制作花艺品分享」的 JSDoc **上方**（函数顺序是花艺品在前、升级弹窗在后），
是早前多次编辑留下的错位。**本批按原字节整段搬运、未调整顺序**，避免顺手改注释文本；
新模块头部已加一行 `i` 标记说明此事。若以后要理顺，属独立的小清理任务。

### 第 11–12 批累计结果

| 检查 | 结果 |
| --- | --- |
| dryrun 行数 | **11245 → 9296**（净减 **1949** 行，约 −17%） |
| 新模块 | 6 个（special-order-refresh 141 / palace-order-line 264 / team-order-runtime 952 / cyclic-story-line 364 / free-water-receive-line 305 / share-reward-line 143） |
| 类型门禁 | 致命 **0** / 基线 **0** |
| 逐字校验 | **23/23 段**（19 + 4） |
| `runGardenCycle` 59 文件 | **154 / 136 / 18**（两批各自独立验证，红名零变化） |
| 全量 225 条 | **225 / 198 / 27**（同上） |
| 循环依赖 | 无（新模块全部只依赖既有单职责模块，无人反向 import dryrun） |

### 第 13 批：状态文档纯格式化线

| 模块 | 行数 | 顶层声明 | 内容 |
| --- | ---: | ---: | --- |
| `work/status-document-format.mjs` | **218** | 22 | 花架行装饰与两个排序、状态模式/页面生命周期、读状态文档、上下文克隆与投影、缓存键；下次成熟时间与秒数、双倍金币装饰、土地状态文案；订单/顾客需求文案、自动提交文案、完成数与空值格式化、历史顾客单文案；两条顾客订单规则文案常量 |

- dryrun：**9296 → 9125 行**（删 194 行、加 23 行 import）
- 逐字校验：**22/22 段**；dryrun 里这 22 个名字的顶层声明**已全部不存在**（反向校验通过）
- 类型门禁：**致命 0 / 基线 0**；`merge-pkg.mjs` closure +1 / package.json +1
- dryrun 对外导出仍 **50 个**

**测试数字（前后完全一致）**：

| 检查 | 搬前 | 搬后 |
| --- | --- | --- |
| `runGardenCycle` 59 文件 | 154 / 136 / 18 | **154 / 136 / 18**（新增 0、消失 0、顺序一致） |
| 全量 225 条 | 225 / 198 / 27 | **225 / 198 / 27**（同上） |
| 领域测试 8 个文件 | — | **53 / 51 / 2**（2 条均属已定性红集） |

**本批的取舍（为什么没有把状态文档缓存也搬走）**：
`readStatusDocumentContext` / `rememberStatusDocumentContext` / `clearStatusDocumentContextCache` 三个函数都直接读写
`statusDocumentContextCache`（模块级可变状态），`readLastActionWaterDropFlow` 又依赖 `readStatusDocumentContext`，
所以这 **4 个函数（40 行）留在主文件**，与状态宿主同处；搬走的 22 个都是纯函数/纯常量。

### 第 14 批：游戏连接会话线

| 模块 | 行数 | 顶层声明 | 内容 |
| --- | ---: | ---: | --- |
| `work/game-ws-session-line.mjs` | **180** | 3 | `openGameWsSession`（连接 + `gs.index.login` + 首次同步包合并）、`reopenGameWsSessionWithRetry`（断线重连 + 退避 + 重连后土地刷新）、`debugLandRaw`（`DEBUG_SYNC` 时打印原始同步包） |

- dryrun：**9125 → 8979 行**（删 151 行、加 5 行 import）
- 逐字校验：**3/3 段**；反向校验无残留
- 类型门禁：**致命 0 / 基线 0**；`merge-pkg.mjs` closure +1 / package.json +1
- dryrun 对外导出仍 **50 个**（`openGameWsSession` / `reopenGameWsSessionWithRetry` 原名在 export 块里，靠 import 后自动满足）
- 依赖全部落在既有模块（`automation-errors` / `automation-session-ws` / `experience-settlement` / `game-protocol-codec` / `garden-land-refresh-line` / `garden-waterdrop-authority`），**无循环依赖**

**测试数字（前后完全一致）**：

| 检查 | 搬前 | 搬后 |
| --- | --- | --- |
| `runGardenCycle` 59 文件 | 154 / 136 / 18 | **154 / 136 / 18**（新增 0、消失 0、顺序一致） |
| 全量 225 条 | 225 / 198 / 27 | **225 / 198 / 27**（同上） |
| 领域测试 5 个文件（含打包/契约/基线） | — | **31 / 30 / 1**（1 条属已定性红集） |

**这批是「白捡」的**：本来以为连接线被 `mainInternal`（649 行，吃模块级状态）卡住，
实测 `mainInternal` 只卡住 **`main`（8 行）** 与 `writeExperienceGuardStopStatus`（11 行）这两个薄壳，
`openGameWsSession` / `reopenGameWsSessionWithRetry` / `debugLandRaw` 的依赖**全部是 import**（除 `debugLandRaw` 自身）。
所以把 `debugLandRaw` 一起搬、三个进同一个文件，循环风险为零。

### 纯搬迁到此为止（**结论**，2026-12-09 第 14 批后实测）

dryrun 现在 **8979 行 / 87 个顶层声明**。按「是否引用模块级可变状态」把剩余声明分成三类（脚本可复核）：

| 类别 | 个数 | 行数 | 说明 |
| --- | ---: | ---: | --- |
| A. 完全自足（不引用状态、也不引用同文件其它声明） | **9** | **180** | 全是 4–74 行的小helper，见下表 |
| B. 只引用同文件其它**非状态**声明 | 11 | — | 但它们引用的目标（`writeStatusDocuments` / `mainInternal` / `logOrderStatusParsed` 等）本身在 C 类 ⇒ **实际也搬不动** |
| C. 直接引用模块级可变状态 | **25** | — | 按第 18.12 条硬规矩一律留主文件 |

A 类明细：

| 声明 | 行数 | 它属于哪个域 | 为什么不再单独搬 |
| --- | ---: | --- | --- |
| `logPlantSelectionParsed` | 74 | 种植选择日志 | 消费者是 `runGardenCycle`（C 类），单搬只是把 74 行换个地方 + 加 import，不构成域分离 |
| `getOrdinaryResidentPreflightActions` | 29 | 居民订单前置动作 | 消费者 `autoSubmitOrdinaryResidentOrders`（C 类）；**且它是 dryrun 对外导出名**，单搬会产生半域文件 |
| `compactFlowerOrderStatus` | 26 | 订单状态压缩（日志用） | 消费者 `logOrderStatusParsed`（C 类） |
| `applyOrderMilestoneLocalClaims` | 19 | 里程碑本地标记 | 消费者 `autoReceiveOrderMilestones`（C 类） |
| `isWaterwheelVideoRewardEnabledForCycle` | 17 | 水车视频桶开关 | 消费者 `autoReceiveWaterwheelBuckets`（C 类） |
| `getOrdinaryResidentOrderGateReason` | 9 | 居民订单门槛原因 | 同 `getOrdinaryResidentPreflightActions` |
| `videoOrderCooldownKey` | 4 | 视频订单冷却键 | 消费者 `autoSubmitSpecialOrders`（C 类） |
| `STATUS_DOCUMENT_CONTEXT_CACHE_TTL_MS` | 1 | 状态文档缓存 TTL | 只被留在主文件的缓存函数用 |
| `VIDEO_ORDER_FAILURE_COOLDOWN_MS` | 1 | 视频订单冷却毫秒 | 只被 C 类的 `autoSubmitSpecialOrders` 用 |

**判定：纯搬迁到此为止。** 上面 9 个加起来 180 行，**逐个搬都只是「把 4–74 行挪个地方再 import 回来」**，
按第 18.13 条「改 A 时会不会被迫翻过 B」的判据，搬它们不产生任何编辑隔离收益，
反而会把「订单/水车/里程碑」三个域各切成两半（一半在新模块、一半在 dryrun），
**增加以后 DI 化时的查找成本**。要真正再瘦身，只能走「模块级状态 DI 化」这条路。

### 第 11–14 批累计结果

| 检查 | 结果 |
| --- | --- |
| dryrun 行数 | **11245 → 8979**（净减 **2266** 行，−20.2%） |
| 新模块 | 8 个（special-order-refresh 141 / palace-order-line 264 / team-order-runtime 952 / cyclic-story-line 364 / free-water-receive-line 305 / share-reward-line 143 / status-document-format 218 / game-ws-session-line 180） |
| 类型门禁 | 致命 **0** / 基线 **0**（每批各跑一次，收尾又跑一次） |
| 逐字校验 | **48/48 段**（19 + 4 + 22 + 3） |
| `runGardenCycle` 59 文件 | **154 / 136 / 18**（四批各自独立验证，红名零变化、顺序一致） |
| 全量 225 条 | **225 / 198 / 27**（同上） |
| 循环依赖 | 无 |
| dryrun 对外导出 | 仍 **50 个** |

### 第 15–16 批（DI 化）：从「纯搬迁」转成「先 DI 再搬」

上一节结论「纯搬迁到此为止」之后，瘦身的唯一出路是**模块级状态依赖注入化**。
方案与验收单独记在 `docs/specs/2026-12-09-dryrun-state-di/`（spec / progress / acceptance / notes），
本节只记与 dryrun 行数、导出数相关的读数，保持这本账连续。

| 批次 | 内容 | dryrun 行数 | 新增模块 |
| --- | --- | --- | --- |
| 第 15 批（DI-1） | 福利宝箱失败冷却表 + `autoReceiveBenefitBox`(96) | 8979 → **8893**（−86） | `automation-state.mjs` 30 / `benefit-box-line.mjs` 113 |
| 第 16 批（DI-2 第一次写盘） | 居民订单里程碑档位冷却表 + `autoReceiveOrderMilestones`(134) + 纯函数 `applyOrderMilestoneLocalClaims`(19) | 8893 → **8737**（−156） | `order-milestone-line.mjs` 176 |
| 第 16 批（DI-2 第二次写盘） | 每日任务进入重试时间戳 + 失败冷却表 + `autoHandleDailyTasks`(161) | 8737 → **8569**（−168） | `daily-task-line.mjs` 188 |

累计：dryrun **11245 → 8569**（净减 **2676** 行，−23.8%）；对外导出仍 **50 个**；无循环依赖。

两批的共同点（也是后续 DI-3 到 DI-6 的做法）：

1. 状态实例仍在 dryrun 模块求值期创建一次（`const automationState = createAutomationState();`），
   工厂模块**只导出工厂、不建实例** —— 否则「主文件被 `?cache-bust` 成多份」时多份 dryrun 会共享同一份冷却表，复现 §18.12 的「单跑绿、整组红」。
2. 用到状态的函数多收一个 `state` 参数，**不给默认值** —— 漏传当场 `TypeError`，绝不静默新建一份。
3. 函数体逐字不变，只改「怎么拿到状态」：只调 Map 方法的可以解构（差异 1 行）；
   会被**整体赋值**的字段（如 `dailyTaskEnterAttemptAtMs`）保留 `state.x` 全路径（差异 4 行）。

**上一节那三类清单（A 9 个 / B 11 个 / C 25 个）中，`applyOrderMilestoneLocalClaims` 已随 DI-2 搬出**；
C 类里被状态绑住的函数会按 spec 的 DI-3 到 DI-6 逐批解锁，每批都要重跑本节那套读数。

### 第 17–19 批（DI 化续）：六个小状态一次搬完

承接第 15–16 批。本批分三次写盘，每批各自跑完验收再动下一批。细则见
`docs/specs/2026-12-09-dryrun-state-di/progress.md` 的 DI-3 一节，这里只记与 dryrun 行数/导出数相关的读数。

| 批次 | 内容 | dryrun 行数 | 新增模块（行数） |
| --- | --- | --- | --- |
| 第 17 批（DI-3a） | 邮件附件领取线：`mailFailureCooldown` + `autoClaimMails`(125) | 8569 → **8430**（−139） | `mail-line.mjs` 161 |
| 第 18 批（DI-3b） | 签到线 + 视频订单 path B：2 个状态 + 2 个薄壳(37 + 9) | 8430 → **8351**（−79） | `sign-line.mjs` 69 / `video-order-line.mjs` 34 |
| 第 19 批（DI-3c） | 等级奖励 + 周活跃/成长宝箱 + 花艺达档：3 个状态 + 3 个薄壳(21 + 25 + 21) | 8351 → **8231**（−120） | `level-reward-line.mjs` 44 / `task-extra-line.mjs` 50 / `collection-line.mjs` 44 |

累计：dryrun **11245 → 8231**（净减 **3014** 行，−26.8%）；`automation-state.mjs` 30 → 55 行（10 个状态字段）；
对外导出仍 **50 个**；无循环依赖。

#### 本批顺带清掉的死代码

搬迁后有 5 个 `mail-state` 导入名、3 个 `*-state.mjs` 导入块（连 9 行说明注释）、3 个 reader 名字
在主文件里再无使用处，一并删除。**仍留着两处改动前就存在的无用导入**
（`DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND`、`resolveSignEntryGate`），已记入 `notes.md` §7，归到阶段二清理欠账。

#### 剩下什么

dryrun 剩余 **10 个状态、约 5500 行**仍是「周期编排 + 状态宿主」之外的硬骨头
（`mainInternal` 一条线就 649 行）。DI-4 起进入大块头批次，建议单独一批、单独验收。

### 第 20 批（DI-4a）：运行历史 + 订单状态解析 + 普通居民订单线

DI-4 按依赖拆三批，本批是 4a。细则见 `docs/specs/2026-12-09-dryrun-state-di/progress.md` 的 DI-4a 一节。

| 项 | 读数 |
| --- | --- |
| dryrun | **8231 → 7820 行**（净减 **411**） |
| 新模块 | `order-status-log.mjs` 178 / `ordinary-resident-order-line.mjs` 300 |
| 状态宿主 | `automation-state.mjs` 55 → 58 行（11 个字段） |
| 新测试 | `dryrun-callsite-arity.test.mjs` 140 / `run-history-state.test.mjs` 127 |
| 对外导出 | 仍 50 个 |
| 循环依赖 | 无（两个新模块只依赖既有单职责模块 + 彼此单向：普通居民订单线 → 订单状态解析线） |

累计：dryrun **11245 → 7820**（净减 **3425** 行，−30.5%）。

DI-4b 已于同日完成，见下方第 21 批。


### 第 21 批（DI-4b）：特价 / 视频订单提交线

细则见 `docs/specs/2026-12-09-dryrun-state-di/progress.md` 的 DI-4b 一节。

| 项 | 读数 |
| --- | --- |
| dryrun | **7820 → 7460 行**（净减 **360**） |
| 新模块 | `special-order-submit-line.mjs` 398 |
| 状态宿主 | `automation-state.mjs` 58 → 60 行（12 个字段） |
| 新测试 | `video-order-failure-cooldown.test.mjs` 64 行 / 5 条 |
| 对外导出 | 仍 50 个 |
| 循环依赖 | 无（新模块只依赖 11 个既有底层模块） |

累计：dryrun **11245 → 7460**（净减 **3785** 行，−33.7%）。

**下一批（DI-4c）**：`autoSubmitCustomerOrders`（约 806 行）整块搬出，目标主文件约 6665 行。
它依赖本批的 `autoSubmitSpecialOrders`（已出去），顺序不能反。

### 第 22 批（DI-4c）：顾客订单线

细则见 `docs/specs/2026-12-09-dryrun-state-di/progress.md` 的 DI-4c 一节。

| 项 | 读数 |
| --- | --- |
| dryrun | **7460 → 6641 行**（净减 **819**） |
| 新模块 | `customer-order-line.mjs` **875**（单函数 806 行整块搬出，本系列最大一块） |
| 状态宿主 | 未改动（`runHistory` 在 DI-4a 已进 `automation-state.mjs`，仍 60 行） |
| 新测试 | 无新增文件；`dryrun-callsite-arity.test.mjs` 140 → **148**（加一条「间接调用点」断言） |
| 对外导出 | 仍 50 个 |
| 循环依赖 | 无（新模块只依赖 16 个既有模块） |

累计：dryrun **11245 → 6641**（净减 **4604** 行，**−40.9%**）。

**DI-4 三批（4a / 4b / 4c）全部完成。** 下一步按 spec §5 进 **DI-5**（见 `docs/specs/2026-12-09-dryrun-state-di/spec.md` §5 的分批表）。

### 第 23 批（DI-5）：三个跨轮缓存 + 水车收桶线

细则见 `docs/specs/2026-12-09-dryrun-state-di/progress.md` 的 DI-5 一节。

| 项 | 读数 |
| --- | --- |
| dryrun | **6641 → 5713 行**（净减 **928**） |
| 新模块 | `video-share-line.mjs` 172 / `free-giftbag-line.mjs` 168 / `waterwheel-bucket-line.mjs` 655 |
| 状态宿主 | `automation-state.mjs` 60 → 66 行（14 个字段） |
| 新测试 | `video-share-claim-cache.test.mjs` 106 行 / 5 条（A/A+ 共用缓存 + 反证） |
| 对外导出 | 仍 50 个 |
| 循环依赖 | 无（waterwheel-bucket-line → video-share-line 单向） |

累计：dryrun **11245 → 5713**（净减 **5532** 行，**−49.2%**）。

**下一批（DI-6）**：`statusDocumentContextCache` 等 5 个状态 + `writeStatusDocuments`(1637) 等 7 个函数，约 2000 行，
是 DI 系列最后一批，搬完主文件约 **3700 行**、只剩「周期编排 + 状态宿主」。


## 第 24 批：DI-6（2026-12-10，DI 系列收尾）

| 项 | 内容 |
| --- | --- |
| 目标 | 搬走 DI 系列最后 5 个状态，并把主文件里最大的 §18 单函数 `writeStatusDocuments`（1629 行）搬出去 |
| 新模块 | `work/status-document-store.mjs`（1833 行）、`work/heartbeat-line.mjs`（225 行）、`work/print-summary-line.mjs`（172 行） |
| 新测试 | `work/status-document-state.test.mjs`（161 行 / 5 条） |
| 状态宿主 | `work/automation-state.mjs` 66 → **76** 行（新增 5 个字段，合计 19 个） |
| 主文件 | 5713 → **3643** 行（净减 2070） |
| 累计 | 11245 → 3643（**−67.6%**） |
| 搬出的函数 | 累计 **29 个、约 5253 行** |
| 状态清单 | **20 / 20** 全部完成 |

### 本批最有价值的验收：状态文档逐字节比对

状态文档是本项目唯一把内部状态渲染成用户可见文件（HTML / MD / JSON）的出口，
而且是「读上一轮、写本轮」+ 大量条件渲染 —— 跑测试绿了完全可能少渲染一批行。
所以本批做了**搬前（HEAD 版主文件）与搬后的逐字节比对**：四场景 × 两步 × 三份产物**全部一致**。
做法见 `docs/specs/2026-12-09-dryrun-state-di/notes.md` §24。

### 三条硬规矩（已在 AGENTS 附件 §18.21 固化）

1. **模板字符串里的 `${}` 是代码**，源码扫描器不能整段抹掉 —— 本批因此漏了 9 个 import，被类型门禁抓住；
2. **搬「输出物」类代码必须做搬前搬后逐字节比对**，不能只看测试绿；
3. **局部变量与 `state` 形参同名会语法错**，改名要连 `...spread` 一起查（负向后顾会漏掉点号前缀）。

### 阶段一收尾结论

主文件剩下的是「**周期编排**（`runGardenCycle` 约 1300 行）+ **状态宿主与接线**（import 块 / 导出表 / `mainInternal` / `main`）」。
**改任一业务功能不需要打开主文件** —— 阶段一的目标达成。

剩下的「周期编排」要不要也搬成独立模块，属阶段二的判断（`runGardenCycle` 本身就是「一个功能域：一轮周期的编排」），
按 §18.13 的判据它不算「混了多个功能域」，可以留。

## 第 25 批：P2 补拆（2026-12-15，阶段一收尾后的补搬）

阶段一收尾后 lead 巡检发现主文件里还剩 4 项业务代码，追加要求补搬：

| 项 | 新模块 | 行数 | 逐字差异 |
| --- | --- | ---: | ---: |
| 循环笔记线（`autoHandleCyclicNote` + `runCyclicNoteTaskHandler`） | `work/cyclic-note-line.mjs` | 360 | 5 |
| 花艺升级线（`autoUpgradeFlowers`） | `work/flower-upgrade-line.mjs` | 93 | 2 |
| 选花日志（`logPlantSelectionParsed`） | `work/plant-selection-log.mjs` | 95 | 1 |
| 主入口三个一次性命令（orders-status / plant-one / plant-empty\|plant-all-empty） | `work/cli-command-line.mjs` | 185 | 2（另 131 行相同） |

- 主文件 **3643 → 3067 行**；`automation-state.mjs` 未改、未新增状态字段；导出仍 50 个。
- 三组读数与 DI-6 逐条一致（224/209/15、154/136/18、225/198/27）；类型门禁致命 0；反向对照 29/29。
- ④ 一次性命令用「逐行比对 + 静态清单 + 假 ws 冒烟 22/22」确认行为不变（没有既有测试，也未连真机）。
- 本批同时把 4 个新模块登记进 `package-green.mjs`（`merge-pkg.mjs` closure +4、package.json +4 条 `node --check`）。

详见 `docs/specs/2026-12-09-dryrun-state-di/progress.md` §18.22。


## 第 26 批：AUTO_ONLY 一次性入口线整体搬出（2026-12-26）

用户 2026-12-26 新判据（task-253 rev18）：「不追行数，拆不同功能域」；主文件当时 3785 行，仍一个文件容纳 24 个入口/功能域。
本批先搬其中最独立的一条域：**17 个 AUTO_ONLY 一次性入口循环**（Pearl / FlowerRack / BenefitBox / VipGift / DailyTask / SignClaim / PearlDailyFree / RoadGrow / RoadGrowScan / CollectionScan / SignScan / RoadGrowBox / RoadGrowBox60 / RoadGrowClaim / MonthFlowerScan / MonthFlowerBuy / FlowerUpgrade）。

| 项 | 读数 |
| --- | --- |
| 新模块 | `work/auto-only-entry-line.mjs` **609 行**（12 行头注释 + 50 行 import + 545 行搬出代码）；17 个 `export async function` |
| 主文件 | **3785 → 3287 行**（−498；`git diff --numstat` = +30 / −528） |
| 搬出区域 | 原 822–1366 行（545 行）；主文件保留 3 行说明注释 + 6 个同名薄壳（26 行）+ 21 行 import 块 |
| 11 个无状态入口 | 逐字节搬出，仅声明行加 `export `（行级 diff = 1 行/函数） |
| 6 个有状态入口 | 主文件保留原名 4 参薄壳、传同一个 `automationState`；新模块内实现函数尾参 `state`（字面名、无默认值），体内仅把 `automationState`→`state`（Pearl/Rack/Benefit/VipGift/DailyTask/PearlDailyFree 状态处数 2/2/1/2/1/1，行级 diff 3/3/2/3/2/2 行） |
| 行为不变 | 导出块、`mainInternal` 调用点与 `mainInternal` 之后全文逐字节未改；`export` 仍 **81 个**；`automationState` 仍只在主文件 `createAutomationState()` 创建一次 |
| 打包 | `merge-pkg.mjs` closure +1（WORK_FILES 605 → 606 行，`auto-only-entry-line.mjs` 位于第 24 行）；package.json 未改（helper 已加 check-all 守卫，不再追加 node --check） |
| 门禁 | `node --check` 2/2；typecheck 致命 0；`tools/check-all.mjs` 741 文件语法通过 + 致命 0（exit 0）；`git diff --check` exit 0 |
| 测试 | 同 36 文件：搬前 **370 / 370 / 0**、搬后 **370 / 370 / 0**；口径 = 13 个 auto-only + sign-claim-gate + vip-gift-auto-only + flower-upgrade-guard/state + month-flower-auto + vip-activation-bridge + flower-upgrade-and-order-milestone + dryrun-source-bundle + dryrun-callsite-arity + system-package-plan/check + 12 个直接 import 主文件的测试 |
| 反向对照 | 移走新模块 → 8 文件里 25 条红（全为 `ERR_MODULE_NOT_FOUND`，78 tests/53 pass）→ 复原 81/81 |
| arity | 自维护口径：尾参 `state` 函数 47 个全部形参=调用点实参；6 个新函数各 1 个调用点（薄壳传 5 实参）；`dryrun-callsite-arity.test.mjs` 通过 |
| `_missing2` | checked 1 new module；2 个名字命中均为**注释**：`automationState`（新模块头说明 L10–11）、`runGardenCycle`（搬来的 7 行注释）；代码层 0 个外部主文件依赖（去注释/字符串复扫 + typecheck 为准） |
| 导出/调用点 | 导出块逐字节不变；`mainInternal` 及之后全文逐字节不变；`flower-upgrade-guard` / `sign-claim-gate` / `auto-only-*` 的源码断言全部通过 |

### 未做/风险
- 未提交（由 lead 统一提交）；未实机、未碰 worker/env/网络/43722。
- `waitWithOnlineHeartTick` / `finalizeUserStopped` / 2 个收尾小函数 / `runGardenCycle` / `mainInternal` 仍直接吃状态宿主，本批未搬（下一批「收尾共享线」需先决定薄壳或 DI 方案）。
- `runtime/tmp/merge-pkg.mjs` 的 package.json 段已加 `tools/check-all.mjs` 守卫（未跟踪工具，不提交）。


## 第 27 批：等待/收尾共享线整体搬出（2026-12-26，task-253 rev22）

用户判据不变（不追行数，拆不同功能域）；主文件 3287 行里剩「等待/收尾共享线」4 个函数（原 428–841 行，414 行）。
lead 批准整体搬进 `work/cycle-wait-finish-line.mjs`；不搬 `runGardenCycle` / `mainInternal`。

| 项 | 读数 |
| --- | --- |
| 新模块 | `work/cycle-wait-finish-line.mjs` **466 行**（10 行头注释 + 1 空 + `node:path` 1 行 + 1 空 + 38 行 import + 1 空 + 414 行代码）；4 个 `export function` |
| 主文件 | **3287 → 2898 行**（−389；`git diff --numstat` = +14 / −403，git 把部分搬移识别为复用行） |
| 搬出区域 | 原 428–841 行（414 行：emitAutomationReady 24、writeExperienceGuardStopStatus 10、waitWithOnlineHeartTick 357、finalizeUserStopped 20，夹 3 空行）→ 主文件原地 17 行（2 行说明注释 + 4 个同名薄壳，夹 3 空行）+ 8 行 import（第 419–426 行） |
| 逐字差异 | 4 个实现函数尾参 `state`（字面名、无默认值）；体内仅 `automationState`→`state`：emit 3 行（签名+2）、writeExp 2 行（签名+1）、wait 7 行（签名+6）、finalize 3 行（签名+2），合计 **15 行**；其余逐行相同（逐函数行级校验） |
| 薄壳 | 主文件保留 4 个原名薄壳，签名与同步性不变：emit 同步 2 参、writeExp 同步 2 参（原样搬、不删死代码）、wait async 5 参、finalize async 3 参；都传同一个 `automationState`（仍只在主文件创建一次） |
| 行为不变 | `mainInternal` 至文件末尾（含调用点与 export 块）逐字节未改；4 个函数原引用次数不变；对外导出仍 **81 个** |
| 测试定位片段（唯一测试改动） | `work/account-command-gateway-lifecycle.test.mjs` 2 行：`readDeclaringModule("async function waitWithOnlineHeartTick(")` + 对应正则 → `...WithState(`（断言本身一字未改；否则会改去检查 3 行薄壳、断言变弱）。diff = +2/−2 |
| 打包 | `merge-pkg.mjs` closure **+2**：`cycle-wait-finish-line.mjs`（本批）+ `claim-terminal-ledger.mjs`（HEAD `913f639` 漏登记，属集成缺口）；WORK_FILES 606 → 608 行；package.json 未改；复跑 +0 |
| 门禁 | `node --check` 2/2；typecheck 致命 0；`tools/check-all.mjs` 语法 744 文件 + 致命 0（exit 0）；`git diff --check` exit 0 |
| 47 文件测试（搬前） | **427 / 420 / 7**：6 条 known-red（waitWithOnlineHeartTick 六条）+ 1 条 `buildPackagePlan closes over relative runtime imports`（HEAD 上 claim-terminal-ledger 漏登记导致） |
| 47 文件测试（仅搬代码、merge-pkg 前） | **427 / 420 / 7**，7 条红名与顺序逐条一致 |
| 47 文件测试（merge-pkg 后，最终） | **427 / 421 / 6**：唯一转绿的是 `buildPackagePlan`（补登缺失的 claim-terminal-ledger，不是放宽测试）；6 条 known-red 逐条一致 |
| 反向对照 | 移走新模块 → 8 文件 17 tests / 10 pass / 7 fail、18 行 ERR_MODULE_NOT_FOUND → 复原 53/53 |
| arity | 自维护口径：当前尾参 `state` 函数 **50** 个，全部形参=调用点实参、不匹配 0（第 26 批 47；HEAD `913f639` 给 `claimTaskExtraRewardsOnce` 加尾参 `options = {}` 使 `state` 不再是尾参 → −1；本批 +4 个 WithState → 47−1+4=50）；4 个新函数各 1 调用点：emit 3、writeExp 3、wait 6、finalize 4；`dryrun-callsite-arity.test.mjs` 通过 |
| `_missing2` | checked 1 new module；命中 6 个名字（automationState / emitAutomationReady / writeExperienceGuardStopStatus / waitWithOnlineHeartTick / finalizeUserStopped / createAutomationState）**全部只在头注释**；去注释/字符串后代码层 0 个主文件顶层名字引用；`check-imports` 假阳性说明同第 26 批 |

### 未做/风险
- 未提交（由 lead 统一提交）；未实机、未碰 worker/env/网络/43722。
- `writeExperienceGuardStopStatus` 全仓 0 调用（死代码）本批按 lead 决定原样搬、保留薄壳，未删。
- `waitWithOnlineHeartTick` 的 6 条 known-red 未修（本批只搬位置；搬前/搬后同名同序）。`claim-terminal-ledger.mjs` 补登是 HEAD 既有缺口，由 merge-pkg closure 顺带修掉。
- 主文件只剩：状态宿主/import/export + 10 个薄壳 + `runGardenCycle`（1596 行，周期编排）+ `main`（24 行）+ `mainInternal`（约 690 行，入口/接线 + AUTO_ONLY 路由分发）+ 4 个新薄壳。纯搬迁候选已尽；再往下需结构改造（mainInternal 路由分发抽函数、runGardenCycle 内部步骤化）或单独立项。


## 第 28 批：AUTO_ONLY 双阶段入口调度搬出（2026-12-26，task-253 rev36 已批准，lead复核并提交32a03b1）

- **批准边界（lead round34/rev36）**：只把 `mainInternal` 的 17 个同形 AUTO_ONLY 门块迁到新纯调度模块 `work/auto-only-route-dispatch-line.mjs`（有序门表 + `dispatchAutoOnlyGates(...) → boolean`），main 保留 17 个 resolver 原位/顺序，只留两次 dispatch 调用（命中 `return`）；状态宿主 `automationState` 不动，仍由主文件 6 个薄壳捕获；不搬 runner、不碰业务模块/默认值/接口。
- **早段 10 门（登录后、月花 bridge/首条 lazySync 前，原 2305–2404）**：sign-scan → collection-scan → roadgrow → roadgrow-scan → roadgrow-box → roadgrow-box60 → roadgrow-claim → month-flower-scan → month-flower-buy → flower-upgrade。
- **晚段 7 门（首条 lazySync/土地/经验布防/状态文档后、orders-status 与常规 while 前，原 2514–2590）**：flower-rack → benefit-box → daily-task → sign-claim → vip-gift → pearl → pearl-daily-free。
- **必须等价**：早/晚原位置与相对先后；首 enabled 才执行且只执行它；success/throw 都 `finally ws.close()` 一次、throw 原样上抛且不再试后续门；`options` 原样透传；调度层零可变状态、不碰 automationState、不改任何 runner；17 个 resolver 调用顺序及 `resolveFlowerRackOnlyStage(process.env)` 副作用不动。
- **可改范围**：`work/auto-only-route-dispatch-line.mjs`（新）、`work/inspect-garden-dryrun.mjs`、`work/system/package-green.mjs`（经 `runtime/tmp/merge-pkg.mjs` 登记）、1 个新 dispatch 单测、11 个原本读取 `if (xRoute.enabled)` 的源码定位测试；禁止靠删断言/降强度迁就搬移，必须改为等价或更强的「表阶段 + 表内顺序 + runner 对应」断言。
- **顺序**：先记录本节并固定搬前基线 → 写 dispatch 纯单测红测 → 改 main/新模块/源码断言 → 门禁与回归；不提交、不实机。
- **完成结果（2026-12-26）**：
  - 新模块 `work/auto-only-route-dispatch-line.mjs` **124 行**：导出 `AUTO_ONLY_EARLY_ROUTE_GATES`（10 门）/ `AUTO_ONLY_LATE_ROUTE_GATES`（7 门）/ `AUTO_ONLY_STATELESS_RUNNERS`（11 个无状态 runner，直接 import 自 auto-only-entry-line.mjs）/ `dispatchAutoOnlyGates`；原 17 块注释、route、runner 按原序逐项搬入并冻结；零可变状态，不接 state。
  - 主文件 **2898 → 2751 行**（−147；`git diff --numstat` = +29 / −176）：新增 import 7 行+2 注释；`mainInternal` 内 `autoOnlyStatefulRunners`（6 个原生薄壳引用，9 行）；原早 100 行/晚 76 行共 17 门替换为两次 `if (await dispatchAutoOnlyGates(...)) return;`（各带 2 行注释）；17 个 resolver 调用顺序与 `resolveFlowerRackOnlyStage` 原位不动；`export` 仍 **81** 个。
  - 11 个源码定位测试全部改为「表阶段 + 表内顺序/相邻 + runner 对应 + main 调用原位」的等价/更强断言（保留原负断言；无删断言）：flower-upgrade-guard、auto-only-benefit-box、collection-scan、month-flower、roadgrow-box、roadgrow-box60、roadgrow-claim、roadgrow-scan、roadgrow、sign-scan、sign-claim-gate；合计 +69 / −39。
  - 新测 `work/auto-only-route-dispatch-line.test.mjs` **143 行**、4 用例：精确早/晚 17 门顺序+runner 映射（stateless 引用逐个 === 实际 import，stateful 6 归属 late）、无 enabled→false 且不 close / 逐位置首 enabled 只执行它+透传 4 实参+close 恰一次、runner 抛错→close 一次且原错上抛不再试后续、mainInternal 恰 2 次 dispatch 且无旧 `if (xRoute.enabled) {` 门、位置 before lazySync/after lazySync-before orders-status。
  - `work/system/package-green.mjs` 608 → 609 行（+1）：merge-pkg closure 仅新增 `auto-only-route-dispatch-line.mjs`，复跑 +0；package.json 未改。
  - 红绿：固定 36 文件搬前 **372 / 372 / 0**（`_rgd-before.out.txt`）→ 新测先红（修正自写测试正则转义笔误后 `ERR_MODULE_NOT_FOUND`）→ 仅改 main+tests 后 36 文件 **371 / 372 / 1**（唯一红 `buildPackagePlan closes over relative runtime imports`，因新模块尚未登记 package-green）+ 新测 4/4 → `merge-pkg` 后 36 文件 **372 / 372 / 0**（`_rgd-after.out.txt`）+ 新测 **4 / 4 / 0**（`_rgd-new-green.out.txt`）。
  - 门禁：`node --check` 3 个改/新 JS exit 0；`tools/typecheck.mjs` exit 0 致命 0；`tools/check-all.mjs` exit 0（语法 746 文件，致命 0）；`git diff --check` exit 0；`_missing2`：checked 1 new module，4 个命中 `runGardenCycle/main/mainInternal/ensureMailList` **全部仅在搬来的注释中**（去注释/字符串后代码层 0 命中）；导出 81。
  - 未做：不提交、不实机/不碰账号、env、worker、网络；其它在途 WIP 未触碰。
  - lead独立复核：亲读新模块/主文件接线diff与11个测试增删，未见状态迁移或断言降强度；独立复跑固定36文件 **372/372/0**、新测 **4/4/0**、`typecheck` exit0、`check-all` exit0、`node --check` exit0、`git diff --check` exit0。`_missing2`命中4名仅在注释；未跑全目录大集成，不把其当已收尾。后续剩runGardenCycle内部结构/常规driver，须另证等价；本次仅拆入口调度域。

## 第 29 批：常规自动循环 driver 搬出（2026-12-26，task-253 rev42 已批准）

- **切口**：`mainInternal` 常规循环块原2449–2595共147行（ACTION auto-loop/loop/watch的调度器初始化、逐轮ensureMailList→runGardenCycle、两套catch、超时重连、等待/flush、finally关闭）整段搬到新模块 `work/regular-auto-loop-line.mjs`。奖励步骤表域经评估有13个结果容器/闭包捕获，需重写接口，不支持等价搬迁，本轮不拆。
- **模块边界**：`runRegularAutoLoopDriver(context, state)`，尾参字面state无默认，只将3处automationState改state；context显式传ws/gsToken/syncValue/options/gsInfo/gsLoginArg与主文件本地回调runGardenCycle/waitWithOnlineHeartTick/finalizeUserStopped。无模块级可变状态、不import主文件。原3处return改return true、末尾return false：命中后主文件立即return，不使用helper内重赋值的局部变量；其他ACTION继续原plant-one/plant-empty等路径。
- **逐行对拍**：搬前备份+sha+147行golden；lead独立读取新模块50–196行，仅按许可变换（3处state/3处return布尔）还原后与golden差异0行；主文件只剩import调整及原位调用替换。await顺序、syncValue/gsToken重赋值、两类catch不同语义、ws.replaceTransport、用户停止finalize、flush、delay100、finally ws.close原样保留。
- **改动规模**：新模块198行；主文件 **2751→2608（−143）**、导出仍81；`work/system/package-green.mjs` +1登记新模块（closure复跑+0、package.json未改）；3个定位测试（dispatch、benefit-box、sign-claim-gate）改读source bundle核对runGardenCycle在driver模块内且调用在late dispatch之后，原断言保留且新增，无删断言。
- **验证**：固定45文件搬前/后均 **425/425/0**；lead独立复跑同45文件 **425/425/0**；node --check新模块/主文件exit0、typecheck exit0、check-all exit0（语法747）、git diff --check exit0；_missing2命中automationState/mainInternal仅注释；原尾参arity检查含在45集。未跑全目录大集成。提交13a9851后实机：cycle53 loopSleep后同PID只graceful停测试号worker exit0/164ms，同原env只启动测试号加载13a9851，ready后至少3自然cycles（API cycle4），cycleError0、健康API ok、guard三false、仅测试号running主号stopped legacy0；cycle1–3真实种植/浇水/收获与loopSleep均正常，无新异常，设置哈希未变。该实机只验证重构不改业务；下一次升级回读正例等缺口仍在。
- **剩余**：主文件仍含状态宿主/薄壳、runGardenCycle单一周期编排、mainInternal登录/初始化/非自动分支；下一结构性拆分需先给等价输出/接口方案，不能按行数硬切。

## 第 30 批：水滴状态只读诊断外搬（2026-12-27，回合63 task-228 rev83）

- **边界**：只把主文件 `WATER_STATE_TRACE_CHECKPOINTS` 固定集合与 `waterStateTrace` 40行函数原样搬到新 `work/water-state-trace.mjs`；表保持模块私有只读、唯一导出该函数，无 `state` 形参、无模块级可变状态、无业务请求/写盘，唯一副作用仍是原有脱敏 `console.log`。
- **搬前实测基线**：HEAD `2aee918` 主文件2730行/115285字节/SHA-256前16 `fa173f9637775950`、导出85项；原块行445–519。固定24文件（source-bundle、callsite-arity、system-package-plan＋全部21个water测试）实跑122项/121通过/1失败，失败为既有 `waitWithOnlineHeartTick records status refresh errors without aborting loop`，不是新增红。
- **改动**：新模块79行/3033字节，SHA-256前16 `797b9ad5382cb64e`；主文件2730→2651（git numstat +1/−80），只删除已无它用的4个绑定、加新模块import、删除原块；31个调用点名称/顺序原样，`installDirectLogTee`、其它主逻辑、导出85项一致。`work/system/package-green.mjs`经`merge-pkg.mjs`仅登记新模块1条，未手改其它。
- **对拍**：保存原golden；去新模块两条import、一个空行及export关键字后，原表+函数与golden逐字节一致（2753字符）；主文件其余和导出顺序独立核对一致。临时文件经node --check/定值行数断言/fs.renameSync，未数大括号。
- **门禁与回归**：agent搬前/搬后固定集均122/121/1且名单一致；lead独立复跑同集122/121/1、失败名一致。新模块与主文件 node --check exit0；`_missing2` 0可疑；typecheck致命0；`npm run check` exit0（语法754文件）；git diff --check exit0。新模块路径实跑日志已出现step:waterStateTrace。
- **未做**：不改业务行为、请求/预算、默认值或测试，不拆分 `runGardenCycle`/`mainInternal` 或超大测试；实机加载健康见下条。
- **实机加载与运行**：bdcf765提交06:44:05Z后，旧thread65自然loopSleep06:45:17停，仅官方start新thread66 started06:45:31.542Z（晚1m26.5s）加载新代码，PID15204，主号stopped。验证期普通线程66–74实测waterStateTrace共**5445条**、每条21字段，无err/fail/fatal/exception/stack键；8次受控once stdout=0条；R21末快照健康正常guard无挂起/settings rev194/hash基线。新代码无异常，但纯搬迁不增加业务收入；其实机加载同时为继续逐轮花架实收提供健康运行环境，收益另按到账计。

## 第 31 批：mainInternal 游戏登录握手整段搬出（2027-01-01，task-82 rev6 / tree-4d8edd577e4b1db5）

- **已读手册**：`docs/guides/workflow.md`（348 行）、`docs/guides/automation.md`（98 行）、`docs/guides/safety.md`（184 行）、`docs/guides/code-gates.md`（85 行）、`docs/guides/splitting.md`（115 行）全文；另完整读本轮 progress 最新停点、notes 与 `docs/specs/2026-12-09-project-slim-modules/phase-one-batch-history.md` §18.14–§18.22 的 18 条硬规矩，并核对 2026-12-28/29 后继拆批记录。
- **先确认最新代码**：工作树基线 HEAD `97a53a1`；`git log --since=2026-12-27 -- work/inspect-garden-dryrun.mjs` 显示第 28–30 批后另有 7b4a280、bdcf765、1796afe、ab9c298、a76cb42、4791ec4、d1b0878、24071a4、3c05af5、d9a3980、9202832 等改动（水滴 trace、浇水后生长、补水循环、错误账本、调度包装、cycle step runtime、到期事件、拒绝熔断 opt-in 等）。这些已先被其它任务搬出或接入，本轮不按旧行号、未重复搬；`97a53a1` 只改订单/配置文件。
- **判据与切口**：改前主文件 2456 内容行（`split("\n").length`=2457）仍混有两个可分离域：`runGardenCycle` 的周期编排/水与种植/奖励顺序（Phase2C 已评估其活状态，暂不拆）与 `mainInternal` 的**游戏登录握手**。后者原 golden 第 1988–2152 行，165 行 / 5827 字节：PC 授权 → 包初始化 → YXT 渠道登录 → 游戏登录 → 网关登录 → 取区服，并生成 `gsLoginArg`。它是独立的一次性会话建立前业务块（不是按行数切）：输入仅 `options`，输出 `gsInfo`/`gsLoginArg`/`serverIdx`，不读不写 `automationState`、无模块级可变状态；原处 `let { ws, gsToken, syncValue } = await openGameWsSession(gsInfo, gsLoginArg, null, options);` 与之后所有编排原样保留。
- **新模块**：`work/automation-game-login-line.mjs`，204 内容行 / 7090 字节 / SHA-256 `b68b2dbebc2ff4fd8897c1f9a4922988e211a6252d68db5b62f2850459579d8e`；只导出 `prepareAutomationGameLogin(options)`；直接 import 原依赖（含 `cfg`），无模块级状态、无默认实参、无新增请求/日志/分支。
- **逐字对拍**：新函数体（去 export 签名与唯一 return 行后）与原 golden 块逐字节一致：165 行 / 5827 字节 / SHA-256 `7f58057ff4d40149cc7b5817f25b1596d3975e2d096ce3cb1e7b47a2cbeee2af`；`export { ... }` 块原文逐字节未改，动态 import 仍 85 个导出。主文件在调用处只把原块替换为 `const { gsInfo, gsLoginArg, serverIdx } = await prepareAutomationGameLogin(options);`，并把只被该块使用的 14 个 import 绑定移回新模块；`mainInternal` 后续行和 `runGardenCycle` 未动。
- **规模**：主文件 **2456 → 2280 内容行**（`split("\n").length` 2457→2281；git numstat +3/−179），字节 104442→98722，SHA-256 `e09b20d660112f28aa6bdc1d3629e55273804610dac00b77c1dc48669bf80c88` → `d01aab90308ca7baaea7648d469002236a256278dc9d6c89808c09239e148662`。`merge-pkg.mjs`：closure additions(1) 登记 `work/system/package-green.mjs` WORK_FILES +1；package.json 不改。
- **测试（同组搬前/搬后）**：31 个固定文件（source-bundle / callsite-arity / system-package-plan、11 个带 `await openGameWsSession(` 主文件锚点的 auto-only/route/flower-upgrade 守护测试、startup-guards、safe-operator-output、log-write-redaction、request-queue-activation、team-runtime-session，以及 cycle-step-runtime、customer-order-due、loop-measurements、customer-order-*、cyclic-note-experience、runtime-context-and-error-classes、water-and-wait-errors、experience-guard-actions/atomicity）。搬前 **256 tests / 247 pass / 9 fail / exit1**；搬后同 **256 / 247 / 9 / exit1**；256 个测试名顺序与通过/失败名单逐项一致（TAP 对拍，`sameSet=true sameOrder=true`）。
- **既有 9 红（搬前已在，只记录不改）**：runGardenCycle customer-order due event 1 条；customer-order generation/partial flower art 3 条；experience action blocking 1 条；experience regression team order 1 条；waitWithOnlineHeartTick customer-order generation/status refresh 3 条。
- **门禁**：`node --check` 主文件/新模块 exit0；`npm run typecheck` 致命0（4161 诊断）；`npm run check` exit0（语法787文件，致命0）；`git diff --check` exit0；`runtime/tmp/_missing2.mjs` checked 1 new module，3 个命中 `automationState`/`mainInternal`/`openGameWsSession` 均在文件头注释（1、4、5 行），代码无外部宿主名依赖；首次搬后类型门禁曾报 `cfg` 漏 import（TS2304），补齐后重跑致命0。
- **回滚点**：搬前 HEAD `97a53a1`，主文件 golden `runtime/tmp/task82-golden-main.mjs`（SHA `e09b…`）；本轮只改 `work/inspect-garden-dryrun.mjs`、新增 `work/automation-game-login-line.mjs`、`work/system/package-green.mjs` 1 行登记与本进度文档。无 git add/commit/push，无 worktree/分支，无实机/账号/worker/43722/once/网络请求。
- **未验证/剩余**：未跑全量慢测试；登录握手无专门网络单测（保持逐字，仅做结构+回归）；9 条既有红未处理。剩余主文件 2280 内容行为状态宿主/薄壳、`runGardenCycle` 周期编排（Phase2C 证明其 37 个可重赋值 let 与 syncValue 活绑定不宜纯搬迁）和 `mainInternal` 启动/分支接线；后续如要动 runGardenCycle 所有权，须另行获批架构级任务并做更广行为对拍。
