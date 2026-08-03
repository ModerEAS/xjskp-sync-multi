# xjskp 自动化维护说明

## 目录与绿色包规则

- 顶层保留三套自动化绿色包：`xjskp-auto-system`、`xjskp-auto-system-win10` 和 `xjskp-sync-multi`。
- `xjskp-sync-multi` 是 node+worker/multi-account 正式包，允许独立开发、调试、运行和进入 `master`；不得覆盖同步到另外两套包，除非用户明确要求。
- `xjskp-auto-system` 和 `xjskp-auto-system-win10` 保持原有开发包/Win10 包配对关系；只有任务明确指向这两套包时，才在它们之间同步同套逻辑。
- 外层目录只保留必要元文件、原游戏代码/游戏数据、`AGENTS.md`、`冯安雁.txt`、`肖寻菡.txt` 和三套正式绿色包。
- `冯安雁.txt`、`肖寻菡.txt` 只确认存在并保留，不读取、不改写、不复制进 Win10 包，除非用户明确要求。
- 清理目录前必须解析绝对路径，确认删除目标仍在预期目录内；不得删除 `.git`、`.gitignore`、`AGENTS.md`、三套正式绿色包、保留 txt 或明确的原游戏代码。

## 启动与控制台入口

- 硬性规定：所有启动脚本必须保持黑色控制台窗口可见，不允许使用 `-WindowStyle Hidden`、`windowsHide: true` 或其他隐藏窗口方式启动控制台服务；关闭该窗口即视为停止本地控制台服务。
- 控制台页面每 `5` 秒轮询一次账号状态、经验值、任务运行态和队列摘要；前端轮询在 `work/system/public/app.js`。
- 本地控制台默认端口 `43720`，可用 `XJSKP_SYSTEM_PORT` 覆盖。
- 默认最多 `3` 个账号同时运行，可用 `XJSKP_MAX_PARALLEL_TASKS` 覆盖。
- `启动循环`：启动持续自动化循环，允许只读刷新和收益动作，但所有收益动作受经验保护、登录态、配置开关、资源门槛约束。
- `执行一轮`：只执行一轮完整自动化循环；保护状态下不得启动收益动作。
- `停止任务`：停止当前运行进程；经验保护触发时也会主动停止收益型进程。
- `只查订单`：只读入口，只刷新订单/状态，不执行收益接口；经验保护状态下仍可用。
- `刷新`：只读刷新控制台状态；经验保护状态下仍可用。
- 经验保护阻断时，`启动循环`、`执行一轮`禁用；`停止任务`、`只查订单`、`刷新`保持可用。

## 循环调度

| 项目 | 默认值 | 覆盖变量 | 规则 |
| --- | ---: | --- | --- |
| 自动循环睡眠 | `30-58` 秒随机 | `LOOP_INTERVAL_MIN_SECONDS`、`LOOP_INTERVAL_MAX_SECONDS` | 每轮执行完后睡眠，最小值强制不低于 `10` 秒。 |
| 固定循环睡眠 | 未启用 | `LOOP_INTERVAL_SECONDS` | 设置后改为固定间隔，最小 `10` 秒。 |
| 等待期状态刷新 | `5` 秒 | `STATUS_REFRESH_INTERVAL_SECONDS` | 循环睡眠期间刷新状态、经验和状态文件；设置 `<=0` 可关闭等待期状态刷新。 |
| 在线心跳 | `60` 秒 | `ONLINE_HEART_TICK_INTERVAL_SECONDS` | 最小 `10` 秒，接口为 `gs.usr.heartTick`。 |
| 顾客订单等待期生成重试 | `30` 秒 | `CUSTOMER_ORDER_GEN_DURING_WAIT_RETRY_SECONDS` | 仅在顾客订单自动处理开启、服务端下一生成时间到点后重试。 |
| WebSocket 重连等待 | `30` 秒 | `WS_RECONNECT_RETRY_SECONDS` | 请求超时后重连、重新登录、刷新土地。 |
| 公会土地主动扫描 | `15` 分钟 | `FML_LAND_SCAN_INTERVAL_SECONDS` | 最小 `60` 秒；若缓存状态已可收获，则跳过间隔立即复核。 |

