# 每日游戏版本兼容性巡检记录（2027-01-01）

已读手册：docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md

- 触发：每日 01:10 定时巡检。实际工具执行时间因会话调度延迟为 2027-01-01 14:02–14:11 CST；所有时间以下文实测为准。
- 一句话：**发现并完成官方 550.0.7 → 550.0.14 增量升级**；修复 2 个被清理的旧师徒物品造成的严格数据审计误报，门禁与审计全过；在 runtime 空闲时**已通过正式控制台 sync→check 将界面真正刷新到 550.0.14/已检查/最新**。为加载新审计代码，在确认空闲后受控重启过一次控制台（pid 18872→14788）。

## 1. 界面与版本最终状态

> 实测最终 `/api/system/game-version`（14:10:50 CST 复查）：local=550.0.14、remote=550.0.14、comparison=same、codeReview=current、codeComparison=same、dataActive=690eb、dataSource=550.0.14、dataCompat=compatible、dataSync=latest、lastError=null、lastSuccessfulCheckAt=2027-01-01T06:10:36.054Z（北京时间 14:10:36）。

- 开始检查时：pid 18872、health ready、runtime runningCount=0；界面仍是 local=541.0.24 / remote=550.0.10 / newer / pending-analysis / dataSync=blocked，lastError 曾为上游暂不可用；上次成功检查是 2026-12-31T07:00Z。
- 14:04 使用测试号原始内部标识检查成功（HTTP 200）：remote=**550.0.14**，lastError 清空；此前用 API 脱敏列表中的展示 id 调用 check 得到 PROFILE_NOT_FOUND，确认该错误来自用了脱敏/展示标识，账号文件并未丢失。
- 最终 health=ready、pid=14788；runtime `runningCount=0`、`activeTasks=0`、`active=false`；desiredRuns 两个均为 stopped。本轮未启动/停止任何账号 worker，只对空闲的控制台做了一次重启。

## 2. 本轮处理

- 下载 550.0.14 官方包与数据至 `runtime/tmp/official-550.0.14/`；与 550.0.7 逐项差异见 [增量升级报告](docs/specs/2027-01-01-official-update-550.0.14/report.md)。
- 550.0.14 增量：包 3,261,522 B sha `5dfecf1b…6036`；`game.js` 12,387,760 B sha `6e3721c3…2399`；数据 `g-data.690eb.text` 8,436,875 B sha `ccdc22f3…099b`（381 表、47,692 行）；资源 `resources-config-0620d.json`。9 张表变化；gs 接口集合 804→804，无增删。
- 数据审计先报 `manual-review`：`row-removed:c_item:1242`（豪华出师礼）、`1243`（名师点）。均为已关闭师徒系统的遗留展示/活动物品，带名称/类型，非通用可领取奖励；加入 `REVIEWED_ITEM_REMOVALS` 精确复核清单并补回归测试（先红后绿），未知删除/悬空引用仍拦截；重跑 `compatible`、0 原因、17/17 加载器。
- work 基线升级为 550.0.14 并逐字节核对一致（包 bin、game-pkg-latest、latest-game-info、新数据/资源索引）。
- 第一次正式 sync 返回 422 manual-review（还是旧 1242/1243）：原因是运行中的旧控制台进程缓存旧审计模块。确认空闲后用官方 `POST /api/system/stop` 优雅停机，受管后台任务重新启动控制台；新进程加载新审计后再次正式 `POST /api/system/game-data/sync` → **HTTP 200**（约22.4秒）：`codeUpdated=true`，activeVersion `f950a→690eb`，activeSourceCodeVersion `541.0.24→550.0.14`，compatibilityStatus=compatible、syncStatus=latest、phase=complete、lastError=null。随后 `POST /api/system/game-version/check` → HTTP 200，`local=remote=550.0.14`、`same`。

## 3. 门禁、审计与回归（本轮实跑）

