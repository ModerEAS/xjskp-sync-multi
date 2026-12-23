# 花架自动选艺/售出：首个最小实机预检方案

- 归属：时间线树 `tree-4d8edd577e4b1db5`，团队任务 `task-142`（`flower-rack-preflight`，只读预检）。
- 预检窗口：2026-12-24 02:43–03:20（Asia/Shanghai）。
- 数据基线：测试号最新状态快照 `updatedAt=2026-12-24 02:03:09`（`runtime/status/<测试号>/garden-status.json`，占位）。
- 性质：**只读预检，方案 Draft**。本次未发游戏/HTTP 请求，未连接或修改账号，未启停控制台，未改代码/配置/业务测试，未提交 Git；只新建本文件。未建分支或 worktree。
- 脱敏：只用「测试号」「主号」、字段名、数量、artId/flowerId 等游戏配置 ID；不写账号标识、昵称、UID、token、cookie、settingsEpoch 实际值及本机绝对路径。
- 证据分级：【快照】= 02:03:09 状态快照；【配置/代码】= 当前激活配置 `work/g-data.970f2.text` 或当前 `work/` 逻辑；【本次复算】= 用当前配置与快照库存导入现有纯函数复算；【未实测】= 服务器是否接受仍未知，不能按已得收益计。

## 0. 一页结论

1. 【快照】测试号两个花架都空着：2 架空位、0 个售卖中、0 个可收；`flowerArtInventory.total=0`，没有可在架花艺。实际自动选艺开关为关（`flowerRackAutoSelectTargetArt=false`），未设置目标花艺（`targetArtId=null`）；所以上一轮花架制作/上架/收取计数全为 0。
2. 【快照/配置】双倍金币未开启（`doubleGoldGate.active=false`、`eTime` 已是 12-23 05:23:25 的过去时间），`collectGoldMultiplier=1`。快照里的 `recommendedArts` 标的是「双倍每架」的理论展示值，**不是当前报价，也不是按库存可做的清单**；不能把 2 倍金额算作收入。
3. 【本次复算】当前库存可无金币/无水/无付费道具做的金币花艺配方有 **10 个**（可做 ≥1 组）。自动选艺（计入当前 6 个居民订单的全额花材占用后）仍会选 **artId 300206**：素蓝青釉瓶 + 黄郁金香 23006 + 紫罗兰 23007 + 紫桔梗 23005，售价 **161 金币/件**，当前库存可做 470 件（39 组）。
4. 【配置/代码】自动路径默认目标是 6 组（72 件）；当前库存若直接打开开关，`makeNeededCount` 会是 **72 件**，不是最小量。建议用现有一次性环境阈值 `FLOWER_RACK_TARGET_GROUPS=2`、`FLOWER_RACK_REQUIRED_ART_COUNT=24` 把首轮压到 **24 件（2 组）**，仍自动选到 300206。
5. 【配置/代码】必须新增最小隔离门 `AUTO_ONLY=flower-rack`：现有 `AUTO_ONLY` 只认 `pearl`，其它值会被当成没设门。门只允许 once（`ACTION=auto-loop`、`MAX_CYCLES=1`），登录同步后只走一次花架线的受限动作，不得调用 `runGardenCycle`、分享、珍珠、订单、收获等其它模块。
6. 【配置/代码】「一次 once 里做完制作并上架」走不通：同一调用内 `makeFlowerArt` 成功后 `makeFlowerArtPendingSync=true`，后续 `sell` 会被跳过「等待花艺库存同步」。所以首轮至少分三次独立进程：**制作(24) → 新登录同步后上架(24) → 等 48 分钟满后收取(2 个花架)**。G2 上架成功后（在等满 48 分钟之前）要改回开关 false，否则满期收取时袋内花艺为 0，会再触发制作 24 件。
7. 【未实测】按 1 倍、24 件全部卖出并成功收款的预期：每组 12 件×161=1932 金币，2 架并行一组=24 件×161=**3864 金币**；花材每件机会成本按代码模型 31 金币（不是实际付款），两组机会成本 744，模型净 3120。**现在一分钱都还没到帐，不能写入已得收入**；金币从 2869 变 6733 只是待验证预期。
8. 首次制作分享是 `shareId=6`、每个 artId 一次：元宝 5 + 水 5 + 金币 1000；默认开、单轮最多 1 次、本地每日最多 5 次。但最新快照只给出 `activeArtCount=5`，没有 `makeList` IDs 或 `sRecvList`；不能判定 300206 是否已激活/已领。**首个门不调用分享**，把分享请求按 0 计；若要加验，必须另设 1 次硬预算并在新账本确认候选后才发（见 §5、§7）。

## 1. 最新测试号状态快照（02:03:09）

### 1.1 运行/资源/花架

