# 进度（等级相关：升级弹窗付费/广告奖励核实 + 协议化领取）

## 2026-12-08 · levelup-ad-reward 子代理

### 阶段一：只读取证 + 受控实机探测（已完成）

只读取证（客户端 `work/game-pkg-latest/tar/game.js`、配置 `c_share`、日志）：

| 项 | 结论 |
| --- | --- |
| `c_share[4]` 完整行 | `{name/sName:"等级提升分享", tag:"sharingLvlUp", limitType:1, limit:50, hasShare:1, shareVideoConv:1, award:[[7,5],[1,5],[11,1000]], openId:"share_LvlUp", shareBg:"4", id:4}`；`limitType=1` = 按天重置；**行内无 lvl 字段** |
| `shareTot` 记账 | `ShareMgr._onSyncData` → `e.shareTot && this.updateTot(e.shareTot)`；`getMb(shareId)` 读 `{tmpId, shareCnt, recvCnt, recvTime, uTime}`，当日已领次数 = `recvCnt`；`limit 判定``a=o.limit, c=getMb(r).recvCnt, return a && c>=a`（@8286688 附近） |
| `gs.usr.share` 入参 | `netShare(shareId, ext)` → `request2("gs.usr.share",{shareId,ext})`（@8176716）。`ext.opType`：1=看视频直发、2=分享（`shareVideoConv=1` 时 PC 无分享 SDK 会被改写成 1）。`ext.id`：本入口 = **升级后的等级**（`_tap_btn_share` → `UT.share(4,{opType:2,id:lvl})` @974388） |
| 服务端返回体 | 成功发奖：含 **`$usrTot`**（背包/货币增量）+ `taskTot` + `shareTot`（+ `statisticsTot`）；被静默忽略（已领过该等级）：**只有 `taskTot`/`shareTot`，无 `$usrTot`**。业务错误：`errMsg` = `{"code":"$argErr"}` / `{"code":"$fml_notJoined"}` / `{"code":"$cfg_error"}` / `{"code":"freeWater_tips1"}` |
| 是否只能在弹窗点 | **协议层不校验**。客户端 `UT.share` 只读 `c_share` 做 `isCanShare/isCanAd`（SDK 能力 + openId + 次数），**没有任何"是否在弹窗里"的判断**；`PUsrLvlUpDlg` 只是唯一 UI 入口 |

受控实机探测（**只碰 9905，共 3 次，间隔 ≥ 30 秒，每次只改一个变量**）：

| # | 时间 | 请求 | 结果 | 元宝 | 金币 | 水滴 |
| --- | --- | --- | --- | --- | --- | --- |
| 基线 | 23:01 | — | — | 472 | 34452 | 624 |
| ① | 23:01 | `shareId:4, ext:{opType:1, id:8}`（当前等级） | `ok:true`，返回键 `[$usrTot,taskTot,shareTot,statisticsTot]` | 472 | 34452 | 624 |
| 验证 | 23:03 | 普通 `once`（读权威状态） | — | **477** | **35452** | **644** |
| ② | 23:03 | `shareId:4, ext:{opType:1, id:8}`（**重复同一等级**） | `ok:true`，返回键只剩 `[taskTot,shareTot]` | 477 | 35452 | 651 |
| ③ | 23:04 | `shareId:4, ext:{opType:1, id:7}`（**历史等级**） | `ok:true`，返回键只剩 `[taskTot,shareTot]` | 477 | 35452 | 691 |

**结论**：
1. 服务端**接受**"不在弹窗里"的 `share(4)`：距真实升级已 26 小时的 9905，第一次请求就真实发奖，
   元宝 **472→477**、金币 **34452→35452**（与 `c_share[4].award` 精确吻合）。
2. 每个**当前等级**只有一次发放机会；重复发同一等级、或发历史等级，服务端**静默返回成功但不发奖**
   （响应里没有 `$usrTot`）→ **9905 已错过的 5→7、7→8 两次升级，协议层补不回来**。

### 阶段二：实现（已完成，默认关闭）

- 新增 `work/level-up-share-reward.mjs`（424 行）+ `work/level-up-share-reward.test.mjs`（366 行，19 项）。
- 账号设置新增 `claimLevelUpShareReward`（**默认 false**，4 处改动，只追加不改既有键）。
- 触发：事件驱动（同一次同步内比较 `lastObservedLevel`）；每升 1 级 1 次；每天最多 3 次；
  本地持久化 `runtime/system/level-up-share-rewards/<profileId>.json`，重启不重复；
  **绝不遍历历史等级、绝不按天刷额度**（硬约束写进模块头注释）。
- 控制台：`app.js` + `queue-dashboard-view.js` 增加「升级弹窗分享/看视频奖励」开关与风险文案。
- dryrun 接线：**未直接改**（该文件由 dryrun-integrator 独占），补丁见
  `runtime/tmp/dryrun-patch/levelup-ad-reward.md`（已在副本上 `--check` 通过）。

### 阶段三：提醒（已完成）

- `queue-dashboard-view.js` 经验保护卡片常驻一行：
  「升级弹窗提醒：刚升级时游戏里的升级弹窗有『分享/看视频领 元宝5 + 水滴5 + 金币1000』，关掉就没了（后台补不回来），想拿请手动点一下。」
- `app.js`「重新布防」确认框追加同样提醒（含当前记录等级）。

### 命令与结果

| 命令 | 结果 |
| --- | --- |
| `node --test work/level-up-share-reward.test.mjs` | 19/19 通过 |
| `node --test work/system-profile-store.test.mjs work/system-profile-settings-protocol.test.mjs` | 51/51 通过 |
| `node --test work/system-public-app.test.mjs work/system-ui-copy.test.mjs` | 94/94 通过 |
| `node --test work/system-package-plan.test.mjs` | 7/7 通过 |
| `node --check`（新增模块 + 测试 + profile-store + 三个前端文件） | 全部 exit 0 |
| `node --test work/system-queue-dashboard-view.test.mjs` | **既有失败**（该测试夹具缺 `levelReward` 视图，属 level-reward 代理的卡片，不是本次新增；另有 1 项缺 docs/specs/2026-08-03 文件）。用补全夹具的临时副本验证：23/24 通过，我的 7 个开关渲染正常 |
| `node --test work/runtime-artifact-baseline.test.mjs` | **既有失败**：`gs.mail.*` 7 个 iface 来自另一代理新增的 `work/mail-state.mjs`（未登记契约），与本次无关 |
| `node --test work/system-profile-settings-service.test.mjs` 等 7 个设置文件 | 7 项失败均为 `settingsMigrations.videoRewardsDefaultOn` 快照差异（另一代理改的默认值迁移），与本次无关 |

### 实机环境恢复

- 9905：`desired-runs` = stopped（探测前后一致），`active-tasks` 为空，无 dryrun node 进程，
  `runtime/settings/2088422287159905.json` 未被修改（mtime 仍为 22:38:49，无 `claimLevelUpShareReward` 键）。
- 主号 2088452519744405：全程未触碰（`desired-runs` = stopped）。
- 控制台 43722：**探测期间（23:01–23:04）仍在运行；23:20 复核时 pid 21612 已不存在、端口无监听**——
  疑似被其它代理/人工停止，不是本次操作导致（本次从未 stop 控制台）。
