# 花笺集芳旧文档处理与实现差异分析

Status: Frozen
Date: 2026-07-09
Scope: 需求整理与代码只读侦察；规格已冻结，进入按 Task 顺序实现

## 背景

本需求基于现有 `docs` 文档和当前 `xjskp-sync-multi` 代码，重新确认“花笺集芳”功能的目标、已实现范围、与既有文档的差异，并给出旧文档处理建议。

本阶段只允许整理需求、只读侦察代码、提出任务拆分和风险点。禁止修改业务代码、测试代码、启动脚本或运行态文件。

## 现有文档盘点

当前 `docs` 下只有两份旧文档：

- `docs/superpowers/specs/2026-07-08-cyclic-note-design.md`
- `docs/superpowers/plans/2026-07-08-cyclic-note-automation.md`

旧文档状态不是本项目 `AGENTS.md` 要求的 `Status: Draft`，且路径不是新需求要求的 `docs/specs/<YYYY-MM-DD-feature-name>/`。旧文档内容仍有参考价值，应作为历史设计输入保留，不应在 Draft 阶段删除、移动或覆盖。

## 旧文档处理目标

- 保留旧文档原文件，避免破坏历史上下文。
- 在本需求目录记录旧文档的来源、可复用结论和疑似过时点。
- 旧文档先保持原位，只由本需求文档引用；后续不做迁移、归档或废弃，除非用户再次明确要求。
- 新需求文档以 `docs/specs/2026-07-09-cyclic-note-gap-analysis/` 为当前事实源。

## 花笺集芳目标基准

基于旧文档和当前代码，花笺集芳目标基准暂定为：

- 目标包为 `xjskp-sync-multi`。
- 只处理活动 `actCyclicNote` / `tmpType 4002`。
- 活动道具为 `集芳笺`，item id `1107`。
- 控制台只展示当前最多 3 个任务槽。
- 自动领取只调用 `gs.actCyclicNote.recvTaskRwd`。
- 自动领取前必须走经验保护。
- 禁止刷新星级、解锁槽位、立即完成、礼包购买、进度宝箱、商店兑换等扩展行为。
- 活动非 active 阶段不应作为常驻自动化卡片展示。

## 当前实现只读侦察结论

当前工作区已经存在一部分实现，且这些改动尚未提交。已观察到：

- `xjskp-sync-multi/work/cyclic-note-state.mjs` 已实现花笺状态解码、配置加载、最多 3 个任务槽、可领取动作生成。
- `xjskp-sync-multi/work/garden-state.mjs` 已为 `ext.cyclicNote.taskList` 增加替换、清空、稀疏保留合并逻辑。
- `xjskp-sync-multi/work/inspect-garden-dryrun.mjs` 已接入 `gs.actCyclicNote.enter`、`gs.actCyclicNote.recvTaskRwd`、经验保护集合、状态 JSON 和自动化队列行。
- `xjskp-sync-multi/work/system/public/app.js` 已接入动态队列模块和花笺卡片渲染。
- `xjskp-sync-multi/work/system/public/styles.css` 已增加花笺任务行样式。
- 相关测试文件已出现花笺状态、合并、循环处理、前端静态检查用例。

## 已发现差异

1. 前端显示条件已确认需要收紧。
   旧文档要求只有 `gardenData.cyclicNote.active === true` 或队列行存在时才展示花笺卡片。当前 `shouldShowCyclicNoteQueueCard` 还包含 `cyclicNote.exists === true`，可能导致非 active 阶段也出现常驻卡片。

2. 当前前端测试和目标基准存在冲突。
   `system-public-app.test.mjs` 当前静态测试要求匹配 `cyclicNote?.exists`，这与旧文档“不在 inactive 时展示常驻花笺卡片”的目标冲突。

3. 队列行规则文案不完整。
   `garden-status.json.cyclicNote.autoReceiveRule` 包含 refresh、unlock、direct finish、gift、box、shop 禁止项；但自动化队列行 `rule` 只写了不刷新星级、不解锁、不立即完成，未覆盖 gift、box、shop。

4. 扩展目标测试存在既有风险。
   后续按用户允许已运行花笺专用目标测试和 `npm run check`，结果通过；扩展目标测试仍有 session-expired 时间格式、免费水、珍珠相关失败，先记录为非花笺既有风险。

## 非目标

- 不修改业务代码。
- 不修改当前未提交实现。
- 不删除、移动、改写旧文档。
- 不启动控制台服务。
- 不运行收益动作。
- 不把旧文档状态直接改成 Frozen 或完成态。
- 后续修复范围限定在 `xjskp-sync-multi`，不同步到 `xjskp-auto-system` 或 `xjskp-auto-system-win10`。
- 目标测试失败时，只修复与花笺差异直接相关的问题；其他失败记录为现有工作区风险。

## 风险点

- 当前工作区已有大量未提交业务代码和测试改动，本需求不能覆盖或整理这些改动。
- 旧文档、当前测试、当前实现之间已经出现至少一个明确冲突；用户已确认以“非 active 隐藏花笺卡片”为后续修复基准。
- 花笺活动真实服务端字段可能与测试 fixture 不完全一致，后续实现/修复阶段需要用只读接口或运行态状态确认。
- 最新游戏代码已同步到 `370.0.22`；`npm run sync-config` 在当前 npm 子进程中仍可能因 PowerShell 安全模块自动加载失败而失败，本轮通过显式导入模块后直接运行同步脚本完成。

## 已确认结论

1. 旧文档先保持原位，只由本需求文档引用。
2. 花笺卡片在 `exists === true` 但 `active !== true` 时必须隐藏。
3. 后续修复限定在 `xjskp-sync-multi`。
4. 允许下一阶段先运行目标测试，不启动控制台。
5. 如果目标测试失败，只修复与花笺差异直接相关的问题；其他失败先记录为现有工作区风险。
6. 用户已允许为 `xjskp-sync-multi` 处理 `game-secrets.json` 后重新同步最新游戏代码；当前已同步到 `370.0.22`。
