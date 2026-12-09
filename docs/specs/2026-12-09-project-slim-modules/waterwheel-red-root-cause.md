# 水车收桶用例长期红：根因报告

- 日期：2026-12-09
- 状态：已定位（只读调查，未改任何业务代码与测试）
- 涉事用例：`runGardenCycle consumes exactly one local bucket when the receive advances the daily claim count`
- 涉事文件：`work/inspect-garden-cycle.waterwheel-bucket.test.mjs`（该文件第 2 条用例）
- 调查方式：单分支、无工作树；旧版本一律用 `git show 84e0b1f:<路径>` 单文件导出到 `runtime/tmp/` 后运行，跑完删除

---

## 0. 一句话结论

**这条红跟代码版本无关，跟「当时是几点」有关。本地时间进入 22:30–24:00（默认临期清桶窗口，90 分钟）之后，它每天必红；在此之前必绿。**

失败断言不是桶数量算错，而是**收桶请求发了 2 次**（第 171 行，报 `2 !== 1`）。

---

## 1. 什么时候开始红的（用提交哈希与时间说话）

### 1.1 不是某个提交，是一个每天重复的时间窗

| 触发它的代码 | 提交 | 时间 |
| --- | --- | --- |
| 临期清桶窗口 `getWaterwheelMidnightFlushState()` + 每轮上限顶到 60 | `b4e2d75` | 2026-12-04 23:21:41 |

说明：`git log -S 'flushState.active' -- work/inspect-garden-dryrun.mjs` 只命中 `b4e2d75` 这一笔，
即「窗口内把每轮收桶上限从 N 顶到 60」这段逻辑自 2026-12-04 起没有被改过。
也就是说这条用例**从 2026-12-04 起就带着这个缺陷**，只是白天跑的时候窗口没开，看不出来。

### 1.2 边界实测（假时钟，源码与测试都固定为 HEAD）

| 假时钟时刻（本地 +08） | 窗口状态 | 结果 |
| --- | --- | --- |
| 12:00 | 关 | 4 通过 / 0 失败 |
| 17:20 | 关 | 4 通过 / 0 失败 |
| 22:29 | 关 | 4 通过 / 0 失败 |
| **22:30** | **开** | **3 通过 / 1 失败** |
| 23:33 | 开 | 3 通过 / 1 失败 |

边界精确落在 **22:30**（= 午夜前 90 分钟，默认窗口长度）。

### 1.3 为什么「早上 18 条红、后来 19 条红」看起来像回归

把今晚的读数时刻和 22:30 这条线对一下，多出来的那一条就对上了：

| 读数批次 | 提交时间 | 读数时刻是否早于 22:30 | 验收集 | 这条用例 |
| --- | --- | --- | --- | --- |
| DI-1 | 20:10:03 | 早于（窗口关） | 154 / 136 / 18 | 绿 |
| DI-2 | 20:50:35 | 早于（窗口关） | 154 / 136 / 18 | 绿 |
| DI-3 | 21:31:19 | 早于（窗口关） | 154 / 136 / 18 | 绿 |
| **DI-4a** | **23:04:39** | **晚于（窗口开）** | **154 / 135 / 19** | **红** |
| DI-4b | 23:28:28 | 晚于（窗口开） | 154 / 135 / 19 | 红 |

⇒ **18 → 19 的跳变发生在「第一次在 22:30 之后跑的读数」，不是发生在任何一次提交上。**
DI-4a 那次碰巧是 22:30 之后第一次跑验收集，所以看起来像是 DI-4a 弄坏的。

---

## 2. 真正的变量是什么

**本机真实时钟的「距本地午夜还剩多少分钟」**，判定在下面两个函数里：

- `work/garden-action-time.mjs:106-112` `getWaterwheelFlushBeforeResetMinutes()`
  读 `process.env.WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES`，未设置时默认 **90**（设为 0 表示关闭）。
- `work/garden-action-time.mjs:121-130` `getWaterwheelMidnightFlushState(nowMs = Date.now())`
  当「距午夜剩余分钟数 ≤ 窗口长度」时返回 `active: true`。默认 90 分钟 ⇒ **22:30 起为 true**。

