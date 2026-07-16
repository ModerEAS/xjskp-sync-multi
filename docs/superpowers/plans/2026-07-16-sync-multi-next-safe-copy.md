# Task 1 Safe Copy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create `xjskp-sync-multi-next` from the current filesystem state of `xjskp-sync-multi`, exclude all runtime and secret material, and prove the source directory was not changed.

**Architecture:** A PowerShell 7 preflight builds a deterministic allow-list from the source filesystem, hashes every included file, and copies into a sibling staging directory. The staging tree receives a source manifest and a target-local `.gitignore`, is fully hash-verified, and is then renamed to the final target; no source file is written and no partial target is published.

**Tech Stack:** PowerShell 7.6+, Git 2.52+, SHA256 via `Get-FileHash`, JSON via `ConvertTo-Json`, existing Windows filesystem APIs.

## Global Constraints

- Source directory: `xjskp-sync-multi`; it is read-only for this task.
- Target directory: `xjskp-sync-multi-next`.
- Staging directory: `xjskp-sync-multi-next.__copying__`.
- Copy the current filesystem state, including current uncommitted program and test changes.
- Include program files, tests, client packages, static configuration, documentation, scripts, and `bin`.
- Exclude `runtime/`, `outputs/`, `work/game-secrets.json`, `.env*`, `*.log`, `*.tmp`, `*.lock`, `*.pem`, `*.key`, `*.pfx`, and `*.p12`.
- Do not exclude `reset-auto-plant-secrets.cmd`, `work/system/credentials.mjs`, credential tests, or client package files merely because their names contain security-related words.
- Do not modify package name, port `43721`, release directory, or business behavior; those belong to Task 2.
- Do not start either console, load an account, or execute a gain-producing action.
- Do not copy `runtime/accounts` or `runtime/settings`.
- Current frozen source expectation: 144 included files totaling 158,530,404 bytes. If this changes before execution, stop and record the drift instead of silently copying a different baseline.
- `bin/node/node.exe` must exist locally in the target and be hash-verified, but the target-local `.gitignore` keeps `/bin/` out of Git.
- Every filesystem move must stay directly under `E:\00__company_code\Codex\xjskp`; do not delete a failed staging directory automatically.

---

### Task 1: Establish the source baseline and create the safe copy

**Files:**

- Create mechanically: `xjskp-sync-multi-next/**` from the approved source allow-list.
- Create: `xjskp-sync-multi-next/copy-manifest.json`.
- Create: `xjskp-sync-multi-next/.gitignore`.
- Modify: `docs/specs/2026-07-16-sync-multi-next-client-analysis/acceptance.md` under sections A and B.
- Modify: `docs/specs/2026-07-16-sync-multi-next-client-analysis/progress.md` by appending the Task 1 result.
- Modify if needed: `docs/specs/2026-07-16-sync-multi-next-client-analysis/notes.md` only for observed drift or residual risk.

**Interfaces:**

- Consumes: filesystem tree `xjskp-sync-multi`, `git rev-parse HEAD`, and `git status --short -- xjskp-sync-multi`.
- Produces: `copy-manifest.json` with schema version 1 and fields `createdAtUtc`, `sourceRoot`, `targetRoot`, `gitHead`, `sourceGitStatus`, `exclusions`, `targetMetadataFiles`, and `files`.
- Produces: each `files[]` row as `{ "path": string, "size": integer, "sha256": lowercase-hex-string }`, sorted by forward-slash relative path.
- Produces: a final target containing exactly the manifest source files plus `.gitignore` and `copy-manifest.json`.

- [ ] **Step 1: Run the acceptance check before copying and confirm the red state**

Run from `E:\00__company_code\Codex\xjskp`:

```powershell
$target = Join-Path (Resolve-Path '.').Path 'xjskp-sync-multi-next'
$manifestPath = Join-Path $target 'copy-manifest.json'
if (-not (Test-Path -LiteralPath $target)) {
  throw 'RED: xjskp-sync-multi-next does not exist yet'
}
if (-not (Test-Path -LiteralPath $manifestPath)) {
  throw 'RED: copy-manifest.json does not exist yet'
}
```

Expected: command fails with `RED: xjskp-sync-multi-next does not exist yet` and does not create a file.

- [ ] **Step 2: Run the non-mutating preflight and confirm the frozen source shape**

