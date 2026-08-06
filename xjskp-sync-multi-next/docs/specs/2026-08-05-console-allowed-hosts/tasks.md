# 任务拆分

## Task 1：system-settings-store 持久化

- 目标：新增 `work/system/system-settings-store.mjs`，读写 `runtime/settings/system.json`（内容 `{"allowedHosts": [...]}`），复用原子写模式（tmp + rename + 写队列），支持 `read()` / `write(settings)`。
- 验收：`work/system-system-settings-store.test.mjs` 用例通过（写入后可读、覆盖写、空内容容错、并发写队列）。

## Task 2：guard 支持动态更新白名单

- 目标：`createLocalRequestGuard` 返回对象新增 `setAllowedHosts(hosts)`，内部重新归一化白名单，后续 `assertLocalHost` 使用新列表。
- 验收：`work/system-local-request-guard.test.mjs` 新增用例：设置前拒绝、设置后放行、再次清空后拒绝。

## Task 3：server API 与启动加载

- 目标：`server.mjs` 新增 `GET /api/system/settings`（返回当前系统设置）与 `POST /api/system/settings`（校验 → 持久化 → 更新 guard 白名单，立即生效）；服务启动时从 `runtime/settings/system.json` 加载白名单。
- 验收：`work/system-server.test.mjs` 新增集成用例：POST 保存后新 Host 立即放行（无需重启）、非法输入 400 且不落盘、启动时加载持久化白名单。

## Task 4：前端内嵌设置面板 UI

- 目标：`index.html` 顶部新增「远程访问设置」按钮，点击展开/收起内嵌面板（非弹窗）；新增独立 view 模块解析/格式化 Host 列表输入；保存成功后提示并刷新。
- 验收：`work/system-ui-copy.test.mjs` 或新增 view 测试通过；人工验证面板展开、保存、清空流程。

## Task 5：文档更新与全量回归

- 目标：更新 progress.md / acceptance.md / notes.md；运行相关回归测试。
- 验收：acceptance.md 逐项核对完成，测试结果记录在案。

## 决策记录（2026-08-05）

- 用户确认：环境变量 `XJSKP_ALLOWED_HOSTS` 完全移除；配置形式为逗号分隔列表；UI 入口为内嵌面板（非弹窗）。
