# 验收标准（删除账号）

Status: Frozen（结果已回填 2026-12-07）

## 自动验收

- [x] A1 `node --test work/system-account-delete-service.test.mjs` → 6/6 通过
- [x] A2 `node --test work/system-profile-store.test.mjs` → 37/37 通过（含 deleteProfile 幂等/不存在报错）
- [x] A3 `node --test work/system-public-app.test.mjs` → 69/69 通过（删除按钮存在、绑定、确认、清空选中、刷新）
- [x] A4 `npm run check` 已加入 `work/system/account-delete-service.mjs`
- [x] A5 相关回归：`system-server.test.mjs` 39/39、`system-account-reset-service.test.mjs` 14/14
- [x] A6 卡死回归：新增 2 条用例（stop 重入同一 profile 队列不自锁；stop/探测挂起不卡死 `GET /api/profiles`）

## 人工验收

- [x] M1 用**临时账号**（9000000000000009）走完整 HTTP 流程：import → delete → 列表消失 → 归档存在 → 再删 404；真实账号未被触碰
- [x] M2 删除后 `runtime/accounts/<id>.json` 不存在，`runtime/system/account-delete/archive/<opId>/<profileId>/` 有归档，journal `state=completed`
- [x] M3 未确认删除 → 400；不存在 → 404；两者均毫秒级返回
- [x] M4 并发删除 2 个临时账号期间，12 次 `GET /api/profiles` 全部 200（最大 30ms），列表不再被拖死
- [x] M5 临时账号产物全部清理，runtime 递归搜索 0 命中
- [ ] M6 用真实账号在浏览器里点「删除当前账号」——**未做**（用户尚未决定是否删除真实账号；功能链路已由临时账号 E2E 与前端静态测试覆盖）

## 失败/未验证项说明

- 首次实机调用曾触发「profile 串行队列自锁」，已定位（runner.stop 重入同一队列）并修复，另加三级超时；见 `progress.md`、`notes.md`。
- 前端 409/503 错误码的真实浏览器提示未单独点击验证（后端返回 message 为中文可读，前端原样 toast）。
