# 玩家经验精细门禁实施计划

> **For agentic workers:** 本计划在当前任务内按 TDD 串行执行，不派生子任务。
> 每一步使用复选框追踪，生产代码之前必须观察到对应测试因缺少新行为而失败。

**Goal:** 使用当前客户端和静态配置预测下一经验动作上界，并保证每个服务端响应
立即进入同一权威经验快照，从而在升级前停止自动收益动作。

**Architecture:** 新增纯模块 `experience-settlement.mjs` 负责配置解码、直接/延迟/
条件经验接口分类、经验预测和门禁决策；现有循环包装器负责统一捕获响应、深合并、
互斥和停止语义。
复用 `garden-state.mjs` 的同步合并与 `flower-level-config.mjs` 的培养技能解码。

**Tech Stack:** Node.js ESM、`node:test`、当前二进制配置解码器、现有 WebSocket
请求封装。

## Global Constraints

- 只修改 `xjskp-sync-multi-next` 和本规格目录。
- 当前客户端事实基线为 `390.0.28` 压缩源码；`380.0.25` 格式化产物仅用于交叉核对。
- 不修改游戏客户端，不升级依赖。
- 不改变业务调用方收到的 `ws.request` 原始响应形状。
- 保留经验保护退出码 43。
- 未识别预测、配置漂移和实际经验超上界全部 fail-closed。
- 所有经验动作按账号串行。
- 所有服务端成功响应都合并进入 `syncRef.current`。
- 组团只在49/99越线前做整场决策；进入后作为不可中断原子任务完成。
- 无历史冷启动只由用户关闭49/99保护授权；首场后历史最高值×2门槛不可绕过。
- 完整接口分类以 `experience-matrix.md` 为事实清单。

---

## 文件结构

### 新增

- `xjskp-sync-multi-next/work/experience-settlement.mjs`
- `xjskp-sync-multi-next/work/experience-settlement.test.mjs`
- `xjskp-sync-multi-next/work/team-order-experience-history.mjs`
- `xjskp-sync-multi-next/work/team-order-experience-history.test.mjs`

### 修改

- `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs`
- `xjskp-sync-multi-next/work/inspect-garden-cycle.test.mjs`
- `xjskp-sync-multi-next/package.json`
- 本规格目录中的 `acceptance.md`、`progress.md`

---

### Task 1: 冻结经验接口和配置契约

**Files:**

- Create: `xjskp-sync-multi-next/work/experience-settlement.test.mjs`
- Create: `xjskp-sync-multi-next/work/experience-settlement.mjs`

**Interfaces:**

- Consumes:
  - `findConfigTable`
  - `decodeConfigRows`
  - `getFlowerAdvanceSkillExt`
- Produces:
  - `DIRECT_EXPERIENCE_IFACES`
  - `PENDING_EXPERIENCE_IFACES`
  - `CONDITIONAL_EXPERIENCE_IFACES`
  - `loadExperienceSettlementConfig(filePath)`
  - `classifyExperienceInterface(iface)`

- [x] **Step 1: 写失败测试，锁定当前直接、延迟和条件性经验接口**

```js
test("classifyExperienceInterface matches current client settlement points", () => {
  for (const iface of [
    "gs.usrLand.harvest",
    "gs.usrLand.harvestOneKey",
    "gs.orderFlower.finishOrder",
    "gs.orderFlower.finishSatinOrder",
    "gs.orderFlower.finishDecorateOrder",
    "gs.orderCustomer.finishOrder",
    "gs.orderPalace.finishOrder",
    "gs.orderTeam.recvRwd",
  ]) {
    assert.equal(classifyExperienceInterface(iface).kind, "direct");
  }
  assert.equal(classifyExperienceInterface("gs.taskMain.recv").kind, "conditional");
  assert.equal(classifyExperienceInterface("gs.actCyclicNote.recvTaskRwd").kind, "conditional");
  assert.equal(classifyExperienceInterface("gs.orderTeam.takeOrder").kind, "pending");
  assert.equal(classifyExperienceInterface("gs.orderTeam.takeStoredOrder").kind, "pending");
  assert.equal(classifyExperienceInterface("gs.orderTeam.submitOrder").kind, "pending");
  assert.equal(classifyExperienceInterface("gs.usrLand.plant").kind, "none");
  assert.equal(classifyExperienceInterface("gs.orderCustomer.genOrder").kind, "none");
  assert.equal(classifyExperienceInterface("gs.orderTeam.refreshOrder").kind, "none");
  assert.equal(classifyExperienceInterface("gs.orderTeam.storeOrder").kind, "none");
  assert.equal(classifyExperienceInterface("gs.pearl.draw").kind, "unknown");
  assert.equal(classifyExperienceInterface("gs.future.reward").kind, "unknown");
});
```

