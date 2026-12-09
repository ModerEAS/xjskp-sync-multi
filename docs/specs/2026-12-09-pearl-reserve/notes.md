# 珍珠雇佣保留数 100 的取证笔记

Status: Draft（只读取证，未改动任何业务代码）
日期：2026-12-09
取证执行：pearl-reserve-research

---

## 一、一句话结论（给人看的话）

> 「保留 100 张雇佣书才肯雇人」这件事，**在游戏配置里找不到任何依据**——100 这个数字是项目第一天随手写进代码的，没有注释、没有测试、没有提交说明。
>
> 它的实际代价是：**把 100 张雇佣书永久锁在仓库里不动**。100 张书 = 100 次雇佣 = 配置期望 **21,520 颗珍珠**（按已实测的三个坑位算，约 14,700 颗）。
> 这些珍珠如果拿去开秘宝，大约值 **280 ~ 440 元宝**（约 28 ~ 44 元人民币），而且是**白扔**——既不生利息，也不能换别的东西，纯躺仓库。
>
> 更麻烦的是「起步延迟」：新号或低库存号会**连一次都雇不出去**。测试号（9905）今天有 54 张书、有 1 个空位，日志里被这道门槛拦了 **125 次**，一次没雇成；按每天 2 张的收入，还要再等约 **24 天**才能第一次开工。
>
> **建议：默认值改成 0（或 5~10 留一点余量），界面上仍然允许自己调。** 保留量对「长期雇佣速度」其实没有影响（真正的瓶颈是雇佣书收入速度，每天只进 2 张，而 4 个坑位一天能吃 32 次），它唯一的作用就是**白压一笔钱 + 卡住启动**。

---

## 二、取证方法与证据链（可复核）

### 2.1 实解配置（不是估算）

- 静态配置包：`runtime/game-data/versions/35eb7/g-data.35eb7.text`（`findLatestStaticConfigPath({rootDir})` 的当前结果）
- 解码方式：`work/flower-level-config.mjs` 的 `findConfigTable` + `decodeConfigRows`（表名/列名 XOR 解密，密钥取 `table.a`）
- 三份历史配置（`35eb7` / `7eb77` / `fe15e`）**珍珠相关数值完全一致**，说明这不是某次更新改出来的：

```
c_pearl meta: $hireTime=7200, $hireItem=1003, $dailyFree=[1003,2], $manyNum=100, $placeMax=4
c_pearlEvent meta: $gatherCd=180, $pearlId=1006
```

### 2.2 代码坐标

- 默认常量：`work/pearl-state.mjs:21` → `export const DEFAULT_PEARL_HIRE_ITEM_RESERVE_COUNT = 100;`（**该行上下没有任何注释**）
- 使用处：`work/pearl-state.mjs:389,405-408` →
  `hireItemReserveCount = max(0, options.hireItemReserveCount ?? 100)`
  `spendableHireItemCount = max(0, hireItemCount - hireItemReserveCount)`
  `hireCount = min(freePlaceIds, candidates, spendableHireItemCount, maxHires)`
- 两道门槛（珍珠线已从主文件拆出，当前在 `work/garden-pearl-line.mjs`）：
  - `:149` 整轮前置闸 → 记 `pearlHireSkip reason:"hire-item-reserved"`
  - `:203` 逐次雇佣前闸 → 记 `pearlHireSkip reason:"hire-item-reserved-before-hire"`
  - 判定都是 `status.hireItemCount != null && status.hireItemCount <= hireItemReserveCount`
  - 也就是说**必须严格大于保留量**才雇：保留 100 就得有 101 张。
- 默认值同源共 4 处（+1 处前端兜底）：
  - `work/automation-settings-defaults.mjs:36` → `pearlHireItemReserveCount: 100,`
  - `work/system/profile-settings-defaults.mjs:42` → `pearlHireItemReserveCount: 100,`
  - `work/automation-settings-normalize.mjs:164` → `normalizePearlHireItemReserveCount(value, fallback = 100)`
  - `work/system/profile-settings-defaults.mjs:200` → 同名函数 `fallback = 100`
  - `work/system/public/app-queue-views-secondary.js:387` → `reserve: String(profile?.settings?.pearlHireItemReserveCount ?? 100)`
  - 界面文案：`work/inspect-garden-dryrun.mjs:9225/9626/9874/10064`「空闲坑位且雇佣卡大于 N 张时才自动雇佣，始终保留 N 张」

