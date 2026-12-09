# 任务拆分

| # | 任务 | 验收 |
| --- | --- | --- |
| T1 | 先把"包引用缺失必须报错"写成失败测试（static-config-path.test.mjs） | 新测试红 |
| T2 | 实现 `describePackageReferencedStaticConfig` / `requirePackageReferencedStaticConfigFile` / `strictPackageReference` | T1 转绿 |
| T3 | 数据同步服务两处调用改严格模式，缺基线报 `GAME_DATA_BASELINE_MISSING` | 新增 service 测试转绿 |
| T4 | 跑受影响回归 + 兼容门 | 全绿 |
| T5 | 提交推送，任务板 task-2 完成 | 远端 sha 一致 |
