# 每日游戏版本兼容性巡检记录（2026-12-16 01:10）

- 触发：定时任务 `schedule-f732b57c`（每日 01:10）
- 工作目录：`C:\Users\user\Apps\xjskp-sync-multi-next`
- 查询账号：9905（只读版本查询；未登录游戏、未发业务请求）
- 一句话：官方仍是 **530.0.16**，包和数据与昨天基线逐字节相同，没有新版本、新接口、新表、新活动；兼容性结论不变。真实包审计时发现并修掉了一个**昨天新功能带来的门禁问题**——为紫打call 的接口在客户端是动态拼名字的，原来的审计认不出来，会让真实包的“数据同步/版本升级”门禁恒失败（与游戏更新无关）；修完后真实包审计 0 条原因，并通过控制台真实跑通了一次同步与版本检查，界面状态已刷新到今天。

## 1. 官方版本与数据核对：没有变化

| 项 | 12-15 基线 | 12-16 01:11 查询 | 结果 |
| --- | --- | --- | --- |
| appVersion | 530.0.16 | 530.0.16（连续 3 次一致） | 未变 |
| pkgUrl | `…/J97iQoxbFNMAAAAAgDAAAAgAegz7AQBr` | 同左 | 未变 |
| 官方包大小 / sha256 | 3,138,419 字节 / `ef634c8c…7da859` | 同左 | 逐字节相同 |
| game.js 大小 / sha256 | 11,872,507 字节 / `153a98a0…c16d8b7` | 同左 | 逐字节相同 |
| 资源版本 token | `12fcf` | `12fcf` | 未变 |
| 数据版本 / 大小 / sha256 | `899f0` / 8,586,336 字节 / `099e5f53…a07ed5` | 同左 | 逐字节相同（363 张表） |

官方没有新版本，也没有新活动/新接口/新配置表；530.0.16 的新增内容与评估见 [12-15 报告](../2026-12-15-official-update-530.0.16/report.md)，今天没有变化：

- 新增 10 个接口、16 个数据结构、8 张表、10 个活动（巧理花庭、蝴蝶兰联动、小动物百戏台、圣诞/新年系列、越南设计师系列），评估结论仍是：小游戏与抽奖类不做；蝴蝶兰联动“首抽免费”和活动分享位 100 是候选、需实机确认资格；花之舞联动是 SDK 联动不做；订单宫殿 `refresh` 只用于出错重试、无需适配。
- 没有需要新适配的接口；也没有过期活动代码需要归档（这些新活动本来就没有接入自动化；为紫打call 按同步包里的活动期自动跳过）。

## 2. 今天真正修的问题：动态拼接接口名导致真实包门禁失败

### 2.1 现象

用真实包（基线 `work/game-pkg-latest` → 官方当前包）跑审计，昨天（12-15 深夜）新增的为紫打call 接口 `gs.actYzCall.dailyRecv` 被判不兼容：

```text
契约审计：false  ["missing-argument-schema:G.GS.actYzCallIface.IArg_dailyRecv"]
代码兼容审计：incompatible  ["unverified-interface:gs.actYzCall.dailyRecv"]
数据审计：compatible（0 条原因，17/17 加载器）
```

而单元测试全部是绿的 —— 因为测试夹具里没有这种“动态拼接口名”的写法，只有真实包才暴露。

### 2.2 根因：客户端没有连续字面量，也没有对应 IArg schema

`game.js` 里的真实写法（自动生成的客户端代码）：

```text
@8727850  ActYzCallCtrl.ctor_b:  this._ifaceName = "actYzCall"
@8728578  dailyRecv:              request2("gs." + this._ifaceName + ".dailyRecv", { batchId: e }, r, n)
```

- 全文搜索 `gs.actYzCall` 连续字面量：**0 次**（接口名是拼出来的）；
- 数据结构里只有 `G.IActYzCallExt`，**没有** `G.GS.actYzCallIface.IArg_dailyRecv`；
- 昨天按普通 schema 接口登记（默认去找 `IArg_dailyRecv`），于是契约审计和代码兼容审计都认不出它。

影响：版本升级和“数据同步”都走 `auditGameCodeCompatibility`（`game-release-candidate-sync.mjs`），这条会让真实门禁恒失败。它不是游戏更新造成的不兼容，而是我们的审计认不出这种动态接口；如果不修，界面上的“数据同步/升级”今天就会卡住。

