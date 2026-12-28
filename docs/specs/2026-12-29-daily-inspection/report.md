# 每日游戏版本兼容性巡检记录（2026-12-29）

已读手册：docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md

- 触发：定时任务（每日 01:10，本次 2026-12-29 01:10 CST 启动）。
- 查询账号：测试号；只通过控制台做 1 次官方版本检查并读取本地状态/门禁，不登录游戏、不向游戏发业务请求；未操作主号，未暂停、启动或重启任何 worker/控制台。
- 一句话：官方版本仍是 **541.0.24**，与 `work` 基线一致；**界面状态已是最新**（01:13:56 重新检查成功，`same/current`、数据 `f950a`、`compatible/latest`）。兼容门禁 48/48、语法 767 个文件、类型致命 0、真实包三项审计通过。**本轮另做了一项实际状态修复**：把一直停留在 12-08 的旧数据激活指针由 `7eb77 / 522.0.8` 校准为当前 `f950a / 541.0.24`，消除了不同脚本读到两套数据版本的问题。

## 1. 版本与界面状态

- `/api/system/game-version/check`（测试号）：HTTP 200，`localVersion=541.0.24`、`remoteVersion=541.0.24`、`comparison=same`、`lastError=null`、`lastSuccessfulCheckAt=2026-12-28T17:13:56.545Z`（北京时间 **2026-12-29 01:13:56**）；
- `/api/system/game-version` 随后读取：`codeReview=current`、`codeComparison=same`、`dataActive=f950a`、`dataSourceCodeVersion=541.0.24`、`dataCompat=compatible`、`dataSync=latest`、`lastError=null`；
- `runtime/status/game-version-status.json`：`remoteVersion=541.0.24`、`comparison=same`、`lastSuccessfulCheckAt` 同上；`work/latest-game-info.json`：`success=true`、`appVersion=541.0.24`；
- `runtime/status/game-data-status.json`：`candidateVersion=f950a`、`candidateSourceCodeVersion=541.0.24`、`compatibilityStatus=compatible`、`syncStatus=latest`、`phase=complete`、`lastError=null`；上次成功同步为 `2026-12-28T11:07:18.196Z`（北京 19:07，沿用昨日结果；本轮版本相同，**没有再次 sync**）；
- 控制台 `/api/health`：`lifecycle=ready`、`pid=15204`（未重启）；`/api/runtime`：`runningCount=2`、`activeTasks=2`、`active=true`，两个活动任务均为 `mode=loop`、`desiredState=running`。本轮没有停止或启动它们。

## 2. 兼容性门禁、类型门禁与真实包审计（本次实跑）

| 项 | 结果 |
| --- | --- |
| 兼容门禁 7 个测试文件 | **48 / 48 通过**、0 失败、0 跳过（3.63 秒） |
| `tools/check-all.mjs` | 语法 **767 个文件通过**；类型门禁共 4031 条诊断（4025 条既有非致命、6 条带查询串的误报已忽略），六类致命 **0 / 基线 0**，通过 |
| 真实包审计 `runtime/tmp/official-541.0.24/audit-final.mjs` | 契约 `compatible=true`、0 条原因；代码自比 `compatible`、0 条原因；数据自比 `compatible`、0 条原因；业务加载器 17/17；包/`game.js`/数据哈希与官方 541.0.24 一致 |
| 指针修复后定向回归 | `game-data-version.test.mjs`、`static-config-path.test.mjs` **15 / 15 通过**、0 失败 |

- 已知既有噪音不当作本轮回归：契约里 `reference:true` 的 `gs.orderFlower.finish`、`gs.orderFlower.refreshOrder`、`gs.orderCustomer.enter`、`gs.orderCustomer.refreshOrder` 在纯包字面量口径下会报 `unverified-interface`，`IArg_finishOrder` / `IArg_rejectOrder` 的 `argument-schema-fields-changed` 也是 12-08 已登记的旧噪音。本轮审计入口按现有参数传入 reference/composed 分类后结果为 0 条原因；未为消音而改判定、未放宽任何断言。
- 本轮未改业务代码/配置；门禁数字是在本次运行时的工作区版本上实跑得到。

## 3. 版本、新功能与在期活动的逐项决定

### 3.1 新版本与新接口：无变化，兼容结论仍成立

