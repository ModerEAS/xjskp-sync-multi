# 进度记录：操作日志资源效果补全

## 2026-12-28

- 只读调查完成：确认现有日志中可逐动作归属的资源证据只有顾客订单花坊币 reward、升级回读金币/花精华、免费水滴前后值（另有既有水车/浇水/材料价格/经验/完成数）；花架金币金额、收获逐笔入库量、轮次净变化均不可逐动作归属。
- 已读手册：AGENTS.md、docs/guides/workflow.md、automation.md、safety.md、code-gates.md。
- 当前 Task：T1（先写测试）。
- 已修改文件：（尚未修改代码）。
- 已运行命令：只读 grep/read/pwsh 列表。
- 测试结果：未运行。
- 当前结论：进入实现，不改业务日志生产端。
- 下一步：T1 写失败测试并确认红。

## 2026-12-28（实现与验证）

- 当前 Task：T4 完成。
- 已修改文件：`work/system/action-log-describe.mjs`、`work/system/action-log-rules.mjs`、`work/system-action-log.test.mjs`、新增 `work/system-action-log-effects.test.mjs`；新增本目录 `spec.md`/`plan.md`/`tasks.md`/`acceptance.md`/`progress.md`/`notes.md`。
- 实现：
  - `formatEffectsText(effects, knownNoChange)`：无记录默认「资源变化未记录」，仅规则显式 `knownNoChange:true` 时「无资源变化」。
  - 顾客订单：仅 `customerOrderFlowerCurrencyHistoryUpdated`（成功、终结、非拒绝后写入）的 reward=1/2/3 挂到同 cycle/customerStep 的上一笔成功顾客订单条目，只附一次；拒绝/失败/无对应条目/字段不匹配/非法 reward 不附。
  - 花朵升级：`flowerUpgradeGuardEvidence` 暂存，由成功且 cycle/flowerId/lvl 全匹配且 `confirmed:true` 的 `flowerUpgrade` 认领一次，按 before/after 推金币、花精华范围效果；缺字段或未确认不附。
  - 免费水滴：新增 `freeWaterReceive` 规则；synced 时显示水滴范围；pending 显示等待同步确认且无数值；unchanged 作为跳过折叠；旧日志无 syncState 但前后数值不同也直接展示。
  - `speedUpFree` 成功与成功拒绝顾客订单显式 `knownNoChange:true`。
- 已运行命令与结果：`effects.test.mjs` 14 pass；3 个 action-log 测试 53 pass；5 个相邻文件 43 pass；`npm run typecheck` 0 致命；`npm run check` 760 文件语法通过、0 致命。详见 acceptance.md。
- 当前结论：T1-T4 完成；诚实缺口见 notes.md。
- 下一步：向 lead/用户汇报；花架金币等逐笔数值缺口另立可观测性改动评审。
