# 记录与不确定点（删除账号）

## 已确认口径（Frozen）
- 删除时运行时产物**归档**到 `runtime/system/account-delete/archive/<operationId>/<profileId>/<kind>/`，账号记录本身删除
- 正在运行的账号**先自动停止**再删除；停止/静止探测有超时兜底

## 已查实的坑

### 1. profile 串行队列自锁（已修）
删除处理器在 `profileOperationCoordinator.runCanonical()` 内调用 `runner.stop()`，而 `runner.stop` 会经 recoveryCoordinator 重入同一 profile 的队列 → 自锁；`/api/profiles` 读接口共享该队列 → 列表一起挂死。
修复：stop 移出队列 + 三级超时。**教训：协调队列内的任何调用都不能再进入同一队列，单测要能覆盖"重入"场景。**

### 2. 归档布局
目录型产物会保留自身名字：`archive/<opId>/<profileId>/status/<profileId>/garden-status.json`（不是 `status/garden-status.json`）。人工找回时注意层级。

### 3. 全局列表接口的可用性依赖 profile 队列
删除不再自锁，但若未来任何 coordinated 操作卡住，`/api/profiles` 仍会跟着挂。建议后续：列表读取走无队列快照，或给队列加看门狗。

## 残余风险（未修，建议单独立项）
1. `process-manager.mjs` 的 `waitForExit(run)` 无超时：删除路径已被 15s 兜住，但 `/api/profiles/:id/stop`、批量停止、shutdown 等其它调用方仍无超时
2. `reset` 路由的 `assertProfileResetQuiescent` 同样调用无超时的 `runner.snapshot()`，且在同一协调队列内
3. 前端对 409/503 新错误码的提示未做真实浏览器点击验收（静态测试已过）
4. 整体 60s 超时会释放队列，但底层操作理论上可能仍在跑（journal 可续做/幂等，正常路径 0.5~0.8s）

## 环境备注
- 本机 PATH 曾无 `node`；项目自带 `bin\node\node.exe`（v22.22.2）可用于跑测试
- 改 `server.mjs` 后必须重启控制台；前端静态文件实时读盘，刷新页面即可
- 控制台重启方式：受管后台任务 `bin\node\node.exe work/system/server.mjs`（cwd=项目根）；不要用 Start-Process（会被回收）
