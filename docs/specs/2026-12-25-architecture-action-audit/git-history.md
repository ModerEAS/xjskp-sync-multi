# 未覆盖项新旧来源（只读 Git 核查，2026-12-25）

## 口径

- 基线：`c6a4b45`（2026-12-16 22:24:08 +08:00，Batch 5 显式步骤表提交；阶段三 12-16 各批次完成时的最后一个提交）。
- 当前：`134bae2`（2026-12-25 22:24:17 +08:00，HEAD；相对基线只多文档改动）。
- 方法：`git ls-tree -r --name-only c6a4b45 work` 取基线文件集；`git diff --name-status c6a4b45..HEAD -- work` 取后续变更；对当前 work 顶层非测试 `.mjs` 静态搜 `requestSync(`、`rawRequest(`、`.request(`、`fetch(` 等；对旧模块再执行 `git grep -n "requestSync(" c6a4b45 -- work/<文件>` 核实基线已有发送。
- 计数单位是“源码文件/调用行”，不是运行时请求数，也不等于动作域数。

## 结论：旧账占多数，但确有后来新加且没接入的

### 1. 旧有未迁移模块：至少 19 个

- 当前 work 顶层非测试 `.mjs` 中有 `requestSync(` 的文件共 41 个：33 个在基线已存在，8 个在 12-16 后新增。
- 33 个旧文件拆开：7 个是已迁移的 `*-line.mjs`；3 个是请求网关/队列/主循环（`game-protocol-gateway.mjs`、`request-queue.mjs`、`inspect-garden-dryrun.mjs`）；4 个是共享辅助模块；其余 **19 个业务模块** 在基线时就已直接 `requestSync`，到当前 HEAD 仍未接入 `runActions`/`runActionLoop`/`actionLedger`。
- 19 个：`act-yz-call-line.mjs`、`customer-order-line.mjs`、`cyclic-note-line.mjs`、`free-giftbag-line.mjs`、`garden-cyclic-story-line.mjs`、`garden-flower-rack-line.mjs`、`garden-team-order-runtime.mjs`、`garden-share-reward-line.mjs`、`garden-waterwheel-state.mjs`、`garden-pearl-line.mjs`、`heartbeat-line.mjs`、`garden-free-water-receive-line.mjs`、`garden-material-shop-line.mjs`、`garden-palace-order-line.mjs`、`garden-land-refresh-line.mjs`、`garden-land-plant-line.mjs`、`mail-line.mjs`、`video-share-line.mjs`、`waterwheel-bucket-line.mjs`。
- 这 19 个逐文件在 `c6a4b45` 都能搜到直接 `requestSync(`（基线 `git grep` 示例：`act-yz-call-line.mjs:136`、`customer-order-line.mjs:263`、`garden-pearl-line.mjs:84`、`mail-line.mjs:61`；这里引用的是基线行号，HEAD 上行号可能略有移动）。另外 `rawRequest(` 的 7 个文件、直接 `.request(` 的 7 个文件、独立 `fetch(` 的 5 个文件也都早于基线存在。
- 已迁移域内的旁路也不是后来才有的新问题：例如 `work/daily-task-line.mjs:64` 的进入请求在基线 `c6a4b45` 同样是直接 `requestSync`；当前它仍不写 `actionLedger`。

### 2. 新加且未接入的模块：至少 17 个

- 基线到当前 HEAD，work 顶层新增 34 个非测试业务 `.mjs`（不含测试、fixture、game-pkg）。其中 **17 个**源码带发送调用（直接 `requestSync` 或经参数传入的 `request` 回调），且都不含 `runActions`/`runActionLoop`/`actionLedger`：
- `benefit-box-only-gate.mjs`、`cultivation-recv-line.mjs`、`cultivation-recv-reward.mjs`、`cultivation-share-reward.mjs`、`cultivation-start-line.mjs`、`cultivation-start-reward.mjs`、`daily-task-only-gate.mjs`、`flower-rack-only-gate.mjs`、`flower-upgrade-only-gate.mjs`、`month-flower-gate.mjs`、`pearl-daily-free-gate.mjs`、`roadgrow-box-gate.mjs`、`roadgrow-box60-gate.mjs`、`roadgrow-claim-gate.mjs`、`roadgrow-only-gate.mjs`、`sign-claim-gate.mjs`、`vip-timing-line.mjs`。
- 其中多个不是死代码：`work/inspect-garden-dryrun.mjs` 直接 import 了 `cultivation-recv-line`、`cultivation-start-line`、`sign-claim-gate`、`daily-task-only-gate`、`flower-rack-only-gate`、`roadgrow-claim-gate`、`month-flower-gate`、`vip-timing-line`。也就是说，12-16 后新加的整套“仅做一次/资源扫描”玩法走了直接请求，没有沿用 7 域试点模式。
- 剩余新增模块多为纯规则、状态、模拟或统计（如 `benefit-sim-*`、`*-state`、`*-scan`、`loop-measurements*`），不能一概说“新增的都是发请求且没覆盖”。

## 判断

- “没覆盖的”不是主要因为新加：按当前静态口径，旧有未迁模块 19 个，多于新加未接入的 17 个。更直接的原因是 12-16 只把统一执行器做成 7 个域试点，并明确把全量迁移列为非目标；12-17 至 12-25 没有新增迁移域，新功能继续走直接请求或独立 gate。
- 因此不能替旧范围解释为“当时还没写”；旧模块在统一执行器出现之前就有了，在试点完成时也没迁。新模块则是另一个事实：统一执行器存在之后新增的发送入口，仍没接动作流水账。
- 若后续补做，应同时考虑“旧模块迁移”和“新入口准入规则”，否则每加一个独立 gate 就继续多一处无流水请求。