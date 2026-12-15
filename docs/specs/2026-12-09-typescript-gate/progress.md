# 开发进度（类型检查门禁）

## 2026-12-09 13:05–13:35 · 第 1 轮：机制建成 + 7/7 验收通过

### 本次范围
按 lead 指示只做「检查工具 + 配置 + 文档」，**没动任何业务逻辑**：
JSDoc + checkJs + noEmit，不建 .ts、不产出编译物、不接进 `npm run check`。

### 已修改 / 新增文件
| 文件 | 性质 | 说明 |
| --- | --- | --- |
| `package.json` | 改（+1 行） | 只加 `"typecheck": "node ./tools/typecheck.mjs"`；`check`/`precheck`/`once`/`system` 一个字没动 |
| `.gitignore` | 改（+1 行） | 加 `/node_modules/` |
| `package-lock.json` | **新增** | 锁定精确版本（lockfileVersion 3） |
| `tsconfig.json` | **新增** | allowJs + checkJs + noEmit + ES2022/ESNext/Bundler + strict:false + skipLibCheck + types:["node"]；include `work/**/*.mjs` + `types/**/*.d.ts`，exclude `work/system/public/**` |
| `tools/typecheck.mjs` | **新增** | 门禁包装器：调本地 tsc → 只留「找不到名字/模块/导出」→ 对比基线 → 输出人话 → 支持 `--update-baseline` |
| `tools/typecheck-baseline.json` | **新增** | 首版基线：**6 个条目 / 10 处**（全部是 `sync-latest-static-config.mjs` 的真 bug，见下） |
| `types/browser-console-globals.d.ts` | **新增** | 只声明 5 个「浏览器控制台脚本确实存在」的全局名（taskSpace/window/document/location/Image），避免误报 |
| `docs/.../acceptance.md` | 改 | 回填 7/7 实测结果与未验证项 |
| `docs/.../progress.md` | **新增** | 本文件 |
| `docs/.../notes.md` | 改 | 追加 §3~§6：真 bug、错误码家族、依赖说明、基线待定稿 |

**没动**：`work/inspect-garden-dryrun.mjs`（一次都没碰）、AGENTS.md、`npm run check`、任何业务逻辑/默认值/请求行为。

### 依赖（运行期仍然零依赖）
- `dependencies`：**不存在**（空）；
- `devDependencies`（精确版本，提交了 package-lock.json）：
  - `typescript@5.9.3`
  - `@types/node@22.20.7` ← **超出原任务清单的一步，理由见 notes.md §5**
- 两个都只在开发期用，不进绿色包、不进运行期。

### 已运行命令与结果
| 命令 | 结果 |
| --- | --- |
| `npm install --save-dev --save-exact typescript@5` | ok，装到 5.9.3，生成 package-lock.json |
| `npm install --save-dev --save-exact @types/node@22` | ok，装到 22.20.7 |
| `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit --pretty false` | 退出码 2（tsc 约定：有诊断时 1/2），约 2560 条诊断，**不产出任何文件**（跑前跑后 work/**/*.js 都是 48 个） |
| `node tools/typecheck.mjs` | **exit=0 通过**：约 10~16s；共 2560 条诊断；致命 10 处 / 基线 6 条目；已忽略 2543 条非致命 + 7 条「?查询串」误报 |
| `node tools/typecheck.mjs --update-baseline` | ok，写 6 条目 / 10 处 |
| `npm run typecheck` | **exit=0**（需要 node 在 PATH 上；本机系统 node 在 `C:\Program Files\nodejs`） |
| 7 个真实事故还原脚本（一次性，未入库） | **7/7 全部抓到**，每例恢复后 sha256 前 12 位与原始一致 |

### 关键结论
1. **这条路成立**：7 个真实事故 7/7 抓到，且恢复后全绿。验收判据达成。
2. **spec D3 的三类错误码不够**：实测必须补齐同家族兄弟码，见 notes.md §4。
   最典型的是案例 7 —— 报的是 TS2552（带「你是不是想写」提示的 2304），只守 2304 会整类漏掉。
3. **基线非常干净**：只有 6 个条目 / 10 处，且全部是同一个文件里的**真 bug**（不是误报）。
   做到这一步靠两个动作：① 装 `@types/node`（否则 1416 条 node: 模块假 TS2307 + 几百条全局假 TS2304）；
   ② `types/browser-console-globals.d.ts` 声明浏览器全局（消掉 34 条假 TS2304 + 26 条 TS2584）；③ 精确过滤「?查询串」动态 import。