| 字段 | 快照值（只列计数/布尔/字段） |
| --- | --- |
| `updatedAt` / `autoOnly` / `statusMode` | 2026-12-24 02:03:09 / `pearl` / `cycle-action` |
| `requestQueue` | `cycleSentCount=8`、`totalSentCount=8`、`minIntervalMs=3000`、`maxRequestsPerCycle=12`；`lastRecords` 8 条：lazySync×3、usrLand.refresh×1、pearl.recvDailyFree×1、pearl.getRecommendList×1、pearl.getHireStateByUids×1、pearlPlace.hire×1 |
| 资产 | 金币 **2869**、水滴 **604**（显示 604/65）、元宝 **1397**、珍珠 **7500**、花坊币 **599**；等级 15，经验 21637/36500 |
| `flowerRack.exists` / 行数 | true / 2（rackId 1、2，均 `empty`，`selling=false`、`collectable=false`） |
| 花架汇总 | `emptyCount=2`、`sellingCount=0`、`collectableCount=0`、`sellPlanCount=0`、`actionCount=0` |
| `summary.flowerRack*` | Action/GoldReceived/MakeAction/Made/Shelved/Failed 全为 0 |
| `targetArt.enabled` / `targetArtSource` | false / `none`；`autoSelectReason` 明写账号设置 `flowerRackAutoSelectTargetArt=false` |
| `targetArtId` | 按 `getTargetArt` 的 `enabled=(configuredArtId!=null)` 反推为 null（`flowerRackTargetArtId` 未设置） |
| 双倍 | `doubleGoldGate.active=false`、`ready=false`、`remainingMs=0`、`collectGoldMultiplier=1`、`collectGoldAddRate=0`；`eTimeText=2026-12-23 05:23:25` 已过期 |
| `flowerArtInventory` | `total=0`、`rows=[]`（没有在袋花艺） |
| `customerOrders` | `total=0`、`pending=0`；`config.artActivationKnown=true`、`artActivationSource=flowerArtTot.flowerArt.makeList`、`activeArtCount=5`、`inactiveArtCount=0` |
| `ordinaryResidentOrders` | `total=6`、`readyCount=4`、`blockedCount=2`（普通居民订单，会进入花架选品的订单压力） |

注意：快照的 `targetArt.vaseOwned=false`、`targetArt.craftableCount=0` 等是**关闭自动选艺时的空占位**，不能当作「没有花瓶」或「没有可做配方」。同快照 `measurements.lastRound.start/end.vases` 显示 3001/3002/3003 各 1 个；本方案以该实测袋数据为准，并在 §3 用 3001、3002、3003 已拥有重新算过候选。下一步实机前仍须用新登录同步重新确认。

### 1.2 花材库存（`measurements.lastRound.start/end` 与 `inventorySorted` 一致；只列 9 个非零）

| flowerId | 名称 | 数量 |
| --- | --- | --- |
| 23001 | 白百合 | 577 |
| 23002 | 康乃馨 | 533 |
| 23003 | 铃兰 | 446 |
| 23004 | 黄百合 | 467 |
| 23005 | 紫桔梗 | **489** |
| 23006 | 黄郁金香 | **484** |
| 23007 | 紫罗兰 | **470** |
| 23011 | 红玫瑰 | 3 |
| 23012 | 雏菊 | 1 |

其余 23008（粉郁金香）为 0；23009/23010/23013/23014/23015/23436 为 0。`inventorySorted` 共 16 条。花瓶 3001 百合瓷韵、3002 素蓝青釉、3003 复古瑰瓶各 1（`measurements`，前后未变）。

### 1.3 首轮前已看到的其它相关计数

- 普通居民订单共 6 单（4 可完成、2 缺材料），其花材需求计入订单压力（§3）。`customerOrders.total=0`，`palaceOrders.exists=false`。
- 最新日志是 02:02:45 起的 `AUTO_ONLY=pearl` 单轮：实际只发 8 个队列请求（4 个启动/登录同步 + 4 个珍珠），无业务异常；之后没有新制作/花架动作。这说明隔离门 + 队列可把运行收在没有其它业务请求的范围里，但**当前只有 pearl 这一种 AUTO_ONLY**。
- 最新快照只反映 02:03:09。之后过时、跨刷新周期的状态、订单/库存都可能变；任何实机前必须重新同步、以新快照重做门内断言；不能直接把上表当实时库存。

## 2. 开关、默认值、上限与自动售出语义

### 2.1 设置键与默认关（两处一致）

| 键 | 默认 | 实际解析 | 证据 |
| --- | --- | --- | --- |
| `flowerRackAutoSelectTargetArt` | **false** | 只有 `=== true` 才开；缺键/字符串/1 都是关 | `work/automation-settings-defaults.mjs:49-54`、`work/system/profile-settings-defaults.mjs:31-38`、`work/automation-settings-normalize.mjs:121-123` |
| `flowerRackTargetArtId` | **null** | 显式 id 优先于自动挑；非空时 `targetArtSource=profile`，不会再自动选 | `work/flower-rack-art-config.mjs:159-188,404-414` |

最新快照的实际值：`flowerRackAutoSelectTargetArt=false`、目标未设（null）。这是**账号持久设置**，不是代码改动。另：自动选艺只控制「制作/上架」；关闭时成熟花架金币仍会被 `autoHandleFlowerRack` 收取，目前没有可收的所以 `actionCount=0`。

### 2.2 只改测试号的开启/回滚路径（以后实机用；本次未发）