```powershell
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repoRoot = (Resolve-Path '.').Path
$sourceRoot = (Resolve-Path (Join-Path $repoRoot 'xjskp-sync-multi')).Path
$targetRoot = Join-Path $repoRoot 'xjskp-sync-multi-next'
$stagingRoot = Join-Path $repoRoot 'xjskp-sync-multi-next.__copying__'

if ([IO.Path]::GetDirectoryName($targetRoot) -ne $repoRoot) { throw 'Target escaped repository root' }
if ([IO.Path]::GetDirectoryName($stagingRoot) -ne $repoRoot) { throw 'Staging path escaped repository root' }
if (Test-Path -LiteralPath $targetRoot) { throw 'Target already exists' }
if (Test-Path -LiteralPath $stagingRoot) { throw 'Staging directory already exists; inspect it manually' }

$reparsePoints = @(Get-ChildItem -LiteralPath $sourceRoot -Recurse -Force -Attributes ReparsePoint -ErrorAction Stop)
if ($reparsePoints.Count -ne 0) { throw "Source contains $($reparsePoints.Count) reparse points" }

function Get-RelativePath([string]$root, [string]$path) {
  return ([IO.Path]::GetRelativePath($root, $path) -replace '\\', '/')
}

function Get-ExclusionReason([string]$relativePath, [IO.FileInfo]$file) {
  if ($relativePath -match '^(runtime|outputs)(/|$)') { return 'runtime-or-outputs' }
  if ($relativePath -eq 'work/game-secrets.json') { return 'game-secrets' }
  if ($file.Name -match '^\.env($|\.)') { return 'environment-file' }
  if ($file.Name -match '^\.tmp-') { return 'temporary-file' }
  if ($file.Extension.ToLowerInvariant() -in @('.log', '.tmp', '.lock', '.pem', '.key', '.pfx', '.p12')) {
    return 'sensitive-or-runtime-extension'
  }
  return $null
}

$included = @(
  Get-ChildItem -LiteralPath $sourceRoot -Recurse -Force -File -ErrorAction Stop |
    ForEach-Object {
      $relativePath = Get-RelativePath $sourceRoot $_.FullName
      if (-not (Get-ExclusionReason $relativePath $_)) {
        [pscustomobject]@{ Path = $relativePath; Size = [int64]$_.Length }
      }
    } |
    Sort-Object Path
)
$totalBytes = [int64](($included | Measure-Object -Property Size -Sum).Sum)
if ($included.Count -ne 144) { throw "Frozen file count changed: $($included.Count)" }
if ($totalBytes -ne 158530404) { throw "Frozen byte count changed: $totalBytes" }
Write-Output "PREFLIGHT_FILE_COUNT=$($included.Count)"
Write-Output "PREFLIGHT_BYTES=$totalBytes"
Write-Output ("SOURCE_SECRET_PRESENT=" + (Test-Path -LiteralPath (Join-Path $sourceRoot 'work/game-secrets.json')))
Write-Output 'PREFLIGHT_OK=true'
```

Expected:

```text
PREFLIGHT_FILE_COUNT=144
PREFLIGHT_BYTES=158530404
SOURCE_SECRET_PRESENT=True
PREFLIGHT_OK=true
```

`SOURCE_SECRET_PRESENT` may be `False` if the ignored secret was removed after planning; either value is acceptable because the file is never included. The frozen file count and byte count apply only to the approved allow-list.

- [ ] **Step 3: Copy into the sibling staging directory, generate metadata, verify, and publish atomically**

Run the complete script below once from the repository root. It intentionally leaves a failed staging directory in place for inspection and never deletes recursively.

