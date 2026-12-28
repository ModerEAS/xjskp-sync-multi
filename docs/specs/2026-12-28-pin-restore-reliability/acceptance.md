# 保护状态 GET 一致快照修复验收记录

更新：2026-12-28（回合70，task-228）。结论：离线验收通过；实机未授权、未验证。

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| 先红测后绿 | 通过 | 新测实现前 exit1：5 tests/0 pass/5 fail，主因缺快照入口且旧 HTTP 路径输出撕裂字段；实现后 exit0：5/5 pass。 |
| 同批 pending 与 invalid 对应 | 通过 | 新测1：读取 pending 后立即删文件，快照仍返回同一 pending 对象、`state.invalid=true`、`invalidReason` 非空。 |
| 构造期瞬时 invalid 不残留到 GET | 通过 | 新测2：新 guard 构造首读时 pending 被 worker 清除，快照重读后 `state.invalid=false`、`pendingSettlement=null`、revision 等于基线。 |
| 不自动清持久 invalid、不写盘 | 通过 | 新测3：损坏持久主状态，快照两次均 `invalid=true`、`invalidReason=experience-guard-state-invalid-json`，文件内容及目录不变。 |
| 一次读取全部观测字段 | 通过 | 新测4：快照期间主状态、settlement pending、rearm、recovery 各只经 `readFileSync` 一次，返回 key 顺序为 `state,pendingRearm,pendingSettlement,pendingSettlementRecovery`。 |
| HTTP GET 使用快照且字段形状不变 | 通过 | 新测5：真实本地 fixture GET，注入 pending 第二次读取完成后清除，响应仍 `invalid=true` 且带同一哨兵 pending；顶层 key 仍原有五字段、顺序不变。 |
| 既有经验保护行为无新增回归 | 通过（带既有红） | 11 文件 tests91/pass88/fail3，三条失败均列入 `known-red-baseline.md`，无新增失败。 |
| 类型/语法门禁 | 通过 | `npm run typecheck` 致命0；改动三源码与新测 `node --check` exit0。 |
| 实机/真实运行态验收 | 未验证/未授权 | 依授权不连账号、不跑 once、不读写真实 runtime 值守。 |

## 遗留

- 跨文件仍非 OS 级原子读；无进程间锁，不能保证四文件跨时刻绝对线性化。本次保证的是：返回的 `state` 临时 invalid 仅由同一次捕获的 `pendingSettlement` 推导，且 `pendingSettlement` 返回同一捕获值；其他字段各一次读取。
- 未改保护判定与其它 getter 行为，下一步只待 lead 复核。

