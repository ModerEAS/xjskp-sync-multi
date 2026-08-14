# 验收标准

Status: Increment 1 Accepted / Increment 2 Accepted / Increment 3 Accepted

## Increment 3 验收

- [x] 新模块保持 EPERM/EBUSY/EACCES 重试和非重试错误立即返回语义。
- [x] 一个目标失败不阻断后续状态文件更新。
- [x] 主入口继续原样导出 `writeStatusArtifacts`，33 个语义导出项不变。
- [x] 新模块进入语法检查和绿色包闭包。
- [x] 完整全量通过：最新工作树 1304/1304。
- [x] 定向、核心、排除两个既有故障文件后的其余 1245 项和 `git diff --check` 通过。
- [x] 可见重启后原活动账号状态文件继续更新且无写入/模块加载错误。
- [x] 全量测试前后正式实例、PID、active/desired 账号状态和并发 app 文件时间均保持一致。

## Increment 2 验收

- [x] 新模块逐字段生成现有 `order-status.json` payload。
- [x] 默认路径和 `ORDER_STATUS_JSON_PATH` 显式路径保持兼容。
- [x] 原子写入失败仍记录 `orderStatusDocumentWriteError`，随后记录 updated 日志。
- [x] 新模块不 import 主文件，`logOrderStatusParsed` 调用语义不变。
- [x] 新模块进入语法检查与绿色包闭包。
- [x] 定向、核心循环、全量测试和差异检查通过。
- [x] 可见重启后活动账号状态文档继续更新且无模块加载错误。

## 自动验收

- [x] `status-format-html.test.mjs` 覆盖 HTML/Markdown 转义和秒数边界。
- [x] `water-drop-status.test.mjs` 覆盖水滴展示、动作流转和休眠快照。
- [x] `status-doc-write.test.mjs` 与 `inspect-garden-cycle.test.mjs` 通过。
- [x] `npm run check` 通过。
- [x] 全量 `node --test --test-reporter=dot work/*.test.mjs` 通过，测试由 1282 增至 1289。
- [x] `git diff --check` 通过。

## 结构验收

- [x] 新模块不得 import `inspect-garden-dryrun.mjs`。
- [x] 主文件尾部导出符号与第 6 项前一致。
- [x] `inspect-garden-dryrun.mjs` 路径和运行入口保持不变。
- [x] 新模块进入绿色包闭包。
- [x] 水滴权威判断、动作顺序、状态字段、日志结构无行为变化。

## 运行验收

- [x] 使用用户可见独立终端重启服务。
- [x] 维护窗口前实际活动账号已恢复运行，入口加载和周期错误正常。
- [x] 账号 2 不再对已知资源不足的花朵发起升级请求，首轮 `failedCount=0`，模块健康恢复为 healthy。
