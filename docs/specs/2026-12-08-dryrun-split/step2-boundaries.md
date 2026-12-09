# 第二步：业务域拆分边界清单（只读侦察，未动代码）

> 结论先行：能拆，但**不能一次拆完**，必须按「依赖在下、业务在上」的顺序分 14 批走。
> 本文件只做侦察与排序，**未修改任何业务代码**；等 lead 批准后从第 1 批开始按五步流程搬。

## 0. 侦察方法（可复核）

1. 扫 `work/inspect-garden-dryrun.mjs` 全部**顶格（列 0）声明**，共 **348 个**；边界判定用「列 0 的 `}` 收尾」，**不数括号**（AGENTS §18 事故教训）。
2. 统计每个声明占多少行（含签名的自然行数，不做任何美化）。
3. 按「名字 + 用途」人工归域，再用正则兜底补齐；每域再算它引用了**域外**哪些名字、多少次。
4. 引用次数即「依赖方向证据」：**被引用多的一方必须在下面（更底层），引用多的一方在上面**。

## 1. 现状量级

| 项 | 数值 |
| --- | ---: |
| dryrun 总行数（当前，gateway 搬完后） | **16636** |
| 顶格声明数 | 348 |
| 声明本身占的行数合计 | 15599 |
| 剩余（import / export 块 / 空行 / 注释） | ~1037 |

单体最大的几块（这也是「为什么非拆不可」的证据）：

| 声明 | 行数 | 说明 |
| --- | ---: | --- |
| `writeStatusDocuments` | 1629 | 一个函数写了 1629 行状态文档 |
| `runGardenCycle` | 1508 | 主循环一整个周期 |
| `autoSubmitCustomerOrders` | 806 | 顾客订单 |
| `createTeamOrderSessionRuntime` | 797 | 团队订单会话 |
| `autoReceiveWaterwheelBuckets` | 602 | 水车收桶 |
| `main` | 570 | 入口 |

## 2. 建议的 14 批（顺序 = 搬迁顺序，从最底层往上）

排序原则：**被引用越多越先搬**。每批搬完跑一次相关回归，绿了再搬下一批。

| 批 | 模块名（拟） | 声明数 | 拟搬行数 | 当前行号跨度 | 主要依赖方向 |
| ---: | --- | ---: | ---: | --- | --- |
| 1 | `automation-settings-defaults.mjs`（设置读取/默认值/阈值） | 50 | 610 | 444–14106 | 几乎不依赖别的域，**纯叶节点** |
| 2 | `automation-config-cache.mjs`（配置表/等级表/分享表读取与缓存） | 19 | 142 | 947–9090 | 依赖 1 |
| 3 | `automation-session-ws.mjs`（GameWs/请求/心跳/日志 tee/工具） | 44 | 471 | 538–15736 | 依赖 1、2 |
| 4 | `automation-experience-guard-line.mjs`（经验保护线） | 17 | 582 | 932–3364 | 依赖 1；**网关两个函数也在这批搬** |
| 5 | `garden-waterwheel-line.mjs`（水车/水滴权威与收桶） | 39 | 1505 | 1892–13588 | 依赖 1、3；**1505 行需再切 2 个子模块** |
| 6 | `garden-flower-rack-line.mjs`（花架） | 2 | 228 | 5041–5458 | 依赖 1、3 |
| 7 | `garden-material-shop-line.mjs`（材料商店） | 2 | 306 | 5462–5800 | 依赖 1、3 |
| 8 | `garden-pearl-line.mjs`（珍珠雇佣） | 3 | 316 | 4687–5004 | 依赖 1、3 |
| 9 | `garden-plant-line.mjs`（土地/种植/浇水/收获/生长） | 34 | 1203 | 534–11580 | 依赖 3、5；**需切 2 个子模块** |
| 10 | `customer-order-line.mjs`（顾客订单：生成/校验/提交） | 28 | 1783 | 1833–10651 | 依赖 1、9；**需切 2 个子模块** |
| 11 | `order-line.mjs`（团队/特殊/常驻/宫庭/视频订单） | 26 | 2020 | 1572–9079 | 依赖 1、3、10；**需切 3 个子模块** |
| 12 | `claim-line.mjs`（邮件/宝箱/里程碑/礼包/签到/视频/等级/收集） | 33 | 1603 | 2746–15906 | 依赖 1、2、9、11；**需切 3 个子模块** |
| 13 | `status-documents.mjs`（状态文档与摘要投影） | 30 | 2142 | 529–13539 | 依赖几乎所有域 ⇒ **必须倒数第二搬**；**需切 3 个子模块** |
| 14 | `garden-cycle.mjs`（runGardenCycle/main/会话重连） | 8 | 2688 | 2698–16563 | 依赖全部 ⇒ **最后搬**；**需切 3 个子模块** |

合计 15599 行 / 348 个声明中的 335 个（余 13 个是零散常量，随最近的批带走）。

## 3. 依赖方向的硬证据（引用次数）

只列次数 ≥ 3 的边（A → B 表示「A 里出现了 B 的写法」）：

```
L14 轮次编排 → L3 会话/请求      27
L12 领取线   → L1 设置           20
L14 轮次编排 → L9 种植           16
L14 轮次编排 → L12 领取          15
L11 订单线   → L1 设置            9
L13 状态文档 → L1 设置            9
L14 → L10 顾客订单 8 / L13 → L9 7 / L14 → L5 7 / L14 → L11 7
L9 → L3 5 / L9 → L5 5 / L12 → L2 5 / L13 → L3 5 / L14 → L13 5
L11 → L3 4 / L13 → L10 4
```

