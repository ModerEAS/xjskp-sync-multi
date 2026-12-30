# 每日游戏版本兼容性巡检记录（2026-12-31）

已读手册：docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md

- 触发：定时任务（每日 01:10，本次 2026-12-31 01:10 CST 启动）。
- 一句话：**01:12 官方检查发现新版本 550.0.7**（原基线 541.0.24）。本轮完成了官方包下载、代码/数据差异审计、两处严格数据审计误报的最小修复、work 基线逐字节升级及全部门禁/审计；但控制台的活动发布仍停在 541.0.24/f950a，**界面尚未刷新到 550.0.7**。原因是唯一运行的 worker 是用户手动启动的主号，版本同步要求运行空闲，本轮没有停主号或绕过检查。
- 账号与请求：官方包下载和账号查询仅使用测试号的受控官方接口，未登录游戏、未发游戏业务请求、未改账号设置或开关。当前测试号已停止（状态文件停在 00:11:22），主号运行中；未启动/停止/重启任何 worker 或控制台。

## 1. 版本与界面状态

| 项 | 01:10–01:21 实际读取 |
| --- | --- |
| 控制台官方检查（测试号） | HTTP 200，remote **550.0.7**，原 local 541.0.24，`comparison=newer`，`codeReview=pending-analysis`，`lastError=null`，检查时间刷新为 2026-12-31 01:12:09 CST（01:21:31 再次检查仍为远程 550.0.7） |
| 官方版本查询 | `work/query-official-game-version.mjs` 返回 `appVersion=550.0.7` |
| 当前活动 release | `541.0.24-2d0f2e199d6f--f950a`（console 的 `localVersion` 仍为 541.0.24） |
| 数据同步指示 | `dataSync=blocked`、`phase=credentials`、`lastError=PROFILE_NOT_FOUND`、`lastAttemptAt=2026-12-30T16:17:40.876Z`；`dataActive=f950a`、`dataCompat=compatible`，候选版本仍 f950a。这是 12-30 16:17（12-31 00:17 CST）一次凭据加载失败的遗留状态，**不是 550.0.7 数据不兼容** |
| 控制台 | `health=ready`，pid **13280**（01:10 本轮开始前已由其他会话重启，本轮未重启）；`runningCount=1`、`activeTasks=1`、`active=true` |
| 运行分布 | `desiredRuns` 两项：测试号 `stopped`（用户已停），主号 `running`（用户 00:22 手动启动）。真实在跑的唯一任务匹配主号；本轮未操作 |

- 本轮已把 `work` 下游戏包/数据基线升级到 550.0.7，但控制台读的是 `runtime/status/game-release-active.json` 指向的活动 release，不是直接读 work 文件，所以界面不会因拷贝基线而自动改变。
- `syncGameReleaseCandidate` / `/api/system/game-data/sync` 的约束要求 `/api/runtime` 空闲；当前主号在运行，不能用它。没有手改 runtime 指针、没有绕过保护检查。
- 控制台界面刷新必须在主号停止且运行空闲后执行正式 `sync` → `check`；当前记录为明确阻塞，不谎报“已最新”。

## 2. 官方 550.0.7 工件与 work 基线

| 工件 | 大小（字节） | SHA-256（前缀） |
| --- | ---: | --- |
| 官方包 `official-package.bin` → `work/game-pkg-2021004163668677-latest.bin` | 3,255,554 | `c1a60bfc…cb22` |
| `tar/game.js` | 12,370,341 | `b650a909…0294` |
| 数据 `g-data.83c85.text` | 8,437,097 | `3e8cc407…c16f` |
| 资源索引 `resources-config-c1771.json` | 1,822,852 | `890ce09b…e2a5` |

- 官方解包位于 `runtime/tmp/official-550.0.7/`；数据 83c85：**381 表、47,693 行**（旧 541.0.24/f950a：369 表、46,557 行；+12 表、+1,136 行、0 删表）。
- `work/game-pkg-latest/`（包、CERT/SIGN、Manifest、tar 目录含新增 `settings.e1f44.json` / 移除旧 `settings.69204.json`）、`work/latest-game-info.json`（`success=true`、`data.appVersion=550.0.7`）、新数据/资源文件已全部更新；与官方下载逐文件 SHA-256 一致。
- 完整代码差异见 `docs/specs/2026-12-31-official-update-550.0.7/code-diff.md`；完整配置差异见同目录 `config-diff.md`。

## 3. 兼容性审计与最小修复

### 3.1 兼容性结论

