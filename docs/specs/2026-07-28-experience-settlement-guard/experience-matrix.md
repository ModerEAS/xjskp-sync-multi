# 平台自动化经验结算矩阵

## 1. 文档目的与事实边界

本文档冻结平台当前自动化模块的玩家等级经验 `lvlExp` 结算事实，作为后续精细门禁、
预测器、响应审计和回归测试的共同基线。

- 平台范围：`xjskp-sync-multi-next`
- 当前客户端源码：`work/game-pkg-latest/tar/game.js`，版本 `390.0.28`
- 可读交叉证据：`client-analysis/versions/380.0.25/generated/game.formatted.js`
- 静态配置：运行时当前选择 `work/g-data.4fd7c.text`
- 玩家经验协议：物品 ID `2` 对应 `lvlExp`
- 记录日期：2026-07-28；实现状态更新：2026-07-29
- 本文只描述当前客户端、当前配置和当前平台代码；服务端未在客户端公开的计算不伪造
  为“精确公式”

### 1.1 结算分类

| 代码 | 分类 | 含义 | 请求前处理 |
| --- | --- | --- | --- |
| `D` | 直接结算 | 本次响应会把物品 2 写入玩家经验 | 必须预测并门禁 |
| `P` | 延迟累积 | 本次不写 `lvlExp`，但会创建或增加稍后可领取的经验 | 必须在产生/扩大待领取经验前门禁 |
| `C` | 配置条件结算 | 同一领奖接口是否有经验由当前任务或活动配置决定 | 读取配置后门禁；未知时阻止 |
| `N` | 当前无直接经验 | 当前客户端和配置没有玩家经验结算 | 不做已知经验预测，但响应仍做物品 2 审计 |
| `U` | 未分类/证据不足 | 平台未登记或尚未完成当前客户端、配置核对 | 请求发出前阻止 |

`N` 只能来自明确白名单，不是默认分类。`N` 不等于永久不会有经验；任一 `N` 接口
实际返回物品 2 时，平台必须先合并真实响应，再记录
`experienceUnexpectedSettlement` 并停止后续收益动作。任何新增接口默认归 `U`，
不得按 0 经验放行。

### 1.2 证据等级

| 等级 | 含义 |
| --- | --- |
| `A` | 当前客户端结算/UI 公式、当前配置和平台调用链能够相互印证 |
| `B` | 当前客户端调用链与配置能够印证，但尚无逐接口真实响应样本 |
| `C` | 当前代码/配置未发现玩家经验；服务端仍是最终权威，必须保留响应审计 |

## 2. 总体结论

平台不能再用一个“可能给经验”的布尔白名单覆盖全部动作。正确模型是：

1. `D`：请求前计算本次直接经验上界。
2. `P`：在领取之前就计算该动作会形成或增加多少待领取经验；不能等到
   `recvRwd` 才拦截。
3. `C`：按当前奖励配置读取物品 2，不能固定猜测。
4. `N`：即使已到99.5%保护线仍允许执行；所有成功响应继续合并到
   `syncRef.current` 并审计意外经验。
5. `U`：刷新权威经验状态后仍不发送业务请求，直到完成源码/配置核对并加入明确分类。
6. 所有类别都必须区分“玩家经验”与模块自身经验、积分、货币、任务进度。

## 3. 完整接口矩阵

