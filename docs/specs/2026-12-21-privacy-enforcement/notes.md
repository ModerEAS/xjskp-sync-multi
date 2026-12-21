# 风险与后续（task-125）

- 运行中 43722 仍是旧代码（旧默认绑定与旧响应），重启前隐私风险仍在。
- 全量回归前需更新既有服务端测试：给 GET API 请求补 x-xjskp-session-token（可先用 /api/session 或 fixture 的 test-local-token），并把 health.rootDir、full=1 原始 data 等旧断言改为脱敏后断言。不得通过放宽服务端鉴权来让旧测试变绿。
- 档案 id 句柄仅覆盖纯数字（>=8 位）；若线上存在其他敏感格式 id，需要把 isOpaqueProfileId 扩展并回归队列/设置测试。
- 发现探针令牌写入 runtime/system/server.lock.json，仅本机可读，已从所有 API 响应中剔除；旧版 lock 无此字段时兼容。
- 未提交、未 push、未新建分支或 worktree。

## 追加说明（task-129）
- `work/system-server-test-fixtures.mjs` 在测试进程内包装同源 GET 请求，先经 `/api/session` 取令牌再携带；仅测试夹具生效，生产服务仍强制校验。UI 模拟 fetch 的文件不使用该包装。
- 前端 `api()` 对已有令牌的 GET 同步附加请求头，避免给既有竞态测试增加额外微任务。
- 最后一次 check-all 复验时发现与本任务无关的其它代理文件报 TS2724（`vip-timing-state.mjs` 缺 `saveVipTimingState` 导出）；本任务改动前一次 check-all 为 exit 0，本任务未触碰该文件。

## 追加说明（task-130）
- `system-process-manager.test.mjs` 不导入隐私相关模块，单独及与两个可见夹具文件同跑均通过；未改动其代码。
- 可见夹具测试仅在读取 API 时附加本地会话令牌（先经 `/api/session` 获取），未放宽服务端校验。
- `system-process-manager.test.mjs` 偶发失败根因为 Windows 下测试 finally 清理临时目录与异步日志收尾竞态（ENOTEMPTY），非隐私逻辑；已加 20 次×50ms 有界重试，连续两轮目标测试 17/17 通过。
