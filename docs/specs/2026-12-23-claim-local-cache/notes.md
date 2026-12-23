# 风险与备注（2026-12-23）

- 未实机：所有结论来自代码阅读与单测，真实服务端 `gs.orderFlower.recvOrderRwd` 回包/同步滞后时长与 `cntMap.rTime` 跨日切换时点未实测。
- fail-closed 取舍：订单里程碑账本文件缺失/损坏会隔离当前服务端日，不发 enter/领取，直到下一服务端日；这会把缓存丢失当天尚未领取的里程碑推迟甚至损失，但避免重复领取。
- 服务端日键未知（cntMap 为空/损坏/无今日 rTime）时不使用旧账本拦截；此时本来也无可领计数，enter 刷新后若获得日键会重新对齐。
- 新花领取/分享：文件缺失仍按首次运行空账本处理（否则新号永远无法首领）；仅损坏 fail-closed（state-invalid）。它们的 pending/attempts/cooldown 持久化与重启防重原本已具备。
- 订单里程碑账本依赖运行环境提供 `PROFILE_SETTINGS_PATH` + `PROFILE_ID`（process-manager-env 会注入）或 `ORDER_MILESTONE_STATE_PATH`；若两者都没有，仅退回既有内存行为，不落盘。
- 本次未改 dryrun 主文件（新账本路径由 order-milestone-line 从环境解析）；未新增账号设置键；未改档位/奖励逻辑。
- 全量测试由 lead 执行；本任务目标测试与 check-all 均通过。
