已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md、docs/guides/splitting.md

# progress — 视频分享额度重启恢复与 shareTot 专并

- 任务：tree-4d8edd577e4b1db5 / tasks=share10-restart-resilience-r97,share10-quota-live-validation-r79；共享任务 task-52（rev7，owner share-quota-recovery）。

## 基线（改业务代码前，固定集合）

- 9 文件：video-share-confirmed-quota、video-share-cooldown、video-share-claim-cache、video-reward、garden-state、garden-state.sparse-sync、claim-terminal-ledger、inspect-garden-cycle.waterwheel-video、inspect-garden-cycle.special-order-explicit-task。
- 基线：`node --test <9文件>` → exit 0；tests 113 / pass 113 / fail 0。
- 新增 `work/video-share-confirmed-usage.test.mjs` 先跑（仅旧代码）→ exit 1；tests 7 / pass 0 / fail 7（全部为账本未落盘/未恢复或 shareTot 被覆盖导致）。

## 实现后验证（均离线/桩请求）

| 命令/范围 | 结果 |
| --- | --- |
| 新测试：`node --test work/video-share-confirmed-usage.test.mjs` | exit 0；tests 7 / pass 7 / fail 0 |
| 新测试 + 上述 9 个固定相邻文件 | exit 0；tests 120 / pass 120 / fail 0 |
| 扩展相邻 20 文件（garden-state.activity-sync/order-sync/plant/water-gold、special-order*、waterwheel*、video-order*、share-reward 系列、automation-module-health、system-package-plan、system-check-script） | tests 164 / pass 163 / fail 1；唯一失败 `inspect-garden-cycle.special-order-refresh.test.mjs` 的 `runGardenCycle tries decorate at trigger-adjacent total when satin fails`（期望两个 finish 请求，实际 []）。已用 `git archive HEAD work` 导出到临时目录在未改动 HEAD 复跑，同样 fail 1，属于既有失败，与本次改动无关。 |
| `npm run check`（check-all：774 文件语法 + 类型门禁） | exit 0；致命类型错误 0 / 基线 0，语法全过 |
| `git diff --check` | 无输出（通过） |
| 改动文件 `node --check` | 全部通过 |

## 新增测试名（work/video-share-confirmed-usage.test.mjs）

1. 同日重启：前两次成功已落盘，新 state 的 share10 第三次 0 请求；跨本地日恢复可领
2. shareTot 专并：别的 share、空回包、稀疏字段、同日更小计数都不让 share10 用量倒退
3. 损坏的 share10 账本只停 share10，share9 仍可正常发；share10 重启后仍停
4. 发请求前落盘失败：share10 0 请求、不产生成功计数，share9 不受影响
5. 成功后确认落盘失败：成功回显仍正常、不发失败冷却；同进程停发，重启凭 pending 不重发
6. 失败/未知应答不记确认成功，也不落成功数；新进程仍可按原语义继续
7. 多 shareId 通用：share9 六次成功落盘，新 state 第7次 0 请求（A/A+共用入口）

## 改动文件

- 业务：work/video-share-usage-ledger.mjs（新）、work/video-share-line.mjs、work/share-quota.mjs、work/garden-state.mjs、work/automation-state.mjs、work/system/package-green.mjs
- 测试：work/video-share-confirmed-usage.test.mjs（新）
- 说明：docs/specs/2026-12-30-video-share-restart-resilience/plan.md、progress.md

## 未实机/下一步

- 未连账号、未发游戏请求、未启停 worker/控制台、未碰 runtime/、未提交/push/worktree。当前运行中 worker 仍是启动时代码；本轮改动要经 lead 审核打包并在安全时机重启后才生效。
- 建议 lead：审核 diff 与门禁；不要在本日再触发 share10（现有进程已处 claimed 冷却）；选安全窗口重启加载新版，等下一次自然同日成功两次后观察新持久文件和跨重启不再多发。
