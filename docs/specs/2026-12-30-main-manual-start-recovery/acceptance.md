# 验收记录

## 自动验收标准

- [x] A1：runner `confirmFreshLogin(profileId)` 同时清除该 profile 的内存 `recentExits` 与持久 session-expired 退出，下一次 `runtime()` 的 `lastTaskExits[profileId]` 不再含该旧记录，`readLastTaskExits` 磁盘同样清除。证据：recovery-flow 19/19，含新增真实 runner 单测。
- [x] A2：该接口不删除其他 profile 的 session-expired，也不删除任何 profile 的其他退出原因；重复调用返回未清除。证据：同上新增单测；扫码集成同时断言另一 profile 旧记录保留。
- [x] A3：完整扫码写回后，系统 API 的 runtime 视图不含该 profile 旧 session-expired；扫码不自动启动；手动 POST start 返回 200 并启动一次。证据：alipay-login 18/18，含新增真实 runner 端到端与假 worker。
- [x] A4：预置 `desiredState: stopped`、`recoveryStatus: blocked` 的期望记录在扫码后保持 blocked；手动启动后由既有协调逻辑覆盖为 running/running。证据：新增端到端断言。
- [x] A5：目标档案已存在但扫码后仍缺 `BABI_TOKEN`/`OPEN_ID` 时，写回成功提示保留，但旧 session-expired 不清除，手动启动仍返回 422 SESSION_EXPIRED；既有缺凭据门禁测试继续通过。证据：新增端到端负例 + alipay-login 全文件 18/18。
- [x] A6：受影响直接/相邻测试、`npm run check`、`npm run typecheck`、`git diff --check` 通过，且 `git diff --check` 退出码为 0。精确计数见 progress.md。
- [x] A7：`profileStore.writeJsonAtomic` 覆盖 rename 遇到 `EACCES`/`EBUSY`/`EPERM` 时使用同一 tmp 有限重试；重试成功不损坏新内容、无残留 tmp。证据：新增测试通过（EPERM、EBUSY、EACCES 序列后写入成功）。
- [x] A8：有限重试耗尽仍抛最后一次原始错误；旧档案内容未被替换；无残留 tmp；非瞬时错误（既有 EIO 用例）不重试。证据：新增终止重试测试 + 既有队列恢复测试，persistence 16/16。

## 人工/实机验收（本子任务不执行）

- 父级负责最终确认：用户重新扫码写回成功、旧 `session-expired` 不再阻塞并手动启动成功。父级 2026-12-30 回报：正式导入重试成功，16:22 主号已通过正式 start 运行 ready 健康；这是父级证据，本子任务未连接/启停账号，不把它记作自己执行的实机验收。

- lead 独立复核补充：直接三文件 53/53、相邻 7 文件 94/94、类型门禁致命 0、npm run check 与 diff check exit 0。
- 实机恢复已由 lead 完成（2026-12-31 00:24–00:32 CST）：用正式 import 重试扫码所捕获三字段 → 官方 validate exit 0 → 正式 start 后 active/ready/healthy/error0，随后持续到 c12。此链路是旧控制台+validate 清旧记录，**没有宣称新增 `confirmFreshLogin`/重试路径已实机加载**；新增代码在下次重启才启用，当前证据为离线回归。主号已安排 07:30 单次自动 stop，明早结果待回填。


## 最终夜间验收（lead）

- 手动停止/重新启动成功：2026-12-31 01:05:35 CST新进程 ready，后续同一进程运行至07:30，最终548轮，health healthy、cycleError0。
- 用户要求落实：07:30:55 CST通过正式API只停主号，exit0/user-stopped；activeCount0，主号和测试号desired/recovery皆stopped，单次日程ended。
- 诚实边界：确认旧退出清除的新代码和rename重试已随新worker加载，但前者尚未经第二次真实扫码路径自然触发，后者仅注入测试；share5退避独立验收见921aaae及220093e。
