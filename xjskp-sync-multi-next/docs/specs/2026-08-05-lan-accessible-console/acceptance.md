# 验收记录

## 自动验收

| 编号 | 验收项 | 结果 | 验证方式 |
| --- | --- | --- | --- |
| A1 | `10.x.x.x:端口` Host 被放行 | 通过 | system-local-request-guard.test.mjs 用例 |
| A2 | `172.16.x.x` / `172.31.x.x` Host 被放行 | 通过 | system-local-request-guard.test.mjs 用例 |
| A3 | `192.168.x.x:端口` Host 被放行 | 通过 | system-local-request-guard.test.mjs 用例 |
| A4 | `127.0.0.1` / `localhost` 行为不变 | 通过 | system-local-request-guard.test.mjs 原有用例 |
| A5 | 公网 IP Host 仍 403 | 通过 | system-local-request-guard.test.mjs 用例 |
| A6 | 域名形式 Host 仍 403 | 通过 | system-local-request-guard.test.mjs 用例、system-server.test.mjs 原有用例 |
| A7 | 端口不匹配的局域网 IP Host 仍 403 | 通过 | system-local-request-guard.test.mjs 用例 |
| A8 | 写操作仍需正确 session token | 通过 | system-server.test.mjs 原有用例 |
| A9 | 局域网 Host 访问 /api/health 返回 200 | 通过 | system-server.test.mjs 新增用例 |
| A10 | 服务监听 0.0.0.0 | 通过 | system-server.test.mjs 新增用例（server.host === "0.0.0.0"） |
| A11 | 白名单精确端口条目：匹配端口放行、不匹配端口拒绝 | 通过 | system-local-request-guard.test.mjs 用例 |
| A12 | 白名单无端口条目：任意端口放行 | 通过 | system-local-request-guard.test.mjs 用例 |
| A13 | 白名单域名条目：大小写不敏感放行、无端口条目匹配无端口 Host | 通过 | system-local-request-guard.test.mjs 用例 |
| A14 | 未配置白名单时 CGN（100.x.x.x）与不在白名单的地址仍 403 | 通过 | system-local-request-guard.test.mjs 用例 |
| A15 | 服务器传递 allowedHosts 后 CGN Host 访问 /api/health 返回 200，非白名单 CGN 仍 403 | 通过 | system-server.test.mjs 新增用例 |
| A16 | XJSKP_ALLOWED_HOSTS 逗号分隔解析正确（trim、过滤空项） | 通过 | CLI 解析逻辑验证（node -e） |

## 人工验收

| 编号 | 验收项 | 结果 | 步骤 |
| --- | --- | --- | --- |
| M1 | 局域网设备通过 `http://<本机局域网IP>:端口/` 打开控制台 | 未验证 | 另一台设备浏览器访问 |
| M2 | 局域网设备可查看状态、导入凭据、启停任务 | 未验证 | 另一台设备实际操作 |
| M3 | Windows 防火墙放行后局域网可访问 | 未验证 | 按 notes.md 添加入站规则 |
| M4 | 启动日志输出局域网访问地址 | 未验证 | 查看黑窗口启动输出 |
| M5 | 配置 XJSKP_ALLOWED_HOSTS 后，通过节点小宝地址远程打开控制台并操作 | 未验证 | 按 notes.md 配置后远程设备访问 |
