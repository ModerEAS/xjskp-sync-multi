已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

# R88 进度：双倍金币续期门控最小修复

- 任务：`task-250` rev50，`doublegold-renewal-fix-r88`。
- 当前状态：**代码、测试、文档已完成；lead已复核并提交，尚未部署。** 未部署、未重启、未联网、未请求、未实机；运行中测试号仍是旧worker旧码（按指派保持至跨日验收）。
- 最终门控：`getDoubleGoldStatus(syncValue,nowMs).active`为true（`remainingMs>0`）→share11绝不发；已到期→允许；缺同步/缺`videoDouble`等unknown→仍允许，失败沿用10分钟冷却、最小间隔不变。无新等待阈值。

## 1. 修改清单

| 文件（仅这些业务/测试文件；另本目录plan/progress） | 改动 |
| --- | --- |
| `work/automation-settings-defaults.mjs` | 删除已无意义的`DOUBLE_GOLD_RENEW_LEAD_MS`、20分钟默认及env覆盖；留R88事实注释，不改其它默认 |
| `work/automation-settings-readers.mjs` | 删除旧常量导入；`shouldClaimDoubleGoldVideo(syncValue,nowMs=Date.now())`仅以`!active`为可续，unknown仍true；更新注释 |
| `work/video-share-line.mjs` | 去掉旧常量import及阈值注释；同一`decisionAtMs`供gate与日志使用；skip仅active时出现，删`renewLeadMs`，`reason=buff-active-wait-expiry`；其余分享/额度/冷却逻辑不动 |
| `work/system/action-log-rule-tables.mjs` | 动作日志skip文案改“仍有效，等到期后再续”。任务清单里写的是扁平`work/action-log-*.mjs`，实际授权可改的映射文件在`work/system/`，仅改该一行并明确报备 |
| `work/video-share-confirmed-quota.test.mjs` | 新增4测试：纯gate active/边界/unknown；A路径active5分钟0请求+新日志；到期允许同形参数1次；unknown失败10分钟冷却内0请求、冷却后才可再试 |
| `work/system-action-log.test.mjs` | 新增1测试：渲染新skip文案，旧文案失败 |

## 2. 红→绿证据

- **先红**：只加测试后、未改实现时运行`node --test work/video-share-confirmed-quota.test.mjs work/system-action-log.test.mjs`，退出码**1**。旧实现下新增的“active即使旧20分钟窗内也不续”A路径请求了1次、纯gate断言失败、旧动作文案仍是“还没到续期时间”，新测试失败；到期允许与unknown/冷却回归在原实现上为绿，保留作防回退。
- **后绿**：最小实现后同命令退出码**0**。最初两文件39项；最终相关集合扩大到下述413项。
- 相关直接消费者/相邻动作日志回归：`node --test` 覆盖`automation-settings-readers/defaults`直接导入测试、`video-reward`、`video-share-claim-cache`、`video-share-confirmed-quota`、`video-share-cooldown`、`system-action-log`及effects/view等，**413 tests / 413 pass / 0 fail / exit0**。
- `npm run typecheck`：exit0；语法+类型门禁，共4043诊断，4037忽略、6查询串误报，致命0/基线0。
- `npm run check`：exit0；772个文件`node --check`通过，类型致命0/基线0。曾在实现后与最终同一时刻日志微调后各跑一次，最终记录为改动全部完成后的结果。

## 3. 最终实现核对

- active：`remainingMs>0`无论剩3h、5min、1ms均false→不加入targets→0请求；仅输出skip，含cycle、同一采样`remainingMs`、新reason，不含旧阈值字段。
- 到期：`remainingMs==0`（边界）或负→true→原流程shares；到期E2E恰1次`gs.usr.share {shareId:11,ext:{opType:1}}`。
- unknown：无sync或sync无`videoDouble`→true。测试第一次失败后仅1次调用；+61秒最小间隔已过但冷却中仍0新增；冷却结束+1ms后允许下一次并刷新冷却。成功响应带`videoDouble`时由既有合并/active gate停发。
- 未改请求ext、额度999、`classifyVideoShareFailure`、10分钟unknown冷却、60秒共享最小间隔、任何其它奖励开关或默值。仓库全局检索旧常量/env/旧reason/旧动作文案：运行代码中仅剩历史findings和本计划说明；新增测试断言无`renewLeadMs`。
- 修改文件SHA-256前12位/行数（本地工作树，不是提交哈希）：

| 文件 | sha256前12 | 行数 |
| --- | --- | ---: |
| `work/automation-settings-defaults.mjs` | 593a36e1fad0 | 137 |
| `work/automation-settings-readers.mjs` | 3160b05d8c1c | 1258 |
| `work/video-share-line.mjs` | 93d9464cf135 | 361 |
| `work/system/action-log-rule-tables.mjs` | 194991a59b61 | 78 |
| `work/video-share-confirmed-quota.test.mjs` | 2cb0da9b1c6a | 298 |
| `work/system-action-log.test.mjs` | 805e380340b7 | 580 |

## 4. 未做/风险与交付注意

- 未提交、未部署、未重启、未调用真实share/账号/worker；未运行跨日实机验收。必须等Lead复核并把新码统一带入下一部署后才生效；当前运行测试号旧码如旧表现属预期，不在本任务去修复/干扰。
- 未手工清冷却或改运行账本。时钟偏差仍可能在到期瞬间造成一次`$dataErr`，由现有10分钟冷却兜底；未新增时钟缓冲或额外请求逻辑。
- 这是减少已知无效提前续期、可靠性/降噪，不宣称直接增收；不重新评估实时金币倍率。
- 既有工作树未跟踪`%SystemDrive%/`非本轮产生未触碰。未改其他文件、默认、依赖或合同。
- 下一步：按计划统一部署后再安排跨日验收。

## lead 复核

- 审阅active门控、到期允许、unknown仍试探、10分钟冷却不变及动作日志文案差异；全仓`work`已无旧20分钟常量和env名引用。
- 独立复跑8个相关测试文件（视频奖励/门控/冷却/claim cache/动作日志/waterwheel-video）：**128/128通过**；typecheck exit0、致命0。未重启测试号；待12-30零点验证后再统一加载。