```powershell
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repoRoot = (Resolve-Path '.').Path
$sourceRoot = (Resolve-Path (Join-Path $repoRoot 'xjskp-sync-multi')).Path
$targetRoot = Join-Path $repoRoot 'xjskp-sync-multi-next'
$stagingRoot = Join-Path $repoRoot 'xjskp-sync-multi-next.__copying__'

if ([IO.Path]::GetDirectoryName($targetRoot) -ne $repoRoot) { throw 'Target escaped repository root' }
if ([IO.Path]::GetDirectoryName($stagingRoot) -ne $repoRoot) { throw 'Staging path escaped repository root' }
if (Test-Path -LiteralPath $targetRoot) { throw 'Target already exists' }
if (Test-Path -LiteralPath $stagingRoot) { throw 'Staging directory already exists; inspect it manually' }

$reparsePoints = @(Get-ChildItem -LiteralPath $sourceRoot -Recurse -Force -Attributes ReparsePoint -ErrorAction Stop)
if ($reparsePoints.Count -ne 0) { throw "Source contains $($reparsePoints.Count) reparse points" }

function Get-RelativePath([string]$root, [string]$path) {
  return ([IO.Path]::GetRelativePath($root, $path) -replace '\\', '/')
}

function Get-ExclusionReason([string]$relativePath, [IO.FileInfo]$file) {
  if ($relativePath -match '^(runtime|outputs)(/|$)') { return 'runtime-or-outputs' }
  if ($relativePath -eq 'work/game-secrets.json') { return 'game-secrets' }
  if ($file.Name -match '^\.env($|\.)') { return 'environment-file' }
  if ($file.Name -match '^\.tmp-') { return 'temporary-file' }
  if ($file.Extension.ToLowerInvariant() -in @('.log', '.tmp', '.lock', '.pem', '.key', '.pfx', '.p12')) {
    return 'sensitive-or-runtime-extension'
  }
  return $null
}

$sourceFiles = @(
  Get-ChildItem -LiteralPath $sourceRoot -Recurse -Force -File -ErrorAction Stop |
    ForEach-Object {
      $relativePath = Get-RelativePath $sourceRoot $_.FullName
      if (-not (Get-ExclusionReason $relativePath $_)) {
        $hash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        [pscustomobject]@{
          path = $relativePath
          size = [int64]$_.Length
          sha256 = $hash
          sourcePath = $_.FullName
        }
      }
    } |
    Sort-Object path
)

$totalBytes = [int64](($sourceFiles | Measure-Object -Property size -Sum).Sum)
if ($sourceFiles.Count -ne 144) { throw "Frozen file count changed: $($sourceFiles.Count)" }
if ($totalBytes -ne 158530404) { throw "Frozen byte count changed: $totalBytes" }

$gitHead = (& git rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0) { throw 'git rev-parse HEAD failed' }
$sourceGitStatus = @(& git status --short -- xjskp-sync-multi)
if ($LASTEXITCODE -ne 0) { throw 'git status failed' }

[IO.Directory]::CreateDirectory($stagingRoot) | Out-Null
foreach ($entry in $sourceFiles) {
  $destination = Join-Path $stagingRoot ($entry.path -replace '/', [IO.Path]::DirectorySeparatorChar)
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination)) | Out-Null
  [IO.File]::Copy($entry.sourcePath, $destination, $false)
}

$targetGitIgnore = @'
/bin/
/runtime/
/outputs/
/work/game-secrets.json
*.log
*.tmp
*.lock
*.pem
*.key
*.pfx
*.p12
'@
$utf8NoBom = [Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText((Join-Path $stagingRoot '.gitignore'), $targetGitIgnore.TrimStart() + "`n", $utf8NoBom)
$gitIgnoreHash = (Get-FileHash -LiteralPath (Join-Path $stagingRoot '.gitignore') -Algorithm SHA256).Hash.ToLowerInvariant()

$manifest = [ordered]@{
  schemaVersion = 1
  createdAtUtc = [DateTime]::UtcNow.ToString('o')
  sourceRoot = 'xjskp-sync-multi'
  targetRoot = 'xjskp-sync-multi-next'
  gitHead = $gitHead
  sourceGitStatus = $sourceGitStatus
  exclusions = @(
    'runtime/**',
    'outputs/**',
    'work/game-secrets.json',
    '.env*',
    '*.log',
    '*.tmp',
    '*.lock',
    '*.pem',
    '*.key',
    '*.pfx',
    '*.p12'
  )
  targetMetadataFiles = @(
    [ordered]@{ path = '.gitignore'; sha256 = $gitIgnoreHash },
    [ordered]@{ path = 'copy-manifest.json'; sha256 = $null }
  )
  files = @($sourceFiles | ForEach-Object {
    [ordered]@{ path = $_.path; size = $_.size; sha256 = $_.sha256 }
  })
}
$manifestJson = $manifest | ConvertTo-Json -Depth 8
[IO.File]::WriteAllText((Join-Path $stagingRoot 'copy-manifest.json'), $manifestJson + "`n", $utf8NoBom)