### 3.1 个人土地

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.usrLand.harvest` | `D` | 收获成熟花朵直接增加玩家经验；已确认 `harvestExp` 和花朵培养技能类型 2，完整服务端叠加链未公开 | 每块土地单独预测、保守门禁、响应后立即合并 | `B` |
| `gs.usrLand.harvestOneKey` | `D` | 一次覆盖多块成熟土地，经验是各地块收获的组合 | 不能安全展开时禁用一键并回退逐块 `harvest` | `B` |
| `gs.usrLand.plant` | `N` | 种植本身当前不直接增加 `lvlExp`；可能推进种植类任务/活动计数 | 不做直接经验预测；审计响应 | `C` |
| `gs.usrLand.plantBatch` | `N` | 同上，批量种植 | 同上 | `C` |
| `gs.usrLand.plantOneKey` | `N` | 同上，一键种植 | 同上 | `C` |
| `gs.usrLand.water` | `N` | 浇水本身当前不直接增加 `lvlExp`；可能推进任务/活动计数 | 不做直接经验预测；审计响应 | `C` |
| `gs.usrLand.waterBatch` | `N` | 同上，批量浇水 | 同上 | `C` |
| `gs.usrLand.waterOneKey` | `N` | 同上，一键浇水 | 同上 | `C` |
| `gs.usrLand.speedUp` | `N` | 加速只改变成熟进度；之后的收获才结算经验 | 不做直接经验预测；收获仍需独立门禁 | `C` |
| `gs.usrLand.speedUpBatch` | `N` | 同上，批量加速 | 同上 | `C` |
| `gs.usrLand.speedUpFree` | `N` | 同上，免费加速 | 同上 | `C` |
| `gs.usrLand.speedUpOneKey` | `N` | 同上，一键加速 | 同上 | `C` |
| `gs.usrLand.refresh` | `N` | 刷新土地状态，不结算玩家经验 | 合并状态；审计响应 | `C` |

土地收获的客户端 UI 只把返回物品中的类型 16 用于掉落展示/飞行动画。该展示过滤
不能被解释为“没有物品 2”；当前 `c_flowerLvl` 的 `harvestExp` 已明确证明收获有玩家
经验。

当前配置事实：

- `c_flowerLvl` 共 5931 行，其中 5700 行显式包含 `harvestExp`。
- 当前显式 `harvestExp` 值域为 10～20。
- `c_flowerLvlCfg` 当前回退值包含 `harvestExp=20`。
- 示例 `2310801` 的 `harvestExp=20`。
- `c_flowerAdvanceSkill.skillType=2` 的客户端 UI 文案是“鲜花经验收益增加”；客户端
  `getFlowerAdvanceSkillExt` 按培养槽位累计比例，`getFlowerAdvanceSkillValue` 使用
  `round(base × (1 + skillAdd))`。
- 2026-07-29 真实样本：蓝叶苏铁 `23105` 18 级基础 `harvestExp=20`，培养技能
  `2009` 在槽位 1 提供 `9%`，单块土地实际增加玩家经验 `22`，与
  `round(20 × 1.09)=22` 完全一致。旧预测只算基础值 20，已据此修正。
- 服务端全部叠加链仍没有公开源码；实现先按客户端花朵技能公式取整，再对可识别的
  全局经验加成向上取整，并继续用真实响应审计不能识别的额外加成。

### 3.2 居民订单

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.orderFlower.enter` | `N` | 进入/刷新居民订单状态 | 合并状态；审计响应 | `C` |
| `gs.orderFlower.finishOrder` | `D` | 普通居民订单直接结算玩家经验；还会推进当前主线任务 `400001` 的居民订单次数 | 按订单花朵、数量、技能 2、贵族加成预测并门禁 | `A` |
| `gs.orderFlower.finishSatinOrder` | `D` | 丝绸订单直接结算玩家经验；服务端不计培养技能经验 | 按花朵基础经验和数量预测，保留贵族分支，不计技能 2 | `A` |
| `gs.orderFlower.finishDecorateOrder` | `D` | 装饰订单直接结算玩家经验；服务端不计培养技能经验 | 按花朵基础经验和数量预测，保留贵族分支，不计技能 2 | `A` |

客户端居民订单经验链：

1. 对每种交付花读取 `c_flower.exp`。
2. 读取该花培养技能类型 2。
3. 按 `calOrderFlowerExp(baseExp, skillValue, nobleAdd)` 增加技能经验。
4. 按交付数量累加。
5. 乘贵族经验加成并按客户端顺序取整。

2026-07-30 普通居民订单受控样本：

- `gs.orderFlower.finishOrder({ boxId: 1 })`，原因
  `level-up-main-task-ready-non-video`。
