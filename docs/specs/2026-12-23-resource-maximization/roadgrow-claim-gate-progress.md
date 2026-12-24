# AUTO_ONLY=roadgrow-claim 成长之路候选单次领取门进度

- 日期：2026-12-24
- 任务：`tree-4d8edd577e4b1db5` / `roadgrow-claim-gate` / 团队任务 `task-168`
- 依据：`docs/specs/2026-12-23-resource-maximization/roadgrow-recon.md` §2/§3；lead 2026-12-24 11:33 只读扫描（测试号 score=34、gradeRecord=[0,1]、20 个达标未领免费候选、合计 44 分、60 分档 VIP 卡还差 26 分）；以及 lead 确认的「confirmed 记录不阻断下一次 once」口径。
- 状态：代码与聚焦单测完成；**未实机**（未连接游戏、未跑 once、未启动/停止控制台、未读取或修改 runtime 账号数据、未改配置/默认值、未提交 Git；未建分支/worktree）。

## 1. 实现范围

只新增默认关闭的 `AUTO_ONLY=roadgrow-claim` 单次候选领取门：仅在 `ACTION=auto-loop` + `Number(MAX_CYCLES)=1` 的 once 路径启用；登录后只读本次登录回包 `syncValue.roadGrow` 的 `progress`/`recvMap`，在静态白名单 20 个非 type=4 候选内按「达标且未领」实时选 1 个，发送前落盘 pending/in-flight，随后恰好一次 `gs.roadGrow.recv {id}`；回包 `recvMap` 明确含该 id 才记 confirmed。不调用 `lazySync`/土地刷新/心跳等任何其它业务接口，不领宝箱。

### 1.1 修改文件

- `work/roadgrow-claim-gate.mjs`（新增）：白名单/阶段常量、状态路径与读写、`planRoadGrowClaim` 纯判定、回包摘要、`runRoadGrowClaimOnly` 执行一次。无模块级可变状态。
- `work/automation-settings-readers.mjs`：`assertAutoOnlyValueKnown` 白名单加入 `roadgrow-claim`；新增 `resolveRoadGrowClaimAutoLoop`（非 once 抛 `AUTO_ONLY_ROADGROW_CLAIM_UNSAFE`）；`assertRegularGardenCycleAllowed` 新增 `AUTO_ONLY_ROADGROW_CLAIM_REGULAR_CYCLE_FORBIDDEN` 反向拒绝。
- `work/inspect-garden-dryrun.mjs`：新增 `runRoadGrowClaimAutoLoop` 适配器；`mainInternal` 在登录（`openGameWsSession` → `gs.index.login` 回包合并）之后、第一条 `gs.usr.lazySync` 之前路由；结束即 `ws.close()` 并返回；补齐导出。
- `work/system/package-green.mjs`：`WORK_FILES` 增加 `roadgrow-claim-gate.mjs`。
- `work/inspect-garden-cycle.auto-only-roadgrow-claim.test.mjs`（新增）：13 条聚焦测试。
- 本文件。

未改：`automation-settings-defaults.mjs`、`system/profile-settings-defaults.mjs`、任何账号设置/默认值；`automation-game-contract.mjs` 与 `experience-settlement*.mjs` 也不需要改——`gs.roadGrow.recv` 早已登记（domain `level-reward`、`argKeys:["id"]`）且经验归类为 `none`。

§18.6 五项：① 契约已登记（未改）；② 经验归类为 `none`（未改）；③ `package-green` 的 WORK_FILES 已加入；④ `npm run check` 的语法门禁动态覆盖 `work/**/*.mjs`（707 个文件通过）；⑤ `npm run typecheck` 0 条致命。

## 2. 启动前与路由

