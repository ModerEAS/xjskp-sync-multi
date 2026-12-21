# 备注与风险（task-131）

## 脱敏覆盖
- 状态文档（HTML/MD/JSON 及 summary 内字段）：账号/账号标识/历史账号、他人 UID/昵称/玩家显示名（如社团/雇佣玩家列）、路径字段（path/dir/folder 等）与绝对路径兜底、token/secret/cookie/credential/password 等、14–16 位数字与 UUID 兜底。
- artifacts：garden-status.html / garden-status.md / garden-status.json、order-status.json、logs/*、team-orders/*.html。JSON 解析后递归脱敏再序列化；HTML/MD 在保留标签/标题/表格的前提下只替换敏感文本。
- `/artifacts` 日志正文：文本脱敏后下发；磁盘原文件不修改。
- 操作日志：`action-log-service.mjs` 的 raw 文本经同样脱敏；HTTP `sendJson` 的现有安全语义不变（API 响应中 raw 仍不返回）。

## 兼容性
- 状态 JSON 的字段名与结构不变；等级、计数、布尔、列表等业务字段保留。敏感数值（如劳动 UID）可能变为带 `****` 的字符串，依赖精确数值的读取方需要按脱敏值处理；页面展示与判定用途不受影响。
- 旧的 HTML/MD 仍按原内容类型（HTML 为 text/html；新增 Markdown 路由为 text/markdown）返回，布局不整段替换。
- 状态页 HTML 的档案 id：新写出文件保存掩码占位，通过 artifacts 下发时替换为仅当前服务进程可解析的不透明句柄（服务器重启会重新生成）；若直接从磁盘打开新 HTML，页面计数/样式仍可用，但自动刷新生命周期轮询可能因无有效句柄而停用。

## 追加教训（task-132）
- 通用字符串层不要按格式（如 UUID）无差别掩码：关联 ID（settingsEpoch、owner identity、step 等）被掩后会破坏接口契约与 428 预条件判断。UUID 只在账号/UID/token 等敏感字段语义里处理；非敏感关联 ID 保留原值才能保证功能可用。

## 未覆盖 / 风险
- 未改上游日志写入端（dryrun/worker 等），磁盘旧日志以及未来写入端仍可能保留原始标识；本次只在 `/artifacts` 与 action-log 读出口脱敏。需要另立任务处理写端与历史日志清理（破坏性操作需用户同意）。
- 本方案是字段语义优先 + 正则兜底。未知字段名里嵌出的自由文本昵称或非绝对路径的自定义格式，若未出现在同目录状态 JSON / 已注册档案别名中，可能无法识别；不把 `[REDACTED]` 整段返回以免破坏页面。
- 未修改真实 runtime 文件、未重启 43722；运行中的旧服务不会加载改动，下次重启后生效；需主线安排重启后冒烟。
- `server.mjs` 的访问鉴权逻辑未改；只在 `server-static.mjs` 增加了档案句柄解析以便 artifacts 路径可用。