- `23115 × 7`：`baseExp=130`、技能 2 值 0。
- `23071 × 3`：`baseExp=70`、技能 2 值 0。
- `nobleAdd=0`，预测 `1120`，权威实际 `1120`。
- 绝对经验 `11802828 → 11803948`，响应 `$usrTot.oi.bi[2]=1120`，无冲突或回退。
- 该受控单轮普通订单只提交 1 笔；当时账号长期设置保持关闭，未观看广告。
- 用户后续已授权长期开启普通居民订单并持续监控；当前仍按丝绸/建材每日上限门槛
  自然放行，不使用单次样本环境绕过长期策略。

完成居民订单还可能让主线任务 `400001`（完成 5 次居民订单，奖励经验 400）变为可
领取。该 400 不是订单接口的同次直接结算，而是在后续 `gs.taskMain.recv` 结算，必须
作为“间接任务推进”单独记录，不能重复计入订单预测值。

2026-07-30 历史实机校准首先发现：

- 丝绸 60 笔中 52 笔预测等于实际，8 笔预测高于实际。
- 装饰 62 笔中 58 笔预测等于实际，4 笔预测高于实际。
- 12 笔差异均为保守高估，没有实际超过预测上界、冲突或回退。
- 新增前 4 笔丝绸和 4 笔装饰样本均有逐花、技能 2 和贵族预测明细且精确一致，
  但技能 2 与贵族加成都为 0。
- 循环 13 丝绸 `exp-13-3` 首次取得非零技能明细：客户端显示链对
  `23126 × 1` 增加 19 点技能经验，预测 709；服务端实际 690，未包含该 19。
  随后完整明细复核已确认这不是个例。
- 本次复核 61 笔丝绸、59 笔装饰样本；120/120 的权威实际经验都等于
  `Σ(baseExp × count)`。
- 其中丝绸 12 笔、装饰 7 笔带非零技能预测；每笔
  `旧预测 - 实际 = Σ(skillExp × count)`，不存在其他差值。
- 预测器已拆分三类接口：普通订单继续应用技能 2，丝绸/装饰记录技能值但以
  `flowerSkillApplied=false`、`skillExp=0` 计算。
- 120 笔特殊订单样本的 `nobleAdd` 均为 0，贵族非零分支仍待真实校准；详见
  [`task-08a-resident-order-prediction-drift.md`](task-08a-resident-order-prediction-drift.md)。

### 3.3 顾客订单与花艺制作

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.orderCustomer.genOrder` | `N` | 生成顾客订单，不结算玩家经验 | 合并订单状态；审计响应 | `C` |
| `gs.orderCustomer.rejectOrder` | `N` | 拒绝订单，不结算玩家经验 | 合并订单状态；审计响应 | `C` |
| `gs.flowerArt.makeFlowerArt` | `N` | 制作花艺可能改变花艺自身进度或产物；当前 `createRwd` 无物品 2 | 不与玩家 `lvlExp` 混淆；审计响应 | `B` |
| `gs.orderCustomer.finishOrder` | `D` | 顾客订单完成时直接结算玩家经验 | 按花艺、数量、技能 2、贵族加成预测并门禁 | `A` |

顾客订单经验链：

1. 读取 `c_flowerArt.cPrice[2]` 作为花艺基础经验。
2. 遍历花艺组成花朵；每种花分别读取自己的 `c_flower.exp` 和培养技能类型 2。
3. 每种有技能的花分别调用
   `calOrderExp(flowerBaseExp, flowerSkillValue, nobleAdd)`，再累加技能经验。
4. 把技能经验总和加到花艺基础经验，乘订单数量。
5. 最终乘贵族经验加成并按客户端顺序取整。

```text
round(
  (flowerArt.cPrice[2] + Σ calOrderExp(componentFlower.exp, componentSkill, nobleAdd))
  × order.num
  × (1 + nobleAdd)
)
```

禁止把各材料花技能比例相加后作用到花艺基础经验；旧实现正是因此与客户端不一致。

当前花艺基础经验示例：`301612=328`、`302009=966`、`302920=361`。当前贵族配置
`$expAdd=2500`，即 25%。

### 3.4 宫廷订单

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.orderPalace.enter` | `N` | 进入并取得宫廷订单状态 | 合并状态；审计响应 | `C` |
| `gs.orderPalace.refreshOrder` | `N` | 刷新订单，不结算玩家经验 | 合并状态；审计响应 | `C` |
| `gs.orderPalace.finishOrder` | `D` | 完成宫廷订单直接结算玩家经验 | 按花朵经验、数量、技能 2、贵族和套装 10040 预测 | `A` |

