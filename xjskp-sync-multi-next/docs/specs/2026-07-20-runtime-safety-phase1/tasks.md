# 多账号运行时安全一期任务

Status: Frozen

实现阶段每次只执行一个 Task，并在开始前重新读取本需求目录全部五个文件。

## Task 1：启动准入与并发上限

### 目标

消除同账号重复启动和并发上限竞态，保证启动失败后不会残留预占或失管执行句柄。

### 预计文件

- 新增 `work/system/start-admission.mjs`
- 新增 `work/system-start-admission.test.mjs`
- 修改 `work/system/process-manager.mjs`
- 修改 `work/system-process-manager.test.mjs`

### 验收方式

- 先复现同账号并发双成功和 `maxParallelTasks=1` 双成功。
- 修复后并发请求只能成功一个且只创建一个 Worker。
- 启动异常后再次启动成功通过准入检查。

## Task 2：本地请求防护与路径安全

### 目标

阻止跨站写请求、非法请求体和目录穿越，同时保持合法本地页面流程兼容。

### 预计文件

- 新增 `work/system/local-request-guard.mjs`
- 新增 `work/system-local-request-guard.test.mjs`
- 修改 `work/system/server.mjs`
- 修改 `work/system/status-store.mjs`
- 修改 `work/system-server.test.mjs`
- 修改 `work/system-status-store.test.mjs`
- 修改 `work/system/public/app.js`
- 修改 `work/system-public-app.test.mjs`

### 验收方式

- 恶意 Origin、无令牌、表单 POST、超大请求体、非法 JSON 和路径穿越均得到规定错误。
- 合法本地页面能够取得令牌并完成设置、启动、停止等现有写操作。

## Task 3：账号级持久化串行化

### 目标

保证同账号并发更新不会丢字段或争用固定临时文件，不影响不同账号并行操作。

### 预计文件

- 修改 `work/system/profile-store.mjs`
- 修改 `work/system-profile-store.test.mjs`
- 修改 `work/system/server.mjs`
- 修改 `work/system-server.test.mjs`

### 验收方式

- 并发设置更新和验证写入后两项结果同时存在。
- 写入失败时旧文件保持可解析，后续写入仍能继续。
- 不同账号不共享同一把全局写锁。

## Task 4：珍珠雇佣卡保留量配置

### 目标

将硬编码保留量改成每账号配置，默认 `100`，并提供本地控制台编辑入口。

### 预计文件

- 修改 `work/system/profile-store.mjs`
- 修改 `work/pearl-state.mjs`
- 修改 `work/pearl-state.test.mjs`
- 修改 `work/inspect-garden-dryrun.mjs`
- 修改 `work/inspect-garden-cycle.test.mjs`
- 修改 `work/system/public/app.js`
- 修改 `work/system-public-app.test.mjs`
- 修改 `work/system-ui-copy.test.mjs`

### 验收方式

- 默认 `100`、自定义 `6`、`20` 和 `0` 的纯决策测试通过。
- 旧账号读取默认 `100`。
- 控制台可以保存和重新显示每账号值。
- 当前六个珍珠失败测试通过明确配置修正，不删除或降低断言。

## Task 5：集成、便携包与真实账号验收

### 目标

完成全量离线验证、便携路径验证和“言若”账号受控完整周期验收。

### 预计文件

- 更新本目录 `acceptance.md`
- 更新本目录 `progress.md`
- 必要时更新本目录 `notes.md`
- 不修改客户端事实层文档

### 验收方式

- `npm run check` 和 `npm test` 均以退出码 `0` 完成。
- 便携包构建和本机控制台烟测通过。
- “言若”账号完成登录、设置读取、一个完整周期和停止清理。
- 日志与报告不包含凭据、安全令牌或 Cookie。
