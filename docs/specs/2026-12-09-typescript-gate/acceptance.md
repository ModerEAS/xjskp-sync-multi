# 验收标准与验收结果（Status: 本文件已按 2026-12-09 实测回填）

> 原则：**没跑过的就写没跑**，不许把「未执行」写成「通过」。
> 本轮实测环境：Windows + 项目自带 node v22.22.2 + tsc 5.9.3；执行时间 2026-12-09 13:0x–13:3x。
> 注意：当时有 6 个代理在并行改树，诊断条数会小幅浮动，下面数字是**某一时刻的快照**。

## 自动验收

### A1 运行方式零变化（最重要）
| 项 | 结果 | 证据 |
| --- | --- | --- |
| node work/xxx.mjs 仍能直接跑 | ✅ 通过 | 没有引入任何构建步骤；`node --check work/inspect-garden-dryrun.mjs` 通过；运行时依赖仍为 0（package.json 无 dependencies 字段） |
| 绿色包（package-green）内容一个文件都没变 | ✅ 通过（间接） | 本次对 `work/` 的改动是**7 次临时故障态**，全部逐字节恢复（每例附 sha256 前 12 位对照，见 A2）；除此之外 work/ 无任何本次净改动 |
| 没有任何新的构建步骤、没有产物文件 | ✅ 通过 | tsconfig 里 `noEmit: true`；实测跑 tsc 前后 `work/**/*.js` 文件数都是 48（无产出）；全仓库非 node_modules 下只有 1 个 .ts 文件，是 `types/browser-console-globals.d.ts` 声明文件 |
| npm run once / npm run system 行为不变 | ✅ 通过 | 只往 package.json 加了 `scripts.typecheck` 一行；`check` / `once` / `system` 等脚本一个字都没动 |

### A2 门禁有效
- [x] **7 个真实事故逐一还原，7/7 全部抓到**（详见下表）
- [x] 恢复后全绿（最后一次整体门禁 exit=0）
- [ ] 人为造新错误后 **npm run check** 失败 —— **本轮未执行**，原因：按 lead 指示「先别动 npm run check」（现在有 6 个代理并行改树，让 check 突然变严会打断别人）。
      替代验证：`npm run typecheck` 在故障态下 exit=1 并指出文件:行 + 找不到的名字（见下表每例的「门禁输出」列）。

#### 7 个真实事故逐个还原（制造故障 → 跑门禁 → 抓到 → 逐字节恢复）

| # | 制造的故障（改哪个文件、删哪一行） | 门禁输出（关键行） | 命中 | 恢复 |
| --- | --- | --- | --- | --- |
| 1 | `work/automation-errors.mjs` 第 11 行：`import { formatDateTime } from "./status-format.mjs";` | `[新增] work/automation-errors.mjs:244` / `找不到名字 formatDateTime` / `error TS2304` | ✅ | sha `c996c1f744f0` 一致 |
| 2 | `work/automation-settings-normalize.mjs` 第 6 行：`import fs from "node:fs";` | `[新增] work/automation-settings-normalize.mjs:128（共 2 处）` / `找不到名字 fs` / `TS2304` | ✅ | sha `7ded3e3337e2` 一致 |
| 3 | `work/automation-stop.mjs` 第 2 行：`import path from "node:path";` | `[新增] work/automation-stop.mjs:4（共 4 处）` / `找不到名字 path` / `TS2304` | ✅ | sha `62bd368243b8` 一致 |
| 4 | `work/sync-static-config-download.mjs` 第 19 行：`GameWs,`（从协议模块引入的成员） | `[新增] work/sync-static-config-download.mjs:217` / `找不到名字 GameWs` / `TS2304` | ✅ | sha `97c3e64b99fd` 一致 |
| 5 | `work/flower-rack-art-config.mjs` 第 25 行：`formatGoldCount,` | `[新增] work/flower-rack-art-config.mjs:128` / `找不到名字 formatGoldCount` / `TS2304` | ✅ | sha `0e381981913c` 一致 |
| 6 | `work/automation-settings-normalize.mjs` 第 16 行：`import { normalizeFlowerRackTargetArtId } from "./flower-rack-state.mjs";` | `[新增] work/automation-settings-normalize.mjs:116` / `找不到名字 normalizeFlowerRackTargetArtId` / `TS2304` | ✅ | sha `7ded3e3337e2` 一致 |
| 7 | `work/cyclic-note-task-record.mjs` 第 6 行：`isSafeNonNegativeInteger,` | `[新增] work/cyclic-note-task-record.mjs:321（共 2 处）` / `找不到名字 isSafeNonNegativeInteger` / `TS2552` | ✅ | sha `b5970b6220fc` 一致 |