宫廷订单先以 `calFlowerOrderExp(c_flower.exp, order.num, 0)` 计算基础总量，再按
客户端加法公式结算：

```text
round(baseTotalExp × (1 + nobleAdd + flowerSkillAdd + palaceSuitAdd))
```

套装 `10040` 当前配置为六件套、`attrExt=[[114,1]]`、
`specialValue=[5000]`，即完整套装每日首次宫廷订单增加 50%。完整状态读取
`fashionTot.fashionUnitMap` 各部件的 `cTime/unlocked`，今日次数读取
`fashionTot.fashionMap[10040].triggerRcd[114]`。任一关键状态无法解码时按未知预测
阻止，不能读取没有生产来源的合成字段。

### 3.5 组团订单

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.orderTeam.takeOrder` | `P` | 接单，创建含基础经验的待结算组团会话；当前不直接写 `lvlExp` | 只允许在已获整场放行决策或无历史冷启动授权下接单；接单后不可中断 | `B` |
| `gs.orderTeam.takeStoredOrder` | `P` | 从暂存订单开始组团会话，性质与 `takeOrder` 相同 | 与 `takeOrder` 相同；恢复活跃会话时必须继续完成 | `B` |
| `gs.orderTeam.submitOrder` | `P` | 提交任务后增加 `orderTeam.rwd[2]` 待领取经验；UI 展示累计奖励，当前不直接写 `lvlExp` | 属于已放行的原子会话，不能在每次提交前重新阻断 | `A` |
| `gs.orderTeam.refreshOrder` | `N` | 刷新可接订单，不增加待领取经验 | 合并状态；审计响应 | `C` |
| `gs.orderTeam.storeOrder` | `N` | 暂存尚未开始的订单，不增加待领取经验 | 合并状态；审计响应 | `C` |
| `gs.orderTeam.recvRwd` | `D` | 把基础奖励和累计 `rwd[2]` 最终写入玩家经验 | 原子会话必须完成最终结算；不能在完成页再次阻断 | `A` |

最终领奖公式按客户端 UI 为：

```text
round(
  round(
    (c_orderTeam.$orderRwdBase[2] + orderTeam.rwd[2])
    × (1 + nobleAdd)
  )
  × currentOrderMagnification / 100
)
```

组团订单不能只拦 `recvRwd`，也不能在接单后按普通经验动作逐次拦截，原因是：

- `takeOrder`/`takeStoredOrder` 已经开始一个带基础经验的延迟结算链。
- `submitOrder` 会继续增加待领取经验，经验值只有结合当次服务端返回的
  `orderTeam.rwd[2]` 才能最终确认。
- 当前客户端完成弹窗没有自动倒计时领奖，按钮才调用 `recvRwd`；关闭弹窗也不能证明
  服务端会永久保留待领取状态。
- 当前 `IOrderTeam` 状态未见“完成奖励保留截止时间”字段；配置 `$storeTime=1800`
  对应尚未开始订单的暂存时间，不能用于证明完成奖励保留时长。
- 现有真实日志中的约 53 秒“等待”发生在 `recvRwd` 请求已经发出之后，属于响应待定，
  不是“未请求领奖而延迟结算”的证据。
- 尚无跨重启、跨日且始终不调用 `recvRwd` 的真实样本，因此不能把“完成后长期不领”
  作为升级保护方案。

#### 组团原子门禁决策

组团订单是一个不可中途停止的绑定任务。经验保护只在居民订单板越过 49→50 或
99→100 之前决定是否允许进入整场组团；一旦进入，`takeOrder`、连续
`submitOrder` 和 `recvRwd` 必须作为同一原子会话完成。

决策规则：

| 当前账号历史 | 用户49/99保护 | 处理 |
| --- | --- | --- |
| 无完整组团历史 | 开启 | 保持在49/99，不触发组团 |
| 无完整组团历史 | 关闭 | 用户明确承担冷启动风险；首场忽略经验门槛，正常完整执行 |
| 已有完整组团历史 | 开启 | 保持在49/99，不触发组团 |
| 已有完整组团历史 | 关闭且经验空间充足 | 允许触发并完整执行 |
| 已有完整组团历史 | 关闭但经验空间不足或未知 | 动态强制49/99保护 |

账号一旦存在完整结算样本，动态经验门槛不可再被49/99开关绕过：

```text
teamOrderGuardExp = accountHistoricalMaxFinalExp × 2
reserveExp = ceil(requiredExp × 0.5%)

