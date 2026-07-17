# xjskp-sync-multi-next 身份与端口隔离实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `xjskp-sync-multi-next` 的包名、绿色包路径、启动入口和默认控制台端口独立于 `xjskp-sync-multi`。

**Architecture:** 本 Task 只修改副本中的身份常量、包装入口、绿色包默认路径和面向使用者的标识文本。使用 Node 静态测试读取这些文件并断言一致的身份契约，避免启动 HTTP 控制台、读取账号或触发自动化业务。

**Tech Stack:** Node.js `>=22`、node:test、PowerShell 7、现有绿色包脚本。

## Global Constraints

- 只允许写入 `xjskp-sync-multi-next/`、本需求目录中的 `acceptance.md`、`progress.md`、`notes.md`，以及本计划文件。
- `xjskp-sync-multi/` 为只读源；每次执行前后必须以 `xjskp-sync-multi-next/copy-manifest.json` 比较 144 个文件 SHA256 和源目录 Git 状态。
- 副本正式包名、绿色包目录和运行时标识必须为 `xjskp-sync-multi-next`。
- 副本默认端口必须为 `43722`；不得把 `43721` 作为副本启动入口的默认值。
- 保留 `release/` 作为副本内绿色包父目录；默认输出目录改为 `release/xjskp-sync-multi-next`。
- 根目录六个转发 `.cmd` 文件必须保持 CRLF；它们的便携包重定向路径必须指向 `release\\xjskp-sync-multi-next`。
- 不启动 `43721` 或 `43722` 控制台；不读取账号凭据；不执行收益动作。
- 不修改自动化业务行为、客户端包、解析工具、珍珠基线、根包生产依赖或原目录。
- `ANALYSE.md` 中说明旧包历史的文字、测试中的临时目录前缀和客户端包内部字符串不属于副本的运行身份，不为清零搜索结果而改写它们。
- 完成后只提交本 Task，并停止；不得进入 Task 3。

## 文件结构与职责

| 文件 | Task 2 职责 |
| --- | --- |
| `xjskp-sync-multi-next/package.json` | 声明副本 npm 包名。 |
| `xjskp-sync-multi-next/work/system/server.mjs` | 保存副本 HTTP 默认端口。 |
| `xjskp-sync-multi-next/work/system/package-green.mjs` | 生成副本绿色包默认路径和 portable marker。 |
| `xjskp-sync-multi-next/work/package-system.ps1` | 命令行打包的默认输出目录。 |
| `xjskp-sync-multi-next/*.cmd` | 根目录转发入口和可见窗口标题。 |
| `xjskp-sync-multi-next/README.md`、`PORTABLE-RUNTIME.txt` | 面向使用者的副本标识与发布路径。 |
| `xjskp-sync-multi-next/work/system-entrypoint-scripts.test.mjs` | 覆盖根入口和打包脚本的隔离路径。 |
| `xjskp-sync-multi-next/work/system-package-plan.test.mjs` | 覆盖绿色包默认目录与 marker。 |
| `xjskp-sync-multi-next/work/system-identity.test.mjs` | 静态交叉断言包名、端口、标识和入口不回落到原包。 |

---

### Task 2: 副本身份与端口隔离

**Files:**
- Modify: `xjskp-sync-multi-next/package.json`
- Modify: `xjskp-sync-multi-next/work/system/server.mjs`
- Modify: `xjskp-sync-multi-next/work/system/package-green.mjs`
- Modify: `xjskp-sync-multi-next/work/package-system.ps1`
- Modify: `xjskp-sync-multi-next/start-system.cmd`
- Modify: `xjskp-sync-multi-next/stop-system.cmd`
- Modify: `xjskp-sync-multi-next/run-auto-plant.cmd`
- Modify: `xjskp-sync-multi-next/run-auto-plant-once.cmd`
- Modify: `xjskp-sync-multi-next/reset-auto-plant-secrets.cmd`
- Modify: `xjskp-sync-multi-next/重置账号凭据.cmd`
- Modify: `xjskp-sync-multi-next/打包绿色版.cmd`
- Modify: `xjskp-sync-multi-next/README.md`
- Modify: `xjskp-sync-multi-next/PORTABLE-RUNTIME.txt`
- Modify: `xjskp-sync-multi-next/work/system-entrypoint-scripts.test.mjs`
- Modify: `xjskp-sync-multi-next/work/system-package-plan.test.mjs`
- Create: `xjskp-sync-multi-next/work/system-identity.test.mjs`
- Modify: `docs/specs/2026-07-16-sync-multi-next-client-analysis/acceptance.md`
- Modify: `docs/specs/2026-07-16-sync-multi-next-client-analysis/progress.md`
- Modify: `docs/specs/2026-07-16-sync-multi-next-client-analysis/notes.md`

