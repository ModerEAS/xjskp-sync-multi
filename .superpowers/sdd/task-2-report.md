# Runtime Safety Phase 1 - Task 2 报告

## 需求覆盖

- 本地 API 仅接受当前端口的 loopback Host；写请求校验同源 Origin、Fetch Metadata、`application/json` 和每进程会话令牌。
- 所有 POST JSON 体限制为 256 KiB；错误码分别为 `LOCAL_REQUEST_FORBIDDEN`、`LOCAL_SESSION_TOKEN_INVALID`、`JSON_CONTENT_TYPE_REQUIRED`、`REQUEST_BODY_TOO_LARGE`、`INVALID_JSON_BODY`。
- 页面从 `/api/session` 获取令牌，写请求携带 `x-xjskp-session-token`；仅在服务端明确返回令牌无效时刷新一次并重试一次。
- `profileId` 和日志名按正向语法校验，并以 `path.resolve`/`path.relative` 确认最终文件仍位于受控根目录；编码路径和日志穿越均返回 `400 INVALID_PATH_PARAMETER`。

## 文件

- `xjskp-sync-multi-next/work/system/local-request-guard.mjs`
- `xjskp-sync-multi-next/work/system-local-request-guard.test.mjs`
- `xjskp-sync-multi-next/work/system/server.mjs`
- `xjskp-sync-multi-next/work/system/status-store.mjs`
- `xjskp-sync-multi-next/work/system-server.test.mjs`
- `xjskp-sync-multi-next/work/system-status-store.test.mjs`
- `xjskp-sync-multi-next/work/system/public/app.js`
- `xjskp-sync-multi-next/work/system-public-app.test.mjs`
- `xjskp-sync-multi-next/docs/specs/2026-07-20-runtime-safety-phase1/{progress,acceptance,notes}.md`

## 红绿命令结果

- RED：`node --test work/system-local-request-guard.test.mjs`，因 `ERR_MODULE_NOT_FOUND` 失败。
- GREEN：同一命令 6 通过、0 失败。
- RED：`node --test work/system-server.test.mjs work/system-status-store.test.mjs`，3 个安全/路径断言失败。
- RED：`node --test work/system-public-app.test.mjs`，18 通过、1 失败。
- GREEN：`node --test work/system-local-request-guard.test.mjs work/system-server.test.mjs work/system-status-store.test.mjs work/system-public-app.test.mjs`，39 通过、0 失败。

## 全量基线

- `npm run check`：通过。
- `npm test`：415 项中 409 通过、6 失败；失败集合仍仅为 Task 4 的珍珠保留量旧断言，未在本 Task 修改。

## 风险

- 未执行便携包、本机控制台或真实账号烟测；这些由 Task 5 负责。
- Host 与 Origin 合法流程仅支持本机 `127.0.0.1` / `localhost`，不支持局域网或远程访问，这是冻结规格的明确边界。

## 提交

- 实现提交 SHA：`99bf3f207a3b46b74e960f71c47f7ef6378415c4`（`fix(system): protect local API mutations and file paths`）。
