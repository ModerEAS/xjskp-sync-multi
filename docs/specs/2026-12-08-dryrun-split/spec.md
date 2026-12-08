# dryrun 拆分：把 work/inspect-garden-dryrun.mjs 拆成按业务域的小模块

Status: **Draft**（只读侦察完成，方案待 lead 确认；确认前禁止搬迁代码）

- 目标文件：`work/inspect-garden-dryrun.mjs`
- 当前规模：**17206 行 / 429 个顶层声明 / 50 个本地模块依赖**
- 干系人：lead（决策）、dryrun-integrator（执行）

---

## 1. 背景与问题

`work/inspect-garden-dryrun.mjs` 现在 1.7 万行、429 个顶层声明，多个代理并行改同一文件时
只能排队等一个人合，已经出现「同一片区域反复抢写」的协作成本（本项目今日就有 6 个代理
同时需要改它）。用户要求拆碎：**每个业务域一个小模块，谁改哪个域就改哪个文件**。

## 2. 目标

1. `inspect-garden-dryrun.mjs` 退化为**唯一入口 + 主编排**（命令行、参数解析、`main`、
   `runGardenCycle` 主编排留在原地），能力（纯函数 / 单域状态机 / 单域动作编排）外移到 `work/*-state.mjs` 风格的小模块。
2. 每个新模块**单文件 ≤ 300 行**（超了说明域没切干净，或该域还含跨域耦合）。
3. 对外导出名**保持不变**（`work` 下测试与 `work/system/*` 的 import 不许改）——
   `inspect-garden-dryrun.mjs` 继续 re-export 现有 40 个导出名。
4. 纯搬迁，**零行为变更**：每搬一域，全量隔离测试通过数必须与搬前**完全一致**。

## 3. 非目标

- 不改任何业务判定、默认值、日志 step 名、字符串文案。
- 不重写测试（除拆分导致的 import 路径变化——本方案要求不产生这种变化）。
- 不合并/删除既有模块，不做无关重构、不统一代码风格。
- 不动 `work/system/*`、不动 WebUI。

## 4. 一次性约束（写进验收）

| 约束 | 具体规则 |
| --- | --- |
| 纯搬迁 | 只做「剪切 + import 回填 + re-export」，不改表达式、不改默认值、不改日志字符串 |
| 通过数守恒 | 每搬一域前跑一次基线计数，搬后必须逐项相等（见 §7 基线表） |
| 入口不变 | `inspect-garden-dryrun.mjs` 保留 `main`、`runGardenCycle`、CLI 参数解析、`export { ... }` 块 |
| 导出兼容 | 现有 40 个导出名一个不少（`runGardenCycle` / `autoHandleFlowerRack` / `planImmediatePlantFill` / …） |
| 打包 | 新模块必须进 `work/system/package-green.mjs` 的 `WORK_FILES` 与 `package.json` 的 `check` 脚本 |
| 单文件规模 | 新模块 ≤ 300 行；`inspect-garden-dryrun.mjs` 目标 ≤ 3000 行 |
| 顺序 | 先纯函数后带 IO；先叶子后主干；避免循环依赖（已用引用计数验证，见 §6） |

## 5. 域归类（429 个顶层声明按业务域）

统计方式：按声明名 + 声明前 6 行注释里的域关键词归类（脚本 `runtime/tmp/dryrun-decl-classify.mjs`）。
同一函数可能命中多个关键词，按「最近注释优先」人工复核过关键几十个。

