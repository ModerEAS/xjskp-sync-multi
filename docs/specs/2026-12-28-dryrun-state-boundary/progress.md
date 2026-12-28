# Phase1 postWaterGrowth tracker 实施（task-253 rev66）

- 日期：2026-12-28；状态：实现完成，lead 已独立复核（提交记录见 git log）。
- 依据：提交版 plan `7b7807a`（只批准 Phase1）；HEAD `7b7807a`；未实机、未请求、未 git add/commit。
- Timeline：`tree-4d8edd577e4b1db5` / `slim-postwater-tracker-impl-r75`。

## Golden 与 TDD

- 改前主文件：2580 内容行 / 108980 字节 / SHA-256 `76885c53720c033b377e8438d326d0478e8f602eaa2e1eaa7cd72e7b07d12e77` / 85 导出。
- 改前模块：44 行 / 1473 字节 / SHA-256 `1e018a8d362060d465f6fd05f113cc09ee2303c42a221d2db671847f1af41d20`。golden 备份及 meta/proof 在 `runtime/tmp/task253-r75-*`。
- 新增 `work/post-water-growth-line.test.mjs`（169 行 / 7848 字节，8 项）：先跑红 `exit 1`，`post-water-growth-line.mjs` 尚无三个新导出；只追加 tracker + 两个 reducer 后，新测试单独 `8/8 pass`。
- 测试覆盖：每轮独立初态；runner 的 speedUp 原值语义/粘性；fill 的 Boolean 归一化；harvestedCount 原式累计；runner 连续/fill 连续/交错序列与旧表达式 oracle；旧 state 与输入对象不被修改。

## 实施

- `work/post-water-growth-line.mjs`：追加 23 行（44→67 行，1473→2376 字节，SHA-256 `23a4ea75f5f42cdee2c723aa3a3fe5b63f903fad975a81c64cde8e36295f3352`）；原 44 行逐字节为前缀，新增 `createPostWaterGrowthTracker`、`recordPostWaterGrowth`、`recordFillWaterGrowth`。无顶层 import/模块级状态，未改 runner。
- `work/inspect-garden-dryrun.mjs`：`+13/-17`，2580→2576 内容行，108980→108634 字节（−4 行/−346 字节），SHA-256 `13ddb49c8a570bd22482e02fa3a10e0139942c2efd5a9f376bffe5ca8436d0a7`。以 golden 生成期望全文（所有锚点各命中1次）、临时文件 node-check 通过后 `fs.renameSync` 原子替换，实际===期望。
- 接线点（主文件）：import 222–224 增3名；原1141–1142两个let收敛为1146 `let postWaterGrowth = createPostWaterGrowthTracker(syncValue);`；`mergePostWaterGrowth` 内1158调用 `recordPostWaterGrowth(postWaterGrowth, growth)`，1159 `syncValue = growth.syncValue` 保留；fill 原1330–1334变1330 `postWaterGrowth = recordFillWaterGrowth(postWaterGrowth, fillWatered);`；摘要1887–1890仅改读 tracker 三字段，`speedUpFree`/`harvestedCount`公式不变。
- 全文件旧名 `postWaterSpeed|postWaterHarvested` 已为0；新 tracker/reducer 调用计数各1；trace 仍24处（水循环去重后主文件口径未变）；主文件85导出与 golden逐项同；未改 syncValue 业务、请求/await/错误/日志/trace、runner、其它域。
- `node runtime/tmp/merge-pkg.mjs`：exit 0，`closure additions(0): (none)`；package.json 已是 check-all，WORK_FILES 无新增。package-green/package.json SHA 均未变，因此未修改包清单。

## 固定回归（新测试+plan 7个文件）

文件：`dryrun-source-bundle`、`dryrun-callsite-arity`、`system-package-plan`、`inspect-garden-cycle.pearl-and-harvest`、`planting-groups`、`planting-partial-group`、`water-baseline`、`post-water-growth-line.test.mjs`。

- 接线前实际：43 tests / 42 pass / 1 fail / exit1；pass名单存 `task253-r75-before-summary.json`。
- 接线后实际：43 tests / 42 pass / 1 fail / exit1；pass名单、fail名单与接线前完全一致。
- 唯一失败是既有 `runGardenCycle rechecks free speed-up after mid-cycle actions even without watering`（接线前基线即失败，非本次引入）；未改测试、未放宽断言。

## 门禁

- `node --check` 新模块、主文件、新测试：exit 0。
- `npm run typecheck`：exit 0，4021诊断，致命0。
- `runtime/tmp/_missing2.mjs`：exit 0，checked 0 new modules（未新增模块，沿用已登记文件的扩展），suspicious refs 0。
- `npm run check`：exit0，763文件语法通过，致命0。
- `git diff --check`：exit0。

## 残余风险

- 唯一既有失败未变；因为这篇是按旧表达式 oracle + 现有摘要集成测试证明，未做真机验证（本批是内部状态重构，不新增外部请求或预算）。
- module exports 增3个，主文件导出未变；直接调用 reducer 若传非法 state 形状不在旧调用契约内（原代码同样直接解引用）。

## lead 独立复核

- 审阅主文件/模块 diff 与新增 3 个导出，确认仅 Phase1 tracker/reducer 与 5 处接线，无新请求/默认/跨域改动。
- lead 自己复跑新增测试及 plan 固定 7 文件：43 tests / 42 pass / 1 fail，唯一失败名称与代理接线前基线一致；`node --check` 新模块、主文件、新测试均 exit 0。
- 合并两路改动后 `node tools/typecheck.mjs` exit 0，致命 0；`runtime/tmp/_missing2.mjs` exit 0、suspicious refs 0；`git diff --check` exit 0。未做实机；本批不新增外部请求。
