# 进度

Status: Frozen

## 2026-08-12

- 当时 Task：T1 设置层（历史记录）。
- 已确认：现有设置键为 `autoSubmitCyclicStoryOrders`，莳花纪闻动作接口为 `gs.actCyclicStory.recvOrderRwd`，订单状态已经包含 `expectedExperience`。
- 已确认：工作区存在大量与本需求无关的未提交修改，后续只能做定点增量，不覆盖或整理这些修改。
- 已完成：建立 `spec.md`、`tasks.md`、`acceptance.md`、`progress.md`、`notes.md`。
- Draft 阶段已运行当前代码和现有莳花纪闻规格只读检查；当时尚未修改业务代码，也未运行本需求测试。
- 用户已确认：任一订单冷却中不提交其他订单；三单全部结束冷却后比较经验；最高经验单缺库存也不降级提交。
- 当前结论：需求已 Frozen，开始执行 T1；本轮只修改设置层及其测试，不进入 UI 或提交策略。
- 下一步：完成 T1 后停下，等待进入 T2 动作策略。

## 2026-08-12（T1 完成）

- 当前 Task：T1 设置层。
- 已修改：`work/system/profile-store.mjs`、`work/inspect-garden-dryrun.mjs`，以及 T1 定点测试和设置快照预期。
- 已实现：新增 `cyclicStoryOnlyHighestExperienceOrder`，默认关闭；Profile 设置白名单、布尔校验、持久化、worker 规范化和读取 helper 已接入。
- 已运行：
  - `node --test --test-name-pattern="highest experience switch" work/system-profile-store.test.mjs` → 1/1；
  - `node --test --test-name-pattern="cyclic story highest experience" work/inspect-garden-cycle.test.mjs` → 2/2；
  - 莳花纪闻既有设置测试 → 4/4；
  - Profile store 相关回归 → 3/3；
  - 设置 API → 1/1；
  - process manager 设置写入 → 1/1；
  - `node --check work/system/profile-store.mjs` → 通过；
  - `node --check work/inspect-garden-dryrun.mjs` → 通过。
- 当前结论：T1 完成；已进入 T2。

## 2026-08-12（T2 完成）

- 已修改：`work/cyclic-story-state.mjs`、`work/inspect-garden-dryrun.mjs`，并补充 `work/cyclic-story-state.test.mjs`、`work/inspect-garden-cycle.test.mjs`。
- 已实现：开关开启时按最新 `enter` 返回的三单进行封闭选择；任一订单冷却、状态未知或经验未知时整轮不提交；三单均结束冷却后按 `expectedExperience` 降序、`orderIdx` 升序选一单；最高经验单缺库存不降级；每轮最多一单。开关关闭保持原最多三单路径。
- 子代理 Huygens 完成 T2 代码和聚焦测试，主线已审查实际 diff，并复跑核心测试。
- 已运行：`node --test work/cyclic-story-state.test.mjs` → 12/12；最高经验运行时定点测试 → 1/1；设置读取/规范化定点测试 → 2/2。

## 2026-08-12（T3 完成）

- 已修改：`work/system/public/cyclic-story-view.js`、`work/system/public/app.js` 及对应 UI 测试。
- 已实现：新增 `cyclicStoryOnlyHighestExperienceToggle`，按账号设置保存、刷新回显、无账号置灰；卡片和状态文案展示“锁定三单、冷却整轮等待、缺库存不降级”的规则；状态 JSON 增加最高经验模式字段和规则。
- 已运行：UI 定点测试 4/4 通过；莳花卡片定点测试 13/13 通过。

## 2026-08-12（T4 收尾）

- 已运行：相关文件 `node --check` 通过；`git diff --check` 通过。
- 已运行：组合核心/界面定点测试 25/25 通过。
- 已知基线风险：整份 `work/system-public-app.test.mjs` 仍有 3 个既有经验保护重新布防测试失败（请求计数为 0），与本需求新增开关不相关，未扩大范围修复。
- 当前结论：本需求代码与定点验收完成；未调用真实账号写接口，保留后续真实运行观察。
