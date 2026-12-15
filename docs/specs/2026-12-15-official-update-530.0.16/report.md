# 每日游戏版本兼容性巡检记录（2026-12-15）

- 触发：定时任务（每日 01:10，本次巡检在 12-15 晚间补跑）
- 工作目录：`C:\Users\user\Apps\xjskp-sync-multi-next`
- 查询账号：9905（只读版本查询，未登录游戏、未发业务请求）
- 一句话：官方从 **522.0.16 升到 530.0.16**，新增 10 个接口、8 张新表和一批圣诞、越南区、小游戏活动；**我们现有自动化用到的接口、参数、返回结构和配置表一项都没删没改，判定完全兼容，业务代码零改动**。另外，同一天官方先放出过 530.0.22，约 2 小时后换成 530.0.16（新版多出的「视频分享新版」接口被拿掉）；本次按当前官方返回的 530.0.16 处理，并把这次反复记在风险里。

## 1. 今天的版本变化：530.0.22 出现又消失

| 时间（北京时间） | 查询结果 | 包（pkgUrl 尾段） | 包发布时间 |
| --- | --- | --- | --- |
| 18:35 | **530.0.22** | `K1h3Rprjaag…` | 16:12:17 GMT |
| 18:54–18:55（连续 4 次一致） | **530.0.16** | `J97iQoxbFNM…` | 18:39:01 GMT |

两个包差在哪：

| 项 | 530.0.22（被换下） | 530.0.16（当前官方） |
| --- | --- | --- |
| 包大小 / sha256 | 3,131,162 字节 / `dc85ef2d…b8e7b` | 3,138,419 字节 / `ef634c8c…7da859` |
| game.js 大小 / sha256 | 11,843,792 字节 / `531b0ed2…2bd88fd` | 11,872,507 字节 / `153a98a0…c16d8b7` |
| 资源版本 token | `6d857` | `12fcf` |
| 数据版本 / 大小 / sha256 | `99ca4` / 8,584,723 字节 / `bedb223f…3acdc1` | `899f0` / 8,586,336 字节 / `099e5f53…a07ed5` |
| 比 530.0.16 多出的接口 | `gs.usr.createShareVideoOrder`，以及 5 个数据定义（分享视频订单、广告奖励订单、广告奖励信息等） | 无 |
| `gs.usr.heartTick` 出现次数 | 5 | 4（与旧版 522.0.16 相同） |

配置上的区别（99ca4 → 899f0，只有 5 张表不同）：`c_flowerArt` 28 行外观标记改回旧值（与 35eb7 相同）、`c_flower` 10 行、`c_flowerVase` 2 行、`c_rchg` 和 `c_rchg_dy_shop` 充值档位。

判断：530.0.22 是带「视频分享新版」（先创建广告订单、再播放、再凭广告凭证分享）的构建，约两小时后被 530.0.16 取代——新代码被拿掉，三个相关开关（`sys_shareVideoOrder`、`shareChangeVideo`、`shareTokenCheck`）在两版里都是关闭状态。**当前官方接口返回的就是 530.0.16，所以本次以它为基线目标，530.0.22 只留作观察记录。**

## 2. 包、接口、数据的核对（522.0.16 → 530.0.16）

| 项 | 522.0.16 | 530.0.16 | 变化 |
| --- | --- | --- | --- |
| 接口去重数（`gs.*.*`） | 772 | 782 | **+10，0 个删除** |
| 接口调用次数变化 | — | — | **0 条**（老接口的用法一处都没变） |
| 数据结构（schema）数 | 1,546 | 1,562 | **+16，0 个删除** |
| 资源版本 token | `5447a` | `12fcf` | 换了 |
| 数据版本 | `35eb7` | `899f0` | 换了（35eb7 → 899f0 共 363 张表） |
| 配置表数 / 行数 | 355 / 45,010 | 363 / 45,681 | +8 张表，+671 行 |
| 接口契约审计 | — | compatible，0 条原因 | 通过 |
| 代码兼容审计（带 4 个参考接口） | — | compatible，0 条原因 | 通过 |
| 数据审计（35eb7 → 899f0） | — | compatible，0 条原因，17/17 加载器通过，809 个花名 | 通过 |

