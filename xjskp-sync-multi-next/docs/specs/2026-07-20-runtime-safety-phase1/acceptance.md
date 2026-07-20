# 多账号运行时安全一期验收

Status: Frozen

## 自动验收

| 编号 | 验收项 | 当前状态 | 证据 |
| --- | --- | --- | --- |
| A1 | 同账号并发启动只创建一个执行实例 | 已验证 | `node --test work/system-start-admission.test.mjs work/system-process-manager.test.mjs`：32 通过、0 失败；并发同账号回归只创建 1 个 Fake Worker。 |
| A2 | 并发启动不能突破 `maxParallelTasks` | 已验证 | 同一命令：`maxParallelTasks=1` 的两个账号并发启动回归仅 1 个成功结果、1 个 Worker。 |
| A3 | 启动失败释放预占且不会留下失管实例 | 已验证 | `node --test work/system-start-admission.test.mjs work/system-process-manager.test.mjs`：37 通过、0 失败；运行锁写入失败后，成功终止路径允许重试；Worker/process 清理失败路径保留内存托管、阻止同账号和上限重新准入，并在 `active`、`activeByProfile`、`activeTask`、`runningCount` 中以 `startup-persistence-failed-pending-cleanup` / `not-persisted` 可见，单账号与批量停止均可清理。 |
| A4 | 跨站、无令牌、表单型写请求被拒绝 | 已验证 | `node --test work/system-local-request-guard.test.mjs work/system-server.test.mjs work/system-status-store.test.mjs work/system-public-app.test.mjs`：40 通过、0 失败；覆盖 Host、Origin、Fetch Metadata、令牌、表单 POST，以及 GET `/api/profiles` 不触发旧凭据迁移。 |
| A5 | 合法本地同源写请求保持可用 | 已验证 | 同一命令通过；固定本地令牌的既有导入、设置、启动、停止、验证等服务端回归均成功，页面请求封装从 `/api/session` 获取令牌。 |
| A6 | 非 JSON、超大请求体和非法 JSON 返回规定错误 | 已验证 | 同一命令通过；守卫回归验证 `415 JSON_CONTENT_TYPE_REQUIRED`、`413 REQUEST_BODY_TOO_LARGE`、`400 INVALID_JSON_BODY`。 |
| A7 | 账号 ID 和日志名不能造成路径穿越 | 已验证 | 同一命令通过；编码账号路径和穿越日志名均返回 `400 INVALID_PATH_PARAMETER`，日志读取另有真实根目录包含校验。 |
| A8 | 同账号并发更新不丢失设置或验证信息 | 已验证 | `node --test work/system-profile-operation-coordinator.test.mjs work/system-runtime-settings-store.test.mjs work/system-server.test.mjs work/system-process-manager.test.mjs`：56 通过、0 失败；settings 更新事务与启动的“重新读取 profile → 写 runtime settings → spawn”均由账号级 coordinator 线性化。双向启动门闩仍通过；`once` 与 `orders` 则只在 coordinator 内 begin/spawn，Worker 未退出时同账号 settings POST 已返回 200、runtime 仍可见托管任务，退出后 HTTP 保持原响应。 |
| A9 | 写入失败不损坏旧文件且队列可恢复 | 已验证 | 同一命令通过；先写入完整账号 JSON，再 arm 一次覆盖 rename 的 `EIO`，更新请求拒绝后旧 JSON 仍可解析且字段内容不变、目录无 `.tmp` 残留；后续 validation 写入成功，证明队列恢复。 |
| A10 | 珍珠保留量默认 `100`，并支持 `6`、`20`、`0` | 已验证 | `node --test work/system-profile-store.test.mjs work/pearl-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs work/system-ui-copy.test.mjs work/system-process-manager.test.mjs`：定向通过；纯决策覆盖默认 100 及 0/6/20/100，自定义 6 的既有 3 个纯决策和 3 个周期回归保持原断言。 |
| A11 | 旧账号缺少字段时自动使用 `100` | 已验证 | Profile Store 与 dryrun 标准化回归覆盖字段缺失、字符串 `"20"`、小数、负数和超安全整数均回退 100；`Number.MAX_SAFE_INTEGER` 保持合法。 |
| A12 | 控制台可读取、编辑、保存并重载珍珠保留量 | 已验证 | 同一命令通过；页面静态回归覆盖账号设置字段、数字输入、`min=0`、`step=1`、安全整数校验与既有受 Task 2 令牌保护的 `updateProfileSettings` 请求封装。 |
| A13 | `npm run check` 退出码为 `0` | 已验证 | 2026-07-20：`npm run check` 退出码 0。 |
| A14 | `npm test` 无失败项 | 已验证 | 2026-07-20：`npm test` 为 440 通过、0 失败、0 取消、0 跳过。 |
| A15 | 便携包构建与本机控制台烟测通过 | 已验证 | 2026-07-20：`npm run package-system` 退出码 0；当前隔离目录本身为带 `PORTABLE-RUNTIME.txt` 的便携产物。以 43723 启动后 `/api/health`、`/api/session` 为 200，缺令牌及恶意 Origin 写请求均为 403；本地页面选择唯一授权账号后保存 101、刷新确认，并在周期后恢复 100、再次读取确认。 |

### 终审修复补充（2026-07-20）

- A4：非法 Host 读取 API、`/artifacts` 或静态页均为 `403`，正文不含文件内容；合法 loopback artifact 保持 `200`。
- A8：validate 使用账号 coordinator 的 fresh load → begin/spawn，completion 等待在锁外；Worker 未退出时 settings POST 回归通过。
- GET `/api/runtime` 使用 Runner `snapshot()`；session-expired 锁仅被观察，不会 kill、写 last-exit 或清锁。

## 人工与真实账号验收

| 编号 | 验收项 | 当前状态 | 证据 |
| --- | --- | --- | --- |
| M1 | “言若”账号可以登录并读取状态 | 已验证 | 用户确认唯一候选即为授权账号后，隔离控制台显示 `hasCredentials=true`，最小验证返回 200、无会话过期，本地页面显示登录态正常。 |
| M2 | 修改后的珍珠保留量可以保存并由运行时读取 | 已验证 | 本地页面保存 101 后重新读取确认；完整周期脱敏日志命中 `reserveCount=101`，未命中 `reserveCount=20`；随后页面保存并重新读取确认已恢复 100。 |
| M3 | 完成一次当前配置允许的完整自动化周期 | 已验证 | 对唯一授权账号执行一次完整 `once` 周期，HTTP 200，周期正常完成。 |
| M4 | 停止后没有遗留 Worker、运行锁或重复循环 | 已验证 | 周期完成后活动账号已清空；关闭服务后 `runtime/system/server.lock.json` 与 `active-task.json` 不存在，43723 未监听，隔离目录相关自动化进程数为 0。 |
| M5 | 日志和报告不包含凭据、安全令牌或 Cookie | 已验证 | 对本轮隔离 runtime 日志/状态、三个规格记录及 Task 5 脱敏报告执行凭据字段、会话令牌、Cookie/Authorization 值模式扫描：均为 0 个匹配。 |

## 验收规则

- “未执行”不得解释为通过。
- 自动测试未通过时不得进入真实账号验收。
- 不通过删除测试、降低断言或跳过安全检查获得通过状态。
- 真实账号测试只使用用户已授权的“言若”账号。