- 自动化契约在新包：`compatible=true`、0 原因；94 条契约（90 活跃 + 4 reference），活跃项新旧双侧保留 **90/90**，77 个带 IArg 的契约接口字段完全一致。
- 代码升级审计 541.0.24 → 550.0.7：`compatible`、0 原因。旧字面量 gs 接口 **787 个全部保留**，新增 **17 个**到 804；旧动态接口 617 个全部保留；旧 schema 名称 0 删除，既有字段 0 删除。
- 全量 DS schema 1594→1634（+40），无删除；闭包外唯一既有字段序号变化是 `G.IActGiftCfg` 的 `shareId:101→107`、`buyGrp:102→108`，work 当前没有该类型消费者，因此不阻断现有自动化，记录为将来如接入需适配。
- 数据审计最终：**compatible、0 原因、17/17 业务加载器**；旧自动化核心表 `c_shop_giftbag`、`c_orderRwd`、`c_orderCustomerNpc`、`c_benefitBox`、`c_task_dly`、`c_waterwheel`、`c_task_main`、`c_sign` 完全未变，`c_orderFlower` 仅默认行动画画线变动，`c_share` 旧行未改。

### 3.2 本轮代码改动（只放宽两处已核对为安全的严格审计）

1. **`c_flowerVase.coordinate` 行级省略**：旧 3144 行有 `coordinate=[0,20]`，550.0.7 官方省略该字段；旧包已有 40 个正编号花瓶行也没该字段，work 业务代码无消费者，17/17 加载器通过。增加可选字段白名单 `OPTIONAL_OMITTED_FIELDS`，只放行 `c_flowerVase.coordinate`；其它字段缺失、类型变化仍报错。
2. **35 个旧展示物品被官方清理**：33 个为旧套装外观部件（旧配置仅被 `c_fashionSuit.unitId` 引用，新配置已无任何引用），另有 402009/502009“累充·驿站”旧展示物品，新旧表都无引用。逐项核对后用精确白名单 `REVIEWED_ITEM_REMOVALS_550_0_7` 放行；未知 c_item 删除仍进入人工复核，候选若残留悬空引用仍报错。
- 两项均先写回归测试并确认红，再实现转绿；`work/game-data-compatibility.mjs` 与 `work/game-data-compatibility.test.mjs` 是本轮仅有的业务工具代码改动，没有改业务自动化逻辑、默认值或状态机。

## 4. 550.0.7 新功能/活动逐项决定

| 新内容 | 接口/奖励/次数证据 | 决定 |
| --- | --- | --- |
| 苗岭花事（11001，苗寨联动） | `gs.actMiaoFloralAffairs.enter/useItem/recv`；每次进度参数、无独立冷却；奖励箱档位在服务端活动实例，静态表只有参数 | **需适配候选，本轮不接入**：账号主线须 >800001，测试号当前 570001 未达门槛；无活动账本/奖励档位证据，先只读核对，不能猜 index 或批量 useItem。复核条件：主线越过门槛且活动在期，先只读账本确认可领再小步实现 |
| 苗锦织绣（11002） | `gs.miaoJewelry.*`，卡包/合成/好友交换，涉及其他玩家标识 | **不可协议化/不做**：随机抽卡与好友配合，触及 §18.1 禁止项 |
| 苗寨寻芳（11003） | `c_actMiaoTravel*` 罗盘、随机步数和随机事件 | **不可协议化/不做**：随机消耗类玩法 |
| 种花赢真花（4205）/贺卡加购礼包（4288） | 实物奖励需收货信息，含概率档位与付费加购 | **不可协议化/不做**：抽奖、实物/付费，不采集地址 |
| 师徒系统（`c_mentor*`，14 个新接口） | 收徒/拜师、任务、教学、出师双向关系；`c_open.sys_mentor.closed=1`；部分按钮仅日志占位 | **不可协议化/不做**：需真人师徒配合；不向他人发送或接收关系 |
| 巧理花庭（`c_actTidyRoom`） | 需实时小游戏 `gameStart/gameSync` 自证过程；产出被官方下调 | **明确不做**：小游戏自报过程属 §18.1 不做项 |
| 累计充值 `c_rchgSum` 新 7 档 / 付费加购 | 需真实付费门槛 | **明确不做**：付费，不绕过 |
| 新 `c_share` 102–108 | 旧行零改动；新增为收徒/拜师/闺蜜打卡/公会年度总结/种花赢真花分享；106/108 奖励各需师徒出师且系统关闭；104/105 是社交分享；102/103/107 无显式 award | **不接入**：无当前可领且不依赖他人/关闭系统的奖励；不打开分享类开关 |
| 挚友/闺蜜徽章 `gs.medalBestie.recvRwd{medalId,isSelf}` | 新增 `medalBestieMap` 账本；`recvSelfRwd` 会用 `isSelf:true`，另一路径 `isSelf:false` 为他人领取 | **本轮不实现**：依赖社交关系与实时账本；自动化只能考虑自己的 `isSelf:true` 可领状态，缺证据不盲发；留待有账本样本再单独适配 |
| 装饰补给 `gs.decorate.recvSupply{id}` | 旧 `gs.decorate.recv` 仍在；新接口是单次补给/已拥有领取，新表 `c_decorateSupply` 2 行 | **协议化候选，本轮不接入**：需先确认自己的 `canRecv`、`supplyCfgId`、冷却与奖励；实机窗口因主号运行不可用，下一可验证窗口先只读核对，不批量调用 |
| 花坊赛总结 `gs.fmlRaceSummary.getInfo{}` | 只有只读接口，没有领取接口；仅展示称号/排名统计 | **不做奖励自动化**：没有可领取写接口；新增只读查询不自动调用 |
| 邮件/奖励组/展示/物品目录等其他 57 表变动 | 无旧自动化依赖的免领取入口证据；新增邮件无 `$reward` 字段且带 168 小时过期 | **兼容，不新增领取**：无独立可领证据，不靠邮件名触发 |