| # | 域名 | 声明数（约） | 代表声明 | 依赖方向 | 迁移批次 |
| --- | --- | ---: | --- | --- | ---: |
| 1 | 时间/权威时钟 | 8 | `resolveGardenNowMs`、`getResourceActionNowMs`、`resolveResourceActionTime` | 被所有人依赖（叶子） | **P1** |
| 2 | 协议解码/网关 | 22 | `washResponse`、`decodeValue`、`parseField`、`extractSchemas`、`requestSync`、`createAutomationAccountCommandGateway` | 被所有人依赖（叶子） | **P1** |
| 3 | 错误分类/停止语义 | 12 | `classifyAutomationError`、`isSessionExpiredError`、`isWsRequestTimeoutError`、`isUserStoppedError`、`throwIfAutomationStopped` | 叶子 | **P1** |
| 4 | 物品/背包工具 | 14 | `setLocalBagItemCount`、`setLocalItemCount`、`isItemShortageError`、`parseItemShortageError` | 叶子 | **P1** |
| 5 | 资源状态（水滴/金币/元宝） | 10 | `getWaterDropStatus`、`getDoubleGoldStatus`、`getState` | 叶子 | **P1** |
| 6 | 种植/土地 | 104 | `plantEmptyLandsImmediateFill`、`waterSeededLandGroup`、`getPlantWaterRefillContext`、`refreshLand`、`planImmediatePlantFill` | 依赖 1/4/5 | P2 |
| 7 | 水车 | 27 | `autoReceiveWaterwheelBuckets`、`summarizeCurrentWaterwheel`、`getWaterwheelMidnightFlushState` | 依赖 1/5 | P2（活跃域，最后） |
| 8 | 花架 | 7 | `autoHandleFlowerRack`、`summarizeFlowerRackStatus` 包装 | 依赖 `flower-rack-state.mjs` | P2（活跃域，最后） |
| 9 | 材料商店 | 3 | `autoHandleMaterialShop`、`getMaterialShopMidnightRefreshOptions` | 依赖 `material-shop-state.mjs` | P2（活跃域，最后） |
| 10 | 每日任务/福利宝箱 | 11 | `autoHandleDailyTasks`、`autoReceiveBenefitBox` | 依赖 1 | P2（活跃域，最后） |
| 11 | 订单（普通/特殊/顾客/宫廷/里程碑） | 109 | `autoSubmitOrdinaryResidentOrders`、`autoSubmitSpecialOrders`、`autoSubmitCustomerOrders`、`autoReceiveOrderMilestones`、`autoSubmitPalaceOrders` | 依赖 1/2/3/4 | P3（活跃域，最后） |
| 12 | 珍珠 | 6 | `autoHandlePearl` | 依赖 1 | P2 |
| 13 | 经验保护/等级 | 34 | `summarizeExperienceGuard`、`resolveProtectedActionSettlement`、`createExperienceGuardedWs`、`summarizeAccountLevel` | 依赖 1/3 | P2 |
| 14 | 视频/分享/等级奖励 | 9 | `claimConfiguredVideoShares`、`claimLevelRewardsOnce`、`maybeLevelUpShareRewardAction`、`claimFreeGiftbagsOnce` | 依赖 1/2 | P3（活跃域，最后） |
| 15 | 邮件 | 3 | `autoClaimMails` | 依赖 `mail-state.mjs` | P3（活跃域，最后） |
| 16 | 状态文档渲染 | 32 | `writeStatusDocuments`（1620 行，最大单体）、`printSummary`、HTML/Markdown 拼装 | 依赖全体（主干，最后拆） | P4 |
| 17 | 团队成员订单运行时 | 4 | `createTeamOrderSessionRuntime`（795 行） | 依赖 1/2/3 | P4 |
| 18 | 循环/主入口 | 12 | `main`、`runGardenCycle`（1381 行）、`waitWithOnlineHeartTick` | 依赖全体 | **留在入口** |

> 未归类 56 个：多为 `main` 局部常量、加密/解包工具、schema 解析器等，已并进 #2/#3/#18。

**关键观察**：`writeStatusDocuments`（1620 行）+ `runGardenCycle`（1381 行）两个函数占了
**约 17% 的行数**，且它们是"主干"——所有域的状态都汇进它们。因此**不能先拆主干**，
必须先把叶子域搬出去，让这两个函数的体积自然下降。

## 6. 依赖分析（防循环）

用「声明级引用计数」扫描（脚本 `runtime/tmp/dryrun-deps.mjs`，结果 `runtime/tmp/dryrun-decl-refs.json`）：

- 被引用最多的 5 个：`requestSync`(48)、`isSessionExpiredError`(38)、`getWaterDropStatus`(37)、
  `getPlantWaterRefillContext`(36)、`isWsRequestTimeoutError`(33) ⇒ **它们是天然的共同底座**，
  应最先搬成独立模块（P1），否则每个域都要从入口反向 import，形成环。