### 2.3 历史考古：100 是第一天就有的

- 仓库共 30 个提交，根提交 `b4e2d75`（2026-12-04，「新增每日任务与福利宝箱自动领取，居民订单按天封顶200单」）**一次性导入了整个项目**。
- `git show b4e2d75:work/pearl-state.mjs` 里已经有 `DEFAULT_PEARL_HIRE_ITEM_RESERVE_COUNT = 100`。
- `git log -S "pearlHireItemReserveCount: 100"` 只命中 `b4e2d75` 一个提交，**没有任何后续提交解释或修改过这个值**。
- 该提交的 message 讲的是每日任务/福利宝箱/居民订单，**一个字都没提珍珠**。
- 结论：**取证不到任何设计依据**。它既不是配置里抄来的，也不是某个 bug 修的，就是写代码时随手给的一个「整数保守值」。

### 2.4 唯一「长得像 100」的配置，其实不是一回事

`c_pearl.$manyNum = 100` 是珍珠相关配置里唯一出现的 100。但客户端只把它用在**图标换态**上（`game.js` @1575882 与 @1454986）：

```js
var r = this._mCfg.$manyNum, a = t.pearlPlaceMgr.canRecvNum;
var c = a > 0 ? (a >= r ? 1 : 2) : 3;   // 1=满图标 2=半图标 3=空图标
```

也就是说：`canRecvNum >= 100` 只是把「收割小车图标」切成满格状态，**不是上限、不是保底、和雇佣书张数毫无关系**。
实测反证：主号 12-07 的状态里三个坑位 `totalRecvNum` 是 **120 / 200 / 120**，早就超过 100 了 —— 之前文档里「$manyNum=100 是每 2 小时珍珠上限」的说法是**错的**。

### 2.5 配置层面全库扫描：根本没有「保留/下限」这个概念

扫描全部 **355 张**配置表的列名后，与「保留量」沾边的只有两处，且都与珍珠无关：

| 表 | 列 | 含义 |
| --- | --- | --- |
| `c_fmlLandLvl` | `stock` | 土地等级对应的库存格数（=6） |
| `c_msgPush` | `reservemsgID` | 推送消息预留 ID |

珍珠线（`c_pearl` / `c_pearlEvent` / `c_pearlDraw` / `c_pearlBag`）**没有任何字段表达「保留多少张不花」**。游戏本身没有这个概念——想雇就雇，客户端按钮唯一的判断是 `UT.checkItemEnough($hireItem, 1)`（够 1 张就雇，不够才弹商店，见 `game.js` @1597296）。

---

## 三、100 张书到底值多少（实解配置 + 账本）

### 3.1 一次雇佣产出多少珍珠

```
$hireTime / $gatherCd = 7200 / 180 = 40 次采集
c_pearlEvent 四档事件（权重合计 10000）：
  id1 wgt=1800 每跳 3~4 珍珠
  id2 wgt=4700 每跳 5   珍珠
  id3 wgt=3000 每跳 6~7 珍珠
  id4 wgt=500  每跳 8~10 珍珠
E[珍珠/跳] = 5.38  →  E[珍珠/次雇佣] = 40 × 5.38 = 215.2（区间 120 ~ 400）
```

客户端公式印证（`game.js` PearlPlaceCtrl 的 `totalRecv` / `canRecvNum` getter）：

```js
totalRecv = Math.floor($hireTime / $gatherCd) * everyMakeNum   // = 40 × everyMakeNum
canRecvNum = max(0, floor((min(now, laborEnd) - (laborEnd - $hireTime)) / $gatherCd) - recvCnt) * everyMakeNum + surplusRecvNum
```

### 3.2 实测：主号 12-07 那次真的雇出去了三个位

从 `runtime/status/2088452519744405/garden-status.json`（2026-12-07 22:40:58）：

| 坑位 | everyMakeNum | totalRecvNum | 实际状态 |
| --- | --- | --- | --- |
| 1 | 3 | 120 | 劳作中（22:30 结束） |
| 2 | 5 | 200 | 劳作中 |
| 3 | 3 | 120 | 劳作中 |

