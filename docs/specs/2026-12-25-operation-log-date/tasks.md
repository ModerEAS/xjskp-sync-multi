# 任务拆分

Status: Frozen（2026-12-25 用户明确要求直接修改）

## T1 回归测试（先红）

- 目标：更新并补充操作日志视图测试，覆盖每条记录显示完整日期时间、跨天记录各自带日期、更新时间完整日期时间、缺少 `atText` 时保留回退。
- 验收：运行 `node --test work/system-action-log-view.test.mjs`，在实现前看到新增断言失败。

## T2 视图实现

- 目标：`work/system/public/action-log-view.js` 的日志行改用完整日期时间，更新时间输出 `YYYY-MM-DD HH:MM:SS`。
- 验收：T1 测试全绿；既有渲染器与增量更新测试仍绿。

## T3 验证与收尾

- 目标：运行门禁与相关测试，查看实际界面截图；更新 `progress.md`、`acceptance.md`、`notes.md`。
- 验收：`npm run check` 无新增错误；页面右栏显示完整日期时间且不溢出。
