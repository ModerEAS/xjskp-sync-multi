# 进度记录

## 2026-08-11：Draft / 只读侦察

- 当前 Task：需求规格整理，尚未进入 Task 1。
- 已读取：
  - `AGENTS.md`
  - `work/flower-rack-state.mjs`
  - `work/order-state.mjs`
  - `work/inspect-garden-dryrun.mjs` 相关花架状态区域
  - `work/system/profile-store.mjs` 相关账号设置区域
  - `work/system/public/app.js` 相关刷新、保存与花架视图区域
  - `work/system/public/queue-dashboard-view.js` 花架下拉渲染区域
  - 对应花架、账号设置和控制台测试文件
- 现状结论：
  - 前端用 `FLOWER_RACK_TARGET_OPTIONS` 硬编码 4 个业务花艺。
  - 账号上次选择已通过 `flowerRackTargetArtId` 分账号持久化，重置凭据也会保留。
  - `loadFlowerArtConfig()` 已解析 `vaseId`、`flowerIds` 和 `sPrice`。
  - 金币货币 ID 为 `11`；花艺金币单价可从 `sPrice` 读取。
  - 账号状态已有 `cultivated` / `rawLvl` 和花艺配方材料信息，可复用而无需前端计算。
  - 当前设置校验仍只允许 4 个硬编码花艺 ID，是动态 Top 5 必须同步处理的兼容点。
- 已执行只读验证：
  - 对现有两个账号状态快照执行一次性推荐计算探针，确认不同培育集合会产生不同金币 Top 列表。
  - 未启动、停止或重启任何服务。
  - 未运行测试；Draft 阶段未修改业务代码。
- 已修改文件：仅本需求目录下 5 个 Draft 文档。
- 下一步：用户确认计算口径并冻结规格后，执行 Task 1。

## 2026-08-11：Frozen / Task 1 完成

- 当前 Task：Task 1（推荐计算与状态契约）。
- TDD 失败证据：
  - `node --test work/flower-rack-state.test.mjs work/system-profile-store.test.mjs`
  - 结果：失败；缺少 `attachFlowerRackRecommendations` 导出，真实静态花艺 `300101` 被旧硬编码白名单拒绝。
- 已实现：
  - 按账号 `cultivateMap` 等级大于 1 过滤全部配方花朵已培育的花艺。
  - 只读取 `sPrice` 中金币货币 ID `11`，按金币降序、同价 `artId` 升序取 5 项。
  - 生成 `编号(花瓶+花朵)` 标签，重复花朵使用 `xN`。
  - 首次权威同步后把推荐列表附着到账号进程同步状态；后续循环和 WebSocket 重连复用该列表。
  - `garden-status.json` 输出 `flowerRack.recommendedArts`。
  - `flowerRackTargetArtId` 改为由当前 `c_flowerArt` 做白名单校验，不再局限于 4 个预设。
- 当前真实状态快照只读探针：
  - 账号 A：`302009, 301722, 302202, 305101, 301725`。
  - 账号 B：`300307, 300301, 300309, 300303, 300308`。
  - 两个账号结果不同，均为 5 项，标签和金币排序符合规格。
- 已运行：
  - `node --check work/flower-rack-state.mjs`
  - `node --check work/inspect-garden-dryrun.mjs`
  - `node --check work/system/profile-store.mjs`
  - `node --test --test-name-pattern "flower rack" work/inspect-garden-cycle.test.mjs`
  - `node --test --test-name-pattern "reconnect" work/inspect-garden-cycle.test.mjs`
  - `node --test work/flower-rack-state.test.mjs work/system-profile-store.test.mjs work/system-server.test.mjs`：71/71 通过。
- 已修改文件：
  - `work/flower-rack-state.mjs`
  - `work/flower-rack-state.test.mjs`
  - `work/inspect-garden-dryrun.mjs`
  - `work/inspect-garden-cycle.test.mjs`
  - `work/system-profile-store.test.mjs`
  - 本需求目录中的 `tasks.md`、`acceptance.md`、`progress.md`、`notes.md`
- 未执行：`npm run check`、`npm test` 和真实页面验收，按任务拆分留给 Task 3。
- 下一步：等待用户确认后执行 Task 2，不在本轮修改 UI。