allowTrigger =
  remainingLevelExp
  > reserveExp + triggeringResidentOrderMaxExp + teamOrderGuardExp
```

只允许严格大于。相等、未知或小于都保护在49/99。

历史规则：

- 只使用当前账号完整组团的最终物品2结算经验，不使用中间 `rwd[2]`。
- 首场完整结算后立即建立账号历史；以后取
  `max(旧历史最高值, 本场最终经验)`。
- 历史必须持久化到账号目录，进程重启后继续生效。
- 未完整结算、失败或仍处于 `settlement-pending` 的会话不能建立成功样本。
- 冷启动绕过必须记录用户关闭49/99保护的明确风险授权。
- 活跃组团在进程重启后必须恢复执行，不得因当前经验门槛退出。

### 3.6 主线任务

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.taskMain.recv` | `C` | 根据待领取任务配置直接发奖；当前只有两项包含物品 2 | 读取具体任务 ID 的配置奖励；未知任务/配置时阻止 | `A` |

当前 `c_task_main` 共 701 行，仅以下奖励包含物品 2：

| 任务 ID | 类型 | 当前描述 | 玩家经验 |
| --- | --- | --- | ---: |
| `310001` | `3010` | 累计收 2 个水桶 | 200 |
| `400001` | `3006` | 完成 5 次居民订单 | 400 |

因此，普通/丝绸/装饰居民订单和水车领水可能让经验主线任务变为可领取，但经验只在
后续 `gs.taskMain.recv` 结算。平台必须分别记录“本次直接经验”和“任务可领取状态
变化”，不能把两者合成同一接口的经验。

### 3.7 循环便签

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.actCyclicNote.enter` | `N` | 进入/同步循环便签状态 | 合并状态；审计响应 | `C` |
| `gs.actCyclicNote.recvTaskRwd` | `C` | 按当前便签任务配置发奖；当前配置没有物品 2 | 当前预测为确定 0；配置漂移出现物品 2 时自动门禁 | `B` |

当前 `c_actCyclicNote.reward` 中物品 2 数量为 0，现阶段奖励为活动积分等非玩家经验。
接口仍归为 `C`，避免未来配置加经验后漏拦。

### 3.8 家族土地

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.fml.enter` | `N` | 进入/同步家族土地状态 | 合并状态；审计响应 | `C` |
| `gs.fmlLand.harvest` | `N` | 当前家族土地配置没有个人土地的 `harvestExp`；已有样本未见玩家经验变化 | 不做直接经验预测；继续审计响应 | `B` |
| `gs.fmlLand.harvestAll` | `N` | 同上，批量收获 | 同上 | `B` |

家族土地不能因名称包含“收获”就套用个人土地公式。当前 `c_fmlLandLvl` 只见库存、
时间和等级消耗等字段，未见个人土地的 `harvestExp`；已有四次连续收获日志中玩家经验
未变化。服务端响应审计仍保留。

