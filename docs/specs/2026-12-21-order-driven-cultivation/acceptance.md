# 验收（2026-12-21 · task-127）

Status: 自动化验收通过；**实机验收未执行**（按本轮指令不碰账号、不发实机请求）。

## 一、自动验收（已执行）

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 新模块行为与边界测试 | 17/17 通过 | work/cultivation-start-reward.test.mjs |
| 既有 recv + share7 回归（守卫默认不改变行为） | 27/27 通过 | work/cultivation-recv-reward.test.mjs、work/cultivation-share-reward.test.mjs |
| contract 契约 + experience settlement + package 计划（含新目录保留） | 全部通过 | work/automation-game-contract.test.mjs、work/experience-settlement.test.mjs、work/system-package-plan.test.mjs |
| dryrun callsite arity（尾参 state 调用点） | 通过（10/10，含 2 文件） | work/dryrun-callsite-arity.test.mjs |
| dryrun source bundle（导入闭包完整） | 通过 | work/dryrun-source-bundle.test.mjs |
| 状态文档/模块健康 | 19/19 通过 | work/status-document-state.test.mjs、status-document-format.test.mjs、status-doc-write.test.mjs、automation-module-health.test.mjs |
| 类型门禁 | 通过（致命 0 / 基线 0 条） | npm run typecheck |
| 语法+类型门禁 | 通过（语法 689 文件；typecheck 致命 0 / 基线 0；exit 0） | npm run check |
| 目标 12 个测试文件合计 | 94 tests / 94 pass / 0 fail，exit 0 | 上表各 suite 合并复跑 |

### 覆盖的边界（逐条对应测试）

- 默认关（不设 env 时零请求、不写状态文件）；显式 1/true/on/yes 才开；其它值全关。
- 账本未知（无 cultivateMap）→ 不请求；已培育(status1)/已领取(status2)/缺状态 → 不选。
- 无缺花订单 → 不请求；缺花但材料不足 → 不请求、missingMaterials 记录、金币元宝再多也不买料。
- 背包快照缺失/成本配置缺失/culTime 未知 → fail-closed 不请求。
- 候选优先级：missingQuantity 降序→orderCount 降序→flowerId 升序。
- 单轮最多 1 次；每花尝试后永不重发（状态没有因重跑而丢）。
- 请求前 pending 已落盘（请求钩子里读文件确认）；写盘失败不发请求。
- pending 崩溃恢复：0 请求、记 accepted:null + pending-recovered、冷却 30 分钟、恢复后不重选。
- 请求失败：accepted:false、error、30 分钟冷却；冷却内不请求；冷却后换下一朵、不重试失败花。
- 滚动 24 小时 3 次上限；过 24 小时释放。
- 开种后 recv 成熟守卫：预计成熟前 0 请求（not-matured-yet）；到期后可领；不传守卫时旧行为保持不变。
- 状态摘要字段齐全且不含状态文件绝对路径。
- 回包只并真实字段（非对象/异常回原样）。

## 二、实机验收（未执行，待批准）

按 plan.md §6 的最小步骤：
1. 默认关 once → 本功能 0 条请求。
2. env 开启 once → 恰好 1 条 gs.cultivate.cultivate {flowerId}，pending 先落盘。
3. 同轮/次轮同花不再发；culTime 前 recv 不抢跑。
4. culTime 后 status=1 → 既有 recv 成功 → status=2（验证下一段）。
请求预算：本功能 1 条 cultivate（+ 既有 recv ≤1 条）。**未执行前不得把默认值改为开。**

## 三、明确未验收/未解决

- 未验证真实开种回包结构、是否需 4 个材料选择位、是否扣种子 21xxx、实际 culTime/状态迁移；见 notes.md。
- 未验证新花升级/首次种植（库存 0 时现有种植不会选它）；未解决「订单没货」总体问题。
- 未跑全量回归（主线统一跑）。
