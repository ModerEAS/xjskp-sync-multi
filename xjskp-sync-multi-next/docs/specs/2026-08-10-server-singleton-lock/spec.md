# 单 runtimeDir 服务端跨进程排他规格

Status: Frozen
Date: 2026-08-10
Frozen: 2026-08-10（用户确认）

> 本需求是 `2026-08-09-profile-settings-concurrency-hardening` 的正式发布前置，但保持独立实施。本文只处理同一物理 runtimeDir 的 server singleton，不修改账号设置事务、游戏业务或 worker 并发上限。

## 背景与现状

- `work/start-system.ps1` 读取 `runtime/system/server.lock.json`，只有该记录能通过 `/api/health` 校验时才复用服务；检查与启动之间没有原子排他。
- launcher 遇到无效/陈旧 JSON 会直接删除，然后启动 Node；两个 launcher 可以同时观察到“无健康服务”。
- `work/system/server.mjs` 先 `listenWithFallback`，HTTP listen 成功后才写 `server.lock.json`；默认端口被占用时会继续尝试后续端口，因此两个进程都可能成功。
- `runtime-lock.mjs` 的 server lock 是原子替换 JSON，不是内核互斥锁；后写者覆盖前写者。
- server close 与 `stop-system.ps1` 都可能无条件删除 JSON；旧实例关闭时可能删除新实例的发现记录。
- 直接执行 `node work/system/server.mjs` 不经过 PowerShell launcher 检查。

## 已确认失败场景

1. 两个 launcher 同时读取不到健康 lock，各自启动 server；第一个监听默认端口，第二个 fallback 到下一端口，二者都恢复 desired loops。
2. 两个 direct Node 进程同样可以监听不同端口，绕过 launcher 的健康检查。
3. 旧实例正在关闭、新实例已经写入 JSON 时，旧实例的无条件 clear 可以删除新 owner 的记录。
4. JSON 损坏、缺失或 PID 被复用时，单凭文件和进程列表无法证明互斥所有权。

## 目标

1. 同一物理 runtimeDir 同时最多一个 server 进程持有 singleton guard。
2. guard 必须在 HTTP listen、写发现 JSON、恢复 desired loops 和启动 scheduler 之前取得。
3. 第二个进程必须 fail closed；不得通过 HTTP 端口 fallback 变成第二个 owner。
4. 直接 Node、正式 launcher、绿色包 launcher 和测试 composition 使用同一 server-side guard。
5. 进程崩溃或被强制结束后，操作系统自动释放权威 guard，不依赖删除 stale JSON。
6. `server.lock.json` 降级为带 owner token 的发现元数据；旧实例不得删除新实例的记录。
7. 不同物理 runtimeDir 仍可各自运行一个 server。

## 非目标

- 不限制同一机器上不同 runtimeDir/绿色包实例并行。
- 不实现跨机器分布式锁或数据库 lease。
- 不把 worker、单账号 task 或全局并发上限并入 server singleton。
- 不修改 settings epoch/revision 协议。
- 不隐藏启动窗口或把服务改为后台守护进程。

## 一致性域与 guard key

- 一致性域是 `runtimeDir` 的物理真实路径，不是启动时的相对路径或字符串拼写。
- server 启动时先创建 runtimeDir，再使用 `fs.realpath` 取得 canonical physical path；Windows 比较需统一分隔符和大小写。
- guard key 固定为 canonical runtimeDir 的 SHA-256；不得使用可碰撞的 profileId sanitizer、HTTP 端口或 rootDir basename。
- Windows 正式运行使用命名管道：

```text
\\.\pipe\xjskp-system-<sha256(canonicalRuntimeDir) 前 32 个十六进制字符>
```

- named-pipe server handle 是权威所有权。Node 进程退出时由 Windows 内核释放；JSON、PID 和 health 只用于发现 owner，不用于授予所有权。
- 非 Windows 环境只要求通过可注入 guard factory 完成单元测试；本需求不承诺新增非 Windows 正式运行支持。

## 获取与释放协议

### 获取

1. 解析 rootDir/runtimeDir，并取得 canonical runtimeDir。
2. 先读取 discovery 并校验 health；若存在健康 version 1 owner，返回 `SYSTEM_SERVER_LEGACY_OWNER_RUNNING` 并要求先停止旧服务，不进入 guard acquire。
3. 生成随机 UUID v4 `instanceId`。
4. 在 HTTP listen 前调用 singleton guard acquire。
5. named pipe listen 成功即取得所有权；随后再次读取 discovery：若此时出现健康 version 1 owner，必须释放 guard 并拒绝启动，不能与旧服务并行；否则才能创建 HTTP server。
6. named pipe 返回 `EADDRINUSE` 时，不得尝试其他 guard 或 HTTP 端口：
   - 最多等待 5 秒，每 100 毫秒校验一次 discovery/health，并重试取得同一个 named-pipe guard；不得创建替代 guard；
   - 若 guard 在期限内释放且当前没有健康 legacy owner，当前 contender 取得它后继续唯一 owner 启动流程；该路径覆盖原 owner 在 discovery 写入前崩溃的窗口；
   - 若发现健康 version 2 owner，返回 `SYSTEM_SERVER_ALREADY_RUNNING`、owner pid/port/instanceId，CLI 可打开现有页面并正常退出；若发现健康 version 1 owner，返回 `SYSTEM_SERVER_LEGACY_OWNER_RUNNING`；
   - 5 秒后 guard 仍被占用且无法验证 owner 时，返回 `SYSTEM_SERVER_SINGLETON_UNRESOLVED` 并非零退出，不删除/抢占 guard。
