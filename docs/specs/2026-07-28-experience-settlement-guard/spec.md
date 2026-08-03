# 玩家经验结算与升级前精细门禁规格

## 1. 状态

- 规格版本：v4
- 规格状态：动作级门禁与组团原子门禁已实现，等待真实账号校准
- 目标平台：`xjskp-sync-multi-next`
- 游戏客户端事实基线：当前包 `390.0.28` 的
  `work/game-pkg-latest/tar/game.js`
- 静态配置事实基线：运行时当前选择 `work/g-data.4fd7c.text`
- 辅助可读源码：`380.0.25` 格式化产物，仅用于与当前压缩源码交叉核对
- 当前阶段：生产逻辑和离线测试已完成；真实接口未调用

## 2. 目标

平台必须在玩家升级前跳过所有会直接增加玩家等级经验 `lvlExp` 的自动动作，
旧的固定“剩余2000经验”阈值不能适配不同等级的升级需求。
被门禁的有经验动作不得终止整轮自动化；已确认无直接经验的动作继续执行。

门禁必须同时解决：

1. 准确区分直接结算、延迟累积、配置条件结算、已核验无直接经验和未知接口。
2. 在请求前计算下一动作的直接经验或待领取经验上界。
3. 在每次请求后立即吸收服务端响应中的经验变化。
4. 同一账号的经验动作严格串行，后一动作不得读取前一动作之前的旧经验。
5. 配置或预测未知时跳过当前有经验动作；已确认无经验动作继续。
6. 响应出现未预期真实经验时停止后续收益动作，不盲目继续。
7. 未登记接口默认按未知处理并在请求发出前阻止；只有逐项对照当前客户端和配置后
   才能加入无直接经验白名单。

## 3. 事实基线

### 3.1 玩家经验协议

- 物品 ID `2` 映射到玩家字段 `lvlExp`。
- 服务端可能通过以下路径返回经验：
  - `$usrTot.data.lvlExp`
  - `$usrTot.data.bag[2]`
  - `$usrTot.itemAddChg.itemMap[2]`
  - `$usrTot.itemAddChg.itemAddRcdList[*].itemMap[2]`
  - `$usrTot.oi.bd[2]`
  - `$usrTot.oi.bi[2]`
  - `$usrTot.oi.bo[2]`
- `garden-state.mjs` 的 `mergeGameSync` 和 `mergeExperienceSync` 已覆盖这些形状，
  新门禁复用它们，不另写第二套增量算法。

### 3.2 当前直接经验结算接口

| 模块 | 接口 | 结算性质 |
| --- | --- | --- |
| 个人土地 | `gs.usrLand.harvest` | 直接经验 |
| 个人土地 | `gs.usrLand.harvestOneKey` | 直接经验 |
| 普通居民订单 | `gs.orderFlower.finishOrder` | 直接经验 |
| 丝绸订单 | `gs.orderFlower.finishSatinOrder` | 直接经验 |
| 装饰订单 | `gs.orderFlower.finishDecorateOrder` | 直接经验 |
| 顾客订单 | `gs.orderCustomer.finishOrder` | 直接经验 |
| 宫廷订单 | `gs.orderPalace.finishOrder` | 直接经验 |
| 团队订单 | `gs.orderTeam.recvRwd` | 直接经验 |
| 主线任务 | `gs.taskMain.recv` | 配置条件性直接经验 |
| 循环便签 | `gs.actCyclicNote.recvTaskRwd` | 配置条件性；当前配置为 0 |

完整逐接口矩阵、平台循环步骤映射和固定白名单审计见
[`experience-matrix.md`](experience-matrix.md)。

### 3.3 延迟经验结算接口

| 模块 | 接口 | 结算性质 |
| --- | --- | --- |
| 团队订单 | `gs.orderTeam.takeOrder` | 创建含基础奖励的待结算会话 |
| 团队订单 | `gs.orderTeam.takeStoredOrder` | 从暂存订单创建待结算会话 |
| 团队订单 | `gs.orderTeam.submitOrder` | 增加 `orderTeam.rwd[2]` 待领取经验 |

