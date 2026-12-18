# 每日游戏版本兼容性巡检记录（2026-12-19）

- 触发：定时任务（每日 01:10）
- 查询账号：测试号（只读版本查询；本次未跑 once）
- 一句话：官方仍为 **531.0.25**（包、game.js、数据、配置哈希与 12-18 完全一致），没有新版本、新数据、新配置，也**没有需要改的业务代码**。兼容性门禁 7 个测试文件 **45/45**；对真实包的契约审计、代码升级审计（530.0.25 → 531.0.25）、代码自比、数据审计（99ca4 → 1f288）全部通过；语法 669 个文件、类型门禁致命 0 / 基线 0。界面状态已用正在运行的控制台刷新检查时间并确认「本地=远端 531.0.25 / same、数据 1f288 最新且 compatible」。提示中的两项「已知噪音」本次实测均不出现（已在既有代码/链路里处理）；活动分享位 100/101 仍不接（活动未在期、非纯领取），花之密令方案仍是 Draft。

## 1. 版本与包（与 12-18 相同）

| 项 | 12-18 记录 | 12-19 复核 |
| --- | --- | --- |
| 官方 appVersion | 531.0.25 | **531.0.25** |
| 包大小 / sha256 | 3,141,129 字节 / `aad06bef…6e917` | 3,141,129 字节 / `aad06bef…6e917`（重新下载复核，一致） |
| 包发布时间 | 2026-12-17 18:46:12（北京） | 2026-12-17 18:46:12（`Last-Modified` 未变） |
| game.js 大小 / sha256 | 11,890,720 字节 / `ffe5648d…0c8b96` | 一致；`work` 基线 == 官方 |
| 资源版本 token / 数据版本 | `487c5` / `1f288` | 一致 |
| 配置表数 / 总行数 | 363 / 46,110 | 一致（未变） |

复核动作：

- 01:10:57（北京）运行 `work/query-official-game-version.mjs`（测试号）：`appVersion=531.0.25`，包地址与 12-18 相同。
- 从官方包地址重新下载完整 3,141,129 字节并计算 sha256，与 12-18 保存的官方包、`work` 基线的包文件都一致（`aad06bef…`）。
- 01:14:10（北京）通过控制台 `POST /api/system/game-version/check` 再查一次：`localVersion = remoteVersion = 531.0.25`，`comparison = same`。
- 因此本次没有「版本/数据 diff」可做；531.0.25 的代码面与配置面结论沿用 12-18 报告（0 个新接口、0 个接口增删、34 张表变化，无新表）。

## 2. 兼容性门禁与真实包审计

### 2.1 测试

| 项目 | 本次结果 |
| --- | --- |
| 兼容性门禁 7 个测试文件（code/data compatibility、code/data/release version、runtime-artifact-baseline、automation-game-contract） | **45 / 45 通过** |
| `tools/check-all.mjs` | 语法检查 **669 个文件通过**；类型门禁致命 **0 处 / 基线 0**（2639 条诊断中忽略 2633 条非致命 + 6 条带查询串误报） |
| 业务回归 5 个测试文件（`team-order-state`、`order-status-document`、`system-server`、`video-reward`、`system-package-plan`） | **75 / 75 通过** |
| 同步/发布 4 个测试文件（`system-game-data-sync-service`、`game-data-candidate-sync`、`game-release-candidate-sync`、`system-game-version-service`） | **29 / 29 通过** |

### 2.2 真实包审计（531.0.25 官方包）

| 审计 | 结果 |
| --- | --- |
| 契约审计 `auditAutomationGameContract` | **compatible=true，0 条原因** |
| 代码兼容 `auditGameCodeCompatibility`（旧 530.0.25 → 新 531.0.25，按发布链路传参） | **compatible，0 条原因** |
| 代码自比（官方 531.0.25 vs `work` 基线 531.0.25） | **compatible，0 条原因** |
| 数据审计（`99ca4` → `1f288`） | **compatible，0 条原因**；17 个加载器、809 个花名 |

审计输入核对：官方 531.0.25 `game.js` sha256 = `ffe5648d…0c8b96`；`work/game-pkg-latest/tar/game.js` 与官方逐字节一致；数据 sha256 = `33950f26…80f0`（与 12-18 相同）。