自动循环没有珍珠、花架、材料商城等独立子定时器；这些任务都是“每一轮循环检查一次”。因此珍珠收集/雇佣的实际检查频率是“本轮执行耗时 + 循环睡眠”，默认约为每轮结束后再等 `30-58` 秒。

## 只读动作

保护状态下允许继续执行只读动作：

- 登录态检查、WebSocket 连接、区服登录、心跳。
- 土地刷新、订单刷新、公会土地状态刷新、材料/库存状态刷新。
- `orders-status` 订单检查。
- 状态 JSON/HTML/Markdown 写入。
- 控制台摘要、风险区、队列摘要刷新。

## 经验保护

- 经验保护只有一个触发条件：`remainingExp <= 2000`。
- `progressPercent` 只用于展示，不能参与阻断判断。
- 当前经验优先读取 `$usrTot.data.lvlExp`；服务端 item id `2` 必须合并到 `lvlExp`。
- 经验合并来源包括 `$usrTot.data.bag[2]`、`$usrTot.itemAddChg.itemMap[2]`、`itemAddRcdList`、`oi.bi[2]`、`oi.bd[2]` 等。
- 升级所需经验使用当前等级对应的 `c_lvl[level].exp`；服务端直接给出 `nextExp/requiredExp` 等字段时可作为当前等级升级目标。
- 每个可能产生收益或经验的接口执行前，必须先用 `gs.usr.lazySync` 实时刷新经验。
- 实时刷新失败或经验仍未知时，本次收益动作必须跳过，并写 `experienceGuardActionSkip`；这不是“距离升级保护”，但不能冒险使用旧经验继续执行。
- 刷新后如果 `remainingExp <= 2000`，写入 `experienceGuardActionSkip` 和 `experienceGuardStop`，更新 `garden-status.json.experienceGuard` 和 `summary.experienceGuard`，当前收益型循环以 `experience-guard` 原因退出。
- 保护文案使用“经验保护：距离升级 X，已停止收益类自动任务”。

经验保护数据形状：

```js
experienceGuard: {
  thresholdRemainingExp: 2000,
  known: true,
  blocked: true,
  level,
  currentExp,
  requiredExp,
  remainingExp,
  progressPercent,
  reason: "remaining-exp-threshold",
  reasonText: "经验保护：距离升级 1800，已停止收益类自动任务"
}
```

## 收益动作统一门禁

以下动作全部属于收益动作，执行前必须实时刷新经验，并受经验保护阻断：

- 土地：免费加速、收获、种植、浇水。
- 公会/家族土地：收获。
- 订单：丝绸订单、建材订单、普通居民订单、宫廷订单、顾客订单提交/领取、顾客花艺制作、顾客拒单。
- 主线：可领取主线任务奖励。
- 花架：收取金币、制作花艺、上架售卖。
- 珍珠：每日免费领取、珍珠位领取、雇佣。
- 材料商城：购买。
- 水车：领取水滴。
- 免费水/挑水工：领取水滴。

阻断日志统一使用 `experienceGuardActionSkip`，至少包含动作名、接口名、当前经验进度、剩余经验、阈值和原因。

## 单轮循环顺序

每轮 `runGardenCycle` 固定按以下顺序执行：

1. `gs.usrLand.refresh` 刷新土地和主状态。
2. `gs.usr.heartTick` 发送在线心跳。
3. 创建经验保护门禁包装器；后续收益接口全部走实时经验刷新。
4. 对 `59` 秒内成熟的土地执行免费加速，变量 `FREE_SPEEDUP_SECONDS` 可覆盖。
5. 收获成熟土地；每块成熟土地逐个调用 `gs.usrLand.harvest`。
6. 处理丝绸/建材特殊居民订单。
7. 处理普通居民订单。
8. 处理宫廷订单。
9. 处理顾客订单。
10. 按间隔处理公会/家族土地。
11. 处理花架。
12. 处理珍珠。
13. 处理材料商城。
14. 判断并领取水车。
15. 判断并领取免费水/挑水工。
16. 先浇已有“已种未浇”土地组。
17. 再按整组空地补种，并立即浇完该组。
18. 补种/浇水后做免费加速和收获复核。
19. 领取可领取主线任务奖励。
20. 写入状态 JSON/HTML/Markdown 和循环摘要日志。

## 土地、水滴、种植、浇水

