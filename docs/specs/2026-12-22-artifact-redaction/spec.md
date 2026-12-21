# artifacts / 状态文档 / 操作日志内容脱敏

Status: Frozen

## 背景
依据 `docs/specs/2026-12-21-web-privacy-audit/plan.md` §6.3/6.4：上一轮已完成 API/访问边界服务端脱敏，但状态文档内容、`/artifacts` 文件内容和操作日志 raw 正文仍会带完整账号标识、他人 UID/昵称、本机绝对路径与 token。

## 范围
- 状态 HTML / Markdown / JSON 及 summary 字段的写盘前脱敏。
- `/artifacts/<账号>/garden-status.{html,md,json}`、`order-status.json`、`logs/*`、`team-orders/*.html` 的读取出口脱敏。
- 操作日志 raw 读出口脱敏；不写、不删真实 runtime 文件。

## 非目标
- 不改鉴权/访问控制、不改 dryrun、不重启服务、不清日志、不做账号/设置/真实状态操作。
- 不追写日志上游（另见 notes.md 未覆盖项）。