官方仍是 **541.0.24**（官方包、`game.js`、`f950a` 配置均与 12-26/12-28 审计时相同），没有新的版本、接口增删或数据表变化；无需重新做 541.0.24 的代码/配置 diff，也无需改自动化适配。12-26 的差异结论仍有效：无需改码，既有协议兼容。

### 3.2 新功能 / 活动 / 奖励来源逐项判定

| 项目 | 本轮看到的证据（只读） | 决定 | 复核条件/日期 |
| --- | --- | --- | --- |
| 七日登录 `gs.sign.sign_seven` | 既有只读扫描记录：主线已越过 260001、静态门开，但 `recordIdxOfSeven=2`、`signedSevenToday=null`、`candidateCount=0`，不能判断今天是否已领 | **不发送领取请求**。缺「今日是否已领」的账本证据，盲发可能重复/超限；只读的 fail-closed 字段同日已由其他任务补入 `sign-scan`（提交 `d35e032`，非本轮） | 当扫描能给出非空 `signedSevenToday`（或可信时间补齐）且候选 >0 时再进入实现/实机 |
| 每日祈愿/每日签到 | 已是现有自动化默认开启；12-28 00:06 日志已实领，12-28 20:52 已为 `signedToday=true, candidateCount=0`；没有第二个领奖接口 | **已实现**，本轮不重复造调用、不补签（补签花元宝） | 既有每日签到任务持续运行 |
| 花之密令 / 花灵密令 / 花开有券 | 最新可读测试号主线为 `520001`（第 52 步），低于 `590001` / `680001` 门槛；此前把主号 L40 当测试号的结论已作废 | **资格未到，不发请求**；目录/快照里出现这些期次不等于测试号可领 | 测试号主线首次超过 590001 / 680001 时再查；每日巡检继续核对 |
| 城市邀请函 / 城市游园会（9203，广州猎德） | 既有约定：12-31 09:00 线下窗口；目前只看到旧快照与静态配置，测试号实例资格未证实 | **未到窗口，不做**；不能把活动列表当作可领 | **2026-12-31 09:00** 按既有约定复核实例与免费项 |
| 折纸看视频 `shareId=24`（折纸×1 + 水滴×10） | 只在 `c_share[24]` 与客户端活动任务列表找到静态线索；活动 5201/5208 是否在期、账号有无任务记录、视频/服务端额度均未知；当前未接 | **本轮不接**。不是「与自动化无关」，而是缺少资格与回包证据；先不盲发视频领奖 | 下一次活动实例出现且测试号有对应进度时重查；没有资格证据前不实机 |
| 抽奖 / 付费礼包类（如精灵花抽奖商店18期、五星时装抽奖商店18期、热卖礼包第十九期） | 静态名称与入口；需付费、抽奖或概率奖励 | **明确不做**（自动化的 §18.1 排除项：抽奖、付费、概率负期望），不打开任何开关 | 无（以后版本仍按 §18.1 排除；有免费纯领取新入口时另行评估） |
| 直播 / 游戏圈外部福利、每周防诈骗答题 | 既有同日只读侦察：页面/码/资格未知、依赖渠道 SDK 或外链；答题是需人判断的小游戏 | **明确不做自动化**；没有稳定公开协议入口，不能绕过登录/风控/授权；本轮未访问它们 | 只有出现公开、免鉴权且有明确奖励的新协议接口时才重评 |

### 3.3 本轮发现的最高优先缺陷（不是本轮改完的）

- 同日 01:18 的只读诊断发现 `shareId=10`（看视频领珍珠）额度用完仍多发请求：00:44、00:45 同一天同种奖励两次成功后，00:46 第 3 次请求被服务端以 code 12 拒绝，之后冷却才拦住。根因是成功回包里的 `shareTot`/本地已成功计数没被写回额度门，跨零点旧同步放大；不是「完全没做额度门」，也不是网络错。
- 该缺陷已由诊断任务给出可复现证据与待修点（`docs/specs/2026-12-29-video-share-quota-r79/findings.md`），**本轮巡检未修改该模块，不能标为已修**。要求：修复后必须补成功回包消耗额度的回归测试，再用测试号受控验证；在此之前它仍是有实证的请求纪律风险。

## 4. 本轮实际改动：校准遗留的数据激活指针