这些接口当前不直接写 `lvlExp`，但不能归入“无经验”。组团属于不可中断的原子任务：
平台只在49/99越线前决定是否允许整场执行；进入后不再逐次阻断提交或最终领奖。

### 3.4 当前不直接增加玩家等级经验的接口

以下接口从“固定经验接口白名单”移除，但所有响应仍接受通用物品 2 审计：

- 顾客订单生成、拒绝。
- 个人土地种植、浇水、加速。
- 家族土地收获。
- 花架售卖、收款。
- 制作花艺。花艺自身进度不能与玩家 `lvlExp` 混淆。
- 珍珠领取、珍珠位操作。
- 培育商店购买。
- 水车、免费水领取。

若上述任一接口的真实响应出现玩家经验物品 2，平台必须记录
`experienceUnexpectedSettlement`，立即合并真实经验并停止后续收益动作。

当前未接入自动化的 `gs.taskDly.recv`、`gs.taskSys.recv`、
`gs.taskSys.recvOneKey` 和 `gs.pearl.draw` 不能归入无经验白名单；当前配置已确认它们
存在玩家经验奖励，未来接入前必须增加配置预测器。

## 4. 已选方案

采用“配置驱动预测器 + 所有响应权威合并 + 经验动作互斥锁”。

### 4.1 未采用方案

1. **继续扩大固定阈值**：实现简单，但奖励可能高于阈值，且不能解决旧快照问题。
2. **只看响应后经验**：能记账但不能阻止已经发生的升级，只能作为审计层。
3. **只维护接口白名单**：不能处理同一接口因订单、花朵、数量、贵族和培养技能而
   产生的不同经验值。

### 4.2 模块边界

新增 `work/experience-settlement.mjs`，负责：

- 静态配置解码。
- 直接、延迟、条件和无直接经验接口分类。
- 玩家当前经验与升级所需经验归一化。
- 土地、订单、团队奖励、任务的下一动作经验上界估算。
- 门禁决策。
- 从服务端响应提取可审计的实际经验变化。

`inspect-garden-dryrun.mjs` 只负责：

- 为所有请求捕获并合并响应。
- 在直接、延迟和条件经验接口前刷新权威同步。
- 调用预测器。
- 串行化经验动作。
- 阻止动作、记录状态并停止循环。

## 5. 权威同步模型

`syncRef.current` 是经验门禁在本轮循环中的唯一权威快照。

所有 `ws.request`，无论是否为经验接口，都必须遵循：

1. 发出请求。
2. `washResponse`。
3. 响应成功时以 `mergeGameSync(syncRef.current, response.value)` 合并。
4. 若接口不是预期经验接口但响应实际增加物品 2，记录异常并停止后续收益动作。
5. 将原始响应原样返回给现有业务处理器，保持兼容。

不得只在下一次 `lazySync` 时更新经验。服务端已在动作直接响应中交付的增量，
不能假设 `lazySync` 会再次发送。

## 6. 经验动作决策

### 6.1 通用条件

预测结果：

```js
{
  known: true,
  minExp: 451,
  maxExp: 451,
  source: "customer-order-config",
  details: {}
}
```

放行条件：

```text
known
&& currentExp + maxExp < requiredExp
```

以下任一条件成立都阻止：

- 当前经验或升级需求未知。
- 下一动作经验上界未知。
- `currentExp + maxExp >= requiredExp - ceil(requiredExp × 0.5%)`。
- 客户端版本或配置解码契约不兼容。
- 前一请求出现未预期经验结算。

实际保护线固定为99.5%经验进度：

```text
reserveExp = ceil(requiredExp × 0.5%)
protectionLimitExp = requiredExp - reserveExp
```

不提供用户配置；动作后的保守经验上界到达或越过保护线都阻止。

### 6.2 个人土地收获

