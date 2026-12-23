# 进度（task-131，2026-12-22）

## 已改文件
- work/system/privacy-redaction.mjs（内容层字段语义脱敏：UID/账号/昵称/玩家显示名/路径/token；新增 `redactStatusDocumentContents` 等）
- work/status-document-store.mjs（写盘前脱敏三份状态文档；缓存/指纹基于脱敏结果；写盘日志路径与错误文本脱敏）
- work/system/server-static.mjs（artifacts 读取出口脱敏；新增 garden-status.md 路由与 text/markdown 内容类型；HTML 档案 id 使用服务端不透明句柄）
- work/system/action-log-service.mjs（raw 读出口脱敏）
- work/status-content-redaction.test.mjs（新增回归测试）
- work/system-privacy-enforcement.test.mjs（追加 artifacts 内容脱敏与磁盘不变回归）
- work/inspect-garden-cycle.pearl-hire.test.mjs（旧断言改为脱敏后的新安全语义）
- work/status-page-stop.test.mjs（旧断言改为脱敏后的档案 id）
- docs/specs/2026-12-22-artifact-redaction/*.md（本目录）
- 临时探针脚本在 runtime/tmp/artifact-redaction/（未跟踪，收尾删除）

## 验证
- 先写回归并确认旧实现失败 3 条（状态 HTML、artifacts HTML、操作日志 raw）。
- 目标测试 11 个文件：75/75 通过。
- 其余相关状态/系统测试 7 个文件：21/21 通过。
- `node tools/check-all.mjs`：exit 0；语法检查 693 个文件通过，类型门禁致命 0 处 / 基线 0 个条目。

## 追加（task-132：全量回归新增红条，2026-12-22）

- 全量回归 42 fail + 1 cancelled；对照 `known-red-baseline.md` 的 29 条既有红，新增 13 条：其中 12 条根因是 `scrubString` 新增的通用 UUID 掩码误伤关联 ID（`settingsEpoch`、owner identity、one-shot step 等），引发 428 预条件失败、身份断言失败等。
- 修复：从通用字符串脱敏移除 UUID 正则；UUID 只在账号/UID/token 等语义敏感字段里按字段规则处理。复跑 `system-account-reset-runtime-cleanup`、`system-server-singleton`、`system-server-api-projections`、`system-server-api-runtime` 共 43/43 通过；`system-server-start-settings` 3/3 通过。
- 第 13 条 `loop-measurements` 的旧断言要求 `measurements.storage.file === ${PROFILE_ID}.json`，与脱敏后的 `****ount.json` 冲突；已更新为 `maskUid(PROFILE_ID) + '.json'` 并加原始 profile id 不泄露断言。`loop-measurements` 5/5 通过。
- 受影响与目标测试 24 个文件：**147/147 通过**；`node tools/check-all.mjs` exit 0（693 文件语法通过，致命类型 0）。
- 全量回归由 lead 再跑；旧基线 29 条（含 18 条 runGardenCycle、9 条未进验收集、2 条 experience-guard-view）仍不在本任务范围。

## 生效条件
- 未重启 43722，未发 HTTP/游戏请求；运行中的服务仍是旧代码，改动下次重启后生效。
- 已存在的旧 runtime 文件不会被修改；下次状态写入产生脱敏内容，旧文件通过 artifacts 下发时由服务层脱敏。
## 2026-12-23 18:50 受控重启生效

- 43722 控制台已重启加载本次内容层脱敏（及后续本地账本、缓存 fail-closed 代码）；启动后安全探测无会话 `/api/health`、`/artifacts` 均 403，带会话 health 200，两账户 desiredState=stopped、activeTasks=0。
- 浏览器人工验收仍未做；旧日志原文件未清理，上游日志写入端仍未全部改成脱敏后写入。
