# 经验/等级布防机制研究（只读）

Status: Draft（只读研究，未改任何业务代码）
日期：2026-12-08
执行者：子代理 level-guard-research
范围：只读侦察 `work/experience-guard-state.mjs`、`work/experience-settlement.mjs`、`work/account-command-gateway.mjs`、配置表 `c_lvl` / `c_task_sys_lvl` / `c_task_roadGrow` / `c_open` / `c_orderRwd` 等，以及客户端包 `work/game-pkg-latest/tar/game.js`。

---

## 0. 结论摘要（先看这段）

| 问题 | 结论 | 置信度 |
| --- | --- | --- |
| 这套机制是上游就有还是本会话加的？ | **上游就有**。文件在本地首个提交 b4e2d75（2026-12-04）就以完整形态存在；上游公共仓库 `JoshuaBarrett2117/xjskp-sync-multi` 的同名文件最早可追到 2026-08-03（settlement）/ 2026-08-14（guard-state）。本地 `origin/main` 与上游 `ModerEAS/main` 内容逐字节一致。 | 确证 |
| 升级会带来什么？ | 升级**只会变好**：解锁土地、订单位、功能，里程碑奖励档位变高。没有"升级导致奖励变少/关闭"的配置。 | 确证 |
| 有没有"等级越高额度越低"的上限？ | **没有**。所有每日/分享/宝箱上限都是常数；唯一随等级变化的配额（订单位、土地数、里程碑档位）全部**递增**。 | 确证 |
| 元宝等氪金道具是否与等级挂钩、低等级能领高等级不能领？ | **不存在"高等级不可领"**。等级挂钩的元宝只有两处，**方向都是"等级越高越好"**：① `c_task_sys_lvl.rwdO`（等级 1/4/5/10/11/17 的元宝 10/20/30/100/200/300），到达型、可补领，需手调 `gs.taskSys.recvLvlRwd`；② `c_share` id=4「等级提升分享」（limit=50，元宝 5+水滴 5+金币 1000），**升级才触发、PC 分享路径不可达**，等级越高可触发次数越多。 | 确证 |
| 用户假设"因为有些奖励不能自动领满，所以要卡等级等人来升" | **不成立**（配置与代码均无反证支持）。真实情况是：布防挡的是"等级涨了"这件事本身，与奖励能否自动领取无关。 | 确证（否决） |
| "自动领满所有奖励 → 等级拦截失去意义"可行吗？ | **不可行**。等级闸门判定的是 `observedLevel > ceilingLevel`，与奖励领取状态无关。要让它失效必须改布防语义或把阈值设 0。 | 确证 |
| 9905 为什么被拦？ | 12-07 首次观察时等级是 5，代码**自动**把 5 布防成上限（`armedBy: "initial-authoritative"`）；之后账号涨到 8 级 → `breached=true` → 所有有经验动作整批跳过。不是用户手工设的上限。 | 确证 |

---

## 1. 问题一：这套机制是谁加的

### 1.1 本地 git 证据

```
$ git ls-tree -r --name-only b4e2d75 | Select-String experience
work/experience-guard-state.mjs
work/experience-guard-state.test.mjs
work/experience-settlement.mjs
work/experience-settlement.test.mjs
work/system-experience-guard-view.test.mjs
work/system/public/experience-guard-view.js
work/team-order-experience-history.mjs
work/team-order-experience-history.test.mjs
```

- 本地仓库只有 6 个提交，`b4e2d75` 是 **initial commit**（`git reflog` 显示 `commit (initial)`），时间 2026-12-04 23:21:41。
- 也就是说：**在本仓库范围内，"会话前"和"仓库存在"是同一时刻**——这些文件不是任何一次后续提交新增的。
- 后续提交对这两个文件只有零星改动：
  - `795b73b` 对 `experience-settlement.mjs` 只加 5 行注释 + `gs.orderFlower.recvOrderRwd` 一个无经验接口登记（`git diff b4e2d75 795b73b -- work/experience-settlement.mjs`）。
  - `experience-guard-state.mjs` 自 initial commit 后**从未改动**。

### 1.2 上游证据（外部只读查证）

```
origin   https://github.com/ModerEAS/xjskp-sync-multi.git   (fork)
   └─ parent  ModerRAS/xjskp-sync-multi
        └─ source  JoshuaBarrett2117/xjskp-sync-multi   (非 fork，master)
```

在上游 source 仓库 `xjskp-sync-multi-next/work/` 下，这两个文件的提交历史（GitHub API，只读）：

| 文件 | 最早提交 | 日期 |
| --- | --- | --- |
| `experience-settlement.mjs` | `df363287` chore: 保存当前 xjskp 开发基线 | 2026-08-03 |
| `experience-guard-state.mjs` | `6a1b0cd7` chore: checkpoint before artifact optimization | 2026-08-14 |

且 `ModerEAS/main` 上这两个文件与本地**逐字节完全一致**（`experience-guard-state.mjs` 均 1289 行 / 44139 字节，`experience-settlement.mjs` 均 1274 行 / 42942 字节，行集合 diff 为 0）。

### 1.3 结论

> **这套"经验保护 / 等级布防"是上游项目的既有自研机制（可追到 2026-08），不是本会话或 b4e2d75 之前某次本地改动引入的。**
>
> 需要区分两个层次：
> - **"经验保护（0.5% 保护线 + 经验预测上界跳过）"**：上游 8ec72e7a（2026-08-06）引入 `DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT`，但上游最初（df363287）是"remainingExp <= 2000 就停"的绝对阈值形态（见上游 `ANALYSIS.md`「经验保护」章节）。
> - **"等级布防（armedLevel/ceilingLevel + breached 全停）"**：上游 6a1b0cd7（2026-08-14）就已经有 `armedLevel` / `ceilingLevel` / `breached` 三个字段和 `createPersistentExperienceLevelGuard`。
>
> 两者都是既有设计，不是本轮改动。

---

## 2. 问题二：升级会带来什么

