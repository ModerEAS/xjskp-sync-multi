# 浇水后生长编排外搬（task-253 rev50）

- 日期：2026-12-28；状态：实现完成，lead 独立复核通过，待提交。
- 依据：plan.md 推荐唯一低风险切口；HEAD `9d16004`；未实机、未请求、未 git add/commit。

## 实施

- 主文件搬前：2650 内容行、112428 字节、SHA-256 `bd9b1ae438fffc0202b0a9bd97418d8336a662ba7d95abcded081d5de09e01c1`、85 导出。
- 精确搬出原 1141–1171（31 行）：唯一首行 `const runGrowthAfterWater = async (phase, startSync) => {`，唯一返回尾行；内层 1142–1170 共 1035 字节原样进入新工厂返回的异步函数。
- 新模块 `work/post-water-growth-line.mjs`：44 行、1473 字节，仅导出 `createPostWaterGrowthRunner`；依赖均显式入参，无顶层 import、无模块级可变状态、无新增请求或日志。
- 主文件在该原位置改为 `createPostWaterGrowthRunner({...})` 同名调用（原块变为 1142–1151），新增一行 import；`mergePostWaterGrowth` 紧邻其后（1152 起）与三个调用点、外层状态、trace、摘要、85 导出未改。
- `runtime/tmp/merge-pkg.mjs`：`closure additions(1): post-water-growth-line.mjs`，仅 WORK_FILES 新增一条；package.json 未变。
- 搬后主文件：2630 内容行、111614 字节（−20 行、−814 字节），SHA-256 `5b8fc43544ed9cd5727f2b73549004cbceb1c50abb0176b261b435fd036a1df1`。新模块 SHA-256 `1e018a8d362060d465f6fd05f113cc09ee2303c42a221d2db671847f1af41d20`。
- 验证：主文件/新模块与实际按 golden 生成的期望全文逐字节相同；内层函数体逐字节相同。`node --check` 两文件通过；typecheck 致命 0（4021 诊断）；`npm run check` 通过（761 文件语法）；`git diff --check` 通过；`_missing2` checked 1 / suspicious refs 0。

## 固定回归（实际搬前/搬后）

- 29 个固定文件：3 个守卫（dryrun-source-bundle、dryrun-callsite-arity、system-package-plan）+ 21 个 water 测试 + 5 个聚焦测试（pearl-and-harvest、heartbeat-mature-harvest、runtime-context-and-error-classes、customer-order-due、heartbeat-customer-orders）。
- 搬前实际跑两次：138 项 / 131 通过 / 7 失败，两次名单完全一致。
- 搬后同集：138 项 / 131 通过 / 7 失败；逐项 pass 名单、fail 名单、退出码均与搬前一致。
- 7 项为搬前已有失败，不是本次移动新增；完整名单保存在 `runtime/tmp/task253-r73-before-summary.json` 与 after-summary。

## Lead 独立复核

- 重读 diff：仅新增1 import、原块工厂调用10行、package-green 1行与独立新模块；无其它业务改动。
- 用 `git show HEAD:` 原文件比对新模块内层：把原头 `const runGrowthAfterWater = ` 改为 `return ` 后，原 1141–1171 与新模块 13–43 行逐字节相同；新模块仅1个导出、无模块级状态/顶层 import。
- lead 复跑固定29文件：138 项 / 131 通过 / 7 既有失败（48.9 秒）；与搬前名单一致。
- lead 复跑 typecheck exit0、致命0；主文件与新模块 `node --check` 均 exit0；`_missing2` checked1/suspicious0；`git diff --check` exit0。
- 本轮没有实机、请求、登录或运行账号。

## 残余风险

- 依赖均为当轮闭包，尤其 `runCycleStep`/`refreshCycleState` 必须由主文件传入原函数；若未来在工厂创建后重赋 `options`/`ws` 需另行设计。
- 机器可复核基线受本机时间/环境影响的既有 7 项失败未修；本次未扩范围。
