# 2026-12-24 官方 541.0.21 巡检与升级方案

Status: 已完成（只升级基线与界面，无业务代码改动）
日期: 2026-12-24（01:10 巡检，Asia/Shanghai）
关联: `docs/specs/2026-12-24-daily-inspection/report.md`（巡检日报）、`code-diff.md`、`config-diff.md`、`in-period-1224.md`

## 1. 版本与取证

- 官方版本由 `work/query-official-game-version.mjs` 与控制台 `/api/system/game-version/check` 双重查询，均为 **541.0.21**（旧基线 540.0.6）；
- 新包下载并解包到 `runtime/tmp/official-541.0.21/`：包 3,185,710 字节 sha256 `51e7a456…fadff`，`game.js` 12,084,414 字节 sha256 `d0a9b4f1…5e6`；
- 新数据 `223d0`：8,316,839 字节 sha256 `e6eeb277…979de`，369 表、46,542 行（旧 970f2 为 364 表、46,149 行）；资源版本 token `5abdb`；
- 所有取证只读；没有打印包 URL 里的凭据。

## 2. 兼容性结论

| 面 | 工具/依据 | 结果 |
| --- | --- | --- |
| 自动化契约 | `auditAutomationGameContract(新包)` | `true []` |
| 代码升级 | `auditGameCodeCompatibility(540.0.6 → 541.0.21)` | `compatible []` |
| 代码自比 | 升级后的 work ↔ 官方 541.0.21 | `compatible []` |
| 数据升级 | `auditGameDataCompatibility(970f2 → 223d0)` | `compatible []`、17/17 加载器、812 种花 |

- 代码：字面量 `gs.*.*` 785→787（+5 `gs.christmasSled.*`；−3 `gs.actDrawZb.*` 只是改成动态拼接，并不是删除）；真实新增接口 20 个（字面量 ∪ IArg 推导），无删除、无改名；DS schema 1,569→1,594（+25），5 个既有结构只加字段，无删除/改名/类型变化。详见 `code-diff.md`。
- 数据：27 张表变化 + 5 张新表（铃雪嘉年/圣诞跨年活动），都是加法；没有改动已有自动化的价格、上限或产出。详见 `config-diff.md`。
- **决定：仅升级基线，不改自动化业务代码，不接入新活动。** 新增接口全部属于新活动（抽奖/小游戏/召回/礼包），且活动总入口受主线门槛限制、或尚未到开始时间；没有可立即实施的免费领取。

## 3. 实施步骤（已完成）

1. 把 `runtime/tmp/official-541.0.21/extract` 的 17 个文件复制到 `work/game-pkg-latest`，并更新包 bin、`work/g-data.223d0.text`、`work/resources-config-5abdb.json`、`work/latest-game-info.json`；逐字节 sha256 核对与官方一致；
2. 升级后复跑门禁 7 文件 48/48、`tools/check-all.mjs`（语法 696 文件，类型致命 0 / 基线 0）、业务回归 5 文件 75/75、同步/发布 4 文件 29/29，全部通过；
3. 确认控制台运行数为 0 后受控重启（POST `/api/system/stop` → 受管后台任务启动 `work/system/server.mjs --port=43722`，只带 `AUTO_HANDLE_MATERIAL_SHOP=0`，不带任何 `AUTO_CLAIM_*`）；
4. 控制台 `POST /api/system/game-data/sync`：HTTP 200，`codeUpdated=true`，active 数据 `223d0`、代码 `541.0.21`、`compatible/latest`；再次 `/api/system/game-version/check` 得 `same`，检查时间 2026-12-23T17:29:48.609Z；
5. 一次只读登录快照（8 个请求）核对今天在期实例 21→32 与新增活动；不发领取请求，不改账号开关，不跑 once/loop；
6. 提交并推送；报告见巡检日报。

## 4. 风险与复核日期

- 未在 541.0.21 下跑 once（本轮无新功能需要实机；版本升级仅通过真实包审计与门禁）。如需验证实际业务回包，后续另行做小预算测试；
- 新圣诞活动入口 `c_open.act_christmas26` 要主线 >680001（测试号 490001/49）；`act_merge2` 要 >800001；5113/5114 要 2027-01-01 才开始；复核 12-25 01:10 / 12-26 00:00 / 2027-01-01；
- 9203 已连续三天不在测试号实例列表，不再每日追；12-31 09:00 勋章领奖窗口再看；
- 花笺集芳两个阻断仍未解决，默认关保持，排期另做。
