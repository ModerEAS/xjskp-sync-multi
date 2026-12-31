# 未知分享错误码的有界递增退避（r100）

Status: Frozen（2026-12-30，lead 授权按已报方案落红测并实现；仅离线，不实机、不启停、不 commit。同日晚追加授权最小 enter 前门控补丁；77fd7f9 首版实机发现把“仅有开关、无真实静态候选”的15误当必须可行动成员，lead 再授权按实际静态候选交集修正，当前工作树修正版仍仅离线）。

## 实机证据与语义边界

- lead 提供的本轮实机事实：per-profile opt-in 后，2026-12-30 21:57 测试号 worker c1 的 share11 / share14 / 礼包 share8 返回结构化 `{"code":5201,"args":[]}`；视频分享的未知错误原 10 分钟内存冷却到期后，约 22:07 的 c14 再次对 share11 / share14 得到 5201。
- 官方 `c_msgCode` 表 1654 条中查无 5201，因此 **5201 没有官方文案、语义未知**。不得写成“活动结束”“永久失效”“账号异常”或根因已证；其它表里的数值 5201（如活动编号）不能拿来当本错误码的解释。
- 不能把 5201 计作成功、不能当终态永久封禁、不能改变奖励默认/额度。它只是已观察到的结构化未知响应：本轮仅对“同一 shareId 连续同码”保守降频，并保留有界恢复尝试。

## 范围与触发条件

- 仅针对能从网关错误文本尾部解析出的结构化正整数错误码（数值或纯数字串，如 `5201`）。只出现在 `gs.usr.share` 分享领奖路径：`claimVideoShareWithThrottle` 覆盖的 11/14/13 等分享入口，以及 `claimFreeGiftbagsOnce` 的礼包 share8（代码也适用于同走该函数的 share15）。
- 其他 claimed/额度/公会终态分类、正常成功路径、原奖励开关、最小间隔、额度计划、经验/请求预算均不改。非结构化 unknown、socket timeout、文本错误仍走原 10 分钟内存冷却，**不进入增长 streak、不写新账本**。
- 5201 首次对视频分享仍为原 10 分钟；礼包原有 `freeGiftbagCache` 的 shop 级 cd 保留并作为下限（不缩短原冷却），见下。

## 行为合同

- 按 shareId 记住“最近结构化未知数字码 + 连续同码次数”。首次 10 分钟；同码再失败依次 1 小时、6 小时、24 小时，之后每次仍为 24 小时封顶（不是永久停发）。换码从首次 10 分钟重计。
- streak 以一次 `claimVideoShareWithThrottle` invocation 为一次：share13 的两个 ext 档位遇到**结构化数字未知码**时，首档失败即停止余下 ext，不再补发（2026-12-31 实机 c1/c86 均同轮双发 5201 后由 lead 授权修订；非结构化 unknown/timeout 仍保留原多档尝试行为），同一 invocation 只加一次；若其中任一档位真正成功，则不计增长并清 streak。普通成功也清 streak。已确认的 claimed / guild 终态（含持久终态账本命中）清掉过期 streak，避免跨日无端跳档。
- 只在真实失败响应返回后更新。成功额度账仍只由原有 `claim.ok && result.value` 成功分支写；5201 走原失败分支 `finishConfirmedShareAttempt(...success:false)`，只清 pending、不增加确认成功数。礼包路径不写视频确认额度账本。
- 退避门只跳过请求，不把失败变成成功，不改请求参数/顺序/时间间隔原规则；到期仍允许尝试，所以恢复机会保留。

## 状态、持久化与降级

- 新增纯调度/持久层 `work/video-share-unknown-backoff.mjs`；显式 `state.videoShareUnknownBackoff: Map` 由 `createAutomationState()` 创建，无模块级可变状态。状态记录 `{ code, count, untilMs }`；共享给视频分享与礼包8/15，均按 shareId 键。
- 默认目录由 worker 自有 `PROFILE_SETTINGS_PATH` + `PROFILE_ID` 推导：`runtime/system/video-share-unknown-backoff/<profileId>/share-<shareId>.json`；可用 `VIDEO_SHARE_UNKNOWN_BACKOFF_DIR` 或调用参数覆盖。没有配置路径时仅进程内退避（不写默认目录）。
- 文件只存 `{version:1, shareId, code, count, untilMs}`；JSON 原子写临时文件再 rename，不存错误原文、token、账号标识或请求参数。新进程/新 state 读到未到期的持久记录同样零请求；到期或成功后按上面规则继续/清除。
- 账本损坏/不可读：对该 shareId 在当前进程按封顶 24 小时保守停发、不覆盖坏文件；到期仍给一次恢复尝试，成功后清文件，若仍结构化未知则按首次 10 分钟重写有效记录。坏文件仍在时每次新进程重新按 24 小时保守处理。
- 写失败（如目录不可写）：该次失败响应已发生；本进程内存立即按至少 24 小时（并与原更晚的 untilMs 取较大值）保守停发并标 `persistenceFailed:true`，后续失败不降档；成功仍清内存。磁盘未落下的状态无法跨立即崩溃保存，这是残余风险，不伪称已持久化。