配置文件：`work/static-config-path.mjs` 的 `getDefaultStaticConfigPath()` → `runtime/game-data/versions/fe15e/g-data.fe15e.text`（4,026,781 字节，270 张表）。
校验用新表：`runtime/tmp/official-522.0.14/data/g-data.b0b61.text`（7,551,502 字节，355 张表）。`c_lvl` / `c_task_sys` / `c_task_sys_lvl` / `c_lvlGift` / `c_task_roadGrow` 在两版中**行数与元数据行完全一致**，下列结论不受"本地表偏旧"影响。

### 2.1 `c_lvl`（等级表，66 行 = 65 个等级行 id 1..65 + 1 个元数据行 id=-1；第 65 级 `exp` 为空=满级）

元数据行：`{"$max":65,"$attribute":[1,1],"$noPrompt":10,"id":-1}`

字段一览（`colMap` 解码得到，含未在数据中出现的列）：
`id, name, exp, giftBag, flower, vase, lvlItems, items, sysOpen, privilege1, shareId, orderNum, orderSatinsNum, orderDecorateNum, palaceOrderNum, dailyTaskPram, $max, staminaMax, vigorMax, dynamismMax, cleverMax, partner, partnerSkill, princeStudyTime, privilege, $attribute, orderFlower, $noPrompt, guideId`

关键字段随等级变化（全部**单调不降**，逐级枚举验证）：

| 字段 | 等级 1 → 65 变化 | 含义 |
| --- | --- | --- |
| `exp` | 40 → 1,730,817,920 | 当前等级升到下一级所需经验（经验保护的分母） |
| `items` / `lvlItems` | 每级一份 | **升级奖励**（详见 2.2） |
| `flower` | 21002 → 21060 | 升级赠送新花种子，逐级 1 种 |
| `vase` | 3001, 3002, 3003, 3004, 3005, 3006, 3007, 3008, 3009, 3010, 3011, 3012 | 升级解锁花瓶 |
| `giftBag` | 1001(5级) 1002(10) 1003(14) 1004(23) 1005(28) 1006(33) 1007(40) 1008(46) 1009(51) | 解锁"等级礼包"售卖位（**付费**，见 2.4） |
| `orderNum` | 4 → 5(4级) → 6(7级) → 7(13级) → 8(24级) → 9(30级) → 10(40级) | 普通居民订单**可接单数量** |
| `orderSatinsNum` | 3 → 4(13级) → 5(24级) → 6(40级) | 丝绸订单栏位 |
| `orderDecorateNum` | 3 → 4(13级) → 5(24级) → 6(40级) | 建材订单栏位 |
| `palaceOrderNum` | 80 → 120(15级) → 200(20级) → 300(25级) → 400(30级) → 500(35级) → 600(40级) → 700(50级) → 800(60级) | 宫廷订单额度 |
| `dailyTaskPram` | 100 → 101(8级) → 258(65级) | 每日任务参数 |
| `orderFlower` | 1 → 2(2级) → ... → 6(7级封顶) | 居民订单开放档位 |
| `shareId` | 恒为 4 | 升级分享入口（`c_share` id=4「等级提升分享」） |

> **等级越高，可自动化的收益面越大。** 这一点是全表一致的单向关系，没有任何反向字段。

### 2.2 升级奖励清单（`c_lvl.items` / `c_lvl.lvlItems`）

- **不含元宝**（item id 1 出现 **0** 次），**不含经验道具**（item id 2 出现 **0** 次）。
- 出现的道具集合（跨全部 65 级）：
  培育材料 `1401-1406 / 1409-1417 / 1419-1437`、头像框 `8002-8006`、聊天气泡 `9002/9003`、花瓶 `3001-3012`、花种子 `21002-21060`、白百合 `23001`、绸缎 `1106`。
- 举例：8 级 `lvlItems=[[1401,5],[1409,3],[1423,3],[1435,1]]`，`items` 额外含 `[21008,1]`。
- 这些是**服务器直接发放**（升级弹窗只负责展示 + 触发分享），不需要玩家手动领取。

### 2.3 需要"手动领取"的等级奖励（这才是真正的"一次性奖励"）

| 来源表 | 领取接口 | 内容 | 上限 |
| --- | --- | --- | --- |
| `c_task_sys_lvl`（51 行） | `gs.taskSys.recvLvlRwd({classify, lvl})` | `rwdO` = 元宝档：**等级 1→10、4→20、5→30、10→100、11→200、17→300** | `c_task_sys.$maxLvl = {"1":10}`（只到 10 级档） |
| `c_task_roadGrow`（65 行） | `gs.roadGrow.recv({id})` | 等级节点：6/9/12/14/16/18/20 级各一份（元宝 10 或随机土壤 ×2） | `$grade=[10,25,60,100]` 另有积分宝箱 `gs.roadGrow.recvBox({idx})` |

> **这两个才是"不能自动到账、需要主动调接口"的等级奖励。** 但注意：它们是**到达型**（等级达到即可领，且客户端 `getLvlRewardInfo` 从 1 级遍历到 `$maxLvl` 找第一个未领的），等级超过之后仍可补领，**不存在"升级太快就领不到"**。

### 2.4 `c_lvlGift`（8 行）不是等级奖励，是**付费**礼包

字段 `type/value/rchg/discount/items/time/img/bg`：
- `type=1` 时 `value` = 等级门槛（6/15/22/26 级）；`type=2` 时 `value` = 累计充值门槛（530001/1380001/2920001）。
- `rchg` = 充值项 id，`items` = 花元宝/充值买到的内容（元宝 25/150/250/500/950/1200 + 水滴/金币/绸缎）。
- 客户端 `_initLvlGiftList` 逻辑：`d.activeMap[s]` 有值且 `giftRcd` 未领 → 上架 24 小时（客户端 @8585096 段）。**要花钱**，与等级布防无关。
- 另有 `c_lvl.giftBag` 指向 `c_giftBag` 表（该表 38 行全部标注「此表弃用」），即这条链路**在 522.0.14 已废弃**，不要再作为「升级礼包必须手动领」的依据。

