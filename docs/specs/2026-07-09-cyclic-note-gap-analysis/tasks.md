# 花笺集芳旧文档处理与实现差异分析任务拆分

Status: Draft
Date: 2026-07-09

## 推荐任务拆分

### Task 1: 旧文档归档策略确认

目标：记录 `docs/superpowers/specs/2026-07-08-cyclic-note-design.md` 和 `docs/superpowers/plans/2026-07-08-cyclic-note-automation.md` 的处理方式。

范围：

- 只整理文档索引和处理策略。
- 不移动或删除旧文档。

验收方式：

- `notes.md` 明确记录旧文档先保持原位，只由本需求文档引用。

### Task 2: 当前实现差异确认

目标：用只读方式确认旧文档目标、当前代码、当前测试之间的差异。

范围：

- 读取 `cyclic-note-state.mjs`。
- 读取 `garden-state.mjs` 的活动合并逻辑。
- 读取 `inspect-garden-dryrun.mjs` 的自动领取和状态 JSON 接入。
- 读取 `system/public/app.js` 的前端展示条件。
- 读取相关测试文件。

验收方式：

- `notes.md` 列出已实现、未实现、冲突项。
- 不修改业务代码。

### Task 3: 规格冻结前修订

目标：用户确认关键问题后，把 Draft 文档修订到可冻结状态。

范围：

- 修订 `spec.md` 的目标、非目标、风险点。
- 修订 `tasks.md` 的后续实现任务。
- 修订 `acceptance.md` 的验收项。

验收方式：

- 所有待确认问题都有明确结论。
- 状态仍为 `Draft`，直到用户明确要求改为 `Frozen`。

### Task 4: 前端显示条件修复计划

目标：按用户确认的规则规划最小修复：`exists === true` 但 `active !== true` 时必须隐藏花笺卡片。

预期修改范围：

- `xjskp-sync-multi/work/system/public/app.js`
- `xjskp-sync-multi/work/system-public-app.test.mjs`

验收方式：

- active 或队列行存在时显示花笺卡片。
- inactive 且无队列行时不显示花笺卡片。
- 前端测试覆盖 `exists === true` 但 `active === false` 的隐藏场景。
- 删除或替换当前测试中对 `cyclicNote?.exists` 展示条件的断言。

### Task 5: 队列规则文案补齐计划

目标：补齐控制台队列行规则文案，保持与状态 JSON 规则一致。

预期修改范围：

- `xjskp-sync-multi/work/inspect-garden-dryrun.mjs`
- 可能补充 `xjskp-sync-multi/work/inspect-garden-cycle.test.mjs`

验收方式：

- 队列行 `rule` 覆盖 refresh、unlock、direct finish、gift、box、shop 禁止项。
- 状态 JSON 和前端展示文案不互相矛盾。

### Task 5.5: 最新包同步前置处理

目标：解决 `xjskp-sync-multi` 缺少 `work/game-secrets.json` 导致 `npm run sync-config` 无法实时更新的问题。

当前状态：已按用户授权处理凭据并完成同步；`npm run sync-config` 的 PowerShell 模块自动加载问题仍需单独记录或修复。

范围：

- 由用户确认是否为 `xjskp-sync-multi` 单独配置凭据，或授权复用其他包的凭据。
- 不读取、不展示凭据内容。
- 不同步到 `xjskp-auto-system` 或 `xjskp-auto-system-win10`。

验收方式：

- 同步脚本成功生成 `outputs/latest-static-config-sync.json`。
- 同步证据记录最新 `appVersion`、`game.js sha256`、`resourceVersion` 和 `configPath`。
- 如果用户暂不处理凭据，则明确记录继续基于当前 `370.0.8` 本地产物实施。

已验证结果：

- `latestAppVersion=370.0.22`
- `gameJsSha256=7ea29d08cf3888970db5b3e35fa983317f3f9eb2f86c4077b2cb80795ebd2dec`
- `resourceVersion=9dc40`
- `configPath=work/g-data.9dc40.text`
- `c_actCyclicNote` 行数仍为 `36`
- `node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs` 通过 36/36
- `npm run check` 通过

### Task 6: 目标测试验证

目标：在实现阶段确认当前花笺相关行为是否通过。

建议命令：

```powershell
cd xjskp-sync-multi
node --test work/cyclic-note-state.test.mjs work/system-public-app.test.mjs
npm run check
```

验收方式：

- 明确记录通过、失败或未运行。
- 如果失败，只修复与花笺差异直接相关的问题。
- 非花笺差异相关的失败记录为现有工作区风险，不在该任务中修复。

扩展验证可选命令：

```powershell
cd xjskp-sync-multi
node --test work/cyclic-note-state.test.mjs work/garden-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs
```

当前已知：扩展验证存在 6 个非花笺失败，先按现有工作区风险记录。

## 暂不建议的任务

- 暂不把改动同步到 `xjskp-auto-system` 或 `xjskp-auto-system-win10`。
- 暂不启动控制台做运行态验证。
- 暂不做全量目录清理。
- 暂不删除 `docs/superpowers/...` 旧文档。
