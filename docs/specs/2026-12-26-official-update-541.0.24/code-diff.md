# 官方 541.0.21 → 541.0.24 代码面差异分析（只读）

已读手册：docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md

- 分析对象：旧版 541.0.21 冻结副本 `runtime/tmp/official-541.0.24/code-analysis/baseline-541.0.21-game.js`（与 `runtime/tmp/official-541.0.21/extract/tar/game.js` 同哈希 `d0a9b4f1…`，12,084,414 字节）；新版 `runtime/tmp/official-541.0.24/extract/tar/game.js`（12,084,649 字节，sha256 `2d0f2e199d6fb3cb68cf9dcbfb4b88b34707d634af2df649dcfca0c5851a4213`）。
- 本次只读侦察，未修改 `work/` 业务代码、未提交、未登录、未发业务请求。所有证据在 `runtime/tmp/official-541.0.24/code-analysis/`。
- 结论：**兼容，无需改自动化代码**。接口字面量、并集、schema 全部零增减；自动化当前契约 93 条在新包全部通过（旧版分析时的 92 条是旧快照，期间 `gs.monthFlower.buy` 已登记进契约，此次也通过）。差异是少量客户端修补、浏览器包名分支和资源/版本哈希，没有新玩法或新协议接口。

## 1. 核心计数

| 检查项 | 541.0.21 | 541.0.24 | 变化 |
| --- | ---: | ---: | --- |
| `gs.*.*` 字面量接口集合 | 787 | 787 | +0 / -0；总出现 869 → 869，次数变化 0 |
| IArg schema 推导的接口 | 888 | 888 | +0 / -0 |
| 字面量 ∪ schema 推导（加旧契约 composed `gs.actYzCall.dailyRecv`） | 1088 | 1088 | +0 / -0 |
| DS schema（`G.* setSingle`） | 1594 | 1594 | 新增 0、删除 0、改动 0 |
| 自动化契约条目 | 93（当前工作区） | 93 | 4 reference + 1 composed + 2 dynamic-schema 为旧有无字面量条目，均与本次无关 |
| 契约交叉审计 | — | compatible，reasons `[]` | 非 reference 89 条全部 preserved；provenByIArg 2、composed 1、removed 0、unverified 0 |
| 响应闭包审计 | — | compatible，reasons `[]` | 20 个响应根，检查 316 个 schema；新包自比同样 compatible `[]` |

- 接口字面量证据：`interface-diff.json`；并集证据：`interface-union-diff.json`、`interface-union-output.txt`。
- 与上次 541.0.21 分析相比，自动契约新增的仅是 `gs.monthFlower.buy`（schema 证据），541.0.21 与 541.0.24 均能通过；`argSchema` 条目 76/76 新旧形状与参数键完全一致，86 条有字面量且出现次数全同。
- 7 个无字面量条目与上次一致：4 个 reference（`gs.orderFlower.finish`、`gs.orderFlower.refreshOrder`、`gs.orderCustomer.enter`、`gs.orderCustomer.refreshOrder`，审计按设计直接记 present，是既有盲点）、1 个 composed（`gs.actYzCall.dailyRecv`，提取参数字段仍只有 `batchId`）、2 个 dynamic-schema（`gs.actCyclicNote.enter`、`gs.actCyclicStory.enter`，入参 schema 新旧一致）。本次没有新增契约噪音。
- 自动化代码现状提示：`work/automation-session-ws.mjs` 等 3 个模块仍硬编码 `PACKAGE_NAME = "cn.hysj.zfb.minigame"`。新包仅当客户端上报 `platform`/`pcPlatform` 为 `browser` 时给该包名追加 `.browser`；非浏览器平台路径不变。本次未改 work，也未实机验证服务端对 `.browser` 包名的行为。

## 2. 源码差异（187 行中 10 行变动，真实代码改动仅两处）

文件字符数 12,058,131 → 12,058,366（+235）；按行哈希对比仅 10 行变更（证据 `line-diff.mjs` 输出、`line-shapes.mjs`、`diff-changes-output.utf8.txt`、`semantic-contexts.txt`）。

### 2.1 仪式/活动交互修复（主包第 114 行长行）

1. **新增一条资源映射**：`"dy/bubble/9046.png":{s9g:[34,40,59,62]}`（新增 41 字符）。没有新增控制器、接口或配置读取分支。
2. **圣诞分享码/召回码输入校验修复**：`PActChristmasCode26Dlg._tap_btn_sure` 由 `o.length < 3` 放行改成 `o.length < 4` 放行，并把 `r=o[3]` 改为 `r && ...` 后才解析 `r.charAt(0..2)`。旧逻辑在 3 段输入时 `r` 为未定义会报错；新逻辑长度不足直接提示 4367，并要求额外树位段合法才调用 `getDst`。
3. **圣诞签到领取空记录修复**：签到界面 `_tap_btn_recv` 在 `taskRcdMgr.getMb(0)` 为空时，旧逻辑直接不动作；新逻辑改为调用 `refreshTask` 后刷新数据（有记录时仍走原 `recv` + `ActSignUpdate` 触发）。