### 2.5 等级门槛 = 解锁（下界），不是限制（上界）

`c_open`（394 行）中带 `lvl` 的 194 行，语义是"达到该等级才开放"（客户端 `PFunlockBaseCell` 只展示 `o.lvl` 与 `o.sysName`）。未关闭且 `lvl >= 12` 的功能共 **29 个**：

> 花贸市场(23)、组团订单(26)、瑶池灵土(30)、鲜花进阶(31)、世界聊天(12)、仓库出售(15)、时装排行榜(15)、换装(15)、闺蜜(20)、宠物(25)、宠物 2048/纪念品/家具图鉴(25)、装扮(30)、私聊(12)、材料炼化(31)、建材订单(30)、IP 联动(21)、材料商店一键购买(32)、召回好礼(20)、赠送功能(25)、等级真花(15)、花展商店(12)、闺蜜商店(20)、时装商店(15)、行会冲榜…

其他"随等级解锁"的配额（均为下界）：
- `c_farmLand.openLvl`：土地 1,1,1,1,3,3,3,3,4,4,4,4,6,6,6,6,7,7,7,7,9,9,9,9,13,13,13,13,18,18,...（最多 64 块，`$landMax=64`）
- `c_shop_cultivate.unlock_lvl`：1/5/10/15/20/25/35
- `c_frd.$recvLvlLimit = 1`（好友礼物等级门槛）

### 2.6 结论：等级与收益是**正相关**

> 等级越高 → 土地更多、订单位更多、里程碑档位更高、解锁功能更多。
> **没有找到任何"等级越高收益越少"的配置项。**
> 唯一"等级高反而麻烦"的是**经验保护自己**：等级越高 `requiredExp` 越大，0.5% 保护线绝对值越大（更容易放行，反而更宽松）。

---

## 3. 问题三：有没有"等级相关上限"（每日/领取次数）

逐表核查，全部**常数**，不随等级变化：

| 表 | 字段 | 值 | 是否随等级 |
| --- | --- | --- | --- |
| `c_orderFlower` | `$orderMax` | 6 | 否（但**每账号能看到几个订单位**由 `c_lvl.orderFlower` 决定，随等级 1→6 递增） |
| `c_orderFlower` | `$dailyMax` / `$dailyMax2` / `$dailyMax3` | 1200 / 120 / 120 | 否 |
| `c_orderFlower` | `$orderCd` / `$orderCd2` / `$orderCd3` | 42 / 60 / 60 | 否 |
| `c_share` | `limit` | 各 shareId 固定（5/19/34=5，水车 9=6，水滴 13=3，福利箱 12=1，双倍金币 11=999） | 否（522.0.8→0.14 逐字段无变化） |
| `c_benefitBox` | `$boxMax` / `$boxCd` | 8 / 3600 秒 | 否 |
| `c_task_dly` | `$boxes` | `[[30,951],[60,952],[100,953]]` | 否 |
| `c_orderRwd` | `$targetNum` | `[15,30,45,60]` | 否（但**每档奖励内容**按 `lvl` 分档，见下） |
| `c_waterwheel` | `$bucketExistMax` / `$bucketGetMax` | 8 / 60 | 否 |

`c_orderRwd` 的 `lvl` 字段（261 行 = 4 个 target × 65 级）：**等级只影响奖励丰厚程度，且是变多**：

| target | lvl=1 | lvl=20+ |
| --- | --- | --- |
| 1（15 单档） | typeNum=1, itemNum=2 | typeNum=2, itemNum=3 |
| 4（60 单档） | typeNum=2, itemNum=3 | typeNum=3, itemNum=5 |

**"升级后当日次数重置/增加"**：未找到任何配置或代码支持。每日重置只与跨天（`$refreshTime=[0]`、`uTime`）有关。

---

## 4. 问题四：元宝等氪金道具是否与等级挂钩

| 检查项 | 结论 | 证据 |
| --- | --- | --- |
| 升级奖励里有元宝吗？ | **没有**（0 次） | `c_lvl.items/lvlItems` 全量扫描，元宝 id=1 出现 0 次 |
| 有"等级到达型元宝"吗？ | **有**：`c_task_sys_lvl.rwdO`，等级 1/4/5/10/11/17 → 元宝 10/20/30/100/200/300，共 160 元宝 | 需主动调 `gs.taskSys.recvLvlRwd`；`$maxLvl={"1":10}` |
| 有"升级后元宝变少/关闭"吗？ | **没有** | `c_open` 无任何按等级**关闭**的项；`c_currency` 只定义货币文案 |
| 升级本身能拿元宝吗？ | **能，但要靠分享且 PC 不可达** | `c_share` id=4「等级提升分享」`limit=50, hasShare=1, award=[[7,5],[1,5],[11,1000]]`（元宝 5 + 水滴 5 + 金币 1000）。客户端触发点是升级弹窗 `_tap_btn_share` → `UT.share(4,{opType:2,id:<lvl>})`（@974291），**opType:2 是分享路径，PC 自动化不可达**（已在 `docs/specs/2026-12-08-video-reward-audit/spec.md` §3.4 记录为"触发型上限，不能进每日循环"）。**注意方向：这是"升级才能触发"，等级越高触发次数越多（limit 50），不是"升级后领不到"。** |
| 有按等级发放的每日元宝额度吗？ | **没有** | 每日元宝入口是 `c_task_dly`（固定档位）、`c_benefitBox`（固定概率表）、`c_shop_giftbag` 免费礼包（`shareId=8, dLimit=4, cd=7200`，常数） |
| 付费型等级相关入口？ | `c_lvlGift`（等级礼包，要充值）、`sys_lvlFund@9` / `sys_cultivateGift@10`（等级基金，要充值） | `c_open` 的 `sys_lvlFund`/`sys_cultivateGift`，`c_lvlGift.rchg` |