这条用例的 `assignCycleEnv({...})` 里**没有**设置 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES`，
所以窗口是否打开完全由跑测试那一刻的真实时钟决定。

### 2.1 对照实验总表（源码版本 / 测试文件版本 / 结果）

源码与测试的「基准」均为 `git show 84e0b1f:<路径>` 导出的单文件副本
（主文件 7461 行，导出后把 96 处相对导入改指 `work/`；测试文件与之同目录，`./inspect-garden-dryrun.mjs` 指向导出副本）。

| 编号 | 源码版本 | 测试文件版本 | 时钟 | 跑法 | 结果 |
| --- | --- | --- | --- | --- | --- |
| F1 | `84e0b1f` 导出副本 | `84e0b1f` 副本 | 假 17:20（窗口关） | `--test` | **4 / 0 绿** |
| F2 | 同上 | 同上 | 假 23:33（窗口开） | `--test` | **3 / 1 红**，第 171 行 `2 !== 1` |
| F3 | 同上 | 同上 | 真实时钟（23:3x，窗口开） | `--test` | 3 / 1 红 |
| F4 | 同上 | 同上 | 真实时钟 + `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES=0` | `--test` | **4 / 0 绿** |
| F5 | 同上 | 同上 | 假 17:20 | `--test --test-name-pattern=runGardenCycle` | 4 / 0 绿 |
| F6 | 同上 | 同上 | 假 23:33 | `--test --test-name-pattern=runGardenCycle` | 3 / 1 红 |
| G1 | 同上 | 同上 | 假 22:29 | `--test` | 4 / 0 绿 |
| G2 | 同上 | 同上 | 假 22:30 | `--test` | 3 / 1 红 |
| G3 | 同上 | 同上 | 假 12:00 | `--test` | 4 / 0 绿 |

**F1 与 F2 只差一个时钟，结果就从全绿变 3/1；F3 与 F4 只差一个环境变量，结果就从 3/1 变全绿。**
F5/F6 说明「带不带 `--test-name-pattern`」对本文件没有任何影响（原因见 §6.1）。

另有一次打点实验（工作区主文件当时与 HEAD 字节相同，`git hash-object` = `977658e6…` = `git rev-parse HEAD:work/inspect-garden-dryrun.mjs`）：
同一个用例体，真实时钟下 `gs.waterwheel.recv` **2 次**；假时钟 17:20 下 **1 次**。

---

## 3. 根因链条（逐步，行号均以 HEAD `84e0b1f` 为准）

1. 用例设置 `AUTO_HANDLE_WATERWHEEL: "1"` 和 `WATERWHEEL_MAX_RECEIVES_PER_CYCLE: "1"`，
   意图是「本轮最多收 1 个桶」，从而验证「收 1 桶 → 本地桶数 2 减到 1」。
   初始状态由用例自己写成 `storedBucketCount: 2`、`nextGenerationAtMs: null`；服务端桶数 58（日上限 60）。

2. `work/inspect-garden-dryrun.mjs:880-883` `autoReceiveWaterwheelBuckets` 开头：

   ```js
   const flushState = getWaterwheelMidnightFlushState();
   const effectiveOptions = flushState.active ? { ...options, forceReceive: true } : options;
   ```

3. `work/inspect-garden-dryrun.mjs:1014-1017`，**关键的一处**：

   ```js
   const maxReceives = flushState.active
     ? Math.max(getWaterwheelMaxReceivesPerCycle(), 60)
     : getWaterwheelMaxReceivesPerCycle();
   ```

   窗口打开时上限被顶到 **60**，用例设的 `1` 在这一刻失效。

4. 第 1 次 `gs.waterwheel.recv`（`inspect-garden-dryrun.mjs:1200` 发起）：
   桶号 59 领取成功，服务端桶数 58→59，本地桶 2→1，水滴 8→16。

5. 循环（`inspect-garden-dryrun.mjs:1066`）**没有**因为「水滴够了」退出：
   退出条件写的是 `isPlantWaterEnoughForRefill(...) && !flushState.active`（`inspect-garden-dryrun.mjs:1070`），
   窗口打开时后半句恒为假。同时 `forceReceive` 让 `waterDropLow` 被强制为 true
   （`work/waterwheel-state.mjs:154-156`），判定结果仍为「可领取」。
   ⇒ 于是对第 60 桶**再发一次** `gs.waterwheel.recv`。

6. 用例的 mock 对第 2 次 recv 回的是同一份静态数据（桶号仍 59、水滴仍 16，没有变化）。
   产品侧检测到「领了但什么都没变」，记一条 `waterwheelReceiveStop / waterwheel-recv-not-applied` 后跳出循环。

7. 结果是 `requestLog` 里 `gs.waterwheel.recv` 出现 **2 次**，
   用例第 171 行 `assert.equal(requestLog.filter((item) => item.iface === "gs.waterwheel.recv").length, 1)`
   失败，报 `2 !== 1`（node 报的栈位置就是 `:171:12`）。

### 3.1 注意：桶数量并没有算错

同一份打点输出里：

| 字段 | 值 | 对应用例断言 | 结论 |
| --- | --- | --- | --- |
| `gs.waterwheel.recv` 请求次数 | **2** | 第 171 行期望 1 | **失败点** |
| `statusJson.waterwheel.claimedBucketCount` | 59 | 第 173 行期望 59 | 通过 |
| `statusJson.waterwheel.storedBucketCount` | **1** | 第 174 行期望 1 | **通过** |
| `statusJson.waterwheel.remainingDailyBucketCount` | 1 | 第 175 行期望 1 | 通过 |
| 落盘 `waterwheel-bucket-state.json` 的 `storedBucketCount` | **1** | 第 179 行期望 1 | **通过** |

⇒ 之前记的「失败的是桶数量（第 174 行）」是错的，**是第 171 行的收桶请求次数**。

---

## 4. 定性：测试缺陷，不是产品 bug

- 产品这段逻辑是有意设计，不是错：水桶每日 0 点清零，临期不领就白丢，所以窗口内
  ① 连视频桶也领（`forceReceive`）② 不再按每轮上限慢慢领，直接放到日上限。
  产品在「第 2 次领取没带来任何变化」时也正确地停下来（记 `waterwheel-recv-not-applied`），行为没有失控。
- 用例自身的两个前提,在窗口打开时都不成立：
  1. 「本轮最多收 1 桶」被产品顶到 60；
  2. mock 只模拟了一个桶，第 2 次 recv 回的是不变的数据。
- 这不是新问题：**同一个文件第 3 条用例（第 186 行 `runGardenCycle leaves video waterwheel bucket untouched below threshold`）
  已经修过同一件事**，在第 208 行显式写 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0"`，
  注释原文是「若不关窗口，用例在 22:30 之后必然失败 —— 这是用例对真实时钟敏感，不是产品行为错」。
  `work/inspect-garden-cycle.waterwheel-switches.test.mjs:196` 也是同样写法。
  **第 2 条用例漏了这一行。**