三个位合计 **440 珍珠 / 3 张书**，平均 **146.7 珍珠/张**（这次是低档事件，比配置期望 215.2 低）。
日志 `runtime/logs/2088452519744405/auto-plant-20261207-222606.log` 里 `pearlHireDone` 三条连续成功，`hireItemCount` 从 104 降到 101。

### 3.3 珍珠能干嘛（唯一出口）

- `c_pearlDraw.$drawCost = [1006, 100]`：**100 珍珠开 1 次秘宝**；`$drawNum=[1,10]`（1 连 / 10 连）；`$drawWgt=[[1,1300],[2,8700]]`（平均 1.87 roll/次）
- 秘宝奖池 55 行、权重合计 10000，其中元宝 3 行：`[1,188] w60`、`[1,88] w60`、`[1,10] w243`
  - 口径 A（全局池归一）：E[元宝/次] = 1.87 × 1.899 = **3.55 元宝 / 100 珍珠** → 0.0355 元宝/珍珠
  - 口径 B（按 type 分池归一）：E[元宝/次] = **2.03 元宝 / 100 珍珠** → 0.0203 元宝/珍珠
  - 两种算法差 1.7 倍，**保守用下限**
- 另有 `c_actMerge2Order id=4 cost=[1006]`（田园奇趣活动订单消耗珍珠），但该活动要求主线 `$mainTask` 800001，两个号都远未解锁，暂不计入出口
- `c_pearlBag.$trans = [1,1006,16]`、`$transMax=99`：客户端 0 处引用，语义未证实，**不计入**

### 3.4 换算表

按 100 珍珠 = 2.03~3.55 元宝（1 元宝 ≈ 0.1 元人民币，依 `c_rchg`：6 元 = 63 元宝）：

| 项目 | 珍珠（配置期望 215.2/次） | 珍珠（实测 146.7/次） | 元宝 | 人民币 |
| --- | --- | --- | --- | --- |
| 1 张雇佣书 | 215 | 147 | 3 ~ 8 | 0.3 ~ 0.8 元 |
| **100 张（保留量）** | **21,520** | **14,670** | **298 ~ 764** | **30 ~ 76 元** |
| 54 张（9905 现存） | 11,621 | 7,922 | 161 ~ 413 | 16 ~ 41 元 |
| 68 张（主号曾卡住的值） | 14,634 | 9,976 | 203 ~ 520 | 20 ~ 52 元 |

> 区间下界取「实测低档 + 口径 B」，上界取「配置期望 + 口径 A」。中间值约 **400 元宝 / 40 元**。

### 3.5 每月能进多少书（这才是真瓶颈）

| 来源 | 实解依据 | 速率 |
| --- | --- | --- |
| 每日免费雇佣书 | `c_pearl.$dailyFree = [1003, 2]` | 2 张/天 = 60 张/月 |
| 周活跃任务 | `c_task_week 30260002`(+2) / `30260005`(+5) | 7 张/周 ≈ 30 张/月 |
| 每日活跃礼包（活跃分≥100） | `c_item 953` = 金币5000 + 雇佣书×2 | 2 张/天（有前提） |
| 剧情/主线/NPC 剧情 | `c_storyMainChapter` 38 行 ×5 = 180 张；`c_npcPlot` 47 行合计 270 张 | 一次性，总量约 450 张 |
| 付费礼包 | `c_rchg 144` 30元=100张；`c_shop_item_4 3001/3002/3003` 25/80/160 元宝 | 付费，不计 |

**坑位产能上限**：`$placeMax=4`，单轮 `$hireTime 7200 + $restTime 3600 = 3 小时` → 4 位 × 8 轮 = **32 次/天**。
而免费书收入只有 **2 张/天**（约 3 张含周任务）——**产能是收入的 10 倍以上，瓶颈永远在「书不够」，不在「位不够」**。

这条结论很关键，它推出一个反直觉但重要的事实：
> **保留量不影响长期雇佣速度。** 一旦库存超过门槛，每天进 2 张就雇 2 次，和保留 0 完全一样。
> 保留 100 的唯一代价是：① 那 100 张永久变成死库存；② 从低位爬到 101 张的这段时间，一次都雇不了。

---

## 四、历史账本：已经造成的实际损失（不连账号，只读 status + logs）

### 4.1 两个号的现状