- `resolveRoadGrowClaimAutoLoop(env)`：只有 `AUTO_ONLY=roadgrow-claim` + `ACTION=auto-loop` + `Number(MAX_CYCLES)===1` 返回 `{requested:true, enabled:true, reason:"roadgrow-claim-single-cycle"}`；其它 AUTO_ONLY 值返回未启用；`roadgrow-claim` 但非 once 启动前抛 `AUTO_ONLY_ROADGROW_CLAIM_UNSAFE`（带 `reasons`）。
- `assertAutoOnlyValueKnown`：未设置/空串保持旧行为；`roadgrow-claim` 放行；拼错值仍 `AUTO_ONLY_UNKNOWN`。
- `assertRegularGardenCycleAllowed`：`AUTO_ONLY=roadgrow-claim` 时若意外进入常规整轮，在发出第一条周期请求前抛 `AUTO_ONLY_ROADGROW_CLAIM_REGULAR_CYCLE_FORBIDDEN`。
- 主入口路由位于其它 roadgrow 分支之后、`gs.usr.lazySync` 之前；只允许登录这一次业务同步，结束即关 WS 返回；不进入 `runGardenCycle`。

## 3. 实时判定（`planRoadGrowClaim(syncValue, config)`，任一不明确 → 零请求）

白名单（20 个，已排除 type=4；来自 lead 的 11:33 扫描 `candidateTaskIds`；**只作允许集合，不作为已达标的缓存**）：

```text
10000002, 10000003, 10000004, 10010001, 10060001, 10060002, 10080001, 10090001,
20020001, 20050001, 20120001, 30060001, 30070001, 30100001, 30110001, 30150001,
30170001, 30230001, 30240001, 30280001
```

1. **配置**：`loadRoadGrowScanConfig()` 读取当前激活 `c_task_roadGrow` 的 `tasks`；要求 `available=true`，且白名单 20 条全部存在、无重复、`type` 为有限数值且 `!== 4`、`value`/`score` 为非负有限数值、`bucket === floor(id/10000)`。缺项/缺值/type4/重复等分别记 `whitelist-config-*` 原因，全部零请求。
2. **账本与进度**：`readRoadGrowObject(syncValue)` 必须得到 `roadGrow`（或一致的 `$roadGrow`；两个别名不一致 → `roadgrow-conflict`）；`recvMap` 必须是 plain object（缺失 `ledger-missing`、数组等 `ledger-invalid`）；`progress` 必须是 plain object（缺失 `progress-missing`、数组等 `progress-invalid`）。
3. **白名单桶进度必须全部明确**：每个白名单任务的 `progress[bucket]` 必须是有限 number；缺失/字符串 → `whitelist-progress-unknown` 并整轮零请求（不把未知当 0）。
4. **候选**：白名单内 `progress[bucket] >= value` 且 `recvMap[id]` 为假（未领）的任务；按 `score` 降序、同分按白名单顺序，选第 1 个，`action="recv"`、`phase="eligible"`。非白名单任务（包括非白名单里达标的 type=4）永不加入候选；若白名单某条配置本身是 type=4 → 整轮 preflight-blocked。
5. **零请求的其它终态**：20 条白名单在 `recvMap` 全为真 → `all-claimed`；有明确账本但无达标未领候选 → `no-eligible`；状态路径缺失 → `preflight-blocked` + `state-path-unavailable`。

## 4. 独立状态文件与确认

- 路径：`runtime/system/roadgrow-gate/<profileId>.claims.json`（由 `PROFILE_SETTINGS_PATH` 上两级推导；与旧的 `<profileId>.json`、`<profileId>.box.json` 互不读写）。
- 结构：`{version:1, profileId, claims:[], lastObservation, updatedAt}`；每条 claim 为 `{attemptId, taskId, phase, iface:"gs.roadGrow.recv", args:{id:taskId}, budget:1, createdAt, updatedAt, ...}`。
- 发送前两次原子写（临时文件 + fsync + rename）：新 claim 先 `pending`，再 `in-flight`；两次都成功后才调用唯一一次 `gs.roadGrow.recv {id}`。写盘失败/无状态路径 → 零请求。
- 回包判定（`summarizeRoadGrowClaimResponse`）：
  - `errMsg` 为真 → `rejected`；
  - `value.roadGrow.recvMap`（或 `value.$roadGrow.recvMap`，兼容同响应 `value.recvMap` / `response.recvMap`）中该 `taskId` 为真 → `confirmed`；
  - 有回包但没有该 id 的明确已领确认 → `delivery-unknown`；请求抛错 → 业务拒绝类记 `rejected`，其余 `delivery-unknown`。不再重试。
