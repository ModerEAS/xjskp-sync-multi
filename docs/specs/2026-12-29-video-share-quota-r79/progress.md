已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

# progress — share10 成功后超额请求最小修复

- 范围：task-250 rev26，tree=`tree-4d8edd577e4b1db5`，tasks=`share10-quota-fix-r79`。不改 findings.md，不实机、不碰运行中worker/设置/状态、不提交。

## 1. 计划与红测（改生产代码之前）

- 已写 `plan.md`。
- 已先写独立测试 `work/video-share-confirmed-quota.test.mjs`（6个 test）；现有产品测试文件未改。
- 首次 `node --test work/video-share-confirmed-quota.test.mjs`：exit 1，tests 6 / pass 0 / fail 6。六项都先撞到旧 `createAutomationState()` 没有 `videoShareConfirmedUsage`，尚未改生产代码。

## 2. 最小实现（生产文件6个）

- `work/automation-state.mjs`：factory 新独立内存 `Map` `videoShareConfirmedUsage`。
- `work/share-quota.mjs`：纯读写 helper `getConfirmedShareUsage`/`recordConfirmedShareUsage`；额度结果/日志加 `confirmedUsedCount`；当确认数>0且大于同步用量或补足未知用量时 `usedCount=确认数, usedSource=confirmed-success`；未命中confirmed时旧路径不变。
- `work/video-share-line.mjs`：A入口`claimConfiguredVideoShares`把同一state Map传入`buildShareQuotaPlan`；`claimVideoShareWithThrottle`仅当`claim.ok && claim.result.value`时按确认时的本地日+shareId加一；失败分支/终态原样。
- `work/automation-config-cache.mjs`：`checkVideoShareQuota`可选第4参`confirmedUsage`透传；旧3参调用不变。
- `work/waterwheel-bucket-line.mjs`：A+领桶前额度检查传`state.videoShareConfirmedUsage`。
- `work/video-reward.mjs`：仅重导出2个新helper；其他字段/逻辑不变。
- 无新增生产模块；只新增1个测试文件和2个文档。未动持久终态、设置默认、运行中worker、状态文件或资源响应合并；成功仍不写持久账本。

## 3. 本轮实际验证（全部离线/桩）

| 命令/范围 | 结果 |
| --- | --- |
| 红基线：`node --test work/video-share-confirmed-quota.test.mjs` | exit 1；tests 6，pass 0，fail 6 |
| 目标绿：`node --test work/video-share-confirmed-quota.test.mjs` | **exit 0；tests 6，pass 6，fail 0，cancelled 0，skipped 0**（最终复跑 duration_ms 512.9574；耗时非验收值） |
| 相邻：video-reward、video-share-cooldown、video-share-claim-cache、inspect-garden-cycle.waterwheel-video/water-authority/bucket/switches、waterwheel-failure-backoff 共8个现有测试文件 | **exit 0；tests 79，pass 79，fail 0，cancelled 0，skipped 0，duration_ms 21717.3647** |
| `node --check` 相关业务文件+目标测试 | 全部exit 0（6业务+1测试） |
| `npm run typecheck`（清理测试死代码后） | **exit 0；致命0处/基线0；共4035诊断=已忽略4029非致命+6已知查询串误报；未更新基线** |
| `node runtime/tmp/_missing2.mjs` | exit 0；checked 0 new modules；files with suspicious refs 0。未新增生产模块，无需merge-pkg |
| `git diff --check` | exit 0，无输出 |

类型门禁首跑曾暴露新测试清理后残留的2个未定义引用（stateBefore/logs 位于提前return后的死代码）；已删除死代码，`node --check`与typecheck重跑均绿，未改门禁基线。

## 4. 绿色断言实际覆盖

