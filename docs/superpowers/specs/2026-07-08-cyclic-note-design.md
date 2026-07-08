# 花笺集芳任务展示与自动领取设计 Spec

日期：2026-07-08
目标包：`xjskp-sync-multi`
状态：等待用户复审

## 背景

本需求为活动“花笺集芳”增加控制台展示和自动领取能力。实现必须以当前游戏客户端源代码和静态配置为准，不允许猜测、套用其他活动逻辑或扩展业务范围。

本次确认的客户端来源：

- 活动配置：`c_act[4002]`，名称 `花笺集芳`，`scoreId: [1107]`。
- 入口配置：`c_mainIcon[6007]`，`menuId: actCyclicNote`，`layerName: act/cyclicNote/ActCyclicNotePanel`，`actType: 4002`。
- 开放配置：`c_open.act_cyclicNote`，开放条件包含主线 `710001`。
- 活动道具：`c_item[1107]` 为 `集芳笺`。
- 客户端面板：`PActCyclicNotePanel._updateTaskList`。
- 客户端任务领取：`PActCyclicNoteTaskCell._tap_btn_get` 调用 `gs.actCyclicNote.recvTaskRwd`。
- 客户端红点：`Red_actCyclicNote` 对任务槽循环 `0..2`，只检查 3 个槽位。

## 目标

在控制台截图红框位置展示“花笺集芳”的当前任务清单，并在自动循环中领取已完成且未领取的当前任务奖励。

具体目标：

- 只处理 `actCyclicNote`，活动类型为 `4002`。
- 只展示当前轮任务，最多 3 个槽位。
- 展示任务详情：星级或品质、任务描述、进度、奖励、状态。
- 自动刷新任务状态。
- 自动领取已完成且未领取的任务奖励。
- 领取后刷新下一轮任务状态。
- 活动未处于 active 阶段时，不作为常驻自动任务展示或执行。

## 非目标

以下行为明确不实现：

- 不刷新星级或任务，不调用 `gs.actCyclicNote.reRandomTask`。
- 不解锁槽位，不调用 `gs.actCyclicNote.unlockTaskSlot`。
- 不立即完成任务，不调用 `gs.actCyclicNote.directRecvTaskRwd`。
- 不购买礼包，不调用 `gs.actCyclicNote.giftBuy`。
- 不领取活动进度宝箱，不调用 `gs.actCyclicNote.recv`。
- 不重置礼包冷却，不调用 `gs.actCyclicNote.resetGiftCd`。
- 不处理活动商店兑换。
- 不把其他活动如 `flowerElvesPass`、`actCyclicStory`、`actCyclicVase` 纳入本需求。
- 不新增独立子定时器。
- 不同步改动到 `xjskp-auto-system` 或 `xjskp-auto-system-win10`。

## 客户端规则

### 活动阶段

客户端 `ActCtrl.getPhase(0)` 的阶段含义为：

- `0`：未进入预热。
- `1`：预热期。
- `2`：活动进行中。
- `3`：展示或兑换期。
- `4`：结束。

`PActCyclicNotePanel._updateTaskList` 只有在 `getPhase(0) === 2` 时展示真实任务。活动外阶段会渲染 3 个 `actEnd` 单元。

控制台必须保持一致：

- 只有 phase `2` 才展示自动任务卡片和执行自动领取。
- phase `0`、`1`、`3`、`4` 不进入自动任务列表。
- 非 active 阶段可以在 JSON 中保留诊断状态，但前端红框区域不得固定展示为待处理模块。

### 任务槽

当前任务列表来自：

```text
act.d.ext.cyclicNote.taskList
```

客户端只显示 3 个槽位：

- `Red_actCyclicNote` 对 `taskList[0]`、`taskList[1]`、`taskList[2]` 注册红点。
- `PActCyclicNotePanel._updateTaskList` 渲染现有任务后补齐到 3 个槽位。

控制台必须保持：

