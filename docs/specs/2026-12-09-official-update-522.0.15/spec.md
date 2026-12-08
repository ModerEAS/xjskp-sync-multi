# 官方版本 522.0.8 → 522.0.15 兼容性巡检与升级

Status: Frozen
日期：2026-12-09
执行：每日游戏版本兼容性巡检（定时任务 schedule-f732b57c）

## 1. 背景

定时巡检在 2026-12-09 01:10 被唤起。执行时官方版本已从上次记录的 522.0.14 推进到 **522.0.15**
（实时查询：`query-official-game-version.mjs`，profile 2088422287159905）。

同时发现两个**长期存在的门禁噪音**，它们让"版本升级门禁"事实上永远无法通过：

1. `auditGameCodeCompatibility` 把契约里 `evidence==="reference"` 的 4 个"权威快照标识符"
   （`gs.orderFlower.finish`/`refreshOrder`/`gs.orderCustomer.enter`/`refreshOrder`）当成"包里查不到 = 不兼容"，
   对**任意一对新旧包**都恒报 `unverified-interface`。
2. `auditAutomationGameContract` 用 `argKeys` 与官方 IArg **严格全等**，
   `gs.orderCustomer.finishOrder/rejectOrder` 官方 schema 是 `{npcId, guestNpcIdList}`、本工程只发 `{npcId}`，
   于是对每个真实包都恒报 `argument-schema-fields-changed`。

3. 自动化本地基线数据（`work/g-data.fe15e.text`，270 表 / 32,121 行）**远比 522.0.8 陈旧**，
   而当前本地包 `index.f80f3` 实际引用的是 `g-data.7eb77`（355 表 / 45,009 行）。
   控制台 12:06 的"候选数据不兼容"（13 条 `missing-field:c_item.name1`）就是这个陈旧基线造成的**假失败**。

## 2. 目标

1. 对 522.0.15 给出三类结论：兼容 / 需适配 / 不可协议化。
2. 修掉上述三条噪音，让门禁对**真实包**给出有意义的结论。
3. 把本地包、本地数据基线、控制台版本状态刷新到 522.0.15，让界面显示"已检查 / 最新"。

## 3. 非目标

- 不实现 crossGuide / ipFlowerDance 的 SDK 通道（非 `gs.*` 协议，且被服务端 `crossGuideSwitch` 门控）。
- 不开启任何 `AUTO_CLAIM_*` 开关。
- 不改服务器端口、不重启控制台进程（除受管后台任务）。

## 4. 版本与包取证

| 项 | 522.0.8（旧基线） | 522.0.15（当前官方） |
| --- | --- | --- |
| 包字节 | 3,078,892 | 3,079,601 |
| 包 sha256 | — | `43587874eff9cd692b5e4594e77ce6b183e16cfe60eccc52ede246075949eac3` |
| Manifest `<appVersion>` | 522.0.8 | 522.0.15 |
| `tar/game.js` 字节 | 11,626,922 | 11,632,140 |
| `tar/game.js` sha256 | `44f56ec29715bb74f5656defb4d6f894768e2554d40b906b0a726c10c20c450d` | `587104770c0673a9b8cdb57635da5004baf1c225c2397f9f8f7b5a2947072b14` |
| resource bundle 索引 | `assets/resources/index.f80f3.js` | `assets/resources/index.5447a.js` |
| g-data 版本 token | `7eb77` | `35eb7` |
| g-data 字节 | 7,551,174 | 7,551,583 |
| g-data sha256 | `9ce8547c1c1dbce5fb446272fd67bba188cd74e1aebe1bfe90dee6aa8bc738bf` | `2954429755e62320a7b2d3e9df14f1334c450c785dfefb1d40d2668aad804b49` |
| 表数 / 总行数 | 355 / 45,009 | 355 / 45,010 |

中间还经过 522.0.14（`gameJsSha256=33163e3a…`、`g-data.b0b61`，355 表 / 45,010 行）。
522.0.14 → 522.0.15 只有 **1 张表**变化（见 §6），522.0.8 → 522.0.15 共 9 张。

## 5. 代码面结论（兼容，无需改协议代码）

