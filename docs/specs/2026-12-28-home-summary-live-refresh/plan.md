# 方案与依据

日期：2026-12-28；状态：已实施（授权同 spec）。

## 已核实的代码事实

- `work/system/public/app.js` 只有一个全局 5 秒定时器：`guardedRefreshLive({silent:true})`；`guardedRefreshLive` 用 `refreshInFlight` 单飞。
- `work/system/public/app-refresh.js` 的 `refreshLive`：`/api/runtime` 成功 → 更新 runtime/transport 并 `renderAll` → 串行 `loadActionLog` → 仅 `wasOffline && profileId` 时 `loadProfileStatus(full:1)`。普通轮询与普通动作后的刷新都不读选中账号状态。
- `renderSummary` 只读 `state.status` 的 `resources.*Text`、`land.*`、`risk`、`updatedAt`；`statusReadMeta` 只用于“上次完整读取”来源文案。
- 服务端 `apiProfileStatus`：不带 `full=1` 时用本地 `garden-status.json` / `order-status.json` 的 revision 作为 ETag（`If-None-Match` 命中原生 304），返回同一 `buildProfileStatusSummary` 的 `summary` 与轻量 `projection`；不会读日志或发游戏请求。带 `full=1` 才额外带 `logs`/原始状态。
- 前端 `fetchProfileStatus(profileId, {etag, loadExperienceGuard:false})` 已覆盖条件请求、304、错误包装；可复用，无需新增公开 API。

## 最小改动

- 在 `app-refresh.js` 增加仅供本模块使用的轻量摘要读取函数：传入 `profileId`、本次 `generation` 与上次成功 ETag，调用既有 `fetchProfileStatus`（不带 full、不取 experience-guard）；校验 `profileId`/`resources`/`land` 后只更新 `state.status`、`state.statusEtag`、`state.statusLoadError`，成功返回 true。
- 在 `refreshLive` 的操作日志之后、离线恢复分支之外调用；调用前和返回后都检查刷新代际与当前选中账号；只有值确实更新才再 `renderAll()`。离线恢复拍继续仅走原来的完整读取。
- 失败只写 `statusLoadError` 并保留旧 `status`/`statusEtag`；304 清错但不渲染。`statusReadMeta` 不被轻量读取改写。

## 轮询与负载

- 仍只保留原全局 5 秒定时器；每拍最多新增 1 个串行 `GET /api/profiles/:id/status`（无查询参数）。
- 首次轻量读返回 200 并记住响应 ETag；随后无变化时服务端 304，不重绘。完整读取后的 ETag 置空（服务端完整响应无 ETag 头），下一拍重新建立基线。
- 不触发 `full=1`、`/logs`、`/experience-guard`、任何 POST 或游戏请求。

## 测试设计（先红后绿）

- 复用 `work/fixtures/public-app-test-harness.mjs` 的假时钟回调 + fetch 桩；只追加可选 `statusHandler`，让新测试逐次返回 200/304/失败/延迟响应，默认行为不变。
- 修改旧断言：稳态/普通动作现在会多一次轻量 status；只允许轻量读，仍禁止 full、logs 与新定时器。
- 新增用例：连续数值变化+ETag+304+请求期间不闪空；失败保留旧值/旧 ETag 后续恢复；切号后旧账号迟到响应不串数据；启动首完整读仍仅一次 full。

## 待定/风险

- 本次不实机、不连浏览器/账号/网络、不启停服务；只做单元/静态测试验证。
- 若未来服务端去掉轻量摘要的 `resources`/`land` 字段，本校验会保守地拒绝覆盖旧值（记录错误），不会被空对象破坏摘要。