| 账号 | 区服 | 状态时间 | 珍珠 | 雇佣书 | 空位 | 是否过门槛（>100） |
| --- | --- | --- | --- | --- | --- | --- |
| 2088452519744405（主号，生产） | 812 | 2026-12-07 22:40:58 | 2,026 | **104** | 0（3 个在劳作） | 是，刚过 |
| 2088422287159905（测试号） | 881 | 2026-12-08 23:04:26 | 1,000 | **54** | 1 | 否，差 47 张 |

### 4.2 被门槛拦下了多少次

从 `runtime/logs/*/auto-plant-*.log` 逐条统计 `pearlHireSkip` / `pearlHireRetryStop`：

| 账号 | 观测窗口 | 观测时长 | `hire-item-reserved` 次数 | 当时库存 | 成功雇佣次数 |
| --- | --- | --- | --- | --- | --- |
| 2088452519744405 | 12-03 23:08 ~ 12-07 22:26 | ≈15.5 小时（43 次运行） | **52** | 67~68 张 | **3**（仅 12-07 22:26，且是库存涨到 104 才放行） |
| 2088422287159905 | 12-07 22:18 ~ 12-08 22:39 | ≈35.2 小时（30 次运行） | **125** | 2~56 张 | **0** |

主号的对比极其干净：
- 12-03 23:14 库存 68 张 → 拦下；
- 12-04 00:15 领每日免费后 69 张 → 拦下；
- 12-04 01:23 库存 67 张 → 拦下；
- **12-07 22:26 库存 101 张（当天涨上来的，见 4.4）→ 同一轮连雇 3 个位。**

也就是说：**这道门槛在 4 天里唯一放行过 1 次，而且恰好是库存跨过 100 的那一刻。**

### 4.3 少领了多少（两种口径，都写清假设）

主号被拦的 52 次里，每次都有 2~3 个空位（日志字段 `freePlaceIds`）：

- **保守口径**（每次只雇 1 位）：52 × 146.7 ≈ **7,600 珍珠**（≈ 155~270 元宝）
- **上限口径**（按当时空位数，最多 155 次）：155 × 215.2 ≈ **33,400 珍珠**（≈ 680~1,190 元宝）

测试号：状态里只有 **1 个**可用坑位（位 2/3 未解锁，位 4 需月卡），125 次拦截全部因门槛。但受 3 小时一轮限制，35 小时窗口内最多约 11 次：

- 现实口径：11 × 146.7 ≈ **1,600 珍珠**（≈ 33~57 元宝）
- 若不考虑轮次上限：125 × 146.7 ≈ 18,300 珍珠（≈ 372~650 元宝）——**偏乐观，不建议采用**

> ⚠️ 口径必须写清：日志里同一轮循环会重复检测同一批空位，所以「拦截次数」不等于「损失的雇佣次数」。真实上限受「每 3 小时一轮 + 当时空闲位数」约束。**上文已按最保守的可行口径给出区间。**

### 4.4 一个必须如实申报的疑点

主号的雇佣书库存：`12-04 01:23 = 67 张` → `12-07 22:26 = 101~104 张`，**3 天里涨了约 34 张**。
而自动收入只有每日免费 2 张/天（3 天 = 6 张）+ 可能的每日活跃礼包 2 张/天。**剩下约 20 多张来源不明**（日志里没有任何「剧情章节领奖」「礼包开启」的步骤记录）。
**最可能是用户本人登录游戏手动领取的**。这一点无法证实，**本笔记不做归因**，但它意味着：主号之所以能「破百」，靠的不是自动化，而是人工补货。

### 4.5 珍珠实际到账（作为旁证）

`pearlRecvOneKey` 逐次累加：

- 主号：12-03 = 126、12-04 = 816、12-07 = 462，合计 **1,404 珍珠**
- 测试号：**0**（一次 recvOneKey 都没有 —— 因为它一次都没雇成）

测试号那 1,000 珍珠从哪来的？→ 来自 `c_share id=10`「观看视频领珍珠」`award=[[1006,500]]`，日志里 `videoShareClaim shareId=10` **成功 2 次**（12-08 20:58、22:36），**2 × 500 = 1,000**，与状态里的 `pearlCount=1000` 完全对上。
→ 这反证了：**测试号在珍珠采集这条线上产出为 0**，所有珍珠都来自分享，和雇佣毫无关系。

---

## 五、原设计意图：五种可能，逐一排除

