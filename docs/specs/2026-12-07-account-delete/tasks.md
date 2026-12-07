# 任务拆分（删除账号）

Status: Draft

| Task | 内容 | 影响文件 | 验收方式 |
| --- | --- | --- | --- |
| T1 | `createProfileStore` 增加 `deleteProfile(id)`：写队列内删除 `accounts/<id>.json`，不存在时抛 ENOENT | work/system/profile-store.mjs | 单测：导入→删除→文件消失→再删报错 |
| T2 | 新增 `account-delete-service.mjs`：plan/execute，归档运行时产物后删除账号记录，落操作记录 | work/system/account-delete-service.mjs（新增） | 单测：产物进入 archive、账号文件消失、运行中拒绝 |
| T3 | 服务端新增路由 `POST /api/profiles/:id/delete`：404/409/二确认/串行化 | work/system/server.mjs | 单测或集成用例 |
| T4 | 前端：账号操作区新增"删除当前账号"按钮 + 确认 + 成功后刷新 | work/system/public/index.html、app.js | `system-public-app.test.mjs` 断言 + 人工 |
| T5 | 回归：`npm run check`、相关测试集（profile-store / account-reset / public-app / server） | — | 命令结果 |
| T6 | 文档更新：progress/acceptance/notes | docs/specs/... | 人工 |

依赖顺序：T1 → T2 → T3 → T4 → T5 → T6。
