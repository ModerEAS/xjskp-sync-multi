# 领取路径重复领取风险加固（2026-12-09）

Status: Frozen（用户已明确要求：「发过了就不要再发一次，不然就要被服务器当异常处理了」）

## 1. 背景

用户原话：「发过了就不要再发一次，不然就要被服务器当异常处理了」。
已有各领取模块都有单轮上限与冷却，但**升级奖励（升级弹窗分享 c_share[4]）**这类
「触发依据不在服务端账本里」的领取，走的是「先发请求、成功后再落盘」的一阶段写盘：

- 进程在「请求已发出、结果还没落盘」之间崩溃 → 重启后看不出这一级已经发过；
- pending 没写、claims 也没写 → 下一次观察到同一等级会**再发一次**；
- 而服务端对重复的 share(4) 是**静默忽略（ok:true 但不发奖）**，既拿不到奖励、
  又白白多一条请求（用户担心的「被服务器当异常」）。

## 2. 目标 / 非目标

目标（本次范围）：

1. 升级奖励改为**两阶段落盘**：发请求前先把「打算领哪个等级」写进 pending 文件，
   成功后转成 done（claims）记录；崩溃恢复时一律按「已尝试、结果未知」处理，**绝不重发**。
2. 全仓领取路径审计：把所有会发 recv / pick / draw / share 类请求的模块列一张表，
   逐个判断「是否先读服务端账本」「失败/崩溃后会不会重复发」。

非目标（明确不做）：

- 不改任何领取判定逻辑、默认值、请求参数（只加幂等/落盘层）。
- 不改 `work/inspect-garden-dryrun.mjs`（有专人独占写）、不改 `package.json` /
  `work/system/package-green.mjs`（有自动脚本）。
- 不实机验证（本任务铁律：不连账号、不发任何游戏请求、不启停控制台）。
- 不重构 `level-up-share-reward.mjs` 的既有窗口/等级判定。

## 3. 改动范围

| 文件 | 改动 |
| --- | --- |
| `work/level-up-share-reward.mjs` | 状态新增 `pending`；新增 `beginLevelUpShareAttempt` / `recoverLevelUpSharePending`；入口改为两阶段落盘 |
| `work/level-up-share-reward-pending.test.mjs`（新增） | 10 条两阶段/崩溃恢复回归测试 |
| `work/level-up-share-reward.test.mjs`（未改） | 原有 19 条测试全部通过（回归） |

不变项（可复核）：

- `LEVEL_UP_SHARE_SETTING_KEY`（claimLevelUpShareReward）默认值、`LEVEL_UP_SHARE_DAILY_LIMIT=3`、
  `buildLevelUpShareArgs` 发送形态 `{shareId:4, ext:{opType:1,id:等级}}` 全部未改；
- 判定顺序（首次基线 / 等级未变 / 等级回退 / 每级一次 / 当日 3 次）未改；
- 入口函数签名未改，dryrun 接线无需改动。

## 4. 两阶段落盘设计

状态文件（`runtime/system/level-up-share-rewards/<profileId>.json`）新增字段：

```json
{
  "pending": { "level": 10, "fromLevel": 9, "at": "2026-12-09T04:00:00.000Z" },
  "claims": [{ "level": 9, "at": "...", "awarded": true, "error": null }]
}
```

`pending` 为 `null` 表示没有未决请求（旧版状态文件没有该字段，读入即补 `null`，向后兼容）。

时序：

1. 读状态文件；
2. **崩溃恢复**：`pending != null` → 把该等级写成一条 `claims`（`awarded:false`、
   `error:"pending-unresolved"`），清空 pending，日志 `levelUpShareRewardPendingRecovered`。
   这一步在一切判定之前执行，保证「上次已经发出去过」不会被重新发；
3. 纯函数判定（只看等级变化、本地 claims、当日次数）；
4. 需要领取时，**先把 pending 落盘**（阶段一）；落盘失败 → 放弃本次请求，
   返回 `skip / state-write-failed`（宁可不领，也不冒重复发的险）；
5. 发 1 个 `gs.usr.share`；无论成功/失败/服务端静默，都把结果写进 `claims` 并清空 pending（阶段二）；
   阶段二写盘失败也安全：磁盘上仍留着 pending，下次启动只会记「结果未知」。

用户口径对应：

- 「发过了就不要再发一次」→ 请求前落盘 + 崩溃恢复当已尝试；
- 「宁可漏一次」→ 恢复后不再补发；写盘失败直接放弃本轮。

## 5. 全仓领取路径审计

### 5.1 审计范围与判定口径