按 §18.4「改代码前先证原设计意图」，穷举了所有可能让 100 站得住的理由：

| 可能的设计意图 | 取证结果 | 判定 |
| --- | --- | --- |
| ① 抄配置里的某个 100 | 全库 355 张表，珍珠线唯一的 100 是 `$manyNum=100`，那个只用于切换收割图标 | 不成立 |
| ② 游戏有「库存下限」机制，需要留够 | `c_pearl` 无此字段；客户端雇佣按钮只判断 `checkItemEnough($hireItem, 1)` | 不成立 |
| ③ 防「雇了对方却用护身符顶掉」，白烧书 | 实解确实存在：`c_msgCode 2034`「对方使用护身符抵挡你的雇佣」、`2036`「对方权衡再三，最终还是不愿劳作」、状态字段 `hireFailCnt`。**但**：① 日志里 3 次成功雇佣 `amuletBlocked` 全为 false；② 兜底有 `$hireDefGld=[11,15000]`（被顶掉赔 15,000 金币）；③ 若按这个理由，留 1~2 张就够，**留 100 是 50~100 倍的过度保险** | 部分沾边，量级不成立 |
| ④ 给「田园奇趣」活动订单囤货 | `c_actMerge2Order id=1 cost=[1003]` 确实是唯一一个「雇佣书非雇佣用途」，但该活动解锁条件是 `c_open act_merge2` 的 `$mainTask 800001`；主号当前主线 347，测试号 24 | 远未解锁，即使解锁也只需几张 |
| ⑤ 「囤着以后爆发式雇」 | 反证：坑位产能 32 次/天，书收入 2~3 张/天。**爆发永远用不完**，囤 100 张在数学上毫无收益 | 不成立 |

**结论：没有任何一条能支撑 100 这个量级。最接近的 ③ 也只能解释「留 1~3 张」，解释不了 100。**

---

## 六、建议（供决策，本笔记不实施）

### 6.1 建议改动

| 项 | 建议值 | 理由 |
| --- | --- | --- |
| `pearlHireItemReserveCount` 默认值 | **0**（或 5~10 留极小缓冲） | 无配置依据；100 等价于永久锁死 2.15 万珍珠；留 5~10 已足够覆盖护身符被顶 / 活动订单等一切非雇佣消耗 |
| 界面文案 | 「保留 N 张不花（默认 0）。填 100 相当于把约 2 万珍珠永久锁在仓库，一般不需要。」 | 现状文案只说「始终保留 N 张」，用户无法判断代价 |

### 6.2 必须同时改的地方（否则重演 §18.2「两处默认值不一致」事故）

1. `work/pearl-state.mjs:21` `DEFAULT_PEARL_HIRE_ITEM_RESERVE_COUNT`
2. `work/automation-settings-defaults.mjs:36`
3. `work/system/profile-settings-defaults.mjs:42`
4. `work/automation-settings-normalize.mjs:164` `fallback = 100`
5. `work/system/profile-settings-defaults.mjs:200` `fallback = 100`
6. `work/system/public/app-queue-views-secondary.js:387` 前端兜底 `?? 100`
7. 相关断言测试：`work/inspect-garden-cycle.test.mjs:202`、`work/inspect-garden-cycle.runtime-profile-settings.test.mjs:14` 都把「非法值 → 回退 **100**」写死了，会一并变红（**这是预期的**，改默认值必须同步改断言，但不能降低断言强度）

> 注：`work/inspect-garden-dryrun.mjs` 属单写权文件（§18.7），其中只有**展示/文案**用到该值（`:9225/9626/9874/10064`），逻辑已在 `work/garden-pearl-line.mjs`。改动必须走 patch。

### 6.3 不建议做的事

- **不要**顺手改 `PEARL_MAX_HIRES_PER_CYCLE`（默认 4）——它是单轮上限，和保留量正交，且已实机验证正常。
- **不要**因为「$manyNum=100」就去改那颗 100（那是图标阈值，改它会破坏 UI 表现，且和本问题无关）。
- **不要**在未实机验证前直接把默认值推生产（§18.2 / §18.5）。

---

## 七、未验证项与风险

