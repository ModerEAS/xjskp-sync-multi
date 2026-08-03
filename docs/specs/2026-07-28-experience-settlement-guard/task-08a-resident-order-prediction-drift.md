# Task 8A：居民订单经验预测保守高估漂移

## 1. 任务状态

- 任务等级：Level 2
- 状态：已用 120 笔完整明细确认特殊订单服务端不计培养技能经验；离线修复完成
- 发现日期：2026-07-30
- 所属任务：Task 8 剩余经验模块真实响应校准
- 目标平台：`xjskp-sync-multi-next`
- 当前官方客户端：`390.0.28`
- `game.js` SHA-256：
  `94913887F41D0D96975DB156723F1795C75C3D7FB53FF097D67FEC6629A80D8E`
- 当前静态配置：`work/g-data.4fd7c.text`

本文冻结已经取得的源码和真实响应证据。公式修改必须区分普通与特殊订单，不得把
特殊订单结论外推到普通订单或尚未真实覆盖的贵族非零分支。

## 2. 官方客户端事实

官方 `390.0.28` 的居民订单界面和控制器确认：

1. 普通订单调用 `gs.orderFlower.finishOrder({ boxId })`。
2. 丝绸订单调用 `gs.orderFlower.finishSatinOrder({})`。
3. 装饰订单调用 `gs.orderFlower.finishDecorateOrder({})`。
4. 三类订单显示经验时都逐花读取 `c_flower.exp`。
5. 逐花读取 `getFlowerAdvanceSkillExt(flowerId)[2]`。
6. 技能经验使用
   `calOrderFlowerExp(baseExp, skillValue, nobleAdd)`。
7. 按花朵数量累加后，最终使用
   `Math.round(subtotal * (1 + nobleAdd))`。
8. `nobleAdd` 来自 `UT.expAddByNoble()`；只有贵族卡 `type=1` 有效时才读取
   `c_monthCard.$expAdd / 10000`。

当前 `estimateResidentOrder()` 的运算顺序与上述客户端链一致，因此不能仅凭源码结构
直接修改公式。

## 3. 2026-07-30 真实证据

以下样本均来自官方 `390.0.28` 同日生产日志，响应全部提供
`$usrTot.data.lvlExp` 和 `$usrTot.oi.bi[2]`：

| 接口 | 有效真实样本 | 预测等于实际 | 预测高于实际 | 实际经验范围 | 最大高估 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `gs.orderFlower.finishSatinOrder` | 60 | 52 | 8 | 150～1250 | 135 |
| `gs.orderFlower.finishDecorateOrder` | 62 | 58 | 4 | 150～1140 | 270 |
| `gs.orderFlower.finishOrder` | 1 | 1 | 0 | 1120 | 0 |

差异样本共同特征：

- 全部是预测值高于实际值，没有实际值超过预测上界。
- 全部同等级结算并提供权威绝对经验。
- 没有 `experienceSnapshotRegression`。
- 没有 `experienceUnexpectedSettlement`。
- 没有经验候选冲突。

示例：

| 日志 | 请求 | 接口 | 预测 | 实际 |
| --- | --- | --- | ---: | ---: |
| `auto-plant-20260730-001902.log` | `exp-5-3` | 丝绸 | 374 | 355 |
| `auto-plant-20260730-081014.log` | `exp-7-5` | 装饰 | 1140 | 870 |
| `auto-plant-20260730-114907.log` | `exp-3-3` | 丝绸 | 611 | 595 |
| `auto-plant-20260730-114907.log` | `exp-9-5` | 装饰 | 572 | 546 |
| `auto-plant-20260730-125846.log` | `exp-1-68` | 普通 | 1120 | 1120 |
| `auto-plant-20260730-131727.log` | `exp-13-3` | 丝绸 | 709 | 690 |

## 4. 已确认的证据缺口

旧 `experienceSettlementAudit` 只记录：

- `predictionSource`
- `predictedMinExp`
- `predictedMaxExp`