### 2.3 提示里两项「已知噪音」的核实

1. **reference 接口被判 unverified-interface**：当前契约里 `evidence==="reference"` 共 **4 个**（`gs.orderFlower.finish`、`gs.orderFlower.refreshOrder`、`gs.orderCustomer.enter`、`gs.orderCustomer.refreshOrder`；提示写的是 3 个，实际多一个），另有 1 个 composed（`gs.actYzCall.dailyRecv`）。按发布链路（`game-release-candidate-sync.mjs`）调用时会显式传入 `referenceInterfaces` 与 `composedInterfaces`，本次真实包结果 **0 条原因**；如果直接调用库而不传这两个参数，确实会出现 4 条 `unverified-interface`（已实测），但这属于调用方参数约定，测试里也按显式传参覆盖。**现有生产链路已处理，不需要再改**；是否让库默认从契约取列表属于库接口语义调整，本次不动。
2. **`IArg_finishOrder` / `IArg_rejectOrder` 的 argument-schema 噪音**：本次契约审计 **0 条原因**，未复现。文档显示它已在 12-09 通过契约 `ignoredArgKeys` 登记修复。

结论：没有新增不兼容接口，不需要改业务代码。

## 3. 新版本内容与活动评估（与 12-18 一致，无新增）

531.0.25 的新内容在 12-18 已逐项评估（接口/奖励/次数与冷却/可实现性/工作量），结论未变，摘要如下：

| 内容 | 接口 | 奖励 / 次数 | 可实现性 | 工作量 | 当前处理 |
| --- | --- | --- | --- | --- | --- |
| 4 个新抽奖池（瑞雪华筵 10006、玉律韶音 10106、葭月·栖舟泛漪 1006、赤焰烬华 1106） | `gs.actDraw.*`（既有） | 消耗 水晶花石 / 天丝云锦 / 时光宝石 / 时光宝镜 各 1；出纸蝶/银羽/银花印/普通线轴等；luckyMax 300/10；无免费次数 | 不做（抽奖不做，负期望） | 大 | 不接 |
| 花之密令 19 期 / 花灵密令 18 期（各 40 级） | `gs.flowerPass.*` / `gs.flowerElvesPass.*`（既有，未接入契约） | 免费轨合计：花之密令 金币 46 万、水滴 255、加速卡 440、雇佣书 35、花坊币 275、元宝 160；花灵密令 金币 31 万、花坊币 320、加速卡 55、水滴 260、盲盒券 1、天穹币 30；每级 1 次 | 中：登录同步没有进度，需先 `enter`；经验是自动累计还是必须上报密令任务，尚未确认 | 中～大 | 方案 Draft（`docs/specs/2026-12-18-flower-pass-claims/plan.md`），待确认；本次未发 `enter` |
| 巧理花庭改版（5605，地图 124 行全改） | 既有 `gs.actTidyRoom.*` | 排名/宝箱类；`act_tidyRoom` 仍 `closed:1` | 低：要真玩收纳小游戏 | 大 | 不做 |
| 圣诞树奖励分享 26（`shareId=101`） | `gs.usr.share`（既有） | 该行无 `award`，奖励由活动侧发；limit 999、hasShare 1、open `share_actChristmas26` | 低～中：需圣诞树 / 冬序铃歌活动资格，不是纯领取 | 小（若资格具备） | 暂不接 |
| 抖音商城立减券、外观/装修/勋章（绛雪铃音、雪橇寄礼、广州勋章等） | 无新接口（纯配置/美术） | 商城券 / 活动或付费外观 | 平台合作/付费/活动外观，未发现纯领取入口 | 大 / N/A | 不接 |

本次补充核查（圣诞相关分享位）：

- `c_share#100`（冬序铃音看视频，530.0.16 已有、531.0.25 未改）：`award=[[1808,1],[7,10]]`（铃铛抽奖道具 1808×1 + 水滴×10），limit 1；因属活动内看视频、需活动资格，530.0.16 起就未实现。`c_share#101`（圣诞树奖励分享 26）：无 `award`，更像活动内触发型分享，非纯领取。
- 12-18 凌晨只读登录快照里的 21 个在期活动实例中，**没有** 冬序铃歌（`c_act#5211`）或圣诞（5303/5304/5305/5321/5322）活动；因此现在即使发请求也无法验证分享 100/101 的资格与到账，暂不实现。若圣诞活动后续在期，再用 1 次只读登录/1 次分享请求评估。
- 花之密令：测试号有在期实例（2026-11-26 ～ 2026-12-26），但登录同步缺 `flowerPassTot`；花灵密令无 `passMap`（未开）。与 12-18 相同。

