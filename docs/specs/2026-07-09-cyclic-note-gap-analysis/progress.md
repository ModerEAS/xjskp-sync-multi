# 花笺集芳旧文档处理与实现差异分析进度

Status: Draft
Date: 2026-07-09

## 2026-07-09

当前 Task：Draft 需求整理与只读侦察。

已修改文件：

- `docs/specs/2026-07-09-cyclic-note-gap-analysis/spec.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/tasks.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/acceptance.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/progress.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/notes.md`

已运行命令：

- `Get-Content -Raw -Encoding utf8 AGENTS.md`
- `rg --files docs`
- `rg -n "spec|specs|Draft|文档|旧文档|归档|archive|花笺|集芳|花笺集芳" docs AGENTS.md`
- `git status --short`
- `Get-Date -Format yyyy-MM-dd`
- `Get-Content -Raw -Encoding utf8 docs/superpowers/specs/2026-07-08-cyclic-note-design.md`
- `Get-Content -Raw -Encoding utf8 docs/superpowers/plans/2026-07-08-cyclic-note-automation.md`
- `rg -n "cyclicNote|actCyclicNote|花笺|集芳|CyclicNote|cyclic-note" xjskp-sync-multi xjskp-auto-system`
- `Get-Content -Raw -Encoding utf8 xjskp-sync-multi/AGENTS.md`
- `Get-Content -Raw -Encoding utf8 xjskp-sync-multi/work/cyclic-note-state.mjs`
- `Get-Content -Raw -Encoding utf8 xjskp-sync-multi/work/cyclic-note-state.test.mjs`
- `Select-String` 读取 `garden-state.mjs`、`inspect-garden-dryrun.mjs`、`system/public/app.js`、`system/public/styles.css`、相关测试中的花笺片段

测试结果：

- 未运行自动测试。
- 未启动控制台。
- 未执行收益动作。

当前结论：

- 本次只做只读侦察和文档新增。
- 旧文档存在于 `docs/superpowers/...`，未移动、未删除、未改写。
- 当前实现已经覆盖大部分上一版花笺设计，但前端显示条件和队列规则文案存在疑似差异。

下一步：

- 用户已在后续回复中确认 `notes.md` 中的问题。
- 下一步由用户决定是否将 Draft 调整为 Frozen，或直接要求执行 Task 4/Task 6。

## 2026-07-09 用户确认更新

当前 Task：记录 Draft 确认结论。

已修改文件：

- `docs/specs/2026-07-09-cyclic-note-gap-analysis/spec.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/tasks.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/acceptance.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/progress.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/notes.md`

已运行命令：

- `Get-Content -Raw -Encoding utf8 docs/specs/2026-07-09-cyclic-note-gap-analysis/spec.md`
- `Get-Content -Raw -Encoding utf8 docs/specs/2026-07-09-cyclic-note-gap-analysis/notes.md`

测试结果：

- 未运行自动测试。
- 未启动控制台。
- 未修改业务代码。

当前结论：

- 旧文档先保持原位，只由本需求文档引用。
- 花笺卡片在 `exists === true` 但 `active !== true` 时必须隐藏。
- 后续修复限定在 `xjskp-sync-multi`。
- 允许下一阶段先运行目标测试，不启动控制台。
- 如果目标测试失败，只修复与花笺差异直接相关的问题；其他失败先记录为现有工作区风险。

下一步：

- 下一步由用户决定是否将本 Draft 调整为 Frozen，或直接要求执行 Task 4/Task 6。

## 2026-07-10 最新包更新尝试与只读复核

当前 Task：按用户要求先尝试更新最新游戏代码，再对比需求和实现现状。

已修改文件：

- `docs/specs/2026-07-09-cyclic-note-gap-analysis/progress.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/notes.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/tasks.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/acceptance.md`

已运行命令：

- `Get-Content -Raw -Encoding utf8 xjskp-sync-multi/AGENTS.md`
- `Get-Content -Raw -Encoding utf8 docs/specs/2026-07-09-cyclic-note-gap-analysis/{spec,tasks,acceptance,progress,notes}.md`
- `Get-Content -Raw -Encoding utf8 xjskp-sync-multi/work/sync-latest-static-config.ps1`
- `Get-Content -Raw -Encoding utf8 xjskp-sync-multi/work/sync-latest-static-config.mjs`
- `Get-Content -Raw -Encoding utf8 xjskp-sync-multi/work/static-config-path.mjs`
- `npm run sync-config`
- `node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs`
- `node --test work/cyclic-note-state.test.mjs work/garden-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs`
- Node 只读脚本读取 `work/game-pkg-latest/tar/game.js`、`work/latest-game-info.json` 和 `work/g-data.6cfce.text`

