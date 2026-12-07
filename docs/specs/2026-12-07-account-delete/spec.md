# 删除账号功能（后台）

Status: Frozen（2026-12-07 用户确认：归档后删除 + 自动停止后删除）
日期：2026-12-07

## 1. 背景

控制台原先只能新增账号（粘贴 cURL/HAR 导入、支付宝扫码登录、旧凭据迁移），没有任何删除入口。
误登录产生的残缺账号无法移除，会一直留在账号列表里。

现状代码事实（只读侦察结论）：

- 账号记录：`runtime/accounts/<profileId>.json`（secrets 经 DPAPI 加密）
- 账号相关运行时产物（见 `work/system/account-runtime-artifacts.mjs` 注册表）：
  `settings/<id>.json`、`system/desired-runs/<id>.json`、`system/experience-guards/<id>.json`、
  `system/waterwheel-buckets/<id>.json`、`system/active-tasks/<id>.json`、
  `system/last-task-exits/<id>.json`、`status/<id>/`、`logs/<id>/`
- 现有最接近的能力是「重置当前账号凭据」：`POST /api/profiles/:id/reset`
  → `accountResetService.plan/execute`，会归档 status/logs 并清空 secrets，但不删除账号记录
- 前端账号区 `.account-actions` 原先只有「重置当前账号凭据」一个按钮

## 2. 目标

在后台（Web 控制台）提供「删除账号」入口：删除后账号从列表消失，且不再被调度/恢复逻辑识别为可用账号。

## 3. 非目标

- 不改动「重置凭据」的现有语义
- 不改动多账号并行上限等调度规则
- 不引入账号软删除/回收站 UI（归档目录可通过文件系统访问）
- 不动游戏包与静态配置

## 4. 用户流程

1. 控制台账号列表选中要删除的账号
2. 点击「删除当前账号」
3. 弹出二次确认（默认取消）
4. 成功后账号列表刷新、该账号消失；若删除的是当前选中账号则切到剩余账号或空态
5. 失败时给出可读原因

## 5. 业务规则

- R1 账号不存在 → 404 `PROFILE_NOT_FOUND`
- R2 账号正在运行时先自动停止（`runner.stop`），并等待运行态收敛；等待超时 → 409 `PROFILE_DELETE_REQUIRES_STOP`
- R3 删除动作必须二次确认（服务端要求 `body.confirm === true`），否则 400 `PROFILE_DELETE_CONFIRMATION_REQUIRED`
- R4 运行时产物归档到 `runtime/system/account-delete/archive/<operationId>/<profileId>/<kind>/`，账号记录本身删除
- R5 删除操作串行化：走 `profileOperationCoordinator.runCanonical`
- R6 与「重置凭据」互斥：复用 `accountResetService.assertProfileReady`
- R7 停止/静止探测/整体操作都有超时，超时不得永久持有 profile 串行队列

## 6. 技术约束

- 只新增文件与最小改动：`profile-store.mjs`（+deleteProfile）、新增 `account-delete-service.mjs`、
  `server.mjs`（路由 + 处理器 + 超时）、`public/index.html`、`public/app.js`、`public/upper-dashboard-view.js`、测试
- 不新增第三方依赖
- 遵循既有原子写、路径校验（`resolveWithinRoot`）、错误码约定

## 7. 验收标准摘要

见 `acceptance.md`：服务层单测、store 单测、接口级用例、前端按钮与确认流程、实机 E2E（临时账号）。

## 8. 风险点

- 误删真实账号：二次确认 + 归档（默认不物理删除日志/状态）降低风险
- 内存态残留：删除后需确认不会被恢复逻辑「复活」（desired-run 归档、active-task 清理）
- 并发：删除与启动同时发生时依赖串行队列 + 静止校验（已在实机踩到过一次自锁，见 notes.md）
