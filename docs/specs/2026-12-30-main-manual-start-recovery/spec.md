# 主号手动启动恢复：完整扫码写回后清除旧会话过期阻塞

Status: Frozen（2026-12-30，用户明确授权修复主号手动启动并运行今夜；本子任务仅离线修改、测试和文档，不提交、不触碰账号或 runtime）。

## 背景

主号官方启动就绪后，业务服务返回会话过期，运行以退出码 42、原因 `session-expired` 结束。页面仍显示上一份凭据时间。扫码重新登录真实写回完整凭据后，旧的会话过期记录仍阻止手动启动，因为启动前检查在真正清理旧记录之前。

## 目标

- 同一 profile 的完整有效新凭据成功写回后，清除该 profile 的旧 `session-expired` 退出记录，让随后手动启动可以正常进入原有启动流程。
- 手动启动按原逻辑把 blocked 的期望运行记录覆盖为 running，并以原有门禁确认就绪；扫码本身不启动账号。

## 非目标与红线

- 不重放失效业务请求，不自动启动或停止任何账号，不改变默认开关/设置，不修改自动恢复策略或 `assertRunnableSession` 的判定。
- 不因扫码取消、失败、指向其他账号、凭据写回不完整（含 `PROFILE_CREDENTIALS_INCOMPLETE`）而清除记录。
- 不削弱缺服务器、缺凭据、其他退出原因等阻塞；只允许清除该 profile 的 `reason === "session-expired"` 记录。
- 不改 `desiredRuns`；由既有 `startManualLoop` 在手动启动时写 running 覆盖 blocked。
- 不连接/启停主号或测试号、不跑 once/loop、不访问控制台端口、不写 runtime/系统文件、不 git add/commit/push。

## 行为规则

1. runner 新增窄接口 `confirmFreshLogin(profileId)`：调用前语义是该 profile 刚成功写回完整新登录凭据。
2. 接口等待 pending exit 完成后，仅清该 profile 的内存 `recentExits` 中 `reason === "session-expired"` 的项；仅当磁盘读取到的该 profile 可见退出记录（含 legacy 回退）`reason === "session-expired"` 时调用 `clearLastTaskExit(runtimeDir, profileId)`。其他 profile、其他退出原因不得删除。
3. `applyCapturedAlipayCredentials` 仅在 `importProfile` 成功且重读的 profile 投影完整（`hasCredentials` 且 `missingFields` 为空）后调用上述接口；新 profile 同样只在完整写回后调用。
4. 清除后下一次 `runner.runtime()` 不再从 `lastTaskExits[profileId]` 或同 profile 的 `lastExit` 看到旧会话过期；`desiredRuns` 保持原值，直到手动 start 自身写入 running。

## 验收摘要

- runner 单测覆盖内存+磁盘清除、仅目标 profile、仅 session-expired、重复调用无误删。
- 系统端到端覆盖完整扫码→旧记录消失→扫码不自动启动→blocked 保持→手动启动成功并写 running；部分凭据扫码不清除。
- `npm run check`/`npm run typecheck`、相关直接/相邻 node:test、`git diff --check` 有精确通过记录；未实机项明确标注。

## 任务拆分

- T1：写失败回归测试（runner 接口 + 扫码端到端/负例），先确认红。
- T2：实现 runner `confirmFreshLogin` 与服务成功写回调用。
- T3：跑绿目标测试与直接/相邻回归、类型/语法门禁，补验收/进度/风险记录。

## 风险

- 清理异常使扫码写回请求返回失败，避免假成功后仍被阻塞；凭据文件可能已先落盘，这是罕见半成功，不吞错。
- 若旧运行仍活跃并稍后产生新的 `session-expired`，属于新退出事件，本次不提前吞掉。
- 本子任务禁止实机；最终主号扫码与手动启动由父级在用户操作后验证。
