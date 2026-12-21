# 验收记录（2026-12-21 顾客订单花瓶拥有判定修正）

- 任务：task-114
- 结论：自动验收项通过；实机完成了“行为不回归”层面的验证（三轮 once 顾客订单均正常制作/提交，无花瓶相关报错）；字段级（`hasEnoughVase` 等）实机比对没抓到样本，详见第二节。

## 一、自动验收（已执行）

| 验收项 | 标准 | 结果 |
| --- | --- | --- |
| 回归测试先红后绿 | 新增回归测试在旧代码上失败，修复后全部通过 | 通过：旧代码失败；修复后 `work/customer-order-vase-ownership.test.mjs` **7/7** |
| 原库存 false 断言更新 | 不删除、不放宽；明确说明口径变更并新增更严反例 | 通过：`work/customer-order-actions.test.mjs` 同一场景补 `vaseTot.vaseMap` 拥有证据并断言 true/0；未拥有、未知、仅有库存三种反例在新回归测试中断言 false 与 `missingVase=1`；文件 **10/10** |
| 顾客订单目标测试 | 无新增失败 | 通过：14 个 `work/*customer-order*.test.mjs` 文件 91 条，85 通过、6 失败；6 条均为既有已知红（逐条核对 `known-red-baseline.md` / `source-assertion-audit.md`） |
| 订单相关目标测试 | 通过 | 通过：`work/order*.test.mjs` 6 文件 **30/30** |
| 类型门禁 | 致命 0 / 不新增 | 通过：`bin\node\node.exe tools\typecheck.mjs` 致命 0 处、基线 0 条 |
| 语法检查 | 改过文件 `node --check` 通过 | 通过：`work/customer-order.mjs`、`work/customer-order-vase-ownership.test.mjs`、`work/customer-order-actions.test.mjs` 均 exit 0 |
| 修改边界 | 仅改允许文件；不碰测试号/主号/控制台/服务/dryrun 等 | 通过：只改 `customer-order.mjs` 及对应测试，新增本目录；未调用控制台、未建分支/工作树、未提交/推送 |
| 全量回归 | 主线统一跑 | 主线已启动，结果见最终回复 |

## 二、人工 / 实机验收（部分执行：2026-12-21 18:01–18:07 测试号三轮 once）

| 验收项 | 状态 | 说明 |
| --- | --- | --- |
| 真实同步中拥有花瓶的顾客订单显示 `vaseOwnershipKnown=true`、`vaseOwned=true`、`haveVase=1`、`missingVase=0`、`hasEnoughVase=true` | **字段级未验证** | 三轮 once 中顾客订单每轮都在进入下一轮前处理完，状态文档与日志没有留下带顾客订单的 `hasEnoughVase` 字段快照；该字段由新回归测试和原用例覆盖 |
| 未拥有配方花瓶 / 缺 `vaseTot.vaseMap` 时 fail-closed | **单元测试已验证，实机未注入** | 7 条新回归测试覆盖“只有背包库存但未拥有”“缺 vaseMap”“显式空集合”等反例；实机没有构造未拥有配方订单 |
| 真实行为不回归 | **已实机（行为层面）** | 三轮 once 中顾客订单 `gs.flowerArt.makeFlowerArt` 均成功制作（例如 vaseId=3001），没有花瓶相关错误，未减少订单动作；请求数量未与修复前基线逐项对照 |

说明：测试号拥有瓶 3001/3002/3003（只读快照）；修复不改变动作选择/提交逻辑，只改状态判定字段，因此实机风险低。若以后要抓字段级样本，可在状态快照正好含未处理顾客订单时直接查看 `customerOrders.orders[].hasEnoughVase / vaseOwned`。
