# 组团订单元宝续次数保护任务

## 状态

- Status: Frozen
- 用户已于 2026-08-01 明确回复“确认冻结并实施”。

## Task 1：设置契约与运行时读取

目标：增加默认开启、按账号保存并可被运行中 Worker 读取的
`teamOrderPaidRenewProtectionEnabled`。

预计修改：

- `xjskp-sync-multi-next/work/system/profile-store.mjs`
- `xjskp-sync-multi-next/work/system-profile-store.test.mjs`
- `xjskp-sync-multi-next/work/inspect-garden-dryrun.mjs`
- `xjskp-sync-multi-next/work/inspect-garden-cycle.test.mjs`

TDD 验收：

- 旧账号缺失字段时为 `true`。
- 只接受布尔值。
- POST 设置后写入账号设置和运行时设置。
- Runner 在续次决策前取得最新账号值。

## Task 2：付费续次状态机与审计

目标：在现有结算之后增加受保护的单次付费续开动作，并在成功后继续同一 Runner。

预计修改：

- `xjskp-sync-multi-next/work/team-order-runner.mjs`
- `xjskp-sync-multi-next/work/team-order-runner.test.mjs`
- `xjskp-sync-multi-next/work/team-order-archive.mjs`
- `xjskp-sync-multi-next/work/team-order-archive.test.mjs`

TDD 验收：

- 保护开启时没有 `isCost:true` 请求。
- 保护关闭、允许购买、次数和余额充足时只发送一次
  `{isAgree:true,isCost:true}`，成功后继续挑战。
- `finishCantBuy=true`、次数为 0、余额不足、配置异常、经验保护、停止信号和
  结果未知均失败关闭。
- 付费请求未知时不盲目重发。
- 同一自然触发最多付费续开 1 次；付费轮完成后不再购买。
- 保留已确认购买次数、成本和事件审计。

## Task 3：控制台勾选项

目标：在用户标注位置加入“元宝续次数保护”，复用现有设置保存、乐观更新和失败回滚。

预计修改：

- `xjskp-sync-multi-next/work/system/public/app.js`
- `xjskp-sync-multi-next/work/system/public/styles.css`
- `xjskp-sync-multi-next/work/system-public-app.test.mjs`
- 必要时更新现有 UI 文案测试。

TDD/人工验收：

- 默认勾选；切换账号展示独立设置。
- 取消勾选出现持续付费授权确认。
- 保存成功立即更新，失败回滚。
- 1920×1080 页面中与现有保护项同排，不遮挡归档内容；窄屏正常换行。

## Task 4：回归与需求收尾

目标：运行相关测试、语法检查和页面人工验收，更新需求文档。

验证：

- 先运行定向测试，再运行 `npm.cmd run check`。
- 风险允许时运行 `npm.cmd test`；若未运行必须如实记录。
- 使用现有控制台做无真实账号扣费的 UI 验收。
- 不启动真实组团接口，不消费元宝；实机扣费另行授权。