- 最多显示 3 个槽位。
- 不得显示 4 到 6 条任务。
- 缺失槽位只显示为空或未同步，不显示解锁成本和自动解锁入口。

### 任务状态

每个任务通过 `c_actCyclicNote[taskId]` 和 `c_task_type[type]` 解码。

字段规则：

- `taskId`：来自 `ext.cyclicNote.taskList[index]`。
- `type`：来自 `c_actCyclicNote[taskId].type`。
- `desc`：用 `c_task_type[type].desc` 和 `{ value: c_actCyclicNote[taskId].value }` 替换生成。
- `target`：`c_actCyclicNote[taskId].value`。
- `current`：`act.taskRcdMgr.getMb(0).d.progress[taskId] || 0`，在自动化快照中对应活动任务记录的 progress。
- `displayProgress`：`min(current, target)`。
- `reward`：`c_actCyclicNote[taskId].reward`。
- `quality`：`c_actCyclicNote[taskId].group` 或 `color`，展示为星级或品质。

状态判定：

- `received`：`recvMap[taskId] != null`。
- `canReceive`：未领取且 `displayProgress >= target`。
- `inProgress`：未领取且 `displayProgress < target`。
- `unknown`：缺活动、缺配置、缺任务记录或缺进度结构时使用，不能自动领取。

## 数据设计

新增一个纯状态模块，路径：

```text
xjskp-sync-multi/work/cyclic-note-state.mjs
```

职责：

- 解码 `actCyclicNote` 活动状态。
- 复刻客户端 phase 判定。
- 生成前端、JSON、自动领取共用的状态对象。
- 根据状态生成待领取动作。

必须导出：

```js
summarizeCyclicNoteStatus(syncValue, options)
getAutoReceiveCyclicNoteActions(status)
```

`summarizeCyclicNoteStatus` 输出字段：

```js
{
  exists: boolean,
  active: boolean,
  phase: number | "unknown",
  phaseText: string,
  batchId: number | null,
  tmpId: number | null,
  scoreItemId: 1107,
  scoreItemName: "集芳笺",
  score: number | null,
  taskSlots: [
    {
      slotIndex: 1,
      taskId: number | null,
      quality: number | null,
      desc: string,
      current: number | null,
      target: number | null,
      progressText: string,
      rewards: [{ itemId: 1107, name: "集芳笺", count: number }],
      status: "inProgress" | "canReceive" | "received" | "empty" | "unknown",
      statusText: string
    }
  ],
  pendingReceiveActions: [
    { batchId: number, taskId: number, slotIndex: number }
  ],
  reason: string,
  reasonText: string
}
```

约束：

- `taskSlots.length <= 3`。
- `pendingReceiveActions` 只来自当前 3 个槽位。
- `score` 采用客户端进度组件使用的 `act.d.score || 0`。
- 兑换余额如需展示，只能作为扩展字段使用 `act.d.bag[1107]`，不得混同为任务进度。

## 状态合并

当前 `work/garden-state.mjs` 的 `mergeActInfo` 会合并 `ext`。实现时必须验证 `ext.cyclicNote.taskList` 的更新语义：

- 服务端返回新的 `taskList` 时，必须替换旧 `taskList`。
- 服务端返回空数组时，必须能清空旧任务。
- 稀疏同步未包含 `taskList` 时，才保留旧值。

这个规则要有单元测试覆盖，防止领取后新一轮任务显示旧数据。

## 自动领取流程

接入位置：

```text
work/inspect-garden-dryrun.mjs
runGardenCycle()
```

执行顺序：

- 放在本轮所有会推进或影响花笺任务进度的动作之后。
- 放在 `printSummary("cycleSummary", cycle, syncValue, summary)` 和本轮状态文档写入之前。

理由：

花笺任务类型覆盖浇水、种植、收获、居民订单、顾客订单、珍珠雇佣、花架售卖。本轮前面的自动化动作会在同一轮推进这些任务，所以花笺检查必须靠后读取最新状态。

流程：