---

## 5. 能不能当「失败个数」的指标

**不能当产品回归指标；但应该修掉，不要摘出去，也不要放宽断言。**

- 不能当指标的理由：它每天 22:30–24:00 必红、白天必绿，与代码无关。
  如果跑步时间跨过 22:30（比如 22:20 开跑、22:40 才跑到这个文件），同一次运行里它也可能时绿时红，
  读数就是不确定的。把它算进「失败个数」会把每天的时钟换班误报成回归。
- 不要摘出去的理由：第 171 行那条断言（收桶请求恰好 1 次）正是 AGENTS §18.3「发过了就不要再发一次」的守门断言，
  价值很高，删了或改成 `>= 1` 就是把一个真实的请求纪律检查拆掉。
- 推荐做法：按第 3 条用例的既有写法把窗口关掉（见 §6 方案 A），让它**任何时刻都稳定绿**。
- 在修好之前，基线口径应当写成：**日间 18 条；22:30–24:00 为 19 条**，并注明这条红是时钟造成的。

---

## 6. 修法建议（只写方案，未动手）

### 6.1 方案 A（推荐，改 1 行）

- **改哪个文件**：`work/inspect-garden-cycle.waterwheel-bucket.test.mjs`
- **改哪一处**：第 2 条用例（第 101 行开始）里的 `assignCycleEnv({ ... })` 调用块（第 108-117 行）。
  在 `WATERWHEEL_MAX_RECEIVES_PER_CYCLE: "1",` 这一行之后加一行：

  ```js
  WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0",
  ```

  并把第 186 行那条用例上现成的注释（第 204-207 行）改成两句共用说明、或复制一份过来。
