# xjskp-sync-multi-next 安全副本与客户端源码解析进度

Status: Draft
Date: 2026-07-16

## 2026-07-16：Draft 需求设计

当前 Task：需求侦察、方案比较和设计确认。

已完成：

- 只读检查 `xjskp-sync-multi` 目录结构和体积。
- 确认当前没有其他 `xjskp-sync-multi*` 副本。
- 确认 `runtime` 约 758 MiB，不能进入安全副本。
- 确认 `game.js` 为 9,237,472 字节的单行压缩代码。
- 初步提取客户端控制器、界面、`gs.*` 接口和配置表标识，确认客户端业务范围远大于现有自动化。
- 比较仅格式化、仅定向提取和混合解析三种方案。
- 用户批准混合解析方案。
- 用户纠正文档分类基准：必须按客户端实际业务，不得按现有自动化业务拆分。
- 用户批准客户端事实层优先、自动化对照层独立的修订设计。
- 用户批准副本安全、错误处理、测试和验收边界。
- 写入本 Draft 需求目录。

已修改文件：

- `docs/specs/2026-07-16-sync-multi-next-client-analysis/spec.md`
- `docs/specs/2026-07-16-sync-multi-next-client-analysis/tasks.md`
- `docs/specs/2026-07-16-sync-multi-next-client-analysis/acceptance.md`
- `docs/specs/2026-07-16-sync-multi-next-client-analysis/progress.md`
- `docs/specs/2026-07-16-sync-multi-next-client-analysis/notes.md`

已运行的只读检查：

- 目录和文件体积统计。
- `git log -5 --oneline --decorate`。
- 当前需求目录和历史设计文档盘点。
- 对 `game.js` 执行控制器、界面、接口和配置表标识的只读正则侦察。

测试与验证：

- 本阶段没有运行业务实现测试，因为 Draft 阶段禁止实现。
- 当前会话前序只读基线显示 `npm run check` 通过。
- 当前会话前序测试基线存在 6 个珍珠雇佣保留量相关失败，已记录到 spec 和 notes。
- 未创建 `xjskp-sync-multi-next`。
- 未修改 `xjskp-sync-multi`。
- 未启动控制台或真实账号。

当前结论：

- 需求设计已获得分段批准。
- 文档状态仍为 `Draft`。
- 下一步是完成文档自检并请用户审阅；用户明确确认 `Frozen` 后，才允许从 Task 1 开始执行。
