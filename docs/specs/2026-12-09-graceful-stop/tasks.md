# 任务拆分（Draft，待 Frozen 后执行）

> 铁律：先写测试、后改代码；每个任务单独可验收；不 git add/commit（lead 统一提交）；
> 不碰 `work/inspect-garden-dryrun.mjs`（走补丁）、不碰 `level-up-share-reward.mjs`/`video-reward.mjs`。

| # | 任务 | 目标 | 验收方式 |
| --- | --- | --- | --- |
| T0 | 只读侦察 + 本目录文档（本次已完成） | 搞清停止链路、写出 spec/tasks/acceptance | 文档存在、Status: Draft；未改业务代码 |
| T1 | `work/automation-errors.mjs` 动作边界改造（先红后绿） | 请求进行中不再因停止文件抛错；请求返回后不抛；下一个动作前抛 | 新增 `automation-errors.test.mjs`：① 请求中写停止文件 → 请求仍 resolve 且结果返回调用方；② 紧接着的下一次调用 → 不发请求、抛 user-stopped；③ 请求前已有停止 → 0 请求 |
| T2 | 新增 `work/automation-inflight.mjs`（TDD） | 在途记录：开始/结算/删除/恢复/归档/坏文件容错 | `automation-inflight.test.mjs` 全绿；断言文件内**没有** token 与参数原文 |
| T3 | 写 dryrun 补丁 `runtime/tmp/dryrun-patch/graceful-stop.md` | 让真实请求路径接上 T1/T2 | 补丁含唯一 BEFORE/AFTER 锚点；dryrun-integrator 可无歧义应用 |
| T4 | `work/system/process-manager-stop.mjs` + helpers：分阶段停止 | 软停/硬停/强杀三阶段 + `stopPhases` 返回 + 日志 | `process-manager.test.mjs` 新增用例：正常退出不等满、在途延长、超时强杀、阶段日志 |
| T5 | `work/system/process-manager.mjs`：参数与停止报告 | 读取 `AUTO_GRACEFUL_STOP_MS` / `AUTO_GRACEFUL_STOP_HARD_MS`，写 `runtime/system/last-stop.json` | 单测通过；报告字段齐全 |
| T6 | `work/system/server-lifecycle.mjs` + server.mjs | 退出总上限、`/api/runtime` 暴露 `inflightRecovery` | `system-server.test.mjs` 新增：关闭先收尾；超时写 timedOut；API 字段存在 |
| T7 | 打包/检查登记 | 新增模块进自动脚本清单 | `runtime/tmp/pkg/graceful-stop.txt` 含 `automation-inflight.mjs`；`node --check` 全绿 |
| T8 | 回归 + 交接 | 跑受影响测试、更新 acceptance/notes | 测试命令与结果写进 acceptance.md；未验证项如实标注 |
| T9 | （需 lead）9905 实机验证 | 点停止时正好在领奖励、强杀后重启 | 日志有三阶段轨迹、无重复请求、`inflightRecovered` 出现 |

依赖：T1、T2 可并行（不同文件）；T3 依赖 T1/T2 定稿；T4/T5/T6 依赖 T1 的边界语义定稿（但不改同一文件）；
T8 依赖全部；T9 需人工与账号，放在最后。
---

## 执行结果（2026-12-09 Frozen 后）

| # | 状态 | 证据 |
| --- | --- | --- |
| T0 文档 | ✅ | 本目录 5 份文档；spec Status: Frozen |
| T1 动作边界 | ✅ | `automation-errors.test.mjs` 6/6 |
| T2 在途模块 | ✅ | `automation-inflight.test.mjs` 10/10 |
| T3 dryrun 补丁 | ✅ 已交付，待 integrator 应用 | `runtime/tmp/dryrun-patch/graceful-stop.md`（4 个 Hunk） |
| T4 分阶段停止 | ✅ | `system-process-manager-stop-phases.test.mjs` 6/6 + `system-process-manager.test.mjs` 15/15 |
| T5 参数与停止报告 | ✅ | `runtime/system/last-stop.json` 断言在 T4 用例里 |
| T6 控制台收尾 + /api/runtime | ✅ | `system-server.test.mjs` 15/15 |
| T7 打包登记 | ✅ | `runtime/tmp/pkg/graceful-stop.txt` |
| T8 回归 | ✅ | 联合回归 **143/143**（9 个进程管理测试文件 + 3 个停止测试文件 + 4 组专项） |
| T9 9905 实机 | ⛔ 未做 | 需 lead 安排；铁律不连账号 |

补充：界面「正在收尾」提示原为「未做」，2026-12-09 已由子代理 stop-ui-hint 补做（纯前端显示，
数据用 `/api/runtime` 的 `stop` / `inflightRecovery` 与 `state.pendingAction`）；详见 progress.md、acceptance.md §5、notes.md §7。
