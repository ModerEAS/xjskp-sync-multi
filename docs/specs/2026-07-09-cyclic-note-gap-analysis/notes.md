# 花笺集芳旧文档处理与实现差异分析备注

Status: Draft
Date: 2026-07-09

## 只读侦察依据

已读取：

- `AGENTS.md`
- `xjskp-sync-multi/AGENTS.md`
- `docs/superpowers/specs/2026-07-08-cyclic-note-design.md`
- `docs/superpowers/plans/2026-07-08-cyclic-note-automation.md`
- `xjskp-sync-multi/work/cyclic-note-state.mjs`
- `xjskp-sync-multi/work/cyclic-note-state.test.mjs`
- `xjskp-sync-multi/work/garden-state.mjs`
- `xjskp-sync-multi/work/garden-state.test.mjs`
- `xjskp-sync-multi/work/inspect-garden-dryrun.mjs`
- `xjskp-sync-multi/work/inspect-garden-cycle.test.mjs`
- `xjskp-sync-multi/work/system/public/app.js`
- `xjskp-sync-multi/work/system/public/styles.css`
- `xjskp-sync-multi/work/system-public-app.test.mjs`

## 旧文档建议

建议暂时保留：

- `docs/superpowers/specs/2026-07-08-cyclic-note-design.md`
- `docs/superpowers/plans/2026-07-08-cyclic-note-automation.md`

原因：

- 它们是上一版花笺需求和任务计划的直接历史依据。
- 当前实现已经部分按这些文档落地。
- 未经确认移动旧文档，会干扰后续追踪“旧设计 -> 当前实现 -> 新差异”的关系。

推荐处理方式：

1. 本需求 Draft 阶段只建立索引，不移动旧文档。
2. 用户已确认旧文档先保持原位，只由本需求文档引用。
3. 后续不迁移、不归档、不删除旧文档，除非用户再次明确要求。

## 已实现范围

- 已有 `cyclic-note-state.mjs`，负责活动状态、任务槽、奖励文本、领取动作。
- 已有 `cyclic-note-state.test.mjs`，覆盖 active phase、最多 3 槽、已领取、可领取、奖励和描述。
- `garden-state.mjs` 已处理 `ext.cyclicNote.taskList` 合并语义。
- `inspect-garden-dryrun.mjs` 已把 `gs.actCyclicNote.recvTaskRwd` 纳入经验保护收益接口。
- `inspect-garden-dryrun.mjs` 已实现 `refreshCyclicNoteStatus` 和 `autoHandleCyclicNote`。
- `inspect-garden-dryrun.mjs` 已在 `runGardenCycle` 后段调用花笺处理。
- `garden-status.json` 已增加 `cyclicNote` 字段。
- `automationQueue.rows` active 时会追加“花笺集芳”行。
- 前端已有 `renderCyclicNoteQueueCard` 和任务行样式。

## 疑似差异或问题

### D1: 非 active 展示条件冲突

当前 `system/public/app.js` 的 `shouldShowCyclicNoteQueueCard` 返回：

```js
cyclicNote?.active === true || cyclicNote?.exists === true || byArea.has("花笺集芳")
```

旧文档要求：

```js
gardenData.cyclicNote.active === true || byArea.has("花笺集芳")
```

如果保留 `exists === true`，活动存在但 phase 为 `0`、`1`、`3`、`4` 时也可能展示“花笺集芳”卡片。这与“活动未处于 active 阶段时，不作为常驻自动任务展示”的目标冲突。

用户已确认：花笺卡片在 `exists === true` 但 `active !== true` 时必须隐藏。

### D2: 前端测试已固化疑似冲突行为

`system-public-app.test.mjs` 当前要求 `shouldShowCyclicNoteQueueCard` 中出现 `cyclicNote?.exists`。如果用户确认非 active 应隐藏，则测试也要同步修正。

### D3: 队列行规则文案覆盖不完整

状态 JSON 的 `autoReceiveRule` 写明禁止 refresh、unlock、direct finish、gift、box、shop；但队列行 `rule` 只写了不刷新星级、不解锁、不立即完成。建议补齐，避免用户从控制台看到的规则弱于实际安全边界。

### D4: 未确认真实服务端字段

当前状态模块读取 `ext.cyclicNote.progress`、`taskRcd.progress` 等路径。测试覆盖了 fixture，但本次未做运行态验证，不能确认真实 `gs.actCyclicNote.enter` 返回是否完全符合这些路径。

### D5: 最新游戏代码实时同步被凭据阻塞

执行 `npm run sync-config` 时，`xjskp-sync-multi/work/game-secrets.json` 缺失，脚本在发起同步前失败。仓库另外两套包存在同名凭据文件，但本需求已限定后续范围为 `xjskp-sync-multi`，本轮未跨包复制凭据。

