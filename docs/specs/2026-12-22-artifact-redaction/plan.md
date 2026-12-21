# artifacts 内容层脱敏计划（task-131，2026-12-22）

Status: Frozen（主线 2026-12-21 转达用户已授权直接实施）

## 目标
- 状态 HTML / Markdown / JSON 以及其中 summary 字段在写出前按字段语义脱敏；保留业务判断需要的字段结构、等级、计数、是否拥有等信息。
- `/artifacts/*` 下发已存在的旧文件时也做兼容的内容层脱敏，不修改、不删除真实 runtime 文件。
- 操作日志 raw 与日志正文在读出口脱敏，保留动作名、状态、时间、数量等排查信息。
- 全部测试使用假账号、假昵称、假路径；不重启 43722，不发 HTTP/游戏请求，不碰真实状态/日志。

## 实现方案
1. 扩展 `work/system/privacy-redaction.mjs`：新增内容层字段语义脱敏（账号/UID、昵称、玩家显示名、路径、token/secret/cookie、UUID 兜底），复用既有 maskUid / maskPersonalString / maskPath。
2. `work/status-document-store.mjs`：在 `writeStatusDocuments` 写盘前对 JSON、HTML、Markdown 统一调用 `redactStatusDocumentContents`，并用脱敏后的 JSON 计算指纹与写缓存；写盘日志里的路径和错误文本也脱敏。
3. `work/system/server-static.mjs`：artifacts 读取后按类型脱敏：JSON 保持可解析；HTML / Markdown 保留布局；日志按文本脱敏；补充 `garden-status.md` 路由和 `text/markdown` 内容类型；HTML 中档案 id 换成服务端可解析的不透明句柄，已存在文件里的原 id 替换为句柄。
4. `work/system/action-log-service.mjs`：`raw` 片段在服务层读出口脱敏；HTTP API 仍由 `sendJson` 统一脱敏（现有安全语义下 raw 不会出现在 API 响应中）。

## 验收
- 假账号/UID/昵称/本机路径样本经状态写出或 artifacts 返回后不出现原值；正常 HTML 布局、Markdown 标题/表格、JSON 结构与计数保留。
- 读取 artifacts 前后磁盘文件字节不变。
- 目标测试、相关 status/system 测试通过，`node tools/check-all.mjs` 通过。

## 边界与未覆盖
- 不改 `work/inspect-garden-dryrun.mjs`、customer-order*、cultivation*、vip*、server.mjs 鉴权逻辑。
- 未修改写日志的上游（dryrun/worker 等）：旧日志磁盘原文仍在；只在 HTTP/artifacts 读出口脱敏。
- 未对真实 runtime 文件做迁移或重写，新格式仅由下次写入/覆盖产生；运行中的 43722 服务不会加载本次改动，重启后生效。
- 更细的兼容性说明与剩余风险见 notes.md。