| # | 未验证项 | 影响 | 建议验证方式 |
| --- | --- | --- | --- |
| 1 | `c_pearlBag.$trans=[1,1006,16]` 与 `$transMax=99` 的语义（客户端 0 引用） | 若它真是「珍珠↔元宝 16:1 兑换」，则珍珠价值要重算（可能高 4~8 倍），本笔记的元宝折算会偏低 | 需连测试号 9905 实测界面，或查服务端配置；**本任务禁止连账号，故未验证** |
| 2 | 主号 12-04→12-07 雇佣书 +34 张的来源 | 决定「人工补货」是否必需；若自动化永远攒不到 101，则保留 100 = 永久零雇佣 | 查用户 12-04~12-07 是否手动登录；查 `runtime/logs` 是否有 `lazySync` 突增记录 |
| 3 | 护身符拦截（`c_msgCode 2034`）是否**真的消耗**雇佣书 | 若消耗，则保留少量（1~3 张）的缓冲理由成立；若被顶掉不消耗书（还赔 15,000 金币），则保留量可以无条件降到 0 | 需实机触发一次（用测试号找一个开了护身符的目标），**本任务禁止连账号** |
| 4 | `c_pearlEvent` 四档事件是「每次雇佣固定抽一次」还是「每跳独立抽」 | 影响 215.2 这个期望值。实测三个位 everyMakeNum = 3/5/3（对应事件档），支持「每次雇佣固定一个档」 | 已有 3 个样本支持固定档，但样本量小（n=3） |
| 5 | 元宝折算汇率 | 本笔记按 `c_rchg` 6 元 = 63 元宝 ≈ 1 元宝 0.1 元估算，首充档有赠送，实际到账汇率略有差异 | 仅供参考，不影响「该不该降」的定性结论 |

### 风险提示

- **只读取证，未改一行代码**。本笔记所有结论若不实施，不影响当前生产行为。
- 若最终决定把默认值改成 0：**已有用户存档里存的值不会被自动改掉**（profile 里已落盘的是该账号自己的值），所以这条改动只影响「新账号 / 从未设置过的账号」。要让老账号也受益，需要写一次性迁移，且迁移本身属于「改用户数据」，须单独评估。
- 主号当前库存 104 张，一旦按 0 或 10 跑，会**立刻把 90~100 张书集中用掉**（4 个位 × 8 轮/天，约 2~3 天烧完），期间请求量会明显上升。按 §18.3 防封号纪律，**建议改默认值后先只对测试号放开，观察 1~2 天再推主号**。

---

## 八、复核命令（任何人都能重跑）

```powershell
# 1) 看默认值分布（应命中 4~6 处）
Select-String -Path work\*.mjs, work\system\*.mjs, work\system\public\*.js -Pattern 'pearlHireItemReserveCount'
Select-String -Path work\*.mjs -Pattern 'DEFAULT_PEARL_HIRE_ITEM_RESERVE_COUNT|fallback = 100'

# 2) 看历史（应只命中根提交 b4e2d75）
git log -S 'pearlHireItemReserveCount: 100' --oneline

# 3) 实解配置
node -e "import('./work/flower-level-config.mjs').then(async m=>{const fs=await import('node:fs');const p=(await import('./work/static-config-path.mjs')).findLatestStaticConfigPath({rootDir:process.cwd()});const raw=JSON.parse(fs.readFileSync(p,'utf8'));const d=(t)=>m.decodeConfigRows(m.findConfigTable(raw,t),t);console.log(d('c_pearl').find(r=>r.id===-1));console.log(d('c_pearlEvent'))})"

# 4) 看拦截次数
Select-String -Path runtime\logs\*\auto-plant-*.log -Pattern 'hire-item-reserved' | Measure-Object -Line
```

---

## 九、给 lead 的一句话

> 已经查清：100 这个默认值**在游戏配置和代码历史里都找不到任何依据**，是项目第一天随手写的。
> 按实解配置换算，它等于把约 **2.15 万珍珠（≈ 300~760 元宝）永久锁死**；按已实测的三个坑位算约 **1.47 万珍珠（≈ 280~300 元宝）**。
> 它在 4 天里唯一放行过一次（主号库存破 100 的那一刻），测试号则是 **125 次全拦、0 次雇佣**。
> **建议默认值降到 0（或 5~10），界面上继续可调**；但改动要同步 5 处默认值 + 1 处前端兜底 + 2 处断言测试，且按 §18.5 必须先只对测试号实机验证。
> 本次为**纯只读侦察，未改任何业务代码**。

