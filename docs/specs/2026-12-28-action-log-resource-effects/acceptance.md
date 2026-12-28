# 验收记录：操作日志资源效果补全

日期：2026-12-28

## 验收项

- [x] 顾客订单最终完成：`customerOrderFlowerCurrencyHistoryUpdated.reward=1/2/3` 时，对应成功完成条目 effectsText 含「花坊币 +N」，且仅附一次。
- [x] 拒绝顾客订单成功条目显示「无资源变化」，不附正面花坊币；失败/未发奖/缺少对应条目的 history 更新不产生任何奖励效果。
- [x] 升级成功且有 matching confirmed 的 `flowerUpgradeGuardEvidence`：条目显示金币、花精华的实际前后值/差值（只附实际差值）；缺字段、未确认、不匹配时不附。
- [x] 免费水滴：synced 时显示水滴前后值与差值；pending 不附数值并明确等待同步；unchanged 折叠为跳过。
- [x] 无可靠记录的动作显示「资源变化未记录」；确认无变化的动作显示「无资源变化」。
- [x] 既有体验/水车/浇水/订单完成数/宝箱/材料购买回归不变。
- [x] 不改业务生产端；不读真实 runtime；无敏感信息。

## 验证

待运行后填写命令与结果。

## 验证结果（2026-12-28）

- `node --test work/system-action-log-effects.test.mjs`：14 pass / 0 fail（新增合成 fixture）。
- `node --test work/system-action-log-effects.test.mjs work/system-action-log.test.mjs work/system-action-log-view.test.mjs`：53 pass / 0 fail。
- 另跑 5 个相邻文件（`status-content-redaction`、`system-privacy-enforcement`、`system-public-app-refresh`、`system-public-app-actions`、`system-ui-style-architecture`）：43 pass / 0 fail；与上面 3 个文件合计 96 pass / 0 fail。
- `npm run typecheck`：0 条致命诊断（4021 条诊断中 4015 非致命、6 条本地查询串误报已忽略；含其他代理同期改动）。
- `node --check`：修改的 2 个模块与 2 个测试文件语法通过。
- `npm run check`：760 个文件语法检查通过，类型门禁 0 致命（4021 条诊断中 4015 非致命、6 条误报）。

说明：共享工作区里另有其他代理的未提交修改（`work/fixtures/public-app-test-harness.mjs`、`work/system-public-app-refresh.test.mjs` 等），本任务未触碰；`npm run check` 覆盖了当时工作区全部文件。