### 3.9 花架

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.flowerRack.sell` | `N` | 上架/出售花艺，不直接增加玩家经验 | 合并状态；审计响应 | `C` |
| `gs.flowerRack.recvSellMoney` | `N` | 领取售卖货币，不直接增加玩家经验 | 合并状态；审计响应 | `C` |
| `gs.flowerRack.recvOneKey` | `N` | 一键领取售卖货币，不直接增加玩家经验 | 合并状态；审计响应 | `C` |

### 3.10 珍珠

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.pearl.recvDailyFree` | `N` | 领取每日免费珍珠，不直接增加玩家经验 | 合并状态；审计响应 | `C` |
| `gs.pearl.getRecommendList` | `N` | 查询推荐列表 | 合并状态；审计响应 | `C` |
| `gs.pearl.getHireStateByUids` | `N` | 查询雇佣状态 | 合并状态；审计响应 | `C` |
| `gs.pearl.refresh` | `N` | 刷新珍珠状态 | 合并状态；审计响应 | `C` |
| `gs.pearlPlace.hire` | `N` | 雇佣珍珠位，不直接增加玩家经验 | 合并状态；审计响应 | `C` |
| `gs.pearlPlace.recv` | `N` | 领取单个珍珠位产物，不直接增加玩家经验 | 合并状态；审计响应 | `C` |
| `gs.pearlPlace.recvOneKey` | `N` | 一键领取珍珠位产物，不直接增加玩家经验 | 合并状态；审计响应 | `C` |
| `gs.pearl.draw` | `U` | 当前平台未调用；`c_pearlDraw` 的 55、56 项分别可奖励玩家经验 10000、5000 | 默认阻止；未来接入时按抽取奖励配置预测 | `A` |

### 3.11 培育商店

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.shopCultivate.enter` | `N` | 进入商店 | 合并状态；审计响应 | `C` |
| `gs.shopCultivate.refresh` | `N` | 刷新商品 | 合并状态；审计响应 | `C` |
| `gs.shopCultivate.buy` | `N` | 购买培养物资，不直接增加玩家经验 | 合并状态；审计响应 | `C` |
| `gs.shopCultivate.buyOneKey` | `N` | 一键购买培养物资，不直接增加玩家经验 | 合并状态；审计响应 | `C` |

### 3.12 水车与免费水

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.waterwheel.enter` | `N` | 进入/同步水车状态 | 合并状态；审计响应 | `C` |
| `gs.waterwheel.recv` | `N` | 领取水滴/水桶，当前不直接增加 `lvlExp`；可能推进主线任务 `310001` | 不做直接经验预测；记录任务进度变化；审计响应 | `B` |
| `gs.freeWater.recv` | `N` | 领取免费水，当前不直接增加玩家经验 | 合并状态；审计响应 | `C` |

水车领取可能使任务 `310001`（累计收 2 个水桶，经验 200）变为可领取；经验仍在
后续 `gs.taskMain.recv` 结算。

### 3.13 系统同步与保活

