# 计划：操作日志资源效果补全（现有字段）

日期：2026-12-28
Status: Frozen（lead 已批准仅用现有字段最小实现）

## 目标与判断标准

- 目标：让日志中已有可靠逐笔证据的资源变化在网页上可见；无证据时诚实显示「资源变化未记录」，并保留「无资源变化」的确认态。
- 通过标准：合成 fixture 测试覆盖 reward 1/2/3 只附一次、拒绝/失败/未发奖不附；升级只附实际差值；免费水滴只在 synced 时附数值；旧字段缺失不猜；回归既有测试与门禁通过。

## 结论与依据

- 代码依据：
  - `work/system/action-log-describe.mjs`：仅从 `experienceSettlementAudit` 取经验；其余 effects 来自规则；无 effects 时返回「无可见资源变化」。
  - `work/customer-order-line.mjs`：`customerOrderFlowerCurrencyHistoryUpdated` 在成功且本次动作终结订单、不是拒绝时记录 `reward`（1/2/3，花坊币订单奖励）；拒绝/失败无此记录。
  - `work/flower-upgrade-line.mjs`：成功发出升级后先 `flowerUpgradeGuardEvidence`（`beforeGold/afterGold`、`beforeEssence/afterEssence`、`confirmed`），确认成功才写 `flowerUpgrade`。
  - `work/garden-free-water-receive-line.mjs`：`freeWaterReceive` 带前后水滴数与 `syncState`；当前规则表无此项，默认折叠成「其他操作」。
  - `work/garden-flower-rack-line.mjs`：`flowerRackActionStepDone` 只有 args/outcomeText（含倍率，不含金额）/dsName，无金币数值。
  - `work/print-summary-line.mjs` / `work/loop-measurements.mjs`：轮末/审计在单独状态中，不能逐动作归因，操作日志也读不到。
- 方案：按本目录 spec.md 的字段映射改 `action-log-describe.mjs`、`action-log-rules.mjs`，新增合成测试；不改业务日志生产端。

## 步骤

1. 写失败测试（新测试文件 + 更新旧兜底断言）。
2. 最小实现：兜底文案与 `knownNoChange`；顾客订单花坊币；升级实测差值；免费水滴规则。
3. 跑目标测试、相邻 action-log 测试。
4. `npm run check`（含语法与类型检查）或先 typecheck；记录结果。
5. 更新 progress/acceptance/notes 并回报 lead。

## 实机预算

0 次请求；不启动自动化/浏览器/服务器，不读取真实 runtime。

## 待定与风险

- 花架金币金额、收获逐笔资源、顾客订单制作成本等需另立可观测性改动（新增字段/回读）并评审。
- reward 为订单奖励值而非钱包实测差；加成场景需后续实测。
