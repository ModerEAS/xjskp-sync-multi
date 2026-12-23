# 每日游戏版本兼容性巡检记录（2026-12-24）

- 触发：定时任务（每日 01:10，本次运行 2026-12-24 01:10 CST 起）
- 查询账号：测试号（官方版本查询、控制台检查/同步、一次只读登录快照；主号未动）
- 一句话：官方从 **540.0.6** 升到 **541.0.21**。真实包审计：自动化契约兼容、代码兼容审计 `compatible`、数据兼容审计 `compatible`；疑似接口集合有增有删但未触及自动化在用接口。本地基线已升级到 **541.0.21 / 数据 223d0 / 资源版本 5abdb**，控制台受控重启并同步后，界面显示代码与数据都已检查、最新（`local = remote = 541.0.21`、`data = 223d0`）。兼容门禁 48/48、语法 696 文件、类型致命 0、业务回归 75/75、同步/发布 29/29 通过。新活动没有可立即实施的免费领取项；本轮没有跑 once、没有改业务代码或默认值。

## 1. 版本与包

| 项 | 540.0.6（旧基线） | **541.0.21（本次）** |
| --- | --- | --- |
| 包大小 / sha256 | 3,149,149 / `639947e4…c65c` | **3,185,710** / `51e7a456…fadff` |
| game.js 大小 / sha256 | 11,920,145 / `01f8a05e…ea5d` | **12,084,414** / `d0a9b4f1…5e6` |
| 数据版本 / 字节 / sha256 | `970f2` / 8,261,944 / `a17d366a…c362` | **`223d0`** / **8,316,839** / `e6eeb277…979de` |
| 表数 / 总行数 | 364 / 46,149 | **369** / **46,542**（+5 表、+393 行） |
| 资源版本 | `b7605` | **`5abdb`** |

- 查询：`work/query-official-game-version.mjs` 返回 `appVersion = 541.0.21`；控制台 `/api/system/game-version/check` 同样返回 remote `541.0.21`；
- 包已下载解包到 `runtime/tmp/official-541.0.21/`，`work/game-pkg-latest`、包 bin、`work/g-data.223d0.text`、`work/resources-config-5abdb.json`、`work/latest-game-info.json` 已更新到新版；与官方文件逐字节核对一致。

## 2. 真实包兼容性审计

| 项 | 结果 |
| --- | --- |
| 自动化契约审计（新包） | `true []` |
| 代码升级审计（540.0.6 → 541.0.21，自动化在用接口） | `compatible []` |
| 代码自比（升级后 work ↔ 官方 541.0.21） | `compatible []` |
| 数据兼容审计（970f2 → 223d0） | `compatible []`、17/17 加载器、812 种花 |

## 3. 代码面差异

- 详细分析见 `docs/specs/2026-12-24-official-update-541.0.21/code-diff.md`（子代理只读完成；证据在 `runtime/tmp/official-541.0.21/code-analysis/`）。
- **字面量 `gs.*.*`：785 → 787**（出现次数 868 → 869）。字面量新增 5 个全是 `gs.christmasSled.*`（`dress`、`setMsg`、`getDst`、`recvFrdRwd`、`recvProcessRwd`）；字面量少 3 个 `gs.actDrawZb.{enter,draw,giftBuy}` 不是删除，而是新版改成了按 `_ifaceName` 动态拼接。
- **真实新增接口 20 个、删除 0、改名 0**（把字面量和 `IArg_*` schema 推导取并集，1,068 → 1,088）：`gs.actChristmasBack26.*` 4 个、`gs.actFirstDayBack26.*` 3 个、`gs.actNewYearPray.*` 2 个、`gs.actDrawZbBack.*` 5 个、`gs.actDrawZb.unlockDrawRecall` 1 个、`gs.christmasSled.*` 5 个——全是 541 的新圣诞/元旦或召回抽奖接口；没有一个是自动化当前在用的领取接口。
- **DS 数据结构：1,569 → 1,594（+25，删除 0）**：20 个新接口入参 + 5 个新类型；5 个既有结构只加字段（`IArg_apply.reason`、`IExtActRcd.christmasSled26FrdRwdCnt`、`IFrdApply.reason`、`IShareExt.actShareData`、`ISyncData.actShareTot`），没有字段删除、改名或类型变化。
- **自动化契约**：92 条接口里，75 条带入参结构的旧新逐字段一致（75/75）；20 个响应根、313 个相关结构全部通过；`auditAutomationGameContract` = `true []`，代码升级审计与自比均 `compatible []`。4 个 `reference` 接口（订单顾客/鲜花订单）在新旧客户端里本来就不带字面量，审计按存在放行，这是旧的缺口不是本次新增；`gs.actYzCall.dailyRecv` 一致；2 个动态 schema 端点入参一致。
- **新盲点**：`gs.christmasSled.enter/draw` 与 `gs.christmasBell.*` 这类新活动端点既没有字面量也没有 `IArg_*`，不在 1,088 个静态可见接口里（未接入、不调用）。
- 结论：**版本升级兼容，不需要修改自动化代码**。新增的 20 个接口没有一个是当前能直接用的免费领取；没有把它们登记进契约，也没有发请求。