foreach ($entry in $manifest.files) {
  $copiedPath = Join-Path $stagingRoot ($entry.path -replace '/', [IO.Path]::DirectorySeparatorChar)
  if (-not (Test-Path -LiteralPath $copiedPath -PathType Leaf)) { throw "Missing copied file: $($entry.path)" }
  $copiedHash = (Get-FileHash -LiteralPath $copiedPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($copiedHash -ne $entry.sha256) { throw "Staging hash mismatch: $($entry.path)" }
  $currentSourcePath = Join-Path $sourceRoot ($entry.path -replace '/', [IO.Path]::DirectorySeparatorChar)
  $currentSourceHash = (Get-FileHash -LiteralPath $currentSourcePath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($currentSourceHash -ne $entry.sha256) { throw "Source changed during copy: $($entry.path)" }
}
$stagingFileCount = @(Get-ChildItem -LiteralPath $stagingRoot -Recurse -Force -File).Count
if ($stagingFileCount -ne ($manifest.files.Count + 2)) {
  throw "Unexpected staging file count: $stagingFileCount"
}

$currentIncludedPaths = @(
  Get-ChildItem -LiteralPath $sourceRoot -Recurse -Force -File -ErrorAction Stop |
    ForEach-Object {
      $relativePath = Get-RelativePath $sourceRoot $_.FullName
      if (-not (Get-ExclusionReason $relativePath $_)) { $relativePath }
    } |
    Sort-Object
)
$sourcePathDiff = @(Compare-Object @($manifest.files.path) $currentIncludedPaths)
if ($sourcePathDiff.Count -ne 0) { throw "Source path set changed during copy: $($sourcePathDiff | Out-String)" }
$currentSourceStatus = @(& git status --short -- xjskp-sync-multi)
$sourceStatusDiff = @(Compare-Object $sourceGitStatus $currentSourceStatus)
if ($sourceStatusDiff.Count -ne 0) { throw "Source git status changed during copy: $($sourceStatusDiff | Out-String)" }

Move-Item -LiteralPath $stagingRoot -Destination $targetRoot
Write-Output "COPIED_FILE_COUNT=$($manifest.files.Count)"
Write-Output "COPIED_BYTES=$totalBytes"
Write-Output "SOURCE_GIT_HEAD=$gitHead"
Write-Output 'COPY_PUBLISHED=true'
```

Expected: exit code 0, `COPIED_FILE_COUNT=144`, `COPIED_BYTES=158530404`, and `COPY_PUBLISHED=true`.

- [ ] **Step 4: Run the green verification against both source and target**

```powershell
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repoRoot = (Resolve-Path '.').Path
$sourceRoot = (Resolve-Path (Join-Path $repoRoot 'xjskp-sync-multi')).Path
$targetRoot = (Resolve-Path (Join-Path $repoRoot 'xjskp-sync-multi-next')).Path
$manifestPath = Join-Path $targetRoot 'copy-manifest.json'
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding utf8 | ConvertFrom-Json

if ($manifest.schemaVersion -ne 1) { throw 'Unexpected manifest schema' }
if ($manifest.sourceRoot -ne 'xjskp-sync-multi') { throw 'Unexpected sourceRoot' }
if ($manifest.targetRoot -ne 'xjskp-sync-multi-next') { throw 'Unexpected targetRoot' }
if ($manifest.files.Count -ne 144) { throw "Unexpected manifest file count: $($manifest.files.Count)" }

$expectedPaths = @($manifest.files.path) + @('.gitignore', 'copy-manifest.json')
$actualPaths = @(
  Get-ChildItem -LiteralPath $targetRoot -Recurse -Force -File |
    ForEach-Object { [IO.Path]::GetRelativePath($targetRoot, $_.FullName) -replace '\\', '/' } |
    Sort-Object
)
$pathDiff = @(Compare-Object ($expectedPaths | Sort-Object) $actualPaths)
if ($pathDiff.Count -ne 0) { throw "Target path set differs from manifest: $($pathDiff | Out-String)" }

foreach ($entry in $manifest.files) {
  $relativeNative = $entry.path -replace '/', [IO.Path]::DirectorySeparatorChar
  $sourcePath = Join-Path $sourceRoot $relativeNative
  $targetPath = Join-Path $targetRoot $relativeNative
  $sourceHash = (Get-FileHash -LiteralPath $sourcePath -Algorithm SHA256).Hash.ToLowerInvariant()
  $targetHash = (Get-FileHash -LiteralPath $targetPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($sourceHash -ne $entry.sha256) { throw "Source changed after baseline: $($entry.path)" }
  if ($targetHash -ne $entry.sha256) { throw "Target hash mismatch: $($entry.path)" }
}

foreach ($forbidden in @('runtime', 'outputs', 'work/game-secrets.json')) {
  if (Test-Path -LiteralPath (Join-Path $targetRoot $forbidden)) { throw "Forbidden target path exists: $forbidden" }
}
$forbiddenFiles = @(
  Get-ChildItem -LiteralPath $targetRoot -Recurse -Force -File |
    Where-Object {
      $_.Name -match '^\.env($|\.)|^\.tmp-' -or
      $_.Extension.ToLowerInvariant() -in @('.log', '.tmp', '.lock', '.pem', '.key', '.pfx', '.p12')
    }
)
if ($forbiddenFiles.Count -ne 0) { throw "Forbidden files copied: $($forbiddenFiles.FullName -join ', ')" }

$currentSourceStatus = @(& git status --short -- xjskp-sync-multi)
$statusDiff = @(Compare-Object @($manifest.sourceGitStatus) $currentSourceStatus)
if ($statusDiff.Count -ne 0) { throw "Source git status changed: $($statusDiff | Out-String)" }

$sourcePackageHash = (Get-FileHash -LiteralPath (Join-Path $sourceRoot 'package.json') -Algorithm SHA256).Hash
$targetPackageHash = (Get-FileHash -LiteralPath (Join-Path $targetRoot 'package.json') -Algorithm SHA256).Hash
if ($sourcePackageHash -ne $targetPackageHash) { throw 'Task 1 changed target package.json' }
$targetPackage = Get-Content -LiteralPath (Join-Path $targetRoot 'package.json') -Raw -Encoding utf8 | ConvertFrom-Json
if ($targetPackage.name -ne 'xjskp-sync-multi') { throw 'Task 1 entered package identity work early' }
if (-not (Test-Path -LiteralPath (Join-Path $targetRoot 'bin/node/node.exe'))) { throw 'Bundled Node was not copied' }

Write-Output "VERIFIED_SOURCE_FILES=$($manifest.files.Count)"
Write-Output 'SOURCE_UNCHANGED=true'
Write-Output 'EXCLUSIONS_VERIFIED=true'
Write-Output 'TASK1_SCOPE_VERIFIED=true'
```

Expected:

```text
VERIFIED_SOURCE_FILES=144
SOURCE_UNCHANGED=true
EXCLUSIONS_VERIFIED=true
TASK1_SCOPE_VERIFIED=true
```

- [ ] **Step 5: Update Task 1 progress and acceptance records with `apply_patch`**

In `acceptance.md`, mark only the Task 1 evidence as verified:

```diff
### A. 源目录不变

- [ ] 复制前生成 `xjskp-sync-multi` 文件路径、大小和 SHA256 基线。
- [ ] 每个 Task 后重新计算源目录哈希。
+ [x] 复制前生成 `xjskp-sync-multi` 文件路径、大小和 SHA256 基线。
+ [x] Task 1 完成后重新计算源目录哈希。
  - [ ] 任务结束时源目录相对基线无新增文件、删除文件或内容变化。
- [ ] Git 状态比较未出现由本需求造成的源目录新差异。
+ [x] Task 1 的 Git 状态比较未出现由本需求造成的源目录新差异。

-状态：未验证。
+状态：Task 1 已验证；后续 Task 仍需继续复核。

### B. 副本范围

- [ ] `xjskp-sync-multi-next` 存在。
- [ ] 程序、测试、客户端包和 `bin` 已复制。
- [ ] `runtime` 不存在。
- [ ] `outputs` 不存在。
- [ ] 未复制账号、设置、日志、状态临时文件和运行锁。
- [ ] `copy-manifest.json` 能验证包含文件的 SHA256。
+ [x] `xjskp-sync-multi-next` 存在。
+ [x] 程序、测试、客户端包和 `bin` 已复制。
+ [x] `runtime` 不存在。
+ [x] `outputs` 不存在。
+ [x] 未复制账号、设置、日志、状态临时文件和运行锁。
+ [x] `copy-manifest.json` 能验证包含文件的 SHA256。

-状态：未验证。
+状态：Task 1 已验证。
```

Append this exact section to `progress.md`:

```markdown
## 2026-07-16：Task 1 安全副本

当前 Task：Task 1，建立源目录基线并创建安全副本。

已完成：

- 从当前 `xjskp-sync-multi` 文件系统状态复制 144 个允许文件，共 158,530,404 字节。
- 创建 `xjskp-sync-multi-next`。
- 创建 `copy-manifest.json` 和目标本地 `.gitignore`。
- 排除 `runtime`、`outputs`、`work/game-secrets.json`、日志、临时文件、锁和私钥类文件。
- 对每个复制文件执行源、manifest、目标三方 SHA256 校验。
- 重新比较源目录 Git 状态，未发现本 Task 引入的新差异。
- 保持目标 `package.json` 与源一致，未提前进入 Task 2。

已运行命令：

- Task 1 红态验收检查。
- PowerShell 只读预检。
- PowerShell 分阶段复制、manifest 生成和原子发布。
- PowerShell 源/目标逐文件 SHA256 验证。

测试结果：

- 复制前验收：按预期失败，目标不存在。
- 复制后验收：通过。
- 源目录不变检查：通过。
- 排除项检查：通过。
- 业务测试：未运行，本 Task 不修改业务代码。

当前结论：

- Task 1 完成。
- 下一步等待用户复核，不进入 Task 2。
```

Append this exact implementation note to `notes.md`:

```markdown
## Task 1 实施说明

- `bin/node/node.exe` 已复制并参与 SHA256 验证，但由副本本地 `.gitignore` 保持不提交，延续原包对便携 Node 的本地运行策略。
- `reset-auto-plant-secrets.cmd`、凭据管理源码和测试属于程序文件，已复制；真实 `work/game-secrets.json` 未复制。
- `copy-manifest.json` 保存的是 Task 1 建立时的源基线，后续每个 Task 必须继续与该清单比较。
```

- [ ] **Step 6: Re-run the full Task 1 verification after documentation changes**

Run Step 4 again without modification.

Expected: all four verification lines remain `true`; documentation changes at the repository root do not affect the scoped source snapshot.

Then run:

```powershell
git diff --check -- docs/specs/2026-07-16-sync-multi-next-client-analysis docs/superpowers/plans/2026-07-16-sync-multi-next-safe-copy.md
rg -n '^Status: Frozen$' docs/specs/2026-07-16-sync-multi-next-client-analysis
git status --short -- xjskp-sync-multi
```

Expected: `git diff --check` exits 0; all five requirement files remain Frozen; the source status is identical to `copy-manifest.json.sourceGitStatus`.

- [ ] **Step 7: Stage only Task 1 deliverables and commit**

The target-local `.gitignore` intentionally keeps `bin/` out of Git while leaving it available locally.

```powershell
git add -- xjskp-sync-multi-next docs/specs/2026-07-16-sync-multi-next-client-analysis
git diff --cached --name-status
git commit -m "chore(copy): create isolated sync multi next baseline"
```

Expected: commit succeeds; no path under `xjskp-sync-multi/` is staged or committed; `xjskp-sync-multi-next/bin/node/node.exe` still exists locally.

- [ ] **Step 8: Stop at the Task 1 review gate**

Run:

```powershell
git show --stat --oneline HEAD
git diff-tree --no-commit-id --name-only -r HEAD -- xjskp-sync-multi
Test-Path -LiteralPath 'xjskp-sync-multi-next/bin/node/node.exe'
Test-Path -LiteralPath 'xjskp-sync-multi-next/runtime'
Test-Path -LiteralPath 'xjskp-sync-multi-next/outputs'
Test-Path -LiteralPath 'xjskp-sync-multi-next/work/game-secrets.json'
```

Expected: the source-path query prints nothing; bundled Node returns `True`; all three forbidden target paths return `False`. Report the Task 1 result and do not edit package identity, port, release paths, parser dependencies, or client documentation.