范围 = 会发 `recv / pick / draw / share` 类请求的领取模块。枚举依据：

- `work/automation-game-contract.mjs` 里登记的全部领取接口；
- 代码字面量搜索：`recv\(`、`pick\(`、`draw\(`、`share\(` 与 `"gs.*(recv|pick|draw|share)"`。

判定三问（每行都按这三问答）：

- **Q1 发请求前有没有读服务端账本？**（同步包里的「已领标记 / 已领次数」；账本缺失是否停发）
- **Q2 服务端已受理但响应丢失（超时/崩溃）后，下一轮会不会再发同一条？**
- **Q3 失败有没有单轮上限 / 冷却，避免每轮盲重试？**

分级：

- **A 类（安全）**：Q1 有服务端账本、且账本缺失时不发 → 下一轮决策重新读服务端真值，
  丢包也不会重复；Q3 有上限/冷却/断轮。
- **B 类（额度型，风险保留）**：按服务端「当日已用次数 + c_share.limit」发一次领一份，
  丢包重试会再消耗一次额度（服务端视为又一次合法领取），靠额度上限 + 节流兜底。
  没有「同一份是否已发」的可读账本，无法用 pending 判断，故不在本次改造。
- **C 类（高风险）**：触发依据完全不在服务端账本里 → 必须两阶段落盘。本次只有升级奖励。

### 5.2 审计表