| 项目 | 默认值 | 覆盖变量 | 规则 |
| --- | ---: | --- | --- |
| 土地组大小 | `16` 块 | 不覆盖 | 从土地 id `1001` 开始每 16 块一组，最后一组可不足 16。 |
| 土地组基准 id | `1001` | 不覆盖 | 用于计算组号、组起止 id。 |
| 同组成熟窗口 | `60` 秒 | 不覆盖 | 当前或预测成熟跨度超过 60 秒时跳过补种。 |
| 补种水滴阈值 | `16` | `PLANT_WATER_REFILL_THRESHOLD` | 实际执行以当前候选组土地数为准，最后不足 16 的组按实际数判断。 |
| 水滴自然上限 | 当前账号 itemExt，默认展示 `65` | 游戏数据 | 水滴 item id 为 `7`，默认恢复 `1` 滴/`120` 秒。 |
| 自动浇水开关 | 开启 | `AUTO_WATER=0` | 关闭后不浇水。 |

- 自动补种只能选择整组空地；同组存在已种、成长、成熟或混合花种时，不允许补一部分空地。
- 种植、已种未浇整组浇水、水车领取、免费水/挑水工领取的水滴门禁，只能使用本轮服务器快照当前可用水滴：服务器返回的 `$usrTot.data.bag[7]`、`$usrTot.usr.bag[7]`、`$usrTot.oi.bd[7]` 等绝对基数，加同一服务器快照中的 `$usrTot.data.itemExtMap[7]` 恢复参数计算出的当前可用数。
- 如果 `gs.usr.lazySync` 返回稀疏同步且不含水滴字段，不能把本轮已有服务器水滴快照降级为 `unknown`；可继续使用该快照，并把来源标记为 `merged-authoritative-snapshot`。
- 本地缓存、脱离服务器 `itemExtMap[7]` 快照的自然恢复推算、本地扣减、局部合并增量、`itemAddChg` 增量、`oi.bi/oi.bo` 增量、水车增量和免费水增量都不能单独作为种植、浇水或领取补水的依据。
- 如果局部同步后水滴不足，但本轮没有服务器快照水滴确认不足，必须记录等待并跳过收益动作；局部同步不足不能领水，必须等待服务器快照水滴确认不足后才可领取水车或免费水。
- 补种一组前，水滴数量必须大于等于该组实际土地数；不足则整组跳过，记录 `plantLandGroupSkip` 或 `plantEmptySkip`，原因 `waiting-water-for-land-group`。
- 已种未浇土地也按组处理；水滴必须足够浇完该组全部 seeded 土地，不足则记录 `waterSeededGroupSkip`，原因 `waiting-water-for-seeded-land-group`。
- 自动化不得主动半组种植或半组浇水。
- 当前实现种植整组时逐块调用 `gs.usrLand.plant`，不使用批量回退；种完后刷新土地，再逐块调用 `gs.usrLand.water` 浇完该组。
- 如果服务端在单块接口中途返回水滴不足，立即停止当前 pass，修正本地水滴计数，并等待下一轮重新判断。
- 选花规则：先满足宫廷订单缺花，再按已拥有花朵库存数量从少到多，再按 `flowerId` 从小到大；可用 `FLOWER_ID` 强制指定。

## 水车

| 项目 | 默认值 | 覆盖变量 | 规则 |
| --- | ---: | --- | --- |
| 自动水车开关 | 开启 | `AUTO_HANDLE_WATERWHEEL=0` | 关闭后不进水车。 |
| 单轮最多领取 | `8` 桶 | `WATERWHEEL_MAX_RECEIVES_PER_CYCLE` | 防止一轮无限领取。 |
| 每天最多领取 | `60` 桶 | 游戏配置 `$bucketGetMax` | 当前配置为 60。 |
| 水桶存在上限 | `8` 桶 | 游戏配置 `$bucketExistMax` | 当前配置为 8。 |
| 每桶水滴预期范围 | `3-7` 滴 | 游戏配置 `$bucketWaterNum` | 当前静态配置普通桶范围为 3-7；只用于展示和差值诊断，不作为服务器快照失信依据。 |
| 生成间隔 | `30` 秒 | 游戏配置 `$bucketCreateCd` | 当前配置为 30 秒。 |
| 同步轮询 | `5` 次，每次 `1000` ms | `WATERWHEEL_SYNC_POLL_ATTEMPTS`、`WATERWHEEL_SYNC_POLL_INTERVAL_MS` | 领取后等待水滴/桶状态同步。 |
| 背包同步轮询 | `2` 次，每次 `500` ms | `WATERWHEEL_INVENTORY_SYNC_POLL_ATTEMPTS`、`WATERWHEEL_INVENTORY_SYNC_POLL_INTERVAL_MS` | 防止背包旧快照覆盖新水滴。 |

