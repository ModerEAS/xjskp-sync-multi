# 进度记录（删除账号）

## 2026-12-07

### 阶段 1：只读侦察 + Draft
- 摸清账号存储（`runtime/accounts/<id>.json`）、运行时产物注册表、重置服务约定、服务端路由与前端账号区
- 产出 spec/tasks/acceptance/progress/notes（Draft）

### 阶段 2：用户确认口径 → Frozen
- 确认：**归档后删除**（产物移到 `runtime/system/account-delete/archive/`）+ **运行中账号自动停止后删除**

### 阶段 3：实现（team 模式，3 个子代理并行）
- T1 存储层：`work/system/profile-store.mjs` 新增 `deleteProfile(id)`（写队列内删除，不存在抛 ENOENT）
- T1 服务层：新增 `work/system/account-delete-service.mjs`（plan/execute，journal + 归档 + 幂等删除 + verified）
- T1 测试：新增 `work/system-account-delete-service.test.mjs`（6 例）
- T2 服务端：`work/system/server.mjs` 新增 `POST /api/profiles/:id/delete`（confirm 400 / 不存在 404 / 未静止 409 / 成功 200）
- T2 测试：`work/system-server.test.mjs` +2 例（后随卡死修复再 +2，共 39）
- T3 前端：`index.html` 删除按钮 + `app.js` `deleteCurrentProfile()` + `upper-dashboard-view.js` disabled 投影
- T3 测试：`work/system-public-app.test.mjs` +1 例（60→61）
- T4 lead：`package.json` check 增加新模块、`package-green.mjs` 保留 `system/account-delete` 目录

### 阶段 4：实机踩坑与修复（关键）
- **事故**：lead 第一次实机调用 delete 时请求挂死（客户端 120s 超时），随后 `GET /api/profiles` 一起卡死，前端列表变空 → 用户误以为两个账号都被删了。经取证确认**没有任何账号被删除**（`account-delete/` 目录当时根本不存在，账号文件 sha256 与备份一致）。
- **根因（自锁）**：删除处理器在 `profileOperationCoordinator` 的 profile 串行队列**内部**调用 `runner.stop`；`runner.stop` 经 `recoveryCoordinator → handleRecoveryEvent("stop") → runForProfile → runCanonical(同一 profileId)` **再次进入同一队列**，排队等自己 → 永久挂起；`GET /api/profiles` 的 `readCommitted` 走同一队列 → 列表一起卡死。单测 fake runner 不经过 recoveryCoordinator，所以原先 37/37 全绿也漏掉了这条真实调用链。
- **修复**：`runner.stop` 移出协调队列 + 三级超时（stop 15s / 静止探测 5s / 整体 60s，错误码 `PROFILE_DELETE_STOP_TIMEOUT`(告警) / `PROFILE_DELETE_QUIESCENCE_TIMEOUT`(503) / `PROFILE_DELETE_TIMEOUT`(503)），并补 2 条回归测试。

### 阶段 5：实机 E2E（临时账号，不碰真实账号）
| 步骤 | 结果 |
| --- | --- |
| POST /api/profiles/import（临时号 9000000000000009） | 200 / 993ms |
| POST delete 无 confirm | 400 `PROFILE_DELETE_CONFIRMATION_REQUIRED` / 3ms |
| POST delete confirm:true | 200 / 506ms，operationId 记录，archive 有归档，账号文件消失 |
| 删除后 GET /api/profiles | 6ms，仅剩 2 个真实账号 |
| 删除不存在账号 | 404 / 3ms |
| 并发删 2 个临时号 + 期间 12 次 GET /api/profiles | 全部 200，最大 30ms，0 失败 |
| 临时账号残留清理 | runtime 递归搜索 0 命中 |

### 当前结论
- 后端 HTTP 全链路已实机验证，可以交给用户使用
- 前端按钮/错误提示的**真实浏览器点击验收尚未做**（静态测试已过）
- 真实账号未被删除，仍在 `runtime/accounts/`（主号凭据完整，9905 缺 BABI/OPEN）