| # | 业务 / 接口 | 代码位置 | Q1 发请求前的服务端账本 | Q2 丢包/崩溃后会否重发 | Q3 请求纪律 | 判定 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 升级弹窗分享 `gs.usr.share {shareId:4}` | `work/level-up-share-reward.mjs` | **无**（服务端只记 shareTot 计数，不记「哪一级领过」；重复请求静默忽略） | **本次修复**：请求前 pending；崩溃恢复当已尝试；pending 写失败直接放弃 | 每升 1 级 1 次、当日 3 次、绝不遍历历史等级 | **C → 已修** |
| 2 | 首次制作花艺品分享 `shareId:6` | `work/flower-art-first-share-reward.mjs` | `flowerArt.makeList − sRecvList` | 已有 pending（按 artId），崩溃只记未知不重发 | 单轮 1 次、日 5 次、账本未知不发 | A+（已加固） |
| 3 | 水车视频奖励 `shareId:9` | `work/video-reward.mjs` + `work/share-quota.mjs` | `shareTot.recvCnt/limit` + `c_share[9].limit=6` | 丢包后下一轮会再发（=再消耗 1 次额度），额度用尽即停 | 同 shareId 60s 节流、额度门控 | B |
| 4 | 观看视频领珍珠 `shareId:10` | 同上 | `c_share[10].limit=2` | 同上 | 同上 | B |
| 5 | 双倍金币 buff `shareId:11` | 同上 | `c_share[11].limit=999` + 服务端 buff 剩余时间（`videoDouble`） | 仅 buff 未开/余量不足续期提前量才补，不再无脑每轮发 | 60s 节流 + buff 状态门控 | B（有 buff 状态门控） |
| 6 | 中午/晚上水滴补领 `shareId:13` | 同上 | `c_share[13].limit=3`；ext.id=receiveIdx(0/1) | 丢包后重试消耗额度，额度尽停 | 60s 节流 + 额度门控 | B |
| 7 | 公会视频建设 `shareId:14` | 同上 | `c_share[14].limit=1` | 额度 1 次，用尽即停 | 同上 | B（天然只 1 次） |
| 8 | 商城礼包 `shareId:8/15` | `work/free-giftbag.mjs` | 服务端 `dRecord` / `buyTimeRecord`（今日已领次数 + 冷却） | 服务端账本驱动；另有进程内按 shopId 的 cd 兜底 | `c_share[8].limit=20` / `[15].limit=10` 门控、失败只记日志 | A |
| 9 | 居民订单视频单 `shareId:5/19/34` | `work/order-actions.mjs` + dryrun 接线 | 服务端订单状态 `videoClaimable` / `videoRwd` | 服务端订单已推进 → 下一轮不再有该单；失败 5 分钟冷却 | 每轮最多 3 单、`c_share[5/19/34].limit=5` | A |
| 10 | 居民订单里程碑 `gs.orderFlower.recvOrderRwd` | `work/order-milestone.mjs` + dryrun | `orderFlower.recvIds`；计数/recvIds 缺失一律不发 | 服务端账本驱动；失败按档位 10 分钟冷却 | 单轮上限 + 失败冷却 + 成功后本地 overlay | A |
| 11 | 团队订单结算 `gs.orderTeam.recvRwd` | `work/team-order-runner-settlement-ops.mjs` | 服务端 `effectiveStatus` 状态机 | 超时走「重读真值」确认，识别「已领取」错误码后不再重发 | 请求数上限 + 服务端时间窗 | A |
| 12 | 花架收金币 `gs.flowerRack.recvSellMoney` | `work/flower-rack-state.mjs` + dryrun | 服务端花架行（num / sellStartTime 推算可收） | 按 rackId 逐件；失败登记 `failedCollectRackIds`，本轮不再试；下一轮以重同步后的行状态为准 | 逐件领取，不整批放行 | A |
| 13 | 花架一键收 `gs.flowerRack.recvOneKey` | 同上 | 同上（sweep 类） | 同上 | 同上 | A |
| 14 | 免费水 `gs.freeWater.recv {idx}` | `work/free-water-state.mjs` + dryrun | `freeWater.recvIdx`（今日已领下标） | 服务端账本驱动；本地 attemptedIdx 单轮去重 | 时间窗 + 每档 1 次 | A |
| 15 | 水车水桶 `gs.waterwheel.recv` | `work/waterwheel-state.mjs` + dryrun | `claimedBucketCount` / `remainingDailyBucketCount` | 服务端账本驱动；失败中断本轮；本地桶状态持久化 | skip→recv 两阶段、每日上限 | A |
| 16 | 珍珠 `gs.pearl.recvDailyFree` / `gs.pearlPlace.recv` / `recvOneKey` | `work/pearl-state.mjs` + dryrun | `pearl.recvDailyDate`、`placeMap` 领取状态 | 服务端账本驱动；领取后合并/重同步 | 每日免费 1 次、按 place 可收数 | A |
| 17 | 等级奖励 `gs.taskSys.<混淆>` / `gs.roadGrow.recv` | `work/level-reward-state.mjs` + dryrun | `taskTot.sysMap[classify].lvlRwds` / `roadGrow.recvMap`；缺失不发 | 服务端账本驱动；失败 10 分钟冷却 | 单轮 5 条、成功后 merge + 重算 | A |
| 18 | 成长之路宝箱 `gs.roadGrow.recvBox` | `work/task-extra-state.mjs` + dryrun | `roadGrow.gradeRecord` + score；缺失不发 | 服务端账本驱动；先任务后箱子、中间重读账本；失败冷却 | 单轮上限 + 10 分钟失败冷却 | A |
| 19 | 周活跃 `gs.taskWeek.recv` | 同上 | `taskTot.week.recvMap`；缺失不发 | 同上 | 同上 | A |
| 20 | 花艺三线达档 `gs.collectRwd.recv {type}` | `work/collection-state.mjs` | `collectRwdTot.rwdMap[type].recvIds`；账本未知 0 动作 | 成功后立刻核对账本，核对不出就跳过（宁可漏一轮）；失败 10 分钟冷却 | 每 type 单轮上限 + 冷却 | A |
| 21 | 主线任务 `gs.taskMain.recv` | `work/main-task-state.mjs` + dryrun | 服务端 `taskTot.main` 领取标记 | 服务端账本驱动；成功后强制 lazySync 再算；失败中断本轮 | 单轮 10 次上限 | A |
| 22 | 每日任务 `gs.taskDly.recv` / `recvBox` | `work/daily-task-state.mjs` + dryrun | `taskTot.dly`（taskMap / recvMap / boxes） | 服务端账本驱动；成功后 lazySync；失败按动作 10 分钟冷却 | 单轮 12 步上限 | A |
| 23 | 福利箱 `gs.benefitBox.draw` | `work/benefit-box-state.mjs` + dryrun | `benefitBox.drawCnt` / `resetCntTime`（`c_benefitBox.$boxCd=3600` 秒生成 1 个、上限 `$boxMax=8`，实解） | 服务端账本驱动；成功后 lazySync；失败 10 分钟冷却 | 每小时检查、单轮最多 8 次 | A |
| 24 | 邮件 `gs.mail.pick {msId,allId}` | `work/mail-state.mjs` + dryrun | `mailTot` 邮件列表（附件未领才领） | 服务端账本驱动；失败按 mailKey 10 分钟冷却；成功后 lazySync | 每轮最多 8 封、临期优先 | A |
| 25 | 签到 / 累计档 `gs.sign.sign` / `gs.sign.recvGradeRwd` | `work/sign-claim.mjs` + dryrun | `$usrTot.sign.lTime`（今日已签）/ `gradeRecord` | 服务端账本驱动；失败 10 分钟冷却；白名单参数（补签恒不可达） | 单轮 5 条上限 | A |
| 26 | 循环笔记 `gs.actCyclicNote.recvTaskRwd` | `work/cyclic-note-state.mjs` + dryrun | 活动 `recvMap`（领取后用权威 enter 复核） | 单轮按 batchId+taskId 去重；复核不出就记失败并中断；失败 break | 仅活动期且时间可信时执行 | A |
| 27 | 循环故事 `gs.actCyclicStory.recvOrderRwd` | `work/cyclic-story-state.mjs` + dryrun | 服务端订单状态（enter 刷新） | 每轮按 batchId+orderIdx 去重；失败 break | 每轮上限、金额经验门控 | A |

