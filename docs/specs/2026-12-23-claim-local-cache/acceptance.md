# 验收记录（2026-12-23）

## 自动验收（已运行）

| 用例/目标 | 结果 | 依据 |
| --- | --- | --- |
| 重启后已成功领取的档位不再请求 | 通过 | `work/order-milestone-ledger.test.mjs`：首轮 1 次 recv，重启同 sync（recvIds 仍旧）0 次 recv |
| pending 恢复不重发；服务端确认后转 claimed | 通过 | 预置 pending 账本零请求；sync recvIds 含目标后仍零请求且账本转 claimed |
| 失败冷却跨重启生效、到期可重试 | 通过 | 失败后 cooldownUntil=NOW+600000；重启冷却内 0 请求；到期后 1 次请求 |
| 跨服务端日新配额可领取（旧日 claimed 不挡） | 通过 | rTime 换到 2026-06-17 后同档位发出 1 次 recv，账本 dayKey 更新 |
| 服务端已显示领取不重复请求并写本地 | 通过 | recvIds=[1] 时 0 请求，账本 tiers[1]=claimed |
| 缓存损坏/缺失 fail-closed | 通过 | 缺失与损坏均 0 请求并写 blocked=true；同日重启仍 0 请求；次日起可恢复 |
| 新花领取/分享缓存损坏 fail-closed | 通过 | 各自测试文件新增“缓存损坏 fail-closed”用例，0 请求、reason=state-invalid |
| 打包保留新账本目录并纳入模块 | 通过 | `work/system-package-plan.test.mjs` 7/7，新目录/新模块已入 package-green 白名单 |
| 既有里程碑/订单状态/培育领取分享回归 | 通过 | 目标测试合计 53 + 打包 7 通过 |
| 语法门禁 + 类型门禁 | 通过 | `node tools/check-all.mjs`：695 文件语法通过，致命类型错误 0（基线 0） |

## 未验证项（不得算通过）
- 未实机验证：本任务明确禁止实机请求与重启 43722；真实服务端 rTime 跨日回包、同步滞后窗口、真实崩溃恢复与打包产物运行均未实测。
- 全量测试未跑：由 lead 统一执行。
