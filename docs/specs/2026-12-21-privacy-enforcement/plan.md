# 隐私出口与访问边界修复方案（2026-12-21，task-125）

## 目标
按 `docs/specs/2026-12-21-web-privacy-audit/plan.md` §6.1、§6.2、§6.6，在控制台服务端实际落实隐私保护，而不是靠前端遮挡：默认只允许本机访问；所有 API 与运行产物读取都要有会话凭据；服务端在下发前对账号标识、pcUserId、昵称、他人 UID、本机路径、日志/状态原文进行脱敏。

## 范围与边界
- 只改 `work/system/**`、`work/system-*.test.mjs`、测试夹具与 `docs/specs/2026-12-21-privacy-enforcement/`。
- 不改 `work/status-document-store.mjs`、`work/inspect-garden-dryrun.mjs`、订单/培育/VIP 等其它任务文件；不改真实档案、设置、日志与状态；不重启 43722，不发 HTTP/游戏请求。
- 测试与文档只用假账号、假昵称、假路径；临时输出放 `runtime/tmp/privacy-enforcement/`（未跟踪）。

## 已完成
- **访问边界 A**：默认监听 `127.0.0.1`（`options.listenHost` / `XJSKP_SYSTEM_LISTEN_HOST` 显式放开）；`/api/*` GET/POST 需会话令牌；`/api/session` 仅本机回环、同源、无转发头时下发 token 与 HttpOnly/SameSite=Strict cookie；`/artifacts/*` 与二维码接口接受令牌头或本地会话 cookie；所有响应 `Cache-Control: no-store`。服务自身发现探针使用 lock 中独立令牌，不降低鉴权。
- **服务端脱敏 B**：新增 `work/system/privacy-redaction.mjs`，统一在 `sendJson` 前做字段白名单与脱敏；`/api/profiles`、`/settings`、`/status`（含 `full=1`）、`/logs`（含 `name`）、`/action-log`、`/api/alipay-login/status` 不返回完整账号 id、pcUserId、原昵称、UID、绝对路径、原始 `raw`/日志/状态 data；纯数字档案 id（≥8 位）映射为不透明句柄，路由透明解析。
- **错误/健康/runtime C**：`*Path`/`*Dir`/`rootDir`/`runtimeDir`/`lockPath`/`reportPath` 与错误消息中的本机绝对路径统一改为 `<本机目录>/…/<安全文件名>`；发现/错误中的敏感令牌与长数字标识替换为占位或掩码。
- **测试兼容（task-129）**：既有服务端测试夹具在测试进程内通过 `/api/session` 取得令牌后给同源 GET 请求附带令牌；不改变生产鉴权。旧断言改为验证脱敏值/拒绝行为；前端 `api()` 在已有令牌时同步发 GET，保持既有 UI 竞态测试时序。

## 已完成验证
- `node --test work/system-privacy-enforcement.test.mjs`：3/3 通过。
- 相关服务端/夹具测试 12 个文件：110/110 通过。
- 相关 UI/守卫/操作日志/设置测试 14 个文件：186/186 通过。
- `node tools/typecheck.mjs` exit 0；`node tools/check-all.mjs` exit 0（致命类型诊断 0，基线 0）。

## 未完成 / 风险
- `/artifacts/*` 只完成了访问鉴权；其承载的旧状态 HTML/JSON/日志文件内容仍是旧格式，内容脱敏属于审计计划 §6.3/§6.4，本任务未做。
- 非纯数字的自定义档案 id 仍用于路由与响应，不做不透明句柄；纯数字真实账号格式已覆盖。
- runtime/原始状态中未知字段结构的自由文本只做已知秘密、绝对路径与 14–16 位长数字兜底替换，未穷举所有业务字段。
- 未进行浏览器实机验收，未运行全量回归；运行中的 43722 仍是旧代码，改动下次重启才生效。
- 测试夹具的会话自动附带仅存在于测试辅助模块，隐私回归测试不导入该夹具，仍直接验证无令牌被拒。