# DI 化 NOTES

## 1. 命名风险：`automationState` 与主文件的 `refreshCycleState` 无关（2026-12-09 DI-1）

- **发现**：lead 复核时指出，主文件里早就有一个局部函数 `refreshCycleState`（作用是「刷新同步数据」，
  `const refreshCycleState = async (errorStep, currentSyncValue, fn) => runCycleStep(...)`，被调用 **10 次**），
  而 spec 里原本把我新建的状态对象叫 `cycleState` —— **两者只差一个词，语义完全无关**。
  将来极容易改错：有人在 `refreshCycleState` 里以为手上有 state，或者反过来。
- **决定：改名**（不是加注释了事）。成本对比：改名前只有 3 处引用；DI-2 到 DI-6 做完会变成几十处；
  而 `refreshCycleState` 在主文件里是 11 处（1 定义 + 10 调用），是高频名字，越晚改越贵。
- **改成了**：
  - 模块 `work/automation-state.mjs`（原 `cycle-state.mjs`，已删）
  - 工厂 `createAutomationState()`（原 `createCycleState()`）
  - 实例 `automationState`（原 `cycleState`），仍在主文件模块求值期创建一次
  - 类型 `AutomationState`（原 `CycleState`）
- **两个新文件头部都写了「与 refreshCycleState 无关」的说明**（`automation-state.mjs` 与 `benefit-box-line.mjs`）。
- **改名后复核**：主文件里 `cycleState` / `CycleState` / `cycle-state.mjs` 精确匹配 **0 处残留**；
  `refreshCycleState` 仍是 **11 处**（1 定义 + 10 调用），未受影响。
- **教训**：给状态对象起名时，先 grep 一遍主文件里已有的近似名。`state` 这个词在主文件里已经很多了。

## 2. 测试夹具的响应形状（DI-1 写用例时踩到）

- `requestSync` 内部用 `washResponse(raw)` 解析响应，而 `washResponse` 读的是**协议原始形状** `{ v, d, m }`，
  **不是** `{ value, dsName }`。第一版用例写的是 `{ dsName: "G.ISyncData", value: sync }`，
  结果 `washResponse` 拿到的 `value` 是 `undefined` ⇒ 同步包没更新 ⇒ 同一轮里宝箱反复可领，用例红。
- **正确写法**：`{ v: sync }`（需要 dsName 时加 `d`，需要错误时加 `m`）。已在用例里加注释说明。
- 这个坑以前在别处也踩过（`collection-state.test.mjs` 等用的是 `{ value: ... }`，因为它们测的是纯函数、
  自己解析响应；一旦走到 `requestSync` 就必须用协议原始形状）。

## 3. 写回型状态不能解构（DI-2 每日任务）

- `benefitBoxFailureUntil`、`orderMilestoneFailureUntil` 只被 Map 的 `get/set/delete` 方法读写，
  所以 `const { xxxFailureUntil } = state;` 解构是安全的（拿到的是 Map 引用）。
- 但 `dailyTaskEnterAttemptAtMs` 是**一个数字**，函数里既有读也有**整体赋值**。
  写成 `const { dailyTaskEnterAttemptAtMs } = state;` 会让后面的写回变成「给常量赋值」⇒ 运行期 TypeError。
- **正确写法**：只有需要写回的字段保留完整路径 `state.dailyTaskEnterAttemptAtMs`，其余照常解构。
- 代价是这一批的差异行数从 1 变成 4（签名 + 1 行解构 + 读改 1 行 + 写改 1 行）。
- **给后续 DI 批的判据**：搬状态前先问一句「函数里会不会**整体赋值**这个字段」。
  会 ⇒ 保留 `state.x` 全路径；不会（只调方法）⇒ 可以解构。两种都符合「只改取状态的方式、不改逻辑」。

## 4. DI-2 里发现但不改的原设计（§18.4 记录）

- **每日任务面板进入失败不写冷却**：`catch` 里只 `console.log({ step: "dailyTaskEnterFailed" })`，
  回写 `state.dailyTaskEnterAttemptAtMs` 早在发请求**之前**就做了，所以下一轮只靠 5 分钟节流挡，
  没有 10 分钟冷却。看起来像漏写，但改它等于改请求频率 ⇒ 属于行为改造，不是搬迁。**本批只记录，不改。**
- **里程碑失败冷却只在「领取」失败时写**，进面板失败不写（同上道理，同一次调用里进面板失败会直接走 `entered=false` 分支）。
- 两处都建议在后续「请求纪律」专项任务里单独评估，别塞进 DI 批。