1. 从当前 `syncValue` 中找 active 的 `tmpType === 4002` 活动。
2. 如果无 active 活动，记录 `cyclicNoteSkip`，不调用接口。
3. 调用 `gs.actCyclicNote.enter({ batchId })` 刷新活动状态。
4. 重新计算 `summarizeCyclicNoteStatus`。
5. 固定截取本次刷新后当前 3 个槽位中的 `canReceive` 动作。
6. 逐个调用 `gs.actCyclicNote.recvTaskRwd({ batchId, taskId })`。
7. 每次成功后合并响应，并调用 `gs.actCyclicNote.enter({ batchId })` 刷新下一轮任务状态。
8. 同一轮不递归追处理刷新后新出现的 ready 任务。
9. 任一领取失败，本轮停止花笺处理，记录失败，等待下一轮再判断。

`autoHandleCyclicNote` 返回值：

```js
{
  syncValue,
  actionCount: number,
  receivedCount: number,
  failedCount: number,
  actions: [
    { batchId, taskId, slotIndex, status, rewardText }
  ],
  failedActions: [
    { batchId, taskId, slotIndex, error }
  ]
}
```

## 经验保护

`gs.actCyclicNote.recvTaskRwd` 属于领取收益动作。虽然当前静态配置显示任务奖励为 `集芳笺(1107)`，没有直接看到账号经验奖励，但实现必须遵守现有收益动作门禁：

- 领取前通过现有经验保护机制实时刷新经验。
- `remainingExp <= 2000` 时跳过领取并停止收益类循环。
- 经验未知或实时刷新失败时跳过领取。
- 日志使用现有 `experienceGuardActionSkip` / `experienceGuardStop` 语义。

实现方式应优先复用 `createExperienceGuardedWs`，并把 `gs.actCyclicNote.recvTaskRwd` 加入收益接口识别范围。

## 前端展示

目标位置：控制台“自动化监控”红框区域。

现有前端 `work/system/public/app.js` 使用固定 `QUEUE_MODULE_GROUPS` 渲染队列。实现时不能把“花笺集芳”固定写进常驻模块列表，否则活动未开放时也会出现“暂无数据”卡片。

前端规则：

- 只有 `gardenData.cyclicNote.active === true` 或队列行存在时，才动态插入“花笺集芳”卡片。
- 卡片最多显示 3 条任务。
- 每条任务展示：品质、描述、进度、奖励、状态。
- 已完成未领取显示为待处理。
- 已领取显示为已领取。
- 进行中显示当前进度。
- 不显示可点击刷新星级、解锁槽位、立即完成、礼包、商店兑换控件。

文案示例：

```text
花笺集芳
2 项待领取
三星 去种植任意鲜花80次 80/80 奖励 集芳笺x3 可领取
一星 累计采集珍珠雇佣3次 1/3 奖励 集芳笺x1 进行中
```

## 状态 JSON

`garden-status.json` 增加：

```js
cyclicNote: {
  autoReceiveRule: "only active phase 2; receive completed current visible task slots with gs.actCyclicNote.recvTaskRwd; no refresh, unlock, direct finish, gift, box, or shop actions",
  pendingReceiveActions: [],
  exists: true,
  active: true,
  phase: 2,
  batchId: 123,
  scoreItemId: 1107,
  scoreItemName: "集芳笺",
  score: 0,
  taskSlots: []
}
```

`automationQueue.rows` 仅在 active 阶段追加：

```js
{
  area: "花笺集芳",
  pending: cyclicNote.pendingReceiveActions.length,
  status: "可领取 2 / 当前任务 3",
  rule: "活动进行期仅领取当前3个槽位中已完成未领取任务；不刷新星级、不解锁、不立即完成"
}
```

`summary` 增加：

```js
cyclicNoteActionCount
cyclicNoteReceivedCount
cyclicNoteFailedCount
```

非 active 阶段：

- `statusJson.cyclicNote.active === false`。
- `automationQueue.rows` 不包含 `花笺集芳`。
- 前端红框区域不显示花笺卡片。

## 日志

新增日志步骤：