新增的 10 个接口：

```text
gs.actTidyRoom.enter / gameStart / gameSync / gameOver / openBox / revive   （6 个，巧理花庭）
gs.actIpFlowerDance.enter                                                  （花之舞联动）
gs.orderPalace.refresh                                                    （订单宫殿）
gs.zoo.enterStage / selectWeekGame                                        （小动物百戏台）
```

新增的 16 个数据定义：`actPhalaenopsis` 的进入/抽奖参数、`actTidyRoom` 的 6 个操作参数、`orderPalace` 刷新参数，以及 `G.IActTidyRoomData`、`G.IActTidyRoomMap`、`G.IZooGameMerge2*`、`G.IZooGameSpool*`、`G.IAbnormalRcdBak`、`G.IActTidyRoomData` 等返回类型。

### 2.1 配置表变化（35eb7 → 899f0）

改了 54 张表、新增 8 张表。跟自动化有关的重点：

| 表 | 变化 | 是否影响自动化 |
| --- | --- | --- |
| `c_share` | 88 → 100 行，新加 89–100 共 12 行；**原有 1–88 行一行未改** | 不影响。新行全是活动专属：小动物二合/梳丝道具（89–92）、收纳房间复活与道具（93–99）、冬序铃音看视频（100） |
| `c_item` | 7,828 → 7,893 行，+65 行、157 行改名/补说明（例如 3110 花瓶补正式名「韩国花瓶」） | 不影响，花名与物品名重新导出 809 个 |
| `c_open` | 511 → 536 行，+25 行、改 2 行（`redeem` 编号、`act_ipFlowerDance` 开放等级 20→28） | 不影响。新增的是圣诞/设计师/收纳/百戏台等活动开关与活动分享开关 |
| `c_flowerLvl` | 3 行（23767、23768、23769）：升级金币 2100→2200、冷却 3000→3300 | 按表读取，无需改码 |
| `c_act` | 152 → 162 行，新增 10 个活动（见第 3 节） | 不影响 |
| `c_flower` / `c_flowerVase` | 16 行 / 3 行（外观、位置调整） | 不影响 |
| `c_currency` | 9 → 26 行，新增 17 种法币（越南盾等），改 2 行符号 | 付费/海外内容，与自动化无关 |
| `c_rchg` / `c_rchg_dy_shop` | +6 行 / +12 行，5 行改礼包内容与退款比例 | 充值内容，与自动化无关 |
| `c_sound` / `c_npcDialog` / `c_mail` | +46 行 / 对话调整 / +5 行及 4 条退款邮件文案 | 不影响 |
| `c_actIpFlowerDance` | 删 2 行、改 13 行：任务分值 3→4、文案改成「在《花之舞》…」 | 不影响（本来就不做） |
| `c_gameCfg` | 新增 `$videoDoubleTimeBuy:[1,10]` | 代码里没有引用，也没有对应新接口，暂不涉及 |

**自动化直接依赖的表全部未变**：`c_shop_giftbag`、`c_orderRwd`、`c_orderFlower`、`c_orderCustomerNpc`、`c_benefitBox`、`c_task_dly`、`c_waterwheel`、`c_sign`、`c_task_main`。

### 2.2 修复的一处数据审计误报

`c_item` 3110 在旧基线里 `name1` 是空字符串，新数据给这个花瓶补了正式名称「韩国花瓶」后直接省略了空的 `name1`。原审计规则把「字段缺失」一律算成 `missing-field:c_item.name1:3110`，会把 530.0.16 的数据判成不兼容挡住升级。

已改为：**基线是空字符串、候选省略该字段时不算缺失**；基线是非空值、候选删掉仍然报错。先补了回归测试（`work/game-data-compatibility.test.mjs`，新增 1 条，覆盖「空串省略通过」与「非空值丢失仍拦截」两种），再改规则。改完真实数据审计 0 条原因。

