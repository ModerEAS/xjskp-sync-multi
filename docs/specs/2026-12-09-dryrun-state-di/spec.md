# dryrun 模块级状态 DI 化（Draft）

Status: **Frozen**（2026-12-09 用户确认「那个其实可以做」；术语澄清：本方案是**依赖注入**——状态实例显式传参，不引入抽象层/接口，不是教科书意义的依赖倒置）
日期：2026-12-09
前置：`docs/specs/2026-12-08-dryrun-split/`（第 11–14 批已完成，dryrun 11245 → **8979 行**）

## 背景与非目标

- 背景：dryrun 里还剩 **20 个模块级可变状态**，它们绑住 **25 个函数共 6211 行**。按 §18.12 硬规矩这些函数不能搬，所以纯搬迁已在第 14 批后到头。
- 目标：让「状态实例的**创建**留在主文件、**使用**它的函数搬出去」，从而把最后 6211 行拆开。
- **非目标**：不改任何请求行为、不改任何默认值、不改限次/冷却/去重口径、不把内存状态落盘、不做性能优化。

---

## 1. 清单

dryrun 当前 **8979 行 / 87 个顶层声明**，其中 20 个是模块级可变状态（脚本按「`let`/`var` / `new Map()` / `new Set()` / `{ value: … }` / `= createXxx()`」判据枚举，可复核）：

| # | 状态 | 形态 | 定义行 | 读取/写入它的函数（行数） |
| ---: | --- | --- | ---: | --- |
| 1 | `activeAutomationModuleHealth` | `let` | 726 | `autoUpgradeFlowers`(73)、`writeStatusDocuments`(1637)、`runGardenCycle`(1513)、`mainInternal`(649) |
| 2 | `lastGardenArtifactCompletion` | `let` | 727 | `emitAutomationReady`(25)、`writeStatusDocuments`(1637) |
| 3 | `statusDocumentContextCache` | `Map` | 728 | `readStatusDocumentContext`(14)、`rememberStatusDocumentContext`(7)、`clearStatusDocumentContextCache`(8) |
| 4 | `runHistory` | 工厂单例 | 733 | `logOrderStatusParsed`(122)、`autoSubmitCustomerOrders`(807)、`writeStatusDocuments`(1637) |
| 5 | `lastOnlineHeartTickAttemptAtMs` | `let` | 734 | `refreshOnlineState`(62) |
| 6 | `lastFmlLandScanAttemptAtMs` | `let` | 735 | `autoHarvestFmlLand`(135)、`writeStatusDocuments`(1637) |
| 7 | `videoOrderFailureUntil` | `Map` | 2173 | `isVideoActionCoolingDown`(6)、`autoSubmitSpecialOrders`(342) |
| 8 | `dailyTaskEnterAttemptAtMs` | `let` | 2792 | `autoHandleDailyTasks`(162) |
| 9 | `dailyTaskFailureUntil` | `Map` | 2793 | `autoHandleDailyTasks`(162) |
| 10 | `SIGN_CLAIM_TRACKER` | 工厂单例 | 2803 | `claimDailySignOnce`(38) |
| 11 | `benefitBoxFailureUntil` | `Map` | 3005 | `autoReceiveBenefitBox`(96) |
| 12 | `mailFailureCooldown` | 工厂单例 | 3103 | `autoClaimMails`(128) |
| 13 | `orderMilestoneFailureUntil` | `Map` | 3233 | `autoReceiveOrderMilestones`(133) |
| 14 | `VIDEO_SHARE_CLAIM_CACHE` | `Map` | 6398 | `claimVideoShareWithThrottle`(32) |
| 15 | `FREE_GIFTBAG_CACHE` | `Map` | 6539 | `claimFreeGiftbagsOnce`(136) |
| 16 | `FREE_GIFTBAG_ENTER_KEYS_LOGGED` | 可变标志对象 | 6540 | `claimFreeGiftbagsOnce`(136) |
| 17 | `LEVEL_REWARD_CLAIM_TRACKER` | 工厂单例 | 6692 | `claimLevelRewardsOnce`(28) |
| 18 | `TASK_EXTRA_CLAIM_TRACKER` | 工厂单例 | 6701 | `claimTaskExtraRewardsOnce`(26) |
| 19 | `COLLECTION_CLAIM_TRACKER` | 工厂单例 | 6757 | `claimCollectionTiersOnce`(22) |
| 20 | `VIDEO_ORDER_PATH_B_WARNED` | 可变标志对象 | 6781 | `claimVideoOrderRewards`(10) |

（另有 2 个只读常量与状态强相关、可随批次一起走：`VIDEO_ORDER_FAILURE_COOLDOWN_MS`、`BENEFIT_BOX_FAILURE_COOLDOWN_MS` 等冷却毫秒值来自 `automation-settings-defaults.mjs`，无需 DI。）

