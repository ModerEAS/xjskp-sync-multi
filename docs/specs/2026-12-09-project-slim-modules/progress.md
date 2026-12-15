# 进度

## 2026-12-09（单日完成两轮大规模拆分）

用户要求：「记得立个 goal 去拆这一个项目。现在这种 1 万多行的就会太抽象了，整体都要拆得稍微短一些，方便每个不同的功能去不同的模块去做」

### 起点 vs 现在（实测）

| 指标 | 开工时 | 现在 |
| --- | ---: | ---: |
| 文件总数 | 299 | 531 |
| 业务文件 > 500 行 | **35** | **4**（其中 2 个是夹具与清单，放行） |
| 测试文件 > 700 行 | **21** | **1**（17894 行的大集成测试） |
| 最大业务文件 | 17382 行 | 16052 行（dryrun，仍在拆） |

### 已完成拆分（按代理）

| 代理 | 范围 | 结果 |
| --- | --- | --- |
| order-split | order-state 2707 + 测试 3996 | 2707→86（12 模块）；3996→12 文件（95/95） |
| team-order-split | runner 2593 / archive 1102 + 测试 4579 / 1299 | →412 / 488；测试→8 文件（105/105）+ 2 文件（22/22） |
| state-split | garden-state 1639 / guard 1532 / settlement 1463 + 测试 4841 | →247 / 186 / 158；测试→10 文件（143/143） |
| console-core-split | process-manager 2266 / server 2187 + 测试 6523 | →330 / 470；测试→12 文件（124/124） |
| frontend-split | app.js 3912 / styles.css 2758 / 2 个视图 2771 + 测试 5312 | →340 / 12 / 83 / 101；测试→10 文件（148/148） |
| profile-split | 6 个设置与档案模块 4521 + 测试 2910 | 全部 ≤500；测试→4 文件（92/92） |
| misc-split | 网关 1336 / 同步 1471 / 花架 889 / 笔记故事 1458 + 4 个测试 | 全部 ≤500 / ≤700，测试逐项一致 |
| small-split | 13 个 500~900 行业务文件 | 全部 ≤500，测试逐项一致 |
| guard-machine-split | 布防状态机 1082（**唯一允许结构性改动**） | →194 + 4 个职责子模块；170 步对拍 0 差异 + 变异测试自证敏感度 |
| dryrun-integrator | dryrun 底座 7 模块 + 业务域 14 批 | 17382→16052，进行中 |

### 方法沉淀（已写进 dryrun-split/notes.md）

1. **绝不用「数大括号」定位代码块**（已发生一次把 1.7 万行砍成 2245 行的事故）；只用唯一字符串锚点整段匹配，先断言 split(anchor).length - 1 === 1。
2. **写前算死值行数断言**，差一行立即中止；写临时文件 → node --check → 断言行数 → fs.renameSync 原子替换。今天**零次不可恢复事故**（第一批还靠它自动回滚 4 次）。
3. **逐字校验证明不了「需要搬的都搬了」**。今天靠 `runtime/tmp/_missing2.mjs`（缺失引用扫描器）抓到 **6 个真 bug**：formatDateTime、path、GameWs、formatGoldCount、normalizeFlowerRackTargetArtId、isSafeNonNegativeInteger 等。
4. **换文件期间禁止跑测试**；报回归前必须同版本对照。（一条假警报曾得出「33 通过 / 105 失败」这种物理上不成立的结果。）
5. 量 UTF-8 中文文件行数**不能用 PowerShell 的 Get-Content**，会少算（实测少算 237 行）。统一用 `runtime/tmp/_measure.mjs`，报 bytes/chars/lines/sha256。

### 共享文件冲突的解法（重要）

7~10 个代理并行时，`work/system/package-green.mjs` 与 `package.json` 必然互相覆盖。解法：
- 谁都不许改这两份；
- lead 写 `runtime/tmp/merge-pkg.mjs`，**从 WORK_FILES 出发递归追相对 import 做闭包**，自动补全缺失模块；
- 跑一次就把所有代理的产出登记完，重复执行幂等。

### 已确认的「仓库既有红」（不是本次拆分的回归）

