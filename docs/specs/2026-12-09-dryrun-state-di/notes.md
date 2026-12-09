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
