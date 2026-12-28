# 浇水前已种土地循环外搬（task-253 rev58）

- 日期：2026-12-28；状态：实现完成，lead 已独立复核并提交。
- 依据：[plan.md](plan.md) 唯一推荐切口；HEAD `91034de`；未实机、未请求、未 git add/commit。

## 基线与 golden

- 搬前 `work/inspect-garden-dryrun.mjs`：2630 内容行、111614 字节、SHA-256 `5b8fc43544ed9cd5727f2b73549004cbceb1c50abb0176b261b435fd036a1df1`、85 导出。
- golden、SHA、期望主/模块、TAP 报告和对比 JSON 保存在 `runtime/tmp/task253-r74-*`。
- 原块 lines 1160–1226：67 行、3092 字节（含尾换行）；唯一首行 `const waterSeededUntilBlocked = async (phase) => {`。原体内 1162–1225：64 行、3008 字节（含尾换行），在新模块中出现 1 次、在新主文件中 0 次。

## 实施

- 新 `work/water-seeded-loop-line.mjs`：76 内容行、3479 字节、SHA-256 `9ce7ff31f049ca24691f3ef002efac63a1b3d958f717686bec88c0465e8d2613`；无顶层 import、唯一顶层导出 `createWaterSeededUntilBlockedRunner`；14 个 deps 为 ws、gsToken、cycle、runCycleStep、refreshCycleState、refreshLand、waterSeededLandGroup、setWaterDropCount、runGrowthAfterWater、waterStateTrace、getState、getWaterDropStatus、getSeededLandGroup、PLANT_LAND_GROUP_SIZE。
- 返回值 `async (phase, initialSyncValue) =>` 首行只把 `let next = syncValue;` 变为 `let next = initialSyncValue;`，随后 1162–1225 原样。
- 主文件新增 1 行 import；1160–1226 换为 1161–1176 的同名工厂实例（14 个依赖按原引用传入）；两调用点改 1189、1325：仅追加 `, syncValue`。未缓存 syncValue 于工厂创建时。
- 主文件 2580 内容行、108980 字节（−50 行、−2634 字节），SHA-256 `76885c53720c033b377e8438d326d0478e8f602eaa2e1eaa7cd72e7b07d12e77`，导出仍 85 且清单一致。
- 主文件实际 === 按 golden 生成期望全文；`mergePostWaterGrowth`、postWater 状态、搬前主文件 31 个 `waterStateTrace` 调用点（搬后主文件 24 + 新模块 7，同名同序）、所有日志/await/失败顺序未改。
- `node runtime/tmp/merge-pkg.mjs`：`closure additions(1): water-seeded-loop-line.mjs`；只 `work/system/package-green.mjs` WORK_FILES 新增 1 行，package.json 未变。

## 验证

- `node --check` 新模块及主文件：exit 0（临时文件替换前、落位后均检查）。
- `runtime/tmp/_missing2.mjs`：`checked 1 new modules; files with suspicious refs: 0`，exit 0。
- `npm run typecheck`：exit 0，4021 诊断，致命 0。
- `npm run check`：exit 0，762 个文件语法通过，致命 0。
- `git diff --check`：exit 0；新模块/进度文件额外检查无尾随空白。
- 固定 14 测试文件：搬前实际两次均 **65 tests / 63 pass / 2 fail**（测试总数为实测，不是计划静态估计）。搬后同集仍 **65 / 63 / 2**；逐项 pass 集合、fail 集合、退出码完全一致。
- 两项既有失败（搬前已有、搬后同样）：`runGardenCycle rechecks free speed-up after mid-cycle actions even without watering`、`waitWithOnlineHeartTick records status refresh errors without aborting loop`。未改测试、未放宽断言。

## lead 复核

- 独立审阅 diff 与新模块、确认工厂和两调用点实参；重跑固定 14 文件仍 65/63/2，两项失败名称与搬前一致；`node --check` 主文件及新模块 exit 0，`_missing2` 可疑引用 0，`typecheck` exit 0/致命 0。
- 本轮只改新模块、主文件、包清单与进度记录；无实机、请求、默认开关变化或测试修改。

## 残余风险

- 14 个依赖（含 6 个主文件当轮函数）以工厂创建时引用传入；若未来在此之后重新赋值这些绑定，需重新设计 getter/延后创建。
- 两项既有失败仍在，非本批引入，不能把固定集说成全绿。
