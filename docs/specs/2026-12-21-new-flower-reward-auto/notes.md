# notes：自动补领已成熟的新花培育奖励（task-123）

- 实机已证回包键：`taskTot/cultivateTot/collectRwdTot/roadGrow/usrStatsTot`，无 `$usrTot`；responseHasUsrTot=false。请求受理后下一轮同步 23008 由 status=1→2。
- 同轮 share7：真实回包带 cultivateTot 已把 23008 变 status=2，同轮 share7 发出 1 条 awarded=true；次轮 0 条。不做本地投影，若未来回包不带更新账本就等下一轮，避免被拒永久损失。
- 经验归类保持 none：回包无 $usrTot，未观察到直接经验道具；若后续看到经验，改 conditional 并补估算。
- 默认开启（用户要求自动补领；纯到达型），仅 env AUTO_CULTIVATION_RECV=0 关闭；无新增账号设置键；实机通过后 REAL_MACHINE_VERIFIED=true。
- 失败/结果未知冷却 30 分钟；每朵花尝试过永不再发（含 pending 恢复）；单轮最多 1 条；账本未知/关闭零请求。
- 打包保留：RUNTIME_DIRS_TO_PRESERVE 已加 system/cultivation-recv-rewards 与 system/cultivation-share-rewards，避免重打包丢账本（测试见 work/system-package-plan.test.mjs）。
- 实机前观察到的状态漂移：23007 已被更早运行处理（status=2/isRecvShareRwd=1/claimed），23008 是真正待领；实机前还发现一个在跑的旧循环，已先停掉。说明长任务并行期间需在发请求前重新读取状态，不能依赖旧快照里的候选编号。
- 范围限制：两轮 once 的其它自动化动作仍照常执行，资源变化不全归因于本模块；主线 42 的独立推进、recv 是否另给直接道具未能在本轮证实。