1. 实机前停止两账号，确认 `desiredState=stopped`、活动任务 0。**只读** `GET /api/profiles/<测试号>/settings`，记录完整设置规范化 JSON、`settingsEpoch`、`settingsRevision`、`settings.flowerRackAutoSelectTargetArt`、`settings.flowerRackTargetArtId`。上次已知 revision 是 **18**（12-24 02:03 珍珠轮后），本次没有读 HTTP；实机必须重新 GET，不得硬编码。
2. 开启：`POST /api/profiles/<测试号>/settings`（本地控制台带 `x-xjskp-session-token`），请求头 `if-match: "<settingsEpoch>:<settingsRevision>"` 和新的 `x-xjskp-settings-transaction-id`，JSON 请求体只发扁平 patch：`{"flowerRackAutoSelectTargetArt": true}`。**不要同时设 `flowerRackTargetArtId`**；设了就走显式目标，测不到自动选艺。该步本身 0 个游戏请求。
3. 期望回包 `applied`/`committed`/`synced` 成功，`settingsRevision` +1 且 epoch 不变。随后再 GET 规范化 diff：**唯一差异只能是 `flowerRackAutoSelectTargetArt: true`**；`flowerRackTargetArtId` 仍 null，其它设置/主号全部未变（改前/改后做哈希）。若 409（PROFILE_SETTINGS_CONFLICT）或超时：不重试；先 GET 看是否已生效，读不清就停并上报。
4. 完成「制作→上架」后、**等待 48 分钟收取之前**，用重新 GET 到的 epoch/revision 发 `{"flowerRackAutoSelectTargetArt": false}` 恢复原值（必要时再读一次）。这样等满后的收取轮不会因库存 0 又自动制作 24 件。（若首轮失败/超时，也只在 GET 确认当前状态、lead 决定后按同一事务语义回滚；不盲目重发。）
5. 验收：GET settings 回复原值 false、revision 再 +1、epoch 不变、目标 null、其它键不变；主号不得变化。控制台恢复到原始环境（只 `AUTO_HANDLE_MATERIAL_SHOP=0`，没有 `AUTO_ONLY`/测试队列参数/测试阈值）。本项无游戏请求。

### 2.3 有没有每日上限

- **花架自动选艺/制作/上架/收取没有找到任何「每日次数上限」字段或日计数器**。`c_flowerRack` 解出 3 个解锁行 + 1 个全局行：全局只有 `$sellNum=12`、`$sellTime=240`、`$lockTime=240`；`c_flowerArt` 字段只有 `lvl,cOrder,wgt,vase,flowers,sPrice,cPrice,createRwd,artExpAdd,id` 等；`c_gameCfg` 17 个键也没有花架日限。这是「配置/代码未见」，不是服务端绝无隐藏风控。
- 实际约束是容量与目标：当前 2 个花架，每格每组 12 件，售出时长 12×240 秒=**48 分钟/组**；默认目标 6 组=72 件；`flowerRackAutoSelectTargetArt` 过门槛要至少 3 个可持续组（当前 37–39 组，远超）。只有「首次制作分享」另有上限：每 artId 一次、单轮 1 次、本地每日 5 次（见 §3.4）；`c_share[6].limit=999` 是服务端配置的日共享上限，不是 5，本地 5 更严。

### 2.4 自动售出走到哪一步

`autoHandleFlowerRack`（`work/garden-flower-rack-line.mjs:32-244`）按 `summarizeFlowerRackStatus` 生成的顺序执行：先在 `work/flower-rack-state.mjs:180-228` 生成 `collectActions → makeActions → sellActions`。每个可收花架一条 `gs.flowerRack.recvSellMoney {rackId}`；缺料时一条 `gs.flowerArt.makeFlowerArt {vaseId,flowersIds,num}`；再一条 `gs.flowerRack.sellOneKey {sellMap:{rackId:[artId,12]}}`。

- 上架是自动的（开关打开且目标凑满整组、有空位时）；但**制作成功的同一次调用会跳过 sell**：`makeFlowerArtPendingSync=true` 后，`work/garden-flower-rack-line.mjs:82-100` 以「等待花艺库存同步」跳过，`174-175` 设置标记。必须新登录同步（下一轮）才上架。
- 上架不等于到帐：它按 `sellStartTime + 12×240s` 计时，到期后下一轮 `recvSellMoney` 才结算金币。金币倍率按**收取时**的 `collectGoldMultiplier`（当前 1）结算，不按上架时。收取本身没有双倍门槛（双倍只改变到手倍率）。
- `sellOneKey` 一次调用可给最多 2 个空花架各上 12 件（共 24 件），所以首轮只需要 1 条卖出请求。

## 3. 候选配方：用当前库存可免费做哪些、成本与收益

### 3.1 复算口径

读取当前 `work/g-data.970f2.text`（364 表），导入现有纯函数 `buildFlowerRackTargetArtCandidatePool` / `pickDefaultTargetArtId`（没有发任何请求）。库存用快照 `measurements.lastRound.start`（花+花瓶）；`ownedVaseIds=[3001,3002,3003]`；`groupSize=12、sellSeconds=240、sellGldRate=0.45、minSustainableGroups=3`；订单压力用 6 个普通居民订单 `requirements.need` 全额相加。