- [x] **Step 2: 运行并观察模块不存在或导出不存在的预期失败**

Run: `node --test work/experience-settlement.test.mjs`

Expected: FAIL，原因是新模块或目标导出尚不存在。

- [x] **Step 3: 最小实现接口分类**

```js
export const DIRECT_EXPERIENCE_IFACES = new Set([
  "gs.usrLand.harvest",
  "gs.usrLand.harvestOneKey",
  "gs.orderFlower.finishOrder",
  "gs.orderFlower.finishSatinOrder",
  "gs.orderFlower.finishDecorateOrder",
  "gs.orderCustomer.finishOrder",
  "gs.orderPalace.finishOrder",
  "gs.orderTeam.recvRwd",
]);

export const CONDITIONAL_EXPERIENCE_IFACES = new Set([
  "gs.taskMain.recv",
  "gs.actCyclicNote.recvTaskRwd",
]);

export const PENDING_EXPERIENCE_IFACES = new Set([
  "gs.orderTeam.takeOrder",
  "gs.orderTeam.takeStoredOrder",
  "gs.orderTeam.submitOrder",
]);

export function classifyExperienceInterface(iface) {
  const key = String(iface || "");
  if (DIRECT_EXPERIENCE_IFACES.has(key)) return { kind: "direct", iface: key };
  if (PENDING_EXPERIENCE_IFACES.has(key)) return { kind: "pending", iface: key };
  if (CONDITIONAL_EXPERIENCE_IFACES.has(key)) return { kind: "conditional", iface: key };
  if (NO_DIRECT_EXPERIENCE_IFACES.has(key)) return { kind: "none", iface: key };
  return { kind: "unknown", iface: key };
}
```

- [x] **Step 4: 写失败测试，解码当前经验配置**

断言至少包括：

```js
const config = loadExperienceSettlementConfig();
assert.equal(config.monthCardExpAdd, 0.25);
assert.equal(config.flowerLevelCfg.get(1).harvestExp, 20);
assert.equal(config.flowerLevelExact.get("2310801").harvestExp, 20);
assert.equal(config.flowerArts.get(302920).experiencePrice, 361);
assert.equal(config.mainTasks.get(310001).experienceReward, 200);
assert.equal(config.mainTasks.get(400001).experienceReward, 400);
assert.equal([...config.cyclicNotes.values()].some((row) => row.experienceReward > 0), false);
```

- [x] **Step 5: 实现配置解码并让 Task 1 测试转绿**

只保存预测所需字段，不复制完整配置表。缺少必需表或字段时返回明确的
`compatible:false` 和原因，不能静默使用默认数字。

- [x] **Step 6: 运行 Task 1 测试**

Run: `node --test work/experience-settlement.test.mjs`

Expected: PASS。

---

### Task 2: 实现逐模块经验预测器

**Files:**

- Modify: `xjskp-sync-multi-next/work/experience-settlement.mjs`
- Modify: `xjskp-sync-multi-next/work/experience-settlement.test.mjs`

**Produces:**

- `estimateExperienceAction({ iface, arg, syncValue, config })`
- `evaluateExperienceAction({ account, estimate })`

- [x] **Step 1: 写土地收获预测失败测试**

覆盖：

- 精确 `c_flowerLvl` 行。
- 花朵基础覆盖加等级回退。
- 缺少土地、花朵或等级时未知。
- `harvestOneKey` 返回 `requiresPerLand:true`。

- [x] **Step 2: 运行土地测试并确认因预测器缺失而失败**

Run: `node --test work/experience-settlement.test.mjs --test-name-pattern "harvest"`

Expected: FAIL。

- [x] **Step 3: 最小实现土地预测**

返回形状固定为：

```js
{
  known: true,
  minExp: 20,
  maxExp: 25,
  source: "flower-level-harvest-exp",
  details: { landId: 1001, flowerId: 23108, flowerLevel: 1, baseExp: 20 },
}
```

