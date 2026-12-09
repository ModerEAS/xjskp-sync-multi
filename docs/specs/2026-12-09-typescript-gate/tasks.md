# 任务拆分（Status: Draft，未开工）

## 前置

**T0 前置：等两摊拆分收尾**（避免和拆分抢文件、也避免基线被拆分的中间态污染）
- work/inspect-garden-dryrun.mjs 业务域拆分完成
- work/inspect-garden-cycle.test.mjs 拆分完成
判据：runtime/tmp/_audit.mjs 显示业务超限 0、测试超限 0（允许 fixtures 与 package-green 例外）。

## T1 建 tsconfig 与依赖（不改业务代码）
- package.json 加 devDependencies.typescript（版本见待决 Q1）、加 scripts.typecheck；
- .gitignore 加 /node_modules/；
- 新建 tsconfig.json：
  - allowJs: true / checkJs: true / noEmit: true
  - target ES2022 / module ESNext / moduleResolution Bundler
  - strict: false / noImplicitAny: false / skipLibCheck: true
  - include: work/**/*.mjs（是否含 public/*.js 见待决 Q3）
- 验收：npx tsc -p tsconfig.json --noEmit 能跑完并输出错误列表（内容不做要求）。

## T2 写 tools/typecheck.mjs（门禁包装器）
职责：
1. 调 tsc（走本地 node_modules），拿到结构化错误；
2. **只保留 TS2304 / TS2307 / TS2724**，其余全部丢弃（可统计条数供参考）；
3. 与 tools/typecheck-baseline.json 对比：新增即失败、减少则提示可更新基线；
4. 输出人话：文件:行 / 什么名字找不到 / 建议怎么补；
5. 支持 --update-baseline 更新基线。
验收：人为造一个「用了没 import 的名字」，必须失败并指出位置。

## T3 生成首版基线
- 跑 T2 的输出全量，落盘 typecheck-baseline.json；
- **人工抽查 20 条**，确认不是误报（若误报多，说明过滤器要收窄）。

## T4 ⭐ 验收：7 个真实事故全部还原并抓到
逐个执行「制造故障态 → 跑门禁 → 必须报错 → 恢复」：
1. automation-errors.mjs 删 formatDateTime 的 import
2. automation-settings-readers.mjs 删 fs 的 import（若无则找等价处）
3. 某模块删 path 的 import
4. game-protocol 相关删 GameWs 的 import
5. 删 formatGoldCount 的 import
6. 删 normalizeFlowerRackTargetArtId 的 import
7. 删 isSafeNonNegativeInteger 的 import
**判据：7/7 全部抓到。有一个漏就是设计不成立，回到 T2 收窄/放宽过滤。**

## T5 接入 check
- 新建 tools/check-all.mjs：动态枚举 work/**/*.mjs 做 node --check（取代 package.json 里那条巨型单行链）+ 调 T2；
- package.json 的 check 改成 node ./tools/check-all.mjs；
- 决定是否拆 fast（只 check 改动的文件 + typecheck 增量）/ full 两档（见待决 Q5）。
验收：npm run check 一次跑完，输出简洁；故意造错能拦住。

## T6 更新守则与巡检
- AGENTS.md §18.6 增加第 5 项：类型门禁必须绿；
- AGENTS.md 新增一节：JSDoc 写法规范（只补必要的，不为类型而类型）；
- 每小时巡检提示词增加：门禁红必须当轮修复或派单。

## T7 清理过渡工具
- 门禁稳定运行 1 周后，删除 runtime/tmp/_missing2.mjs（临时扫描器）；
- 在 notes 里留一条：它曾经抓到 7 个真 bug 的历史（存档价值）。

## 明确不做
- 不改 work/*.mjs 为 .ts；
- 不建 src/ 与产物目录；
- 不追求 tsc 全绿；
- 不因 tsc 报错改业务逻辑。
