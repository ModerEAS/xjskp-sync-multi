# 任务
- [x] T1：新增安全输出纯函数与回归测试，覆盖错误投影、版本白名单、巡检报告白名单。
- [x] T2：接入 monitor-run-health 文本/--json与日志读取失败边界，保持退出码语义。
- [x] T3：接入 official-game-info、query-official-game-version、automation-stop，并更新现有测试。

验收方式：目标 node --test 与类型/语法门禁通过；负向测试只用合成哨兵。