**合计**：25 个函数 / **6211 行**被这 20 个状态绑住。其中 `runGardenCycle`（1513 行）是周期编排入口，**应留主文件**，所以真正可搬约 **4698 行**；再加上 11 个「只引用这些函数」的传递阻塞者，DI 全部完成后 dryrun 预计落在 **4000–4300 行**，只剩「周期编排 + 状态实例创建 + 收尾壳」，即 `2026-12-08-dryrun-split/progress.md` 里写的「拆完了」判据。

---

## 2. 最小改造形态

### 2.1 三层结构

```
work/cycle-state.mjs          ← 纯函数工厂：createCycleState() 返回一个普通对象（20 个字段）
                                 ⚠️ 模块里不创建实例，只导出工厂 + 各字段的 JSDoc 结构
work/<域>-line.mjs            ← 纯函数模块：函数签名多一个 state 参数，只读/写 state 上的字段
work/inspect-garden-dryrun.mjs ← 唯一创建实例的地方：const cycleState = createCycleState();
                                 并把 cycleState 沿调用链显式传下去
```

**关键点：实例仍在主文件的模块求值期创建一次**。这样「dryrun 被 `?cache-bust` 成多份 ⇒ 每份各有一份状态」的现有语义**完全不变**，不会重踩 §18.12 的坑（那次的根因是把状态搬进了依赖模块，导致多份 dryrun 共享一份状态）。

### 2.2 改造前后伪代码对照（挑最小的 `benefitBoxFailureUntil`）

**改造前**（现状，函数被状态绑死，不能搬）

```js
// work/inspect-garden-dryrun.mjs
const benefitBoxFailureUntil = new Map();

async function autoReceiveBenefitBox(ws, gsToken, syncValue, cycle = null, options = {}) {
  ...
  const action = getAutoReceiveBenefitBoxActions(status).find((candidate) => {
    const blockedUntil = benefitBoxFailureUntil.get(candidate.iface);   // 读
    return !(blockedUntil && blockedUntil > nowLimit);
  });
  ...
  const rsp = await requestSync(...);
  benefitBoxFailureUntil.delete(action.iface);                          // 写
  ...
  benefitBoxFailureUntil.set(action.iface, Date.now() + BENEFIT_BOX_FAILURE_COOLDOWN_MS); // 写
  ...
}
```

**改造后**（函数可搬进 `work/benefit-box-line.mjs`）

```js
// work/cycle-state.mjs —— 没有实例、没有模块级可变状态，随时可搬可测
export function createCycleState() {
  return {
    benefitBoxFailureUntil: new Map(),
    // …其余 19 个字段（类型见 §1 表格）
  };
}

// work/benefit-box-line.mjs —— 纯函数模块，状态由参数注入
export async function autoReceiveBenefitBox(ws, gsToken, syncValue, cycle = null, options = {}, state) {
  const failureUntil = state.benefitBoxFailureUntil;   // ⚠️ 不给默认值（见 §3 风险 1）
  ...
  const action = getAutoReceiveBenefitBoxActions(status).find((candidate) => {
    const blockedUntil = failureUntil.get(candidate.iface);
    return !(blockedUntil && blockedUntil > nowLimit);
  });
  ...
  failureUntil.delete(action.iface);
  ...
  failureUntil.set(action.iface, Date.now() + BENEFIT_BOX_FAILURE_COOLDOWN_MS);
  ...
}

// work/inspect-garden-dryrun.mjs —— 唯一实例化点
const cycleState = createCycleState();
...
await autoReceiveBenefitBox(ws, gsToken, syncValue, cycle, options, cycleState);
```

改造后的 `autoReceiveBenefitBox` **函数体除「取 state 那一行」外逐字不变**，这一点必须作为每批的自检项。

### 2.3 传参方式（推荐 A，备选 B）

| 方案 | 做法 | 评价 |
| --- | --- | --- |
| **A. 追加末位参数 `state`** | 每个函数签名单加一个 `state`；调用点加一个实参 | **推荐**。改动最小、diff 可逐行核对、不需要动 `options` 的既有语义 |
| B. 塞进已有的 `options` | `options.state` | 不推荐：`options` 里已有 `waitFn`/`nowMs`/`signal`/`stopPath` 等，且多处把 `options` 原样透传给 `waitForAutomationDelay`，加字段会扩大污染面 |

---

## 3. 风险

**这是「行为改造」而不是「搬迁」**，因为：函数签名变了（多一个参数）、调用点变了、`options` 的原有形状/透传路径要重新核对。搬迁的验收口径（「逐字校验 + 红名零变化」）**只覆盖搬出去的那段函数体**，覆盖不到「调用点漏改」「状态被创建了两次」这类新错误。

