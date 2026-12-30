# 任务（2026-12-30 r100，离线）

- [x] T1 只读定位 `classifyVideoShareFailure`、`videoShareClaimCooldownUntil`、share13多ext、礼包8 `freeGiftbagCache`/失败返回值忽略/enter路径；向 lead 报方案确认最小范围。
- [x] T2 先写失败测试：纯解析/调度；视频11/14实走首次10m→1h→6h→24h封顶、跨新state重启、成功重置；13同invocation只计一次；换码/非结构化不持久；坏账本/写失败；礼包8真实失败路径含旧cd下限、重启拦截、后续增长、成功清除、非结构化保持。实现前红为缺模块1 fail/exit1。
- [x] T3 新增纯调度+原子持久模块、自动化state新Map、视频节流接线；保留旧10分钟导出值和非结构化语义。
- [x] T4 礼包路径最小接线：用返回值区分成功/结构化失败，旧缓存作下限、追加持久gate与安全枚举日志；只增最小注入点供确定性离线测试，不改正常默认路径。
- [x] T5 跑新测、原视频/额度/水轮/礼包相关回归、package-green、typecheck/check/diff；修回归并记录数字。
- [x] T6 写五份文档：实机证据标为 lead 提供、5201语义未知、方案/降级/残余风险/未实机声明。
