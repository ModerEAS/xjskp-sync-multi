# 保护状态 GET 一致快照修复 notes

更新：2026-12-28（回合70，task-228）。

## 设计说明

- 旧路径：GET 新建 guard（构造时 `readDisk()` 已经读过一次 pending）后再逐字段调用 getter；`getState`/`getPendingSettlement` 独立读盘。`readDisk` 会把非自有 pending 在内存投影为 invalid 但缓存 `lastDiskText`；pending 随后被 worker 清掉时，下一次同文本读不重新解析主状态，于是可留下 `invalid=true` 而 `pendingSettlement=null`。
- 新路径：`getObservationSnapshot()` 先读取同批 pending/rearm/recovery 原始值，再用 `readDisk(capturedPending, true)` 强制按当前主状态文件重算一次投影；返回 `pendingSettlement` 就是用于 invalid 推导的同一对象。`forceReload` 也避免新 guard 构造期瞬时 pending 视图污染本次快照。
- 未改动旧 getter 与判定：普通 `readDisk()` 无参路径时序相同；`getState()`/`getPendingSettlement()` 等不调用快照入口。`getObservationSnapshot()` 无写盘调用。
- 所有权语义保留：若在登记 owned 的同一 guard 上调用，新入口沿既有 `applyPendingSettlement` 所有权分支，不把自有 in-flight pending 强行标 invalid；该入口只供 GET 新建的观测 guard 使用。

## 风险与边界

- 这里的一致是「单次观测调用的字段一致性」：同一次读取内各文件各一次，但无跨进程锁，worker 仍可能在两次同步读之间改盘；不承诺跨文件线性化或事务快照。不得据此放宽 invalid/breached 的 fail-closed 判定，也不把响应当作写入依据。
- 持久无效态不被清除（新测3）；构造期由 pending 派生的瞬时 invalid 在快照重读后可回到持久正常态（新测2），这是重算同一快照，不是自动修复持久状态。
- 三条既有失败为仓库已登记红基线，非本改动新增；未运行全量久慢测试。
- 测试只在系统临时目录构造哨兵状态并注入文件系统读，未读真实 runtime/账号值；新测5 临时替换 `fs.readFileSync` 并在 finally 恢复与关闭 fixture，未连游戏账号或启停控制台。

## 未做/待决

- 未改 pinOp/自动重试、未改结算/guard 判定、未实机、未加额外诊断字段或 HTTP 形状字段。
- 如需更强一致性，应另立任务设计快照钟/序号或进程间协调，不能把本修复当安全判定依据。

