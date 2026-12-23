# 验收记录（日志写端脱敏，2026-12-23）

## 自动验收

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| 直接日志 tee 写入前脱敏、普通日志保留 | 通过 | `work/log-write-redaction.test.mjs`：假 token/Bearer、JSON 账号/昵称/路径/token/cookie 写入临时 `auto-plant-*.log` 后断言原值不出现，普通行逐字保留，行数一致 |
| process-manager 日志落盘脱敏、分片不绕过、尾部 settle | 通过 | 同一测试文件：`createRotatingLogWriter` 接收跨字节分片（含中文）后断言敏感原值不出现、中文与普通行保留、未带换行尾行在 `settle()` 后落盘 |
| 登录桥 `bridge.log` 写入脱敏 | 通过 | 同一测试文件：假子进程 stdout/stderr 经服务写入 `bridge.log`，断言账号/昵称/路径/token/Bearer 不出现、普通行与 `child exit: 0` 保留 |
| 含空格用户名绝对路径（假值）脱敏 | 通过 | 同一测试文件：`redactLogText` 对假 Windows/POSIX 用户目录替换为 `<本机目录>` 占位并保留文件名 |
| 既有排障字段与计数器保留 | 通过 | 测试断言 `step`、`iface`、`count`、`gwTokenLen`、`tokenCount`、`landId`、`mode=normal`、`remark=ok` 等普通字段保留 |
| 既有相关回归不退化 | 通过 | `node --test` 19 个相关测试文件：138 通过 / 0 失败（含 `runtime-artifact-*`、`log-retention`、`system-process-manager*`、`alipay-login`、`system-privacy-enforcement`、`status-content-redaction`） |
| 语法与类型门禁 | 通过 | `& 'bin\node\node.exe' tools\check-all.mjs`：退出码 0，语法 696 文件通过，类型致命项 0 |
| 不触碰历史日志/运行服务/账号 | 通过（流程约束） | 全程未启动/停止 43722、未连接账号或发游戏/HTTP 请求、未读取或改写 runtime 历史日志；测试只用临时目录与假值 |

## 未验证 / 边界（不计为通过）

- 实机运行日志抽样验证：本次按约束不做实机/账号/43722 操作，未运行 loop/once；仅离线假值与既有测试验证。
- 历史 `auto-plant-*.log` / 历史 `bridge.log` 内既有内容：未读取、未修改，仍可能含脱敏规则上线前的数据，需另行获授权清理。
- 非受管写入端（外部重定向、第三方程序/脚本自行写盘、手工复制）不在本次控制范围。
- 自由文本中不带字段名的昵称/无上下文的不透明 token 无法可靠识别，未承诺脱敏。
