# 进度记录

Status: Implemented
Date: 2026-08-19

## 2026-08-19

### 调研

- 确认现有白名单机制：`XJSKP_ALLOWED_HOSTS` 环境变量 + 系统设置 `allowedHosts`（控制台「远程访问」面板）。
- 确认监听地址已为 `0.0.0.0`（LAN 需求 2026-08-05 已做）。
- 定位问题：`assertMutation` 的 Origin 校验为 `origin === "http://" + host` 精确匹配，代理场景（https Origin + 源站 IP Host / X-Forwarded-Host）必然 403。

### 实现

- `local-request-guard.mjs`：
  - `assertLocalHost` 支持 `X-Forwarded-Host`（白名单域名放行源站 IP）。
  - 返回值改为 `{ host, whitelisted }`。
  - `assertMutation` 白名单命中时 Origin 校验放宽为 hostname 匹配（支持 https）。
  - 新增 `isWhitelistedHost` / `hostnameOf` / `originHostnameOf`。

### 测试

- 新增 7 个失败优先测试（Cloudflare 代理场景），修复前 2 个失败，修复后全部通过。
- `system-local-request-guard.test.mjs` 30/30、`system-server.test.mjs` 60/60、回归 90/90 通过。
- `npm run precheck`、`npm run check` 通过。

### 结论

- 用户只需在控制台「远程访问」面板填入 Cloudflare 域名（如 `flower.kxin.uk`）即可外网完整访问（含 POST）。
- 已按用户澄清区分 Cloudflare（源站 Host 为公网 IP:端口 + X-Forwarded-Host 为域名）与节点小宝（CGN IP:端口，Host 与 Origin 一致）两种形态，并补测试覆盖。
- 未配置白名单时行为与之前完全一致（fail-closed）。

## 2026-08-19 下午：实际部署排障（IPv6 双栈）

- 外网 403 持续，本地模拟全部放行 → 用诊断日志 + cloudflared metrics 定位：**cloudflared 把 `localhost` 解析为 IPv6 `::1`，服务只监听 IPv4 `0.0.0.0`，转发连接被拒**。
- 修复：`server.mjs` 监听地址改 `::` 双栈；`listenHost` 默认值与 `listenWithFallback` 默认值同步改 `::`；测试断言更新为 `"::"`。
- 验证：外网 `https://flower.kxin.uk/` 200，POST 写操作 200；回归 247/247 通过。
- 临时诊断代码（`requestRejectedDiag` + 文件日志）已移除。