| 指标 | 522.0.8 | 522.0.15 | 变化 |
| --- | --- | --- | --- |
| 去重 `gs.*.*` 接口 | 772 | 772 | **0 增 / 0 删 / 0 改名 / 0 次数变化** |
| `mo.DS.setSingle` schema | 1,546 | 1,546 | **0 增 / 0 删** |
| 契约审计（`auditAutomationGameContract`） | — | — | 修复后 **compatible，0 reasons** |
| 代码兼容门（`auditGameCodeCompatibility`） | — | — | 修复后 **compatible，0 reasons** |

522.0.14 → 522.0.15 的 `game.js` 只有 **27 个 hunk / 净 +413 字节**，逐条归类：

| 类别 | hunk 数 | 说明 |
| --- | --- | --- |
| 资源 hash 更名 | 12 | `20bc4→f7ea3`、`7f59b→5447a`、`1877→82ed`、`0a78→5a66`、`be63b→399cd` |
| 版本常量 | 6 | `522.0.14 → 522.0.15`（含 `modules.json` 与内嵌 module 清单） |
| 新增 NPC 站点门控 | 5 | 新增 `sys_npcStation` 变化监听 `_onOpenChanged/_checkVsb`，NPC 站皮肤随系统开关显隐 |
| NPC 皮肤 60113 特殊处理 | 4 | `60113==c&&(c=a.defaultSkinId)`；皮肤列表/剧情奖励列表里过滤 60113 |
| 新手引导判定 `judge_npc_count` | 1 | 新增引导判定器：按 `c_npc` 统计已拥有 NPC 数，配合 c_guide 的 `1017/10170/10171` |

> 判定：**全部是客户端 UI/引导侧改动**，没有新增或修改任何 `gs.*` 接口与 IArg/响应 schema，
> 也**没有**新增可协议化的奖励来源。

## 6. 配置面结论

### 6.1 522.0.8 → 522.0.15（9 张表，全部非阻碍）

| 表 | 行数 | 变化 | 对自动化影响 |
| --- | --- | --- | --- |
| c_flower | 731 → 731 | 3 行移除 `isBlockPic`（23708/23724/23762） | 无（审核屏蔽标记） |
| c_flowerVase | 130 → 130 | 1 行移除 `isBlockPic`（3135） | 无 |
| c_guide | 497 → 497 | 6 行：`1017/10170/10171` 的 `judge` 改 `judge_npc_count:1,12`，且 `option.isEnd=1` | 无（新手引导） |
| c_help | 295 → **296** | 新增 `act_linkDance` | 无（帮助文案） |
| c_item | 7,828 → 7,828 | 1781 花之舞积分改名/改描述；3133 新增获取途径 `getWay*` | 无（文案 + 展示字段） |
| c_npc | 17 → 17 | 4001 台词去掉角色名 | 无 |
| c_npcDialog | 3,927 → 3,927 | 2 行（`type`、`name`） | 无 |
| c_npcPlot | 226 → 226 | 22 行章节标题改写（霍医师线） | 无 |
| c_rwd | 258 → 258 | 371 行 `[[1117,4],…]` → `[[1117,3],…]` | 无（该档不在自动化奖励断言内） |

**与自动化强相关的表全部零变化**：`c_share`、`c_shop_giftbag`、`c_orderRwd`、`c_orderFlower`、
`c_orderCustomerNpc`、`c_benefitBox`、`c_task_dly`、`c_waterwheel`、`c_gameCfg`、`c_actCyclicNote`、
`c_actCyclicStory`、`c_sign`、`c_mail`。

### 6.2 522.0.14 → 522.0.15（1 张表）

只有 `c_guide` 的 3 行 `judge` 字段（`judge_npc_count:1,12`）。

## 7. 活动面结论（新增 / 结束）

- `c_act*` 共 **113 张表**，522.0.14 → 522.0.15 **表集合与行数完全一致**（无新增、无下架）。
- 与自动化相关的两个活动接口表零变化：
  - `c_actCyclicNote`（36 行）：`gs.actCyclicNote.enter/recvTaskRwd` 参数未变；
  - `c_actCyclicStory`（5 行）：`gs.actCyclicStory.enter/recvOrderRwd` 参数未变。
