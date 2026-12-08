# 任务清单：522.0.8 → 522.0.15 兼容性巡检

Status: Frozen
日期：2026-12-09

| # | 任务 | 目标 | 验收方式 | 状态 |
| --- | --- | --- | --- | --- |
| T1 | 版本与包取证 | 确认官方当前版本、下载并解包、记录 sha256 | `query-official-game-version.mjs` 输出 + 包/ game.js / g-data 的字节与 sha256 | 完成 |
| T2 | 代码面 diff | 772 个 `gs.*.*` 与 1546 个 schema 全量比对 | 增删改名计数全部为 0；27 个 hunk 逐条归类 | 完成 |
| T3 | 配置面 diff | 355 张表逐行逐字段比对（0.8→0.15 与 0.14→0.15 两种口径） | 仅 9 张 / 1 张表变化，且均与自动化无关 | 完成 |
| T4 | 活动面 diff | `c_act*` 表集合与行数、活动窗口 | 113 张表零增删；无达到归档判据的活动 | 完成 |
| T5 | 修 reference 接口误判 | 让 `auditGameCodeCompatibility` 对真实包给出 compatible | 新增回归测试先失败后通过；三版本互比 9 组全部 compatible | 完成 |
| T6 | 修 `guestNpcIdList` 契约噪音 | 让 `auditAutomationGameContract` 对真实包 0 reasons | 新增回归测试（含"未登记新增字段仍报错"反向断言） | 完成 |
| T7 | 换掉陈旧数据基线 | `work/g-data.7eb77.text` + `resources-config-f80f3.json` | `7eb77 → 35eb7` 数据审计 0 reasons、17/17 loader 通过 | 完成 |
| T8 | 升级本地包与版本状态 | `work/game-pkg-latest` = 522.0.15；联合发布指针落地 | `/api/system/game-version` 显示 local=remote=522.0.15、`reviewStatus=current` | 完成 |
| T9 | 更新受基线影响的测试夹具 | 经验结算用例的行数与"新花"样例 | `experience-settlement.test.mjs` 28/28 通过 | 完成 |
| T10 | 回归门禁 | 兼容门 + 相关回归 | 见 acceptance.md | 完成 |
| T11 | 提交并推送 | 分组中文 conventional | `git ls-remote origin main` 与本地 sha 一致 | 进行中 |
