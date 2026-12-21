# 隐私出口与访问边界修复进度（task-125，2026-12-21）

## 状态
- 已完成最小可验证子集：访问边界 A、服务端脱敏出口 B（核心端点）、错误/健康/runtime 去路径 C。
- 未重启 43722，未发任何 HTTP/游戏请求，未触碰 runtime/accounts、真实设置、日志与状态文件；运行中的旧服务仍是旧代码，改动下次启动生效。

## 已改文件
- work/system/privacy-redaction.mjs（新增：maskPersonalString / maskUid / maskPath、透明 DTO 脱敏与不透明档案句柄）
- work/system/server.mjs（默认回环监听、API/artifacts 鉴权、/api/session 引导、脱敏上下文、发现探针令牌）
- work/system/local-request-guard.mjs（会话引导仅本机回环同源；API 令牌校验；artifacts/二维码令牌或 HttpOnly 会话 cookie）
- work/system/server-helpers.mjs（sendJson 统一脱敏、发现探针携带本机 lock 令牌、默认监听回环）
- work/system/server-lifecycle.mjs、work/system/runtime-lock.mjs（发现令牌随 lock 仅落本机运行时，不进响应）
- work/system/server-api-alipay.mjs（扫码 start 的档案句柄解析）
- work/system/public/app.js（GET/POST 所有 API 请求都带会话令牌）
- work/system-privacy-enforcement.test.mjs（新增隐私回归测试，假账号/假昵称/假路径）
- runtime/tmp/privacy-enforcement/（临时日志，未跟踪）

## 验证
- 先写测试并确认旧代码失败（缺 privacy-redaction 模块 / 未鉴权）。
- node --test work/system-privacy-enforcement.test.mjs：3/3 通过。
- node tools/typecheck.mjs：exit 0。
- node tools/check-all.mjs：exit 0（致命类型诊断 0，基线 0）。
- 相关既有测试抽查（7 个文件，97 条）：70 通过、27 失败；原因是既有测试直接 GET API 未带令牌，以及断言旧行为（如 /api/health 返回真实 rootDir、?full=1 返回原始 gardenStatus/orderStatus）。未放宽安全校验去迁就旧断言，需同步更新这些测试。

## 结论与剩余
- 见 acceptance.md 与 notes.md。

## 追加更新（task-129，2026-12-21）
- 补写 plan.md。
- 更新既有服务端测试夹具/断言与前端 GET 同步取令牌时序，适配新安全语义，未放宽生产鉴权。
- 相关服务端/夹具测试 12 个文件：110/110 通过；相关 UI/守卫/操作日志/设置测试 14 个文件：186/186 通过；无剩余失败。
- node tools/check-all.mjs 复验通过。
- 最后一次 check-all 复验时发现与本任务无关的其它代理文件报 TS2724（`vip-timing-state.mjs` 缺 `saveVipTimingState` 导出）；本任务改动前一次 check-all 为 exit 0，本任务未触碰该文件。

## 追加更新（task-130，2026-12-21）
- 更新 `work/system-task4-visible-fixture.test.mjs`、`work/system-t6-visible-fixture.test.mjs`：API 读取先取本地会话令牌并附带请求头，保留无令牌被拒语义。
- 目标 3 个测试文件复跑：17/17 通过、0 失败（含 `system-process-manager.test.mjs` 的 worker runtime 用例）。
- `work/system-process-manager.test.mjs` 的 9 处临时目录清理改为有界重试（等待子进程/线程退出后的日志收尾），连续两次复跑目标 3 文件均 17/17 通过。

## 运行中服务冒烟（2026-12-21 23 点后）
- 用户授权的下一步（重启使隐私加固生效）由主线执行：先记录两账号 stopped，经 `/api/system/stop` 停止旧控制台、等残留进程退出后启动新代码（43722）。
- 冒烟：`/` 200；无令牌 `/api/health` 403、带令牌 200；无令牌 `/artifacts/` 403；`/api/session` 200 并下发 HttpOnly cookie；`/api/runtime` 显示 activeTasks=0、runningCount=0、两个 desiredRuns 均 stopped。
- 未做完整浏览器交互验收；旧 artifacts 原文件内容脱敏仍未完成。
