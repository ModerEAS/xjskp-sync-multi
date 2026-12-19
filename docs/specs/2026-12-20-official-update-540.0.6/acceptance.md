# 验收结果（2026-12-20，官方 540.0.6）

## 自动验收

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 真实包契约审计 | ✅ `true []` | `runtime/tmp/official-540.0.6/audit-work.mjs`、`analyze.mjs` |
| 代码兼容审计 531.0.25→540.0.6 | ✅ `compatible []` | 同上 |
| 代码自比（work ↔ official） | ✅ `compatible []` | 同上 |
| 数据兼容审计 1f288→970f2 | ✅ `compatible []`，17/17 加载器，812 花名 | 同上；`compatibility-report.json` status=compatible |
| 4 条 c_item 移除复核 | ✅ 判定为无引用占位行；通用规则 + 2 条新测试（红→绿） | `work/game-data-compatibility.test.mjs` |
| 兼容性门禁 7 个测试文件 | ✅ **47 / 47** | `node --test`（含新测试 +2） |
| `tools/check-all.mjs` | ✅ 语法 669 文件通过；类型致命 0 / 基线 0 | 命令输出 |
| 业务回归 5 文件 | ✅ 75 / 75 | `team-order-state`、`order-status-document`、`system-server`、`video-reward`、`system-package-plan` |
| 同步/发布 4 文件 | ✅ 29 / 29 | `system-game-data-sync-service`、`game-data-candidate-sync`、`game-release-candidate-sync`、`system-game-version-service` |
| 本地基线 = 官方 540.0.6 | ✅ game.js / 包 / 数据 sha256 全部一致 | `audit-work.mjs` |
| 版本状态 | ✅ local=remote=540.0.6，`same`，`lastError=null` | `runtime/status/game-version-status.json`、`/api/system/game-version` |
| 数据状态 | ✅ active=970f2，来源 540.0.6，`compatible` / `latest` | `runtime/status/game-release-active.json`、`game-data-status.json` |
| 发布指针 | ✅ `540.0.6-01f8a05e0cbf--970f2` | `runtime/status/game-release-active.json` |
| 实机 once | ✅ 完成，无会话/版本类错误；设置与运行状态不变 | `runtime/logs/<测试号>/auto-plant-20261220-012930.log` |
| 实机只读探测 | ✅ 8 个登录请求成功；无业务请求 | `runtime/tmp/official-540.0.6/pass-snapshot.json` |
| 提交与推送 | ✅ 推送成功（网络恢复后补推）：`3e74eec..d0e0f72`；`git ls-remote origin main` = `d0e0f72d31478a9a34f94d6dda31baf25be32d4d`；补充推送记录的文档提交再推送一次（最终 sha 见最终回复） | git；`report.md` §12 |

## 人工验收

| 项 | 结果 | 说明 |
| --- | --- | --- |
| 控制台右上角代码版本 | ✅（接口/状态文件） | `/api/system/game-version` 返回 `code.localVersion=540.0.6 / comparison=same / reviewStatus=current`；**未做浏览器截图**，界面读取同源状态；刷新页面即可看到 |
| 控制台右上角数据版本 | ✅（接口/状态文件） | `data.activeVersion=970f2 / activeSourceCodeVersion=540.0.6 / compatibilityStatus=compatible / syncStatus=latest` |
| 控制台运行 | ✅ | `/api/health` ready；`/api/runtime` 空闲（`runningCount=0`、`activeTasks=0`） |
| 独立干净进程 | ✅ | 新进程命令为 `server.mjs --port=43722`；无 `--open`、无 `AUTO_CLAIM_*` 环境变量；设置文件未改 |

## 未验证 / 无法验证

- 「城市邀请函/城市游园会」（9203）当前没有在期活动实例（登录快照 20 个活动里没有），其礼包内容、是否免费、次数/冷却**未实测**；结论按静态代码（`giftBuy` 买礼包、需城市活动参与）给出，12-22 后再评估；
- 冬至图鉴 10006（12-22 开始）尚未生效，奖励/概率只按配置评估；
- 花之密令/花灵密令进度仍未实测（登录同步无进度）；沿用 12-18 Draft 方案；
- 未做浏览器截图/人工点击；以接口与状态文件核对为准。