## 4. 配置面差异与活动

- 详细分析见 `docs/specs/2026-12-24-official-update-541.0.21/config-diff.md` 与 `in-period-1224.md`（只读）。数据：364 → **369 张表**，46,149 → **46,542 行**；27 张表有变化 + 5 张新表；17 个加载器全部通过。
- 5 张新表属于同一组圣诞/跨年活动「铃雪嘉年」：`c_actChristmasSled26`（5321 星辉映礼，抽奖：每次耗道具「圣夜冰晶」、120/230 上限）、`c_actChristmasBell26`（5211 冬序铃歌，节拍小游戏）、`c_actNewYearPray26`（5113 花漾心愿，随机抽奖、首抽免费线索但后续是人民币/道具）、`c_actFirstDayBack26`（5114 元气破蛋召回，需召回资格、首抽免费线索但后续付费）、`c_actChristmasBack26`（5322 欢雪颂冬召回，抽奖、无免费首抽）。**总入口 `c_open.act_christmas26` 要主线当前任务 id 大于 680001（第 68 步）**；测试号状态仍是 490001（第 49 步），入口不显示，属于条件未到。
- 另外 `c_act` 新增 14 行：6603 装扮抽奖召回、4 个春节阶段预留、等；`c_item` 增加 113 行主要是新代币/外观，`c_flower`/`c_flowerArt`/`c_flowerVase` 改动是展示字段，`c_actTidyRoom` 新增 `$hintTime` 只是闲置提示；**没有改变已有自动化的价格、上限或产出**。
- 01:31 的登录快照确认新增 11 个在期实例（总数 21 → 32）：`4302` 欢颂花礼/星辉花礼（两个礼包共 6 个商品，全是充值或花坊币购买，没有看视频免费项）、`5211` 冬序铃歌、`5321` 星辉映礼、`5322` 欢颂圣诞返场、`6603` 圣诞装扮抽奖返场、`6801` 田园奇趣（二合棋盘，入口 `c_open.act_merge2` 要主线 id > 800001，第 80 步，未到）、以及尚未到时间的 `5113`/`5114`（2027-01-01 00:00 才开始）、`4501` 第 19 期（12-26 才开）、`4401` 下一周（12-28 才生效）。
- 结论：**本轮 0 个可立即实施的免费新奖励来源**。已到时间的圣诞活动被入口门槛挡住且本身是抽奖/小游戏/付费；4302 全是付费礼包；6801 是二合棋盘且入口未开；5113/5114 首抽免费只是代码线索、活动 1-1 才开始。复核：**12-25 01:10** 看新实例有无变化、**12-26 00:00** 花之密令换期、**2027-01-01** 看 5113/5114。

## 5. 界面与运行状态

- 升基线前：控制台检查到 remote `541.0.21`、local 仍是 `540.0.6`（`comparison = newer`、`codeReview = pending-analysis`）；
- 基线升级后控制台旧进程仍显示 local `540.0.6`（读的是已激活发布版本），所以在确认 `/api/runtime` 空闲（`runningCount=0`、`activeTasks=0`、`active=false`）后**受控重启**：POST `/api/system/stop` 返回 `stopped=true`，两个账号均为 `desired-state-stopped`；用受管后台任务启动 `work/system/server.mjs --port=43722`（新进程只带 `AUTO_HANDLE_MATERIAL_SHOP=0`，没有 `AUTO_CLAIM_*`、没有 `--open`）；
- 通过控制台 `POST /api/system/game-data/sync`：HTTP 200，耗时约 11.9 秒，`codeUpdated=true`；`activeVersion=223d0`、`activeSourceCodeVersion=541.0.21`、`compatibilityStatus=compatible`、`syncStatus=latest`，加载器 17 个；
- 再调用 `/api/system/game-version/check`：HTTP 200，`lastSuccessfulCheckAt = 2026-12-23T17:29:48.609Z（北京时间 12-24 01:29:48）`、`local = remote = 541.0.21`、`comparison = same`、`lastError = null`；界面同源状态：代码 `reviewStatus = current`、数据 `activeVersion = 223d0`、`compatible / latest`；
- 激活发布 `541.0.21-d0a9b4f1da63--223d0`；控制台 `health=ready`、新进程 pid 10564、运行数 0、当前空闲；没有再跑任何账号循环。