### 2.3 修法（失败关闭，不放水）

| 文件 | 改动 |
| --- | --- |
| `work/automation-game-contract.mjs` | 新增 `evidence: "composed"`（`iface(…, { composed: true })`）：`extractComposedInterfaceEvidence` 按 `this._ifaceName="xxx"` 赋值分段（到下一个赋值前），在段内解析 `"gs."+this._ifaceName+".方法"` 紧跟的参数对象字面量；同一接口出现两种参数形状时记 `fields=null`（视为无法确认）。审计对 composed 条目检查“接口存在 + 参数字段一致”，报 `missing-composed-interface` / `composed-interface-fields-changed`。为紫打call 改为 composed 登记，参数字段仍是 `batchId`。 |
| `work/game-code-compatibility.mjs` | 新增可选入参 `composedInterfaces`：只对显式声明的接口按动态证据判保留/移除/未验证；未声明的接口仍按字面量/schema 判定，不能靠名字白名单放水。 |
| `work/game-release-candidate-sync.mjs` | 把契约里 `evidence==="composed"` 的接口传给代码兼容审计。 |
| `work/automation-game-contract.test.mjs` | +3 条：契约登记形状、提取器按 `_ifaceName` 分段配对、审计通过/改 `_ifaceName` 判缺失/参数加字段判漂移。 |
| `work/game-code-compatibility.test.mjs` | +1 条：composed 接口在基线与候选都动态存在时通过；候选删掉判 `removed-interface`；不声明 composed 时仍判 `unverified-interface`。 |
| `work/game-release-candidate-sync.test.mjs` | 在现有用例里断言 `composedInterfaces` 确实传到了代码审计（钉住接线）。 |

修复后真实包审计：

```text
契约审计：true  []
代码兼容审计：compatible  []   （composed verified: ["gs.actYzCall.dailyRecv"]）
数据审计：compatible  []  17/17 加载器，809 花名
```

## 3. 界面版本状态与真实同步（已刷新）

开始时控制台是关的（两个账号 `desiredState=stopped`、`mode=loop`、`lastReason=user-stopped`）。临时起了一次控制台（隐藏窗口，pid 12276），先跑版本检查、再跑数据同步、最后停掉并核对状态：

- `POST /api/system/game-version/check`（9905）：**200**，`lastSuccessfulCheckAt` 从 `2026-12-15T10:58:54.983Z` 刷新到 `2026-12-15T17:23:13.195Z`（北京时间 01:23:13），没有出现 502。
- `POST /api/system/game-data/sync`（9905）：**200**，`compatible / latest`，候选与当前都是 `899f0`，代码兼容 `compatible`，17 个加载器；`codeUpdated: false`，发布指针仍是 `530.0.16-153a98a0296b--899f0`。
- 同步后的界面状态：

```json
{
  "localVersion": "530.0.16",
  "remoteVersion": "530.0.16",
  "comparison": "same",
  "lastSuccessfulCheckAt": "2026-12-15T17:23:13.195Z",
  "lastError": null,
  "code": { "localVersion": "530.0.16", "officialVersion": "530.0.16", "comparison": "same", "analyzedVersion": "530.0.16", "reviewStatus": "current" },
  "data": {
    "activeVersion": "899f0",
    "activeSourceCodeVersion": "530.0.16",
    "candidateVersion": "899f0",
    "compatibilityStatus": "compatible",
    "syncStatus": "latest",
    "lastSuccessfulSyncAt": "2026-12-15T17:23:15.592Z",
    "lastError": null
  }
}
```

收尾：`POST /api/system/stop` 成功（count=2）；控制台已停（健康检查不通、node 进程 0、无残留 lock）；两个账号仍是 `loop / stopped / stopped / user-stopped`；`runtime/settings` 两个文件哈希与开始时一致，没有任何 `AUTO_CLAIM_*` 开关；未碰 `runtime/accounts` 与账号凭据。

本次同步生成的兼容报告：`runtime/game-data/candidates/mxoyzv9i-419e96a9-ecdd-4160-b6bd-765f87ee9249/compatibility-report.json`（`status: compatible`，`reasons: []`，17 个加载器）。

## 4. 测试与门禁