- 只有存在可补种或已种未浇土地组，且服务器快照水滴 `waterDropTrust === "authoritative"` 并确认 `serverWaterDropCount < requiredWaterCount` 时，才考虑领取水车。
- 服务器快照水滴未知时记录 `waterRefillSkip`，原因 `waiting-authoritative-water-drop-before-refill`，不领水桶、不种植、不浇水。
- 下一桶是视频桶时不调用跳过或领取，保留视频桶。
- 领取后如果水滴未同步但桶计数已变化，记录 `waterDropSyncPending`，本轮不依赖这笔未确认水滴继续种植。
- 领取后必须再次刷新并确认服务器快照水滴；稀疏 `gs.usr.lazySync` 只能保留本轮服务器快照，不能用水车增量推算补足，未确认快照水滴足够前不能进入种植或浇水。
- 水车领取后若服务器快照水滴差值超出当前静态配置预期范围，记录 `waterwheelWaterDeltaOutOfExpectedRange`；该日志只表示差值超出预期，不能否定 `lazySync` 或 `usrLand.refresh` 返回的服务器快照。
- 水车领取后如果 `lazySync` 稀疏或只有 `itemAddChg`/本地合并增量，必须在同一已登录会话内额外调用一次只读 `gs.usrLand.refresh` 复核服务器快照；只有复核得到服务器快照水滴时，才可继续领取、种植或浇水，否则继续等待权威快照。

## 免费水/挑水工

| 项目 | 默认值 | 覆盖变量 | 规则 |
| --- | ---: | --- | --- |
| 自动免费水开关 | 开启 | `AUTO_HANDLE_FREE_WATER=0` | 关闭后不领取。 |
| 水滴阈值 | `16` | `AUTO_FREE_WATER_THRESHOLD` | 只有本轮土地组需要补水且水滴低于阈值时才领。 |
| 时间窗口 | `11:00-14:00`、`17:00-21:00` | 游戏配置 `$freeWaterTime` | 当前每天 2 次。 |
| 每次水滴 | `30` 滴 | 游戏配置 `$freeWaterNum` | item id 为 7。 |
| 每天最多 | `2` 次 | 时间窗口数量 | 每个窗口最多领一次。 |

- 不处理补领、广告、分享或其他消耗元宝的补领逻辑；当前配置补领成本为 `[1,5]`，自动化不使用。
- 免费水和水车一样，只服务于“需要整组种植/浇水”的补水场景；领取前也必须先确认服务器快照水滴不足。
- 局部同步不足不能领取免费水，必须等待服务器快照水滴确认不足；领取后也必须再次刷新确认，稀疏同步不能用免费水增量推算补足，未确认足够前不种植、不浇水。

## 丝绸/建材特殊居民订单

| 项目 | 默认值 | 规则 |
| --- | ---: | --- |
| 自动开关 | 开启，`AUTO_SUBMIT_SPECIAL_ORDERS=0` 关闭 | 关闭后不提交。 |
| 丝绸每日上限 | `120` | 计数类型 `109`，优先用右下角弹窗 `cntMap`，减 1 后作为已完成数。 |
| 建材每日上限 | `120` | 计数类型 `116`，优先用右下角弹窗 `cntMap`，减 1 后作为已完成数。 |
| 居民订单板触发点 | `50`、`100` | 特殊订单会避免把居民订单板总数推进到 50/100，因此停在 `49`、`99` 前。 |

- 只提交 ready、非视频、非广告的丝绸/建材订单。
- 订单状态缺失时可用经营统计兜底，但不能用订单自身 `finishCnt` 自增。
- 如果一个特殊订单提交失败且本轮还没产生计数变化，可尝试另一个特殊订单作为 fallback。

## 普通居民订单