当前可用于分析的本地包产物：

- `latestGameInfoAppVersion`: `370.0.8`
- `Manifest.xml appVersion`: `370.0.8`
- `game.js sha256`: `a4f963cb30af51976abd7caef09ec3d4a97046a2bff5100f4be376cf2915f322`
- 静态配置：`work/g-data.6cfce.text`
- `c_actCyclicNote` 行数：`36`
- 积分道具：`1107`，名称“集芳笺”

后续用户已授权处理凭据；已从现有同哈希凭据复制到 `xjskp-sync-multi/work/game-secrets.json`，该路径被 `.gitignore` 忽略。同步已通过显式 `Import-Module Microsoft.PowerShell.Security` 的直接脚本调用完成。

最新同步产物：

- `latestAppVersion`: `370.0.22`
- `Manifest.xml appVersion`: `370.0.22`
- `game.js sha256`: `7ea29d08cf3888970db5b3e35fa983317f3f9eb2f86c4077b2cb80795ebd2dec`
- 静态配置：`work/g-data.9dc40.text`
- 资源配置：`work/resources-config-578a1.json`
- `c_actCyclicNote` 行数：`36`
- 积分道具：`1107`，名称“集芳笺”
- 同步证据：`xjskp-sync-multi/outputs/latest-static-config-sync.json`（`outputs/` 被忽略）

遗留环境问题：`npm run sync-config` 仍可能因 npm 启动的 Windows PowerShell 子进程无法自动加载 `Microsoft.PowerShell.Security` 而失败；显式导入模块后直接运行脚本可成功。

### D6: 当前测试未覆盖已确认的隐藏规则

花笺专用目标测试当前通过 36/36，但 `system-public-app.test.mjs` 仍断言前端展示条件包含 `cyclicNote?.exists`。这说明现有测试固化的是旧行为，并未覆盖用户已确认的规则：`exists === true` 但 `active !== true` 时必须隐藏。

### D7: 扩展目标测试存在非花笺失败

扩展目标测试 `node --test work/cyclic-note-state.test.mjs work/garden-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs` 结果为 197 tests、191 pass、6 fail。失败集中在 session-expired 时间格式、免费水、珍珠相关用例，不属于本次花笺差异直接修复范围。

## 最新游戏代码对照结论

从最新 `370.0.22` 的 `work/game-pkg-latest/tar/game.js` 只读搜索得到：

- 客户端使用 `gMgr.actMgr.getActByTmpType(4002)` 定位花笺活动。
- 客户端用 `getPhase(0)` 判定阶段，`2` 为进行中。
- 红点逻辑只检查 `ext.cyclicNote.taskList` 当前 3 个槽位。
- 任务进度以 `taskRcdMgr.getMb(0).d.progress` 中的任务 id 进度和 `c_actCyclicNote.value` 对比。
- 领取按钮调用 `actCyclicNoteCtrl.recvTaskRwd(batchId, taskId)`。
- 协议定义中还存在 `directRecvTaskRwd`、`unlockTaskSlot`、`reRandomTask`、`resetGiftCd` 等接口，后续自动化必须继续禁止调用。

当前实现与最新包的吻合点：

- 活动类型 `4002` 一致。
- active phase `2` 一致。
- 只处理当前 3 个任务槽一致。
- 只自动领取 `recvTaskRwd` 一致。
- 不刷新、不解锁、不立即完成的安全边界方向正确。

当前实现与需求的主要差异：

- 前端卡片显示仍允许 `exists === true`，与用户已确认的隐藏规则冲突。
- 队列规则文案未完整表达 gift、box、shop 等禁止项。
- 测试应从“存在即显示”改为“active 才显示；非 active 且无队列行隐藏”。

## 已确认问题

1. 旧文档先保持原位，只由本需求文档引用。
2. 花笺卡片在 `exists === true` 但 `active !== true` 时必须隐藏。
3. 后续修复只限定在 `xjskp-sync-multi`。
4. 允许下一阶段先运行目标测试，不启动控制台。
5. 如果目标测试失败，只修复与花笺差异直接相关的问题；其他失败先记录为现有工作区风险。

## 推荐优先级

P0：

- 修复 D1 展示条件，以免用户界面在非活动阶段误导。

P1：

- 补齐队列行安全规则文案。
- 运行目标测试确认当前实现状态。

P2：

- 修复或记录 `npm run sync-config` 的 PowerShell 安全模块自动加载问题。
- 真实运行态字段确认。

不建议：

- 暂不归档或迁移旧文档，除非用户再次明确要求。
- 不把 `game-secrets.json` 纳入 git。