## 6. 门禁与回归（升级基线后实跑）

| 项 | 结果 |
| --- | --- |
| 兼容性门禁 7 个测试文件 | **48 / 48 通过** |
| `tools/check-all.mjs` | 语法 **696 个文件**通过；类型致命 **0 / 基线 0** |
| 业务回归 5 个文件 | **75 / 75 通过** |
| 同步/发布 4 个文件 | **29 / 29 通过** |

## 7. 今日登录快照与在期活动

- 01:31:54 的只读登录快照（一次登录链、**8 个请求**，全部成功）显示：`actTot.tmpMap` **21 → 32**（新增 11 个，无移除），`syncTopKeys` 仍 48 项，`flowerPassTot = null`，`flowerElvesTot` 只有 `placeMap/shopFlowerElves`；等级 15。
- **9203 城市邀请函第三天仍不在测试号的在期实例里**。按 12-23 的复核结论，不再每天追查；下次看 **12-31 09:00** 的广州勋章领奖窗口。
- 主线状态文件仍是 12-23 01:23:41 的 `mainTasks.taskId = 490001`（第 49 步）——本轮没有跑循环，主线没有前进；因此花之密令（要 >590001）、花灵密令/新圣诞活动（要 >680001）、花之密令第 19 期（12-26 才开）都还没到。
- 昨天提到的花笺集芳两个阻断（权威任务记录缺失、请求最小间隔 0）本轮没有继续处理，仍保持默认关，后续单独排期。

## 8. 请求计数与纪律

- 今日测试号游戏侧请求：**8 条**（一次只读登录链快照，全部 ok）；另有一次官方版本查询和若干次控制台本地检查/同步（官方只读接口，不计游戏业务请求）；
- 没有跑 once 或 loop，没有发任何领取、抽奖或密令请求；没有改任何账号开关或资源；主号未登录、未动；
- 控制台按需受控重启了 1 次（原因见 §5），除 `AUTO_HANDLE_MATERIAL_SHOP=0` 外没有其他开启开关。

## 9. 未完成 / 风险 / 复核日期

- 版本兼容结论来自真实包审计（非实机业务验证）；本轮没有跑 once、没有登录游戏业务接口，所以未用实机验证 541.0.21 下的自动化流程。但这是纯版本升级：自动化契约接口与数据结构均未变。
- 新圣诞/元旦活动均在主线门槛/开始时间之后，首抽免费线索（5113/5114）只是代码推断、未实机；即使将来解锁也需要单独立项并按 §18.1 判断（后续是随机抽奖或人民币）。
- 控制台本次受控重启了一次（旧进程 pid 16880 → 新 pid 10564，由本会话的受管后台任务托管，启动只带 `AUTO_HANDLE_MATERIAL_SHOP=0`）。如果后台任务被回收，控制台需要重新启动；重启前已确认运行数为 0、两账号 stopped。
- 今日运行的是 541.0.21 新基线；如有旧脚本硬编码 540.0.6 或 970f2（只用于历史证据的除外），后续巡检若发现要更新。
- 推送可能仍受网络重置影响；若失败会保留本地提交并如实说明。
- 并行会话：01:37–01:40 期间另有会话在工作区修改了 `work/automation-settings-readers.mjs`、`work/inspect-garden-dryrun.mjs`、`work/status-document-store.mjs` 并新增 `work/inspect-garden-cycle.auto-only-pearl.test.mjs`。这些改动**没有纳入本轮提交**；本轮门禁和 check-all 是在它们写入之前（基线升级完成后）通过的。

## 10. 本轮改动与提交

《巡检日报》与升级方案及 3 篇差异/活动文档；`work/` 下 10 个基线文件（游戏包 bin、game-pkg-latest 内 7 个文件、latest-game-info.json、g-data.223d0.text、resources-config-5abdb.json）。本轮没有修改任何业务代码与默认值。提交与远端复核见最终回复。