### 2.2 登录初始化增加浏览器包名分支（第 137 行）

- 在 `ModoSdk.getPackageInitUrl` 之前读取 `Driver_hmzfbxyx.getSystemInfo()`，取 `platform`、`pcPlatform` 转小写；任一等于 `browser` 时把 `cn.<gameName>.zfb.minigame` 改成追加 `.browser` 的包名，再用于初始化 URL 及后续会话包名上报；非 browser 保持旧包名。
- 同区域后续大量变量名变化是同次压缩重命名的结果，未发现额外行为变化。

### 2.3 版本、哈希、开发常量等非功能变化

- 第 50/86/92 行：三个资源 chunk 文件名哈希变化（`index.4de4e`→`index.80c30`、`resources/index.5abdb`→`aabc9`、`spine/index.ef1c3`→`d3007`）。
- 第 122 行：仅开发服务器内网地址常量与入口脚本名 `index-541.0.21.js`→`index-541.0.24.js`（地址不记）。
- 第 130/149 行：`index-541.0.21.js`→`index-541.0.24.js`；`mo.VERSION.set` 版本字符串改为 541.0.24，以及两处构建时间戳/日志文案更新。
- 第 131 行：`assets/resources/config.5abdb.json`→`config.aabc9.json`、`spine/resources` 与 `dy_2004` 的哈希条目更新；其余是同一批资源哈希表变化。
- 第 185 行：本地资源清单文件名的哈希同步更新。

### 2.4 与数据面 5 张表变化的对应

- 数据侧：`c_decorate` +1（新增 401905「绛雪铃音·炼丹炉」）、`c_decorateSuit` 410005 套系加入第 20 件 401905、`c_item` +5（401905 及其图纸 501905；1178/1179/1180 三种真花礼「臻选花束/豪华花礼/超奢花礼」）、`c_itemTime` +3（1178–1180）、`c_msgCode` +6（902056–902060 为常用设备正常登录提示，902061 为更新至最新版本提示）。
- 代码侧没有为这些新配置新增专用控制器/请求或硬编码逻辑；唯一可视化资源增量是上述 `dy/bubble/9046.png` 映射。其余由现有通用表驱动读取。代码只支持「资源/配置增量 + 文案/登录提示准备」，不是新活动/新玩法。

## 3. 对自动化的结论

- **版本升级兼容**：旧契约接口全部保留；接口集合、IArg 与响应结构均无删除、改名、类型变化；`auditAutomationGameContract`、`auditGameCodeCompatibility`（跨版本与自比）均 compatible `[]`。不需要为新包改 `work/automation-game-contract.mjs`、请求代码或默认开关。
- **新功能可利用性**：无新增可领取/抽奖/活动入口，无新接口可登记；本次没有新增自动化收益机会。修复的只是圣诞活动界面交互，未新增奖励路径；`c_msgCode` 与浏览器包名分支属登录/客户端兼容调整，是否影响浏览器端自动化登录不属于本次已实机验证范围（本次零请求）。
- **既有噪音不变**：4 条 reference 与 1 条 composed、2 条动态 schema 无字面量的旧审计盲点仍在；未新增。若后续对 `gs.monthFlower.buy` 或任何新活动发请求，仍按契约五件事走，不在本次版本升级范围。

## 4. 复现方式与证据路径

```powershell
.\bin\node\node.exe runtime/tmp/official-541.0.24/code-analysis/analyze.mjs
.\bin\node\node.exe runtime/tmp/official-541.0.24/code-analysis/interface-union.mjs
.\bin\node\node.exe runtime/tmp/official-541.0.24/code-analysis/line-diff.mjs
python runtime/tmp/official-541.0.24/code-analysis/diff_changes.py
```

主要证据（均在 `runtime/tmp/official-541.0.24/code-analysis/`）：

- `baseline-541.0.21-game.js`：冻结旧包；`analysis-meta.json`、`analyze.mjs` 记录来源与哈希。
- `interface-diff.json`、`interface-union-diff.json`、`schema-diff.json`、`contract-detail.json`、`code-audit-summary.json`。
- `line-diff.mjs`、`changed-lines-detail.mjs`、`line-shapes.mjs`、`diff_changes.py`、`diff-changes-output.utf8.txt`、`semantic-contexts.txt`（逐行差异与代码上下文）。
- `decode-new-items.mjs`（新增道具/装饰/提示文案解码）；数据面详细见数据审计产物 `out-table-diff.json`。
- 源码字节对比：`baseline-541.0.21-game.js` vs `extract/tar/game.js`；启用信息口径为 541.0.21 → 541.0.24。

## 5. 未验证 / 风险

- 本次没有实机验证，没有请求预算消耗；未验证浏览器 `.browser` 包名在真实服务端的接受情况。
- 旧 reference 4 条在新包仍无字面量证据，本次只能确认其与其他契约条目一样跨版本未变化；既有盲点由上批记录承担。
- 源码差异扫描以行哈希 + 语句级差异为主；第 114/137 行存在压缩变量重命名，局部语义已人工核对，未对整文件逐 token 做形式化等价证明。
- 证据日志中未写入任何账号、uid、token 或内网地址原值。