测试结果：

- `npm run sync-config` 未完成：`xjskp-sync-multi/work/game-secrets.json` 缺失，脚本未生成 `outputs/latest-static-config-sync.json`。
- 花笺专用目标测试通过：`node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs`，36/36 pass。
- 扩展目标测试失败：`node --test work/cyclic-note-state.test.mjs work/garden-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs`，197 tests，191 pass，6 fail。
- 6 个失败落在 session-expired 时间格式、免费水、珍珠相关用例；本轮未修复，按用户确认记录为现有工作区风险。
- 未启动控制台。
- 未执行收益动作。
- 未修改业务代码。

当前结论：

- 本次没有成功实时更新最新游戏代码，阻塞原因是 `xjskp-sync-multi` 缺少加密凭据文件。
- 现有工作区可用包显示 `latestGameInfoAppVersion=370.0.8`、`Manifest.xml appVersion=370.0.8`，`game.js sha256=a4f963cb30af51976abd7caef09ec3d4a97046a2bff5100f4be376cf2915f322`。
- 现有静态配置路径为 `work/g-data.6cfce.text`，`c_actCyclicNote` 解码出 36 条任务配置，积分道具 `1107` 名称为“集芳笺”。
- 最新包代码证据显示客户端使用活动类型 `4002`，并以 `getPhase(0) === 2` 作为花笺进行中判断。
- 当前自动化只暴露 `gs.actCyclicNote.enter` 和 `gs.actCyclicNote.recvTaskRwd`；最新包协议中还存在 `directRecvTaskRwd`、`unlockTaskSlot`、`reRandomTask`、`resetGiftCd` 等接口，仍应保持禁止调用。

下一步：

- 需要用户确认是否允许为 `xjskp-sync-multi` 配置或复制 `game-secrets.json` 后再次执行实时同步。
- 若不先处理凭据，则下一阶段只能基于当前 `370.0.8` 工作区产物实施花笺差异修复。

## 2026-07-10 最新包同步完成

当前 Task：用户已允许为 `xjskp-sync-multi` 处理 `game-secrets.json` 后重新同步最新游戏代码。

已修改/生成文件：