它没有记录 `estimate.details`，因此无法从旧日志可靠还原：

- 订单花朵 ID 和数量。
- 每种花的 `baseExp`。
- 每种花的技能类型 2 值和技能经验。
- 当次贵族加成。

旧 `orderStatusParsed` 的材料摘要也只保留 `have/need`，不能反推出花朵 ID。禁止使用
库存数量、差值或当前新订单状态猜测旧订单组成。

## 5. 已完成的最小审计修复

`buildExperienceSettlementAudit()` 已新增：

```js
predictionDetails: estimate?.details ?? null
```

该字段只记录预测器已经生成的脱敏配置和账号状态摘要，不记录 Token、Cookie、完整
响应或登录凭据。

已通过红灯测试确认旧实现缺失该字段，并通过绿灯测试确认新日志会携带预测明细。
新生产日志
`auto-plant-20260730-121437.log` 的顾客订单 `exp-1-5` 已证明当前代码实际加载，
但当时丝绸和装饰订单均为视频订单，不能通过观看广告强行取得居民订单新样本。

后续持续运行日志 `auto-plant-20260730-131727.log` 截至循环 8 已自然取得：

- 丝绸 4 笔：`252/252`、`1140/1140`、`372/372`、`558/558`。
- 装饰 4 笔：`360/360`、`594/594`、`525/525`、`600/600`。
- 8 笔均有完整 `predictionDetails`、权威绝对经验和响应物品 2 增量，冲突、回退、
  重复累计和实际超界均为 0。
- 8 笔逐花 `skillValue` 均为 0，`nobleAdd=0`，所以尚未覆盖历史漂移最可能涉及的
  非零技能或贵族分支；不能用这些精确样本把历史 11 笔高估判定为已修复。

随后循环 13 的 `exp-13-3` 首次取得带完整明细的非零技能差异：

| 字段 | 真实证据 |
| --- | --- |
| 接口 | `gs.orderFlower.finishSatinOrder` |
| 花朵 1 | `23126 × 1`，`baseExp=185` |
| 花朵 1 技能 | 槽位 1、技能 `2010`、`skillType=2`、`valueType=2`、`value1=1000`，`skillValue=0.1` |
| 花朵 1 客户端技能经验 | `round(185 × 0.1)=19` |
| 花朵 2 | `23038 × 5`，`baseExp=101`，技能 2 为 0 |
| 贵族加成 | 0 |
| 客户端显示/当前预测 | `185 + 19 + 101 × 5 = 709` |
| 服务端实际 | `690` |
| 权威绝对经验 | `11814798 → 11815488` |
| 响应增量 | `$usrTot.oi.bi[2]=690` |
| 结算状态 | `authoritative-absolute`，无冲突、回退或重复累计 |

当前官方 `390.0.28` 源码中，居民订单界面 `checkFlower()` 先通过
`_getSelectInfo()` 选择普通、丝绸或装饰订单，再对三类订单统一读取
`getFlowerAdvanceSkillExt(flowerId)[2]` 和调用 `calOrderFlowerExp()`。这证明 709
不是本项目凭空猜出的公式，而是当前官方客户端的显示链。

本样本同时证明服务端 `finishSatinOrder` 的真实结算没有采用这 19 点客户端显示加成。
随后对当天所有带完整 `predictionDetails` 的特殊订单复核得到：

| 接口 | 完整样本 | 预测等于实际 | 旧预测高于实际 | 实际等于基础经验 | 差值等于技能经验 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `finishSatinOrder` | 61 | 49 | 12 | 61/61 | 61/61 |
| `finishDecorateOrder` | 59 | 52 | 7 | 59/59 | 59/59 |

120 笔样本的 `nobleAdd` 均为 0。现有证据足以确认两个特殊订单的服务端结算不计
培养技能经验，但不能确认非零贵族分支，也不能修改普通居民订单技能公式。

