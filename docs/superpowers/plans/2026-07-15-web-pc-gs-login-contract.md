# Web-PC GS 登录参数真实性修复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` inline，按步骤执行且每步保留 TDD 证据。

**Goal:** 让网页 PC 会话向 `gs.index.login` 发送与已验证同步实现一致的认证、设备和动态版本参数，同时保持后续请求只允许 `gs.usr.lazySync`。

**Architecture:** `web-pc-real-login` 继续负责动态包、GW 和区服选择；它把本次 GW 令牌、动态 `appVersion` 和固定 PC 设备描述组装进 GS 登录参数。`game-websocket-session` 继续使用该参数完成唯一的 GS 握手，成功后仅暴露只读 `lazySync`。

**Tech Stack:** Node.js ESM、node:test、现有 fake HTTP/GW/WebSocket 依赖注入。

## Global Constraints

- 只执行本文件唯一 Task；不接入订单、领取、种植、刷新或其他业务协议。
- 认证材料、令牌、账号 ID、服务器地址和原始响应不得写入日志、状态或文档。
- 不新增依赖、不发真实网络请求、不启动浏览器或循环。
- `gs.index.login` 的字段来源仅限当前 `xjskp-sync-multi/work/inspect-garden-dryrun.mjs` 的 PC 链路和当前客户端调用顺序。

---

### Task 1: Web-PC GS 登录参数契约

**Files:**
- Modify: `xjskp-rebuild/tests/web-pc-real-login.test.mjs`
- Modify: `xjskp-rebuild/tests/web-pc-login-factory.test.mjs`
- Modify: `xjskp-rebuild/src/runtime/web-pc-real-login.mjs`
- Modify: `xjskp-rebuild/docs/specs/2026-07-14-同步运行时认证重构审计/tasks.md`
- Modify: `xjskp-rebuild/docs/specs/2026-07-14-同步运行时认证重构审计/acceptance.md`
- Modify: `xjskp-rebuild/docs/specs/2026-07-14-同步运行时认证重构审计/progress.md`
- Modify: `xjskp-rebuild/docs/specs/2026-07-14-同步运行时认证重构审计/notes.md`

**Consumes:** 动态包参数 `appVersion`，GW 登录输出 `{ accountId, serverIdx, token }`，动态 GS `{ host, port_ssl }`。

**Produces:** 传给 `openAuthenticatedReadOnlyWebSocket()` 的 `loginArgs`，包含 `aid`、`gsIdx`、`token`、PC 设备标识和动态 `deviceInfo.appVersion`。

- [x] **Step 1: 写入失败测试**

在现有“网页 PC 登录按平台授权…”测试中断言：GS 连接选项中的 `loginArgs` 除账号与区服外，还包含当前 GW token、`osType: 0`、`isNative: false`、`deviceId: 'pc-web'`、`isSimulator: 0`，以及 `deviceInfo` 的 PC 平台字段和动态包版本。

- [x] **Step 2: 运行失败测试**

Run: `node --test --test-name-pattern="网页 PC 登录按平台授权" tests/web-pc-real-login.test.mjs`

Expected: FAIL；现有实现只传 `{ aid, gsIdx }`。

- [x] **Step 3: 最小实现**

在 `openGateway()` 返回的 `loginArgs` 中，从动态 `params.appVersion` 与 GW token 组装 GS 登录参数；不得把受保护会话凭据、URL、原始响应或调试信息传入。

- [x] **Step 4: 运行 GREEN 与相关回归**

Run: `node --test tests/web-pc-real-login.test.mjs tests/web-pc-login-factory.test.mjs tests/game-websocket-session.test.mjs`

Expected: PASS；WebSocket 层仍只发送 `index.login` 后的 `usr.lazySync`，失败路径仍关闭 socket/provider。

- [x] **Step 5: 记录验收**

将测试命令、RED/GREEN 结果和“未发真实网络请求”写入 `progress.md` 与 `acceptance.md`；在 `notes.md` 记录该修复不等同于完整业务循环。