| 项目 | 默认值 | 规则 |
| --- | ---: | --- |
| 自动开关 | 开启，`AUTO_SUBMIT_ORDINARY_RESIDENT_ORDERS=0` 关闭 | 关闭后不提交。 |
| 每轮最多步数 | `20` | `ORDINARY_RESIDENT_ORDER_MAX_STEPS_PER_CYCLE` 覆盖。 |
| 主线类型 | `1009`、`3006` | 只有居民订单主线未完成时自动提交。 |
| 升级主线类型 | `2` | 只有配置允许升级主线自动提交时才处理。 |
| 前置条件 | 丝绸和建材都已达每日上限 | 否则不提交普通居民订单。 |

- 只提交 ready、非视频、有 `boxId` 的普通居民订单。
- 每次只取当前计划的第一单，提交后必须 `lazySync` 并刷新订单状态，再重新计算下一单。
- 居民主线门禁打开时，最多提交到主线剩余值为 0；不会多提交。

## 宫廷订单

| 项目 | 默认值 | 规则 |
| --- | ---: | --- |
| 自动开关 | 开启，`AUTO_SUBMIT_PALACE_ORDERS=0` 关闭 | 关闭后不处理。 |
| 双倍金币门槛 | 剩余 `>60` 秒 | 双倍金币未开启或不足 1 分钟时不提交。 |

- 提交前调用 `gs.orderPalace.enter` 刷新。
- 只在订单存在、未完成、花材足够、双倍金币满足时调用 `gs.orderPalace.finishOrder`。
- 提交后用 `lazySync` 刷新，并保守扣减本地花材，防止旧快照回滚。

## 顾客订单

| 项目 | 默认值 | 覆盖变量 | 规则 |
| --- | ---: | --- | --- |
| 自动开关 | 开启 | `AUTO_SUBMIT_CUSTOMER_ORDERS=0` | 关闭后不处理。 |
| 每轮最多步数 | `20` | `CUSTOMER_ORDER_MAX_STEPS_PER_CYCLE` | 每步处理一个顾客订单动作。 |
| 订单上限 | `3` | 游戏配置 `customerMax` | 当前配置最多 3 个顾客订单。 |
| NPC 配置数 | `7` | 游戏配置 `c_orderCustomerNpc` | 当前 NPC id 为 1-7。 |
| 单次模拟来访数 | 最多 `3` | `CUSTOMER_ORDER_SIMULATED_VISIT_NPC_COUNT` | 默认取配置 `createNum` 的最大值 3，并受剩余订单槽位限制。 |
| 等待期生成重试 | `30` 秒 | `CUSTOMER_ORDER_GEN_DURING_WAIT_RETRY_SECONDS` | 服务端下一生成时间到点后才尝试。 |

- 处理前先刷新花艺激活状态，再按规则调用 `gs.orderCustomer.genOrder` 生成顾客订单。
- `CUSTOMER_ORDER_GUEST_NPC_IDS` 可强制指定来访 NPC 列表。
- `CUSTOMER_ORDER_SIMULATE_VISIT_NPCS=0` 关闭基于配置的模拟来访。
- `CUSTOMER_ORDER_GEN_BEFORE_ACTION=0` 关闭处理前生成。
- `CUSTOMER_ORDER_GEN_DURING_WAIT=0` 关闭循环睡眠期生成。
- 库存足够时调用 `gs.orderCustomer.finishOrder`。
- 花艺缺失但花材足够时先调用 `gs.flowerArt.makeFlowerArt` 制作；该订单本轮保留，等待下一次刷新后再提交。
- 临时缺货状态会调用 `gs.orderCustomer.rejectOrder`。

## 主线任务

| 项目 | 默认值 | 规则 |
| --- | ---: | --- |
| 自动开关 | 开启，`AUTO_SUBMIT_MAIN_TASKS=0` 关闭 | 关闭后不领取主线奖励。 |
| 每轮最多领取 | `10` 次 | `MAIN_TASK_MAX_SUBMIT_PER_CYCLE` 覆盖。 |
| 居民订单主线类型 | `1009`、`3006` | 用于打开普通居民订单门禁。 |
| 升级主线类型 | `2` | 不能绕过经验保护。 |

