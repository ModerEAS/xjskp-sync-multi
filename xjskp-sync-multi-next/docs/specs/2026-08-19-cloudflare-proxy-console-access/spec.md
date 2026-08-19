# 控制台 Cloudflare 代理访问适配

Status: Implemented
Date: 2026-08-19

## 背景

用户通过 Cloudflare 代理从外网访问本地控制台，且需要完整的写操作（导入凭据、启停账号、修改设置）。

Cloudflare 代理请求链路：

- 浏览器访问 `https://console.example.com`，Origin 为 `https://console.example.com`；
- Cloudflare 转发到源站，源站 Host 头可能是源站 IP（私网/CGN 段）或域名，取决于源站配置；
- 若源站配置为 IP，Cloudflare 会附带 `X-Forwarded-Host: console.example.com`。

## 问题

原 `local-request-guard.assertMutation` 的 Origin 校验为 `origin === "http://" + host`（精确字符串相等）：

- 代理场景 Host 是源站 IP（非 `http://` + Origin 域名）→ 写操作 403。
- 即使 Host 是白名单域名，Origin 是 `https://` 而校验写死 `http://` → 仍 403。
- 私网/CGN 源站 IP 不在白名单、不在私网段 → `assertLocalHost` 直接 403。

## 修复

`work/system/local-request-guard.mjs`：

1. `assertLocalHost` 支持 `X-Forwarded-Host`：转发域名命中白名单时放行（源站 Host 是任意 IP 也可）。
2. `assertLocalHost` 返回值改为 `{ host, whitelisted }`。
3. `assertMutation` 的 Origin 校验放宽为 hostname 匹配：
   - **白名单命中时**：Origin 的 hostname 与 Host 或 X-Forwarded-Host 的 hostname 一致即放行（协议不限 http/https，支持反向代理 TLS 终结）。
   - **未命中白名单时**：保持原精确校验（`origin === "http://" + host`），LAN/本机行为不变。
4. 新增 `isWhitelistedHost` / `hostnameOf` / `originHostnameOf` 辅助函数。

## Cloudflare 与节点小宝的 Host 形态差异

| 形态 | 访问地址 | 到达源站的 Host 头 | Origin | 放行依赖 |
| --- | --- | --- | --- | --- |
| 节点小宝（内网穿透） | `http://100.x.x.x:端口` | `100.x.x.x:端口`（CGN 段 IP） | `http://100.x.x.x:端口` | 私网段校验（100.x 不在 10/172.16/192.168 段，需白名单配 IP 或域名） |
| Cloudflare 源站 IP | `https://域名` | 源站 IP:端口（如 `203.0.113.10:43722`） | `https://域名` | 白名单配域名 + `X-Forwarded-Host` 命中 |
| Cloudflare 源站保留 Host | `https://域名` | `域名`（无端口或 443） | `https://域名` | 白名单配域名，hostname 匹配 |

关键点：

- Cloudflare **总是发送 `X-Forwarded-Host`**（值为浏览器地址栏域名），因此只要该域名在白名单，源站 Host 是任意 IP 都能放行。
- 若用户白名单只配了源站 IP:端口（而非域名），且 Origin 是 `https://域名`、无 X-Forwarded-Host 命中 → 拒绝（hostname 不匹配），这是有意保留的 fail-closed 行为。
- 节点小宝的 CGN IP（`100.x.x.x`）不在系统私网段（10/172.16/192.168），必须在白名单配置该 IP 或对应域名。

## 安全模型（保持）

- 写操作仍需 `x-xjskp-session-token`（timingSafeEqual 校验）。
- `sec-fetch-site` 仍要求 `same-origin`/`none`。
- Content-Type 仍要求 `application/json`。
- 白名单仍通过系统设置（控制台「远程访问」面板 / `POST /api/system/settings`）或环境变量 `XJSKP_ALLOWED_HOSTS` 配置，仅命中白名单才放宽 Origin 为 hostname 匹配。
- 未配置白名单时，本机/局域网行为与之前完全一致。

## 配置方法（用户操作）

在控制台「远程访问」面板的 Host 白名单填入 Cloudflare 域名（如 `console.example.com`），保存即可。前端已支持（`saveAllowedHosts` → `POST /api/system/settings`，validateSystemSettingsInput 校验格式）。

## 验证

- 新增 4 个失败优先测试：白名单域名 + X-Forwarded-Host 放行、白名单域名 + https Origin 放行、未白名单域名拒绝、白名单命中但 Origin hostname 不匹配拒绝。
- `system-local-request-guard.test.mjs` 27/27、`system-server.test.mjs` 60/60、回归 259/259 通过。
- `npm run precheck`、`npm run check` 通过。

## 2026-08-19 追加：IPv6 双栈监听（实际部署发现）

### 现象

Cloudflare Tunnel 配置正确（源站 `localhost:43722`），但外网访问仍 403。诊断确认：**cloudflared 把 `localhost` 解析为 IPv6 `::1`，而服务仅监听 IPv4 `0.0.0.0`** → 转发连接被拒 → 外网 403（响应体是边缘兜底，非本地服务返回）。

### 证据

- `localhost` 解析为 `::1`（IPv6 优先）和 `127.0.0.1`。
- 服务只监听 `0.0.0.0`（IPv4），`http://[::1]:43722` 连接失败。
- cloudflared metrics：`tunnel_ha_connections 4`（已连边缘）、`proxy_connect_latency_count 0`（转发到源站从未成功）。

### 修复

`server.mjs` 监听地址从 `0.0.0.0`（IPv4-only）改为 `::`（双栈，`ipv6Only=false`），同时接受 IPv4 与 IPv6。`listenHost` 默认值和 `listenWithFallback` 默认值均改为 `::`。测试断言 `server.host === "0.0.0.0"` 相应更新为 `"::"`。

### 验证

- 双栈监听：IPv4 `127.0.0.1` 与 IPv6 `[::1]` 回环均可达。
- 外网 `https://flower.kxin.uk/` 返回 200（控制台页面）。
- 外网写操作 POST 通过（`GET /api/session` 拿 token → `POST /api/system/settings` 200）。
- 回归 247/247 通过，`npm run precheck`/`check` 通过。