最容易改出行为差异的地方，按危害排序：

1. **默认参数陷阱（最高危）**：若写成 `state = createCycleState()`，漏传的调用点会**静默拿到一份全新状态** ⇒ 冷却/去重/限次全部失效 ⇒ **请求风暴 / 封号风险**。
   **硬要求：`state` 一律不给默认值**，漏传必须当场 `TypeError`。可选的临时脚手架：`createCycleState()` 返回对象上挂 `Symbol` 标记，函数入口断言，收尾时删掉。
2. **重入 / 嵌套调用**：`waitWithOnlineHeartTick` 内部会调用 `autoSubmitCustomerOrders`；`runGardenCycle` 内部调用十余个状态函数。现状是**天然共享同一份模块级状态**，DI 后必须保证所有路径传的是**同一个实例**。
   **风险点**：某一层把 `cycleState` 漏传/新建，就会出现「主循环在冷却，等待路径不知道」⇒ 重复请求。
3. **多账号串行**：`mainInternal` 支持多账号依次跑，现状所有账号**共用一份**模块级状态（相当于「冷却跨账号共享」）。DI 化后若「每个账号一份」是**行为变化**（冷却不再互相影响）。
   **建议保持现状（共用一份）**，并在本 spec 里显式记录这个口径，避免实现时凭直觉改成按账号隔离。
4. **崩溃恢复 / 跨进程**：这些状态**全部是内存态**，进程重启即清空（重启后允许重发）。DI 化时**禁止顺手落盘**——那会把「重启后可重试」变成「重启后仍冷却」，属于另一件事，要另立任务 + 实机验证。
5. **初始化顺序**：`activeAutomationModuleHealth` 由 `mainInternal` 先赋值、再被 4 个函数读；`runHistory` 是工厂单例（内部可能自带一次性的目录/文件初始化）。DI 后要保证「赋值先于任何读取」与「只创建一次」。
6. **测试用 `?cache-bust` 制造干净状态**：现状依赖「每份 dryrun 副本各自拥有一份状态」。上述方案把实例创建留在 dryrun 模块求值期 ⇒ 语义不变；**但如果实现时为了「只建一次」把实例挂到 `globalThis` 或独立模块的单例上，就等于把 §18.12 的坑重新踩一遍**，会立刻出现「单跑绿、整组跑红」（现象 §18.12 第一行）。
7. **日志/诊断字段**：部分函数把冷却剩余毫秒打进日志。DI 后数字来源不变，但要复核日志字段没被顺手改名（测试里有源码断言）。

---

## 4. 验证方法

### 4.1 行为等价对拍（每批必跑，口径与第 11–14 批完全一致）

| 步骤 | 命令 | 通过标准 |
| --- | --- | --- |
| 1. 改前存基线 | `bin\node\node.exe --test --test-name-pattern=runGardenCycle work/inspect-garden-cycle.*.test.mjs` → 存文件 | 记为「改前红名清单」 |
| 2. 改前存全量基线 | `bin\node\node.exe --test work/inspect-garden-cycle.*.test.mjs` → 存文件 | 同上 |
| 3. 改后重跑两条 | 同上 | 验收集 **154 / 136 / 18**、全量 **225 / 198 / 27**，且**红名新增 0、消失 0、顺序完全一致**（用脚本逐条 diff，不靠眼看） |
| 4. 类型门禁 | `bin\node\node.exe tools\typecheck.mjs` | 致命 **0** / 基线 **0**（漏传 state 会变成 TS2304 类问题吗？不会——所以这条只是必要不充分，见 4.2） |
| 5. 语法 | 对每个改动文件 `node --check` | 全绿 |
| 6. 打包/契约/基线 | `system-package-plan` + `runtime-artifact-baseline` + `automation-game-contract` | **17/17**（7/7、4/4、6/6） |
| 7. `merge-pkg.mjs` | `bin\node\node.exe runtime/tmp/merge-pkg.mjs` | closure / package.json 增量符合预期 |

> 「红名零变化」是**必要**判据，但它对「漏传 state ⇒ 静默新建 ⇒ 冷却失效」这类问题**可能不敏感**（现有用例大多只跑一轮就返回）。所以必须叠加 4.2。

### 4.2 状态行为专项（本任务**新增**的测试，不是改既有断言）

每搬一个状态，就为它补 2–3 条断言，覆盖「同一实例跨轮次生效」：

