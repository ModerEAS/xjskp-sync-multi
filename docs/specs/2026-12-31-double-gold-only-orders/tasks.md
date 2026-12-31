# 任务（r128）

- [x] T1 读手册与只读审计四类入口、阈值、时间与日志证据（含第二半视频续期日志抽取）。
- [ ] T2 写新失败测试（四类红）。
- [ ] T3 顾客订单门控 + `waitingDoubleGoldCount`。
- [ ] T4 居民普通订单门控 + `waitingDoubleGoldCount`。
- [ ] T5 宫廷默认强制门控（调用方/env/状态日志一致）。
- [ ] T6 花架仅拦收金币、制作/上架准备继续。
- [ ] T7 四个固定 step skip 日志与脱敏测试。
- [ ] T8 更新被新需求推翻的旧测试并跑目标/相邻测试。
- [ ] T9 typecheck/node --check/check 门禁与文档收尾。

非目标（明确不动）：视频续期阈值/退避/请求频率；真实播放；旧 env 续期旁路；`work/inspect-garden-dryrun.mjs`（integrator 专属）；账号/settings/runtime。