## 礼包 share8 专项

- 原 `claimFreeGiftbagsOnce` 调 `claimFreeGiftbag`，后者失败返回 `{ok:false,error}` 不抛，原调用方忽略返回值；shop 级保护只有发请求前写入的进程内 `freeGiftbagCache`（shopId → lastAt，持续 `(bag.cdSeconds || 7200) * 1000`）。所以同进程旧缓存会挡住后续 share8 直到 cd（不会按 10 分钟重撞），但重启缓存清空可立即再试。
- 旧缓存检查之后、发送 share8 之前再查同一 shareId 持久退避；只有 `claimFreeGiftbag` 返回成功才清 streak，返回结构化未知码才记失败，effective until 取增长档位与该次 shop cd 到期时间的较大值，**不缩短旧冷却**。
- 补丁前原 `gs.shopGiftbag.enter` 在查 shop 缓存/逐 bag 退避前仍每轮发送；lead 实机 c1–c18 日志确认 share8 已被持久退避挡住时 enter 仍每轮发生。补丁后按下一节的 enter 前门控处理；原 shop 级缓存、普通额度门和只启用指定礼包开关不改。同一 shareId8 若对应多个 shop，本退避按 shareId 一并降频（保守）。

## enter 前门控（2026-12-30 追加授权）

- 位置与条件：在原有额度计划完成、已从本轮启用集合移除额度用尽/无效 `blocked.shareId` 之后，发送 `gs.shopGiftbag.enter` 之前。本轮“实际应行动的真实候选 shareIds”＝剩余 enabled shareIds ∩ 已读取 `shopGiftbagConfigRows` 中符合免费礼包静态候选筛选的 shareIds（与 `collectFreeGiftbags` 一致：`isFreeGiftbag(row)` 即 type=1 且 shareId>0，并且 `Number(row.id)` 为正整数）。集合只用已加载配置纯计算出，不调用请求、不读生产档案。仅当该交集**非空且其中每个 shareId** 都有同一 `state.videoShareUnknownBackoff` 的**未到期结构化未知退避**时，写固定字段 `freeGiftbagEnterSkipped` 并 `return`，不调用 enter/不写 shop 缓存。仅有账户开关而静态无真实候选的shareId（如实机15）不进入“必须可行动”集合。
- “可证明不可行动”只限：有效持久退避 `nowMs < untilMs`，或损坏/不可读账本按上节规则生成的 24h 内存 fail-closed `degraded` 记录仍 `nowMs < untilMs`；内存中因写失败保守升档的记录同样有效。普通 shop `freeGiftbagCache` 到期、普通额度耗尽、普通业务失败、非结构化 timeout/unknown 均不得作为 enter 跳过依据；它们保留原 enter 行为。
- 实际启用候选集合中有任一在退避外/已到期，就照常发 enter；enter 后每个实际 free bag 仍按原额度门、shop 缓存及逐 shareId 持久退避处理，只对可行动 share 发领取。额度门控只负责缩小“本轮剩余已启用集合”，之后才与静态候选交集；额度本身不是跳过 enter 的新理由：例如15被额度门控、8无退避仍为8探测；只有剩余实际候选也全部处于未知退避才跳过。若静态候选新增真实可领share15而8仍在活跃退避，交集{8,15}因15不在退避内而照常enter，enter后8仍被逐bag退避挡住、只尝试15。若交集为空（例如缺配置、候选均未启用、只剩type2付费或无效id行），不把空集当“全部退避”的证明，保留旧enter探测但不越权领取；这不基于普通shop cd或普通额度耗尽新增skip。
- 到期必须恢复：持久退避到 `untilMs` 边界即不满足 `nowMs < untilMs`，正常发一次 enter；之后原逐 share claim 至多尝试一次（同入口不做内部重试循环）。若仍同码未知则 count 增长；若成功则按原逻辑清 streak。坏账本到 24h 边界亦恢复一次 enter/重试，结构化失败会原子重写有效账本，成功清除。
- legacy `AUTO_CLAIM_FREE_GIFTBAG=1` 可扩大候选到账户设置之外，无法由启用集合证明全部不可行动，故该模式不套用新 enter 门控，保留旧探测；非 legacy 的普通启用 8/15 或两者适配。门控不新增任何请求、不改成功路径/参数/计划额度；skip 日志只含固定 reason、shareIds、最早到期时间与剩余毫秒，不含原始消息/路径/token。补丁首版77fd7f9经lead实机确认未生效（见progress.md）；当前按实际静态候选交集修正版仅离线验证，尚未部署/实机复测。