---

## 十、落地记录（2026-12-09，pearl-default-change）

### 10.1 决策与口径

- **默认值 100 → 5**；**判定逻辑一行未动**（两道闸、`getAutoPearlActions`、cyclic-note 目标模式仍按原样）；
- **不做数据迁移**：已落盘 profile / runtime 里已有的值原样保留，老账号不会自动受益（这是故意的）。
- **为什么是 5 不是 0**：护身符顶掉是否消耗雇佣书尚未实机验证，留 5 张做极小缓冲，避免 0 触发未预料的边缘行为；
- **为什么不做迁移**：主号当前库存 104 张，改后 2~3 天会集中烧掉 90~100 张、请求量上升（见第七节风险提示）；何时放开由用户自己决定，且改用户已落盘数据须单独评估。

### 10.2 源码改动（4 处默认值 + 1 处前端兜底 + 1 处界面文案）

| 文件 | 改动 |
| --- | --- |
| `work/automation-settings-defaults.mjs:40` | `pearlHireItemReserveCount: 5,`（原 100）+ 依据注释 |
| `work/system/profile-settings-defaults.mjs:45` | `pearlHireItemReserveCount: 5,`（原 100，与上一层同口径） |
| `work/automation-settings-normalize.mjs:164` | `normalizePearlHireItemReserveCount(value, fallback = DEFAULT_PROFILE_SETTINGS.pearlHireItemReserveCount)`（原 `fallback = 100`） |
| `work/system/profile-settings-defaults.mjs:203` | 同名函数同上，改为引用本模块 `DEFAULT_PROFILE_SETTINGS`，避免再出现「两处写死」 |
| `work/pearl-state.mjs:25` | `DEFAULT_PEARL_HIRE_ITEM_RESERVE_COUNT = 5`（原 100）+ 同源注释 |
| `work/system/public/app-queue-views-secondary.js:387` | 前端兜底 `?? 5`（原 `?? 100`） |
| `work/system/public/queue-dashboard-cards-secondary.js:171` | 界面文案「默认保留 5 张，按账号独立保存」（原 100） |

> 两个 normalizer 的 fallback 现在指向各自模块的 `DEFAULT_PROFILE_SETTINGS`，以后改默认值只需改常量，不会再出现「默认值写了三遍、漏改一处」的事故。

### 10.3 同步改的测试断言（只改「新默认值」相关期望，未降低断言强度）

| 文件 | 改动 |
| --- | --- |
| `work/system-profile-settings-client.test.mjs` | 默认值映射 100 → 5 |
| `work/system-process-manager.test.mjs` | 全量默认快照 100 → 5 |
| `work/cyclic-note-flow.test.mjs` | 用例里的保留量 100 → 5（仍远大于 3 张书，语义不变） |
| `work/inspect-garden-cycle.runtime-profile-settings.test.mjs` | 「非法值回退」期望 100 → 5 |
| `work/inspect-garden-cycle.pearl-and-harvest.test.mjs` | 「默认保留」用例：书数 100 → 5、规则文案 /greater than 5/、用例名同步 |
| `work/system-profile-store.test.mjs` | 默认值/旧档案回退 100 → 5，用例名 "one hundred" → "five" |
| `work/system-profile-store-persistence.test.mjs` | 5 处持久化默认快照 100 → 5 |
| `work/system-profile-settings-service.test.mjs` | no-op 补丁 100 → 5（必须等于默认值才仍是 no-op）；回滚后快照 100 → 5 |
| `work/system-profile-settings-v2-store.test.mjs` | 回滚快照 100 → 5 |
| `work/system-profile-settings-transaction-state.test.mjs` | seed 的 RESERVE 100 → 5（与默认值一致，否则中间快照会被判为服务端回退） |
| `work/system-runtime-settings-v2.test.mjs` | 发布后规范化 100 → 5 |
| `work/system-server-api-runtime.test.mjs` | 新建档案默认 100 → 5 |
| `work/system-server-start-settings.test.mjs` | 默认设置全量 deepEqual 100 → 5 |
| `work/pearl-state.test.mjs` | 「默认保留」用例改为 5/6 边界；「保留 6 张」用例改为显式传 `hireItemReserveCount: 6`（原来隐含依赖默认值 > 6） |