### 5.3 审计结论

- 27 条领取路径里，**26 条以服务端账本为准入**（A 类 21 条 + B 类 5 条），
  丢包/崩溃后下一轮的判定输入是服务端真值，不会重发「同一份」；
- 唯一「触发依据不在服务端账本」的 **C 类 = 升级弹窗分享（第 1 行）**，本次已两阶段落盘加固；
- B 类 5 条（share 9/10/11/13/14 与订单视频单）属于「按次领、有当日额度」的额度型奖励：
  请求本身可重复，靠 `c_share.limit` + 节流限制。要彻底防「丢包重发」需要服务端提供
  按次账本或客户端 token，当前拿不到，因此**如实保留为已知风险**，不在本次扩大改动。

## 6. 配置实解证据

- 解析入口：`getDefaultStaticConfigPath()` → `runtime/game-data/versions/35eb7/g-data.35eb7.text`；
- 解码：`findConfigTable` + `decodeConfigRows`（`work/flower-level-config.mjs`），脚本见
  `runtime/tmp/idempotency-hardening/decode-configs.mjs`；
- 实解结果：`c_share` 里本次涉及的行：

| shareId | 名称 | limit | limitType |
| --- | --- | --- | --- |
| 4 | 等级提升分享 | 50 | 1（按天） |
| 5 | 鲜花订单看视频 | 5 | 1 |
| 6 | 首次制作花艺品分享 | 999 | 1 |
| 8 | 商城礼包看视频免费领元宝 | 20 | 1 |
| 9 | 水车领取水桶看视频奖励 | 6 | 1 |
| 10 | 观看视频领珍珠 | 2 | 1 |
| 11 | 看视频双倍金币 | 999 | 1 |
| 13 | 中午晚上水滴补领 | 3 | 1 |
| 14 | 公会视频建设 | 1 | 1 |
| 15 | 商城礼包看视频免费领水滴 | 10 | 1 |
| 19 | 绸缎看视频 | 5 | 1 |
| 34 | 工坊看视频 | 5 | 1 |

- `c_benefitBox` 的 id=-1 行：`$boxMax=8`、`$boxCd=3600`（秒）。
- 说明：升级奖励的「每天最多 3 次」是**本项目自设**的保守上限（不是配置值），见模块常量；
  `c_share[4].limit=50` 是服务端上限，本次未放宽任何数值。

## 7. 风险点

1. 升级奖励服务端**不校验是否刚升级**（26 小时后仍可领当前等级、历史等级静默不发），
   所以 pending 恢复后不能靠服务端账本确认，只能「宁可漏一次」。
2. pending 落盘失败（磁盘满等）时，升级奖励会跳过本轮；这是刻意选择（不冒重复发的险）。
3. B 类 5 条额度型 share 奖励，丢包重试会再消耗 1 次额度（服务端视为新的一次领取）。
   已有额度上限 + 节流，未新增 pending（没有可读账本，pending 无法区分「已发」）。
4. 本次**未实机验证**（任务铁律禁止连账号/发游戏请求），只做了单元测试；实机步骤见 `acceptance.md`。
5. 当日 3 次用满时，plan 会先推进 `lastObservedLevel` 基线 → 当天后续升级不再补领。
   这是**既有设计**（「每天最多 3 次」），本次只做幂等、未改动该判定，如实记录。

## 8. 验收标准摘要

1. 发请求前 pending 已落盘（测试用 request stub 在请求时读磁盘断言）；
2. 预置 pending 后启动：零请求、记 `pending-unresolved`、清 pending；
3. pending 写盘失败：零请求、返回 `state-write-failed`；
4. 请求失败：记 error、清 pending、下一轮同等级不再补发；
5. 旧状态文件（无 pending）可读；后续等级不受恢复影响；当日 3 次上限语义保持；
6. 原有 19 条升级奖励测试 + 新增 10 条测试全部通过。
