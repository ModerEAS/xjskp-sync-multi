# 保护状态 GET 一致快照修复进度

更新：2026-12-28（回合70，task-228）。状态：实现及离线验证完成，待 lead 复核。

## 授权与边界

- 用户经 lead 授权：在经验保护 guard 的只读 GET 上做有界一致快照最小修复，先红测后绿；仅写 `work/` 必要源码/测试及本可靠性 spec。未授权实机、网络写、自动恢复/重试、控制语义调整。
- 未改 invalid/breached/block/结算/清除判定、持久化格式、既有 getter；未增加写，未自动清持久无效态。HTTP GET 成功字段仍为 `profileId`、`state`、`pendingRearm`、`pendingSettlement`、`pendingSettlementRecovery`，顺序和含义不变。

## 改动

- `work/experience-guard-state-store.mjs`：`readDisk` 可选接收观测快照已读的 pending，并可选强制重读主状态；无参原路径不变。
- `work/experience-guard-state-machine.mjs`：新增只读 `getObservationSnapshot()`，一次调用固化 pending/rearm/recovery 与主状态，返回同批四字段克隆；供 GET 展示，不进入保护判定。
- `work/system/server-api-experience-guard.mjs`：GET 由四次 getter 改为 `getObservationSnapshot()` 后按原五字段输出。
- `work/experience-guard-observation-snapshot.test.mjs`：新增 5 条交错/只读/形状测试（哨兵 profile/request，临时合成状态）。
- `docs/specs/2026-12-28-pin-restore-reliability/plan.md`、`progress.md`、`acceptance.md`、`notes.md`：状态与记录。

## 红测→绿测

1. 红测（实现前）：`node --test --test-reporter=tap work/experience-guard-observation-snapshot.test.mjs` → exit1，tests 5 / pass 0 / fail 5；4条为 `getObservationSnapshot` 未实现，HTTP 条中 200 状态、pending 读取 2 次、文件已删除、五字段顶层形状均已通过；`state.invalid=true` 而 `pendingSettlement=null`，取 `.requestId` 为 undefined 导致哨兵断言失败。
2. 绿测（实现后）：同命令 → exit0，tests 5 / pass 5 / fail 0。
3. 既有直接相关回归：经验保护 state/follow-mode/residue/gateway/cycle actions/atomicity/audit/summary、guard view、server API projections 加新测共 11 文件 → tests 91 / pass 88 / fail 3 / cancelled 0 / skipped 0。3 条为 `docs/specs/2026-12-09-project-slim-modules/known-red-baseline.md` 已登记既有红（experience-guard-atomicity 1 条、system-experience-guard-view 2 条），无新增失败。
4. `npm run typecheck` → exit0；致命 TS2304/2552/2307/2305/2724/2614：0 / 基线0。
5. `node --check` 三个改动源码与新测试 → 各 exit0、stderr 0。

## 下一步

- 交 lead 复核 diff/测试与披露边界；本轮不实机、不启动服务、不做 git 写。
- 实机验证、自动恢复/重试、诊断字段扩展仍不在本轮授权内。

## Lead独立复核（2026-12-28）

- 审阅三处源码差异：GET改为同一批捕获pending与主状态投影，旧getter/保护判定/写盘路径不变；快照强制重读是为消除构造期缓存遗留，不写盘、不清持久invalid。
- 独立复跑新交错测试及10个直接相关测试文件：91 tests / 88 pass / 3 fail；3条与known-red-baseline已登记条目对应（atomicity 1、guard view 2），无新增红。`npm run check` exit0：语法758文件、类型致命0/基线0；`git diff --check` exit0。
- 结论：可选择性提交为离线观测一致性修复；未部署、未实机，不称根因或生产链路已经验证。