筛选结果：金币可售且花瓶已拥有候选 **38** 个（按花瓶排除 737 个）；当前库存能做 ≥1 组的有 **10** 个（其余 28 个可持续组=0）；10 个全部可持续 ≥37 组。`c_flowerArt.lvl` 为 3–7，均低于账号 15 级（仍待服务端实机确认首次制作无额外校验）。**无收藏/收藏夹门槛**：代码与配置没有花艺 favorite 字段；不存在独立激活券，首次 `makeFlowerArt` 就是激活（`makeList` 记录做过，`sRecvList` 记录已领首次分享）。

### 3.2 十个可做配方（按模型净收益降序）

| artId | 花瓶 + 花材 | 售价/件 | 每组毛金(1x)=售价×12 | 花材机会成本/件 | 可做件数(组) | 模型净金币/时 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **300206** | 3002 素蓝青釉 + 23006 黄郁金香 + 23007 紫罗兰 + 23005 紫桔梗 | **161** | **1932** | 31 | **470 (39)** | 1950 → 压力后 **1934** |
| 300108 | 3001 百合瓷韵 + 23004 黄百合 + 23005 紫桔梗 + 23007 紫罗兰 | 156 | 1872 | 29 | 467 (38) | 1905 |
| 300205 | 3002 素蓝青釉 + 23006 黄郁金香 + 23007 紫罗兰 + 23003 铃兰 | 156 | 1872 | 31 | 446 (37) | 1875 |
| 300104 | 3001 百合瓷韵 + 23001 白百合 + 23005 紫桔梗 + 23007 紫罗兰 | 150 | 1800 | 29 | 470 (39) | 1815 |
| 300106 | 3001 百合瓷韵 + 23004 黄百合 + 23002 康乃馨 + 23007 紫罗兰 | 150 | 1800 | 29 | 467 (38) | 1815 |
| 300107 | 3001 百合瓷韵 + 23004 黄百合 + 23005 紫桔梗 + 23003 铃兰 | 145 | 1740 | 27 | 446 (37) | 1770 |
| 300102 | 3001 百合瓷韵 + 23001 白百合 + 23002 康乃馨 + 23007 紫罗兰 | 143 | 1716 | 29 | 470 (39) | 1710 |
| 300103 | 3001 百合瓷韵 + 23001 白百合 + 23005 紫桔梗 + 23003 铃兰 | 138 | 1656 | 27 | 446 (37) | 1665 |
| 300105 | 3001 百合瓷韵 + 23004 黄百合 + 23002 康乃馨 + 23003 铃兰 | 138 | 1656 | 27 | 446 (37) | 1665 |
| 300101 | 3001 百合瓷韵 + 23001 白百合 + 23002 康乃馨 + 23003 铃兰 | 131 | 1572 | 27 | 446 (37) | 1560 |

读表说明：

- 「售价/件」是 `c_flowerArt.sPrice=[11,161]` 等金币标价；`每组毛金` 是 1 倍时 12 件售罄的毛收入，**还没扣花材机会成本，更不是已到帐**。模型净金币/时 = (售价−机会成本/件)×12 件×1.25 组/时（48 分钟一组），是代码选品模型。
- 「机会成本/件」是模型按 `c_flower.$sellGld=4500` → `0.45×gld` 向上取整算的直接卖花价值（`work/flower-rack-target-art-inventory.mjs:56-76`），**不是制作时扣除的金币**。
- 制作实际扣：每件 1 朵×3 种花材，金币 0、水滴 0、其它材料 0；`vase` 只是必需已拥有且不消耗（`getRecipe` 的 `stockRequired:false`，本地扣料 `work/garden-flower-rack-line.mjs:16-21` 也只扣花）。所以所有 10 个都是「不花金币/水/元宝/付费道具，只耗现有花材」的配方。
- 订单压力：6 单全额需求为 `{23001:1,23002:3,23003:3,23004:18,23005:8,23006:2,23007:1,23008:6}`（`work/flower-rack-order-pressure.mjs:66-99`，不做「缺口」扣减）。因此 300204/300203/300208/300207 被判严重冲突并跳过；它们也都需要库存 0 的 23008，本来就做不了。300206 只与订单轻微冲突（折扣后 1934/时），仍排第 1；其后是 300205(1869)、300108(1868)、300104(1800)。
- `recommendedArts` 的 5 条（300208/300207/300206/300108/300205，标「双倍每架」4080/3984/3864/3744/3744）是按配置不按库存的推荐展示，且 `getRecommendationGoldAddRate` 恒按 `videoGoldAddRate=1` 展示。当前 `collectGoldMultiplier=1`，双倍未开，所以**不采用这些 2 倍数**。

### 3.3 只选一个配方时的选择

**建议 300206。** 理由：当前库存最多该配方可做 470 件（39 组），单件 161 最高，自动选品计入订单压力后仍排第 1；三种材料各有 484/470/489 朵，库存余量足；所需 3002 花瓶已拥有 1 个且不消耗；`c_flowerArt.lvl=7 < 15`。只跑该配方时 `flowersIds=[23006,23007,23005]`、`vaseId=3002`。

### 3.4 第一次制作分享与激活

