# 进度记录

## 2026-08-05

- 当前 Task：Task 1、Task 2 已完成，Task 3（回归与文档）已完成。
- 需求确认：用户确认"默认直接监听 0.0.0.0"与"接受风险，直接开放"，spec 标记 Frozen。
- 已创建文档：spec.md / tasks.md / acceptance.md / progress.md / notes.md。

### Task 1：local-request-guard 放行局域网私网 Host（已完成）

- 新增 `isAllowedHost`：放行 `127.0.0.1`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`，端口必须与监听端口一致，公网 IP 与域名形式拒绝。
- 新增 8 个测试用例（放行 4 个 + 拒绝 4 个），先确认失败（红）后实现（绿）。
- 测试结果：`node --test work/system-local-request-guard.test.mjs` → 14 pass / 0 fail。

### Task 2：server.mjs 监听 0.0.0.0（已完成）

- `server.listen(candidate, "0.0.0.0")`，新增 `host` getter 返回监听地址。
- 新增 `lanAccessUrls(port)`：枚举非内部 IPv4 网卡地址；启动日志输出本机地址与各局域网访问地址。
- 修复 `listenWithFallback` 的 `listen(0)` 语义：原 `Number(0) || DEFAULT_PORT` 使 `listen(0)` 实际监听 43722（随机端口语义被破坏），现改为真正随机端口并返回实际端口。
- 测试结果：`node --test work/system-server.test.mjs` → 25 pass / 0 fail；CLI 启动输出验证正常（本机地址 + 3 个局域网地址）。

### 排查记录：集成测试 403 根因

- 现象：`192.168.1.50:端口` Host 访问 /api/health 返回 403，而 guard 单测与最小复现均正常。
- 根因：系统存在旧版 xjskp 服务进程（PID 49584，监听 `127.0.0.1:43722`）。Windows 上 `0.0.0.0:43722` 与 `127.0.0.1:43722` 可共存，`127.0.0.1` 的流量被路由到更具体的旧进程绑定，测试请求被旧进程拦截（旧版只放行 127.0.0.1/localhost）→ 403。修改前 server 监听 `127.0.0.1:43722` 与旧进程冲突，自动回退 43723，故旧测试正常。
- 修复：修正 `listen(0)` 语义为随机端口后，测试 server 不再与旧进程撞端口，全部通过。

### 下一步

- 人工验收项 M1-M4 交用户验证（需先停止旧版服务进程并放行防火墙入站规则）。

### Task 4：Host 白名单支持节点小宝等内网穿透访问（已完成）

- 场景：用户通过内网穿透工具「节点小宝」远程访问控制台，访问地址为私网/虚拟 IP 形式（CGN 段 100.x.x.x），被 `isAllowedHost` 拒绝（仅放行 10/172.16-31/192.168 私网段，且端口必须与监听端口一致）。
- 需求确认：用户选择「私网/虚拟 IP 形式」+「白名单配置」方案，spec 同步更新（新增白名单章节）。
- 实现：
  - `local-request-guard.mjs` 新增 `allowedHosts` 选项与 `normalizeAllowedHosts`/`splitHostName`；白名单条目支持 `host`（任意端口）与 `host:端口`（精确端口），域名大小写不敏感，命中即放行，未命中保持原严格校验。
  - `server.mjs` 的 `createSystemServer` 透传 `allowedHosts`；CLI 从环境变量 `XJSKP_ALLOWED_HOSTS`（逗号分隔）解析。
- 测试（TDD 红→绿）：guard 新增 7 个白名单用例，先 5 个失败确认后实现；`node --test work/system-local-request-guard.test.mjs` → 21 pass / 0 fail；`node --test work/system-server.test.mjs` → 26 pass / 0 fail；全量 47 pass / 0 fail。
- 端到端验证：白名单 CGN Host `100.110.1.2:端口` 访问 /api/health → 200，非白名单 `100.110.1.3:端口` → 403；环境变量解析 `"100.110.1.2, xxx.jdxb.com:43722 ,"` → `["100.110.1.2","xxx.jdxb.com:43722"]`。

### 下一步（更新）

- 用户按 notes.md 配置 `XJSKP_ALLOWED_HOSTS` 后重启服务，通过节点小宝地址验证 M5。
- 人工验收项 M1-M4 交用户验证（需先停止旧版服务进程并放行防火墙入站规则）。