> **没有"低等级可领、高等级不可领"的元宝/氪金道具。** 唯一与等级挂钩且 PC 不可达的元宝入口是 `c_share` id=4（升级分享，需 `opType:2` 分享动作），但它的方向同样是"升级越多机会越多"，不是"升级后领不到"。
> 反向的"高等级才能领"确实存在（等级基金 `sys_lvlFund@9` / `sys_cultivateGift@10` 才开放、`c_task_sys_lvl` 的 11/17 级元宝档），这进一步说明等级是**门槛**而不是**天花板**。

---

## 5. 问题五：这套机制到底在防什么

### 5.1 代码能确证的事实

布防的三段代码（`work/experience-guard-state.mjs`）：

```js
// L832-837：首次布防——自动把"当前观察到的等级"设为上限
if (next.armedLevel == null && enabled) {
  next.armedLevel = observedLevel;
  next.ceilingLevel = observedLevel;
  next.armedAt = observedAt;
  next.armedBy = "initial-authoritative";
}
// L838-852：一旦实际等级超过上限 → 记 breached + 证据
if (next.ceilingLevel != null && observedLevel > Number(next.ceilingLevel)) {
  next.breached = true;
  next.breachEvidence ||= { ... };
}
// L900-906：breached 就是"整批跳过所有有经验动作"
if (state?.breached) {
  return { blocked: true, reason: "experience-level-ceiling-breached", state: clone(state) };
}
```

配套的 0.5% 保护线（`work/experience-settlement.mjs`）：

```js
// L21-25
export const DEFAULT_EXPERIENCE_GUARD_THRESHOLD_PERCENT = 0.5;
export const MIN_EXPERIENCE_GUARD_THRESHOLD_PERCENT = 0;
export const EXPERIENCE_GUARD_REMAINING_RATE = 0.5 / 100;   // = 0.005
// L1254-1256：预测上界顶到保护线就跳过该动作（而不是整批停）
const blocked = thresholdPercent > 0 && maxExp > 0 && projectedExp >= threshold.protectionLimitExp;
```

拦截面（`work/account-command-gateway.mjs` L483-542）：只有 `classification.kind !== "none"` 的接口才拦，
即 `DIRECT_EXPERIENCE_IFACES`（收获/三类居民单/顾客单/宫廷单/组团领奖）+ `CONDITIONAL_EXPERIENCE_IFACES`（主线/每日任务/宝箱/周期笔记/周期故事）。
**无经验接口（种植、浇水、视频单、福利宝箱、珍珠、水车、分享等）照常执行** —— 所以 9905 现在的状态是"收益动作为 0"，而不是"整个账号停摆"。

### 5.2 9905 实况（只读解析 `runtime/status/2088422287159905/garden-status.json` 与 `runtime/system/experience-guards/2088422287159905.json`）

```json
{
  "armedLevel": 5, "ceilingLevel": 5, "breached": true,
  "breachEvidence": { "source": "account-session-start", "observedLevel": 7, "observedAt": "2026-12-07T14:35:55.826Z" },
  "lastAuthoritativeLevel": 8, "lastAuthoritativeExp": 147, "lastRequiredExp": 5000,
  "armedAt": "2026-12-07T14:15:36.053Z", "armedBy": "initial-authoritative", "rearmCount": 0
}
```

> 关键：`armedBy = "initial-authoritative"` → **上限 5 是代码在 12-07 首次观察到等级 5 时自动布的**，不是用户设的。
> 20 分钟后就因为升级到 7 级触发 `breached`，此后 `rearmCount = 0`（从未人工重新布防）。
> **也就是说：在"自动布防 + 只人工解除"的设计下，任何正常升级都会把账号打进全停状态。**

### 5.3 设计动机：分"确证"与"推断"

**确证（代码/文档直接写明）：**
1. 机制目标写死在上游 `ANALYSIS.md`「经验保护」章节：*"经验保护只有一个触发条件：`remainingExp <= 2000`… 保护文案使用『经验保护：距离升级 X，已停止收益类自动任务』"*（本地 `work/ANALYSIS.md` 未随仓库提交，该文档只存在于上游 source 仓库根目录）。**目标就是"不让经验涨到升级线"。**
2. `bedrock = 人工闸门`：重新布防必须 `confirmed === true`（`createExperienceGuardRearmRequest` L223-227）、必须比对 `expectedStateRevision`（L254-260）、必须等到**下一次权威等级读取**才生效（L859-876）。这是"人类批准"的设计，不是自动化设计。
3. `fail-closed 谱系`：state 损坏 / 结算未决 / 账号身份不符 / 区服不符 / 状态文件丢失 → 一律 `invalid` → 拦截。明显是**止损/防失控**导向（`validateState` L124-142、`invalidState` L185-210）。
4. 结算保护（`beginProtectedAction` / `markProtectedActionUncertain`）：动作发出后若无法确认经验是否到账，进入 `settlement-pending`，**在权威核对前不许继续**。这是"防重复经验、防账目错乱"，与奖励无关。

**推断（没有任何代码/配置/文档直接支持，属于动机猜测）：**
1. 让账号停在某个等级区间（例如"压级"以规避某些按等级匹配的玩法/排行/竞争）。
2. 规避服务端对异常升级的风控。
3. 早期遗留：初始动机是"剩余经验 ≤ 2000 停手"（上游 `ANALYSIS.md` 原文），后来演化为"概率保护线 + 等级上限"双闸门，原始动机文档没有同步更新。

> **重点：在全部 270 张配置表、772 个客户端接口、仓库全部文档中，找不到任何"升级会损失/错过奖励"的证据。**
> 用户假设里"因为某些玩法不能自动领满奖励所以卡等级"这一因果链，**没有找到支撑**。

---

## 6. 用户假设的检验结果

