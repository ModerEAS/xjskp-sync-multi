# 任务拆分

## Task 1：local-request-guard 放行局域网私网 Host

- 目标：`assertLocalHost` 放行 `10.x.x.x` / `172.16-31.x.x` / `192.168.x.x` + 正确端口的 Host 头，其余保持 403。
- 验收：`work/system-local-request-guard.test.mjs` 新增用例全部通过，原有用例不回归。

## Task 2：server.mjs 监听 0.0.0.0 并输出局域网访问地址

- 目标：`listenWithFallback` 监听 `0.0.0.0`；启动日志输出本机与局域网 IPv4 访问地址。
- 验收：`work/system-server.test.mjs` 新增局域网 Host 访问用例通过，原有测试不回归；启动日志可看到局域网地址。

## Task 3：文档更新与全量回归

- 目标：更新 progress.md / acceptance.md / notes.md；运行相关回归测试。
- 验收：spec 验收标准逐项核对完成，测试结果记录在案。

## Task 4：Host 白名单支持节点小宝等内网穿透访问

- 目标：`createLocalRequestGuard` 支持 `allowedHosts` 选项，命中白名单的 Host（IP 或域名，可带端口或不带）直接放行；server.mjs 从 `XJSKP_ALLOWED_HOSTS` 环境变量读取并传递；未配置时行为不变。
- 验收：guard 白名单用例全部通过；server 集成用例通过；原有用例不回归。