`maxExp` 使用识别到的全局经验加成向上取整。无法逐地展开的一键收获不得给出
虚假的确定值。

- [x] **Step 4: 写并验证居民、顾客、宫廷、团队直接领奖预测失败测试**

每类至少覆盖：

- 无技能、无贵族。
- 技能类型 2。
- 贵族 25%。
- 缺失关键状态时未知。

顾客订单固定样例必须覆盖花艺 `302920`：

```js
assert.equal(estimate.maxExp, 451);
```

该样例使用数量 1、无培养技能、贵族生效。

- [x] **Step 5: 实现客户端同款公式**

```js
function calOrderExp(base, skill, noble) {
  return Math.max(Math.round(base * skill * 1.68 / (1 + noble)), 1);
}

function calOrderFlowerExp(base, skill, noble) {
  return Math.max(Math.round(base * skill / (1 + noble)), 1);
}
```

居民订单、顾客订单和宫廷订单必须分别按照规格第 6 节对应公式计算，不能把一个模块
的技能基数或加成顺序套到另一个模块。顾客订单按每种材料花自己的基础经验分别调用
`calOrderExp`；宫廷订单的技能、贵族和套装加成为同一括号内相加后一次取整。

- [x] **Step 6: 写并验证任务、循环便签条件奖励测试**

当前任务 `310001` 预测 200、`400001` 预测 400；当前循环便签配置预测 0。
任务 ID 或奖励配置未知时返回 `known:false`。

- [x] **Step 7: 写并验证组团账号历史与原子门禁失败测试**

至少覆盖：

- 无历史且用户开启49/99保护：`blocked:true`。
- 无历史且用户关闭49/99保护：`coldStartBypass:true`、`blocked:false`。
- 首场完整最终结算后写入 `accountHistoricalMaxFinalExp`。
- 失败、未完成和 `settlement-pending` 不写历史。
- 新样本只在高于旧值时更新历史最高值。
- 已有历史时 `teamOrderGuardExp = accountHistoricalMaxFinalExp * 2`。
- 已有历史且用户关闭49/99保护，经验空间不足时仍然 `blocked:true`。
- 放行边界严格为
  `remainingLevelExp > minimumRemainingExp + triggeringResidentOrderMaxExp + teamOrderGuardExp`，
  其中 `minimumRemainingExp = ceil(requiredExp × 0.5%)`。
- 相等、触发订单经验未知或历史损坏时阻止。
- 历史按账号持久化，其他账号的记录不参与当前账号门槛。
- `refreshOrder` 和 `storeOrder` 保持 `none`。

目标纯函数：

```js
evaluateTeamOrderTrigger({
  remainingLevelExp,
  minimumRemainingExp,
  triggeringResidentOrderMaxExp,
  triggerProtectionEnabled,
  history,
})
```

历史更新函数只接收完整最终结算的物品2实际增量。

- [x] **Step 8: 写门禁边界失败测试**

```js
assert.equal(evaluateExperienceAction({
  account: { known: true, currentExp: 900, requiredExp: 1000 },
  estimate: { known: true, maxExp: 94 },
}).blocked, false);

assert.equal(evaluateExperienceAction({
  account: { known: true, currentExp: 900, requiredExp: 1000 },
  estimate: { known: true, maxExp: 95 },
}).blocked, true);
```

还要覆盖超过升级线和未知预测。

- [x] **Step 9: 实现门禁并运行预测器测试**

Run: `node --test work/experience-settlement.test.mjs`

Expected: PASS。

---

### Task 3: 修复所有响应不回写门禁快照

**Files:**

- Modify: `xjskp-sync-multi-next/work/inspect-garden-cycle.test.mjs`
- Modify: `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs`

**Produces:**

- `createExperienceGuardedWs` 保持现有代理接口。
- 所有请求成功响应即时合并到 `syncRef.current`。
- 直接、延迟和条件经验动作临界区串行。

- [x] **Step 1: 写失败集成测试，复现旧快照缺陷**

模拟两个连续 `gs.usrLand.harvest`：

1. 初始 `lvlExp=800`、升级需求 1000。
2. 第一笔预测 100，响应返回 `oi.bi[2]=100`。
3. 第二笔预测 100。
4. 第二笔必须在请求发出前被阻止。