**Interfaces:**
- Consumes: `createSystemServer().listen(preferredPort = DEFAULT_PORT)`、`buildPackagePlan({ rootDir, outputDir, nodeExe })`、Task 1 的 `copy-manifest.json`。
- Produces: 副本身份契约：包名 `xjskp-sync-multi-next`、默认端口 `43722`、默认绿色包目录 `release/xjskp-sync-multi-next`。

- [ ] **Step 1: 执行 Task 2 前源目录基线检查**

运行下列只读 PowerShell，失败即停止，不修改目标：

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
Write-Output 'SOURCE_BASELINE_OK=true'
```

Expected: `SOURCE_BASELINE_OK=true`。

- [ ] **Step 2: 先写会失败的身份静态测试**

用 `apply_patch` 新增 `work/system-identity.test.mjs`，测试必须读取真实副本文件而非复制常量：

```js
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");
const packageName = "xjskp-sync-multi-next";
const releasePathPattern = /release\\xjskp-sync-multi-next/i;

test("isolated package identity and default port do not fall back to sync-multi", async () => {
  const [packageText, serverText, marker, readme] = await Promise.all([
    fs.readFile(path.join(rootDir, "package.json"), "utf8"),
    fs.readFile(path.join(rootDir, "work", "system", "server.mjs"), "utf8"),
    fs.readFile(path.join(rootDir, "PORTABLE-RUNTIME.txt"), "utf8"),
    fs.readFile(path.join(rootDir, "README.md"), "utf8"),
  ]);

  assert.equal(JSON.parse(packageText).name, packageName);
  assert.match(serverText, /const DEFAULT_PORT = 43722;/);
  assert.doesNotMatch(serverText, /const DEFAULT_PORT = 43721;/);
  assert.match(marker, /xjskp-sync-multi-next portable runtime/);
  assert.match(readme, /release\\xjskp-sync-multi-next/);

  for (const file of ["start-system.cmd", "stop-system.cmd", "run-auto-plant.cmd", "run-auto-plant-once.cmd", "reset-auto-plant-secrets.cmd", "重置账号凭据.cmd"]) {
    const content = await fs.readFile(path.join(rootDir, file), "utf8");
    assert.match(content, releasePathPattern, file);
    assert.doesNotMatch(content, /release\\xjskp-sync-multi(?!-next)/i, file);
  }
});
```

在既有两个测试中把旧身份预期同时改为新身份：

```js
assert.match(content, /release\\xjskp-sync-multi-next/i, file);
assert.match(content, /release\\xjskp-sync-multi-next/i);
path.join(rootDir, "release", "xjskp-sync-multi-next");
assert.match(marker, /xjskp-sync-multi-next/);
```

把 `system-package-plan.test.mjs` 中所有“canonical”默认输出目录替换成 `xjskp-sync-multi-next`；其中的自定义输出目录改为 `custom-package`，避免将旧包名作为副本测试身份继续保留。

- [ ] **Step 3: 运行红态测试**

Run:

```powershell
node --test work/system-identity.test.mjs work/system-entrypoint-scripts.test.mjs work/system-package-plan.test.mjs
```

Expected: FAIL，至少出现当前旧包名、`43721`、旧发布路径或旧 marker 的断言失败；不得启动 `server.mjs`。

- [ ] **Step 4: 实施最小身份替换**

使用 `apply_patch`，只做以下确定替换：

```text
package.json:                         "name": "xjskp-sync-multi-next"
work/system/server.mjs:               const DEFAULT_PORT = 43722;
work/system/package-green.mjs:        release/xjskp-sync-multi-next
work/system/package-green.mjs:        xjskp-sync-multi-next portable runtime
work/package-system.ps1:              release\xjskp-sync-multi-next
六个根转发 cmd:                        release\xjskp-sync-multi-next
start-system.cmd title:               xjskp-sync-multi-next automation console
打包绿色版.cmd title:                 package xjskp-sync-multi-next automation console
README.md:                            release\xjskp-sync-multi-next
PORTABLE-RUNTIME.txt:                 xjskp-sync-multi-next portable runtime
```

对于六个 `.cmd` 文件，保持每行现有结构和 CRLF；不要改 `:runLocal`、PowerShell 参数转发、错误码传播或任何自动化命令。不得修改 `ANALYSE.md`、客户端包、运行目录、`work/system-runtime-lock.test.mjs` 的临时路径 fixture。

- [ ] **Step 5: 运行绿色测试和静态项目检查**

Run:

```powershell
node --test work/system-identity.test.mjs work/system-entrypoint-scripts.test.mjs work/system-package-plan.test.mjs
npm run check
```

Expected: 两条命令均以退出码 `0` 完成。第一条不启动控制台；第二条仅做语法检查。

- [ ] **Step 6: 验证副本启动身份与源目录未变**

运行下列只读检查：

```powershell
rg -n -i -P -e 'xjskp-sync-multi(?!-next)' -e '43721' package.json README.md PORTABLE-RUNTIME.txt start-system.cmd stop-system.cmd run-auto-plant.cmd run-auto-plant-once.cmd reset-auto-plant-secrets.cmd 重置账号凭据.cmd work/system/server.mjs work/system/package-green.mjs work/package-system.ps1
if ($LASTEXITCODE -eq 1) { Write-Output 'RUNTIME_IDENTITY_SEARCH_OK=true' } else { exit $LASTEXITCODE }