| 项 | 结果 |
| --- | --- |
| 兼容门禁 7 文件 | **50/50 通过**、0 失败（沿用并更新 12-31 新增的两条回归；本轮新增/修改后继续通过） |
| `bin\node\node.exe tools\check-all.mjs` | 语法 **786 个文件通过**；类型诊断 4161 条中 4155 条既有非致命、6 条带 ?查询串误报忽略；六类致命 **0 / 基线 0**，通过 |
| 真实包 `runtime/tmp/official-550.0.14/audit-final.mjs` | 契约 true/0；代码自比 compatible/0；数据自比 compatible/0；加载器 17/17；包/数据哈希与官方相同 |
| 550.0.7→550.0.14 `audit-code.mjs` | 契约 true reasons 0；代码审计 compatible reasons 0 |
| 550.0.7→550.0.14 `audit-and-diff.mjs` | 初次 manual-review 2 条 → 复核加白名单后 **compatible 0 reasons、loaders 17/17、loaderOk true** |
| 相关回归 4 文件 | **61/61 通过**、0 失败 |
| 控制台正式 sync→check | HTTP 200/200；最终界面字段全为最新（见 §1），`dataSync=latest`、`err=null` |

既有噪音仍在但不影响：自动化契约里 reference 接口按既有设计不参与未验证接口判定；`IArg_finishOrder` / `IArg_rejectOrder` 的 argument-schema-fields-changed 为已知噪音。本轮未放宽真正不兼容的检查。

## 4. 新版本 / 活动 / 新功能决定

- 550.0.14 是 550.0.7 的增量热修：没有新增 gs 接口（804→804），改动集中在 c_decorate、c_flower、c_flowerArt、c_flowerVase、c_item、c_itemTime、c_mentor、c_mentorTask、c_sound；旧自动化契约、旧接口与既有数据读取兼容。
- 本轮无需适配现有自动化代码逻辑；仅对兼容审计的 2 个已复核旧物品移除加精确白名单。
- 12-31 已逐项判定的新功能仍然有效：苗寨联动（苗岭花事为需活动账本/主线 800001 资格的候选；苗锦织绣/苗寨寻芳不做）、种花赢真花/贺卡加购（实物/概率/付费不做）、师徒（需真人双向关系且闭门，不做）、巧理花庭小游戏、累计充值、外部直播/答题等不做。本轮增量的 `c_mentor`/`c_mentorTask` 仅清理旧师徒物品/成本，不把已关闭师徒系统纳入自动化。
- 没有新的可领取免付费奖励证据；没有开启任何开关、没有发业务请求。详细前一日分析见 [12-31 报告](docs/specs/2026-12-31-daily-inspection/report.md) 与 [config-diff](docs/specs/2026-12-31-official-update-550.0.7/config-diff.md)。

## 5. 账号与请求纪律

- 本轮仅用测试号（原始内部标识，不输出）做官方版本查询/控制台检查/sync 的凭据来源；没有登录游戏、没有发游戏业务请求、没有跑 once/loop、没有领取、没有改账号设置或开关、没有动 `runtime/accounts` 或凭据内容。
- 本轮没有改任何账号的 desiredState，也没有启停 worker。开始读取时空闲；14:02:49 主号由其他方手动启动（非本轮操作），14:07 前再次停止；正式 sync、控制台重启及最终验证均在 `runningCount=0`、`active=false` 时执行。控制台重启为受管后台任务，当前 pid=14788、health ready。
- 测试号状态文件只读：最后更新 00:11:22（12-31）、等级21、金币17,571、元宝1,727、珍珠25,849、花坊币641、水滴1、主线570001 进度0/12；本轮未刷新登录快照，仅作历史参考。

## 6. 修改文件与提交

- 基线：`work/game-pkg-latest/`、`work/game-pkg-2021004163668677-latest.bin`、`work/latest-game-info.json`、`work/g-data.690eb.text`、`work/resources-config-0620d.json`。
- 审计工具/测试：`work/game-data-compatibility.mjs`（`REVIEWED_ITEM_REMOVALS` 加 1242/1243 并更名）、`work/game-data-compatibility.test.mjs`（扩展回归）。
- 文档：本报告、`docs/specs/2027-01-01-official-update-550.0.14/report.md`。
- 提交与远端核对结果见最终回复。

## 7. 风险与后续

- 已解决：界面原先 local 541.0.24 / dataSync blocked 的阻塞；现在 local=remote=550.0.14、dataActive=690eb、compatible/latest。
- 仍需注意：`dataSync` 旧 `PROFILE_NOT_FOUND` 是使用脱敏展示 id 的调用问题；后续脚本必须使用真实内部标识且不得输出该值。
- 新版本活动（苗岭花事、装饰补给）仍缺动态账本和测试号实机窗口；本轮不把它们算完成。
- 其他会话若仍在运行旧代码，需等它们下一次受控重启用新 550.0.14 基线；当前无 worker 在跑。
