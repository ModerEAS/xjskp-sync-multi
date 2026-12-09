# 风险与备注

## 风险

1. **严格模式放置位置**：只改 `game-data-sync-service` 的两处调用，没有把 `findLatestStaticConfigFile`
   的默认语义改掉。代价是"业务默认值链路"仍可能在包引用缺失时拿到陈旧文件；但这属于"读配置展示"，
   不参与兼容性判定，因此本轮不动，降低回归面。
2. **错误码新增**：`GAME_DATA_BASELINE_MISSING` 是新的对外错误码，控制台会按 SAFE_MESSAGES 显示中文消息。
   若有外部脚本依赖旧的行为（缺基线时静默兜底），会看到行为变化——这是本次的目的。
3. **网络下载没做**：缺文件只报错，不自动下载。自动补齐会引入"静默改变基线"的隐患，留作后续独立需求。

## 未覆盖

- 未验证"包引用的 resources-config 本身缺失"的场景（归入 unknown，走兜底）。若后续认为该场景也应报错，
  可把 `describePackageReferencedStaticConfig` 的 unknown 再细分（no-modules / no-resources-config）。
- 未在真实控制台上做"缺基线"演练：`work/` 下当前基线文件齐备，需人工制造缺失才能复现。