- 从 `usrLandTot.usrLand.landMap[landId]` 取得 `flowerId`。
- 从 `cultivateTot.cultivateMap[flowerId]` 取得花朵等级和培养数据。
- 使用 `c_flowerLvl` 精确行，缺失字段按客户端 `getFlowerLvlCfg` 规则回退到
  花朵基础覆盖和 `c_flowerLvlCfg`。
- 使用 `harvestExp` 作为配置基础值。
- 从该花 `cultivateTot.cultivateMap[flowerId].advanceSlotMap` 读取培养技能，
  按 `c_flowerAdvanceSkill` 合并 `skillType=2` 的“鲜花经验收益增加”；先使用
  客户端公式 `round(harvestExp × (1 + flowerSkillExpAdd))`。
- 当前客户端没有公开完整服务端叠加链；在花朵技能取整值上继续乘当前可识别的
  全局经验加成并向上取整，作为请求前保守上界。
- 每块土地单独门禁、单独请求、单独合并；禁止先检查一次再收获整批。
- 响应实际经验大于预测上界时，立即停止，记录校准证据；后续版本提高该花朵/
  等级组合的会话内上界。
- `harvestOneKey` 若无法在请求前展开每块土地，升级前保护模式下禁止使用，
  回退逐块 `harvest`。

### 6.3 居民订单

普通居民订单按当前客户端链计算：

1. 对所选每种花读取 `c_flower.exp`。
2. 读取该花培养技能类型 2。
3. 按客户端 `calOrderFlowerExp(baseExp, skillValue, nobleAdd)` 增加技能经验。
4. 按数量累计。
5. 最终乘 `(1 + nobleAdd)` 并四舍五入。

丝绸和装饰订单仍然直接结算玩家经验、不能从门禁中漏掉，但其服务端校准公式与
普通订单不同：

1. 对所选每种花读取 `c_flower.exp` 并按数量累计。
2. 不计入该花培养技能类型 2 的经验加成。
3. 保留现有贵族加成分支并最终四舍五入；该分支尚无非零贵族实机样本。
4. 审计明细保留实际 `skillValue`，同时以 `flowerSkillApplied=false` 和
   `skillExp=0` 明确记录特殊订单没有应用培养技能。

该分支来自官方 `390.0.28` 服务端真实结算校准，不等同于客户端界面仍然共用的显示
公式。

### 6.4 顾客订单

1. 从订单 `artId` 读取 `c_flowerArt.cPrice` 的物品 2 基础值。
2. 遍历花艺组成花朵；每种花分别读取自己的 `c_flower.exp` 和培养技能类型 2。
3. 对每种有技能的花分别调用
   `calOrderExp(flowerBaseExp, flowerSkillValue, nobleAdd)`，再累加技能经验。
4. 将技能经验总和加到花艺基础经验，乘订单数量。
5. 最终乘 `(1 + nobleAdd)` 并四舍五入。

禁止把各花技能比例先相加后作用到花艺 `cPrice[2]`；该算法与客户端不等价。

### 6.5 宫廷订单

先按 `calFlowerOrderExp(c_flower.exp, order.num, 0)` 得到基础经验总量，再使用客户端
加法公式：

```text
round(baseTotalExp × (1 + nobleAdd + flowerSkillAdd + suitAdd))
```

加成包括：

- 花朵培养技能类型 2。
- 贵族经验加成。
- 时装套装 `10040` 当前可用的经验特殊加成。平台从
  `fashionTot.fashionUnitMap` 判断六件套是否完整，从
  `fashionTot.fashionMap[10040].triggerRcd[114]` 判断今日次数；当前配置每日首次为
  `5000/10000 = 50%`。

任一特殊状态无法解码时，宫廷订单预测标记为未知并阻止，不猜测经验上界。

### 6.6 团队订单

`recvRwd` 预测：

```text
round(
  round((c_orderTeam.$orderRwdBase[2] + orderTeam.rwd[2])
    × (1 + nobleAdd))
  × currentOrderMagnification / 100
)
```

组团订单是“先累积、后结算”的链：