- 现有本地依赖 50 个模块中，`garden-state.mjs` / `order-state.mjs` / `flower-rack-state.mjs` 等
  已经是"域状态模块"，dryrun 只是**包装 + 编排**。拆分方向应顺着这个既有分层走：
  `*-state.mjs`（纯函数，已存在） ← 新增 `*-cycle.mjs`（单域动作编排，待搬） ← dryrun（入口/主干）。
- **禁止**：新模块 import `inspect-garden-dryrun.mjs`（会立刻成环）。
  需要的公共设施必须落在 P1 的底座模块里，由底座单向提供。

## 7. 搬前基线（阶段 1 前必须重测一次，逐项相等才算不回归）

命令均在仓库根执行，node 用 `bin\node\node.exe`：

| 用例集 | 命令 | 基线（2026-12-09 00:0x 实测） |
| --- | --- | --- |
| 花架 | `--test --test-name-pattern=rack work/inspect-garden-cycle.test.mjs` | **6 / 6 通过** |
| 材料商店 | `--test --test-name-pattern='material shop\|material refresh' work/inspect-garden-cycle.test.mjs` | **3 / 3 通过** |
| 水车 | `--test --test-name-pattern=waterwheel work/inspect-garden-cycle.test.mjs` | **19 / 19 通过**（用例已与真实时钟解耦） |
| 视频/分享 | `--test --test-name-pattern='video reward\|share' work/inspect-garden-cycle.test.mjs` | **5 / 5 通过** |
| 等级奖励 | `--test --test-name-pattern='level reward\|levelReward\|claimLevel' work/inspect-garden-cycle.test.mjs` | **1 / 1 通过** |
| 每日任务 | `--test --test-name-pattern='daily task' work/inspect-garden-cycle.test.mjs` | **1 / 1 通过** |
| 宝箱 | `--test --test-name-pattern='benefitBox\|benefit box' work/inspect-garden-cycle.test.mjs` | **1 / 1 通过** |
| 契约基线 | `--test work/runtime-artifact-baseline.test.mjs` | **3 / 4 通过**（第 1 项红：`gs.sign.*` 6 个 iface 未登记契约，属 impl-signin 范围，**不是拆分引入**） |
| 材料商店模块 | `--test work/material-shop-state.test.mjs` | **11 / 11 通过** |
| 邮件模块 | `--test work/mail-state.test.mjs` | **17 / 17 通过** |
| 等级奖励模块 | `--test work/level-reward-state.test.mjs` | **17 / 17 通过** |
| 等级分享模块 | `--test work/level-up-share-reward.test.mjs` | **19 / 19 通过** |

⚠️ **已知坑（既有）**：`inspect-garden-cycle.test.mjs` **按完整顺序跑时 case 51 会 >120s 挂起**，
所以基线一律用 `--test-name-pattern` 隔离跑；「全文件跑红」不能当作回归信号。

## 8. 迁移顺序（批次）

| 批次 | 内容 | 产出文件（示例） | 风险 |
| --- | --- | --- | --- |
| **P1 底座**（叶子，纯函数/无状态） | 时间权威、协议解码、错误分类、物品工具、资源状态 | `work/garden-time-authority.mjs`、`work/game-protocol-codec.mjs`、`work/automation-errors.mjs`、`work/garden-item-utils.mjs`、`work/garden-resource-status.mjs` | 低：纯函数、被广泛引用但签名固定；**必须一次搬完再测**，否则多域同时改 import |
| **P2 单域动作编排（非活跃）** | 种植/土地、珍珠、经验保护 | `work/land-cycle-actions.mjs`、`work/pearl-cycle-actions.mjs`、`work/experience-guard-cycle.mjs` | 中：`getPlantWaterRefillContext`(36 refs) 属半公共设施，建议随 #6 一起搬并在 P1 预留依赖 |
| **P3 活跃域（最后搬）** | **订单、材料商店、每日任务/宝箱、水车、花架、视频/分享/等级奖励、邮件** | `work/order-cycle-actions.mjs`、`work/material-shop-cycle.mjs`、`work/daily-task-cycle.mjs`、`work/waterwheel-cycle.mjs`、`work/flower-rack-cycle.mjs`、`work/video-reward-cycle.mjs`、`work/mail-cycle.mjs` | 高：这些域当前有代理在改，**必须等它们全部交付并合入后再搬**；每搬一域先 rebase 一次现状 |
| **P4 主干（最小化）** | `printSummary`、`writeStatusDocuments`、`createTeamOrderSessionRuntime` | `work/status-document-renderer.mjs`、`work/team-order-runtime.mjs` | 高：单函数 1620/795 行，需先按「HTML 段 / Markdown 段 / JSON 段 / summary 段」细切 |
| **入口** | `main`、`runGardenCycle`、CLI 解析、re-export | `work/inspect-garden-dryrun.mjs`（保留） | 目标 ≤ 3000 行 |