用户同意后已按 TDD 完成最小修复：

1. 红灯测试复现带培养技能的特殊订单旧预测 `52`、服务端规则期望 `50`。
2. `estimateResidentOrder()` 仅对 `finishOrder` 应用 `calOrderFlowerExp()`。
3. 丝绸/装饰仍记录真实 `skillValue`，但返回
   `flowerSkillApplied=false`、`skillExp=0`。
4. 真实回归输入分别锁定丝绸 `685`、装饰 `648`。
5. 当前实例未重启，也没有为修复调用真实游戏接口。

当前离线验证：

- `node --test work/experience-settlement.test.mjs`：15/15。
- `node --test work/inspect-garden-cycle.test.mjs`：通过。
- `npm run check`：通过。
- `npm test`：701/701。

## 6. 后续诊断要求

下一次非视频居民订单自然可完成时，每个样本必须同时取得：

1. `predictionDetails.iface`。
2. `predictionDetails.nobleAdd`。
3. `predictionDetails.rows[]` 的花朵 ID、数量、基础经验、技能值和技能经验。
4. 请求前等级和绝对经验。
5. 响应绝对经验与物品 2 展示增量。
6. 实际经验差。

逐项使用官方公式复算：

```text
skillExp =
  skillValue > 0
    ? max(round(baseExp * skillValue / (1 + nobleAdd)), 1)
    : 0

subtotal += (baseExp + skillExp) * flowerCount
total = round(subtotal * (1 + nobleAdd))
```

若预测仍高于实际，按明细依次核对：

1. `advanceSlotMap` 与官方 `cultivateMgr.getMb(flowerId).getSlotMap()` 是否一致。
2. 技能 ID 对应的 `skillType/valueType/value1/value2/value3`。
3. 槽位 ID 取值。
4. 贵族卡 `type=1` 的 `isMain/invalidTime` 与客户端 `isValid()` 结果。
5. 服务端是否对特定花朵、技能或订单类型采用了客户端未公开的额外条件。

本轮已经用当前官方源码、静态配置、账号槽位与 120 笔权威响应完成第 1～3 项核对。
第一处分歧稳定发生在“客户端显示加入技能经验、服务端特殊订单未结算技能经验”；
两个特殊接口均已形成同一服务端规则。剩余缺口仅为非零贵族分支和普通订单非零技能
实机样本。

## 7. 普通居民订单受控样本

用户已明确授权只提交 1 笔普通居民订单。执行前事实为：

- 当前主线 `4940001`，`type=2`，进度 `44/45`。
- 普通订单 6 笔可完成。
- 丝绸/装饰当天分别完成 64/66 笔，未达到项目内部的 120 笔日上限门槛。
- 账号长期设置
  `autoSubmitOrdinaryResidentOrdersForLevelUp=false`，执行前后始终为 `false`。
- 经验 `11802188/15619000`，距离 99.5% 保护线 `3738717`。

官方 `390.0.28` 的 `OrderFlowerCtrl.finishOrder()` 直接发送
`gs.orderFlower.finishOrder({ boxId })`，并不读取丝绸/装饰日上限。120 笔门槛是本项目
长期自动化策略，不是客户端接口前置条件。

因此新增只在显式环境授权下生效的单次样本通道。它必须同时满足：

1. `ACTION=auto-loop` 且 `MAX_CYCLES=1`。
2. `ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE=1`。
3. `ORDINARY_RESIDENT_ORDER_SINGLE_SAMPLE=1`。
4. 普通订单显式开启；特殊、顾客、宫廷、主线、组团和其他配置化处理器全部关闭。
5. `AUTO_HANDLE_GARDEN_LAND=0`，单次样本在普通订单完成后立即结束本轮。

任何条件不满足都会在游戏请求前抛出
`ORDINARY_RESIDENT_SINGLE_SAMPLE_UNSAFE`。默认生产路径及长期账号设置不变。

真实样本：

