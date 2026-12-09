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

### 临时超标待拆清单（累积记录，等全部拆完统一收尾）

| 模块/函数 | 当前行数 | 为什么超标 | 下一步 |
| --- | ---: | --- | --- |
| `work/level-up-share-reward.mjs` | 533 | 幂等加固加了两阶段逻辑后涨上来（非本次搬迁造成） | 收尾清理时按职责切 |
| `autoReceiveWaterwheelBuckets`（仍在 dryrun） | 602 | 单函数，纯搬迁不能拆函数体 | 搬迁完成后单独一次「结构性拆函数」任务 + 对拍脚本 |
| `autoReceiveFreeWaterDrops`（仍在 dryrun） | 275 | 同上 | 同上 |
| `work/inspect-garden-dryrun.mjs` | 14294 | 拆分进行中 | 继续按批次推进 |