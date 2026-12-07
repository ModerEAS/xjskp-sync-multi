# 任务拆分：控制台操作日志页

Status: Frozen（2026-12-07，阶段 1 / 阶段 2 均已完成）

## 阶段 1：独立模块 + 测试（不碰共享文件）

- [x] T1 日志分块与时间推断：`work/system/action-log-parse.mjs`（150 行）
  - 验收：多行/单行块都能切分；残块丢弃；锚点插值单调；文件名时间可解析。
- [x] T2 人话文案规则表：`work/system/action-log-rules.mjs`（510 行）
  - 验收：136 种 step 全部归类（动作 / 检查 / 静默）；新增 step 只需往表里加一条。
- [x] T3 文案与错误翻译工具：`work/system/action-log-text.mjs`（83 行）
  - 验收：301→库存不足、90000→登录已过期；去掉接口名；不出现英文机器串做文案。
- [x] T4 解析引擎（含变化计算）：`work/system/action-log-describe.mjs`（260 行）
  - 验收：经验按审计认领且系统错误不认领；订单完成数/宝箱可领数用后续快照差分；算不出来写“无可见资源变化”。
- [x] T5 只读服务：`work/system/action-log-service.mjs`（207 行）
  - 验收：只读最近 N 个日志文件（默认 2）、按 stamp 缓存、payload 结构符合 spec 第 5 节。
- [x] T6 前端渲染模块：`work/system/public/action-log-view.js`（198 行）
  - 验收：纯视图函数 + 增量渲染器；同快照零写入；新条目只插入一个 DOM 节点。
- [x] T7 测试：`work/system-action-log.test.mjs`（34 例）、`work/system-action-log-view.test.mjs`（9 例）

## 阶段 2：接线（2026-12-07 完成）

- [x] T8 服务端：`work/system/server.mjs` 增加 `GET /api/profiles/:id/action-log`
  - 只做 3 处最小插入：import、路由正则加 `action-log`、一个 GET 分支；未触碰 delete / quiescence 代码。
- [x] T9 前端结构：`work/system/public/index.html` 在自动化监控面板之后增加「操作日志」面板（9 个 id）。
- [x] T10 前端逻辑：`work/system/public/app.js` 增加 `loadActionLog()` /
  `toggleActionLogChecks()` / `renderActionLog()`，接进 `renderAll()` 与 5s 轮询 tick。
- [x] T11 样式：`work/system/public/styles.css` 增加 `.action-log-*`（行 / 徽标 / 展开区 / 滚动区 / 窄屏）。
- [x] T12 UI 测试：`work/system-public-app.test.mjs` 增加 4 个用例（静态节点、轮询串行、失败不清空、勾选带参），
  并给假 DOM 补 `firstChild` / `nextSibling`、harness 补 action-log 响应。
- [x] T13 人工验收：真实账号 + 浏览器实测（面板渲染 11 行、可展开原始 JSON、勾选框单行）。

## 阶段 3（可选，未开始）

- [ ] 元宝/金币余额差分：需要自动化日志补余额快照字段（只改规则表 + 用例）。
- [ ] 未知账号返回 404：与其他 profile 路由对齐（约 5 行 + 1 个用例）。
- [ ] 10MB+ 日志增量解析：当前文件变更后整体重解析。