## 4. 界面版本状态（已刷新）

控制台仍是用户启动的实例，**本次没有重启/停止**；直接通过它的接口完成检查。

| 项 | 刷新前 | 刷新后 |
| --- | --- | --- |
| 版本检查时间 `lastSuccessfulCheckAt` | 2026-12-18T07:00:01.173Z（15:00 自动） | **2026-12-18T17:14:10.205Z**（01:14 手动） |
| local / remote / comparison | 531.0.25 / 531.0.25 / same | 531.0.25 / 531.0.25 / same |
| 代码检查状态 | `current`（local=official=531.0.25，analyzedVersion 531.0.25） | `current`（未变） |
| 数据状态 | active 1f288 / 531.0.25，compatible，syncStatus=latest，phase=complete | 同左（无需重新同步） |
| 发布指针 | `531.0.25-ffe5648d24fe--1f288` | 同左 |
| 定时检查 | 已排期，下次 2026-12-18T19:00:00.000Z（北京 03:00） | 同左 |

- `POST /api/system/game-version/check` 返回 200，`lastError=null`；请求前后 `/api/runtime` 均 `runningCount=0`、`activeTasks=0`、无活动任务。
- 只调用了检查接口；没有调数据同步（版本/数据未变，`latest` 状态有效），没有改任何设置文件，没有发游戏内业务请求。

## 5. 实机验证

**本次未跑 once，也没有发任何游戏业务请求。** 原因：

- 官方版本、包、数据、配置与 12-18 完全相同；`work` 基线与官方一致；门禁与真实包审计全部通过。
- 仓库自 12-18 实机验证后新增的提交只有文档（`a9ec00f` 等），没有业务代码改动；531.0.25 的现有自动化已在 12-18 用测试号跑过 1 次 once 并通过。
- 密令 `enter` 探测仍属待确认方案的一部分，未发。

请求预算：本次只读外部查询 1 次（官方版本查询接口）+ 重新下载官方包 1 次；控制台本地检查 1 次；游戏业务请求 **0**。设置与运行状态未变，主号未碰。

## 6. 改动与提交

- 本次只新增本报告；**没有业务代码、测试、基线文件改动**。
- 进入本次任务时本地有 3 个未推送提交（`046c936`、`e003653`、`a9ec00f`），已先推送成功，`origin/main` 从 `fedbea1` 更新到 `a9ec00f`。
- 今日报告提交：`docs(spec): 记录 2026-12-19 巡检：官方仍为 531.0.25，门禁与审计全绿`（提交号见推送后的 `git ls-remote` 复核）。

## 7. 风险与未完成

- 531.0.25 已发布两天；仍可能在后续变版本，届时按流程重新做 diff 与审计。
- 花之密令方案仍是 Draft，未实机验证；免费轨收益不能提前按满级估算。
- 活动分享位 100/101 未接，待活动在期并确认资格后再评估。
- `$mail_hasPicked` 邮件账本不一致、旧 `runtime/status/game-data-active.json` 停留在 12-08 两项遗留与 12-18 相同，未在本次处理。
- 本次没有执行 once，没有新的实机到账证据；结论依赖 12-18 的实机结果与本次离线审计。

## 8. 复核证据

- `runtime/tmp/daily-20261219/`：`audit.mjs`（真实包审计 + 朴素调用对比）、`recheck-package.mjs`（重新下载官方包并核对 sha）、`search-winter.mjs`、`search-share26.mjs`、`activities.mjs`
- `runtime/tmp/official-531.0.25/`：12-18 的官方包解包、配置与只读登录快照 `pass-snapshot.json`
- `runtime/status/game-version-status.json`、`game-release-active.json`、`game-data-status.json`
- 12-18 报告：`docs/specs/2026-12-18-official-update-531.0.25/report.md`；密令方案：`docs/specs/2026-12-18-flower-pass-claims/plan.md`
