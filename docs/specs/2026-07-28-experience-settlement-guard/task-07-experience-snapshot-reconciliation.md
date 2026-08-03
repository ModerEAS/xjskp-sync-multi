# Task 7：玩家经验快照单调性与响应合并审计

## 1. 任务状态

- 任务等级：Level 2
- 状态：已完成离线实现与 T7.5 受控真实复核
- 所属规格：`2026-07-28-experience-settlement-guard`
- 目标平台：`xjskp-sync-multi-next`
- 客户端事实基线：`390.0.28`
- 静态配置基线：`work/g-data.4fd7c.text`
- 本文档只记录下一步任务需求，不代表问题已经修复或通过验收

## 2. 问题证据

2026-07-29 受控重启 43722 后，新进程 PID `47356`、worker thread `1`
已加载当前代码并进入 `automationReady`。

监测日志：

`xjskp-sync-multi-next/runtime/logs/2088412652822060/auto-plant-20260729-165457.log`

同一等级内观察到以下经验时间线：

1. 循环 3 提交顾客订单 `gs.orderCustomer.finishOrder`，花艺 `300605`。
2. 后续经验刷新连续记录 `currentExp=9625654`。
3. 随后完成一批 16 块土地收获。
4. 下一次经验刷新记录 `currentExp=9624056`。
5. 玩家等级没有变化，但本地经验快照减少 `1598`。

本轮监测没有出现：

- `experienceUnexpectedSettlement`
- `experience-exceeded-prediction`
- `experience-estimate-unknown`
- `cycleError`
- `automationStopped`
- `workerFatal`

因此当前事实只能表述为：

> 经验响应合并链存在同等级快照非单调现象；尚不能确认是同一响应被重复合并、
> 绝对经验与增量经验同时应用，还是不同接口返回了语义不同的物品 2 字段。

在取得脱敏响应证据前，不得把任一候选原因写成已确认根因。

## 3. 任务目标

建立玩家经验响应的“单次结算、统一证据、同等级单调、冲突失败关闭”契约，确保：

1. 同一服务端响应对玩家经验只生效一次。
2. 绝对经验和增量经验同时出现时不会重复累计。
3. 同一等级内，门禁使用的经验快照不得静默下降。
4. 升级导致等级变化和本级经验重置时能够正确识别，不误报为回退。
5. 顾客订单、土地收获及其他收益动作都记录可校准的预测值与实际结算证据。
6. 证据冲突时停止后续收益动作，不能继续使用可能偏低的经验快照。

## 4. 范围

### 4.1 允许修改

- `xjskp-sync-multi-next/work/garden-state.mjs`
- `xjskp-sync-multi-next/work/garden-state.test.mjs`
- `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs`
- `xjskp-sync-multi-next/work/inspect-garden-cycle.test.mjs`
- 本规格目录中的相关文档

只有在测试证明职责无法放入现有模块时，才允许新增一个纯经验响应解析模块；
不得以本任务为由拆分或重构其他业务模块。

### 4.2 禁止修改

- 不修改 `xjskp-sync-multi`
- 不修改真实游戏客户端文件
- 不升级依赖
- 不调整顾客、宫廷、居民、土地和组团经验公式
- 不调整 0.5% 保护线
- 不调整组团冷启动、历史最高值乘 2 和活跃组团原子执行规则
- 不改变 `ws.request` 调用方收到的原始响应形状
- 不记录 Token、Cookie、账号凭据或完整原始响应

## 5. 必须验证的根因候选

实施前必须用测试和脱敏日志逐项排除或确认：

1. `createExperienceGuardedWs` 已把响应合并进 `syncRef.current` 后，
   原业务调用方是否又把同一响应合并进局部 `syncValue`，并在轮末再次回写。
2. 同一响应是否同时包含：
   - `$usrTot.data.lvlExp`
   - `$usrTot.data.bag[2]`
   - `$usrTot.itemAddChg.itemMap[2]`
   - `$usrTot.itemAddChg.itemAddRcdList[*].itemMap[2]`
   - `$usrTot.oi.bd[2]`
   - `$usrTot.oi.bi[2]`
   - `$usrTot.oi.bo[2]`