7. HTTP 可继续使用现有 preferred-port fallback，但只有已持有 guard 的唯一 owner 能执行；fallback 不再承担 singleton 语义。
8. HTTP listen 后写 version 2 discovery record，再完成 desired-loop restore 与 scheduler start；全部成功后 lifecycle 才变为 `ready`。

### 发现记录

```json
{
  "version": 2,
  "instanceId": "uuid-v4",
  "pid": 1234,
  "port": 43722,
  "rootDir": "...",
  "runtimeDir": "...",
  "canonicalRuntimeDir": "...",
  "guardName": "\\\\.\\pipe\\xjskp-system-...",
  "lifecycle": "starting|ready|stopping",
  "startedAt": "ISO-8601"
}
```

- `/api/health` 必须回显 version、instanceId、canonicalRuntimeDir、guardName 和 lifecycle。
- 只有 `lifecycle:"ready"` 且 JSON/health 的 pid、instanceId、canonicalRuntimeDir 全部一致才算可复用健康 owner。
- JSON 缺失或损坏不释放/否定仍被占用的 named pipe；新 contender 必须 fail closed。

### 失败清理与关闭

- HTTP listen、discovery write、desired restore 或 scheduler start 任一步失败时，启动调用必须关闭已创建的 HTTP server、条件清理 discovery record，并释放 named-pipe guard；不得留下部分启动实例。
- 正常关闭顺序固定为：标记 stopping → 停止接受 mutation → 停 scheduler/recovery → 停 runner/worker → 关闭 HTTP → 条件清理 discovery JSON → 最后关闭 guard。
- discovery clear 必须 compare-and-delete：只有文件中 `instanceId` 等于当前 owner 才允许删除。旧 owner、stop script 或异常 cleanup 不得无条件删除。
- named pipe 不提供“强制删除”操作；强杀后的释放由内核保证。

## launcher 与 stop 脚本

- `start-system.ps1` 的现有 JSON/health 检查只作为快速复用；最终权威必须是 server acquire 结果。
- launcher 不得在启动 server 前删除或覆盖 stale/损坏 discovery；只有已取得 guard 的 server owner 才能将旧记录移入诊断备份并写自己的 version 2 record。
- launcher 收到 `SYSTEM_SERVER_ALREADY_RUNNING` 时打开已验证 owner 的页面并以 0 退出；收到 unresolved/其他启动失败时显示诊断并非零退出。
- `stop-system.ps1` 优先使用带 instanceId 的 API graceful shutdown；fallback kill 必须验证 rootDir/runtimeDir/instanceId，不能只因命令行包含 `server.mjs` 就删除发现记录。
- stop script 只能请求 owner 自行释放 guard；不得尝试删除 named pipe。
- server 启动窗口继续可见，保持用户可观察、可手动关闭。

## 兼容与迁移

- version 1 JSON 是 discovery-only legacy。quiescent rollout 已要求先停止旧 server，因此首次 v2 正式启动不依赖从 v1 获得排他保证。
- v2 在 guard acquire 前预检、取得 guard 后复检健康 v1 server；任一检查命中都必须拒绝并提示先使用旧版本 stop 流程，不能与其并行。
- v1 不识别 named-pipe guard，因此无法从协议上消除“v1 恰在 v2 复检后启动”的混合版本竞态；正式升级必须执行 quiescent rollout，并把“旧 server 全部停止”作为部署前置，不能宣称在线混跑安全。
- stale v1/v2 JSON 且 guard 可成功取得时，owner 可把旧 JSON 移入可恢复诊断备份后写入自己的 version 2 record；不能在取得 guard 前删除。

## 验收摘要

- [x] 同 runtimeDir 两个并发 server 只有一个取得 guard、监听 HTTP、恢复 desired loops。
- [x] 第二个 direct Node 不会 fallback 到其他 HTTP 端口继续运行。
- [x] 不同 runtimeDir 可以并行启动。
- [x] crash 后 guard 由内核释放，stale JSON 不阻止新 owner。
- [x] 旧实例关闭不能删除新实例 discovery record。
- [ ] launcher/stop-system/绿色包路径通过端到端验证。

前五项已由自动验收覆盖；最后一项已在用户可见独立控制台完成正式/绿色包 E2E，没有以 Codex 受控终端替代。证据见 `progress.md`。

## 已冻结决策

- 接受 Windows named pipe 作为正式权威 guard，JSON 仅作为发现元数据。
- 接受 guard contention 无法验证 owner 时 fail closed，而不是删除 lock 或换端口继续启动。
- 接受 quiescent rollout 前仍存活的 v1 server 必须先停止，v2 不尝试在线抢占。