- **冷却生效**：第一次请求失败 → 立刻再调一次 → **必须零请求**（用现有 `fixtures` 的请求序列断言）。
- **冷却解除**：失败冷却期内成功一次（或直接把 state 里的时间改到过去）→ 再调一次 → **必须允许请求**。
- **实例唯一性**：给同一个 state 传两次，第二次必须看到第一次写入的值；**换成另一个 `createCycleState()` 创建的对象则看不到**（这条同时验证了「没被偷偷做成模块级单例」）。
- **漏传必炸**：断言 `autoReceiveBenefitBox(..., undefined)` 抛 `TypeError`（防止以后有人加回默认值）。

### 4.3 反向对照（沿用本项目既有习惯）

- 把新建的 `work/cycle-state.mjs` 临时移出 `work/` → 相关用例必须变红（证明用例真的在检查它）；移回立刻全绿。
- 每批只搬 **1–2 个状态**，跑完全套再动下一批；**不允许两批合并验收**。

---

## 5. 分批建议

按「状态形状相近、域相邻、风险递增」排序。每批验收口径 = §4.1 全部 + §4.2 针对本批状态的专项用例。

| 批次 | 动的状态 | 连带可搬的函数（行数） | dryrun 预计减 | 备注 |
| ---: | --- | --- | ---: | --- |
| **DI-1** | `benefitBoxFailureUntil` | `autoReceiveBenefitBox`(96) | ≈ 96 | **先做最小闭环**：只加 `cycle-state.mjs` 骨架 + 1 处传参，验证整套流程与测试口径可用 |
| **DI-2** | `orderMilestoneFailureUntil`、`dailyTaskFailureUntil`、`dailyTaskEnterAttemptAtMs` | `autoReceiveOrderMilestones`(133)、`autoHandleDailyTasks`(162) | ≈ 295 | 三者都是纯节流/冷却，无请求型副作用，风险低 |
| **DI-3** | `mailFailureCooldown`、`SIGN_CLAIM_TRACKER`、`LEVEL_REWARD_CLAIM_TRACKER`、`TASK_EXTRA_CLAIM_TRACKER`、`COLLECTION_CLAIM_TRACKER`、`VIDEO_ORDER_PATH_B_WARNED` | `autoClaimMails`(128)、`claimDailySignOnce`(38)、`claimLevelRewardsOnce`(28)、`claimTaskExtraRewardsOnce`(26)、`claimCollectionTiersOnce`(22)、`claimVideoOrderRewards`(10) | ≈ 252 | 领取线一整块，全部是「一次性领取 + 失败冷却」；tracker 是工厂单例，注意只创建一次 |
| **DI-4** | `videoOrderFailureUntil`、`runHistory` | `logOrderStatusParsed`(122)、`autoSubmitSpecialOrders`(342)、`autoSubmitOrdinaryResidentOrders`(227)、`autoSubmitCustomerOrders`(807) | ≈ 1498 | **最大一批，也最危险**：全部是「会发订单请求 + 记录历史」；`runHistory` 有落盘，要确认「只创建一次」与「重启后行为不变」 |
| **DI-5** | `VIDEO_SHARE_CLAIM_CACHE`、`FREE_GIFTBAG_CACHE`、`FREE_GIFTBAG_ENTER_KEYS_LOGGED` | `claimConfiguredVideoShares`(85)、`claimFreeGiftbagsOnce`(136)、`autoReceiveWaterwheelBuckets`(603) | ≈ 824 | `autoReceiveWaterwheelBuckets` 是最后一块大石头；涉及分享额度，**必须实机验证**（§18.5） |
| **DI-6** | `statusDocumentContextCache`、`lastFmlLandScanAttemptAtMs`、`lastOnlineHeartTickAttemptAtMs`、`activeAutomationModuleHealth`、`lastGardenArtifactCompletion` | `readStatusDocumentContext`/`rememberStatusDocumentContext`/`clearStatusDocumentContextCache`(29)、`readLastActionWaterDropFlow`(12)、`autoHarvestFmlLand`(135)、`refreshOnlineState`(62)、`printSummary`(139)、`writeStatusDocuments`(1637) | ≈ 2000 | **单独一批 + 实机验证**：状态文档写出是「读上一轮、写本轮」的语义，改错会静默产出错误状态页 |

**DI-6 之后的终局**：dryrun ≈ **4000 行**，只剩 `runGardenCycle`（1513，周期编排）、`mainInternal`/`main`（656，会话入口）、`cycle-state` 实例创建、以及 `waitWithOnlineHeartTick`（354）/ `autoHandleCyclicNote`（244）这类编排壳 —— 即「周期编排 + 状态宿主」两件事，达到拆分终局的判据。

**不做的事（本 spec 明确排除）**：
- 不改任何默认值、开关、限次、冷却毫秒数；
- 不把内存状态落盘（要落盘另立任务）；
- 不改多账号口径（保持「所有账号共用一份状态」）；
- 不动 `runGardenCycle` / `mainInternal` 的编排结构（它们继续留在主文件）。