$content = Get-ChildItem -File -Filter '*.cmd' | ForEach-Object { Get-Content -LiteralPath $_.FullName -Raw -Encoding utf8 }
if ($content | Where-Object { $_ -match '(?<!\r)\n' }) { throw 'CMD files must remain CRLF' }
Write-Output 'CMD_CRLF_OK=true'
```

然后重复 Step 1 的完整 SHA256 与 Git 状态比较。Expected: `RUNTIME_IDENTITY_SEARCH_OK=true`、`CMD_CRLF_OK=true`、`SOURCE_BASELINE_OK=true`。

- [ ] **Step 7: 更新 Frozen 需求记录并提交**

只用 `apply_patch` 更新文档：

```text
acceptance.md: 勾选 C 的五项；将 C 标为“Task 2 已验证”；不改其它未完成项。
progress.md: 追加 2026-07-17 Task 2 条目，写入身份值、红绿测试、npm run check、源目录不变和“未启动控制台”。
notes.md: 追加 Task 2 身份边界：43722 与原包 43721 隔离、release 子目录隔离、ANALYSE 历史文本/fixture 不属于运行标识。
```

提交前执行：

```powershell
git diff --check -- xjskp-sync-multi-next docs/specs/2026-07-16-sync-multi-next-client-analysis
git status --short -- xjskp-sync-multi
git add xjskp-sync-multi-next docs/specs/2026-07-16-sync-multi-next-client-analysis docs/superpowers/plans/2026-07-17-sync-multi-next-identity-isolation.md
git diff --cached --check
git commit -m "chore(identity): isolate sync multi next runtime"
```

Expected: 不暂存 `xjskp-sync-multi/`、不包含 `/bin/`，且提交后停止在 Task 2。

## Plan Self-Review

- 覆盖：Task 2 的包名、默认端口、发布目录、自标识、静态测试、说明、`npm run check`、源目录不变和不启动控制台均有对应步骤。
- 范围：不修改业务逻辑、客户端包、运行数据或原目录；大于 8 个文件的原因是六个独立根入口必须同时改向同一发布目录。
- 测试：先创建/更新断言并运行红态，再做最小替换并运行绿色测试和语法检查。
- 无占位：所有身份值、文件路径、命令和禁止边界均已明确。