4. **门禁在验证过程中真实抓包一次**：并行拆 `automation-experience-guard-*.mjs` 的代理漏了 5 个名字，
   门禁当场报出（`summarizeLand` / `mergeLandSync` / `requestSync` / `validateResidentOrderAfterAuthorityRefresh` /
   `summarizeGameSync` 没有从 `./garden-state.mjs` 导出），对方后来已修。说明它不是纸上门禁。
5. **顺手发现一个线上真 bug**（不是本次要修的）：`work/sync-latest-static-config.mjs` 的 `main()` 里用了
   `SYNC_EVIDENCE_PATH` / `APP_ID` / `GAME_ID` / `STATIC_CONFIG_OUT_DIR` / `LATEST_PACKAGE_EXTRACT_DIR` /
   `DEFAULT_APP_VERSION`，但它们早已经搬到 `sync-static-config-constants.mjs` 里、这个文件只 import 了 `cfg`。
   → `npm run sync-config` 跑到第 98 行就会 ReferenceError。**已记在 notes.md §3，未改动，等正常修复流程。**

### ⚠️ 基线的时效性（重要）
**这份基线是「拆分中间态」的快照，不是定稿。**
现在有 6 个代理在并行改树，基线数字会随他们的进度浮动（本轮就见过 13 条目 → 6 条目的来回）。
**等两摊拆分（dryrun 主文件 / 17894 行测试文件）收尾后，要重新跑一次 `--update-baseline` 定稿并单独提交。**

### 怎么跑
```powershell
# 门禁（人话输出，新增即失败）
npm run typecheck
# 或
node tools/typecheck.mjs

# 想看重启前被忽略的错误码分布
node tools/typecheck.mjs --verbose

# 重写基线（必须单独一次提交并说明原因）
node tools/typecheck.mjs --update-baseline
```
退出码：0 通过 / 1 有新增（门禁红）/ 2 门禁自身没跑起来（tsc 或配置坏了）——**2 不算通过**。

### 下一步（交回 lead 决策）
1. 等两摊拆分收尾 → 重新定稿基线（`--update-baseline` 单独提交）。
2. 再把 `tools/check-all.mjs` 写出来、把 `check` 换成它（本轮按指示故意没做）。
3. AGENTS.md §18.6 第 5 项 + JSDoc 规范 + 巡检提示词（lead 统一改）。
4. 决定 `work/sync-latest-static-config.mjs` 的真 bug 什么时候修（建议单独一个小任务，补 import 即可）。
5. 一周后删掉过渡工具 `runtime/tmp/_missing2.mjs`（原 T7）。

## 2026-12-15 · 第 2 轮：接入 `npm run check` + 基线定稿（阶段二欠账）

对应上面「下一步」的第 1、2 条，本轮都做了。

### 发现并修掉：`npm run check` 原来根本跑不起来

- 原 `check` = 263 条 `node --check …` 拼成的单条命令，**12696 字符** > Windows cmd 8191 上限；
  实测 `npm run check` 报 **The command line is too long.**（`git show HEAD:package.json` 证明 HEAD 就超长）。
- 新增 `tools/check-all.mjs`：动态收集 `work/**/*.mjs` + `work/system/public/**/*.js`（排除 `game-pkg*`）共 650 文件，
  逐个 `node --check`（约 26 秒），再调 `tools/typecheck.mjs`；`package.json` 的 `check` 改为 `node ./tools/check-all.mjs`。
- 导出 `collectCheckFiles(rootDir)`；`work/system-check-script.test.mjs` 改为断言它（3/3）。
- 负向取证：语法错 → exit 1（报文件:行）；TS2304 → exit 1（`新增 1 个「找不到名字」条目` + 原始 TS2304）；恢复后 exit 0。

### 基线定稿

- `node tools/typecheck.mjs --update-baseline`：**0 条 / 0 处**，仅 `updatedAt` 变（单独提交 `d51dae4`）。
  （12-09 那 6 条 / 10 处在拆分收尾时已由其他批次修掉，现为 0。）

### 仍待办

- AGENTS.md §18.6 第 5 项 / JSDoc 规范 / 巡检提示词（lead 统一改）；本轮只更新了 §18.11 里「npm run check 还没接」那一句。
- `work/sync-latest-static-config.mjs` 的 6 条真 bug：已不在基线（说明已处理），下轮可快速复核。
