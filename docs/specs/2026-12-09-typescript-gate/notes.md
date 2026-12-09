# 不确定点 / 需要用户确认的问题 / 风险

## 一、需要用户拍板（**这些定了才开工**）

### Q1 typescript 版本
- 建议：锁死当前最新稳定版（本次探测到 npm registry 上 typescript 最新为 7.0.2，但**7.x 是重大版本**，建议先确认其稳定性和 tsc CLI 兼容性；保守可选 5.x 最新）。
- 需要用户定：**要新的 7.x，还是稳的 5.x**。我倾向 5.x 最新（生态与文档最全，7.x 太新）。

### Q2 是否纳入前端静态文件 work/system/public/*.js
- 它们是浏览器全局脚本，没有 import/export，被拆成 18+6 个模块靠全局对象串起来；
- 纳入 tsc 可能大量报「找不到全局变量」；
- 建议：**第一版不纳入**（只查 work/**/*.mjs），前端单独一次评估。

### Q3 是否纳入测试文件 *.test.mjs
- 建议：**纳入**。今天就有测试因为「引用了搬走的符号」而整份挂掉。

### Q4 门禁强度
- 基线化「只许减少」（推荐，能立刻生效）；
- 还是一次性清零（不现实：17 万行零类型）。

### Q5 接入方式与速度
- 方案 A：npm run check 直接包含 typecheck（简单，但每次全量 tsc 可能几十秒到几分钟）；
- 方案 B：拆两档 —— check:fast（node --check 全量 + tsc 只查改动文件）、check:full（全量）+ 每周一次全量；
- 需要用户定：**要简单（A）还是要快（B）**。我倾向先 A，实测太慢再改 B。

### Q6 是否保留 tools/ 与 types/ 这两个新目录名
- 备选：scripts/ 代替 tools/（更常见）；types/ 也可以并入 tools/types/。
- 需要用户定：**目录名**。我倾向 tools/ + types/ 平级，简短好记。

### Q7 将来要不要开 src/*.ts 的口子
- 建议：本次 spec 明确写死**不开放**。真要用真 TS 语法时另立 spec，并配套「产物防手改」三道防呆。

### Q8 开工时机
- 建议：等 dryrun 主文件与 17894 行测试文件都拆完（T0 前置）再开工，避免抢文件、也避免基线被中间态污染。

## 二、我已确认的事实（探测结果）

- node：v22.22.2（项目自带 bin/node/node.exe）；
- 系统 npm：C:\Program Files\nodejs\npm.cmd，版本 11.21.3，**可用**；
- 网络：能访问 npm registry（实测 npm view typescript version 有返回）；
- 项目当前：无 node_modules、无任何 lockfile、package.json 无 dependencies 字段；
- .gitignore 已忽略 /bin/ /runtime/ /outputs/ 等，**未忽略 node_modules**（需新增）；
- 现有 check 脚本是一条**极长的单行链**（几十个 node --check 用 && 串起来），已到维护极限，建议本次一并换成 tools/check-all.mjs。

## 三、风险

1. **误报把门禁变成噪音**：可选链、动态 import()、JSON 结构体是重灾区。只守 3 类错误码是最低风险的起点。
2. **代理绕过门禁**：只要门禁不在 check 里、不在巡检里，就会有人不跑。必须双管齐下。
3. **基线腐化**：基线只能减少不能增加；如果允许「顺手更新基线」，门禁很快失效。**更新基线必须单独一次提交并说明原因。**
4. **tsc 变慢**：535 个文件全量检查可能不便宜，先实测再决定是否需要增量方案。
5. **依赖引入的心理门槛**：项目此前零依赖。引入 typescript 是**开发期依赖**，不进绿色包、不进运行时，风险可控，但要在文档里写清「运行仍然零依赖」。

---

# 实现阶段补充（2026-12-09，T1~T4 实测后追加，未改动上面已冻结的 Q1~Q8 结论）

## 3. 【真 bug，待修】work/sync-latest-static-config.mjs —— 6 个常量没 import 就当本地变量用