| 用户假设 | 判定 | 依据 |
| --- | --- | --- |
| 「某些玩法不能自动领满奖励（元宝等氪金道具）」 | **部分成立，但与等级无关** | 客户端共 772 个 `gs.*` 接口，自动化契约只登记了 63 个；剩余中约 166 个是奖励类（`gs.taskSys.recvLvlRwd`、`gs.sign.recvGradeRwd`、`gs.vip.recv`、`gs.battlePass.recvAll`、`gs.roadGrow.recv`、`gs.rchgSum.recv`、`gs.playerBack.*` 等）。**这些确实要人工领，但这与等级高低无关。** |
| 「所以需要卡着等级等人来升级」 | **不成立** | 等级只升不降（`c_lvl.exp` 单调递增；未找到降级配置）；卡等级不会让未覆盖的奖励变得可领。 |
| 「自动化一路升级可能错过/拿不全奖励」 | **不成立** | 升级奖励：`c_lvl.items` 服务器直发不丢；`c_task_sys_lvl` / `c_task_roadGrow` 是到达型、可补领。每日额度不随等级减少。 |
| 「自动领满所有奖励 → 等级拦截失去意义」 | **不成立** | 拦截判的是 `observedLevel > ceilingLevel`（`experience-guard-state.mjs:838-841`），与奖励领取状态完全无关。领满奖励后等级照样越线、照样 breached。 |

---

## 7. 可行方案与工作量

> 前提说明：**"等级布防"和"0.5% 保护线"是同一个开关控制的。**
> `observeAuthoritative({ enabled: thresholdPercent > 0 })`（`account-command-gateway.mjs:471`）
> → 阈值设 0 时：不初始化 armedLevel、`getDecision({enabled:false})` 直接返回 `blocked:false`（`experience-guard-state.mjs:886-892`）、`throwPersistentLevelBreach` 直接 return（`account-command-gateway.mjs:489`）、`evaluateExperienceAction` 的**保护线判定**恒 false（`experience-settlement.mjs:1254`）。
> **无法只关其中一个而不改代码。**
>
> ⚠️ **重要修正（阈值 0 并非"完全不拦"）**：`evaluateExperienceAction` 在 `account-experience-unknown`（当前经验/升级所需经验未知）与 `experience-estimate-unknown`（预测上界未知）两种情况下**无条件 blocked**（`experience-settlement.mjs:1230-1251`），不受 `thresholdPercent` 影响。
> 也就是说：把阈值设 0 后，**"估算不出经验上界的动作"仍会被跳过**（例如配置缺失的未知花订单、未知接口）。这是 fail-closed 的残留，无法通过设置关掉。

### 方案 A：把「经验保护百分比」设为 0（零代码，控制台可操作）

- **做法**：控制台「经验保护百分比」输入 0（`MIN_EXPERIENCE_GUARD_THRESHOLD_PERCENT = 0`，`isValidExperienceGuardThresholdPercent` 接受 0）。
- **效果**：
  - ✅ 等级闸门关闭：不初始化 `armedLevel`；`breached` 被 `getDecision({enabled:false})` 短路（`experience-guard-state.mjs:886-892`）；`throwPersistentLevelBreach` 直接 return（`account-command-gateway.mjs:489`）。
  - ✅ 0.5% 保护线判定的 `blocked` 恒 false（`experience-settlement.mjs:1254`）。
  - ❌ **但以下 fail-closed 仍然生效，且不受阈值开关控制**：
    1. `evaluateExperienceAction` 在 **经验未知** 或 **预测上界未知** 时无条件 `blocked: true`（`experience-settlement.mjs:1230-1251`）→ 未知花订单、未归类接口仍被跳过。
    2. 动作发出后经验增量超出预测上界 → `unexpectedSettlement` 置位（`account-command-gateway.mjs:660-688`），该标志**一旦置位不会被清空**（全程只有 `let unexpectedSettlement = null` 初值与两处置位，无 reset），后续所有有经验动作在 `throwUnexpectedSettlement`（L744-790）处直接抛 `ExperienceGuardStopError`。
    3. `account-session-start` 首次观察时若 `thresholdPercent <= 0` 则**不会**写入 `armedLevel`，因此历史 `breached: true` 保留在磁盘上——但只要阈值保持 0 就不会生效。
- **风险**：
  1. 失去"预测上界护栏"：未知花/未知接口的估算不再阻止动作，异常经验只能靠事后 `unexpectedSettlement` 发现（而该事件目前**没有下游消费者**：`onUnexpectedExperienceSettlement` 只在测试里被注册，`inspect-garden-dryrun.mjs` 未注册）。
  2. 已持久化的 `breached: true` **不会被清除**：把百分比改回非 0，立刻恢复拦截。
  3. 该设置为账号级（`profile-store.mjs`），不受代码更新影响；但**改动会写进账号设置**，需在操作日志里留痕。
- **工作量**：0 行代码，1 次控制台操作。
- **适用**：用户明确"不需要等级上限"时，这是最干净的做法。

### 方案 B：升级后自动重新布防（推荐，若用户仍想要"可控等级"）

- **代码改动**：
  1. `work/system/profile-store.mjs`：新增设置项 `autoRearmOnLevelUp`（默认 false），加入 `DEFAULT_PROFILE_SETTINGS` / `PROFILE_SETTING_INPUT_KEYS` / 校验分支。**(约 30 行)**
  2. `work/system/profile-settings-protocol.mjs`：设置协议透传。**(约 3 行)**
  3. `work/account-command-gateway.mjs`：在 `observePersistentAuthority`（L453-481）拿到 state 后，若 `state.breached === true` 且开关开启 → 调 `createExperienceGuardRearmRequest({ confirmed: true, expectedStateRevision: state.stateRevision })`；吞掉 `EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_REQUIRED` / `_ALREADY_PENDING` / `_REVISION_CONFLICT` 并记录审计行。**(约 40 行)**
  4. `work/system/public/app.js` + `work/system/public/queue-dashboard-view.js`：控制台开关 + 文案。**(约 25 行)**
  5. 测试：`experience-guard-state.test.mjs` 补"自动 rearm 在 breached 后下一次权威读取生效"用例；`system-profile-store.test.mjs` 补设置项校验。**(约 80 行)**

  > 落点提示：worker 侧的 guard 实例由 `inspect-garden-dryrun.mjs: L3765-3784 createAutomationExperienceLevelGuard()` 创建（`requireIdentity: true`）。自动 rearm 要么加在 gateway 的 `observePersistentAuthority`（L453-481，每次权威读取后都会调用），要么加在 dryrun 每轮循环开头读取 state 后；**前者更贴近"等级刚变化的那一刻"，推荐前者**。