1. A路径share10 limit=2：第1/2轮服务端成功返回后内存累计1→2；第3/4轮均0请求，日志 `videoShareQuotaExhausted` 带usedCount=2、usedSource=confirmed-success、limit=2。
2. sync为脏JSON/缺失：第1次成功后仍可从确认计数读usageKnown=true/usedCount=1/remaining=1放行；第2次后exhausted。
3. 同日sync说1、确认说2取2；旧同步对象只读未改。23:58本地日起始连两次成功后，次日00:00本地日新key从0起算，允许且新日确认数1；旧日值保留只影响旧key。更大的同步用量2在确认0/1时不会被覆盖。
4. 失败/未知（含code12）不增加确认数；外层ok仍只是已尝试；code12冷却表仍在，后续请求0。
5. A与A+同state：A确认share9后A+ `checkVideoShareQuota` 读到确认1；再经同一throttle确认到6后A下一轮0请求，日志带usedCount=6/confirmed-success。
6. `createAutomationState`每次新建独立Map；空Map+无sync仍原fail-open `unknown-usage`；门控不改sync对象。

## 5. 未做与残余风险

- **未做实机验证、未发任何请求、未重启/加载到运行中worker**：运行中进程仍是旧代码；本补丁尚未获得真实服务端行为证明。实机预算见plan：本轮0；后续另授权/部署后新进程，share10最多2条成功请求/本地日，预期第3轮前停发，不能靠加发第3次验收。
- 只保同进程成功确认；重启丢失不宣称修复。重启后若同步仍滞后，服务端拒绝/冷却兜底仍会兜到最后一次；跨重启持久化是明确不做项。
- 确认数由`claim.ok && result.value`判定，只证服务端给出成功应答，不解析余额、不证道具实际到账；回包装态但未到账仍无法由本补丁识别。
- 请求在服务端成功但客户端超时/抛错时不计确认（失败/未知不加的要求），可能仍依赖同步刷新或拒绝兜底；不是到账重试机制。
- 只覆盖经`claimVideoShareWithThrottle`的A/A+分享视频入口；商城免费礼包share8/15的独立流程没用此确认表，不扩大本次范围。
- 未跑全仓npm test/全量check-all（任务要求的目标+相邻门禁已跑）；未提交、未push。

## 6. lead 复核与范围确认

- 独立审阅六业务文件 diff：成功确认仅由 `claim.ok && result.value` 驱动；`automation-state`、`automation-config-cache`、`waterwheel-bucket-line` 是让同一 Map 到达 A/A+ 的必要接线，接受为本修复的组成部分；未改旧测试、持久账本、设置或默认。
- 独立实跑新测+8个相邻文件：**85 项 / 85 通过 / 0 失败**；typecheck exit 0、致命 0；`_missing2` 新模块 0/可疑 0；`git diff --check` 通过。
- 仍为离线验证：运行中的测试号进程仍加载旧代码，部署与实机验收需另行受控重启并记请求预算。

## 7. 受控部署与实机观察（lead）

- 2026-12-29 01:46 CST 首次尝试 POST stop 时因未带 JSON Content-Type 返回 HTTP 415；随后只读核对两号 startedAt 未变、均在运行，确认没有发生停止。
- 带 `Content-Type: application/json` 与 `{}` 后：只对测试号 POST stop，HTTP 200；轮询至测试号从 activeTasks 消失，期间主号仍 active；随后只对测试号 POST start，HTTP 200，测试号新 `startedAt=2026-12-28T17:47:10.116Z`（旧进程为 `16:43:53.532Z`），主号 `startedAt=2026-12-28T15:52:06.104Z` 前后不变。
- 新进程加载已提交 `75bcacc` 的修复代码。就绪后读到 cycle 1→3，`loginState=normal`、`cycleErrorCount=0`、`automationStopped=null`；期间唯一视频失败是 share14「还未加入公会」，没有再出现 share10 请求（当天额度已被旧进程用满，新进程没有加发）。
- **仍缺的实机证明**：本次重启后 `videoShareConfirmedUsage` 是空 Map，而当天 share10 的 2 次额度此前已耗尽。新进程没有重复请求证明启动同步已识别已用额度；尚不能证明「同一新进程连续成功两次后第三次零请求」这条修复核心。需保持该进程到下一个本地日（2026-12-30 00:00 Asia/Shanghai）后观察：第1/2次成功→确认用量1→2→后续门控停发；在获得该证据前不把修复称为已完成实机验收，也不加发第3条验证拒绝。
- 同日已实机确认的新事实：恢复后 cycle1 的普通日签调用 `gs.sign.sign{patchDay:null}` 返回 `reward.itemId=1002,count=80,err=null`；不将其作为修复证据，也不把还未验证的七日登录算成可领。