```
work/sync-latest-static-config.mjs(98,45):  error TS2304: Cannot find name 'SYNC_EVIDENCE_PATH'.
work/sync-latest-static-config.mjs(111,58): error TS2304: Cannot find name 'DEFAULT_APP_VERSION'.
work/sync-latest-static-config.mjs(114,58): error TS2304: Cannot find name 'APP_ID'.
work/sync-latest-static-config.mjs(124,57): error TS2304: Cannot find name 'LATEST_PACKAGE_EXTRACT_DIR'.
work/sync-latest-static-config.mjs(132,17): error TS2304: Cannot find name 'STATIC_CONFIG_OUT_DIR'.
work/sync-latest-static-config.mjs(138,29): error TS2304: Cannot find name 'STATIC_CONFIG_OUT_DIR'.
work/sync-latest-static-config.mjs(169,13): error TS2304: Cannot find name 'GAME_ID'.
work/sync-latest-static-config.mjs(170,12): error TS2304: Cannot find name 'APP_ID'.
work/sync-latest-static-config.mjs(234,20): error TS2304: Cannot find name 'SYNC_EVIDENCE_PATH'.
work/sync-latest-static-config.mjs(252,19): error TS2304: Cannot find name 'SYNC_EVIDENCE_PATH'.
```

- 这 6 个常量**都还在** `work/sync-static-config-constants.mjs` 里导出的，文件顶部却只 `import { cfg } from "./sync-static-config-constants.mjs"`。
- 位置全在 `main()` 及 `main()` 下游，**一跑 `npm run sync-config` 就会 ReferenceError**（第 98 行最先炸）。
- 按铁律「不改业务逻辑」，本次**只记录不修**。修法很小：在顶部 import 里补上这 6 个名字。
- 建议单独一个小任务修，并跑一次 `work/sync-latest-static-config.test.mjs` 验证。

## 4. 【spec D3 需要修订，但 spec 已 Frozen → 记在这里】三类错误码不够，必须按「家族」补齐

第 7 个真实事故（`isSafeNonNegativeInteger`）实测报的是 **TS2552**，不是 TS2304：
```
work/cyclic-note-task-record.mjs(321,44): error TS2552: Cannot find name 'isSafeNonNegativeInteger'. Did you mean 'isSafePositiveInteger'?
```
原因：同一文件里还有 `isSafePositiveInteger`，tsc 会给「你是不是想写 xxx」的提示，此时码从 2304 变成 2552。
同理，「导入了对方没导出的名字」默认报 **TS2305**，只有存在近似名字时才报 **TS2724**。

**结论：每个家族都有「带拼写提示」的兄弟码，只守一半会整类漏。** 最终纳入 6 个码：
`TS2304 / TS2552 / TS2307 / TS2305 / TS2724 / TS2614`（当前工程里 2552/2305/2724/2614 都是 0 条，不污染基线）。
建议下次允许改 spec 时，把 D3 的表格按家族重写。

**故意没有纳入的码**（如果哪天要扩，先单独评估噪音）：
`TS2580/TS2584/TS2591`（找不到 process/Buffer/document 这类全局，属于「环境/声明缺失」而非「搬代码漏 import」）、
`TS2306`（文件不是模块）、`TS2304 以外的其它 Cannot find 变体`、`TS2339` 等属性类（一律不进门槛，这是 spec 非目标）。

## 5. 【超出原任务清单的一处依赖】为什么要装 @types/node

原任务只要求 `typescript@5`。实测**必须有 `@types/node`**，否则门禁等于废掉：
| 没有 @types/node 时 | 条数 |
| --- | --- |
| 假 TS2307（`Cannot find module 'node:fs'` 这类，250+ 文件把 node 内置模块全报一遍） | **1416 条** |
| 假 TS2304（`process` / `console` / `fetch` / `setTimeout` / `Buffer` / `URL` 等 Node 全局） | 380 条 |

装上以后同样的三类码只剩 34 条 TS2304 + 7 条 TS2307，其中 24 条还是浏览器全局（已用 `types/*.d.ts` 消掉）、
7 条是 `?查询串` 动态 import（已精确过滤）。**最终基线只剩 10 处真问题。**
`@types/node` 同样是 `devDependencies`（精确版 22.20.7，对齐运行时 node v22），**运行期依然零依赖**。

## 6. 【基线时效性】现在这份基线是拆分中间态

本轮期间有 6 个代理并行改树，基线数字来回浮动（13 条目 → 6 条目都出现过）。
**当前基线（6 条目 / 10 处）只用于「立刻能用」，不是定稿；两摊拆分收尾后必须重新 `--update-baseline` 定稿并单独提交。**

另有一条给未来的提醒：**更新基线必须单独一次提交并写明原因**（notes §三.3 已经写过，实测证明这条很重要 ——
验证过程中就有人因为「顺手更新基线」会把别人正在修的错误一并吞进基线）。
