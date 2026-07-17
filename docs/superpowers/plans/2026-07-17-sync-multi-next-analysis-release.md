# xjskp-sync-multi-next 客户端解析输入与原子发布实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为客户端解析建立可校验输入、按版本隔离、同输入幂等且失败不污染历史结果的本地发布 API。

**Architecture:** `input.mjs` 只读取并校验 `latest-game-info.json` 与 `game.js`，输出版本、大小、SHA256和文本；`publish.mjs` 只把构建回调写入的临时目录校验后原子重命名为版本目录，再原子更新 `latest.json`。同版本相同 SHA256 直接返回已有发布；不同 SHA256 立即拒绝。

**Tech Stack:** Node.js `>=22`、node:fs/promises、node:crypto、node:test、Task 3 工具包。

## Global Constraints

- 只允许修改 `xjskp-sync-multi-next/client-analysis/tools/`、本需求的 `acceptance.md`、`progress.md`、`notes.md`及本计划。
- 原 `xjskp-sync-multi/` 只读；Task 前后使用 Task 1 manifest 比较 144 个源文件 SHA256 与 Git 状态。
- 不改根包依赖；不新增网络、CLI、控制台、账号或自动化行为。
- 真实输入路径固定为副本根下 `work/latest-game-info.json` 与 `work/game-pkg-latest/tar/game.js`，但本 Task 的测试只使用临时 fixture，不运行真实解析。
- 正式输出根为 `client-analysis/versions/<appVersion>/` 和 `client-analysis/latest.json`；发布前所有输出写入同级临时目录，失败时只删除本次临时目录。
- 版本目录已有同 SHA256 输入时幂等返回；同版本不同 SHA256 必须抛出 `CLIENT_ANALYSIS_VERSION_CONFLICT`，不得覆盖目录或 `latest.json`。
- 发布回调失败或 manifest 校验失败时不得创建正式版本目录或修改 `latest.json`。
- 不进入 Task 5：不生成格式化源码、索引、snippet、业务地图或业务文档。

### Task 4: 输入校验、版本目录和原子发布

**Files:**
- Create: `xjskp-sync-multi-next/client-analysis/tools/src/input.mjs`
- Create: `xjskp-sync-multi-next/client-analysis/tools/src/publish.mjs`
- Create: `xjskp-sync-multi-next/client-analysis/tools/test/publish.test.mjs`
- Modify: `xjskp-sync-multi-next/client-analysis/tools/package.json`
- Modify: `docs/specs/2026-07-16-sync-multi-next-client-analysis/acceptance.md`
- Modify: `docs/specs/2026-07-16-sync-multi-next-client-analysis/progress.md`
- Modify: `docs/specs/2026-07-16-sync-multi-next-client-analysis/notes.md`

**Interfaces:**
- `readClientInput({ rootDir }) -> { appVersion, sourcePath, sourceSize, sourceSha256, sourceText }`。
- `ClientAnalysisInputError` has `code` `CLIENT_ANALYSIS_INPUT_INVALID` or `CLIENT_ANALYSIS_INPUT_MISSING`.
- `publishClientVersion({ analysisRoot, input, toolVersion, build }) -> { status, versionDir, manifest, latest }`；`build({ tempDir, input })` 必须写入 `generated/`。
- `ClientAnalysisVersionConflictError.code === "CLIENT_ANALYSIS_VERSION_CONFLICT"`。

- [ ] **Step 1: 前置源目录检查与红态测试**

先复算 144 个源文件 SHA256/Git status，并新增 `publish.test.mjs`。测试用临时 root 写入：

```js
await fs.writeFile(path.join(rootDir, "work", "latest-game-info.json"), JSON.stringify({ data: { appVersion: "1.2.3" } }));
await fs.writeFile(path.join(rootDir, "work", "game-pkg-latest", "tar", "game.js"), "const a=1;");
```

覆盖：(1) 缺少版本或 game.js 抛输入错误；(2) 发布后 `versions/1.2.3/manifest.json` 与 `latest.json` 存在；(3) 相同 input 第二次返回 `status: "existing"`；(4) 同版本不同输入抛版本冲突且 latest 保持；(5) `build` 抛错后 latest/version 均不存在。先运行：

```powershell
& .\bin\node\node.exe --test .\client-analysis\tools\test\publish.test.mjs
```

Expected: `ERR_MODULE_NOT_FOUND`，因为公开模块尚不存在。

- [ ] **Step 2: 实现输入读取**

用 `apply_patch` 创建 `src/input.mjs`，只使用 `readFile` 和 `createHash("sha256")`。`readClientInput` 必须：读取 JSON、要求 `data.appVersion` 为非空 string、读取非空 game.js、返回小写 SHA256 与字节长度；缺文件/字段抛 `ClientAnalysisInputError`，带明确 `code`、`message` 和 `path`；不得吞掉 JSON 错误。

- [ ] **Step 3: 实现原子发布**

用 `apply_patch` 创建 `src/publish.mjs`。先读取已有 `versions/<appVersion>/manifest.json`：SHA256 相同则返回 `{ status: "existing" }`；不同则抛冲突。新发布使用 `versions/.<appVersion>.tmp-<pid>-<random>`，调用 `await build({ tempDir, input })`，验证 `generated/` 存在，写入 `manifest.json`（版本、SHA256、大小、toolVersion、生成时间），再 `rename(tempDir, versionDir)`；最后把 `{ appVersion, sourceSha256, sourceSize, versionDir: "versions/<appVersion>" }` 写入临时 latest 文件并 rename 为 `latest.json`。catch 中仅删除本次 tempDir，不能删除既有目录/latest。

- [ ] **Step 4: 绿态、隔离与源目录复核**

运行：

```powershell
& .\bin\node\node.exe --test .\client-analysis\tools\test\ast-tools.test.mjs .\client-analysis\tools\test\publish.test.mjs
Set-Location .\client-analysis\tools; npm.cmd test; Set-Location ..\..
```

Expected: 全部通过。确认测试临时目录清理；目标下没有 `client-analysis/versions/` 或 `latest.json`（本 Task 不发布真实输入）；根 `package.json` 依赖未变。重复 Step 1 源目录基线检查。

- [ ] **Step 5: 更新验收与提交**

用 `apply_patch` 仅更新三份记录：E 中勾选版本、manifest、失败不更新、冲突拒绝四项并标 Task 4 已验证；“同输入重复哈希稳定”留给真实输出后的 Task 11；progress/notes 记录 API、fixture、原子限制和未运行真实客户端。提交前：

```powershell
git diff --check -- xjskp-sync-multi-next/client-analysis/tools docs/specs/2026-07-16-sync-multi-next-client-analysis docs/superpowers/plans/2026-07-17-sync-multi-next-analysis-release.md
git add xjskp-sync-multi-next/client-analysis/tools docs/specs/2026-07-16-sync-multi-next-client-analysis docs/superpowers/plans/2026-07-17-sync-multi-next-analysis-release.md
git diff --cached --check
git commit -m "feat(analysis): add atomic version publishing"
```

Stop after this Task; do not begin Task 5.

## Plan Self-Review

- 测试先行覆盖输入缺失、失败隔离、幂等和版本冲突。
- 所有写入均在副本临时目录或正式分析目录，源目录和真实游戏输入不被写入。
- 不包含格式化、索引或真实发布，符合 Task 4 边界。
