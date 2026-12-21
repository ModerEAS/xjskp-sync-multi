# 验收记录（task-125）

## 已自动验证
- 默认监听地址：createSystemServer 未传 listenHost 时为 127.0.0.1。
- 无令牌 GET /api/health、/api/profiles、/api/runtime、/api/alipay-login/status、/status?full=1、/logs、/action-log 均 403；/api/session 拒绝跨站 Origin 与 X-Forwarded-Host；本机 /api/session 返回 200 + Cache-Control: no-store + HttpOnly/SameSite=Strict cookie。
- /artifacts/* 与 /api/alipay-login/qr 无凭据 403；带会话令牌头或会话 cookie 200。
- /api/profiles、/settings、/status（含 full=1）、/logs（含 name）、/action-log、/health、/runtime、/alipay-login/status、错误响应：假账号 id、pcUserId、昵称、UID、绝对路径、日志原文标记均不出现；完整状态 data 与 action-log raw 不下发。
- 假 16 位数字档案 id 在响应中变为 p-* 句柄；用该句柄访问 settings/status/logs/action-log 正常。

## 未验证 / 未完成（如实列出）
- 既有 27 条服务端测试尚未改为携带令牌/新断言（只在相关文件抽查中发现，未跑全量）。
- 非纯数字的自定义档案 id（例如测试用 main）不做不透明句柄，仍原样用于路由与响应；真实账号数字 id 已走句柄。
- runtime 等接口中未知结构的非路径类自由文本仅靠已知秘密与 14–16 位长数字替换；未穷举所有可能字段。
- /artifacts/* 文件内容本身仍可能是旧格式原始状态/日志（鉴权已加，内容脱敏属计划 §6.3/§6.4，本任务未做）。
- 未进行浏览器实机验收；未重启 43722；正常 UI 的队列/设置操作仅从代码路径兼容性推断，未在运行中验证。
- 局域网显式开启仅通过 listenHost/环境变量支持，未新增 UI 风险提示页；默认回环已关闭局域网访问。

## 追加验收（task-129）
- 既有失败测试已更新为新安全语义并通过：相关服务端/夹具测试 110/110；相关 UI/守卫/操作日志/设置测试 186/186；0 失败。
- 未完成项不变：artifacts 文件内容脱敏（§6.3/§6.4）、非纯数字自定义 id 句柄、实机浏览器验收与 43722 重启由主线安排。

## 追加验收（task-130）
- `system-process-manager.test.mjs`、`system-task4-visible-fixture.test.mjs`、`system-t6-visible-fixture.test.mjs`：17 tests / 17 pass / 0 fail。

## 运行中服务冒烟（2026-12-21 23 点后，主线按第 9 节授权执行）
- 通过 `/api/system/stop` 停止旧进程并等待退出（随后强制结束残留旧进程），用新代码在 43722 重新启动；启动前两账号均为 stopped，启动后 `/api/runtime` 仍为 activeTasks=0、runningCount=0、desiredRuns 两项 desiredState=stopped。
- 冒烟结果：`/` 返回 200；无令牌 `/api/health` 返回 403，带令牌返回 200；无令牌 `/artifacts/` 返回 403；`/api/session` 回环请求返回 200，带令牌与 HttpOnly 会话 cookie；带令牌 `/api/runtime` 正常。
- 未做完整浏览器点击/登录/队列操作人工验收；artifacts 旧文件内容脱敏仍未做。
