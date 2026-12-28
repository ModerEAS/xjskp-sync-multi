# 安全巡检与查询输出：白名单与错误投影

Status: Frozen
日期：2026-12-28
授权：task-255 rev14；用户已授权直接实施，由 lead 复核后整合提交。

## 背景
运行健康巡检、官方版本查询和停止请求读取会把日志内容、路径、账号目录或原生异常直接送到终端。敏感值进入会话轨迹后无法收回；silent runtime 与真实账号不属于本任务范围。

## 目标
- 落一个纯函数输出边界：只产生按命令域固定的键、枚举和受控计数；错误仅输出固定类别/码。
- 巡检的文本与 JSON 输出均不回显日志路径、账号或目录、原始 err/error 值、未识别 detail。
- 官方版本查询的 HTTP、文件、选择档案、响应校验等错误不再携带原始消息、响应正文、路径或堆栈。
- 停止请求读取失败时只打印固定错误类别和码；负向测试用合成哨兵验证无原值。
- 所有测试只用临时合成数据和哨兵，不访问网络、不读取真实 runtime、不运行巡检或其他业务。

## 非目标
不改健康判定阈值、检查项目、请求或控制协议、停止文件格式、账号/实机状态、默认开关、依赖。本轮不实现日志内容洗消、真实日志清理和其它 CLI；log-retention、利润分析在第二批补充范围中单独授权。

## 输出契约
- projectOperatorError(error) -> {ok:false,error:{category,code}}。category 为固定枚举；只识别本模块创建的安全错误、白名单文件 errno 与超时，其余为 unknown/UNKNOWN。不得读用 error.message、stack、cause、path。
- makeSafeOperatorError(category,code) -> OperatorOutputError；message 与 stack 只有固定类别/码，不含运行路径。
- projectOfficialVersionResult(result) -> 仅 {queriedAt,source,gameId,appId,appName,appVersion,packageUrl}，缺失字段不补造，任何额外键（含秘密）被丢弃；成功输出继续沿用原顶层对象。
- projectHealthReport({checks,cycles}) -> {ok,summary,checks,cycles}；checks 只留 id/status；cycles 只留有限非负整数的已知计数字段。未知检查项目映射为固定 report.unknown/FAIL，未知状态映射为 FAIL。其余字段全部丢弃。
- formatHealthReportText(report) 只能渲染已投影报告与固定标签；不接收原始 checks/日志。
- 版本查询 CLI 失败向 stderr 写 projectOperatorError 的 JSON，退出码 1；成功 stdout 写投影后的版本结果。
- 巡检：缺失/不可读日志走固定文本与退出码 2；文本和 --json 只消费投影后的报告。不打印 --log 或 --profile 原值。

## 风险与边界
白名单是输出层保护，不替代权限隔离；代码所有者仍不得将真实原值放入测试、示例或文档。改写错误消息可能影响依赖原文案的调用方；仓库内已查仅测试断言原文案，需同步更新。

## 第二批补充范围（task-255 rev18，2026-12-28）
- 授权目标：work/log-retention.mjs 与 work/analyze-customer-order-profit.mjs 输出脱敏；复用现有安全模块，仅必要兼容扩展错误码白名单。
- log-retention：成功 stdout 保持原有 JSON 结果字段（keep/total/keptCount/deletedCount/deleted，仅符合日志文件名规则的 basename，不含目录）；失败 stderr 只写安全错误投影 JSON，退出码 1 保持；非法 keep 映射为 input:INVALID_INPUT，失败不再输出原始 message/stack/路径。
- analyze-customer-order-profit：成功 stdout 仅输出白名单报告，移除 outputPath 及 inputs.*.file，dataVersion 只保留短十六进制或 null；业务结果中的计算字段保持同一结构；失败 stderr 只写安全错误投影 JSON，退出码 1。不兼容配置映射为 input:INCOMPATIBLE_DATA_CONFIG。
- 第二批边界：不改计算/检查/删除策略、默认阈值、输入格式或依赖；不联网、不读真实 runtime；不改首批已提交文件，除安全模块错误码白名单做向后兼容的追加。