- `cyclicNoteStatusRefresh`
- `cyclicNoteSkip`
- `cyclicNoteActionPlan`
- `cyclicNoteRecvTaskRwdDone`
- `cyclicNoteRecvTaskRwdFailed`
- `cyclicNoteEnterAfterRecv`

失败日志至少包含：

- `batchId`
- `taskId`
- `slotIndex`
- `iface`
- `reason`
- `message`

禁止接口如果被测试桩捕获调用，测试必须失败：

- `gs.actCyclicNote.reRandomTask`
- `gs.actCyclicNote.unlockTaskSlot`
- `gs.actCyclicNote.directRecvTaskRwd`
- `gs.actCyclicNote.giftBuy`
- `gs.actCyclicNote.recv`
- `gs.actCyclicNote.resetGiftCd`

## TDD 要求

后续实现必须严格执行 TDD：

- 不允许先写生产代码。
- 每个行为先写失败测试。
- 必须运行目标测试并确认失败原因正确。
- 再写最小实现。
- 再运行测试确认通过。
- 每个任务保持红、绿、重构循环。

测试文件：

- `work/cyclic-note-state.test.mjs`
- `work/garden-state.test.mjs`
- `work/inspect-garden-cycle.test.mjs`
- `work/system-public-app.test.mjs`

必须覆盖的测试行为：

1. `summarizeCyclicNoteStatus` 只在 phase `2` 标记 active。
2. phase 非 `2` 时不生成自动领取动作。
3. 当前任务槽最多 3 个。
4. progress 达标且未领取时状态为 `canReceive`。
5. `recvMap[taskId]` 存在时状态为 `received`。
6. 任务描述使用 `c_task_type.desc` 和 `c_actCyclicNote.value` 生成。
7. 奖励显示使用 `c_actCyclicNote.reward`，集芳笺 item id 为 `1107`。
8. `getAutoReceiveCyclicNoteActions` 只返回当前 3 槽的 ready 任务。
9. `autoHandleCyclicNote` 调用顺序为 `enter -> recvTaskRwd -> enter`。
10. 同一轮不递归处理领取后新刷出的 ready 任务。
11. 领取失败后本轮停止花笺处理。
12. 非 active 阶段不调用 `recvTaskRwd`。
13. 缺 `batchId` 或缺配置时不调用 `recvTaskRwd`。
14. 经验保护触发时跳过 `recvTaskRwd`。
15. 禁止接口没有被调用。
16. `mergeActInfo` 对 `ext.cyclicNote.taskList` 的替换、清空、稀疏保留语义正确。
17. 前端 active 时动态插入“花笺集芳”卡片。
18. 前端 inactive 且无队列行时不显示“花笺集芳”卡片。
19. 前端最多渲染 3 条任务。

必跑命令：

```powershell
npm run check
node --test work/cyclic-note-state.test.mjs work/garden-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs
npm test
```

## 验收标准

功能验收：

- 活动 active 时，控制台红框区域显示“花笺集芳”卡片。
- 卡片最多展示 3 个当前任务槽。
- 任务描述简洁清晰，进度、奖励、状态准确。
- 已完成未领取任务会自动调用 `gs.actCyclicNote.recvTaskRwd`。
- 领取后刷新活动状态，下一轮任务能更新。
- 活动 inactive 时，红框区域不显示常驻花笺任务卡。
- 不调用刷新星级、解锁、立即完成、礼包、宝箱、商店相关接口。

安全验收：

- 经验保护触发时不领取花笺任务奖励。
- 缺活动、缺批次、缺配置、缺任务记录时不执行收益接口。
- 任一领取失败，本轮停止花笺处理并记录失败。

测试验收：

- 所有新增行为都有先失败后通过的测试记录。
- `npm run check` 通过。
- 目标测试通过。
- `npm test` 通过。

## 后续流程

用户复审本 spec 后，才能进入 implementation plan。实施计划必须使用 Superpowers `writing-plans`，并按任务拆分 TDD 步骤。