| 用例 | 原因 |
| --- | --- |
| time-authority-order-actions 系列 11 条 | 订单冷却与时序，拆分前就红 |
| system-experience-guard-view 2 条 | 视图多返回 settlementUncertain，测试未同步 |
| system-entrypoint-scripts 1 条 | reset-auto-plant-secrets.cmd 本身就是 LF（git show HEAD 可证） |
| system-queue-dashboard-view 1 条 | 仓库缺 docs/specs/2026-08-03-.../tasks.md |
| inspect-garden-cycle 18 条 | 拆分前基线就是 138/120/18 |
| customer-order-t4 第 1 例 `T4 generation with a new authoritative order opens the first action in the same serial event` | 既有红（拆分前就红）：fixture 的 `$usrTot.cntMap[107]` 缺 `rTime` 字段 → `dailyCountKnown=false` → 前置判定返回 `daily-generation-state-unknown`，genOrder 根本不会发出（断言期望 `['genOrder','finishOrder']`，实际 `[]`）。取证：①用拆分前基线 commit 318e9da 的 HEAD 版 dryrun 跑同一测试文件，结果同为 5 过 3 挂、失败用例与断言数字完全一致；②用 318e9da 的 HEAD 版 `order-state.mjs` + `customer-order-scheduler.mjs` 对同一 fixture 直接算出 `dailyCountKnown=false`、`decision.due=false`、`reason="daily-generation-state-unknown"` |
| customer-order-t4 第 4 例 `T4 treats a successful no-new generation as non-generated and continues the wait` | 既有红（拆分前就红）：同上 fixture 缺 `rTime` → 每日计数未知 → 等待期间同样不发 genOrder（断言 `0 !== 1`）。取证同上（HEAD 版 dryrun 同文件同 3 挂；HEAD 版 order-state+scheduler 直算 reason 相同） |
| customer-order-t4 第 6 例 `T4 releaseMask 6 preserves reject-then-finish order and does not repeat a successful no-new generation` | 既有红（拆分前就红）：同上 fixture 缺 `rTime` → 不发 genOrder（断言 `0 !== 1`），后续 reject/finish 自然也不会发生。取证同上 |

### 下一步

1. 收尾 dryrun 业务域拆分（14 批）+ 拆 17894 行测试文件；
2. 修复剩余的源码断言失效与待查回归（2 个代理在做）；
3. 全量回归通过后**分批提交**；
4. 完成后可删除 AGENTS.md §18.7「dryrun 单写权」这条临时规矩。
## 2026-12-09 判据修正（重要，取代本文开头「超限文件数」的口径）

用户原话：「**行数其实没啥，一千两千行一个文件也没事，主要是要把不同模块拆开，放在一起影响编辑**」。

⇒ 原来的「业务 ≤500 行 / 测试 ≤700 行」**不再是完成标准**。新判据见 AGENTS.md §18.13：
**一个文件只放一个功能域；单一职责的文件即使 1000~2000 行也可以接受。**

据此调整：
- 已完成拆分的 34 个文件**不会因为还差几十行就回炉**；
- 「临时超标待拆」清单里职责单一的文件（如 533 行的升级分享奖励、602 行的收水桶函数）**不再需要结构性拆分**，整个搬进独立文件即达标；
- 真正还要拆的只有两个：`work/inspect-garden-dryrun.mjs`（混十几条业务线）与 `work/inspect-garden-cycle.test.mjs`（混几十个业务域）；
- 这条修正同时更新进了：长期 goal 目标文本 / AGENTS.md §7 与 §18.13 / 两个在飞代理的任务书 / 每小时巡检提示词。
## 2026-12-09 14:35 周期集成测试已按业务域拆分

- `work/inspect-garden-cycle.test.mjs`（**17894 行**）已拆成 **59 个文件**（`work/inspect-garden-cycle.<业务域>.test.mjs`），**原文件已删除**。
- 用例总数 **222 条**（拆分前后逐条比对一致），公共夹具抽到 `work/fixtures/cycle-test-helpers.mjs`（647 行）。
- 验收：`--test-name-pattern=runGardenCycle` 拆前拆后都是 **138 条 / 120 通过 / 18 失败**，18 条红名字逐条相同；并行整批约 **124 秒**（拆前 186 秒）。
- **注意**：串行全跑（`--test-concurrency=1`）反而更慢（387 秒），因为 59 个进程各自要重新加载被测源码。**要全量就并行跑。**
- 拆分方式：唯一字符串锚点 + 行区间切片，先把切片按原文拼回去验证 634280 字节逐字节相等，再分发；每段断言「在本文件中恰好出现 1 次」。**全程未数大括号。**
- 遗留 1 条：`runAutomationSession creates one team runtime and reuses it across cycle calls` 是「读 dryrun 源码做正则断言」，已交 dryrun 负责人按新代码形状更新。