- **阻断**：`claims` 里任何一条不是 `confirmed`（`pending`/`in-flight`/`rejected`/`delivery-unknown`），或状态文件 JSON 损坏、版本不对、`claims` 非数组、记录缺字段/非法 phase → `state-blocked`，之后一律零请求；**不自动清阻塞**、不改写损坏文件。
- **防重与下一次**：`confirmed` 的 `taskId` 永不再次选中（同时看回包 `recvMap` 与 state）；lead 已确认《confirmed 不阻断下一次 once，但每次仍最多 1 个请求，必须用新登录 sync 的 progress/recvMap 再确认》。下一次 once 若新登录账本显示上一 id 已领，则从未领候选中选下一个；若只有已 confirmed 的 id 仍被账本标未领且没有其它候选 → `state-blocked`（`state-ledger-conflict`）。

## 5. 测试与验证

- `node --test work/inspect-garden-cycle.auto-only-roadgrow-claim.test.mjs`：**13 pass / 0 fail**。覆盖：默认/非 once；unknown AUTO_ONLY；账本缺失/非法/冲突/进度未知/配置缺项/type4 配置零请求；达标未领恰好一次 `gs.roadGrow.recv {id}`；pending→in-flight 发送前状态；回包 recvMap 确认；已领选下一个；非白名单/type4 不选；全白名单已领零请求；pending/in-flight/rejected/delivery-unknown/损坏状态/旧 confirmed 不重发；失败/未知回包/抛错后阻断；独立状态路径；契约/经验归类/package-green/源码仅一个接口/路由位置断言。
- `node --test work/inspect-garden-cycle.auto-only-roadgrow.test.mjs work/inspect-garden-cycle.auto-only-roadgrow-scan.test.mjs work/inspect-garden-cycle.auto-only-roadgrow-box.test.mjs work/inspect-garden-cycle.auto-only-roadgrow-claim.test.mjs`：**49 pass / 0 fail**。
- `node --test work/system-check-script.test.mjs work/system-package-plan.test.mjs work/system-profile-t4-boundary.test.mjs work/inspect-garden-cycle.auto-only-pearl.test.mjs work/inspect-garden-cycle.auto-only-flower-rack.test.mjs`：**38 pass / 0 fail**。
- `npm run check`：语法检查 707 个文件通过；类型门禁致命 0 处 / 基线 0。

## 6. 风险与未验证

- **未实机**：真实登录回包能否稳定满足「20 个白名单桶的 progress 均为有限数值」仍未验证；任一桶缺失/为字符串会按设计零请求（`whitelist-progress-unknown`）。若 11:33 扫描之后新登录出现白名单外达标候选，按设计忽略（本轮可能选不到，绝不扩白名单）。
- 成功只认回包中该 id 的 recvMap 明确为真；若服务端成功但回包不带 recvMap/不带 id，会记 `delivery-unknown` 并阻断后续（需人工核查状态，不自动重试）。
- 得分排序按配置 `score` 降序、同分按白名单顺序（不是按道具市价估值）；每次只发 1 个请求。
- 若 `c_task_roadGrow` 配置变化导致白名单某条缺失或变成 type=4，本门整轮零请求，需要重新核对白名单/配置。
- 与旧 probe/box 状态文件完全独立；旧 confirmed record 不影响本门，本门也不读旧文件。

## 7. 下一步建议

由 lead 决定是否安排受控实机：每次仅 1 次登录 + 至多 1 次 `gs.roadGrow.recv {id}`；先确认默认关零请求，再开 `AUTO_ONLY=roadgrow-claim` once 验证 `confirmed` 与回包 recvMap；之后每次重新 once，用新登录 sync 判定下一个候选，人工观察状态文件；任何 `state-blocked`（尤其 rejected/delivery-unknown）先人工核对，不删状态不重试。
