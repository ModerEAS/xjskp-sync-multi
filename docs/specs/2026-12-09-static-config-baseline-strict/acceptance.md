# 验收记录

## 自动验收

| 用例 | 期望 | 实测 |
| --- | --- | --- |
| 包引用存在且文件存在 → 严格解析 | 返回该文件名 | 通过 |
| 包引用存在但文件缺失 → 严格解析 | 抛 `STATIC_CONFIG_PACKAGE_REFERENCE_MISSING`，消息含期望文件名 | 通过 |
| 同上 → 宽松解析 `findLatestStaticConfigPath({dir})` | 仍按 token 兜底（兼容旧行为） | 通过 |
| 无包引用信息 → 严格解析 | 不抛错，退回 token 兜底 | 通过 |
| 数据同步：包引用缺失 | 报 `GAME_DATA_BASELINE_MISSING`，不注册基线、不改 active 指针 | 通过 |
| 既有回归 | static-config-path / data-candidate / sync-service / 兼容门全绿 | 通过 |

## 人工验收

- 无需界面操作；控制台版本指示沿用 2026-12-09 巡检结论（已是最新 / 最新）。
