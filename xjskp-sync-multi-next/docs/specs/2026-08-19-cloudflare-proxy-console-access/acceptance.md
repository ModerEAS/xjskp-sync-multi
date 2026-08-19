# 验收标准

Status: Implemented
Date: 2026-08-19

## 功能

- [x] Cloudflare 代理（源站 Host 为公网 IP:端口 + X-Forwarded-Host 为白名单域名）的写操作放行。
- [x] Cloudflare 代理（源站 Host 为白名单 IP:端口 + https Origin 同 hostname）的写操作放行。
- [x] 白名单域名 Host + https Origin 的写操作放行。
- [x] 未配置白名单的域名拒绝（保持 fail-closed）。
- [x] 白名单命中但 Origin hostname 与 Host/X-Forwarded-Host 不一致时拒绝。
- [x] 白名单只配源站 IP、Origin 为域名且无 X-Forwarded-Host 时拒绝（安全兜底）。
- [x] 本机（127.0.0.1/localhost）与局域网（私网段）行为不变。
- [x] 未命中白名单时 Origin 精确校验不变（`origin === "http://" + host`）。
- [x] **双栈监听**：服务监听 `::`（IPv4+IPv6），cloudflared 用 `localhost`（解析为 `::1`）也能连通。
- [x] 外网 `https://flower.kxin.uk/` 返回 200（控制台页面）。
- [x] 外网写操作（GET session token → POST settings）返回 200。

## 安全保持

- [x] 写操作仍需 session token（timingSafeEqual）。
- [x] `sec-fetch-site` 仍要求 `same-origin`/`none`。
- [x] Content-Type 仍要求 `application/json`。
- [x] 白名单仅放宽 Origin 为 hostname 匹配；未配置白名单时零行为变化。

## 测试

- [x] 新增 4 个失败优先测试（修复前 2 个失败，修复后 27/27 通过）。
- [x] `system-server.test.mjs` 60/60、回归 259/259 通过。
- [x] `npm run precheck`、`npm run check` 通过。

## 未执行

- 未重启服务；Cloudflare 真实访问需用户配置白名单域名后验证。