断言服务端只收到一次 `gs.usrLand.harvest`。

- [x] **Step 2: 运行并观察第二笔仍被发出的预期失败**

Run:

`node --test work/inspect-garden-cycle.test.mjs --test-name-pattern "merges direct experience response before the next action"`

Expected: FAIL，实际请求次数为 2。

- [x] **Step 3: 捕获所有成功响应并深合并**

包装器的请求路径改为：

```js
const raw = await ws.request(iface, arg, token);
const rsp = washResponse(raw);
if (!rsp.errMsg && rsp.value) {
  syncRef.current = mergeGameSync(syncRef.current, rsp.value);
}
return raw;
```

经验接口在调用底层请求前执行刷新、预测和门禁；底层请求成功后再释放经验锁。

- [x] **Step 4: 写并验证非经验响应也更新预测状态**

使用非经验接口更新订单或培养状态，再执行经验接口；预测器必须读取更新后的状态。

- [x] **Step 5: 写并验证同账号并发经验请求串行**

使用两个受控 Promise 同时发起经验接口；第二笔不得在第一笔响应合并前进入预测。
第一笔抛错后第二笔仍能继续进入，证明锁释放。

增加组团用例：

- 原子组团开始后，其他经验动作必须等待。
- 连续 `submitOrder` 不再触发会中断组团的逐次经验门禁。
- 活跃组团跨重启恢复后继续提交和最终领奖。
- 组团完整结算或确定失败后才释放原子锁。

- [x] **Step 6: 写并验证未预期经验响应 fail-closed**

模拟 `gs.usrLand.water` 返回 `oi.bi[2]=1`：

- 响应先合并。
- 记录 `experienceUnexpectedSettlement`。
- 后续经验动作不再发出。

- [x] **Step 7: 运行相关集成测试**

Run:

`node --test work/inspect-garden-cycle.test.mjs --test-name-pattern "experience"`

Expected: PASS。

---

### Task 4: 接入精细预测并清理错误白名单

**Files:**

- Modify: `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs`
- Modify: `xjskp-sync-multi-next/work/inspect-garden-cycle.test.mjs`

- [x] **Step 1: 写失败测试，补齐丝绸和装饰订单**

断言：

```js
assert.equal(isExperienceRewardIface("gs.orderFlower.finishSatinOrder"), true);
assert.equal(isExperienceRewardIface("gs.orderFlower.finishDecorateOrder"), true);
```

- [x] **Step 2: 写失败测试，校正当前接口分类**

断言种植、浇水、加速、顾客生成/拒绝、家族土地、花架、花艺制作、珍珠、商店、
水车和免费水的分类为 `none`。断言团队接单、暂存接单和提交分类为 `pending`，
团队领奖分类为 `direct`。

- [x] **Step 3: 用配置分类替换硬编码大集合**

用 `classifyExperienceInterface` 取代单一布尔白名单。普通 `direct` 和
`conditional` 进入动作预测器；组团 `pending` 和组团 `recvRwd` 由49/99原子决策及
活跃会话状态处理，不能套普通逐请求门禁。`none` 仍执行统一响应合并和意外经验审计。

- [x] **Step 4: 把门禁日志改为动作预测**

状态至少包含：

```js
{
  iface,
  currentExp,
  requiredExp,
  remainingExp,
  predictedMinExp,
  predictedMaxExp,
  pendingExpBefore,
  pendingExpAfter,
  accountHistoricalMaxTeamExp,
  teamOrderGuardExp,
  teamOrderColdStartBypass,
  teamOrderReservationId,
  indirectTaskIds,
  predictionSource,
  blocked,
  reason,
}
```

- [x] **Step 5: 逐块土地收获保持请求前重新预测**

现有 `harvestMatureLands` 每块土地调用代理请求，因此保持逐块门禁。任何新增的一键
路径在精细保护开启时必须回退逐块接口。

- [x] **Step 6: 接入组团49/99原子门禁**

要求：

- 只在候选居民订单将49推进到50或99推进到100前调用
  `evaluateTeamOrderTrigger`。