| 项目 | 结果 |
| --- | --- |
| 兼容性门禁 7 个测试文件 | **45 / 45 通过**（昨日 41 + 本次新增 4） |
| 版本链路 14 个测试文件 | **88 / 88 通过** |
| 契约 / 兼容 / 发布同步 / 数据同步 / 为紫打call / 分享冷却 8 个文件 | **60 / 60 通过** |
| 业务回归 5 个文件（订单状态、订单文档、系统服务、看视频奖励、绿色打包） | **61 / 61 通过** |
| `tools/check-all.mjs`（语法 656 文件 + 类型门禁） | 语法通过；致命 **0** 处 / 基线 0 |
| 真实包审计（基线 → 官方当前包） | 契约 compatible；代码 compatible；数据 compatible（17 加载器，809 花名） |
| 真实发布同步（控制台） | 200 / `latest` / `compatible`；界面状态刷新 |

## 5. 本次改动的文件

- `work/automation-game-contract.mjs`（composed 证据提取与契约登记）
- `work/game-code-compatibility.mjs`（代码审计支持显式 composed 接口）
- `work/game-release-candidate-sync.mjs`（把 composed 接口传入审计）
- `work/automation-game-contract.test.mjs`（+3 条）
- `work/game-code-compatibility.test.mjs`（+1 条）
- `work/game-release-candidate-sync.test.mjs`（+接线断言）
- `docs/specs/2026-12-16-daily-inspection/report.md`（本文件）

没有改业务运行逻辑、没有改任何默认开关、没有升级依赖。

## 6. 没做的事与理由

| 项 | 理由 |
| --- | --- |
| 9905 实机 `once` | 官方版本、包、数据均未变；本次改的是审计门禁（不产生请求），昨天为紫打call 等新功能已实机验证过。跑一次不会给出新信息，还会动测试号状态，故不做 |
| 新增活动自动化（蝴蝶兰首抽、分享位 100 等） | 与 12-15 评估一致：抽奖/小游戏/SDK 不做；首抽与分享位 100 需先确认活动在架与账号资格，未验证前不接 |
| 过期活动归档 | 530.0.16 新增活动均未接入自动化，没有可归档的代码；为紫打call 按同步包活动期跳过 |
| 将来若官方再出新版本 | 届时按同样流程：查版本 → 拉包比对 → 真实包审计 → 控制台同步/检查 → 报告 |

## 7. 风险与遗留

- **动态接口证据是“按源码分段 + 字段”的文本级验证**，不是跑 JS。优点：能识别真实包里的动态接口；如果官方把方法从子类搬去基类（`_ifaceName` 赋值与方法定义不在同一段），会判不兼容（失败关闭，不会放过）；届时把契约条目改成新的证据方式即可。
- 如果再有新接口是动态拼名字的，需要在契约里标 `composed: true`，否则真实包审计会照旧判 `unverified-interface`（这是有意的失败关闭）。
- 12-15 记录的 530.0.22 撤回风险仍在：如果官方切回带 `createShareVideoOrder` 的版本，视频分享流程要先实机验证。
- 活动候选（蝴蝶兰首抽免费、活动分享位 100）仍未接入，当期奖励没拿；需实机确认后再决定。

## 8. 复核证据在哪

- `runtime/tmp/daily-20261216/`：`recheck.mjs`（拉包+审计）、`console-session.mjs`、`stop-console.mjs`、`before-console.json`、`audit-before-after.txt`、`extract/`、`resource-config/`
- `runtime/status/game-version-status.json`、`runtime/status/game-data-status.json`、`runtime/status/game-release-active.json`
- `runtime/game-data/candidates/mxoyzv9i-419e96a9-ecdd-4160-b6bd-765f87ee9249/compatibility-report.json`

## 9. 提交与推送

- 代码修复提交：`63a5a0d` `fix(compat): 审计识别动态拼接接口名，修复为紫打call 导致真实包门禁误判`
- 报告提交：`7631133` `docs(spec): 记录 12-16 巡检（官方 530.0.16 未变，修复动态接口审计）`；已推送，`git ls-remote origin main` 当时确认远端为 `7631133…`。
- 说明：01:23 起访问 GitHub 时断时续（`Recv failure: Connection was reset` / 443 连不上）。上面两次提交已确认推上远端；后续仅改本报告 §9 的文档提交若推送失败，会保留在本地，网络恢复后 `git push origin main` 即可，不影响代码、基线与界面状态。
