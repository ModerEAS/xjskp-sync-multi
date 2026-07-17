# xjskp-sync-multi-next 客户端解析工具骨架实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在副本内建立独立、可测试的 JavaScript AST 解析、遍历与格式化工具，为后续客户端索引和版本发布提供稳定基础。

**Architecture:** 所有离线依赖和代码放在 `client-analysis/tools`，根运行包不增加任何依赖。核心模块将压缩源码解析为 ESTree、以统一错误对象暴露语法位置、提供只读遍历和确定性格式化；测试使用最小 fixture 验证 parse → walk → generate → reparse 链路，不读取真实账号或运行控制台。

**Tech Stack:** 便携 Node.js `v22.22.2`（约束 `>=22`）、`acorn@8.17.0`、`acorn-walk@8.3.5`、`astring@1.9.0`（均 MIT）、node:test、npm package-lock v3。

## Global Constraints

- 只允许写入 `xjskp-sync-multi-next/client-analysis/tools/`、本需求目录的 `acceptance.md`、`progress.md`、`notes.md`，以及本计划文件。
- `xjskp-sync-multi/` 绝对只读；Task 前后必须使用 `xjskp-sync-multi-next/copy-manifest.json` 比较 144 个源文件 SHA256 和源目录 Git 状态。
- `acorn`、`acorn-walk`、`astring` 只能出现在 `client-analysis/tools/package.json` 与其 `package-lock.json`；副本根 `package.json` 不得新增依赖或脚本。
- 工具最小 Node 约束为 `>=22`，依赖固定为 `acorn@8.17.0`、`acorn-walk@8.3.5`、`astring@1.9.0`。
- 本 Task 只建立离线工具骨架，不读取真实 `game.js`，不创建 `client-analysis/versions/`，不生成业务索引或文档，不实现版本发布。
- 不启动 `43721` 或 `43722` 控制台，不读取账号凭据，不执行自动化或收益动作。
- 不修改原目录、客户端包、自动化业务逻辑、珍珠基线、运行时数据或根包生产依赖。
- `node_modules/` 是本地工具安装产物，必须由现有 `.gitignore` 忽略，不得提交。
- 完成后只提交 Task 3，并停止等待用户复核；不得进入 Task 4。

## 文件结构与职责

| 文件 | 职责 |
| --- | --- |
| `client-analysis/tools/package.json` | 独立包身份、Node 约束、精确依赖和工具测试脚本。 |
| `client-analysis/tools/package-lock.json` | npm v3 锁定依赖解析结果和完整性哈希。 |
| `client-analysis/tools/src/parser.mjs` | `parseJavaScript` 和可定位的语法错误归一化。 |
| `client-analysis/tools/src/walk.mjs` | 对 `acorn-walk.simple` 的最小包装。 |
| `client-analysis/tools/src/format.mjs` | `astring.generate` 的确定性格式化入口。 |
| `client-analysis/tools/test/fixtures/minified-sample.js` | 一行压缩 fixture，含函数、对象和成员调用。 |
| `client-analysis/tools/test/ast-tools.test.mjs` | parse、walk、format/reparse、错误位置、根依赖隔离测试。 |

---

### Task 3: 建立隔离的客户端解析工具骨架

**Files:**
- Create: `xjskp-sync-multi-next/client-analysis/tools/package.json`
- Create: `xjskp-sync-multi-next/client-analysis/tools/package-lock.json`
- Create: `xjskp-sync-multi-next/client-analysis/tools/src/parser.mjs`
- Create: `xjskp-sync-multi-next/client-analysis/tools/src/walk.mjs`
- Create: `xjskp-sync-multi-next/client-analysis/tools/src/format.mjs`
- Create: `xjskp-sync-multi-next/client-analysis/tools/test/fixtures/minified-sample.js`
- Create: `xjskp-sync-multi-next/client-analysis/tools/test/ast-tools.test.mjs`
- Modify: `docs/specs/2026-07-16-sync-multi-next-client-analysis/acceptance.md`
- Modify: `docs/specs/2026-07-16-sync-multi-next-client-analysis/progress.md`
- Modify: `docs/specs/2026-07-16-sync-multi-next-client-analysis/notes.md`

**Interfaces:**
- Produces: `parseJavaScript(source, options?) -> ESTree Program`。
- Produces: `ClientAnalysisSyntaxError`，属性为 `name`、`code`、`message`、`line`、`column`、`pos`、`cause`。
- Produces: `walkJavaScript(ast, visitors)`，委托 `acorn-walk.simple`。
- Produces: `formatJavaScript(ast) -> string`，输出可再次由 `parseJavaScript` 解析的文本。
- Consumed later: Task 4 的输入校验和原子发布只能调用这些公开函数，不得直接引用依赖包。