**判据：7/7 才算设计成立 —— 实测 7/7。**

#### 补充验收：TS2307（路径写错）分支没有被子类过滤误伤
7 个案例里没有「路径写错型」，而门禁对 TS2307 有一条「`?查询串` 误报」过滤器，
所以额外做了一次反向验证：把 `work/automation-errors.mjs` 第 11 行的 import 路径改成不存在的
`./status-format-moved-away.mjs`：

```
[新增] work/automation-errors.mjs:11
  找不到模块 ./status-format-moved-away.mjs —— 路径写错了，或者被引用的文件被搬走了 —— 搬走之后这里要改成新路径。
  原始：error TS2307: Cannot find module './status-format-moved-away.mjs' or its corresponding type declarations.
```
门禁 exit=1 正确拦住，文件随后恢复（sha `c996c1f744f0` 一致）。**结论：过滤器只放过「文件真实存在」的查询串写法，不放过真错的路径。**

> ⚠️ 两处与 tasks.md 原文的差异（已如实记录）：
> 1. 案例 2 原文写 `automation-settings-readers.mjs` 删 fs 的 import，但该文件**根本没有 fs 的 import**（它只读设置对象）。
>    因此改用同一批拆分出来的等价模块 `automation-settings-normalize.mjs`（它 import fs 并在 128/140 行使用）。
> 2. 案例 7 报的不是 TS2304 而是 **TS2552**（`Cannot find name 'isSafeNonNegativeInteger'. Did you mean 'isSafePositiveInteger'?`）。
>    因为同文件里还存在 `isSafePositiveInteger`，tsc 给了「你是不是想写」提示，走的是 2304 的兄弟码。
>    **这正是 7/7 验收的价值**：只守 spec 里写的 2304 会漏掉这一例，门禁随后补齐了同家族的错误码（见下）。
>
> 附带发现：验证过程中，另一个代理正在拆 `automation-experience-guard-*.mjs`，门禁当场抓到它漏了 `summarizeLand` /
> `mergeLandSync` / `summarizeGameSync` 等 5 个名字（后来对方已修好）。**这是真实世界的一次现场抓包，不是演练。**

#### 门禁实际守的错误码（比 spec D3 的三类更完整，理由见 notes.md §4）
| 代码 | 含义 | 为什么纳入 |
| --- | --- | --- |
| TS2304 | Cannot find name | spec D3 原文 |
| **TS2552** | Cannot find name … Did you mean … | 2304 的兄弟码，**案例 7 实测就是它**，漏了就漏掉整类 |
| TS2307 | Cannot find module | spec D3 原文 |
| **TS2305** | Module has no exported member | 2724 的兄弟码；实测「导入了对方没导出的名字」默认走 2305，2724 只在有近似名字提示时才报 |
| TS2724 | has no exported member … Did you mean … | spec D3 原文 |
| **TS2614** | Module has no default export | 同一族：默认导出被改名/搬走；当前工程 0 条，零噪音 |

### A3 门禁不误伤
- [x] 现有代码在基线下：**通过（0 条新增）**。当前基线 6 个条目 / 10 处，全部集中在 `work/sync-latest-static-config.mjs` 一个文件。
- [x] 人工抽查 20 条，确认不是明显误报 —— 见下表 A3-1。
- [x] 合法可选链 / 合法动态 import 不报错 —— 用**现有代码的真实用法**验证（没有另造临时文件，避免在 6 个代理并行改树时往 work/ 里塞东西）：
      - 合法动态 import：仓库里有 7 处 `import("./xxx.mjs?cache=bust")` 的写法，tsc 会误报 TS2307；
        门禁做了精确判定（去掉 ?后面若文件真实存在 → 判为误报），输出 `已忽略 7 条「带 ?查询串的本地模块」误报`，**不失败**；
      - 合法可选链：全库 `?.` 量极大（这就是 2543 条非致命类型诊断的来源之一），门禁全绿说明这类写法不会造成失败。

#### A3-1 人工抽查 20 条明细（20/20 都不是「该抓的漏了」）
| 类别 | 条数 | 抽查结论 |
| --- | --- | --- |
| 基线条目（被容忍的历史问题） | 6 | 6 条全部人工核对：`APP_ID` / `DEFAULT_APP_VERSION` / `GAME_ID` / `LATEST_PACKAGE_EXTRACT_DIR` / `STATIC_CONFIG_OUT_DIR` / `SYNC_EVIDENCE_PATH` 在 `sync-latest-static-config.mjs` 里**既没有定义、也没有 import、也没有本地再导出** → 是**真 bug**（运行时 ReferenceError），不是误报。详见 notes.md §3 |
| 被过滤的 `?查询串` TS2307 | 7 | 7 条逐个去掉 `?…` 后确认目标文件真实存在 → 全部误报，过滤正确 |
| `types/browser-console-globals.d.ts` 声明的全局名 | 5 | `taskSpace` / `window` / `document` / `location` / `Image` 逐个看了使用现场，全部出现在浏览器控制台脚本里（`alipay-login-bridge.mjs`、`probe-*.mjs`、`capture-*.mjs`），是真实运行环境的全局 → 声明合理 |
| 被忽略的非致命错误码取样 | 2 | `TS2339 Property 'x' does not exist` 与 `TS2722 Cannot invoke … possibly undefined`：都是类型推断问题，不是「名字/模块不存在」，忽略正确 |
| **合计** | **20** | **0 条明显误报** |

