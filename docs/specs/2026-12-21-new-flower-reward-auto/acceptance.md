# 验收记录：自动补领已成熟的新花培育奖励（task-123）

## 自动验收（通过）

- `node --test work/cultivation-recv-reward.test.mjs` → 14/14 通过（先写核心行为测试并确认缺模块失败，再实现；实机后把 REAL_MACHINE_VERIFIED 断言改为 true 并复跑）。
- `node --test work/cultivation-recv-reward.test.mjs work/cultivation-share-reward.test.mjs work/automation-game-contract.test.mjs work/experience-settlement.test.mjs` → 41/41 通过（实机后复跑）。
- `node --test work/dryrun-callsite-arity.test.mjs work/dryrun-source-bundle.test.mjs work/flower-upgrade-state.test.mjs work/inspect-garden-cycle.flower-upgrade-and-order-milestone.test.mjs work/system-check-script.test.mjs work/system-package-plan.test.mjs` → 38/38 通过（含重打包保留两个培育账本目录的断言）。
- `node --test work/game-code-compatibility.test.mjs work/automation-settings-defaults.test.mjs` → 7/7 通过。
- `node --check` 全部改动 .mjs → 0 错；`node tools/check-all.mjs` → 通过：语法 681 文件；类型门禁致命 0 / 基线 0（实机标记改动后复跑）。

## 实机验收（已通过，2026-12-21 19:34–19:38，仅测试号）

- 实机前：发现测试号有原本在跑的旧循环（非本模块触发），主线先停止它并确认两个账号 active=0、desired-state=stopped；控制台 43722 保持运行未重启。实机前同步候选是 23008（status=1、isRecvShareRwd=0）；23007 早已为 status=2/isRecvShareRwd=1（18:51 已领 share7），不再作为候选。
- 首轮 once：日志恰好 1 次 `cultivationRecvClaimPlan`（23008）与 1 次 `cultivationRecvClaimResult`（claimed=true、saved=true、error=null、responseHasUsrTot=false）；发出 1 条 `gs.cultivate.recv {flowerId:23008}`。真实回包键 `taskTot/cultivateTot/collectRwdTot/roadGrow/usrStatsTot`，带 `cultivateTot`。同轮 share7 模块看到真实回包中 23008 status=2，发 1 条 `gs.usr.share {shareId:7,ext:{opType:1,id:23008}}`，awarded=true、saved=true、error=null；下一轮前读取到 `attemptedFlowerIds=[23008]`、`claimedFlowerIds=[23008]`、`pending=null`、`attemptsTotal=1`、`maturedFlowerIds=[]`，无 `gs.cultivate.cultivate`。
- 次轮 once：新模块只记 `cultivationRecvSkip reason=no-candidates` 与 `cultivationShareRewardSkip reason=no-candidates`；0 条 `gs.cultivate.recv`、0 条 `gs.usr.share`；服务端同步后 23008 status=2/isRecvShareRwd=1、share 账本 claimed=8/eligible=0/pendingRecv=0；attemptsTotal 仍 1，冷却空。
- 实机后：代码 `CULTIVATION_RECV_REAL_MACHINE_VERIFIED=true`，默认开，仅 env `AUTO_CULTIVATION_RECV=0` 关闭；两轮后 activeTasks=0、两个账号 desired-state=stopped；服务器端口 43722 保持监听。
- 证据：脱敏摘要 `runtime/tmp/play-20261221/live/recv1-summary.json`、`recv2-summary.json`（未跟踪，不进 Git）；原始状态/日志留 runtime。

## 未验证 / 限制（如实）

- 主线 42 的独立推进未复验：实机前主线已被其它运行推进到 49（23007 已处理），因此无法把「42 从 6/7→7/7 并领 [22007,1]」归因于本轮 recv；只验证了 recv 受理与 status 1→2、share7 同轮领奖、次轮零重复。
- recv 回包无 `$usrTot`，未观察到直接经验道具；经验归类保持 none。若后续证明有直接经验，需改 conditional 并补估算。
- 两轮 once 仍运行原有自动化（正常购买等），金币/资源变化不全来自本模块；本模块自身只发出上述 1 条 recv 与 1 条 share7，次轮 0 条。
- 主线复跑全量回归：2433 tests / 2403 pass / 30 fail；30 条 = 29 条既有已知红（18 runGardenCycle + 9 未覆盖组 + 2 experience guard view，见 known-red-baseline）+ 1 条既有偶发 `system-server-api-runtime`（该文件单独复跑 12/12 通过）。此前全量中因新模块注释出现未登记接口字面量（未实际调用）导致 runtime-artifact-baseline 红 1 条；已把注释改为“培育开种接口（cultivate.cultivate）”，复跑 runtime-artifact-baseline + game-code-compatibility + cultivation-recv 单测共 25/25 通过，最终全量无新增红。