## 5. 门禁、审计与回归（本轮全部实跑）

| 命令/项 | 结果 |
| --- | --- |
| 兼容门禁 7 个测试文件 | **50 / 50 通过**，0 失败（原 48 + 本轮新增 2 个回归测试） |
| `bin\node\node.exe tools/check-all.mjs` | 语法 **783 个文件通过**；类型共 4141 条诊断，4135 条既有非致命、6 条带 ?查询串误报忽略；六类致命 **0 / 基线 0**，通过 |
| 真实包最终审计 `runtime/tmp/official-550.0.7/audit-final.mjs` | 契约 `true` 0 原因；代码自比 `compatible` 0 原因；数据自比 `compatible` 0 原因；17/17 加载器；包/game.js/数据 SHA-256 与官方一致 |
| 分别运行审计 `audit-code.mjs`（旧541→新550 临时副本） | `contract compatible true reasons 0`；`codeAudit compatible reasons 0` |
| `audit-and-diff.mjs`（旧 f950a→候选83c85） | 初次：`incompatible` `missing-field:c_flowerVase.coordinate:3144` → 修后 `manual-review` 35 条 `row-removed:c_item` → 核对再修后 **compatible, reasons 0, loaders 17/17, loaderOk true** |
| 相关回归 4 文件 `order-status-document`、`system-server`、`video-reward`、`system-package-plan` | **61 / 61 通过**，0 失败 |
| 历史既有噪音 | 契约 reference=true 的 reference 接口由入口参数按既有设计排除；`IArg_finishOrder` / `IArg_rejectOrder` 的 `argument-schema-fields-changed` 仍为已知噪音。未改审计判定语义、未删除测试或断言 |

## 6. 请求计数、风险与复核日期

- 本轮由巡检直接发起：官方版本查询 1 次、控制台版本检查多次（均只读官方接口，没发游戏请求）。没有登录游戏、没有跑 once/loop、没有领取、没有改开关或设置、没有停启任何 worker/控制台（pid 13280 是本轮开始前既有）。
- 测试号状态文件最后更新 00:11:22：等级 21、金币 17,571、元宝 1,727、珍珠 25,849、花坊币 641、水滴 1，主线 570001（第57步）进度 0/12，`unhealthyCount=0`、`cycleErrorCount=0`。该状态仅作只读参考，未刷新登录快照。
- **最高风险/未完成**：控制台活动 release 仍为 541.0.24/f950a、`dataSync=blocked`；界面仍显示本地旧版本/待分析。需要主号停止后正式 sync→check，不能用直接写状态绕过。`PROFILE_NOT_FOUND` 的旧 blocked 状态可能在 sync 成功后才清除。
- 测试号实机窗口当前不可用（测试号用户已停，主号运行且不能动）；苗岭花事、装饰补给等待资格/账本证明后再按可验证窗口推进，不把未实机功能默认打开。
- 升级基线对以后其他会话：运行中的旧 worker 仍加载旧代码/旧活动 f950a；在正式 activate 前不要假设它已读取 550.0.7 新表。work 文件更新不改变当前运行进程。
- 其他会话在并行改动的文件本轮未触碰；`runtime/tmp/daily-20261231*` 日志与脚本未入库。

## 7. 本轮改动、文件与提交

- 基线：`work/game-pkg-latest/` 7 个文件、`work/game-pkg-2021004163668677-latest.bin`、`work/latest-game-info.json`、`work/g-data.83c85.text`、`work/resources-config-c1771.json`。
- 兼容性工具：`work/game-data-compatibility.mjs`、`work/game-data-compatibility.test.mjs`。
- 文档：`docs/specs/2026-12-31-official-update-550.0.7/`（spec/tasks/acceptance/progress/notes/code-diff/config-diff）与本巡检报告。
- 提交与推送结果见最终回复。