1. `takeOrder`/`takeStoredOrder` 创建含基础经验的待结算会话。
2. 每次 `submitOrder` 增加 `orderTeam.rwd[2]`。
3. `recvRwd` 才把最终奖励写入 `lvlExp`。

组团门禁采用“账号历史最高完整组团经验 × 2 + 动态49/99保护”：

```text
teamOrderGuardExp = accountHistoricalMaxFinalExp × 2
reserveExp = ceil(requiredExp × 0.5%)

allowTrigger =
  remainingLevelExp
  > reserveExp + triggeringResidentOrderMaxExp + teamOrderGuardExp
```

- 用户开启49/99保护时，无论是否有历史都不越线。
- 当前账号没有完整历史且用户关闭49/99保护时，首场作为用户明确授权的冷启动，
  忽略经验门槛并完整执行。
- 首场完整结算后，立即保存账号历史最高最终经验。
- 当前账号已有历史后，即使用户仍关闭49/99保护，历史最高值×2的动态门槛也强制
  生效，不能被该开关绕过。
- 经验空间不足、相等或状态未知时，动态强制开启49/99保护。
- 冷启动和正常放行都只在进入组团前决策一次；进入后必须完成接单、连续提交和领奖。
- 进程重启发现活跃组团时直接恢复，不执行会中断活跃会话的经验门禁。

历史最高值只接收当前账号完整结算后的最终物品2经验。失败、未完成或
`settlement-pending` 不建立成功样本；新样本高于旧值时只向上更新。

当前客户端没有完成弹窗自动倒计时领奖，但也没有足够证据证明未调用 `recvRwd` 的
完成奖励可以跨重启、跨日无限保留。配置 `$storeTime=1800` 只适用于尚未开始订单的
暂存，不能用作完成奖励保留依据。升级保护不得依赖“完成后一直不领奖”。

### 6.7 主线任务和循环便签

- 根据当前待领取任务 ID 读取配置奖励数组。
- 找到物品 2 后累加为确定经验。
- 当前任务不存在、奖励配置缺失或任务 ID 无法识别时阻止。
- 当前循环便签配置奖励没有物品 2，预测为确定的 0；配置以后出现物品 2 时自动
  进入门禁，不需要新增硬编码接口。

## 7. 并发与错误处理

- 同一账号只允许一个普通经验动作或一个组团原子会话进入经验临界区。
- 组团原子会话开始后暂停该账号的其他经验收益动作，直至最终结算完成。
- 锁必须在请求成功、业务错误、解码错误、超时和抛异常时释放。
- 非经验请求不等待经验锁，但其成功响应必须合并进 `syncRef.current`。
- 门禁刷新失败、预测未知或实际经验超上界时 fail-closed。
- 状态文档记录接口、预测上下界、实际增量、预测来源和阻止原因。
- 日志禁止包含 Token、Cookie、完整账号凭据或完整原始响应。

## 8. 兼容边界

- 只修改 `xjskp-sync-multi-next` 和本规格目录。
- 不修改真实游戏客户端文件。
- 不修改 `xjskp-sync-multi`。
- 不升级依赖。
- 保持现有自动化退出码 `43` 和控制台停止语义。
- 保持现有 `ws.request` 调用者获得原始响应，不改变业务接口形状。
- 现有 `mergeGameSync` 去重规则必须继续通过。

## 9. 上线策略

1. 纯单元测试和模拟 WebSocket 测试全部通过。
2. 首次真实运行只启用逐块土地收获，不启用 `harvestOneKey`。
3. 组团冷启动只在当前账号无历史且用户明确关闭49/99保护时允许；日志必须标记风险
   授权。
4. 记录预测值与实际物品 2 增量，不记录敏感报文。
5. 普通动作实际值超过预测上界时立即停止；已经开始的组团仍完整结算，之后再停止
   其他收益动作并提高账号历史最高值。
6. 至少覆盖个人土地、普通订单、顾客订单、宫廷订单和一场完整组团结算真实样本后，
   才将对应预测器或历史门槛标记为 `realValidated`。
