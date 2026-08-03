# Host Web-PC 测试夹具修复 Implementation Plan

**Goal:** 让前台宿主的只读同步回归使用当前 `web-pc` 认证模式，不再依赖被禁用的 legacy 五字段。

**Architecture:** 测试账号安装伪造受保护 Web-PC 档案；测试注入仅限夹具的 `web-pc` provider 与登录器。生产 `host-cli`、DPAPI 和网络代码均不改动。

### Task 1: 迁移宿主只读同步夹具

**Files:**
- Modify: `xjskp-rebuild/tests/host-lifecycle.test.mjs`
- Modify: `xjskp-rebuild/tests/authentication-stage-adapter.test.mjs`
- Modify: `xjskp-rebuild/docs/specs/2026-07-14-同步运行时认证重构审计/{tasks,acceptance,progress,notes}.md`

- [x] 以当前超时回归作为 RED 证据。
- [ ] 将测试账号安装为 `web-pc`，注入不解密、不联网的 fake provider/login factory。
- [ ] 运行隔离测试确认 GREEN，再运行 `npm test`。