- `xjskp-sync-multi/work/game-secrets.json`（从现有同哈希凭据复制，已被 `.gitignore` 忽略）
- `xjskp-sync-multi/work/game-pkg-2021004163668677-latest.bin`
- `xjskp-sync-multi/work/game-pkg-latest/2021004163668677.tar`
- `xjskp-sync-multi/work/game-pkg-latest/CERT.json`
- `xjskp-sync-multi/work/game-pkg-latest/Manifest.xml`
- `xjskp-sync-multi/work/game-pkg-latest/SIGN.json`
- `xjskp-sync-multi/work/game-pkg-latest/tar/game.js`
- `xjskp-sync-multi/work/game-pkg-latest/tar/modules.json`
- `xjskp-sync-multi/work/latest-game-info.json`
- `xjskp-sync-multi/work/g-data.9dc40.text`
- `xjskp-sync-multi/work/resources-config-578a1.json`
- `xjskp-sync-multi/outputs/latest-static-config-sync.json`（同步证据，`outputs/` 被忽略）
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/progress.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/notes.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/tasks.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/acceptance.md`

已运行命令：

- `Get-FileHash -Algorithm SHA256 xjskp-auto-system/work/game-secrets.json, xjskp-auto-system-win10/work/game-secrets.json`
- `git check-ignore -v xjskp-sync-multi/work/game-secrets.json`
- `Copy-Item -LiteralPath xjskp-auto-system/work/game-secrets.json -Destination xjskp-sync-multi/work/game-secrets.json -Force`
- `npm run sync-config`
- `powershell -NoProfile -ExecutionPolicy Bypass -Command "Import-Module Microsoft.PowerShell.Security; & './work/sync-latest-static-config.ps1'"`
- Node 只读脚本读取 `outputs/latest-static-config-sync.json`、`work/game-pkg-latest/tar/game.js` 和 `work/g-data.9dc40.text`
- `node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs`
- `npm run check`

测试结果：

- `npm run sync-config` 仍因当前 npm 子进程内 `Microsoft.PowerShell.Security` 自动加载失败而失败。
- 显式 `Import-Module Microsoft.PowerShell.Security` 后直接执行同步脚本成功。
- 花笺专用目标测试通过：36/36 pass。
- `npm run check` 通过。
- 未启动控制台。
- 未执行收益动作。
- 未修改业务代码。

同步结果：

- `latestAppVersion`: `370.0.22`
- `packageAppVersion`: `370.0.22`
- `packageSha256`: `e5fe0086ffc03b16055a98b6a9250be71f6c28787a9437c25760630822b5c6a5`
- `gameJsSha256`: `7ea29d08cf3888970db5b3e35fa983317f3f9eb2f86c4077b2cb80795ebd2dec`
- `resourceConfigVersionToken`: `578a1`
- `resourceVersion`: `9dc40`
- `configPath`: `work/g-data.9dc40.text`
- `c_actCyclicNote` 行数：`36`
- 积分道具：`1107`，名称“集芳笺”

最新包花笺对照：

- `getActByTmpType(4002)` 仍存在。
- `getPhase(0)` 仍作为阶段判断来源，`2` 为进行中。
- `recvTaskRwd` 仍为普通任务奖励领取路径。
- `directRecvTaskRwd`、`unlockTaskSlot`、`reRandomTask`、`resetGiftCd` 等高风险/付费接口仍存在，自动化应继续禁止调用。

下一步：

- 可进入花笺差异修复：前端 `exists` 展示条件、对应测试断言、队列安全规则文案。
- 另行处理 `npm run sync-config` 的 PowerShell 模块自动加载问题时，应只改同步脚本/运行环境，不混入花笺业务修复。

## 2026-07-10 Frozen 误标记恢复

当前 Task：按用户说明恢复误标记的 `Frozen` 状态，回到 Draft 阶段。

已修改文件：

- `docs/specs/2026-07-09-cyclic-note-gap-analysis/spec.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/progress.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/acceptance.md`

原因：

- 用户说明此前把 `spec.md` 标记到 `Frozen` 属于误操作。
- 实际需求包仍应保持 `Status: Draft`。

处理内容：

- 将 `spec.md` 状态恢复为 `Draft`。
- 将 `spec.md` Scope 恢复为等待冻结确认后进入实现。
- 修正 `acceptance.md` 中“已进入实现阶段”“spec.md 已冻结”的误记录。
- 保持旧文档原位，不移动、不删除、不改写。

测试结果：

- 待复核所有需求包文档状态均为 Draft。

范围控制：

- 未修改业务代码。
- 未修改测试代码。
- 未启动控制台。
- 未执行收益动作。

下一步：

- 如需进入花笺差异修复，需要用户明确确认将规格冻结到 `Frozen`；确认后再按 TDD 执行前端隐藏、测试断言和队列文案修复。

## 2026-07-10 Task 3/Task 4

当前 Task：按顺序执行 Task 3 冻结规格，并只执行 Task 4 前端显示条件修复。

已修改文件：

- `docs/specs/2026-07-09-cyclic-note-gap-analysis/spec.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/progress.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/acceptance.md`
- `xjskp-sync-multi/work/system/public/app.js`
- `xjskp-sync-multi/work/system-public-app.test.mjs`

先测试：

- `node --test --test-name-pattern "system UI gates cyclic-note queue entry by known activity state or area" work/system-public-app.test.mjs`
- 首次修正断言后失败，失败原因命中 `cyclicNote?.exists === true`。

实现内容：

- 将 `spec.md` 状态从 `Draft` 改为 `Frozen`。
- 收紧 `shouldShowCyclicNoteQueueCard`：只允许 `cyclicNote.active === true` 或队列已有“花笺集芳”行时显示。
- 前端测试改为禁止 `cyclicNote?.exists === true` 作为显示条件。

测试结果：

- `node --test --test-name-pattern "system UI gates cyclic-note queue entry by known activity state or area" work/system-public-app.test.mjs`：通过。
- `node --test work/system-public-app.test.mjs`：18/18 pass。
- `node --check work/system/public/app.js`：通过。
- `node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs`：36/36 pass。
- `npm run check`：通过。

范围控制：

- 本轮只完成 Task 4。
- 未执行 Task 5 队列规则文案补齐。
- 未启动控制台。
- 未执行收益动作。

下一步：

- 执行 Task 5：补齐自动化队列行 `rule`，覆盖 refresh、unlock、direct finish、gift、box、shop 禁止项，并运行相关循环测试。

## 2026-07-09 Task 5

当前 Task：只执行 Task 5 队列规则文案补齐。

已修改文件：

- `xjskp-sync-multi/work/inspect-garden-dryrun.mjs`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/progress.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/acceptance.md`

