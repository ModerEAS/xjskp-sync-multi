# 进度

## 2026-12-09

### 已完成

| 时间 | 内容 | 结果 |
| --- | --- | --- |
| 上午 | 锚点审计 + 冲突矩阵（55 个声明逐行算范围 vs 三个待合 patch 锚点） | 结论：第一批四个模块与所有 patch 锚点零冲突，可先拆分 |
| 10:47 | **第一批四个底座模块搬完** | dryrun 17597 → **16739 行**（-858）；4 个新模块合计 993 行 |
| 10:47 | 逐字节校验 | **58/58 声明与原文件完全一致** |
| 10:47 | 回归对比 | 152/152、137(119)，经验三件套、契约 4/4、打包 7/7 —— **全部与搬前一致** |
| 10:56 | **A. 花艺三线接线** | 6/6 hunk；16739 → **16808 行**（+69）；默认值 false；主循环调用在等级奖励之后 |

### 搬迁方法（已验证有效，后续所有批次照此执行）

见 spec.md 的「拆分方法」一节。核心是**五步 + 死值断言 + 原子替换**，且**用唯一字符串锚点整段匹配，绝不用括号配对等启发式**。

### 自动回滚记录（防错机制生效证据）

第一批共触发 **4 次自动回滚**，全部「未写盘」：
- 物品工具第 1 次：行数差 1（-108 vs 预期 -107）
- 种植上下文第 1 次：多行 new Set(...) 被当单行 const 截断 → 语法错
- 种植上下文第 2、3 次：改用「下一个顶格行」「找分号结尾」仍错
- 种植上下文第 4 次：正确

### 关键经验（来自实际踩坑）

**逐字校验只能证明「搬过去的内容是对的」，不能证明「需要搬的都搬了」。** 后者必须靠跑测试。
实例：
1. PLANT_LAND_GROUP_WINDOW_SECONDS 定义留在原文件但被 5 处使用 → 搬后 5 处 is not defined；
2. getWaterDropAuthority / isActionableWaterDropAuthority 被用到但没进 import → 运行期崩。

### 未达标项

work/garden-plant-context.mjs **612 行**（> 500 上限）。计划在四份接线全部落完并提交后，再做一轮拆分。

### 下一步

1. B 签到接线 → C 周活跃+宝箱 → D 视频额度门控；
2. 全部接线跑绿后提交（当前未提交文件 46 个）；
3. 拆 garden-plant-context.mjs；
4. 第二批底座：automation-errors / game-protocol-codec / game-protocol-gateway。

### 第二批（底座第二批）——已完成

| 时间 | 内容 | 结果 |
| --- | --- | --- |
| 11:2x | automation-errors.mjs 搬出 | dryrun 17117 → 16879；18 个声明逐字 18/18；补 `formatDateTime` import（见 notes §6） |
| 11:3x | game-protocol-codec.mjs 搬出 | 16879 → 16710；22 项逐字 22/22；`node --check` 通过 |
| 11:51 | game-protocol-gateway.mjs 搬出 | 16710 → **16636**；`requestSync` + `mergeAccountGatewaySync` 逐字 2/2 |
| 11:55 | 门禁返工（lead 定的 option B） | `runtime-artifact-baseline.test.mjs` 第 38 用例改为**双文件断言**（定义查网关模块、dryrun 必须仍调 `requestSync(`） |
| 11:56 | 门禁负向对照 | 移走 `game-protocol-gateway.mjs` → `not ok 2 … remain guarded`（3 通过 1 失败）；移回 → 4/4 全绿 |

**回归读数（与搬前逐项一致）**

| 测试 | 读数 |
| --- | --- |
| `inspect-garden-cycle` 的 `runGardenCycle` 子集 | 138 tests / 120 pass / 18 fail（**与已知红基线完全一致**） |
| `runtime-artifact-baseline` | 4/4 |
| `automation-game-contract` | 6/6 |
| `automation-module-health` | 4/4 |
| `plant-fill-plan` | 5/5 |
| `automation-stop` / `automation-stop-finalizer` / `…-retry` | 7/7、5/5、3/3 |
| `time-authority-order-actions` | 10 tests / 5 pass / 5 fail（**用 HEAD 版 dryrun 对照，搬前同样红**） |

### 一次「假回归」的排查结论（重要，已写进 notes §8）

曾读到 `runGardenCycle` 变成 33 通过 / 105 失败，一度怀疑 `share-quota.mjs`。
实测是**并发读写同一文件**造成的假象：换入 HEAD 副本期间后台测试还在跑。
用「单文件副本换入 → 跑 → 换回」逐层对照，HEAD / automation-errors / codec / gateway 四个版本读数**完全一致**。
纪律：换文件期间不许跑测试；报回归前必须做同版本对照。

### 第二步侦察（只读，待 lead 批准）

- 产出 `docs/specs/2026-12-08-dryrun-split/step2-boundaries.md`：14 批搬迁顺序 + 每批模块名/声明数/行数/依赖方向/必跑测试/风险。
- 关键结论：**按当前依赖方向，1→14 顺序搬不会成环**；网关两个函数必须随经验保护线同批搬。
- 未改任何业务代码。

### 下一步

1. 等 lead 批准第二步边界清单 → 从第 1 批（设置与默认值）开始搬；
2. 每批搬完单独提交（lead 统一提交）；
3. 第三步：拆 `inspect-garden-cycle.test.mjs`（17894 行）。