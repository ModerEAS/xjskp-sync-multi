# Acceptance

Status: Frozen

## 自动验收

- [x] 已关闭 WebSocket 上的请求立即失败。
- [x] 请求超时后从 `pending` 删除并清理定时器。
- [x] socket `close/error` 清理全部 pending 请求。
- [x] 等待期状态刷新遇到 WebSocket 错误时抛给外层重连。
- [x] 普通非连接类状态快照错误仍可记录后继续。
- [x] 第一次重连失败、后续重连成功时继续运行。
- [x] 重连使用退避而不是连续立即请求。
- [x] worker 进度消息能够更新最后进度时间。
- [x] 超过阈值无进展时 worker 被判定为 `stalled`。
- [x] 网络/卡死错误且期望状态为运行时自动重启。
- [x] 用户停止后不自动重启。
- [x] 会话失效、经验保护、凭据/区服错误不自动重启。
- [x] 同一账号不产生重复 worker。
- [x] 多账号恢复不突破最大并发限制。
- [x] 控制端重启后恢复期望运行的循环账号。
- [x] `npm run check` 通过。
- [x] 相关定向测试通过。
- [x] `npm test` 通过，或如实记录与本任务无关的既有失败。

## 人工验收

- [x] 在独立测试包中于等待期状态刷新阶段注入一次性 WebSocket 关闭，账号在同一 worker 内完成重连并继续上报进度。
- [x] 保持 WebSocket 不可用超过重连窗口，控制台显示 `network/ws-timeout` 和退避恢复状态。
- [x] 解除 WebSocket 故障后无需人工点击，管理器自动重新上线并完成后续循环。
- [x] 点击停止后观察超过首个自动恢复周期，账号保持停止。

## 当前结果

全部自动验收通过：`npm run check` 通过，完整测试 694/694 通过。

独立测试包已在端口 43840 使用真实账号完成 WebSocket 边界故障验收：

- 一次性关闭后，同一 worker 记录 `wsReconnectStart`、`gsReconnectLogin`、`cycleRefreshAfterReconnect`，并继续上报进度。
- 持续不可用时，客户端五次重连耗尽后以 `category=network`、`reason=ws-timeout` 退出；管理器保持 `desiredState=running` 并连续进入退避重启。
- 解除故障后，管理器在第 4 次恢复尝试自动拉起新 worker，完成 `cycleSummary`，未人工点击启动。
- 用户停止后退出分类为 `operator/user-stopped`；等待 8 秒后仍为 `runningCount=0`、`recoveryPending=false`。

受 Windows 权限限制，未能创建临时出站防火墙规则，因此采用仅存在于测试包副本中的 WebSocket 故障注入；该方法验证的是与 03:00 故障相同的应用层连接关闭/持续不可用路径，不代表完成了整机物理断网测试。测试钩子没有进入正式源码。

验收后端口 43840 已关闭；正式 43722 服务已重载新代码并恢复冯安雁账号循环，当前为 `ready/running`、`desiredState=running`、`recoveryStatus=running`。