- **工作量**：中，**5 个文件、约 180 行**。
- **风险**：
  1. 等于把"人工闸门"降级为"自动跟随"，**布防的原始语义被破坏**（这正是用户想要的，但要在文档里写清楚）。
  2. rearm 要**等到下一次权威等级读取**才生效（L859-876），中间可能还有一两个有经验动作被跳过 —— 需要接受"迟滞一轮"。
  3. 与上游同步时冲突概率高（这两个文件是上游活跃文件）。
  4. `createExperienceGuardRearmRequest` 在 `settlement-pending` 存在时会抛 `EXPERIENCE_GUARD_SETTLEMENT_RECOVERY_REQUIRED`（L234-239），此时不能自动 rearm，必须走人工恢复 —— 需在 UI 上明确提示。

### 方案 C：自动领取升级奖励（与 A/B 正交，可叠加）

- **做法**：新增 `work/level-reward-state.mjs`，读取 `c_task_sys_lvl`（元宝档）与 `c_task_roadGrow`（等级节点 + 积分宝箱），比对 `sync.taskTot.sysMap[1].lvlRwds` 与 `sync.roadGrow.recvMap`，逐项调 `gs.taskSys.recvLvlRwd` / `gs.roadGrow.recv` / `gs.roadGrow.recvBox`。
- **代码改动**：
  1. `work/automation-game-contract.mjs`：登记 3 个接口（含 IArg schema）。**(约 6 行)**
  2. 新增 `work/level-reward-state.mjs`。**(约 220 行)**
  3. `work/inspect-garden-dryrun.mjs`：循环接入 + `classifyAutomationExperienceInterface` 归类（这 3 个接口不直接发经验道具，但保守起见按 conditional 给允许上界）。**(约 60 行)**
  4. `work/system/action-log-rules.mjs`：动作日志文案。**(约 10 行)**
  5. 设置项 `autoReceiveLevelRewards`（profile-store / protocol / app.js）。**(约 40 行)**
  6. 测试：新模块单测 + dryrun 集成用例。**(约 200 行)**
- **工作量**：中大，**6 个文件、约 530 行**。
- **风险**：
  1. `gs.taskSys.recvLvlRwd` 需要 `classify` 参数，取自 `sync.taskTot.sysMap` 的 key（当前配置只有 `classify=1`），需在实机确认返回体结构。
  2. `c_task_sys.$maxLvl={"1":10}` 意味着只到 10 级档；`c_task_sys_lvl` 里 11/17 级的档位在 `getLvlRewardInfo` 里会被 `e.id >= $maxLvl` 截断 —— **可能存在"配置有但客户端不展示"的档位**，需实机验证服务端是否接受。
  3. 本地表偏旧（`c_flower` 只到 23603，新表 355 张 vs 270 张），上述 3 张表在两版一致，但其它表接入前需重新核对。
- **收益**：即使不做 B，做完 C 也不会让"等级拦截"失效 —— **C 只是把漏领的奖励补上，与布防无关**。

### 方案 D：改布防语义为"自动跟随"（最省代码，但破坏契约）

- **做法**：把 `experience-guard-state.mjs:838-852` 的"记 breached"改成"直接抬 ceilingLevel"：
  ```js
  if (next.ceilingLevel != null && observedLevel > Number(next.ceilingLevel)) {
    next.ceilingLevel = observedLevel;   // 原为 next.breached = true
  }
  ```
- **工作量**：小，**1 个函数 + 改 2 个既有测试期望（`experience-guard-state.test.mjs` L27-65、L67-79）**，约 30 行。
- **风险**：
  1. 直接破坏 `fail-closed` 契约：布防不再"防意外升级"，退化为纯日志。
  2. 与上游同名文件产生**长期分叉**（该文件上游 2026-08 后仍在演进），每次同步都要手工合并。
  3. `breached` 字段仍被 `system/public/app.js`「重新布防」按钮、`action-log-rules.mjs`、`monitor-run-health.mjs` 引用，需一并评估。
- **建议**：**不推荐**，除非用户明确"以后都不需要等级上限"（那还不如方案 A）。

### 方案对比

| 方案 | 代码量 | 让等级拦截失效？ | 保住 0.5% 保护线？ | 保住"未知经验 fail-closed"？ | 与上游冲突 | 推荐度 |
| --- | --- | --- | --- | --- | --- | --- |
| A 阈值设 0 | 0 | ✅ 是 | ❌ 否 | ✅ 是（不受阈值影响） | 无 | ⭐⭐⭐ 若确认不需要等级 |
| B 自动 rearm | ~180 行 / 5 文件 | ✅ 是（等级跟着涨） | ✅ 是 | ✅ 是 | 中 | ⭐⭐ 折中 |
| C 领升级奖励 | ~530 行 / 6 文件 | ❌ 否 | ✅ 是 | ✅ 是 | 低-中 | ⭐⭐ 正交增强 |
| D 改判定 | ~30 行 / 1 文件 | ✅ 是 | ✅ 是 | ✅ 是 | 高 | ⭐ 不推荐 |

> 说明：方案 A 的"0.5% 保护线"关闭 = `thresholdPercent = 0`；但"未知经验 fail-closed"（`evaluateExperienceAction` 的 `account-experience-unknown` / `experience-estimate-unknown` 分支）**不看阈值**，所以 A 之后仍然存在。
> 如果连"未知经验 fail-closed"也想去掉，需要改 `experience-settlement.mjs:1230-1251`（约 15 行），但这会把"配置缺花"变成"盲放行"，不建议。

---

## 8. 证据表（表名 / 字段 / 位置）

### 8.1 配置表证据（本地 `g-data.fe15e.text`，270 表；新表 `g-data.b0b61.text`，355 表，相关表一致）