- **为什么这样改是对的**：
  1. 用例的被测对象是「本地桶每收一次减 1」+「单轮上限 `WATERWHEEL_MAX_RECEIVES_PER_CYCLE=1`」，
     与「临期救急」是两条互不相干的判定。关掉窗口 = 把这一刻固定到 22:30 之前，语义完全等价。
  2. 这不是新发明，是**本文件第 3 条用例和 `waterwheel-switches.test.mjs` 已有的写法**，属于既有约定。
  3. 只动测试夹具，不动产品代码、不动产品默认值（默认仍是 90 分钟）。
- **改完怎么证明（一跑就能看出对错）**：
  1. 正常跑（**在 22:30 之后跑才有意义**，白天本来就绿，证明不了什么）：
     `bin\node\node.exe --test work/inspect-garden-cycle.waterwheel-bucket.test.mjs` → 应得 **4 通过 / 0 失败**。
  2. 强制把窗口打开再跑：设 `FAKE_NOW_MS` 为 23:33 的毫秒数，用 §8 的假时钟模块 `--import` → 应仍 **4 / 0**。
  3. 反向取证：把新加的那一行删掉，同一个假时钟立刻回到 **3 / 1** 且报 `2 !== 1`。
     （反向取证一定做，否则没法证明是这一行起的作用。）

### 6.2 方案 B（可选，收尾更彻底）

- **改哪个文件**：同上，`work/inspect-garden-cycle.waterwheel-bucket.test.mjs`
- **改哪一处**：在文件顶部定义一次
  `const WATERWHEEL_FLUSH_OFF_FOR_TEST = Object.freeze({ WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0" });`
  然后在文件内 4 处 `assignCycleEnv({ ... })`（第 27、108、196、247 行）里统一 spread 进去；
  第 3 条用例里原本手写的那一处（第 208 行）改成引用同一个常量（全文件目前只有这一处，第 207 行是它的注释）。
- **为什么这样改是对的**：这个文件只有水车一件事，4 条用例断言的都是「发/不发哪些水车请求」，
  全都不该受真实时钟影响。现在第 1、2、4 条用例都没固定窗口，只是碰巧在当前 mock 下没被触发，
  以后再加用例还会重复踩同一个坑。统一成一个常量，后来的人不会漏。
- **怎么证明**：
  1. 同 A 的三步；
  2. 额外跑 `work/inspect-garden-cycle.waterwheel-switches.test.mjs` → 应全绿；
  3. 带 `--test-name-pattern=runGardenCycle` 与不带 pattern 各跑一次，两次结果必须逐条相同。
- **不要做的事**：不要把这一项塞进 `assignCycleEnv` 的默认值里
  （`work/fixtures/cycle-test-helpers.mjs` 被另外 20 个测试文件共用，会改掉它们的语义）；
  也不要把产品默认值 90 改成 0。

---

## 7. 被推翻的旧结论（明确列出来，避免后面继续按错的走）

1. **「失败的是桶数量算错（第 174 行），不是收桶请求发了两次」——错的，正好相反。**
   实测 `storedBucketCount` 就是 1（第 174、179 行都通过），失败的是第 171 行的「recv 恰好 1 次」。
2. **「两种跑法（全量 / `--test-name-pattern`）同一个提交一次绿一次红，所以变量在跑法上」——不成立。**
   这个文件的 4 条用例名字**全部**以 `runGardenCycle ` 开头，所以 `--test-name-pattern=runGardenCycle`
   会选中全部 4 条，两种跑法对这个文件做的是**完全一样的事**，结构上不可能出现差异。
   实测 F5/F6 也证明：同一个假时钟下，带不带 pattern 结果逐条一致。
   那个「全量绿、验收集红」的观测，最可能是两次测量跨过了 22:30。
3. **「1c44a2d 把 settings 移进 `<outDir>/runtime/settings/` 导致桶状态路径对不上」——不是原因。**
   - 用当前测试文件（含这次改动）+ 假时钟 17:20 → 4/4 全绿，说明 settings 位置不影响。
   - 而且路径优先级本来就不会分叉：`work/waterwheel-bucket-state-model.mjs:66-81`
     `resolveWaterwheelBucketStatePath` 是 `if (statePath) return ...` 先说 —— env 的
     `WATERWHEEL_BUCKET_STATE_PATH` 优先于由 settings 推导，用例两处都显式给了 env。
4. **「`videoShareQuotaUnknown` / `videoShareClaimFailed` 和这条红有关」——无关。**
   这条用例把 7 个看视频开关全关了；第 2 次 recv 是「临期窗口放开每轮上限」造成的，与 share 无关。
   那两条日志是同一次运行里别的链路的噪音。
