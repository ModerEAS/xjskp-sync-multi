# 领取路径重复领取风险加固 — 验收记录（2026-12-09）

## 1. 自动验收（已执行）

运行环境：Windows，Node `bin/node/node.exe`（v22.22.2），仓库 `C:/Users/user/Apps/xjskp-sync-multi-next`。
本次**没有连账号、没有发任何游戏请求、没有跑 once、没有启停控制台**。

| # | 验收项 | 命令 | 结果 |
| --- | --- | --- | --- |
| A1 | 语法检查 | `node --check work/level-up-share-reward.mjs` | 通过（exit 0） |
| A2 | 升级奖励原有回归 | `node --test work/level-up-share-reward.test.mjs work/level-up-share-reward-pending.test.mjs` | `# tests 29 / # pass 29 / # fail 0`（旧 19 + 新 10） |
| A3 | 未改默认值/判定常量 | `git diff -- work/level-up-share-reward.mjs` 中检索 `DAILY_LIMIT|SETTING_KEY|buildLevelUpShareArgs|opType` 的新增/删除行 | 新增 0 行、删除 0 行 |
| A4 | 未新增运行时模块（无需进绿色包） | `git status --porcelain` | 只改了 `work/level-up-share-reward.mjs`；新增的只是测试文件 `*.test.mjs`（打包脚本明确排除测试） |
| A5 | `work/inspect-garden-dryrun.mjs` 未被本任务写入 | 会话记录 + mtime | 未写入（会话开始时该文件已处于 `M`，由 dryrun-integrator 占用） |
| A6 | 未 git add / commit | `git status` | 只有工作区改动，无暂存、无提交 |

## 2. 新测试覆盖矩阵（两阶段落盘）

文件：`work/level-up-share-reward-pending.test.mjs`（10 条，全部通过）

| 测试 | 覆盖的风险 |
| --- | --- |
| 状态结构 / 旧文件兼容 | 老状态文件没有 `pending` 字段 → 读入补 null，不破坏升级后的历史状态 |
| 阶段一只写 pending | 证明阶段一不记 claims、不占当日次数 |
| 崩溃恢复 | 预置 pending（模拟请求中崩溃）→ 零请求、记 `pending-unresolved`、清 pending；再跑一轮仍零请求 |
| 恢复不封死后续等级 | 恢复 9 级后，10 级照常领 1 次 |
| 两阶段证据 | 请求 stub 在**请求发出瞬间读磁盘**，断言 pending 已落盘、claims 还未写；请求后 pending=null、claims 落盘 |
| pending 写盘失败 | 写盘失败 → **零请求**、返回 `state-write-failed`、旧状态不被破坏 |
| 请求抛错 | 记 error、清 pending；同等级再同步**不再补发** |
| 纯函数防御 | 未恢复的残留 pending 也不会再发起同等级领取 |
| apply 清 pending | 结果落盘时必定清空 pending |
| 恢复占用当日上限 | 恢复的一次也计入当日 3 次；用满后同日不再领；次日额度恢复 |

## 3. 任务要求逐条对照

| 任务要求 | 落实情况 | 证据 |
| --- | --- | --- |
| 升级奖励改两阶段落盘 | 已改：请求前写 pending，请求后写 claims 并清 pending | `work/level-up-share-reward.mjs` 入口 + 新测试第 5 条 |
| 崩溃后宁可漏一次，绝不重发 | 已实现：恢复当已尝试；pending 写盘失败直接放弃 | 新测试第 3、6、7 条 |
| 参考已有 pending 实现 | 结构/命名与 `flower-art-first-share-*` 对齐（pending/recover/begin/apply） | 两个模块的 `begin*Attempt`/`recover*Pending` |
| 全仓领取路径审计表 | 已产出 27 行审计表（spec §5.2） | `docs/specs/2026-12-09-claim-idempotency/spec.md` |
| 逐个判断「先读服务端账本 / 失败会不会重复发」 | 每条给出 Q1/Q2/Q3 与 A/B/C 分级 | spec §5.1~§5.3 |
| 只改幂等/落盘层 | diff 中无判定逻辑/默认值/请求参数改动 | A3 证据 |
| 每个改动配测试 | 新增 10 条针对性测试，旧 19 条回归全绿 | A2 |
| 单分支、无工作树、不提交 | 未建分支/worktree、未 add/commit | A6 |

## 4. 未验证项（按 AGENTS「未验证不得标记通过」）

| 项 | 状态 | 原因 / 需要谁做 |
| --- | --- | --- |
| 9905 实机「升级后只发 1 次」 | **未验证** | 本任务铁律：不连账号、不发游戏请求；需 lead 在实机合并后执行（步骤见 §5） |
| 真实 kill 崩溃注入（请求窗口内杀进程） | **未验证** | 需要真实进程与账号；单测用「预置 pending」等价模拟了崩溃后的状态 |
| 控制台/状态文档展示 pending | **未验证** | `summarizeLevelUpShareRewardState` 已返回 `pending`，但未实机看日志；dryrun 日志会输出 `levelUpShareRewardSummary.pending` |
| 全量测试套件 | **未跑** | 仓库其他模块正在被其他 Agent 修改，全量套件此刻不代表本任务；只跑了与本改动直接相关的 29 条 |

## 5. 人工验收步骤（lead / 实机 9905）

前提：只碰 9905 测试号；请求间隔 ≥3 秒；只跑 once 不跑 loop；测试前后记录并还原状态。

1. **准备**：记录 `runtime/system/level-up-share-rewards/<profileId>.json` 现状（不存在则记为空）。
2. **正常领取验证**：
   - 打开 `claimLevelUpShareReward`（默认开）；
   - 让账号真实升 1 级，跑一轮；
   - 期望日志：`levelUpShareRewardClaimPlan` → `levelUpShareRewardClaim`（`awarded:true`，响应含 `$usrTot`）；
   - 期望状态文件：请求前那一刻 `pending={level:新等级,...}`、请求后 `pending:null`、`claims` 新增该等级。
   - 再跑一轮：期望 `levelUpShareRewardSkip`（`level-unchanged`），**零请求**。
3. **崩溃恢复验证**：
   - 停止进程后手工把状态文件改成 `pending:{level:当前等级+1, fromLevel:当前等级, at:...}`（模拟「请求发出后进程被杀」）；
   - 启动跑一轮：期望 `levelUpShareRewardPendingRecovered` 警告、**零请求**、`claims` 多一条 `error:"pending-unresolved"`、`pending:null`；
   - 再跑一轮：仍零请求、不重复记 claim。
4. **次日额度验证**：第二天再升 1 级 → 正常领取 1 次。
5. **现场恢复**：把测试前的状态文件还原（或删除测试产生的 claims 记录），并向 lead 报告实际请求数。

## 6. 验收结论

- 自动验收：**通过**（29/29，语法检查通过，改动范围与约束核对通过）。
- 实机验收：**待做**（本任务禁止发请求）。因此按 AGENTS 口径，本改动**尚未**达到「实机验证后进生产」的标准；
  默认值未改动（仍是用户要求的默认开启），但合并前请 lead 安排 9905 实机确认。