- 首次制作分享：`c_share[6].award=[[7,5],[1,5],[11,1000]]` → 水 5 + 元宝 5 + 金币 1000；`gs.usr.share {shareId:6, ext:{opType:1,id:artId}}`。资格是「`makeList` 有该 artId 且 `sRecvList` 没有」；**每个 artId 一次**，不是每天一次。本地还有 `FLOWER_ART_FIRST_SHARE_MAX_PER_ROUND=1`、`DAILY_LIMIT=5`、账本未知不发、本地已尝试不再发。设置 `claimFlowerArtFirstShareReward` 两处默认均为 true（`work/automation-settings-defaults.mjs:94` 等）。
- 最新快照只给 `activeArtCount=5`（`makeList` 计数）；没有列出哪 5 个 ID，也没有 `sRecvList` 数量或首次分享账本字段。本地未跟踪的首次分享尝试账本只有 artId 300302 一条（非 300206）。12-23 01:23 完整一轮日志的首次分享是 `no-candidate, candidates=0, ledgerKnown=true`。**因此不能从最新快照断言 300206 是否已做过、是否首分享可领**；需要新登录同步的新账本。
- 现有完整轮次的首次分享检查发生在该轮制作之前（12-23 日志时序）；即使 300206 是新 art，也是下次完整轮才可能自动补领。**首轮的 `AUTO_ONLY=flower-rack` 门只走花架线，不得顺带调用 `maybeClaimFlowerArtFirstShareReward`**；所以首个最小实机分享请求 = 0，不把 5 元宝+5 水+1000 金币计入收益。若要验证分享，另做带预算的单次门步（见 §5）。
- 激活不是前置消费：客户端 `_isNew` 只标记是否首次制作，仍用同一个 `gs.flowerArt.makeFlowerArt`；`c_flowerArt` 无激活券/收藏/图鉴字段。代价只是首次调用成功会变 `makeList` 计数。服务端对首次制作是否另验等级/花瓶，未有实机回执。

## 4. 建议的首个最小实机流程（本轮只设计，不执行）

### 4.1 先补的新隔离门（实现任务边界，建议一个 Task）

目标：新增 `AUTO_ONLY=flower-rack` 的单次隔离入口，等价于 `AUTO_ONLY=pearl` 的保守做法，但只调用受控的一步花架动作。建议实现边界：

1. **解析器/反保护**：`work/automation-settings-readers.mjs` 新增 flower-rack 的 resolver（可保留 pearl 原逻辑不变）。仅 `AUTO_ONLY === "flower-rack"` 且 `ACTION === "auto-loop"` 且 `Number(MAX_CYCLES) === 1` 才返回 enabled；不满足→登录前抛专用错误且不退回常规整轮。**同时把「未知 AUTO_ONLY 值」改成明确拒绝**：当前 `resolvePearlOnlyAutoLoop` 对非 pearl 一律返回未启用、常规轮也不拦，直接设 `AUTO_ONLY=flower-rack` 会按普通 once 跑整轮，这是必须先补的坑。
2. **入口接线**：`work/inspect-garden-dryrun.mjs` 在既有启动/登录/同步完成、写 `startupReady` 后，若 flower-rack 门启用则进入新的 `runFlowerRackOnlyAutoLoop` 并 return；不得调用 `runGardenCycle`、pearl、mail、收藏、订单、分享、收获、升级等任何模块。并在常规 `runGardenCycle` 入口对 `AUTO_ONLY=flower-rack` 加反向拒绝。
3. **受限动作白名单 + fail-fast**：门用现有 `summarizeFlowerRackStatus` 生成 plan 后先断言，不许把 `autoHandleFlowerRack` 的 catch-后继续（`work/garden-flower-rack-line.mjs:199-229`）原样用作本门默认行为。建议每轮只执行恰好 1 条与阶段匹配的业务动作（收取阶段可最多 2 条，但首条失败/超时必须立即停，不再发第二条）。任何断言不符（选中非 300206、vase/flowerIds 不符、计划带出其它动作、已有可收/售出状态不符）都在发送前抛错退出。
4. **门内允许的接口只有 3 个已存在接口**：`gs.flowerArt.makeFlowerArt`、`gs.flowerRack.sellOneKey`、`gs.flowerRack.recvSellMoney`。它们已在 `work/automation-game-contract.mjs:91-94` 与 `work/experience-settlement-iface.mjs:49-60` 登记，**不新增游戏接口，不改契约/经验归类**。不收不发 `gs.flowerRack.sell`、`recvOneKey`、`gs.usr.share`。
5. **复用已有阈值把首轮压到 24 件**：门启动 env 固定 `FLOWER_RACK_TARGET_GROUPS=2`、`FLOWER_RACK_REQUIRED_ART_COUNT=24`（`work/flower-rack-art-config.mjs:168-179` 已读这两个 env）。纯函数复算确认仍选 300206；`missingForTarget=24`、`makeNeededCount=24`、`sellableGroups=2`。不要改代码默认值 6 组/72 件；不设这两个 env 时直接打开开关会做 72 件（多耗 3 倍花材）。
6. **阶段 env**：建议门要求一个显式阶段（例如 `FLOWER_RACK_ONLY_PHASE=make|sell|collect`），每阶段只允许匹配动作；阶段不传/值未知→登录前拒绝。不要靠「多跑几轮自动循环」补阶段。
7. **单测**（建议新增一个独立测试文件，不动旧默认）：① 未设/其它值行为不变（pearl 测试仍绿），未知 AUTO_ONLY 拒绝；② 非 once/`MAX_CYCLES!=1` 在登录前失败；③ 默认关（不改设置）走门=0 条业务请求、零动作；④ 允许的动作严格白名单，不调用 share/runGardenCycle/pearl；⑤ 预算达到即拒绝发送；⑥ 首个错误/超时不发第二条、不重试；⑦ 目标变为非 300206 时不发。之后再跑语法/typecheck/相关回归。

