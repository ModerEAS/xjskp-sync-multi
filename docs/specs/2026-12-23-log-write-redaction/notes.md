# 备注与风险（日志写端脱敏，2026-12-23）

## 实现说明

- 统一脱敏逻辑集中在 `work/system/privacy-redaction.mjs`，三个写端只调用 `redactLogText()` / `createLogTextRedactor()`，避免分散复制正则。
- 复用既有 `maskUid`、`maskPersonalString`、`maskPlayerText`、`maskPath`、`scrubString` 与字段常量；新增规则仅补齐日志常见形态：转义 JSON 字段、util.inspect 展开对象、请求头、URL 查询参数、手机号、带空格用户名路径、`accId`/`aid` 等日志别名。
- 保留排障信息：键名、普通字段、非敏感查询参数、计数器/长度字段（如 `gwTokenLen`、`tokenCount`、`landId`）不遮掩；日志按行保持换行与行数。
- 轮转写入器使用 `StringDecoder` + 按行缓冲：跨越 stdout/stderr 分片的 token/路径不会被分片绕过；`settle()` 会刷出未以换行结尾的尾行。`createRotatingLogWriter` 的既有轮转/保留测试通过。
- 登录桥只在写 `bridge.log` 处做流式脱敏；状态文件、二维码、凭据写回行为与读取接口改动均未涉及。

## 风险与待确认

- 行为细节：日志写入器现在会等换行或 `settle()` 才落盘未完成行；正常退出会 `settle()`，但若整个父进程异常崩溃，正在缓冲的未换行尾段可能丢失（旧行为会立即写入分片）。完整行日志不受影响。
- 自由文本中未带键名的昵称、未带 Bearer/字段上下文的不透明凭据无法可靠识别；只能覆盖结构化字段、常见请求头/查询参数/Bearer/手机号与绝对路径模式。
- 历史日志未脱敏且未改动；解除历史风险需用户明确授权后另行处理。
- 未做真实 runtime 文件扫描、未实机运行、未启停 43722、未连账号或发 HTTP/游戏请求；全部验证使用假值与临时目录。
- 既有回归中有测试自身向 stdout 打印假数据（非本次新增）；本次测试与源码未使用真实值。