**每个批次内部的固定动作**（写进 tasks.md）：① 记录搬前基线 → ② 剪切 + 建模块 + 回填 import
→ ③ `node --check` 全部相关文件 → ④ 重跑 §7 全部隔离用例并逐项比对 → ⑤ 更新
`package-green.mjs` WORK_FILES 与 `package.json` check → ⑥ 一条 commit。

## 9. 活跃域识别（谁敢动哪片）

今日仍在改 dryrun / 其周边模块的代理，P3 前必须确认它们已交付：

| 域 | 活跃代理/任务 |
| --- | --- |
| 订单 | fix-orders-partial、orders-fix |
| 材料商店 | fix-shop-dailytask（暂停） |
| 每日任务/宝箱 | fix-shop-dailytask（暂停） |
| 等级奖励/视频分享 | claim-level-rewards、levelup-ad-reward |
| 水车 | （无当前代理，但 flush 窗口逻辑近期有改动） |
| 花架 | fix-flowerrack-gate（已交付 B4~B7 与文案） |
| 邮件 | impl-mail（已交付 wire-mail patch） |
| 签到 | impl-signin（尚未交付；`sign-state.mjs` 未接线、契约未登记） |

⇒ **P3 必须排在上述交付之后**；P1/P2 可以先做（不碰这些域）。

## 10. 测试夹具应显式锁定所有默认开关（本轮暴露的问题）

本轮出现「产品默认值一改，花架/水车 4+2 条用例成片红」的连锁反应：用例的 profile 设置文件
只写了自己关心的键，其余**隐式继承产品默认值**。产品默认值（7 项看视频奖励）改 false→true 后，
用例里突然多出 5 条 `gs.usr.share` + 礼包 enter，断言全炸。

**建议做法**（阶段 1 落地）：

1. 新增测试工厂 `makeCycleTestSettings(overrides = {})`（可放 `work/test-fixtures/cycle-settings.mjs`
   或测试文件内的顶层函数），返回**显式写死全部开关**的 settings 对象：
   `{ ...ALL_VIDEO_REWARDS_OFF, ...ALL_AUTOMATION_SWITCHES_OFF, flowerRackTargetArtId, ...overrides }`。
2. 所有 `runGardenCycle` 用例统一走这个工厂写 `profile-settings.json`，**不再手写零散键**。
3. 需要验证默认值的用例（如 `runtime profile settings normalize ... by default`）**继续直接调
   `normalizeProfileAutomationSettings`**，不经过周期用例 —— 默认值语义只有一处断言。
4. 未来新增开关：先加进工厂的 off 集合，再写用例；否则新开关默认值一变又会成片红。

（本轮已临时落地的 `VIDEO_REWARDS_OFF_FOR_CYCLE_TEST` 常量可视为该工厂的雏形。）

### 10.1 本轮量化出来的规模（重要）

`bin\node\node.exe --test --test-name-pattern='runGardenCycle' work\inspect-garden-cycle.test.mjs`
当前是 **136 用例 / 110 通过 / 26 失败**（2026-12-09 00:2x 实测）。逐条抓 diff 后，失败的净增量
**全部是下面四类 iface**（没有任何一条是业务断言本身不成立）：

| 多出来的 iface | 来源 | 每条用例约几条 |
| --- | --- | ---: |
| `gs.usr.share` | 7 项看视频奖励**默认开启**（用户决策），用例未锁定 | 5~6 |
| `gs.shopGiftbag.enter` | 同上（礼包入口） | 1 |
| `gs.orderFlower.enter` | 订单模块（订单里程碑 / 特殊订单）新增的进入请求 | 1~2 |
| `gs.taskDly.enter` | 每日任务模块跨天/缺数据时进入 | 1 |