### 4.2 推荐实机时序（每段都是独立 `once` 进程，进程间两账号 stopped）

| 段 | 动作 | 允许的请求（队列计数） | 单段硬上限 |
| --- | --- | --- | ---: |
| **G0 默认关断言** | 门上线后、**先不改设置**，跑一次 `AUTO_ONLY=flower-rack` once | 启动/登录同步 4（lazySync×3 + usrLand.refresh×1），0 业务 | **4** |
| **G1 开启并制作** | 只把 `flowerRackAutoSelectTargetArt=true`，targetId 留 null；env 目标 2 组=24 件；门跑 make 阶段 | 同步 4 + `gs.flowerArt.makeFlowerArt {vaseId:3002,flowersIds:[23006,23007,23005],num:24}` ×1；计划里的 `sellOneKey` 应被 pending sync 跳过，**不发** | **5** |
| **G2 上架** | 新登录同步确认袋内 24 件，门跑 sell 阶段（自动开关仍 true） | 同步 4 + `gs.flowerRack.sellOneKey {sellMap:{1:[300206,12],2:[300206,12]}}` ×1 | **5** |
| **G3 收取** | G2 成功后立刻用事务恢复 `flowerRackAutoSelectTargetArt=false`；从新状态读 `sellStartTime/remainingMs`，等两格都到期的 48 分钟（建议到点后再等≥60 秒、新同步复核 `remainingMs=0`）；门跑 collect 阶段 | 同步 4 + `gs.flowerRack.recvSellMoney {rackId:1}`、`{rackId:2}` 各 1 | **6** |
| **可选 S：首分享** | **不属于首个最小门**。仅当新同步账本明确 300206 ∈ makeList−sRecvList−已尝试 时，另立一步最多 1 条 `gs.usr.share {shareId:6,ext:{opType:1,id:300206}}` | 同步 4 + share ×1 | **5** |

**总硬上限**：首个最小实机 G0–G3 = **4+5+5+6 = 20 条队列请求**；其中登录同步 16 条、制作 1 条、上架 1 条、收取 2 条、分享 0 条。若把可选分享另做一次独立进程，全轮累计硬上限 **25 条**（分享 1 条）；不把 S 塞进 G1–G3，也不自动连跑。本表不含 WebSocket 建连/登录握手等非 `requestSync` 队列包（02:03 的 `totalSentCount=8` 也只计队列），握手异常同样要停。

### 4.3 为什么不能一格/一轮直着做完

- **同轮制作→上架被代码挡住**（§2.4）：G1 成功后的有效动作只能有 make；如果日志里看到同轮 `sellOneKey`，说明门/实现不符合预期，立即停查。
- **G2 后开关必须恢复 false** 再做 G3：此时花艺库存 0、花材还够 24 件，自动选艺若仍开，`getTargetArt` 会又给 `makeNeededCount=24`，G3 同轮会先收金币又做 24 件，超出最小验证。恢复 false 后 `targetArt.enabled=false`，计划只有 collect。
- G2 后到 G3 前不要跑普通 `once`（会跑整轮）。两次之间只需等待；控制台保持停止。G3 满期前不要发 `recvSellMoney`；若新同步仍显示 `selling` 就再等，不发请求。
- 全部完成后再看是否需要另案把该开关纳入活跃自动化；首个任务**不改默认值**（两处默认仍 false）、不改主号、不把 `flowerRackAutoSelectTargetArt` 永久留 true。

### 4.4 若只验证「自动选艺」而不动花材（更小但没有花架金币收益）

如 lead 想先零消耗验证选择：可先实现只读 plan 模式（门生成 `summarizeFlowerRackStatus` 计划、断言 `targetArtSource=auto/artId=300206/makeNeededCount=24` 后直接退出，不发 make/sell）。这仍需实现门；可放在 G1 前作为 0 业务请求选项（同步 4 计入）。但真正缺项是「自动选艺/售出」，建议不替代 G1–G3，只作为额外预演。

## 5. 请求预算硬上限与前后记录

### 5.1 硬上限怎么落