## 2026-08-12：Frozen / Task 2 完成

- 当前 Task：Task 2（账号动态下拉与上次选择回显）。
- 执行方式：按用户要求使用子代理模式；实现、测试设计、只读竞态审查并行，主代理完成必要接线、竞态修复与最终验证。
- TDD 失败证据：
  - 动态下拉定向测试初次 2/2 失败，分别证明前端仍有固定业务选项、renderer 未消费动态 `view.options`。
  - compact 状态投影测试初次失败，证明 `/api/profiles/:id/status` 会丢弃 `flowerRack.recommendedArts`。
  - 自动改选账号且新账号状态失败的行为测试初次失败，证明旧账号推荐会残留。
- 已实现：
  - 删除前端 4 个硬编码业务花艺，读取当前账号 `gardenData.flowerRack.recommendedArts`。
  - 固定“不自动上架”为首项；无历史选择时不自动选择 Top 1。
  - Top 5 内直接回显；Top 5 外通过 `targetArt.recipe.materials` 生成规范标签并补入额外项。
  - option 按 `artId` 增量复用；相同列表零结构写，账号切换强制收敛，用户正编辑时保留草稿选项。
  - compact 状态投影增加 `flowerRack`，不带入库存、日志等重数据。
  - 全量刷新自动改选账号且新状态失败时清空旧账号投影，防止推荐串号；状态失败不会触发设置写请求。
- 已运行：
  - 三个相关源文件 `node --check`：通过。
  - `node --test work/system-public-app.test.mjs work/system-queue-dashboard-view.test.mjs work/system-status-projection.test.mjs work/system-profile-settings-client.test.mjs`：77/77 通过。
  - `node --test --test-name-pattern "profile status defaults to a compact projection" work/system-server.test.mjs`：1/1 通过。
  - 相关文件 `git diff --check`：通过，仅输出现有 LF/CRLF 转换提示。
- 必要最小扩围：新增修改 `work/system/status-projection.mjs`、`work/system-status-projection.test.mjs`、`work/system-server.test.mjs`，原因是控制台只读取 compact projection；不扩围则 Task 1 推荐无法到达页面。
- 未执行：`npm run check`、`npm test`、服务启动和真实页面验收，按任务拆分留给 Task 3。
- 下一步：等待用户确认后执行 Task 3。

## 2026-08-12：Frozen / Task 3 完成

- 用户指出旧金币口径错误后，重新以当前 391 客户端源码和真实收取日志核对，没有沿用静态配置猜测。
- 金币口径修正为：客户端账号动态单件价（静态 `sPrice` 或 `2.3 × 花朵基础金币` 回退，再逐花叠加进阶技能类型 1）× 每架 12 件 × 双倍倍率。
- 真实日志复核：6 架 302009 实际到账 `133488 = 927 × 12 × 6 × 2`；因此单架显示 `2万2248金币`。
- Top 5 改按账号双倍每架 `rackGold` 降序，旧选择也按相同口径补齐；已培育判断同时支持 `cultivated === true` 和等级大于 1。
- 标签改为 `编号【双倍每架中文金额金币】(花瓶+花朵)`；数字按四位分节显示“万/亿”、不用逗号，并补测 `1亿零1` 等亿位边界。
- 花架卡片移动到“不常用”首位，桌面占该行约 1/2；下拉最小 280px 并使用两份弹性宽度。
- TDD 失败证据：静态单件价排序/标签、缺少账号技能与回退公式、亿位重复零、旧 168px 宽度测试均先失败，随后实现并通过。
- 自动验证：`npm run check` 通过；`npm test` 通过，1313/1313。
- 真实页面只读验收：花架卡片位于行首，卡片宽度 723.59/矩阵 1457.20（49.66%），下拉宽 449.06px；第一项为“不自动上架”；两个账号切换后推荐列表不同；页面 console 为空。
- 当前 PID 18144 是修改前启动的账号进程，状态中没有 `rackGold`。页面明确降级标记“单件…（旧状态）”，没有把旧缓存冒充新结果；按项目规则未隐藏重启，最新“双倍每架”真实页面结果留待账号下次可见重启并首次同步后复验。