## 3. 新功能 / 新活动评估

| 功能 / 活动 | 新接口 | 奖励 | 次数 / 冷却 | 可实现性 | 工作量 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| **巧理花庭**（活动 5605，收纳小游戏） | `actTidyRoom` 6 个：进入、开始、同步操作、结束、开箱、复活 | 体力 1663、积分 1666、整理币 1667、奖励宝箱 1668；配置 `$reward1:[[1667,25]]`、`$reward2:[[1666,3000]]`，宝箱随机金币/元宝/珍珠/积分；商店用整理币 | `$newRounds:[1,2,3]`、`$rounds:[[1,3],[4,6],[7,9],[10,…]]`、`$reviveNeed:[[1,10]]`、宝箱消耗 1668、`$boxRange:"50,56"`；分享位 93–97 各限 3 次 | **低**：必须真玩收纳，服务端同步每一步操作；硬算等于篡改游戏过程（§18.1 第 5 条） | 大 | **不做**；且开关 `act_tidyRoom` 当前是关闭的 |
| **蝴蝶兰联动·兰香满庭**（5112） | 新增 `actPhalaenopsis.enter`、`draw` | 12 档奖池：水滴 60–488、元宝 30–360、加速卡 210/320/688、花坊币 180/300、天使佳人×1 等；抽奖道具 1799 | 最多抽 12 次；**首抽免费**（客户端 `hasFreeTimes`），之后每次耗道具 1799 | 首抽免费可做；其余属抽奖（负期望，§18.1 不做） | 小（只领首抽） | **候选，本次未做**：开关 `act_phalaenopsis` 已开（需主线 680001），但活动是否在架、首抽资格要实机确认 |
| **小动物百戏台**（`zoo_stage`，25 级开放） | 新增 `zoo.enterStage`、`zoo.selectWeekGame` | 两个小游戏：喵田拾趣（二合，5 号）、喵理千丝（梳丝，6 号）；道具 1523/1524/1527/1528 等；`c_zooMerge2Reward` 41 行、`c_zooMerge2Item` 71 行、`c_zooMerge2Order` 18 行、`c_zooGameSpool` 28 行 | 活动内体力与购买次数，分享位 89–92 各限 1 次 | **低**：要玩二合/梳丝小游戏，分数与操作由服务端校验 | 大 | **不做** |
| **圣诞 / 新年系列活动**：冬序铃歌 5211、铃雪嘉年、绛雪铃音（抽奖）、新岁祈愿 5113、雪橇寄礼 5321、欢颂圣诞返场 5322、元气破蛋返场 5114 | 无新接口（复用既有抽奖/盘面接口）；盘面与抽奖池表分别 +19 / +5 行 | 抽奖池与活动奖励；分享位 100「冬序铃音看视频」：铃铛抽奖道具 1808×1 + 水滴×10 | 分享位 100 限 1 次、带视频；抽奖次数按盘面规则 | 抽奖不做（§18.1）；分享位 100 要活动资格，未实机验证 | 抽奖大；分享位小 | **不做**；分享位 100 可留作候选，需先实机确认资格 |
| **越南设计师系列**：花色染纱 5522、灵感手记 5523、花漾造梦 5524 | 无新接口（跳转 3002–3004）；开关 `act_designerDye/Notes/Dream` 全部关闭 | 花架「梦境」进度配置（`c_deck` 新增 `$progressDream`、`$costItemDream`、`$changeDream`）；新增主界面图标入口 | — | 当前关闭、面向越南区内容 | — | **不涉及** |
| **花之舞联动**（`act_ipFlowerDance`，已有活动） | 新增 `enter`；开放等级 20→28；任务分值 3→4、去掉 2 档 | 既有联动奖励 | — | 仍走 SDK 跨游戏联动，沿用 12-09 判定 | 大 | **不做** |
| **订单宫殿刷新**（`orderPalace.refresh`） | 新增 1 个接口 | — | — | 只在数据出错时重试；现有 `enter`/`refreshOrder`/`finishOrder` 未变 | — | **兼容，无需适配** |
| **视频分享新版**（只在 530.0.22 里有） | `usr.createShareVideoOrder`、广告订单/凭证字段 | — | — | 需先向服务端下广告订单，再带广告凭证回来分享；530.0.16 已移除该接口，三个开关都是关的 | — | **当前无需适配**；若官方切回 530.0.22 必须先实机验证 |