- 复用现有请求队列策略：`AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS>=3000`、`AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 必须显式设为上表该段的上限（G0=4、G1=5、G2=5、G3=6；S=5）。`work/request-queue.mjs:78-81` 会在 `cycleSentCount>=maxPerCycle` 时先记 `requestQueueBudgetExceeded` 并抛错，**不会发下一条**；`160-178` 是这两个 env 名。门必须拒绝缺失/大于该段上限的配置，不能依赖操作者自律。
- 每段只跑一次 `once`（`ACTION=auto-loop` 恰 1 个周期）；不跑 loop、不排队第二周期。实际计数取新状态快照 `requestQueue.cycleSentCount` 与调用日志的 iface 列表，逐条对预算；任何一项超限或出现不在上表的 iface 都算失败并停。G0 若同步不是 4 条（多/少）也停查，不补发、不重试。
- 02:03:09 的 pearl 轮实测基线是 8 条总请求中 4 条是启动/同步（lazySync×3、usrLand.refresh×1）；本表把它作为新门同样启动链的预算假设。若新门启动请求数实测不同，**以新实测为准并重批预算**，不可硬套。

### 5.2 前后必须记录（原始值只留在未跟踪实机记录；docs 只写脱敏汇总）

| 时点 | 金币 | 23006 黄郁金香 | 23007 紫罗兰 | 23005 紫桔梗 | 300206 库存 | 花架 | 其中待验证 |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 基线 02:03:09 | 2869 | 484 | 470 | 489 | 0 | 2 空 | `flowerArtInventory.total=0`、auto=false、倍率1 |
| G1 后 | 2869（应不变） | 460 | 446 | 465 | 24 | 2 空 | 消耗三种花各 24；`flowerRackMakeActionCount=1`、`madeCount=24`、`shelvedCount=0` |
| G2 后 | 2869（应不变） | 460 | 446 | 465 | 0 | 2 个 `selling`（各 artId 300206×12） | `sellStartTime` 起算 48 分钟；`shelvedCount=24` |
| G3 后 | **6733**（预期 +3864） | 460 | 446 | 465 | 0 | 2 空 | 1 倍、2 次 recv 成功才成立；未到帐前只能记「预期」 |

每段前/后还必须记录并 diff：① 设置快照（`flowerRackAutoSelectTargetArt`、`flowerRackTargetArtId`、`settingsRevision`/epoch、规范化 JSON diff、主号不变）；② 所有非零花材与花瓶计数（3002 应始终 1，不被扣；23001–23004、23011、23012 应不变）；③ `flowerArtInventory.total`、`makeList` 计数/inactiveArtCount、首次分享候选与 `sRecvList` 可得性（快照没有就记「未知」，不猜）；④ `flowerRack.rows` 每格 `rackId/artId/num/selling/collectable/remainingMs/sellStartTime`、`doubleGoldGate.active`、`collectGoldMultiplier`；⑤ `requestQueue` 四个计数（min/max/cycleSent/totalSent）、`lastRecords.iface` 序列、`summary.flowerRack*`、`loopError/failedCount`；⑥ `loopMeasurements.lastRound` 的 `net`（gold、flowers、vases）及经验保护状态。

收益口径：`+3864` 是 `24×161×1`；两组的机会成本模型 744，模型净 3120，但**机会成本不是现金支出**，主营业务仍是花架卖金。不要把 `recommendedArts` 的 2 倍 4080×2=8160、也不要把 72 件的 11592、更不要把首次分享的 5 元宝/5 水/1000 金提前算收益——只有 G3 新快照的金币差和到账回执才算。

### 5.3 失败/超时：落盘、停止、不重试

1. **两阶段写盘**：每段发请求前，先在未跟踪的实机记录里写 `pending`（stage、iface、args 摘要：artId/vaseId/flowersIds/num 或 rackId/sellMap、预算计数、同步后的 before 摘要、时间）；成功后写 `done` 并保存新快照摘要；请求抛错/超时则保留 `pending`，写 `error/uncertain=true` 并退出。不能先当成功再补记。
2. **超时/网络中断/响应缺字段**：该动作视为「结果未知」。**不重发、不换 iface 再试、不自动进入下一段**。同进程直接抛错结束（门层的 catch 不能吞掉后继续第二条动作）。之后只能由 lead 决定做一次只读新登录同步对账；若新状态看不出是否已生效，保持停止并上报，不能靠重试猜。
3. **业务拒绝/失败**：例如 make 返回库存不足或服务端不接受首次制作→立即停，保留 before/after 与实际错误码/字段（脱敏），不降级成别的配方或买材料；sell/recv 失败同理，不跳过失败继续。`REQUEST_QUEUE_BUDGET_EXCEEDED`、`AUTO_ONLY_*` 门断言失败、计划不匹配、自检 `makeNeededCount!=24`/目标非300206、最大请求数错误：均视为硬失败，不重试。
4. **门槛未满足就不发**：G2 前若新同步 `flowerArtInventory.total!=24` 或 `have!=24`，G3 前若 `remainingMs!=0` / 非两格 `collectable`、`doubleGold` 状态与预期不符（如突然 2 倍）、目标/库存已变——停并报告。发前 `getTargetArt` 重新检查，不把 02:03 的值当实时值。
5. **结束态**：无论成功失败，`finally` 断开 ws、停止本段（once 不循环）；确认两账号 `desiredState=stopped`、无活动任务、无遗留 `AUTO_ONLY`/测试阈值 env；如已改设置按 §2.2 回滚到 `flowerRackAutoSelectTargetArt=false`（保留其他原始值）并 GET 校验。只将脱敏计数字段/结论写入 docs，原始完整记录留未跟踪。

## 6. 默认关 / 新功能实机验证顺序（直接回答）

**要先验证，不要先长期开。** 顺序必须是：

1. **代码与单测先绿**：实现 `AUTO_ONLY=flower-rack` 门（§4.1），默认关断言、白名单、失败即停、预算都测到；不改已有默认值。`flowerRackAutoSelectTargetArt=false` 与 `flowerRackTargetArtId=null` 在 `work/automation-settings-defaults.mjs` 和 `work/system/profile-settings-defaults.mjs` 两处保持 false/null，`=== true` 才开的归一化也保持。
2. **G0 实机默认关断言**：门已上线但设置仍为 false，跑一次门：只应有 4 条启动/同步队列请求，`flowerRack.actionCount=0`、`make/sell/recv` 均 0，资产/背包/花架全部与基线一致。没有这一步不能翻开关。
3. **G1–G3 实机**：只改测试号 `flowerRackAutoSelectTargetArt=true`，严格按 §4.2 与 §5 的预算/记录/止损跑；中途任何不符即停，不重试。主号全程不得启动、不得读取后写入、不得变更。
4. **恢复并判定**：G2 后即恢复 false，G3 后确认设置回到原值；记录 real-machine verified 与否。**只有 G0–G3 全部有证据通过，才可以把「花架自动选艺/售出」从未验证改成已验（仅指本轮 300206×24 件路径）；不能顺手改默认开**。是否把测试号长期开或改代码默认，另案由 lead 依据实测收益/风险决定。

## 7. 阻塞、未知与风险（必须带进下一轮）

1. **当前无 `AUTO_ONLY=flower-rack`，现在绝不能直接设它**：`work/automation-settings-readers.mjs:274-310` 只识别 pearl；其它值返回未启用，走普通 once 整轮。必须先落 §4.1 的门并过测试。
2. **直接翻 `flowerRackAutoSelectTargetArt=true` 后点普通 once 也不是最小实验**：会整轮（收获、种植、订单、双倍分享等）全跑；且不会在制作后同轮上架（§2.4）。只允许经新门。
3. **首次制作/服务器接受未知**：`300206` 的 `lvl=7<15`、配置无激活/收藏字段，但服务端是否对首次制作、配方等级、花瓶或该 artId 有未记录校验，未实测。若 make 被拒，保留证据停止，不换成购买花材/付费道具、不把失败当缺激活券。
4. **300206 的激活/首分享资格未知**：快照仅 `activeArtCount=5`，没有 makeList IDs / sRecvList / 分享候选。不能声称 300206 是首次制作；不能把 5 元宝+5 水+1000 金算入预期。若要验，先拿到新鲜账本并单独预算 1 条 share（`shareId=6` 每 artId 一次），本地每天最多 5 次、单轮 1 次。
5. **库存/订单/倍率会变**：02:03 快照已是过去；实机前必须新登录同步并按同口径重算。选品依赖当前 6 个普通居民订单的全额需求与现有库存；若新库存/订单改变，300206 可能不选或 `makeNeededCount` 变。G1 前断言硬编码仅为「当前快照预测」，不是永久规则。
6. **倍率别算错**：推荐展示按 2 倍（`recommendedArts` 的 4080 等）不是当前价；当前 `collectGoldMultiplier=1`、`doubleGoldGate.active=false`。若上架后到收取前突然有双倍（本轮门不会去开），G3 前记录实际倍率，不用预期替代回执。
7. **等待窗口**：G2 成功后到 G3 必须等满 12×240 秒=2880 秒（48 分钟）并新同步确认两格 `collectable`；早发 `recvSellMoney` 会发错请求。等待期间控制台保持停止，不要跑整轮。
8. **快照缺省阅读陷阱**：`targetArt.vaseOwned=false/craftableCount=0` 是开关关闭占位；不可据此说没花瓶/没配方。花架推荐列表不按库存也不按当前倍率。
9. **预算假设**：4 条启动/同步来自 02:03:09 pearl 轮实测；若新门启动链不同（多一条 lazySync 等）会超过 4/5/5/6 硬上限而拒绝执行。此时停、重测基线、重批预算；不默默加预算。登录握手包不在队列计数，另行记录。
10. **最终未验证项**：G0–G3 全未执行，全部为待办；`+3864`、`+3120 模型净`、首次分享 `5 元宝+5 水+1000 金` 对 300206 都还不是已得收益。

## 8. 建议后续任务单（给 lead 排期/分派用）

- **实现任务（唯一代码域）**：`AUTO_ONLY=flower-rack` 单次隔离门 + 阶段白名单（make/sell/collect）+ 现有 `FLOWER_RACK_TARGET_GROUPS=2`/`FLOWER_RACK_REQUIRED_ART_COUNT=24` 预算约束 + 队列硬上限 4/5/5/6 + fail-fast + pending 落盘；测试只新增/改门相关文件，不改花架业务规则/默认值/契约。验收见 §4.1、§6。
- **实机任务（需 lead 另行授权/执行，本预检未做）**：按 §4.2 的 G0→G1→G2→(恢复false)→等48min→G3，共硬上限 20 队列请求；每段前后按 §5.2 记录，失败按 §5.3 停。主号不碰。
- **可选后续**：只用新同步账本确认 300206 的首次分享候选后，另一次 ≤5 请求的单独分享验证（不混入首轮）；以及 300206 重复上架/长期开启的收益与默认值评估。
