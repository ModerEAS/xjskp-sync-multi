# 方案
1. 先写规格与合成哨兵测试；失败后新增 work/system/safe-operator-output.mjs。
2. 纯模块提供固定错误类别/码映射、健康报告/文本投影、版本元数据字段白名单；默认丢弃未知字段并 fail-closed。
3. monitor 只在边界调用投影函数；文本渲染不再拼 detail、账号或路径；读取失败统一固定错误。
4. 官方查询用安全错误构造，HTTP 只取状态码，fetch/响应读取异常映射为固定网络或响应码；CLI 成功/失败都走白名单。automation-stop 读取失败只记录投影后的类别/码。
5. 类型门禁 -> node --check -> 三组目标测试 -> 更新验收与回报 lead。不得 git add/commit/push。
