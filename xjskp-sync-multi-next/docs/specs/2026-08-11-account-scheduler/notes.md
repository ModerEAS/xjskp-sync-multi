# 实施备注

风险分类和后续执行顺序见 [risk-disposition.md](./risk-disposition.md)，第 6 项前的代码边界见 [item5-change-boundary.md](./item5-change-boundary.md)，301 证据链见 [flower-upgrade-301-diagnosis.md](./flower-upgrade-301-diagnosis.md)。

- 当前一个账号对应一个 Worker，因此调度器放在账号会话内即可自然隔离；不得使用模块级全局 Map 代替会话所有权。
- 现有 `AccountCommandGateway` 已串行化账号命令并持有最新 `syncValue`，本项复用它作为账号内状态权威，不再建立第二份可写业务状态。
- `refreshStatusSnapshot` 已覆盖 `lazySync`、土地、庄园土地和水车状态，可作为空闲阶段共享权威快照刷新器。
- 低频模块只接入经现有状态可容忍延迟的扫描；核心土地与订单链路暂不改顺序。
- 调度器状态只在账号 Worker 会话内持久；Worker 重启后低频模块会首轮重新执行，这是本项的预期恢复语义。
- 状态产物仍按 5 秒写盘以保持控制台兼容，降低的是游戏接口请求，而不是状态文件写入频率。
- 真实日志的后续窗口会包含 30 秒权威刷新和 60 秒心跳，因此单窗口请求数会在 5～11 间波动；按多窗口均值验收，两账号分别下降 83.6% 与 81.4%。