3. `mergeGameSync`、`mergeExperienceSync` 和 `extractResponseItemDelta`
   对同一组绝对值、增量值是否采用了不同的去重规则。
4. `gs.usr.lazySync` 未返回绝对玩家经验时，平台是否把旧的本地推算值误称为
   “权威刷新结果”。
5. 土地、顾客订单和其他经验动作是否存在不同的真实响应形状。

## 6. 功能需求

### R1：同一响应只结算一次

每个 WebSocket 响应必须有本地请求序号或等价的会话内身份。
同一响应可以被多个业务层读取，但玩家经验只能进入权威快照一次。

不得通过修改服务端原始响应字段或改变业务调用方返回值来实现去重。

### R2：经验证据归一化

新增纯解析能力，至少输出：

```js
{
  beforeLevel,
  beforeExp,
  responseLevel,
  absoluteCandidates: [
    { source, value }
  ],
  deltaCandidates: [
    { source, value }
  ],
  deduplicatedDelta,
  resolvedLevel,
  resolvedExp,
  actualExpDelta,
  resolution,
  conflict,
  conflictReason
}
```

要求：

- 同一路径只读取一次。
- `itemAddChg.itemMap` 与其记录列表表达同一奖励时不得重复。
- `itemAddChg` 与 `oi.bi/oi.bo` 表达同一奖励时不得重复。
- 绝对候选互相冲突、绝对值与增量无法互相解释时返回 `conflict=true`。
- 不得用 `Math.max` 隐藏证据冲突后继续正常运行；保守上界可以用于阻止动作，
  但冲突本身必须被记录。

### R3：同等级经验单调

在 `resolvedLevel === beforeLevel` 时：

```text
resolvedExp >= beforeExp
```

若计算结果下降：

- 记录 `experienceSnapshotRegression`。
- 保留不会低估经验的保护上界。
- 阻止后续普通收益动作。
- 已经进入的活跃组团仍按原子任务规则完成，结算后停止其他收益动作。
- 不得把下降后的数值直接作为下一动作门禁基准。

### R4：跨等级重置

只有同时满足以下条件时，才允许经验值下降而不视为同等级回退：

- 响应明确给出新等级。
- `resolvedLevel > beforeLevel`。
- 新等级经验来自明确绝对字段，或由已验证的升级响应契约推导。

仅看到较小的 `lvlExp`、但没有等级提升证据时，必须按冲突失败关闭。

### R5：放行动作审计

每个直接、条件或最终结算经验动作，无论放行还是阻止，都必须写一条脱敏审计记录：

```js
{
  step: "experienceSettlementAudit",
  cycle,
  requestId,
  iface,
  settlementKind,
  predictionSource,
  predictedMinExp,
  predictedMaxExp,
  beforeLevel,
  beforeExp,
  absoluteCandidates,
  deltaCandidates,
  deduplicatedDelta,
  resolvedLevel,
  resolvedExp,
  actualExpDelta,
  resolution,
  conflict,
  conflictReason
}
```

日志只允许记录接口名、数值、字段路径和本地请求序号；不得记录完整响应。

### R6：权威刷新命名

`gs.usr.lazySync` 只有在本次响应包含已验证的绝对等级和经验字段时，才能把经验来源
标记为 `authoritative-absolute`。

若响应没有经验字段：

- 保留原经验快照。
- 标记为 `no-experience-evidence`。
- 不得把“数值未变化”描述成服务端重新确认了该数值。

### R7：兼容性

- `mergeGameSync` 和 `mergeExperienceSync` 的公开返回形状保持不变。
- 业务调用方继续获得原始 `ws.request` 响应。
- 现有水滴、金币、花朵库存、订单和任务合并规则不得改变。
- 已有经验接口分类、预测器和 0.5% 门禁测试必须继续通过。

## 7. TDD任务拆分

### T7.1：复现同一响应重复结算

先在 `garden-state.test.mjs` 和 `inspect-garden-cycle.test.mjs` 增加失败用例：

- 同一响应同时包含绝对 `lvlExp` 和物品 2 增量。
- 同一响应同时包含 `itemAddChg` 与 `oi.bi`。
- 包装器合并一次、业务调用方再次合并同一响应。
- 同等级合并结果下降。
- 等级提升后本级经验合法重置。

