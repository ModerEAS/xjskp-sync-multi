# Task 7 安全分页 API 和账号切换控制台报告

## Summary

实现每账号隔离的组团订单归档索引、分页 API、严格 HTML 制品路由，以及控制台的
进行中挑战、最近挑战和分页归档列表。账号快速切换使用既有
`refreshGeneration` 代际并同时核对 `selectedProfileId`，旧账号的延迟响应不会
覆盖当前账号。

## TDD / RED

生产实现前分别观察到以下失败：

1. 索引器和严格文件名：

```text
node --test work/system-team-order-artifacts.test.mjs
=> tests 3, pass 0, fail 3, exit 1
=> listTeamOrderArtifacts / isSafeTeamOrderHtmlName 尚不存在
```

2. 服务端分页 API 和制品路由：

```text
node --test work/system-server.test.mjs
=> tests 21, pass 20, fail 1, exit 1
=> GET /api/profiles/p1/team-orders 返回 404，期望 200
```

3. 前端账号快速切换真实执行测试：

```text
node --test work/system-team-order-artifacts.test.mjs
=> tests 4, pass 3, fail 1, exit 1
=> 完整执行 app.js 后，p1/p2 只请求 status，未请求 team-orders
```

4. `URLSearchParams.get()` 缺参返回 `null` 的默认分页边界：

```text
node --test work/system-team-order-artifacts.test.mjs
=> tests 4, pass 3, fail 1, exit 1
=> pageSize 实际为 1，期望默认值 20
```

对应生产改动后，新测试为 4/4 通过；服务端测试为 21/21 通过。

## Changed Files

- `xjskp-sync-multi-next/work/system/team-order-artifacts.mjs`
  - 新增只读摘要索引、最新优先排序、`page` 1～100000 和 `pageSize` 1～50
    边界、缺参默认值、损坏 JSON 的 `readError` 项。
  - 新增严格 HTML 名规则。
- `xjskp-sync-multi-next/work/system-team-order-artifacts.test.mjs`
  - 覆盖分页、边界、损坏 JSON、严格文件名。
  - 用假 DOM 和延迟响应完整执行真实 `app.js`，验证账号切换竞态。
- `xjskp-sync-multi-next/work/system/server.mjs`
  - 新增当前账号归档分页 API 和只读 HTML 制品路由。
  - 继续复用既有 `validateProfileId` 与 `resolveWithinRoot`。
- `xjskp-sync-multi-next/work/system-server.test.mjs`
  - 覆盖账号目录隔离、损坏 JSON 不导致 500、合法 HTML 和 traversal 拒绝。
- `xjskp-sync-multi-next/work/system/public/index.html`
  - 新增进行中挑战、最近挑战、归档列表和分页控件。
- `xjskp-sync-multi-next/work/system/public/app.js`
  - `fetchProfileStatus` 并行读取状态和当前账号第一页归档。
  - 账号切换和分页响应只在当前代且账号仍匹配时写入。
  - 动态文本统一经过 `escapeHtml`；链接分段 `encodeURIComponent`，并使用
    `target="_blank" rel="noreferrer"`。
- `xjskp-sync-multi-next/work/system/public/styles.css`
  - 新增归档控制台桌面和移动端布局。
- `.superpowers/sdd/tasks/task-7-report.md`
  - 本报告。

## Tests

Task 7 brief 指定测试：

```text
node --test work/system-team-order-artifacts.test.mjs work/system-server.test.mjs
=> tests 25, pass 25, fail 0, exit 0
```

Task 1～7 组团状态、执行器、归档、进程管理和控制台组合：

```text
node --test work/team-order-state.test.mjs work/team-order-runner.test.mjs work/team-order-archive.test.mjs work/system-process-manager.test.mjs work/system-server.test.mjs work/system-team-order-artifacts.test.mjs
=> tests 136, pass 136, fail 0, exit 0
```

既有控制台回归：

```text
node --test work/system-public-app.test.mjs work/system-ui-copy.test.mjs
=> tests 36, pass 36, fail 0, exit 0
```

语法：

```text
node --check work/system/public/app.js
node --check work/system/server.mjs
node --check work/system/team-order-artifacts.mjs
=> 三项均 exit 0
```

## Verification

- API 只解析 `runtime/status/<profileId>/team-orders`，不会枚举其他账号目录。
- profileId 先经既有验证，再进入受根目录约束的路径解析。
- HTML 路由只接受
  `team-order-YYYYMMDDTHHMMSSmmmZ-<24 hex>.html`。
- `page` 和 `pageSize` 均有限；默认分别为 1 和 20。
- 损坏 JSON 作为 `readError` 项返回，列表仍为 200。
- 未完成的 `user-stopped`/running 账本按 `finishedAt` 为空显示为进行中，不要求
  假造结束状态。
- 可执行竞态测试先完成 p2 响应，再完成旧 p1 响应，最终 DOM 仍只含 p2 归档。
- 没有真实账号、外部网络或真实游戏请求。
- 没有修改组团执行器、停止逻辑或付费路径。

## Self Review

- 安全：严格文件名、profile 验证和根路径解析均在服务端；前端不把 API 动态值
  直接拼成未转义 HTML。
- 隔离：服务端按账号目录读取，前端再按当前 `selectedProfileId` 过滤正常条目；
  损坏条目仅显示本目录文件名和固定错误文案。
- 竞态：刷新、账号点击和分页共用单调递增代际；写入前同时检查代际和账号。
- 范围：仅修改 Task 7 brief 列出的文件和本报告；未触碰
  `.superpowers/sdd/task-2-report.md` 的既有未暂存修改。

## Commit

- 提交消息：`feat(team-order): expose isolated archive console`
- 本报告与实现、测试位于同一提交；最终哈希以提交后的 `git rev-parse HEAD`
  输出为准，避免在提交内容中写入自引用哈希。

## Updated Docs

- 新增 `.superpowers/sdd/tasks/task-7-report.md`。

## Risks

- 本任务按禁止真实账号/网络的约束只做离线服务端、真实脚本执行和语法验证；
  未启动控制台进行人工视觉验收。
- 索引器为计算准确 `total` 会读取当前账号目录中的全部 JSON 摘要；分页限制返回
  数量，但极大历史目录的扫描成本仍与该账号的归档总数线性相关。

## Next Step

由控制器复审本提交；Task 7 无剩余代码修改。
