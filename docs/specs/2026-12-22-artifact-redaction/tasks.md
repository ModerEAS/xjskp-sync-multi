# 任务拆分

- T1（先红）：新增假账号/假昵称/假路径回归测试：状态文档写出、artifacts 返回、操作日志 raw。
- T2：扩展 `privacy-redaction.mjs` 内容层字段语义脱敏；接入 `writeStatusDocuments`。
- T3：接入 `/artifacts` 读取出口脱敏，补 Markdown 路由/内容类型与 HTML 句柄替换。
- T4：操作日志 raw 服务层脱敏；更新受影响旧断言（不降低安全语义）。
- T5：跑目标测试、相关 status/system 测试与 `node tools/check-all.mjs`；更新 docs 与任务板。