- 问题：`runtime/status/game-release-active.json` 与界面早就是 `541.0.24 / f950a`，但旧脚本常用的 `runtime/status/game-data-active.json` 仍写 `7eb77 / 522.0.8`（mtime 12-08）。多份只读侦察已经因此出现过「当前数据究竟哪套」的冲突，甚至有人读错账号；它不属于界面主指针，但会让旧 API/新分析得出两套答案。
- 动作：用现有 `work/game-data-version.mjs` 正式接口 `writeActiveGameDataPointer({ dataVersion: "f950a" })` 校准（不是手改业务文件）；校准前用 `readActiveGameDataPointerSnapshot()` 将旧值备份到 `runtime/tmp/daily-20261229/game-data-active.before.json`。
- 校准后：`readActiveGameDataBundle()` 返回 `dataVersion=f950a`、`sourceCodeVersion=541.0.24`；`game-data-active.json` 为 `activeDataVersion=f950a`、`activeDataSourceCodeVersion=541.0.24`、`activatedAt=2026-12-28T17:22:22.312Z`，与 `game-release-active.json` 的 `codeVersion=541.0.24`、`dataVersion=f950a` 一致。
- 影响边界：只写本地 runtime 状态（不进 Git）；不删除旧数据、不改正式接口语义、不改账号/设置、不重启控制台。校准后定向回归 15/15、控制台 `/api/health` 与 `/api/system/game-version` 仍正常、运行数仍 2。

## 5. 请求计数与纪律

- 本轮游戏侧业务请求：**0 条**；没有 once/loop、没有领取、没有补签、没有改开关或 `AUTO_CLAIM_*`、没有改任何账号数据。
- 唯一外部请求是通过控制台对官方版本查询接口做的 **1 次版本 `check`**（官方版本源，不是游戏业务写入）；写入了版本状态的检查时间。其余是本地读文件、读控制台 `/api/runtime`、本地测试与上述一次本地状态文件校准。
- 两条既有常驻 loop 继续运行，它们在 00:44–01:23 间产生的游戏请求/资源变化归各自任务，不是本轮巡检发的；`resource` 数字仅作时点记录。

## 6. 测试号时点状态与快照限制

- 最新 `runtime/status/<测试号>/garden-status.json` 时点 `2026-12-29 01:21:16`：等级 **20**、经验 52505、金币 54685、元宝 1562、珍珠 20990、花坊币 492、水滴 270；主线 `taskId=520001`、第 52 步「材料商店购买2次」，进度 0/2、未完成；`cyclicNote.phase=2`、score=0、scoreLimit=265。
- 这两条 loop 还在运行（`runningCount=2`），本轮没有登录游戏、没有打断循环去取新账本快照。所以本节的资源/主线来自实时状态文件，**在期活动完整清单无法在 01:10 轮次中重新拉取**；最新的完整实例快照仍是 12-25 的只读记录，不代表 12-29 当前。上面逐项判定只引用配置/已留档只读记录，未知的没有写成可领。

## 7. 未完成 / 风险 / 复核日期

- `shareId=10` 成功回包未回写额度导致同一天多发一次 code12 请求：**未修复**，优先处理并回归（见 §3.3）。
- 七日登录 `signedSevenToday` 未知、候选 0：不作为本轮可领；等扫描字段可判后复核。
- 测试号升级安全闸门 V0–V2 实机仍未做；本轮不占用运行中循环，也不以巡检名义开任何新开关。
- 当前两条常驻 loop 非本轮启动；主号未由本轮登录/暂停/操作。界面版本 `same` 且数据 `compatible/latest`，没有遗留版本阻塞。
- 其他会话在 12-28 夜间至 12-29 凌晨已有多项已实现并提交的工作（七日登录只读字段、主页摘要自动刷新、操作日志资源效果、若干重构）；本轮只引用与判定相关的事实，不把它们计作本轮改动。

## 8. 本轮改动与提交

- Git 跟踪文件：仅新增本巡检报告 `docs/specs/2026-12-29-daily-inspection/report.md`。
- 本地 runtime（不进 Git）：`runtime/status/game-data-active.json` 由旧值校准为 `f950a/541.0.24`；旧值备份在 `runtime/tmp/daily-20261229/game-data-active.before.json`；临时检查脚本/日志在 `runtime/tmp/daily-20261229/`，未提交。
- 业务代码、测试、依赖、配置、账号凭据与开关均未改；未触碰工作区其他会话文件、未动未跟踪历史目录。提交哈希、推送与远端核对结果见最终回复。