关键结论：**没有任何一条边是「从上层指向更下层」的反向依赖**，所以按 1→14 的顺序搬**不会产生循环依赖**。
唯一需要特别处理的是第 4 批（经验保护线）：`createExperienceGuardedWs` / `createAutomationAccountCommandGateway`
两个网关函数依赖 13 个经验保护摘要函数，所以它们**必须和经验保护线同批搬**，不能留在第 3 批的会话层里。

## 4. 每批的验证口径（沿用第一批/第二批已跑通的流程）

每批固定动作：

1. `fs.copyFileSync` 备份到 `runtime/tmp/dryrun-backup-<时间戳>.mjs`；
2. 用**整段精确锚点**匹配要搬的声明（`assert(src.split(block).length === 2)`），**禁止数括号/禁止行号猜边界**；
3. 写 `runtime/tmp/dryrun.new.mjs` → `node --check` → 断言**写死的预期行数**（差 1 行就中止）；
4. `fs.renameSync` 原子替换；
5. `_measure.mjs` 复量 + 跑该域相关测试 + 逐字校验 N/N + **自由标识符扫描**（防 `formatDateTime` 类漏 import）；
6. 若是门禁类改动，必须做**负向对照**（临时移走模块 → 门禁必须变红 → 移回必须变绿）。

每批必跑的测试（按域取子集，不全量）：

| 批 | 必跑测试 |
| --- | --- |
| 1、2 | `automation-game-contract` / `automation-module-health` |
| 3 | `time-authority-*` / `automation-stop*` / `runtime-artifact-baseline` |
| 4 | `experience-guard-state*`（现已被别的 Agent 改成 22 个）/ `experience-settlement*` / `account-command-gateway*` |
| 5 | `waterwheel-*` / `water-drop-status` / `free-water-state` / `plant-fill-plan` |
| 6–8 | `flower-rack-*` / `material-shop-state` / `pearl-state` |
| 9 | `garden-state*` / `plant-fill-plan` |
| 10 | `customer-order-*`（5 个文件） |
| 11 | `order-*` / `resident-order` / `special-order` / `palace-order` / `team-order-*` |
| 12 | `mail-state` / `sign-*` / `task-extra-state` / `level-reward-state` / `video-reward` / `cyclic-*` |
| 13 | `status-*` 全系列（12 个文件） |
| 14 | `inspect-garden-cycle`（138 个 runGardenCycle 用例）+ 全量 |

**已知红基线（搬前就是红的，不作为回归判定）**：

- `inspect-garden-cycle.test.mjs` 的 `runGardenCycle` 子集：**138 tests / 120 pass / 18 fail**；
- `time-authority-order-actions.test.mjs`：**10 tests / 5 pass / 5 fail**（顾客订单 5 个用例，已用 HEAD 版 dryrun 对照证明搬前就红）；
- `work/system-package-plan.test.mjs`（等 lead 的打包清单合并后才绿）。

## 5. 风险与需要 lead 拍板的点

| # | 风险/待定 | 我的建议 |
| ---: | --- | --- |
| 1 | **正在被其它 Agent 并发改的模块**（订单线、花园状态、经验结算、profile-store）如果同时被我们搬，会互相踩 | 搬迁顺序**避开**这些名字：先搬 1–4 批（设置/配置/会话/经验保护），订单/种植/领取等它们稳定后再搬 |
| 2 | `garden-plant-context.mjs` 已经 **612 行**超 500 上限 | 建议在第三批之后单独插一批把它切小 |
| 3 | 第 13 批 `writeStatusDocuments` 1629 行，切完也难 <500，硬切会破坏「一个函数一次渲染」的可读性 | 建议按**文档种类**切（状态页/队列页/收益页/账号页），每类一个渲染模块，而不是按代码段切 |
| 4 | 每批都要动模块登记清单，**不直接改 package-green 和 package.json** | 沿用现有做法：只写 `runtime/tmp/pkg/dryrun-integrator.txt`，由 lead 统一合并 |
| 5 | 大量测试文件从 dryrun 直接 import 符号（`plant-fill-plan` / `time-authority-order-actions` 等） | 搬完在 dryrun 的 `export {}` 块**保留再导出**，对外接口零变化；每批都 grep 一遍「谁从 dryrun import 了它」 |

## 6. 预计工作量

- 每批 1 个模块（大件拆成 2–3 个子模块），**共约 30 个新文件**；
- 已实测吞吐：第二批三个模块（含一次门禁返工）约 40 分钟；
- 粗估：1–4 批约 2 小时（低风险、纯叶节点），5–12 批约 4–6 小时（需小心切分），13–14 批约 2 小时（大件，最易出错）；
- **总计约 8–10 个工作时**，建议每天推进 3–4 批、每批单独提交。

## 7. 本次侦察**没有**做的事（如实说明）

- 没有修改任何业务代码；
- 没有动 dryrun；本次唯一的文件写入是**本侦察文档**；
- 没有跑全量测试；
- 7 个「需切子模块」的批**只给了切分方向，没有精确到函数的切分表**——那要等真正搬那一批时按依赖现算。