- 主线状态刷新是只读动作，可在保护状态下继续。
- 主线奖励领取属于收益动作，必须经过经验门禁。
- 主线领取只在当前任务进度已达标且未领取时调用 `gs.taskMain.recv`。

## 公会/家族土地

| 项目 | 默认值 | 规则 |
| --- | ---: | --- |
| 自动开关 | 开启，`AUTO_HANDLE_FML_LAND=0` 关闭 | 关闭后不扫描/收获。 |
| 主动扫描间隔 | `15` 分钟 | `FML_LAND_SCAN_INTERVAL_SECONDS` 覆盖，最小 60 秒。 |
| 收获接口 | `gs.fmlLand.harvest` | 一次传入全部可收获 `landIds`。 |

- 状态扫描是只读动作，可在保护状态下继续。
- 成熟判断优先服务端 `matureFlwCnt`；没有服务端成熟数时按 `c_fmlLandLvl[lvl].time/stock` 和 `lastCalcTime/startTime` 估算。
- 如果缓存状态已可收获，即使未到 15 分钟扫描间隔，也会立即调用 `gs.fml.enter` 复核并收获。

## 花架

| 项目 | 默认值 | 覆盖变量 | 规则 |
| --- | ---: | --- | --- |
| 自动开关 | 开启 | `AUTO_HANDLE_FLOWER_RACK=0` | 关闭后不处理花架。 |
| 双倍金币门槛 | 剩余 `>60` 秒 | 固定常量 | 未开启或不足 1 分钟时不收金币、不制作、不上架。 |
| 每组上架数量 | `12` 个 | `FLOWER_RACK_GROUP_SIZE` | 默认每个花架上架 12 个。 |
| 目标组数 | `6` 组 | `FLOWER_RACK_TARGET_GROUPS` | 默认最多计划 6 个花架位。 |
| 目标备货数量 | `72` 个 | `FLOWER_RACK_REQUIRED_ART_COUNT` | 默认 `12 × 6`。 |
| 单个售卖时长 | `240` 秒 | 固定常量 | 一组 12 个约 48 分钟。 |
| 允许目标花艺 | `301722`、`302003`、`305101` | 账号设置 | 其他值视为不自动上架。 |

- 账号未设置目标花艺时，只收取到期金币，不制作、不上架。
- 默认目标可选：`301722` 丹青瓷瓶、`302003` 幽木流芳、`305101` 藤韵花篮。
- 双倍金币满足时先收取所有已到期花架金币。
- 仅使用空位或刚收完金币的位置上架。
- 目标库存不足 `72` 且花材可制作足够数量时，先制作缺口数量，再上架。
- 库存 + 可制作不足目标数量时，只收金币，不重新上架。

## 珍珠

| 项目 | 默认值 | 覆盖变量 | 规则 |
| --- | ---: | --- | --- |
| 自动开关 | 开启 | `AUTO_HANDLE_PEARL=0` | 关闭后不处理珍珠。 |
| 检查频率 | 每轮循环一次 | 循环间隔变量 | 没有独立珍珠定时器。 |
| 珍珠位数量 | `4` 个 | 游戏配置 `$placeMax` | 当前配置 4。 |
| 雇佣卡 item id | `1003` | `PEARL_HIRE_ITEM_ID` | 当前每日免费领取也是 1003。 |
| 每日免费领取 | `1003 × 2` | 游戏配置 `$dailyFree` | 每天未领取时本轮先领。 |
| 雇佣卡保留 | `6` 张 | 代码常量 | `hireItemCount <= 6` 时不雇佣；始终至少保留 6 张。 |
| 每轮最多雇佣 | `4` 人 | `PEARL_MAX_HIRES_PER_CYCLE` | 还受空闲坑位、推荐人数、可消耗雇佣卡数量限制。 |
| 雇佣工作时长 | `7200` 秒 | `PEARL_HIRE_TIME_SECONDS` | 当前配置 2 小时。 |
| 雇佣后休息 | `3600` 秒 | `PEARL_REST_TIME_SECONDS` | 当前配置 1 小时。 |
| 产出间隔 | `180` 秒 | `PEARL_GATHER_CD_SECONDS` | 当前每 3 分钟生成一次可收珍珠。 |
| 珍珠 item id | `1006` | 游戏配置 `$pearlId` | 资源摘要中作为珍珠显示。 |