| 接口 | 分类 | 当前结算/影响 | 请求前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.index.login` | `N` | 登录并取得初始权威状态，不是自动收益结算动作 | 建立 `syncRef.current`；不套收益门禁 | `C` |
| `gs.usr.lazySync` | `N` | 拉取增量状态，可能反映其他动作已结算的经验 | 必须合并为权威状态；不把同步增量误记为本接口奖励 | `B` |
| `gs.usr.heartTick` | `N` | 保活/心跳 | 合并可能携带的状态；审计响应 | `C` |

### 3.14 当前未接入的任务经验入口

| 接口 | 分类 | 当前配置事实 | 当前策略 | 证据 |
| --- | --- | --- | --- | --- |
| `gs.taskDly.recv` | `U` | `c_task_dly` 有 11 项玩家经验奖励，经验为 10～1600 | 平台当前不调用；未来按具体任务 ID 配置预测 | `A` |
| `gs.taskSys.recv` | `U` | `c_task_sys` 174 行中除全局行外的 173 行均含玩家经验，经验为 1～147 | 平台当前不调用；未来按具体任务 ID 配置预测 | `A` |
| `gs.taskSys.recvOneKey` | `U` | 可一次领取多项系统任务经验 | 平台当前不调用；未来必须汇总所有待领奖励后门禁 | `A` |

每日任务的 11 项经验奖励包括：剧情星星 10、居民订单 120、浇水 48、花架出售 50、
顾客订单 288、材料商店 240、宫廷特供 1600、珍珠雇佣 500、好友摘花 80、视频 450、
动物互动 800。相关业务动作只推进任务；玩家经验在显式 `recv` 时结算。

## 4. 平台接口分类复查与失败关闭修正（2026-07-29）

实施前 `inspect-garden-dryrun.mjs` 的固定集合不能作为最终经验矩阵，问题如下。

### 4.1 正确覆盖

- `gs.usrLand.harvest`
- `gs.usrLand.harvestOneKey`
- `gs.orderFlower.finishOrder`
- `gs.orderCustomer.finishOrder`
- `gs.orderPalace.finishOrder`
- `gs.taskMain.recv`
- `gs.actCyclicNote.recvTaskRwd`
- `gs.orderTeam.recvRwd`

### 4.2 明确漏项

- `gs.orderFlower.finishSatinOrder`
- `gs.orderFlower.finishDecorateOrder`

这两个接口在当前客户端 UI 业务逻辑中都会结算居民订单经验，必须补入 `D`。

### 4.3 时序误分类

- `gs.orderTeam.submitOrder` 不是 `N`，也不是本次直接写 `lvlExp` 的 `D`，而是增加
  待领取经验的 `P`。
- 固定集合还漏掉延迟链起点 `gs.orderTeam.takeOrder` 和
  `gs.orderTeam.takeStoredOrder`。

### 4.4 当前被过度当作“直接经验”的接口

- `gs.usrLand.speedUp`
- `gs.usrLand.speedUpBatch`
- `gs.usrLand.speedUpFree`
- `gs.usrLand.speedUpOneKey`
- `gs.usrLand.plant`
- `gs.usrLand.plantBatch`
- `gs.usrLand.plantOneKey`
- `gs.usrLand.water`
- `gs.usrLand.waterBatch`
- `gs.usrLand.waterOneKey`
- `gs.fmlLand.harvest`
- `gs.fmlLand.harvestAll`
- `gs.flowerRack.sell`
- `gs.flowerRack.recvSellMoney`
- `gs.flowerRack.recvOneKey`
- `gs.flowerArt.makeFlowerArt`
- `gs.pearl.recvDailyFree`
- `gs.pearlPlace.recv`
- `gs.pearlPlace.recvOneKey`
- `gs.pearlPlace.hire`
- `gs.shopCultivate.buy`
- `gs.shopCultivate.buyOneKey`
- `gs.waterwheel.recv`
- `gs.freeWater.recv`
- `gs.orderCustomer.genOrder`
- `gs.orderCustomer.rejectOrder`

这些接口当前应归 `N` 或“间接任务推进”，而不是套用逐动作0.5%经验预测。移出直接
经验集合后仍必须保留统一响应合并和意外物品 2 审计。

### 4.5 当前落地状态

- 固定接口集合已由 `experience-settlement.mjs` 的 `D/P/C/N` 分类替换。
- 2026-07-29 复查发现旧分类器会把所有未登记接口默认返回 `N`；现已增加 `U`，
  只有明确列入 `NO_DIRECT_EXPERIENCE_IFACES` 的当前接口才返回 `N`。
- 当前平台生产代码出现的 51 个 `gs.*` 接口已全部具有明确分类；新接口不会继承
  0 经验结论，而是在底层请求前失败关闭。
- 丝绸、装饰订单已补入 `D`；组团接单、暂存接单和提交已归入同一 `P` 原子链。
- 上述过度拦截接口已归 `N`，成功响应仍统一合并并审计意外物品2。
- `reserveExp = ceil(requiredExp × 0.5%)` 是实际保护门槛；动作后的保守经验上界到达
  或越过99.5%经验线即跳过当前有经验动作。
- 已知预测上界为0的动作不可能推进升级，在保护线上也正常执行。
- 预测边界或预测未知不终止整轮，无经验模块继续；非预期真实经验仍停止后续收益动作。
- 组团只在49/99越线前执行冷启动或“0.5%预留 + 触发订单上界 + 历史最高值×2”
  决策；活跃组团不中途停止。
- 无历史冷启动通过 `teamOrderReservationId` 只放行准确的越线居民订单请求，不开放全局
  经验门禁。

## 5. 平台自动化步骤与经验影响

| 当前循环步骤 | 主要接口 | 直接经验 | 延迟/间接影响 | 优化后的拦截点 |
| --- | --- | --- | --- | --- |
| `speedUpFree` | 土地免费加速 | 无 | 使土地更早可收获 | 收获前 |
| `harvestMature` | 个人土地收获 | 有 | 可能推进活动计数 | 每块收获前 |
| `specialOrderSubmit` | 丝绸/装饰订单 | 有 | 推进居民订单主线次数 | 每笔订单完成前 |
| `ordinaryResidentOrderSubmit` | 普通居民订单 | 有 | 推进居民订单主线次数 | 每笔订单完成前 |
| `palaceOrderSubmit` | 宫廷订单 | 有 | 当前无经验主线级联 | 每笔完成前 |
| `customerOrderSubmit` | 顾客订单、花艺制作 | 完成订单有；制作无 | 当前无经验主线级联 | `finishOrder` 前 |
| `fmlLandHandle` | 家族土地收获 | 当前无 | 未发现当前经验任务级联 | 响应审计 |
| `flowerRackHandle` | 花架出售/收款 | 当前无 | 未发现当前经验任务级联 | 响应审计 |
| `pearlHandle` | 珍珠领取/雇佣 | 当前无 | 未发现当前经验任务级联 | 响应审计 |
| `materialShopHandle` | 培育商店购买 | 当前无 | 未发现当前经验任务级联 | 响应审计 |
| `waterwheelHandle` | 水车领取 | 当前无 | 可能使经验主线 `310001` 可领取 | 水车响应后更新任务状态；主线领奖前 |
| `freeWaterHandle` | 免费水领取 | 当前无 | 当前未确认经验任务级联 | 响应审计 |
| `plantLandGroup` | 种植 | 当前无 | 可能推进非经验任务/活动计数 | 响应审计 |
| `waterSeededAfterPlantGroup` | 浇水 | 当前无 | 可能推进非经验任务/活动计数 | 响应审计 |
| `mainTaskSubmit` | 主线领奖 | 条件性有 | 当前经验任务为 200/400 | 每个任务领奖前 |
| `cyclicNoteHandle` | 循环便签 | 当前配置无 | 未来配置可能增加经验 | 每个奖励配置解析后 |
| 组团订单处理 | 接单、提交、领奖 | 最终领奖有 | 接单/提交形成待领取经验 | 49/99越线前做整场决策；进入后原子完成 |

## 6. 后续实现必须保留的审计字段

每次动作至少记录以下非敏感字段：

```js
{
  iface,
  settlementKind,       // direct | pending | conditional | none | unknown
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
  actualExpDelta,
  blocked,
  reason,
}
```

规则：

- `actualExpDelta` 必须来自服务端响应合并前后的权威差值，不能只依赖 UI 奖励数组。
- `pendingExpAfter` 用于组团等延迟链，不能和 `actualExpDelta` 混为一谈。
- `accountHistoricalMaxTeamExp` 只在完整结算后更新；首场冷启动必须明确记录
  `teamOrderColdStartBypass=true`。
- 活跃组团的 `teamOrderReservationId` 从触发居民订单一直保持到最终结算，不能在
  中间提交时重新执行会中断任务的经验门禁。
- 任务进度只记录相关任务 ID，不提前把未来领奖经验计作本接口实际增量。
- 响应不得记录 Token、Cookie、完整账号凭据或完整原始报文。

## 7. 尚待真实校准的边界

以下事项仍不能仅凭客户端源码宣布“已精确确认”：

1. 个人土地 `harvestExp` 到服务端最终经验的全部全局加成链。
2. 冷启动首场没有账号历史上界；用户关闭49/99保护即表示明确接受该首场风险。
3. 组团完成奖励在不调用 `recvRwd` 时跨重启、跨日的服务端保留与补发规则。
4. 当前列为 `N` 的接口在未来活动配置、灰度服务端或特殊账号状态下是否返回物品 2。
5. 外部客户端同时操作同一账号造成的经验或任务状态变化。

因此后续优化必须同时采用普通动作请求前预测、组团49/99原子决策、所有响应权威
合并和意外经验立即停止后续收益动作；预测门禁只跳过对应有经验动作，不能让它终止
整轮，也不能把本矩阵中 `N` 的当前结论实现成永久忽略响应。
