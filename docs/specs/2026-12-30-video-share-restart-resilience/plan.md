已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md、docs/guides/splitting.md

# 视频分享额度：同日重启恢复与 shareTot 防回退（2026-12-30）

Status: 已实施（离线验证完成；未实机、未提交、未重启 worker）

## 目标与不变量

- 只把 `claim.ok && result.value` 当作已确认成功并计数；失败/未知/`ok` 但无 value 不记成功。
- 已确认成功按「本地日 + shareId」持久化；同日重启后仍参与额度门，跨本地日重置。
- 同步用量与确认数取 max，来源沿用 `usedSource`（`recvCnt`/`shareCnt`/`daily-reset`/`confirmed-success` 等）；确认数不覆写更大的同步用量。
- shareTot 专并不让部分/空/稀疏/更小回包抹掉旧 shareId 或旧计数；明确跨日按新日记录计数。
- 请求顺序、间隔、单轮/每日上限、开关默认值不变；code12 等失败后的当天冷却和“绝不追加请求”不变。
- 持久护栏按 shareId 分文件：坏账本或写失败只停对应 shareId；正常成功回显不能因落盘失败被当成请求失败。

## 根因证据（静态代码）

1. 成功确认只在内存：改前 `work/video-share-line.mjs` 成功后仅调 `recordConfirmedShareUsage(videoShareConfirmedUsage, ...)`；`work/share-quota.mjs:recordConfirmedShareUsage` 只做 Map.set；Map 由 `work/automation-state.mjs` 的 createAutomationState 新建，重启即空。没有成功确认的持久化/恢复。
2. 同步快照被部分回包整段覆盖：改前 `work/garden-state.mjs:mergeGameSync` 用 `{...base,...update}` 且没有 shareTot 专并；`work/special-order-submit-line.mjs:248` 成功订单回包后 `next = mergeLandSync(next, rsp.value)`，`:392` 把 `next` 作为 syncValue 回传，主循环 `work/inspect-garden-dryrun.mjs:767` 接收。回包里的稀疏/空 shareTot 会替换旧 shareTot，让 share10 的 recvCnt 变小或未知。其它调用 mergeGameSync 并收到含 shareTot 回包的路径同样受影响（同一结构性缺口）。
3. 合起来解释回归：旧进程同进程的确认 Map 掩盖了快照回退；新进程 Map 为空，c1–c3 还能从刚登录的完整 shareTot 读到 2，c3 成功订单回包合并后 c4 读不到 2，于是发出可预见的第三次并被 code12 拒绝。

## 最小实现

- `work/video-share-usage-ledger.mjs`（新增）：按 shareId 分文件的确认用量账本（本地日键、confirmedCount、pending）；读坏/不可读/残留 pending 只停该 shareId；真正发请求前先原子写 pending，写不成不发；成功后才 +1 并立刻落盘 pending=false；失败/未知只清 pending 不加数。目录 `runtime/system/video-share-confirmed-usage/<profileId>/share-<shareId>.json`（`VIDEO_SHARE_CONFIRMED_USAGE_DIR` 可覆盖）。
- `work/automation-state.mjs`：新增独立 `videoShareConfirmedUsageGuard` Map（按本地日键记录该 shareId 停发原因）。
- `work/video-share-line.mjs`：A 路径额度门前恢复持久确认数并按 shareId 挡坏账本；throttle 内恢复、检查确认额度（含同一 shareId 多 ext 档位在成功后再次检查）、逐个请求写 pending、成功/失败后用账本收尾；A/A+ 共用。
- `work/share-quota.mjs`：导出本地日/确认键 helper；新增纯函数 `mergeShareTot`（缺失字段保留、同本地日计数 max、明确跨日按新日、旧日迟到回包忽略、时间未知只取 max；支持 map/list/扁平/迷你键）。
- `work/garden-state.mjs`：mergeGameSync 在 base/update 有 shareTot 时改用 `mergeShareTot`。
- `work/system/package-green.mjs`：WORK_FILES 增加新模块一行。
- 未改请求调用顺序、间隔、默认开关、主文件/waterwheel/特殊订单调用方。

## 验收与未实机事项

- 离线：先红后绿、固定相邻回归、`npm run check`；数字见 progress.md。
- 未实机、未连账号、未发任何游戏请求、未重启/启停 worker、未写 runtime/、未提交/推送。实机需 lead 在安全时机部署后再验证。
- 残余风险/边界：确认账本在无 profile 路径且未设覆盖目录时为未配置（沿用旧内存行为；生产由 PROFILE_SETTINGS_PATH + PROFILE_ID 推导，与现有终态账本相同）。成功落盘失败时同进程停发该 shareId 且保留正常成功回显；磁盘若已成功写 pending，重启凭 pending 继续停发。若写 pending 前磁盘不可写，则不发送该 shareId、不记成功；恢复可写后该请求从未发出，可重试。shareTot 时间未知时保守取 max，可能把未知日旧计数当今日（宁可少发，不制造超发）。