## 4. 三项结论

- **兼容（无需改业务代码）**：现有 7 个看视频/分享入口、订单、水车、宝箱、签到、每日任务、花艺等自动化用到的接口、参数、返回字段、配置表和上限/冷却全部未变；数据 17 个加载器全过。
- **需适配**：无。唯一改动是数据审计规则放宽「基线空串、候选省略」这一种误报，并补了回归测试。
- **不可协议化 / 不做**：巧理花庭与百戏台（要真玩小游戏）、抽奖盘面类（蝴蝶兰联动除首抽、绛雪铃音、新岁祈愿等）、花之舞联动（SDK 跨游戏）；越南设计师系列当前关闭。

## 5. 本地基线升级与界面状态

本地基线（`work/`）已升级到 530.0.16，通过控制台接口走的正常同步链路：

```text
POST /api/system/game-data/sync  { profileId: "2088000000000001" }
→ 新发布指针：530.0.16-153a98a0296b--899f0
  codeVersion 530.0.16 | dataVersion 899f0 | dataSourceCodeVersion 530.0.16
  codeCompatibilityStatus compatible | loaderCount 17
  上一版：35eb7 / 522.0.16
```

界面右上角两个指示（`POST /api/system/game-version/check` 一次成功，没有出现 502）：

```json
{
  "localVersion": "530.0.16",
  "remoteVersion": "530.0.16",
  "comparison": "same",
  "lastSuccessfulCheckAt": "2026-12-15T10:58:54.983Z",
  "lastError": null,
  "code": { "comparison": "same", "analyzedVersion": "530.0.16", "reviewStatus": "current" },
  "data": {
    "activeVersion": "899f0",
    "activeSourceCodeVersion": "530.0.16",
    "candidateVersion": "899f0",
    "compatibilityStatus": "compatible",
    "syncStatus": "latest",
    "lastError": null
  }
}
```

控制台说明：开始时控制台是**关闭**的（两个账号都是 `desiredState=stopped`、`mode=loop`、`lastReason=user-stopped`）。为走官方同步与版本检查链路，临时启动了一次（隐藏窗口，pid 16400），完成同步、检查、状态核对后，已通过 `POST /api/system/stop` 停掉（健康检查已不通、无 node 进程残留），两个账号的 desired-runs 与开始时一致（仍是 stopped / user-stopped）。**未开启任何 `AUTO_CLAIM_*` 开关**（`runtime/settings/*.json` 命中 0 处），未碰 `runtime/accounts` 与任何凭据。

## 6. 测试与门禁

| 项目 | 结果 |
| --- | --- |
| 兼容性门禁 7 个测试文件 | **41 / 41 通过**（原 40 条 + 本次新增 1 条空串用例） |
| 版本链路 14 个测试文件 | **84 / 84 通过**（含 experience-settlement、静态配置路径、版本界面等） |
| 数据同步相关 3 个测试文件 | **20 / 20 通过** |
| 业务回归 5 个测试文件 | **60 / 61 通过**；1 条失败与本次巡检无关，见下 |
| 类型门禁 `tools/typecheck.mjs` | 致命 **0** 处 / 基线 0 |
| 真实包审计（35eb7 → 899f0） | compatible，0 条原因，17/17 加载器，809 花名 |
| 语法检查 `node --check work/game-data-compatibility.mjs` | 通过 |