- `c_actIpFlowerDance`（15 行，花之舞联动）：走 `modosdk` 的 `crossGuide*` SDK 通道 +
  `crossGuideSwitch` 服务端开关，**不是 `gs.*` 协议**，本工程无法也不应协议化（见 §9）。
- 无活动达到"已结束"判据（c_act 行未消失、c_open 未关闭、客户端仍引用），**本次无归档动作**。

## 8. 本次修复

### 8.1 reference 接口不再算未验证（`work/game-code-compatibility.mjs`）

新增 `options.referenceInterfaces`，把契约里 `evidence==="reference"` 的接口从
"未验证/已移除"判定中排除；`audit.reasons` 因此对真实包归零。
`work/game-release-candidate-sync.mjs` 显式传入该列表（否则升级链路仍恒 incompatible）。
**不放水**：未列入 `referenceInterfaces` 的同名接口仍按"包里查不到"判不兼容（有回归测试钉死）。

### 8.2 可选入参不再算契约破坏（`work/automation-game-contract.mjs`）

契约条目新增 `ignoredArgKeys`。`gs.orderCustomer.finishOrder` / `rejectOrder` 登记
`ignoredArgKeys: ["guestNpcIdList"]`（官方 schema 有、本工程不发）。
全等比较时先剔除这些字段；**未登记的新增字段仍然报错**（有回归测试钉死）。

### 8.3 本地数据基线换到包实际引用的版本

`work/g-data.fe15e.text`（270 表）是远早于 522.0.8 的陈旧数据。改为
`work/g-data.7eb77.text`（当前 522.0.8 包所引用的版本，355 表 / 45,009 行），
并登记 `work/resources-config-f80f3.json` 作为解析依据。
控制台 13 条 `missing-field:c_item.name1` 假失败随之消失（`7eb77 → 35eb7` 审计 0 reasons）。

### 8.4 本地包与版本状态升级到 522.0.15

- `work/game-pkg-latest/` 全量替换为 522.0.15 解包产物（Manifest / game.js / modules.json / CERT / SIGN / tar）；
- `work/game-pkg-2021004163668677-latest.bin` 替换为 522.0.15 官方包；
- `work/latest-game-info.json` 刷新为 522.0.15；
- `work/g-data.35eb7.text`、`work/resources-config-5447a.json` 落盘；
- 代码 bundle `522.0.15-587104770c06`、数据 bundle `35eb7`、联合指针 `522.0.15-587104770c06--35eb7` 登记完成。

## 9. 三类结论

### 兼容（无需改码）

- 772 个 `gs.*.*` 接口与 1546 个 DS schema 零变化。
- 全部自动化相关的次数/冷却/上限/奖励表零变化（`c_share`、`c_orderFlower`、`c_benefitBox`、`c_task_dly` 等）。
- `c_actCyclicNote` / `c_actCyclicStory` 参数与奖励未变。

### 需适配（已在本提交内完成）

| 项 | 改法 |
| --- | --- |
| reference 接口误判 | `auditGameCodeCompatibility` 增 `referenceInterfaces`，release 链路传入 |
| `guestNpcIdList` 契约噪音 | 契约增 `ignoredArgKeys`，两个顾客单接口登记 |
| 陈旧数据基线 | `work/g-data.7eb77.text` + `resources-config-f80f3.json` 取代 fe15e |
| 本地包陈旧 | `work/game-pkg-latest` 升到 522.0.15 |

### 不可协议化

| 功能 | 原因 |
| --- | --- |
| crossGuide 跨游戏联动 / 花之舞（actId 7801） | 走 `modosdk.sdkRun("crossGuideQueryBind"/"crossGuideJump"/"crossGuideTaskReport")`，不是 `gs.*` 协议；且被服务端 `crossGuideSwitch` 门控 |
| NPC 站点 `sys_npcStation` / `sys_npcTrade` 皮肤与红点 | 纯客户端 UI 显隐与皮肤资源；交易本身沿用既有 `gs.productExchange.*`、`gs.npcTrade.*`（未变化、本工程未接入） |
| `judge_npc_count` 新手引导判定 | 纯客户端引导逻辑 |

## 10. 验收

见 [acceptance.md](acceptance.md)；进度见 [progress.md](progress.md)，风险见 [notes.md](notes.md)。
