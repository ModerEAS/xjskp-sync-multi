# 控制台操作日志页

Status: Frozen（2026-12-07 用户需求明确：只看“执行了什么”，要人话 + 变化；阶段 1、阶段 2 均已完成）
日期：2026-12-07
作者：action-log-ui（DSH 子代理）

## 1. 背景

控制台已有“状态摘要 / 自动化监控 / 运行历史”等面板，但`没有一个地方按时间线说明“这个账号到底执行了什么操作”`。
用户需要的是“给活人看的执行日志”：种花、浇水、收获、提交订单、领取奖励、雇佣珍珠、领水车、开福利宝箱、刷新商店……
而不是把 auto-plant 日志里的原始 JSON 铺出来。

用户原话（2026-12-07）：

> 现在的 WebUI 上缺少一个显示日志的地方，就是这个账号做了什么操作，检查的不管，主要是执行了什么操作那种样的日志页。
> 像是给活人看的日志。
> 执行日志之后产生的相应变动也要打印到日志上。

## 2. 目标

1. 新增一个持续刷新的“操作日志”面板，跟随控制台既有 5s 刷新节奏自动追加，新的在上。
2. 每行是一句中文人话：时间 + 第 N 轮 + 动作描述 + 结果徽标（成功/失败/跳过）。
3. 动作要带“执行结果带来的变化”（水滴、水桶、金币、经验、订单完成数、宝箱可领数…）。
4. 点击某行可展开原始 JSON 片段（排查用）。
5. 检查/跳过类噪声默认不显示，收在“包含检查/跳过”开关后。

## 3. 非目标

- 不做筛选器、图表、搜索、导出（用户明确“不做复杂的东西”）。
- 不改自动化执行逻辑、不改日志写入格式。
- 不改已有状态摘要/自动化监控面板的行为。
- 不引入新依赖、不引入前端框架。

## 4. 数据来源（只读侦察结论）

- 日志：`runtime/logs/<profileId>/auto-plant-YYYYMMDD-HHMMSS[-NNN].log`
  - 每行一个紧凑 JSON；部分 step 用 2 空格缩进的多行块（行首 `{`），按花括号配平分块。
  - 单个 step 词表约 136 种。
  - **日志本身没有时间戳**，时间从块内字段推断：
    `requestStartedAtMs` / `responseAtMs` / `decisionAtMs`（epoch 毫秒），
    `readyAt` / `checkedAt` / `updatedAt`（ISO），`checkEntry.checkedAt`（嵌套 ISO）；
    边界用文件创建时间（`birthtime`，不可信时回退文件名时间）与最后写入时间（`mtime`），
    锚点之间按块序号线性插值（结果保证单调）。
- 变化来源：
  - 水滴/水桶：`waterwheelReceive`、`waterSeededGroup` 自带 before/after 字段。
  - 经验：`experienceSettlementAudit` 的 `actualExpDelta` / `beforeExp` / `resolvedExp`，
    审计块紧挨动作之前，按 `iface` 认领（认领后不复用；系统错误不认领）。
  - 订单完成数：提交成功后用下一条 `orderStatusParsed` 的 `satin/decorate.completedCount` 差分。
  - 福利宝箱：`benefitBoxReceived` 之后的下一条 `benefitBoxActionPlan.availableText` 差分。
  - 金币：`materialShopBuyDone` 的 `priceNum`（只知花费、不知余额，所以只写「金币 -N」）。
  - 算不出来的一律写“无可见资源变化”，不猜数值。
- 运行历史 `work/run-history.mjs`：只用于理解字段语义，本期不接。

## 5. 接口契约（定稿，已上线）

```
GET /api/profiles/:id/action-log?limit=200&includeChecks=0
```

- 只读 GET，走 `local-request-guard` 的本地 Host 校验（与 `/status`、`/logs` 同级），不需要 session token。
- `limit`：1..500，默认 200；`includeChecks`：`1` / `0`（也接受 true），默认 0。
- 响应结构：

```json
{
  "profileId": "9000000000000001",
  "generatedAt": "2026-12-07T13:54:24.000Z",
  "includeChecks": false,
  "limit": 200,
  "entries": [{
    "key": "log-entry-1",
    "file": "auto-plant-20261207-215147.log",
    "index": 128,
    "at": "2026-12-07T13:54:11.000Z",
    "atText": "2026-12-07 21:54:11",
    "timeText": "21:54:11",
    "cycle": 5,
    "kind": "special-order",
    "kindText": "丝绸订单",
    "label": "提交装饰订单",
    "target": "",
    "status": "ok",
    "statusText": "成功",
    "check": false,
    "effects": [{ "label": "经验", "from": 2800621, "to": 2801116, "delta": 495, "text": "经验 +495" }],
    "effectsText": "经验 +495，装饰单完成数 15→17",
    "error": null,
    "raw": "原始 JSON 片段（单条截断 1200 字符）",
    "rawTruncated": false
  }],
  "truncated": false,
  "totalEntries": 24,
  "files": [{ "name": "auto-plant-20261207-215147.log", "size": 209591, "updatedAt": "2026-12-07T13:54:24.000Z" }],
  "revision": "auto-plant-…log:209591:1796650394597|limit=200|includeChecks=0"
}
```

- 排序：按推断时间倒序（新→旧）；同一时间按文件名/块序号倒序。
- `error`：`{ code, text }`，text 为中文人话（301→库存不足，90000→登录已过期）。
- `revision` 供前端或服务端做 ETag / “无变化不重渲染”判断。

## 6. 文案与分类规则

- 动作条目（默认显示）：收获、花圃收获、种植、浇水、水车、珍珠、每日任务、主线任务、福利宝箱、
  顾客订单、居民订单、丝绸/装饰订单、材料商店、花朵升级、花架、催熟、组团订单、系统错误。
- 检查条目（默认折叠）：各 `*Plan` / `*Refresh` / `*Skip`、经验保护、每日任务进度等。
- 纯噪声（永不显示）：登录握手、lazySync、orderStatusParsed、cycleSummary、状态文档写入、循环心跳。
- 状态：`ok` 成功 / `error` 失败 / `skipped` 跳过；**“跳过”一律折叠**，避免经验保护刷屏。
- 文案不出现 `step` / `iface` / `dsName` / `gs.xxx` 等机器串；错误统一走 `humanizeActionError`。

## 7. 前端 UI（已接线）

- 位置：控制台主区底部、`自动化监控` 面板之后的独立面板「操作日志」（方案 A）。
- 节点 id：`actionLogPanel`、`actionLogTitle`、`actionLogCount`、
  `actionLogUpdatedAt`、`actionLogToggleChecks`、`actionLogEmpty`、
  `actionLogError`、`actionLogLoading`、`actionLogList`。
- 每行 DOM：`<details class="action-log-row" data-status="ok|error|skipped" data-check="0|1">`
  - `<summary>`：时间 + 第 N 轮 + 分类 + 动作句 + “→ 变化” + 结果徽标
  - `<pre class="action-log-raw">`：原始 JSON
- 渲染：`dom-patch.js` 增量补丁 + keyed 列表复用（新条目插到顶部，旧行不重建 DOM）。
- 刷新：与 `setInterval(guardedRefreshLive, 5000)` 同一 tick 串行请求本接口；
  失败只显示错误文案，不清空已读到的日志。

## 8. 风险

见 notes.md。