失败的那 1 条是 `work/system-package-plan.test.mjs` 的 `buildPackagePlan closes over relative runtime imports`：期望打包清单覆盖所有相对引用，实际多出 4 个新模块（`cyclic-note-line.mjs`、`flower-upgrade-line.mjs`、`plant-selection-log.mjs`、`cli-command-line.mjs`）。这四个文件是巡检期间同一工作目录里**另一批未提交的拆分改动**（同时改了 `inspect-garden-dryrun.mjs` 和 3 个测试文件），不是本次巡检改的，本次没有动它们，也没有纳入提交。类型门禁在 19:03 第一次跑时也曾被那批改动里漏掉的 import 报过 2 处找不到名字，19:09 复查时对方已补好，恢复为 0。

## 7. 本次改动的文件

代码与测试（只有数据审计规则一处代码改动）：

- `work/game-data-compatibility.mjs`（+4 行：空串按「没有值」处理）
- `work/game-data-compatibility.test.mjs`（+29 行：新增 1 条回归测试）

本地基线：

- `work/game-pkg-latest/*`（Manifest、`tar/game.js`、`tar/modules.json`、`tar/api_permission`、CERT/SIGN、`2021004163668677.tar`、`tar/src/settings.69204.json`；旧的 `tar/src/settings.9d16b.json` 删除，因为新包里资源设置文件名换成了 69204）
- `work/game-pkg-2021004163668677-latest.bin`
- `work/latest-game-info.json`（appVersion 530.0.16、pkgUrl 换成当前官方）
- `work/g-data.899f0.text`（新增）
- `work/resources-config-12fcf.json`（新增；历史版本的基线文件保留不动）

文档：

- `docs/specs/2026-12-15-official-update-530.0.16/report.md`（本文件）

**没有修改任何运行期业务代码**。

## 8. 没做的事与理由

| 项 | 理由 |
| --- | --- |
| 实机 `once`（9905） | 现有自动化命中的接口、参数、返回结构、配置表全部未变，本次业务代码零改动；新增能力都没有接入自动化，跑一次实机验证不到新路径。若后续接入蝴蝶兰首抽、分享位 100，或官方切回 530.0.22，再按 18.5 的要求实机验证 |
| 把 530.0.22 当基线 | 它已被官方换下，当前接口返回 530.0.16 |
| 接入任何新活动 / 抽奖 | 按 §18.1：抽奖不做，需玩小游戏的不做，SDK 联动不做；唯一可考虑的是蝴蝶兰首抽免费，需先确认在架与资格 |
| 修 `system-package-plan` 那 1 条红 | 属于另一批未提交拆分改动，不在本次巡检范围；本次没有改那 4 个新模块 |

## 9. 风险与遗留

- **官方版本可能再次来回切**：530.0.22 → 530.0.16 是同一天的切换。如果官方再推带 `createShareVideoOrder` 的版本，看视频/分享奖励可能要求先下广告订单并携带广告凭证（`adRewardCipher`），现有 `gs.usr.share` 请求可能被拒。届时必须先实机确认，再决定是否适配。
- 空串字段规则只放宽「基线是空串、候选省略」这一种情况；非空值被删仍然报错，不会把真正的字段丢失放过去。
- 新活动（巧理花庭、百戏台、圣诞/新年抽奖、分享位 100）当期奖励本次都没拿；如果以后要拿，需要先做可实现性验证并遵守「默认关 + 实机验证」。
- 巡检期间工作区有另一批未提交改动（拆分 4 个新模块），`system-package-plan` 的 1 条红由那批改动引起；那批收尾时需要把这 4 个模块登记到打包清单。

## 10. 复核证据在哪

- `runtime/tmp/official-530.0.16/`：抓取与审计脚本（`fetch.mjs`、`analyze.mjs`、`diff-tables.mjs`、`features-530*.mjs`）、`out-table-diff.json`、`out-diff-22-16.json`、`data/g-data.899f0.text`、`extract/`
- `runtime/tmp/official-530.0.22/`：被换下的 530.0.22 整套包与数据，用于对比
- `runtime/game-data/candidates/mxol9a1m-cf5203e5-91e8-422e-8986-cee9a2e2131d/compatibility-report.json`：本次实际同步生成的兼容报告
- `runtime/status/game-release-active.json`、`runtime/status/game-version-status.json`、`runtime/status/game-data-status.json`：发布指针与界面状态