| 字段 | 值 |
| --- | --- |
| 日志 | `runtime/logs/2088412652822060/auto-plant-20260730-125846.log` |
| 请求 | `exp-1-68` |
| 接口/参数 | `gs.orderFlower.finishOrder({ boxId: 1 })` |
| 原因 | `level-up-main-task-ready-non-video` |
| 贵族加成 | 0 |
| 花朵 1 | `23115 × 7`，基础经验 130，技能 2 值 0 |
| 花朵 2 | `23071 × 3`，基础经验 70，技能 2 值 0 |
| 预测 | `130 × 7 + 70 × 3 = 1120` |
| 权威绝对经验 | `11802828 → 11803948` |
| 响应展示增量 | 1120 |
| 实际经验 | 1120 |
| 结论 | 预测等于实际；无冲突、回退或重复累计 |

同一日志只有 1 条普通订单结算审计和 1 条
`ordinaryResidentOrderSubmitted`，`maxSteps=1`；特殊、顾客、宫廷和主线提交均为 0，
未观看广告。

首次实机运行也暴露了隔离缺口：当时主循环在普通订单前收获 32 块成熟地，并在订单
后补种 16 块，自动浇水为 0。普通订单审计仍以收获完成后的权威绝对经验
`11802828` 为请求前基线，因此 1120 的原子结算不受影响；但该轮不能表述为“只有
订单动作”。随后已用含成熟地的红灯测试复现，并增加
`AUTO_HANDLE_GARDEN_LAND=0` 强约束、订单前跳过加速/收获、订单后立即结束本轮。
为遵守只提交 1 笔的授权，修复后没有再次发送实机订单。

## 8. 运行边界

样本完成后曾使用官方 `work/stop-system.ps1` 停止服务。当时 43722 无监听，
无托管 Node/PowerShell 进程，期望循环状态为 `stopped`，账号长期设置仍为
`false`；在取得后续明确授权前不得自动恢复服务。

后续如需启动：

- 只能运行官方 `work/start-system.ps1 -Port 43722`。
- 必须显式打开可见 PowerShell 黑窗口。
- 不允许隐藏启动进程。
- 不允许观看广告、付费刷新或修改账号长期设置来制造样本。

上述为单笔样本完成时的历史边界。用户随后已明确授权开启普通居民订单并持续监控，
因此当前边界更新为：

- 通过官方 `work/start-system.ps1 -Port 43722` 在可见 PowerShell 黑窗口运行；
  启动链 `39788 → 36940`，worker thread `1` 已就绪。
- 账号长期设置已通过正式 API 更新为
  `autoSubmitOrdinaryResidentOrdersForLevelUp=true`。
- 不绕过丝绸/建材每日上限，不观看广告，不使用付费刷新；普通订单只在现有长期策略
  自然放行时提交。
- 截至循环 8，丝绸/建材为 `68/120`、`70/120`，普通订单新提交数为 0，服务继续
  运行并监控。

## 9. 验收标准

- [x] 普通、丝绸、装饰各至少 1 笔新样本带完整 `predictionDetails`。
- [x] 普通订单已有 1 笔新样本，预测 1120 与实际 1120 相等。
- [x] 丝绸/装饰均已有携带完整 `predictionDetails` 的差异样本。
- [x] 每个特殊订单差异都定位为客户端显示加入、服务端未结算的培养技能经验。
- [x] 修复前已增加能够复现真实输入的红灯测试。
- [x] 最小修复按接口拆分技能分支，没有按具体花朵或差值硬编码。
- [ ] 修复后尚未重启实例取得新实机响应；离线真实输入回归已精确匹配。
- [ ] 权威绝对经验单调，无冲突、回退或重复累计。
- [x] 普通订单样本的权威绝对经验单调，无冲突、回退或重复累计。
- [x] 定向经验、订单状态和完整循环集成测试通过。
- [x] 服务以可见 PowerShell 黑窗口启动，并在样本后通过官方脚本停止。