- 用户开启49/99保护时始终截断越线动作。
- 无历史且用户关闭保护时记录冷启动授权并允许首场。
- 已有历史后，即使用户关闭保护，×2动态门槛仍强制生效。
- 允许触发后创建 `teamOrderReservationId`，组团独占同账号经验动作通道。
- `takeOrder`、`takeStoredOrder`、连续 `submitOrder`、等待和 `recvRwd` 都不再执行
  中途经验阻断。
- 已经活跃的组团在进程重启后直接恢复。
- 完整结算后以最终物品2实际增量更新历史，再释放原子锁。
- 实际经验超过旧历史×2时，本场仍完成；随后提高历史最高值并停止其他收益动作审计。

- [x] **Step 7: 运行循环测试**

Run: `node --test work/inspect-garden-cycle.test.mjs`

Expected: PASS。

---

### Task 5: 静态检查、全量回归和规格收口

**Files:**

- Modify: `xjskp-sync-multi-next/package.json`
- Modify: `docs/specs/2026-07-28-experience-settlement-guard/acceptance.md`
- Modify: `docs/specs/2026-07-28-experience-settlement-guard/progress.md`

- [x] **Step 1: 把新模块加入静态检查**

在 `npm run check` 中加入：

```text
node --check work/experience-settlement.mjs
node --check work/team-order-experience-history.mjs
```

- [x] **Step 2: 运行目标测试**

Run:

```text
node --test work/experience-settlement.test.mjs
node --test work/team-order-experience-history.test.mjs
node --test work/garden-state.test.mjs
node --test work/inspect-garden-cycle.test.mjs
```

Expected: 全部 PASS。

- [x] **Step 3: 运行静态检查**

Run: `npm run check`

Expected: PASS。

- [x] **Step 4: 运行全量测试**

Run: `npm test`

Expected: 0 fail。

- [x] **Step 5: 更新验收和进度**

只勾选已经有命令输出或真实响应证据的项目。真实接口校准没有执行时必须继续保留为
待完成，不得把模拟测试描述成实机验证。

---

### Task 6: 390.0.28 全面复查纠偏

- [x] 新增失败测试，证明未登记接口不能再默认归为 `none`。
- [x] 枚举当前生产代码 51 个字面量 `gs.*` 接口，逐一归入直接、条件、延迟或明确
  无直接经验白名单；当前无遗漏。
- [x] 解码当前 `g-data.4fd7c.text` 的 `c_fashionSuit`，锁定套装 10040 六件套、
  每日一次和 50% 加成。
- [x] 用独立材料花技能样例复现并修正顾客订单公式。
- [x] 用真实 `fashionTot.fashionUnitMap/fashionMap` 状态复现并修正宫廷订单公式。
- [x] 包装器对 `unknown` 在业务请求发出前失败关闭；权威同步仍可执行。
- [x] 重新运行经验专项、循环全量、`npm run check` 和 `npm test`，把最终结果写入
  `acceptance.md`、`progress.md` 和 `notes.md`。

---

### Task 7: 玩家经验快照单调性与响应合并审计

- [x] T7.1 用红灯测试复现绝对值与展示增量重复累计、包装器/业务层二次合并、
  同等级回退和跨等级合法重置。
- [x] T7.2 从官方 `390.0.28` 源码确认状态字段与展示容器职责，实现纯函数
  `parseExperienceSettlementEvidence`。
- [x] T7.3 统一 `mergeGameSync`、`mergeExperienceSync` 和响应审计的单次结算
  合同；冲突失败关闭，同等级保留保护上界，活跃组团保持原子结算。
- [x] R5 覆盖放行成功、请求失败、请求前阻止、已有冲突阻止和最终组团领奖的
  `experienceSettlementAudit`，每条带会话内请求序号。
- [x] R6 对无经验字段的 `lazySync` 标记 `no-experience-evidence`，不伪称权威刷新。
- [x] T7.4 新鲜离线回归：57/57、13/13、7/7、149/149，
  `npm run check` 通过，`npm test` 682/682。
- [x] T7.5 受控真实复核：用户明确授权后，以可见 PowerShell 黑窗口和官方脚本
  重启 43722；真实覆盖 3 笔顾客订单及循环 1 两批共 32 块逐块土地收获。预测与
  实际一致，绝对经验单调，无冲突、回退、未预期结算或预测超界。

---

### Task 8: 剩余经验模块真实响应校准

详细需求：
[`task-08-remaining-experience-module-live-validation.md`](task-08-remaining-experience-module-live-validation.md)