5. **「拿 `ac89963` 主文件回跑也红，所以和搬迁无关」——这条结论碰巧是对的，但理由记错了。**
   它红不是因为「代码版本」，是因为跑的时候也在 22:30 之后；临期清桶逻辑自 `b4e2d75`（12-04）就在了。

---

## 8. 复现方法（不需要改工作区任何文件）

1. 从 HEAD 导出主文件并改写相对导入（96 处 `"./x.mjs"` / `'./x.mjs'` → `"../../../..\/work/x.mjs"`，
   注意**有 1 处用单引号**，只替换双引号会漏）：

   ```powershell
   git show 84e0b1f:work/inspect-garden-dryrun.mjs > runtime/tmp/<目录>/dryrun-head.mjs
   ```

   ⚠️ PowerShell 的 `>` 会写成 UTF-16LE，要按 `utf16le` 解码后再改写成 UTF-8。
2. 把 `work/inspect-garden-cycle.waterwheel-bucket.test.mjs` 也复制到同一目录，
   把 `./garden-state.mjs`、`./waterwheel-bucket-state.mjs`、`./fixtures/cycle-test-helpers.mjs`
   改指回 `work/`；`./inspect-garden-dryrun.mjs` **保持不动**（与导出副本同目录）。
3. 假时钟模块（约 15 行，放同目录）：

   ```js
   const target = process.env.FAKE_NOW_MS;
   if (target) {
     const fixed = Number(target);
     const RealDate = Date;
     class FakeDate extends RealDate {
       constructor(...args) { super(...(args.length === 0 ? [fixed] : args)); }
       static now() { return fixed; }
     }
     globalThis.Date = FakeDate;
   }
   ```

4. 跑：

   ```powershell
   $env:FAKE_NOW_MS = [string]([datetimeoffset]::new(2026,12,9,17,20,0,[timespan]::FromHours(8))).ToUnixTimeMilliseconds()
   bin\node\node.exe --import ./runtime/tmp/<目录>/fake-clock.mjs --test runtime/tmp/<目录>/waterwheel-bucket.test.mjs
   # 17:20 → 4/0 绿；把时刻换成 23:33 → 3/1 红
   ```

5. 只用环境变量复现（更省事）：真实时钟下跑

   ```powershell
   $env:WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES='0'
   bin\node\node.exe --test work/inspect-garden-cycle.waterwheel-bucket.test.mjs   # → 4/0 绿
   ```

6. 实验目录跑完即删：`Remove-Item -Recurse -Force runtime/tmp/<目录>`（`runtime/` 已在 `.gitignore`）。

---

## 9. 未验证 / 存疑项（如实列出）

1. **「昨天 22:30 之后是否也红」没有历史读数可查。** 按代码逻辑应当同样红，但这只是推理，不是证据。
2. **另外 9 个测试文件同样开启了水车自动领取、也引用了 `gs.waterwheel.recv`，但没有固定这个窗口**：
   `heartbeat-and-water`、`water-and-wait-errors`、`water-baseline`、`water-authority-snapshot`、
   `water-lazysync`、`waterwheel-water-authority`、`waterwheel-video`、`gateway-sync-and-runtime-guards`、
   `heartbeat-status-refresh`。今晚 23:04 / 23:26 的全量读数里它们**没有**红，
   所以目前没有被触发；但**是否同样对时钟敏感，我没有逐个验证**。
   建议当作同类风险记进阶段二欠账，有空时用假时钟在 23:33 跑一遍这几个文件。
3. **本报告的所有「红/绿」都在本机时区 `Asia/Shanghai (+08:00)` 下测得**；22:30 这个边界随时区变。
4. **我没有动任何产品代码与测试文件**，方案 A / B 都只是建议。

---

## 10. 建议的后续动作

1. 按方案 A 改 1 行并做反向取证（成本约 5 分钟）。
2. 改完后回填 `known-red-baseline.md`：把「DI-4a 多出来的 1 条」更正为**时钟造成的**，
   并把验收集基线从「18~19 条」改回 **18 条**（22:30–24:00 期间跑出来的 19 条不算数）。
3. 把「另外 9 个文件没有固定临期窗口」记进阶段二欠账清单第 1 项（29 条既有红测试逐条定性）。