测试必须先证明当前实现会重复累计、回退或无法报告冲突，再进入实现。

### T7.2：增加脱敏证据解析

实现纯经验证据解析与审计记录，不立即改变其他物品合并规则。

定向运行：

```text
node --test work/garden-state.test.mjs
node --test work/inspect-garden-cycle.test.mjs
```

### T7.3：统一单次结算契约

在确认真实响应形状后实施最小修复：

- 同一响应经验只应用一次。
- 绝对值与增量按已验证契约选择。
- 同等级回退或证据冲突失败关闭。
- 跨等级重置保留。

不得同时重写经验预测公式。

### T7.4：离线回归

必须运行：

```text
node --test work/garden-state.test.mjs
node --test work/experience-settlement.test.mjs
node --test work/team-order-experience-history.test.mjs
node --test work/inspect-garden-cycle.test.mjs
npm run check
npm test
```

所有命令必须为 0 fail，且不能用历史运行结果代替本任务的新鲜输出。

### T7.5：受控真实复核

只有获得用户对本次新代码重启和真实账号动作的明确授权后才能执行。

复核顺序：

1. 确认 43722 的监听 PID、根目录和当前 worker。
2. 使用官方 `stop-system.ps1` / `start-system.ps1` 重启。
3. 使用远离保护线的账号。
4. 至少取得一笔顾客订单和一批逐块土地收获。
5. 对照每个动作的预测上界、响应证据、实际增量和下一次绝对经验快照。
6. 出现 `experienceSnapshotRegression`、证据冲突或实际经验超上界时立即停止后续
   收益动作。

执行结果（2026-07-29）：

- [x] 用户明确授权本轮代码重启和真实账号动作。
- [x] 使用官方 `stop-system.ps1` / `start-system.ps1 -Port 43722`；按用户要求在
  可见 PowerShell 黑窗口中启动，不使用隐藏进程。
- [x] 新服务 PID `40928`、worker thread `1` 达到 `automationReady`。
- [x] 账号 44 级、经验进度约 61.8%，远离 99.5% 保护线。
- [x] 循环 1 真实提交顾客订单 1 笔，预测/实际 `474/474`。
- [x] 循环 1 真实逐块收获 32 块：16 块 `19/19`，16 块 `11/11`。
- [x] 土地与顾客响应均提供绝对 `data.lvlExp`；土地同时提供
  `itemAddChg` 与 `oi.bi`，未重复累计。
- [x] 受控样本中同等级经验单调，未出现回退、证据冲突、未预期结算或预测超界。

## 8. 验收标准

- [ ] 同一响应经过包装器和业务调用链后，玩家经验只增加一次。
- [ ] 绝对经验与等价增量同时出现时不会重复累计。
- [ ] 多个增量容器表达同一奖励时不会重复累计。
- [ ] 同等级经验下降会记录 `experienceSnapshotRegression` 并失败关闭。
- [ ] 等级提升后的本级经验重置不会被误判为回退。
- [ ] `lazySync` 没有经验字段时标记 `no-experience-evidence`。
- [ ] 每个经验动作都有完整的 `experienceSettlementAudit` 脱敏记录。
- [ ] 顾客、宫廷、居民、土地、任务和组团预测公式没有被本任务改动。
- [ ] 活跃组团原子执行规则保持不变。
- [ ] 定向测试、`npm run check` 和 `npm test` 全部 0 fail。
- [ ] 真实复核至少覆盖一笔顾客订单和一批土地收获。
- [ ] 真实复核中同等级经验不再出现无法解释的下降。

## 9. 完成边界

以下结果不能称为任务完成：

- 只增加日志，没有修复重复结算或回退。
- 只让单元测试通过，没有覆盖包装器与业务调用方的二次合并链。
- 只观察到循环没有报错。
- 只证明处理结果“偏保守”，但仍允许同等级经验静默下降。
- 没有用户授权却执行真实账号重启或收益动作。

完成时必须更新本规格包的：

- `acceptance.md`
- `progress.md`
- `notes.md`
- `tasks.md`

并明确汇报：

- 修改文件
- 根因
- 红灯测试
- 绿灯测试
- 实际响应证据
- 尚未覆盖的经验接口
- 当前循环是否运行