- 珍珠收集不是独立 3 分钟定时器，而是每轮循环检查一次；只要 `canRecvNum > 0`，调用 `gs.pearlPlace.recvOneKey` 一键收取。
- 每日免费雇佣道具未领取时，先调用 `gs.pearl.recvDailyFree`，随后 `lazySync` 刷新雇佣卡库存。
- 不存在珍珠状态时，默认允许调用 `gs.pearl.refresh` 补状态；可用 `PEARL_REFRESH_WHEN_MISSING=0` 或 `AUTO_HANDLE_PEARL_REFRESH_WHEN_MISSING=0` 关闭。
- 只使用世界推荐列表；没有推荐列表时调用 `gs.pearl.getRecommendList`。
- 默认调用 `gs.pearl.getHireStateByUids` 过滤正在被别人雇佣或休息中的推荐用户；`PEARL_CHECK_HIRE_STATE=0` 可关闭。
- 实际雇佣人数为 `min(空闲珍珠位数, 可用推荐人数, 雇佣卡数 - 6, 每轮上限 4)`。
- 服务端返回雇佣卡不足时，本轮停止后续雇佣，并保守刷新/修正雇佣卡库存。

## 材料商城

| 项目 | 默认值 | 规则 |
| --- | ---: | --- |
| 自动开关 | 开启，`AUTO_HANDLE_MATERIAL_SHOP=0` 关闭 | 关闭后不进入/购买。 |
| 午夜前主动刷新 | 关闭 | 在账号卡片中显式开启；开启时按账号设置的起始时间执行，窗口终点固定为 `24:00`。 |
| 午夜前默认起点 | `23:50` | 账号可配置为 `HH:MM`；运行中读取最新设置，无需重启。 |
| 当前配置商品行 | `63` 行 | 来自 `c_shop_cultivate`。 |
| 自动刷新间隔 | `9000` 秒 | 游戏自动刷新倒计时，仅用于状态展示。 |
| 基础免费刷新次数 | `3` 次 | 午夜流程启用后，根据 `mrCount` 计算剩余次数并逐次使用。 |
| 主动刷新付费门槛 | 默认单次价格 `≤ 4` 元宝 | 账号可选 `0、1、2、4、8、12、16`，包含所选值；`0` 仅免费，单次硬上限为 `16`。默认累计最多 `7` 元宝，选 `16` 时最多 `43` 元宝。 |

- 每轮处理时先调用 `gs.shopCultivate.enter` 刷新商城状态。
- 只自动购买价格货币为金币 item id `11` 的材料。
- 每个可买商品行本轮计划购买 `1` 次，受该行限购剩余次数约束。
- 存在非金币商品时，整轮自动购买跳过。
- 金币不足覆盖本轮所有可买项总价时，整轮跳过；不做部分购买。
- 当前没有金币保留数规则；判断是“金币是否足够覆盖本轮计划总成本”。
- 午夜前主动刷新默认关闭；账号卡片开启后，流程为“购买当前批次 → 查询剩余免费次数/下一次价格 → 刷新一次 → 重新进入 → 购买新批次”，并逐次重新判定。
- 官方 `mrCount` 价格公式为 `mrCount < 3 ? 0 : mrCount < 7 ? 2^(mrCount-3) : min(4*mrCount-16, 20)`；单次价格小于或等于账号所选门槛时允许刷新，所选值包含在内，代码硬上限为 `16`。
- 每次刷新必须确认 `mrCount` 恰好增加 1；付费阶段还必须得到明确的刷新后元宝余额，扣费只能为 `0`（额外免费权益）或预期价格。结果不明、购买未安全完成、余额不足、接口失败或离开窗口时停止且不重试。
- 单轮最多尝试 16 次刷新，防止异常状态形成无限循环；不调用 `buyOneKey`。

## 状态与日志

- `garden-status.json` 是控制台状态主事实来源。
- 控制台多账号运行时，账号状态文件在对应绿色包的 `runtime/status/<profileId>/` 下：
  - `runtime/status/<profileId>/garden-status.json`
  - `runtime/status/<profileId>/garden-status.html`
  - `runtime/status/<profileId>/garden-status.md`
  - `runtime/status/<profileId>/order-status.json`