**二次伤害**：这些用例的 ws mock 对未识别 iface 直接 `throw`，所以第一个 `gs.usr.share` 就抛错，
该段业务整段被跳过 → diff 里还会出现 `- gs.orderCustomer.genOrder` 这类"少做了动作"的假象。
⇒ **排查时只看 `+` 行，不要被 `-` 行误导。**

**试过的方案与结论**：在 `assignCycleEnv` 里集中注入一份「7 项全关」的临时 settings 文件，
结果失败数从 26 **升到** 37 —— 说明部分用例依赖「无 settings 文件」的状态（env 兜底 / status 文档
里 source 字段 / 默认值展示），集中注入会打翻它们。所以**不能一刀切**，必须逐用例显式传入
`cycleTestSettings({...})`，或先在用例里断言清楚自己依赖的 source 语义。

### 10.2 建议的落地形态

```js
// work/test-fixtures/cycle-settings.mjs（新文件，不进生产打包清单）
export const ALL_VIDEO_REWARDS_OFF = Object.freeze({ claimShopGiftbagYuanbaoVideo: false, /* …7 项… */ });
export const ALL_AUTOMATION_SWITCHES_OFF = Object.freeze({ /* 各业务开关显式关 */ });
export function cycleTestSettings(overrides = {}) {
  return { ...ALL_VIDEO_REWARDS_OFF, ...ALL_AUTOMATION_SWITCHES_OFF, ...overrides };
}
```

用法：每个 `runGardenCycle` 用例统一
`fs.writeFileSync(settingsPath, JSON.stringify(cycleTestSettings({ flowerRackTargetArtId: X })))` +
`assignCycleEnv({ PROFILE_SETTINGS_PATH: settingsPath, ... })`，**不再零散手写键**。

## 11. 风险清单

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 搬迁时手误改了表达式/默认值 | 静默行为变更，测试可能测不到 | 一律「整段剪切」，改完对搬出的代码做 `git diff --no-index` 级逐行比对；每批只搬一个域 |
| 循环依赖 | 模块加载即崩 | 新模块**禁止** import 入口；P1 底座先搬并冻结签名 |
| 导出名变化 | `work/*` 与 `work/system/*` 引用断裂 | 入口保留 `export { ... }` 全量 re-export；搬前先 grep 每个导出名的引用点 |
| `getPlantWaterRefillContext`(36 refs) 半公共 | 搬错位置就成环 | 放在 P1 底座或种植域，由其他域单向 import；先做引用图 |
| 活跃域搬迁与在跑的代理冲突 | 丢改动 | P3 排最后；每搬一域前 `git status` + 重新 read 目标区域 |
| 单文件 300 行目标不可达 | 拆不干净 | `writeStatusDocuments` 先按段落切 4 个渲染器，再各自收口；允许生成式/拼接代码合并计数 |
| 打包清单遗漏 | 绿色版缺文件 | 批次固定动作 ⑤ 强制检查；`package-green.mjs` 有 WORK_FILES 完整性测试 |

## 12. 验收标准（摘要）

**自动验收**
1. `node --check` 全部相关文件通过。
2. §7 基线表逐项**相等**（不是"大致通过"）。
3. `inspect-garden-dryrun.mjs` ≤ 3000 行；每个新模块 ≤ 300 行。
4. 入口 re-export 覆盖原有 40 个导出名（可用脚本比对搬前搬后的 `Object.keys(await import("./inspect-garden-dryrun.mjs"))`）。
5. 新模块全部出现在 `work/system/package-green.mjs` WORK_FILES 与 `package.json` check。
6. 无循环依赖（`node --experimental-...` 或简单脚本检测 import 图无环）。

**人工验收**
1. 抽 2 个域，逐行比对搬前搬后的函数体（diff 只允许出现 import/export 行）。
2. 确认 `runGardenCycle` 的步骤顺序未变（对比 `cycleSummary` 的 step 序列日志）。

## 13. 未解决 / 待确认

- P1 五个底座模块的**确切文件划分**需要 lead 确认（尤其 `requestSync` 与网关是否拆分）。
- `writeStatusDocuments` 的切分粒度（按 HTML/MD/JSON/summary 四段）需确认是否接受「一个渲染器仍超 300 行」。
- 拆分期间是否允许临时**双份代码**（搬家期间新旧并存）？建议**不允许**，一律一次性切干净 + 立即跑基线。