- [x] T8.1 冻结官方 `390.0.28`、源码哈希、`g-data.4fd7c.text`、账号保护距离和
  可见窗口启动链。
- [x] T8.2 居民订单特殊订单技能分支校准：本次复核 61 笔丝绸、59 笔装饰完整
  明细样本；120/120 实际经验均等于逐花基础经验之和，全部预测差值均等于培养技能
  经验。
- [x] T8.2 漂移修复：
  [`task-08a-resident-order-prediction-drift.md`](task-08a-resident-order-prediction-drift.md)
- [x] 普通居民订单 1 笔受控真实校准；长期开关未改、无第二笔、无广告。
- [x] 用户后续授权开启普通居民订单并持续监控；长期设置已通过正式 API 改为
  `true`，可见窗口服务保持运行。
- [x] 丝绸、装饰各取得 4 笔带完整预测明细的新增精确样本；均为技能 2 和贵族加成
  0；这批样本自身未复现历史漂移。
- [x] 丝绸循环 13 `exp-13-3` 取得首笔带完整明细的非零技能差异；客户端显示预测
  709、服务端实际 690，差额为技能经验 19。
- [x] 按真实差异先写红灯测试，再将普通订单与丝绸/装饰订单拆分；特殊订单不再
  计入培养技能经验，普通订单保持原公式。
- [ ] 当前 120 笔特殊订单样本的 `nobleAdd` 均为 0；非零贵族分支继续等待真实
  校准，不扩大本次公式修改。
- [ ] 宫廷订单套装加成命中与不命中分支真实校准。
- [ ] 主线任务 `310001`、`400001` 和循环便签条件奖励真实校准。
- [ ] 组团普通接单、暂存接单、提交、领奖、历史门槛和跨进程恢复分阶段校准。
- [ ] 当前生产使用的 `N` 模块按前后权威绝对快照合同逐项负向校准。
- [ ] 每日/系统任务领奖与珍珠抽取保持 `U`，先建立独立实现规格，不直接发请求。
- [ ] 所有真实阶段均重新取得明确授权；重启只用官方脚本和可见黑窗口。

---

### Task 9: 修复49/99动态经验门禁候选链

- [x] 用真实的
  `summarizeOrderFlowerStatus → getAutoSubmitOrderActions → evaluateTrigger`
  组合路径复现：已有历史时，状态层提前把居民订单标成不可提交，导致动态经验判定
  永远拿不到候选订单。
- [x] 状态层只提前执行静态保护、能力未就绪和双倍金币3分钟门槛；满足动态判定
  前置条件时保留可提交候选订单。
- [x] 动作规划器只在
  `teamOrderTriggerDecisionReady=true` 时调用动态经验判定，避免已有历史分支绕过
  双倍金币3分钟门槛。
- [x] 动态门禁放行时只返回一笔49→50或99→100越线订单；门禁阻止时保持停单。
- [x] 首次放行创建 `teamOrderReservationId` 后，提交前复核复用同一份决策；候选
  接口或参数变化时失败关闭，不重新套用其他订单的预测结果。
- [x] 定向、静态和全量测试通过。
- [x] 用户授权后重载43722；真实记录99→100、历史×2门槛、触发订单预测、完整
  组团结算和历史样本更新。

---

### Task 10: 收紧组团经验预留生命周期并补齐冷启动生产链

- [x] 先写失败测试，证明无历史冷启动经过真实状态汇总和动作规划后必须携带
  `coldStartBypass`、`teamOrderReservationId` 和同一份 `teamTriggerDecision`。
- [x] 先写失败测试，证明提交前取消、居民订单请求失败或确定完成但没有正经验样本时，
  组团经验预留会释放，下一次判定不得复用旧放行。
- [x] 最小修改动作规划器，使无历史冷启动与已有历史动态门禁都只在准确的49/99
  越线动作上调用 `evaluateTrigger`。
- [x] 为组团会话运行时增加按预留 ID 和动作匹配的取消接口，并接入特殊订单预检变化、
  特殊订单请求失败和普通居民订单请求失败路径。
- [x] 确定完成但没有可写历史的正经验增量时释放预留；未确定的活跃组团错误继续保留
  原子会话。
- [x] 运行定向测试、静态检查和全量回归；通过后更新验收、进度和事实笔记。