### 10.4 验证结果（2026-12-09 实测）

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck`（= `node tools/typecheck.mjs`） | ✅ 致命 0 处 / 基线 0 条目（注：本机 PATH 无 node，需先把 `bin\node` 加进 PATH，否则 npm 脚本里的 `node` 找不到；直接 `bin\node\node.exe tools/typecheck.mjs` 同效） |
| `node --check`（20 个改动文件） | ✅ 全部通过 |
| `node --test "work/system-profile*.test.mjs"` | ✅ 213 通过 / 0 失败 |
| `node --test work/inspect-garden-cycle.runtime-profile-settings.test.mjs` | ✅ 10 通过 / 0 失败 |
| `node --test work/cyclic-note-flow.test.mjs` | ✅ 11 通过 / 0 失败 |
| 附加：server/runtime/process-manager 设置组 6 个文件 | ✅ 51 通过 / 0 失败 |
| 附加：珍珠线 + 时间权威（pearl-state、pearl-hire、pearl-sync-water、pearl-and-harvest、time-authority） | ✅ 除 1 条改动前基线即红（见下）外全部通过 |
| 附加：控制台 UI（public-app / queue-dashboard / ui-copy） | ⚠️ 122 通过 / 2 失败（均为改动前已红的并行拆分遗留，见下） |

**改动前基线即已红（与本次改默认值无关，未处理）**：
1. `work/inspect-garden-cycle.pearl-and-harvest.test.mjs` → 用例 "runGardenCycle rechecks free speed-up after mid-cycle actions even without watering"（改动前单独跑即红）；
2. `work/system-queue-dashboard-renderers.test.mjs` → 用例 "T5 connects ordinary contents, cyclic note, and team archives to keyed renderers"，报 `docs/specs/2026-08-03-console-static-structure-incremental-updates/tasks.md` ENOENT（文档路径缺失，非本次改动）；
3. `work/system-ui-copy.test.mjs` → 用例 "console moves the editable experience guard fields into the automation card without duplication"，期望 `record.input, "disabled", view.inputDisabled` 单行文本，实际拆分后的文件是跨行写法（并行拆分遗留）；
4. `work/level-reward-state.test.mjs` → 用例 "dryrun wiring keeps the module imported…"，期望 dryrun 里仍写死等级奖励默认值，实际已按拆分搬到 `automation-settings-defaults.mjs`（并行拆分遗留）。

### 10.5 `work/inspect-garden-dryrun.mjs` 检查结论（单写权文件，未改动）

- **dryrun 里没有硬编码 100**：它在 `:384~393` 从 `automation-settings-defaults.mjs` 导入 `DEFAULT_PROFILE_SETTINGS`，在 `:8936` 用 `getPearlHireItemReserveCount()` 取值，只在 `:9225 / :9626 / :9874 / :10064` 的展示文案里引用该变量。
- 因此改默认值后 dryrun 自动显示 5，**不需要给 dryrun 写 patch**。

### 10.6 明确没有动的东西

- 判定逻辑：`work/garden-pearl-line.mjs` 两道闸、`pearl-state.mjs getAutoPearlActions`、`cyclic-note` 目标模式（保留量按 0 处理）—— 一行未改；
- 数据迁移：没有迁移脚本、没有批量改写已落盘 profile；
- 历史取证文档（`docs/specs/2026-12-08-yuanbao-coverage/spec.md`、`docs/specs/2026-12-08-default-skip-audit/spec.md`）里的「100」是当时状态的记录，保留不改（AGENTS §5：不追改历史 spec，以本节为准）；
- `work/fixtures/public-app-test-harness.mjs:438` 的 100 是 UI 测试 mock 数据（不是默认值来源），未动；`work/system-profile-start-coordination.test.mjs:45` 等显式传入的 100 是测试自选值，未动。

### 10.7 后续建议

1. 按 §18.5 用测试号 9905 实机验证：库存 6 张时应能雇 1 次、5 张时应被拦（日志 `reason:"hire-item-reserved"`）；只跑 once、请求间隔 ≥3 秒。
2. 主号放开需要用户在控制台把保留量改小（本次不迁移）；观察 1~2 天请求量再决定是否推广。
3. 上面 4 条「改动前已红」的用例属于并行拆分作业的遗留，需由对应拆分执行者处理。