## 2026-12-15 阶段二：清理拆分欠账（goal 第 1 轮）

按 AGENTS.md §18.12b 阶段二清单推进；**发请求收拢（第 7 项）留给阶段二点五**，本批不做。

### 1) 全量回归 + 红名单定性（279 文件 / 2274 用例）

- 首跑 **32 红** = 29 条已知 + 3 条新红（`collection-state` 数据升级、`extractFunctionSource` 尾注释、`level-reward` 接线断言），
  三条都是测试侧问题、非代码回归，已修（详见 `known-red-baseline.md`「2026-12-15 阶段二复核」）。
- 修完重启全量：**2245 pass / 29 fail**，红名与 12-09 基线逐条一致。
- 水车时钟敏感测试加固：**10 文件 / 27 处** `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES: "0"`；
  反证：窗口全天开 → 41 / 35 / 6，加固后 41 / 38 / 3。

### 2) 类型门禁接入 `npm run check` + 重新冻结基线

- **发现**：原 `check` 是 263 条 `node --check` 拼成的 12696 字符命令，超过 Windows cmd 的 8191 上限 ⇒
  `npm run check` 一直报「The command line is too long.」（HEAD 就超了），等于门禁一直没真正跑起来。
- 新增 `tools/check-all.mjs`：动态收集 work 下全部 .mjs + work/system/public 下 .js（650 文件，约 26 秒）逐个 node --check，
  再跑 `tools/typecheck.mjs`；`package.json` 的 `check` 改为 `node ./tools/check-all.mjs`。
- 负向取证：造语法错 → exit 1；造 TS2304 → exit 1（报新增 1 个条目）；恢复后 exit 0。
- 基线 `--update-baseline` 重新冻结：仍 **0 条 / 0 处**（只改 updatedAt，单独一次提交）。
- 连带修：`work/system-check-script.test.mjs` 原来解析 package.json 的 `node --check` 列表 → 改为 import
  `collectCheckFiles()` 断言（3/3）。

### 3) 遗留清理：210 个死导入

- 主文件 3067 → **2784 行**（37 条整句 import 删除 + 25 条删多余绑定，共 210 个绑定）。
- 含 notes §7 点名的两处（`DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND`、`resolveSignEntryGate`）与 §14 记的「改动前就存在」的死导入。
- 口径：去掉 import 语句后按词边界统计使用数为 0；排除 spread（`...mergeAuthoritativeWaterDropSync`）；单引号 import 也纳入解析。

### 4) 9905 实机验证（同一天早些时候完成）

见 `docs/specs/2026-12-15-verify-9905-once/report.md`：一次 once 38 秒 exit 0；9905 不是回归玩家、无回归礼包可领。

### 4) 源码断言审计（阶段二清单第 5 项）

- 见 `source-assertion-audit.md`：43 个测试提交里只有大拆分本身「源码断言净减少」（diff 视角，用例数 222 逐条一致）；
  被删/改写的断言逐条看过——要么更严、要么换读取对象、要么是「读从未存在文档」的必红假断言；
  唯一放宽是 mail 模板数改下界（数据包会增删模板，有理由 + 下界兜底）。
- 29 条既有红逐条失败摘要也在该文件（全部是断言数字/顺序不匹配，非崩溃/装载失败）。

### 5) 遗留临时文件 / 一次性脚本（阶段二清单第 6 项）

- `git ls-files` 无 tmp/bak/一次性文件；`work/` 下无 `_`/`.tmp` 文件；`runtime/tmp` 813 个文件全在 gitignore（本地证据区，多份文档引用，不删）。
- 死导入 210 个已清（见上第 3 节）。

### 阶段二收尾

清单 1–6 项全部完成（第 7 项发请求收拢属阶段二点五，按约定不做）。