| 表名 | 行数 | 关键字段 | 取值证据 | 结论 |
| --- | --- | --- | --- | --- |
| `c_lvl` | 66（1 元数据 + 65 级，第 65 级 `exp` 为空） | `exp / items / lvlItems / flower / vase / giftBag / orderNum / orderSatinsNum / orderDecorateNum / palaceOrderNum / dailyTaskPram / orderFlower / shareId` | 元数据 `{"$max":65,"$attribute":[1,1],"$noPrompt":10}`；`exp` 40→1,730,817,920 单调增；`orderNum` 4→10；`palaceOrderNum` 80→800；`dailyTaskPram` 100→258 | 等级带来收益**增加** |
| `c_lvl.items` | 每级 4-6 项 | item id 1（元宝）出现 **0** 次；item id 2（经验）出现 **0** 次 | 全 65 级扫描 | 升级奖励**不含元宝/经验** |
| `c_task_sys_lvl` | 51 | `rwdO` / `exp` | `rwdO=[[1,10]]@lvl1, [[1,20]]@4, [[1,30]]@5, [[1,100]]@10, [[1,200]]@11, [[1,300]]@17` | 等级到达型元宝，需手动领，共 160 元宝 |
| `c_task_sys` | 174（元数据 `$maxLvl={"1":10}`,`$lvlRwdCol={"1":"rwdO"}`,`$lvlExpCol={"1":"exp"}`,`$limitTimes={"1":15,"2":15}`） | `classify / grpId / type / rewards / targetCount / addExpc` | `classify` 只有 1、2 | 系统任务与等级奖励的上限 |
| `c_task_roadGrow` | 65（元数据 `$labelMax=7`,`$grade=[10,25,60,100]`,`$gradeReward=[[11,10000],[1008,1],[1008,1],[21282,1]]`） | `type=2` 的 7 条等级节点 | `{"id":20001,"desc":"等级达到6级","value":6,"rewards":[[1,10]]}` … `{"id":20007,"desc":"等级达到20级","value":20,"rewards":[[956,2]]}` | 另一次性等级奖励，需手动领 |
| `c_open` | 394（194 行带 `lvl`） | `lvl / cnd / closed` | `sys_orderTeam@26`、`zoo@25`、`sys_decorate@30`、`sys_cultivateShop_oneClick@32`；无任何"按等级关闭"项 | 等级 = **解锁下界** |
| `c_farmLand` | 65（`$landMax=64`） | `openLvl` | `[1,1,1,1,3,3,3,3,4,...,18,...]` | 土地随等级**增加** |
| `c_shop_cultivate` | — | `unlock_lvl` | `{1,5,10,15,20,25,35}` | 培育商店档位随等级解锁 |
| `c_orderRwd` | 261（`$targetNum=[15,30,45,60]`） | `target / lvl / typeNum / itemNum` | target1：lvl1 → 1×2；lvl20+ → 2×3。target4：lvl1 → 2×3；lvl20+ → 3×5 | 里程碑奖励随等级**变多** |
| `c_orderFlower` | 7（`$orderMax=6,$orderCd=42,$dailyMax=1200,$dailyMax2=120,$dailyMax3=120`） | — | 全为常数 | 无等级相关上限 |
| `c_share` | 54（新表 88） | `limit / limitType / award` | id=4「等级提升分享」`limit=50, award=[[7,5],[1,5],[11,1000]]`；id 5/19/34 limit=5；id 9 limit=6；id 12 limit=1 | 分享额度**不随等级** |
| `c_benefitBox` | 105（`$boxMax=8,$boxCd=3600`） | `type/wgt/items` | 全为常数 | 无等级相关上限 |
| `c_lvlGift` | 8 | `type/value/rchg/discount/items/time` | `{"type":1,"value":6,"rchg":250,"items":[[1,25],[7,80],[11,2888]],"time":86400}` | 等级礼包 = **付费**入口 |
| `c_frd` | 1（元数据） | `$recvLvlLimit=1` | 单值 | 好友礼物等级门槛=1（下界） |

### 8.2 客户端证据（`work/game-pkg-latest/tar/game.js`，11,600,437 字符；三个包 `game-pkg` / `game-pkg-latest` / `official-522.0.14` 检索结果一致）

| 位置（字节偏移） | 内容 | 说明 |
| --- | --- | --- |
| @8263424 / @8263468 | `recvLvlRwd = function(e,...){this.request2("gs.taskSys.recvLvlRwd",{classify:this.d.classify,lvl:e},...)}` | 等级奖励领取接口 |
| @8262732 | `getLvlRewardInfo`：`(r.$lvlRwdCol||{})[classify]` / `$maxLvl` / `$lvlExpCol`，遍历 `c_task_sys_lvl`，`e.id >= o` 截断 | **到达型**：从 1 级遍历到 `$maxLvl` 找第一个未领 |
| @7907119 | `G.ITaskSys = {uid, classify, progress, recvMap, giftRcd, recordMap, expc, lvl, lvlRwds, uTime, cTime}` | `lvlRwds` = 已领等级奖励记录 |
| @8263983 | `_onSyncData: var r=e&&e.taskTot&&e.taskTot.sysMap` | 系统任务数据同步路径 |
| @972219 | `var a=n.lvlItems, s=n.shareId, c=n.sysOpen, l=n.flower` | **升级弹窗只做展示**（奖励已由服务端发放） |
| @972724 | `i.getSysOpenIds(c,1)` + 遍历 `c_lvl` 找 `n>o` 的下一个解锁项 | 展示"升级解锁了什么" |
| @974291 | `e.UT.share(4,{opType:2,id:<lvl>},...)` | 升级分享（`c_share` id=4） |
| @764999 / @765058 | `function d(){var i=e.usrCtrl.d.lvl; ... popUpMgr.pushDlg({type:"UsrLvlUpDlg",dlgData:{lvl:i}})` | 升级弹窗触发（纯 UI） |
| @1916476 | `mo.D.get("c_lvl",f).orderFlower` | **订单位数量由当前等级决定**（等级越高越多） |
| @8320776 / @8320858 | `gs.roadGrow.recv({id})` / `gs.roadGrow.recvBox({idx})` | 成长之路领取 |
| @8174364 | `n.prototype.upgrade=function(...){this.request2("gs.usr.upgrade",{},r)}` | `gs.usr.upgrade` 是**空参数手动升级**接口；三包中 `PUsrLvlUpDlg` 只有 UI 引用，未找到自动化触发点 |
| @7889459 | `c_task_sys_lvl` 在客户端配置表清单中 | 表已随包下发 |

