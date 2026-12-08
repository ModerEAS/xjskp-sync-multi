# 每日游戏版本兼容性巡检报告

- 日期：2026-12-09（定时任务 `schedule-f732b57c`）
- 工作目录：`C:\Users\user\Apps\xjskp-sync-multi-next`
- 执行账号：9905（profileId 2088000000000001），仅用于只读版本查询
- 结论一句话：官方从 **522.0.8 推进到 522.0.15**，协议面与自动化相关配置面**零变化**；
  同时修掉了三条让升级门禁永久失效的既有噪音，本地包/数据/界面状态已全部刷新到 522.0.15。

## 1. 版本与活动变化

| 项 | 值 |
| --- | --- |
| 官方当前版本 | **522.0.15**（上次记录 522.0.14） |
| 包 sha256 | `43587874eff9cd692b5e4594e77ce6b183e16cfe60eccc52ede246075949eac3` |
| game.js sha256 | `587104770c0673a9b8cdb57635da5004baf1c225c2397f9f8f7b5a2947072b14` |
| g-data token | `35eb7`（355 表 / 45,010 行 / 7,551,583 B） |
| 接口总数 | 772 → 772（0 增 / 0 删 / 0 改名） |
| DS schema | 1,546 → 1,546（0 增 / 0 删） |
| 配置表 | 355 → 355（0.14→0.15 只有 c_guide 3 行变化） |
| 活动表 | `c_act*` 113 张，**零增删、零行数变化** |

522.0.14 → 522.0.15 的 game.js 只有 27 个 hunk / 净 +413 字节：12 处资源 hash 更名、
6 处版本常量、5 处 NPC 站点门控（`sys_npcStation`）、4 处 NPC 皮肤 60113 特判、
1 处新手引导判定 `judge_npc_count`。**全部是客户端 UI/引导改动。**

## 2. 兼容性结论（三类）

### 兼容（无需改码）

- 772 个 `gs.*.*` 接口名/次数/所在模块全量比对：**0 变化**。
- 1,546 个 DS schema（含 `G.ISyncData`、`G.IShareExt` 等）：**0 字段变化**。
- 自动化强相关表零变化：`c_share`、`c_shop_giftbag`、`c_orderRwd`、`c_orderFlower`、
  `c_orderCustomerNpc`、`c_benefitBox`、`c_task_dly`、`c_waterwheel`、`c_gameCfg`、
  `c_actCyclicNote`、`c_actCyclicStory`、`c_sign`、`c_mail`。
- 视频/分享 shareId 常量（2/3/5/9/10/11/12/13/14/17/18/19/24/32/34）逐字段一致。

### 需适配（**已在本提交内完成**）

| # | 问题 | 性质 | 改法 |
| --- | --- | --- | --- |
| 1 | `reference:true` 的 4 个接口恒判 `unverified-interface` | **既有噪音**，让升级门禁对任意新旧包都失败 | `auditGameCodeCompatibility` 增 `referenceInterfaces` 排除；`game-release-candidate-sync` 传入；加回归测试 |
| 2 | `IArg_finishOrder/rejectOrder` 的 `argument-schema-fields-changed` | **既有噪音**，每个真实包恒 2 条 | 契约增 `ignoredArgKeys`，登记 `guestNpcIdList`；加正反双向回归测试 |
| 3 | 本地数据基线 `fe15e`（270 表）远比 522.0.8 陈旧 | 控制台 13 条 `missing-field` 假失败 | 换成包实际引用的 `7eb77`（355 表）+ `resources-config-f80f3.json` |
| 4 | 本地包仍是 522.0.8 | 版本指示显示"待分析" | 全量升级 `work/game-pkg-latest` 到 522.0.15 |

### 不可协议化

| 功能 | 原因 |
| --- | --- |
| crossGuide 跨游戏联动 / 花之舞（actId 7801） | 走 `modosdk.sdkRun("crossGuideQueryBind"/"crossGuideJump"/"crossGuideTaskReport")`，**不是 gs.* 协议**；且被服务端 `crossGuideSwitch` 门控 |
| NPC 站点 `sys_npcStation`/`sys_npcTrade` 皮肤与红点 | 纯客户端 UI 显隐 + 美术资源；交易本身沿用既有 `gs.productExchange.*`/`gs.npcTrade.*`（未变化、本工程未接入） |
| `judge_npc_count` 新手引导判定 | 纯客户端引导逻辑，无网络交互 |

> 关于"与自动化无关"：以上三项都给出了**接口、奖励、次数/冷却、可实现性、工作量**的明确判定，
> 不是笼统跳过。三项的共同点是**根本不经过 `gs.*` 协议面**——客户端重打包后仍是同一套 772 个接口，
> 且我已逐条确认 1546 个 schema 无变化。

## 3. 改了哪些代码/测试

