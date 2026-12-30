# 任务（2026-12-30 r100，离线）

- [x] T1 只读定位 `classifyVideoShareFailure`、`videoShareClaimCooldownUntil`、share13多ext、礼包8 `freeGiftbagCache`/失败返回值忽略/enter路径；向 lead 报方案确认最小范围。
- [x] T2 先写失败测试：纯解析/调度；视频11/14实走首次10m→1h→6h→24h封顶、跨新state重启、成功重置；13同invocation只计一次；换码/非结构化不持久；坏账本/写失败；礼包8真实失败路径含旧cd下限、重启拦截、后续增长、成功清除、非结构化保持。实现前红为缺模块1 fail/exit1。
- [x] T3 新增纯调度+原子持久模块、自动化state新Map、视频节流接线；保留旧10分钟导出值和非结构化语义。
- [x] T4 礼包路径最小接线：用返回值区分成功/结构化失败，旧缓存作下限、追加持久gate与安全枚举日志；只增最小注入点供确定性离线测试，不改正常默认路径。
- [x] T5 跑新测、原视频/额度/水轮/礼包相关回归、package-green、typecheck/check/diff；修回归并记录数字。
- [x] T6 写五份文档：实机证据标为 lead 提供、5201语义未知、方案/降级/残余风险/未实机声明。
- [x] T7 读 lead 实机 enter 残留与当前礼包路径，限定补丁仅 enter 前门控：启用且额度过滤后的剩余 shareIds 全部处于未到期/不可用结构化未知退避才跳过；不把普通 shop cd/普通额度/非结构化失败当依据。
- [x] T8 先更新旧 enter 期望并追加红测：全启用活跃、部分可行动、额度 blocked 与启用集合、legacy 保守、坏账本24h不可用/到期恢复；13 tests / 9 pass / 4 fail / exit1。
- [x] T9 实现最小前门控与脱敏 skip 日志，13/13 转绿；跑相关回归90/90、typecheck/check/diff，并更新同 spec/acceptance/progress/notes；不 live 不 commit。
- [x] T10 复核 lead 对 77fd7f9 的实机反证：8/15开关都true但静态只有share8真实候选，首版误等永不存在的15退避；确认只修候选集合、不靠增请求或放宽安全。
- [x] T11 先红：新增2项真实默认设置复现（8/15启用、付费/无效15诱饵、实际仅8→skip0；配置加真实free15→enter1只试15），以及零实际启用候选不空集全退避、保留旧enter不越权；在77fd7f9上15 tests/13 pass/2 fail/exit1。
- [x] T12 用已加载 shopGiftbagConfigRows + isFreeGiftbag/id正整数按真实静态候选∩剩余enabled判定；修正后15/15、相关92/92、typecheck/check/diff绿，更新五份文档；修正版未live未commit。