- 控制台日志文件在 `runtime/logs/<profileId>/auto-plant-YYYYMMDD-HHMMSS.log`。
- 运行锁和最近退出原因辅助文件在 `runtime/active-tasks/<profileId>.json`、`runtime/last-task-exits/<profileId>.json`。
- `outputs/` 只适用于直接运行脚本且未设置 `STATUS_DOC_DIR` 的默认输出；控制台启动账号的状态以 `runtime/status/<profileId>/` 为准。
- `summary` 必须透传 `experienceGuard`、土地组阻断、水滴流转、订单计数、运行停止原因。
- `/api/profiles/:id/status` 必须透传 `experienceGuard` 和最近退出原因。
- 保护停止时，runtime last-exit 原因使用 `experience-guard`。
- 关键日志包括：
  - `experienceGuardActionSkip`
  - `experienceGuardStop`
  - `waterSeededGroupSkip`
  - `plantLandGroupSkip`
  - `plantEmptySkip`
  - `waterRefillSkip`
  - `waterwheelWaterDeltaOutOfExpectedRange`
  - `waterDropSyncPending`
  - `waterwheelStatusRefresh`
  - `loopStatusRefresh`
  - `pearlRecvOneKey`
  - `pearlHireSkip`
  - `pearlHireDone`
  - `flowerRackActionStepDone`
  - `materialShopActionPlan`
  - `materialShopRefreshPlan`
  - `materialShopRefreshDone`
  - `materialShopRefreshUnknown`
  - `materialShopRefreshStopped`

## 常用环境变量

| 变量 | 默认值 | 作用 |
| --- | ---: | --- |
| `MAX_CYCLES` | `0` | `0` 表示无限循环；执行一轮由进程管理器设置为 `1`。 |
| `SUMMARY_ONLY` | `0` | `1` 只写状态摘要，不执行收益动作。 |
| `STATUS_DOC_DIR` | `outputs` | 状态文件输出目录。 |
| `STATUS_JSON_PATH` | `outputs/garden-status.json` | 花园状态 JSON。 |
| `ORDER_STATUS_JSON_PATH` | `outputs/order-status.json` | 订单状态 JSON。 |
| `AUTO_SPEEDUP_FREE` | 开启 | `0` 关闭免费加速。 |
| `AUTO_WATER` | 开启 | `0` 关闭浇水。 |
| `AUTO_REFRESH_MATERIAL_SHOP_BEFORE_MIDNIGHT` | 读取账号设置（默认关闭） | `1` 强制开启，`0` 强制关闭午夜前材料商城主动刷新。 |
| `MATERIAL_SHOP_REFRESH_WINDOW_START` | 读取账号设置（默认 `23:50`） | 覆盖本地时间窗口起点。 |
| `MATERIAL_SHOP_REFRESH_WINDOW_END` | `24:00` | 覆盖窗口终点；窗口必须在同一天内且不跨午夜。 |
| `MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO` | 读取账号设置（默认 `4`） | 覆盖单次元宝价格门槛，包含该值；代码硬上限为 `16`。 |
| `MATERIAL_SHOP_REFRESH_MAX_COST_EXCLUSIVE` | 未设置 | 兼容旧配置；换算为严格小于该值的最大官方档位，优先级低于新变量。 |
| `NO_PLANT_FALLBACK` | 未启用 | `1` 禁止种植批量失败后的单块回退；当前整组补种已显式禁用回退。 |
| `NO_WATER_FALLBACK` | 未启用 | `1` 禁止批量浇水失败后的单块回退。 |
| `FLOWER_ID` | 自动推荐 | 强制指定种植花朵。 |
| `LAND_ID`、`LAND_IDS` | 自动推荐 | 手工动作使用的土地 id。 |

## 打包与同步

- 开发包 `xjskp-auto-system` 是唯一修改源。
- Win10 包 `xjskp-auto-system-win10` 必须从开发包同步核心逻辑、控制台、脚本和测试需要的运行文件。
- 不保留旧 `release/`、旧 `work/`、旧 `runtime/`、根启动脚本、根 `package.json` 等迁移后的重复自动化文件。
- 打包/同步后应从开发包运行 `npm run check` 和 `npm test`。
- 启动控制台验证时，只验证控制台和状态刷新，不手工触发收益动作，除非用户明确要求。