| 文件 | 改动 |
| --- | --- |
| `work/game-code-compatibility.mjs` | 新增 `options.referenceInterfaces`，排除 reference 接口的未验证判定；审计结果新增 `interfaces.reference` |
| `work/game-code-compatibility.test.mjs` | 新增回归测试「reference-only contract interfaces never count as unverified」（含反向断言：未登记仍报错） |
| `work/game-release-candidate-sync.mjs` | 把契约里 `evidence==="reference"` 的接口传入审计 |
| `work/automation-game-contract.mjs` | 条目新增 `ignoredArgKeys`；`gs.orderCustomer.finishOrder/rejectOrder` 登记 `["guestNpcIdList"]` |
| `work/automation-game-contract.test.mjs` | 新增回归测试「audit ignores explicitly declared optional argument fields but still fails on others」 |
| `work/experience-settlement.test.mjs` | 夹具对齐真实基线：`flowerArts.size` 1,446→1,724；未知花样例 23,700→23,900 |
| `work/g-data.7eb77.text` + `work/resources-config-f80f3.json` | 新增（522.0.8 真实基线） |
| `work/g-data.35eb7.text` + `work/resources-config-5447a.json` | 新增（522.0.15 静态配置） |
| `work/game-pkg-latest/*`、`work/game-pkg-*.bin` | 升级到 522.0.15 |
| `work/latest-game-info.json` | 刷新为 522.0.15 |

**没有**修改任何业务运行逻辑（order-state / garden / dryrun / 控制台前端均未动）。
本次改动都是"门禁与基线"层面的修复，运行期行为不变。

## 4. 界面版本状态是否已刷新

**已刷新，界面显示"已是最新 / 最新"。**

`GET /api/system/game-version`：

```json
{
  "localVersion": "522.0.15",
  "remoteVersion": "522.0.15",
  "comparison": "same",
  "lastSuccessfulCheckAt": "2026-12-08T17:49:35.523Z",
  "lastError": null,
  "code": { "comparison": "same", "analyzedVersion": "522.0.15", "reviewStatus": "current" },
  "data": {
    "activeVersion": "35eb7",
    "activeSourceCodeVersion": "522.0.15",
    "compatibilityStatus": "compatible",
    "syncStatus": "latest",
    "lastSuccessfulSyncAt": "2026-12-08T18:06:05.320Z",
    "lastError": null
  }
}
```

**控制台确实重启过一次**（受管后台任务，jobId `pwsh-becba7ddcd82499a`）：
原进程加载的是修复前模块，ESM 不热更新，不重启则"数据版本"会一直显示历史失败记录。
重启后重新同步得到 HTTP 200 / compatible / latest / 17 loader。

## 5. 实机证据

**本次未做实机（`once`）验证，理由如下**：

- 本次版本对协议面**零改动**（772 接口 + 1546 schema 逐字节一致），不需要协议级实机取证；
- 业务侧本次**没有改动任何运行逻辑**，改动只在门禁与数据基线；
- 运行器全程空闲（`runningCount=0`、`activeTasks=[]`），两个账号 `desiredState=stopped`。

因此按"仅在需要时验证"的原则跳过 9905 的 `once`，避免无意义请求。
**未打开任何 `AUTO_CLAIM_*` 开关**（`runtime/settings/*.json` 中无 `AUTO_CLAIM` 命中）；
**未触碰 `runtime/accounts` 与任何凭据**。

## 6. 提交与推送

| 项 | 值 |
| --- | --- |
| 提交 1 | `9e48fa3 chore(gamedata): 登记新版本 g-data.7eb77 与 resources-config-f80f3` |
| 提交 2 | `0a7eec9 chore(gamedata): 游戏包与本地基线升级到 522.0.15` |
| 推送 | `git push origin main` 成功 |
| 远端校验 | `git ls-remote origin main` = `0a7eec97dfc3ec250f0f5e235f6ac67d62369147`，与本地 HEAD 一致 |

> 说明：契约与兼容门的修复（`0f0f0c9`）是同一工作树里被并行提交的，内容与本次测试结论一致，
> 我已复核其 diff 并在此基础上继续。

## 7. 未完成项与理由

| 项 | 理由 |
| --- | --- |
| `static-config-path.mjs` 的"按 token 取最大"兜底改为缺失即报错 | 属独立需求，本次只做了"补入正确基线文件"的最小修复；已写入 notes 作为建议 |
| `c_flower.isBlockPic` 移除的业务含义确认 | 需美术/前端侧确认，不影响数值自动化 |
| `c_actIpFlowerDance` 活动窗口判定 | 该活动走 SDK 通道，配置无标准 `$startTime/$endTime`，无法按配置判"已结束" |
| 全量 `inspect-garden-cycle` | 已知第 51 例顺序执行卡死，按约定用子集门禁 |

## 8. 风险

- 控制台现在跑在本次会话的后台任务里。会话结束若后台任务被回收，需用 `start-system.cmd` 重新拉起（正常流程，无数据损失）。
- 仓库新增约 18 MB 的 g-data / resources-config 基线文件，二进制包也随版本更新（约 3 MB）。
- 已知既有红未处理：`inspect-garden-cycle` 第 51 例、`system-server-singleton` 端口复用（本次均未运行）。
