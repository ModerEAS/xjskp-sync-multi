# 进度

| 日期 | 任务 | 状态 | 结果 |
| --- | --- | --- | --- |
| 2026-12-09 | 建目录、spec/acceptance/tasks | 完成 | — |
| 2026-12-09 | T1 失败测试（static-config-path.test.mjs 2 例） | 完成 | 先红后绿 |
| 2026-12-09 | T2 实现 describe/require/strictPackageReference | 完成 | static-config-path 8/8 |
| 2026-12-09 | T3 同步服务两处改严格模式 + GAME_DATA_BASELINE_MISSING | 完成 | 新增回归 1 例 |
| 2026-12-09 | T4 回归 | 完成 | 26 + 61 例全绿 |
| 2026-12-09 | T5 提交推送 + 任务板收口 | 进行中 | — |

## 改动清单

| 文件 | 改动 |
| --- | --- |
| `work/static-config-path.mjs` | 新增 `describePackageReferencedStaticConfig`（resolved/missing/unknown 三态）、`requirePackageReferencedStaticConfigFile`（严格解析，缺失即抛 `STATIC_CONFIG_PACKAGE_REFERENCE_MISSING`）、`findLatestStaticConfigPath({strictPackageReference})` |
| `work/static-config-path.test.mjs` | 2 个回归：缺失必须报错（含宽松模式保持旧行为）、解析成功与无包元信息兜底 |
| `work/system/game-data-sync-service.mjs` | `readCurrentActive` / `resolveLegacyBaseline` 改严格解析；缺基线抛 `GAME_DATA_BASELINE_MISSING`（中文可读消息） |
| `work/system-game-data-sync-service.test.mjs` | 回归：缺基线时同步失败且不注册任何基线 bundle |

## 关键行为边界

- **严格模式只影响数据基线/审计链路**；业务模块的默认配置解析（`getDefaultStaticConfigPath`）仍是旧语义，
  避免一次改动波及全部业务加载器。
- 无法从包推导引用（没有 modules.json / 没有 resources-config）时，严格模式**不报错**，
  继续走既有 token 兜底——保证历史场景与单元测试不受影响。
