# 验收（r100 离线，含 enter 前门控补丁）

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 5201语义未知，不称活动结束/永久失效，不当成功或终态 | 通过（文档/实现边界） | 实机仅引用 lead 证据；官方码表缺项；只升退避不改成功账/奖励 |
| 仅结构化数字未知码进入递增；非结构化仍10m且不持久 | 通过（自动） | 新测纯解析/非结构化视频/非结构化礼包；原70项基线仍全绿 |
| 视频首次10m；同码1h→6h→24h封顶、到点允许恢复 | 通过（自动） | 新测 share11/14 实走节流每档请求数/untilMs；share13两ext同invocation count只+1 |
| 跨进程重启继承退避并保持请求为零/到点恢复 | 通过（自动，临时文件与新 state 模拟） | 新 state + 同一临时账本目录：10m、1h、6h、24h前零请求；成功后文件清除重计首次 |
| 换码重置、成功/终态清、5201不计成功额度 | 通过（自动） | 纯调度换码；视频真实stub与礼包stub `confirmedTotal=0`；成功清map/file |
| 坏账本保守且可恢复；写失败内存不降档 | 通过（自动，进程内） | 损坏文件24h零请求且不覆盖，到点成功清；坏目录写失败记录升到count4/24h/标记并继续拦截 |
| 礼包8真实失败路径覆盖；原shop cd不缩短、活跃未知退避同进程/新state连enter零请求、到期恢复、后续6h/24h增长、成功清 | 通过（自动） | `claimFreeGiftbagsOnce` + 注入stub request/临时配置：首expiry=max10m,cd；10m同state与模拟重启新state均enter0/share0；到期enter1/share1后count2；第3/4次6h/24h；成功清 |
| 礼包非结构化失败原语义保留，普通shop缓存不作enter门控依据 | 通过（自动） | 新测 socket hang up/timeout：不写共享streak，不建目录；同进程原shop缓存仍挡share8但enter1；新state仍可立即试并enter1 |
| enter门控仅在本轮已启用且未被额度门控的shareIds全部未到期/不可用时跳过；任一可行动仍探测 | 通过（自动） | 启用8/15全活跃：新state与零请求skip日志；仅8活跃15可行动：enter1且只尝试15成功；legacy env保守仍探测；见`r100-enter-red.tap`4红与`r100-enter-related-green.tap` |
| 额度本身不成为新跳过理由；移除额度blocked后仍按剩余启用集合判断 | 通过（自动） | 15额度耗尽且8活跃→剩余仅8全部受阻才enter0；无未知退避时同配额只发enter并仅为8发share8，15由原额度门跳过 |
| 坏账本degraded为不可用退避：未到期不探测enter/share，24h边界恢复一次并修复/清除 | 通过（自动） | 礼包坏文件：t0及24h-1零calls且不覆盖；24h边界enter1、share8一次失败后原子重写有效count1账本；视频坏账本原测保留 |
| 不改正常成功路径/奖励默认/额度/最小间隔；不增默认启用开关 | 通过（自动+diff review） | 成功测试同前；只加目录override可选、没有改setting默认；新模块登记package-green |
| typecheck / npm run check / git diff --check | 通过 | 见progress.md；typecheck 4116诊断/忽略4110+6/致命0/基线0 exit0；check语法782文件exit0；diff-check exit0 |
| enter补丁实机复验/部署/启停/commit | **未执行（本轮禁止）** | 实机证据是 lead 对基础退避版本的观察（已见c1–c18 enter残留）；enter门控补丁仅离线绿色，待lead另批部署与观察，不把旧实机结果当补丁验证 |