- [ ] **Step 1: 执行源目录和隔离前置检查**

运行下列只读命令，失败即停止：

```powershell
$target = 'xjskp-sync-multi-next'
$manifest = Get-Content -LiteralPath "$target/copy-manifest.json" -Raw -Encoding utf8 | ConvertFrom-Json
$errors = [System.Collections.Generic.List[string]]::new()
foreach ($row in $manifest.files) {
  $path = Join-Path 'xjskp-sync-multi' ($row.path -replace '/', [IO.Path]::DirectorySeparatorChar)
  if (!(Test-Path -LiteralPath $path -PathType Leaf)) { $errors.Add("missing:$($row.path)"); continue }
  if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() -ne $row.sha256) { $errors.Add("hash:$($row.path)") }
}
$status = @(git status --porcelain=v1 -- xjskp-sync-multi)
if (($status -join "`n") -ne (@($manifest.sourceGitStatus) -join "`n")) { $errors.Add('source-status') }
if ($errors.Count) { $errors; exit 1 }
if (Test-Path -LiteralPath "$target/client-analysis") { throw 'client-analysis must not exist before Task 3' }
Write-Output 'TASK3_PREFLIGHT_OK=true'
```

Expected: `TASK3_PREFLIGHT_OK=true`。

- [ ] **Step 2: 先写会失败的测试与 fixture**

使用 `apply_patch` 新增 fixture：

```js
const gs={usrLand:{plantBatch(ids){return ids.length}}};function run(ids){return gs.usrLand.plantBatch(ids)}run([1,2]);
```

新增 `test/ast-tools.test.mjs`，测试只通过未来公开模块导入：

```js
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseJavaScript, ClientAnalysisSyntaxError } from "../src/parser.mjs";
import { walkJavaScript } from "../src/walk.mjs";
import { formatJavaScript } from "../src/format.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

test("parses minified JavaScript and walks member calls", async () => {
  const source = await fs.readFile(path.join(here, "fixtures", "minified-sample.js"), "utf8");
  const ast = parseJavaScript(source);
  const calls = [];
  walkJavaScript(ast, { CallExpression(node) { calls.push(node.callee.type); } });
  assert.equal(ast.type, "Program");
  assert.deepEqual(calls, ["MemberExpression", "Identifier"]);
});

test("formats parsed JavaScript into text that reparses", async () => {
  const source = await fs.readFile(path.join(here, "fixtures", "minified-sample.js"), "utf8");
  const formatted = formatJavaScript(parseJavaScript(source));
  assert.match(formatted, /plantBatch/);
  assert.equal(parseJavaScript(formatted).type, "Program");
});

test("reports source position when JavaScript syntax is invalid", () => {
  assert.throws(() => parseJavaScript("const = ;"), (error) => (
    error instanceof ClientAnalysisSyntaxError
    && error.code === "CLIENT_ANALYSIS_SYNTAX_ERROR"
    && Number.isInteger(error.line)
    && Number.isInteger(error.column)
    && Number.isInteger(error.pos)
  ));
});
```

在同一测试文件添加根依赖隔离断言：读取 `../../../package.json`，确认 `dependencies`、`devDependencies` 均不存在 `acorn`、`acorn-walk`、`astring`；读取 `../package.json`，确认精确版本和 `engines.node === ">=22"`。

- [ ] **Step 3: 运行红态测试**

Run:

```powershell
& .\bin\node\node.exe --test .\client-analysis\tools\test\ast-tools.test.mjs
```

Expected: FAIL，原因为 `ERR_MODULE_NOT_FOUND` 或不存在的工具目录；不得创建根依赖或启动任何服务。

- [ ] **Step 4: 创建隔离包并生成锁文件**

使用 `apply_patch` 创建 `client-analysis/tools/package.json`：

```json
{
  "name": "xjskp-client-analysis-tools",
  "private": true,
  "version": "1.0.0",
  "type": "module",
  "engines": { "node": ">=22" },
  "scripts": { "test": "node --test test/*.test.mjs" },
  "dependencies": {
    "acorn": "8.17.0",
    "acorn-walk": "8.3.5",
    "astring": "1.9.0"
  }
}
```

在 `client-analysis/tools` 运行：