## 人工验收（用户）
- [ ] 用户确认：没有 .ts 文件、没有产物目录、work/ 结构未变 ← **待用户确认**（客观事实：非 node_modules 下唯一的 .ts 是 `types/browser-console-globals.d.ts` 声明文件；work/ 零净改动；无产物）
- [ ] 用户确认：node_modules 已被 gitignore ← **待用户确认**（已加 `/node_modules/`）
- [ ] 用户确认：将来若要开 src/*.ts 口子必须另立 spec ← **待用户确认**

## 未验证项 / 本轮不做（必须如实标注，不许当通过）
- **把 typecheck 塞进 `npm run check`**：本轮**故意不做**（lead 指示：并行改树期间不收紧 check）。`tools/check-all.mjs` 也还没写。
- **AGENTS.md §18.6 / JSDoc 规范 / 巡检提示词**（原 A4）：本轮**不做**，由 lead 统一改。
- 全库类型标注：**不做**，tsc 不会全绿，这是设计如此，不是未完成。
- 前端静态文件 `work/system/public/*.js`：本次**不纳入**（Q2 决定）。
- `src/*.ts` 口子：**不开放**（Q7 决定）。
- tsc 全量耗时：**已实测**，约 10–16 秒（540 个 .mjs / 约 17 万行），暂不需要分档方案。

## 2026-12-15 补验：类型门禁接入 `npm run check` + 基线重新冻结（阶段二）

12-09 留下的两条「本轮不做」已补上，并顺带修掉一个让门禁一直没真正跑起来的问题。

### 发现：`npm run check` 原本在 Windows 上根本跑不起来

- 原 `check` 是 263 条 `node --check a.mjs && node --check b.mjs && …` 拼成的单条命令，**12696 字符**，
  超过 Windows cmd 的 8191 字符上限 ⇒ 实测 `npm run check` 直接报 **The command line is too long.**；
  `git show HEAD:package.json` 证明 HEAD 上就已经超长。⇒ 语法门禁一直没真正执行过。
- 解法：新增 `tools/check-all.mjs`（`npm run check` 改为 `node ./tools/check-all.mjs`）：
  动态收集 `work/**/*.mjs` + `work/system/public/**/*.js`（排除 `game-pkg*` 游戏包目录）共 **650 个文件**，
  逐个 `node --check`（约 26 秒），最后跑 `tools/typecheck.mjs`。
  导出 `collectCheckFiles(rootDir)` 供 `work/system-check-script.test.mjs` 断言「绿色包每个模块都被覆盖」。

### 负向取证（补上本文件第 20 条「npm run check 失败」）

| 探针 | 结果 |
| --- | --- |
| `work/flower-upgrade-line.mjs` 追加 `const __p2_syntax_probe = ;` → `node tools/check-all.mjs` | exit **1**，`❌ 语法检查未通过：1 个文件` + 文件:行 |
| 同文件追加 `const __p2_undefined_probe = __P2_UNDEFINED_NAME__;` → `node tools/check-all.mjs` | 语法通过后 exit **1**，`致命：1 处 / 基线 0 个条目` + `[新增] work/flower-upgrade-line.mjs:95` + `error TS2304: Cannot find name '__P2_UNDEFINED_NAME__'` |
| 恢复后 `node tools/check-all.mjs` | exit **0**（650 文件语法通过 + 类型门禁通过） |

### 基线重新冻结

- `node tools/typecheck.mjs --update-baseline` → `updatedAt` 更新为 2026-12-15T12:33:35Z，仍 **0 条 / 0 处**；单独一次提交。

### 连带修正

- `work/system-check-script.test.mjs`：原来解析 package.json 的 `node --check` 列表 → 改为 `collectCheckFiles()` 断言（3/3 绿）。
- 本文件 A1 第 15 行「`check` 一个字没动」是 12-09 当时的事实；12-15 起 `check` 改为 `node ./tools/check-all.mjs`。
- 本文件第 20 行与第 92 行两条「本轮不做」，已由本节补验，**不再是未验证项**。