先测试：

- `node --test --test-name-pattern "runGardenCycle writes active cyclic note status JSON and automation queue details" work/inspect-garden-cycle.test.mjs`
- 首次运行失败，失败原因命中花笺自动化队列行 `rule` 缺少 `礼包`、`宝箱`、`商店` 禁止项。

实现内容：

- 补齐“花笺集芳”自动化队列行 `rule`：活动进行期只领取当前 3 个槽位中已完成未领取任务，并明确不刷新星级、不解锁、不立即完成、不买礼包、不领宝箱、不进商店兑换。
- 保持状态 JSON 的 `cyclicNote.autoReceiveRule` 不变，队列文案与其安全边界对齐。

测试结果：

- `node --test --test-name-pattern "runGardenCycle writes active cyclic note status JSON and automation queue details" work/inspect-garden-cycle.test.mjs`：先失败后通过。
- `node --check work/inspect-garden-dryrun.mjs`：通过。
- `node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs`：36/36 pass。
- `npm run check`：通过。

范围控制：

- 本轮只完成 Task 5。
- 未执行 Task 6。
- 未启动控制台。
- 未执行收益动作。
- 未同步到 `xjskp-auto-system` 或 `xjskp-auto-system-win10`。

下一步：

- 如需继续，可由用户明确要求进入 Task 6 目标测试验证；当前 Task 5 已完成。

## 2026-07-09 Task 6

当前 Task：只执行 Task 6 目标测试验证。

已修改文件：

- `docs/specs/2026-07-09-cyclic-note-gap-analysis/progress.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/acceptance.md`

已读取文件：

- `AGENTS.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/progress.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/tasks.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/acceptance.md`

已运行命令：

- `node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs`
- `npm run check`

测试结果：

- `node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs`：36/36 pass。
- `npm run check`：通过。

范围控制：

- 本轮只执行 Task 6 目标测试验证。
- 未修改业务代码。
- 未启动控制台。
- 未执行收益动作。
- 未运行扩展目标测试；既有记录显示扩展目标测试存在 6 个非花笺失败，本轮不扩大范围处理。
- 未同步到 `xjskp-auto-system` 或 `xjskp-auto-system-win10`。

当前结论：

- 当前花笺状态模块和前端目标测试通过。
- 当前语法检查通过。
- 运行态控制台验证和扩展目标测试不属于本轮 Task 6 的实际执行范围，未标记为通过。

下一步：

- 当前 Task 6 已完成；后续如需处理扩展目标测试中的非花笺失败，应作为单独任务执行。

## 2026-07-09 扩展目标测试验证

当前 Task：只执行 Task 6 中列出的扩展验证命令，记录结果，不修复非花笺失败。

已修改文件：

- `docs/specs/2026-07-09-cyclic-note-gap-analysis/progress.md`
- `docs/specs/2026-07-09-cyclic-note-gap-analysis/acceptance.md`

已运行命令：

- `node --test work/cyclic-note-state.test.mjs work/garden-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs`
- 将同一命令输出到临时日志后提取失败摘要：`%TEMP%/xjskp-cyclic-note-extended-test.log`

测试结果：

- 扩展目标测试失败：197 tests，191 pass，6 fail。
- 失败项：
  - `session-expired errors are classified as login-state stops`
  - `runGardenCycle receives free water when planting needs a sixteen-water group`
  - `runGardenCycle stops pearl hires and refreshes sync when hire item is rejected by server`
  - `runGardenCycle hires one world recommended player for an idle pearl place`
  - `runGardenCycle refreshes pearl state when login sync has no pearlTot`
  - `runGardenCycle stops free water pass when receive advances before water drop sync`

范围控制：

- 本轮只运行并记录扩展验证。
- 未修改业务代码。
- 未启动控制台。
- 未执行收益动作。
- 未修复 session-expired、免费水、珍珠相关失败；这些失败不属于当前花笺差异修复任务。

当前结论：

- 扩展验证结果与既有记录一致，仍为 6 个非花笺失败。
- 当前花笺目标测试仍以前一 Task 6 结果为准：36/36 pass。

下一步：

- 如需继续，应单独建立或指定一个修复任务来处理扩展目标测试中的非花笺失败；不要混入花笺差异修复任务。