```powershell
npm.cmd install --package-lock-only --ignore-scripts
npm.cmd ci --ignore-scripts
```

Expected: 生成 `package-lock.json` 和本地被忽略的 `node_modules/`；锁文件版本为 lockfileVersion 3，且仅锁定三个直接依赖及其必要传递依赖。

- [ ] **Step 5: 实现最小解析、遍历与格式化模块**

使用 `apply_patch` 创建以下模块：

```js
// src/parser.mjs
import { parse } from "acorn";

export class ClientAnalysisSyntaxError extends Error {
  constructor(cause) {
    super(`JavaScript syntax error at ${cause.loc.line}:${cause.loc.column}: ${cause.message}`, { cause });
    this.name = "ClientAnalysisSyntaxError";
    this.code = "CLIENT_ANALYSIS_SYNTAX_ERROR";
    this.line = cause.loc.line;
    this.column = cause.loc.column;
    this.pos = cause.pos;
  }
}

export function parseJavaScript(source, options = {}) {
  try {
    return parse(source, { ecmaVersion: "latest", sourceType: "script", locations: true, ...options });
  } catch (error) {
    if (error?.loc && Number.isInteger(error.pos)) throw new ClientAnalysisSyntaxError(error);
    throw error;
  }
}
```

```js
// src/walk.mjs
import { simple } from "acorn-walk";

export function walkJavaScript(ast, visitors) {
  simple(ast, visitors);
}
```

```js
// src/format.mjs
import { generate } from "astring";

export function formatJavaScript(ast) {
  return generate(ast);
}
```

不得加入 CLI、真实游戏输入、版本目录、索引提取、网络请求或运行包 import。

- [ ] **Step 6: 运行绿色测试和隔离检查**

Run:

```powershell
& .\bin\node\node.exe --test .\client-analysis\tools\test\ast-tools.test.mjs
Set-Location .\client-analysis\tools
npm.cmd test
Set-Location ..\..
rg -n -i -F -e '"acorn"' -e '"acorn-walk"' -e '"astring"' package.json
if ($LASTEXITCODE -eq 1) { Write-Output 'ROOT_DEPENDENCY_ISOLATION_OK=true' } else { exit $LASTEXITCODE }
git check-ignore -q -- xjskp-sync-multi-next/client-analysis/tools/node_modules/acorn/package.json
if ($LASTEXITCODE -ne 0) { throw 'Tool node_modules must be ignored' }
Write-Output 'TOOLS_NODE_MODULES_IGNORED=true'
```

Expected: 两次工具测试均通过；根包无解析依赖；工具 `node_modules/` 被忽略。

- [ ] **Step 7: 复核源目录、更新文档并提交**

重复 Step 1 的完整源目录 SHA256/Git 状态检查。然后只使用 `apply_patch`：

```text
acceptance.md: 勾选 D 的四项并标为“Task 3 已验证”；不改 E 至 I 的未完成项。
progress.md: 追加 2026-07-17 Task 3 条目，记录精确依赖、红绿测试、锁文件、根依赖隔离、源目录不变和未启动控制台。
notes.md: 追加工具边界、MIT 依赖版本、node_modules 不提交、Task 4 才能读取真实 game.js 的说明。
```

提交前运行：

```powershell
git diff --check -- xjskp-sync-multi-next/client-analysis docs/specs/2026-07-16-sync-multi-next-client-analysis docs/superpowers/plans/2026-07-17-sync-multi-next-client-analysis-tools.md
git status --short -- xjskp-sync-multi
git add xjskp-sync-multi-next/client-analysis docs/specs/2026-07-16-sync-multi-next-client-analysis docs/superpowers/plans/2026-07-17-sync-multi-next-client-analysis-tools.md
git diff --cached --check
git commit -m "feat(analysis): add isolated AST tools skeleton"
```

Expected: `node_modules/` 不被暂存；提交后停止在 Task 3，等待用户复核。

## Plan Self-Review

- 覆盖：独立依赖和锁文件、Node 约束、最小解析/遍历/格式化、压缩 fixture、重解析、错误位置、根依赖隔离、源目录不变和文档验收均有明确步骤。
- 范围：不进入真实 `game.js`、版本发布、机器索引、业务地图或文档；这些均保留给 Task 4 以后。
- 测试：先创建未来接口的 fixture 测试并验证红态，再安装隔离依赖、实现最小模块、运行工具与隔离绿色检查。
- 无占位：公开函数、错误字段、精确版本、文件路径、命令和预期均已固定。