> 注：`orderSatinsNum / orderDecorateNum / palaceOrderNum / dailyTaskPram` 四个字段在客户端 **0 次命中**——它们是**服务端专用配额**（客户端只展示，不参与本地校验），因此不可能构成"客户端侧的高等级限制"。

### 8.3 服务端 / 接口覆盖证据（只读统计）

- 客户端 `gs.*` 接口总数 **772**，`work/automation-game-contract.mjs` 登记 **63**，未覆盖 **709**；其中奖励类约 **166**。
- 未覆盖的等级/签到/氪金类举例：`gs.taskSys.recvLvlRwd`、`gs.taskSys.recvOneKey`、`gs.roadGrow.recv`、`gs.roadGrow.recvBox`、`gs.sign.sign`、`gs.sign.recvGradeRwd`、`gs.vip.recv`、`gs.rchgSum.recv`、`gs.rchgDay.receive`、`gs.battlePass.recvAll`、`gs.taskAch.recvOneKey`、`gs.taskWeek.recv`、`gs.playerBack.*`、`gs.flowerPass.enterFlowerPass`。
- **这些是"自动化覆盖率缺口"，与等级高低无关** —— 补它们不会改变等级拦截，等级拦截也不会因为它们没补而"必须存在"。

### 8.4 代码证据（行号为当前工作树）

| 文件 | 行 | 内容 |
| --- | --- | --- |
| `work/experience-guard-state.mjs` | L832-837 | 首次自动布防（`armedBy: "initial-authoritative"`） |
| 同上 | L838-852 | `observedLevel > ceilingLevel` → `breached = true` |
| 同上 | L884-914 | `getDecision`：`!enabled` → 不拦；`breached` → 拦 |
| 同上 | L223-227 / L254-260 | 重新布防必须 `confirmed` + `expectedStateRevision` CAS |
| 同上 | L859-876 | rearm 只在**下一次权威读取**生效 |
| 同上 | L124-142 | `validateState`（fail-closed 校验） |
| 同上 | L934-945 | `settlement-pending` 未决时不许新动作 |
| `work/experience-settlement.mjs` | L21-25 | `DEFAULT=0.5 / MIN=0 / REMAINING_RATE=0.005` |
| 同上 | L66-87 | `calculateExperienceGuardThreshold` |
| 同上 | L89-114 | `DIRECT / CONDITIONAL / NO_DIRECT` 接口归类 |
| 同上 | L1222-1270 | `evaluateExperienceAction`（`blocked = thresholdPercent>0 && ...`） |
| `work/account-command-gateway.mjs` | L453-481 | `observePersistentAuthority`，`enabled: readThresholdPercent() > 0` |
| 同上 | L483-542 | `throwPersistentLevelBreach`（阈值 0 时直接 return） |
| 同上 | L744-790 | `throwUnexpectedSettlement`（未预期经验止损）—— **不受阈值开关控制**，标志一旦置位就长期生效 |
| 同上 | L803-808 | `persistentIntentRequired` 要求 `readThresholdPercent() > 0` → 阈值 0 时**不写** settlement-pending（结算保护随之关闭） |
| 同上 | L660-688 | `unexpectedSettlement` 置位条件：`classification.kind==="none"`/`"pending"` 却产生经验，或实际经验 > 预测上界 |
| 同上 | L1028-1071 | 请求入口的闸门顺序 |
| `work/inspect-garden-dryrun.mjs` | L874-926 | `summarizeExperienceGuard`（`persistentBlocked = thresholdPercent > 0 && (...)`） |
| `work/system/public/experience-guard-view.js` | L1 / L60-77 | 前端 0.5% 默认值与 `noThreshold` 分支 |
| `work/system/profile-store.mjs` | L38 / L66 / L552-556 | `experienceGuardThresholdPercent` 设置项（默认 0.5） |
| `work/system/server.mjs` | L652-705 | `GET/POST /api/profiles/:id/experience-guard` |

---

## 9. 风险与不确定点

1. **本地配置表偏旧**：`c_flower` 只到 23603（线上 23796），本地 270 表 vs 新版 355 表。本报告涉及的表（`c_lvl / c_task_sys / c_task_sys_lvl / c_task_roadGrow / c_lvlGift / c_open / c_farmLand / c_orderRwd / c_share / c_benefitBox / c_orderFlower`）在两版中**一致**，结论不受影响；但若后续接入新表，需重新核对。
2. **"升级动机"无法从仓库确证**：机制设计初衷（压级/避风控/历史遗留）在代码、配置、文档里都没有明确说明，属于**推断**，已在 5.3 标注。
3. **`gs.taskSys.recvLvlRwd` 未实机验证**：`classify` 参数来源、服务端是否接受超过 `$maxLvl=10` 的档位（11/17 级），需要实机验证才能落到方案 C。
4. **9905 现状**：`breached: true`、`rearmCount: 0`、`stateRevision` 已推进到 70（状态文件 61，garden-status 70）。**任何方案 A/B 都只在"下一次权威等级读取"后生效，不会立刻恢复收益动作。**
5. **本报告全程只读**：未修改 `work/` 任何源码，未做 git 操作，未占用 43722 控制台，未触碰账号凭据。所有探测脚本留在 `runtime/tmp/`（`probe*.mjs`、`level-analysis.mjs`、`offsets*.mjs`、`colmap.mjs`、`lvlflds.mjs`、`contract-gap.mjs` 等），可随时删除。
