# （已取消）新会话交接提示词

> **状态：未启用。** 2026-12-09 用户改主意：「算了，dryrun 别停了，继续吧」——
> 由本会话的 dryrun-integrator 继续拆到底，不再开新会话。
>
> 这份留着当参考：它把当前工程状态、搬迁铁律、现成工具、验证基线、提交纪律都写全了，
> 以后要再交接给别人可以直接用（把「交接自检」那一节的期望行数改成当时的实际值即可）。

# 你的任务：把项目里最后两个超大文件拆完

## 0. 环境

- 仓库：`C:\Users\user\Apps\xjskp-sync-multi-next`
- Node **不在 PATH**，必须用绝对路径：`bin\node\node.exe`
- 分支：只有 `main`。**禁止 `git worktree`、禁止建分支**（用户明确要求过，历史上因此搞乱过仓库）
- 控制台服务跑在 43722 端口（pid 会变）。**不要启停它、不要连账号、不要跑 once、不要发游戏请求。**
- 项目守则：仓库根目录 `AGENTS.md`，**先读一遍**，尤其第 7 条（代码规模）、第 8 条（TDD）、第 18 条（本项目专属决策原则，含 18.10 单分支无工作树）。

## 1. 交接自检（第一步，不通过就停下报告，不许动手）

依次执行并把结果贴出来：

```
git log --oneline -3
git status --porcelain
bin\node\node.exe runtime/tmp/_measure.mjs work/inspect-garden-dryrun.mjs
```

**期望状态**：
- 最新提交是 `refactor(split): 全项目按功能拆分为单职责模块（第一批，纯搬迁）` 或更新；
- 未提交文件应该**只有 10 个左右**，且都在这份名单里：`package.json`、`work/system/package-green.mjs`、`work/inspect-garden-dryrun.mjs`、`work/automation-settings-*.mjs`、几个 `_head-*-probe.mjs`/`_t4-head-probe.mjs`、`work/system-identity.test.mjs`、`work/system/account-runtime-artifacts.mjs`、`work/system/setting-availability.test.mjs`、`work/cyclic-note-flow.test.mjs`；
- `work/inspect-garden-dryrun.mjs` 大约 **16052 行**（允许更少），**且 mtime 距离现在超过 10 分钟**（说明上一个会话的代理已经停手）。

**如果 mtime 在 10 分钟以内 → 说明还有别的进程在写这个文件，立刻停下报告，不要动手。**
**如果行数与期望差很多（比如还是 16636 行以上）→ 说明上一批没落完，先只读侦察再报告。**

另外必须确认这件事（上一个会话可能留下垃圾）：
```
ls work/_*.mjs      # 这些是别人的临时探针文件，确认后可以删（删前先 git status 确认是 ?? 未跟踪）
```

## 2. 你要开一个 goal，objective 写这个

```
把 work/inspect-garden-dryrun.mjs（约 16052 行）按业务域拆成单职责模块（目标 <=500 行/文件），
再拆 work/inspect-garden-cycle.test.mjs（17894 行，目标 <=700 行/文件）。

硬性约束：
1. 纯搬迁：只移动代码并补 export/import，绝不改逻辑、默认值、请求行为、文案；每搬一个模块，
   相关测试通过数必须与搬运前完全一致，少一条立刻回滚该模块；
2. 单分支、无工作树，全部在 main 上做；
3. 每批拆完立刻跑相关测试并当场提交（分批 commit，不攒成一次大提交）；
4. 搬迁中发现的原代码问题只记录到 docs/specs/2026-12-08-dryrun-split/notes.md，不顺手改；
5. 完成标准：dryrun 及其测试文件都不再有任何单个文件超过 500 / 700 行，
   且全量相关测试数字与拆分前一致（既有红不许增加）。
```

## 3. 已有的现成资料（**先读，别自己从头想**）

| 文件 | 内容 |
| --- | --- |
| `docs/specs/2026-12-08-dryrun-split/step2-boundaries.md` | **14 批业务域拆分边界清单**（模块名 + 行范围 + 依赖方向），已由上一个会话做过只读侦察并用「域间引用次数」证明无反向依赖 |
| `docs/specs/2026-12-08-dryrun-split/notes.md` | 事故教训 + 搬迁方法 + 已有结论（水车 flush 非法值已结案等） |
| `docs/specs/2026-12-08-dryrun-split/progress.md` | 已完成部分 |
| `docs/specs/2026-12-09-project-slim-modules/spec.md` | 拆分总方案 |
| `docs/specs/2026-12-09-project-slim-modules/progress.md` | 全项目拆分总账（今天已拆完 35 个超大文件，含方法沉淀） |

## 4. 现成工具（上一个会话做好并验证过的，**直接用**）

| 命令 | 作用 |
| --- | --- |
| `bin\node\node.exe runtime/tmp/_measure.mjs <文件>` | 输出 `bytes/chars/lines/crlf/sha256`。**每次写文件前后各跑一次** |
| `bin\node\node.exe runtime/tmp/_audit.mjs` | 全项目超限文件清单（业务 >500 / 测试 >700） |
| `bin\node\node.exe runtime/tmp/_missing2.mjs` | 扫「新模块引用了某个名字但本文件既没定义也没 import」——**今天靠它抓到 7 个真 bug**。有假阳性（注释、方法简写、解构参数），**逐条判断** |
| `bin\node\node.exe runtime/tmp/merge-pkg.mjs` | 从打包清单出发递归追相对 import 做闭包，**自动补全** `work/system/package-green.mjs` 的 WORK_FILES 与 `package.json` 的 check。幂等，随便跑 |
| `bin\node\node.exe runtime/tmp/_testlist.mjs` | 列出除大集成测试外的所有测试文件路径 |

## 5. 搬迁铁律（**血泪教训，每条都踩过**）

1. **绝对不许用「数大括号」定位代码块** —— 上一个会话因此把 1.7 万行砍成 2245 行。
   只许用**唯一字符串锚点整段匹配**，先断言 `source.split(anchor).length - 1 === 1`。
2. **写文件流程固定五步**：
   ① 算死值 `新行数 = 旧行数 - 搬走行数 + 保留行数`；
   ② 写临时文件；③ `node --check`；④ **断言行数 == 死值，差一行立即中止**；⑤ `fs.renameSync` 原子替换。
   第一批靠这套机制**自动回滚了 4 次错误**，一次都没把坏东西留在文件里。
3. **逐字校验证明不了「需要搬的都搬了」**。今天 7 个 bug 全是「函数搬走了，但它体内按名字调用的别的函数在新作用域不存在」。
   **每搬完一批立刻跑 `_missing2.mjs`。**
4. **搬前先 grep「谁从这个文件 import 了要搬的符号」**，被外部 import 的必须在原文件**保留再导出**。
5. **量中文文件行数不能用 PowerShell 的 `(Get-Content).Count`**（会少算，实测少算 237 行）。只用 `_measure.mjs`。
6. **换文件做对照实验期间禁止跑测试**（曾得出「33 通过 / 105 失败」这种物理上不成立的结果）。做 HEAD 对照要用单文件副本放 `runtime/tmp/`，**用完立刻删**，**绝不许在 `work/` 下留实验副本**。

## 6. 验证纪律（防止跑一晚上没结果）

**绝对不要跑 `node --test work/`** ——里面有个 17894 行的大集成测试，跑一次 45 分钟起。

用这个基线对照（今天实测，全部是**仓库既有红**，不许把它当回归，也不许试图修）：

| 测试 | 基线 |
| --- | --- |
| `--test-name-pattern=runGardenCycle work/inspect-garden-cycle.test.mjs` | **138 tests / 120 pass / 18 fail** |
| `time-authority-order-actions` 系列（现已拆成 2 个文件） | 合计 **19 / 8 pass / 11 fail** |
| `work/system-experience-guard-view.test.mjs` | 2 条红（视图多返回 settlementUncertain，测试未同步） |
| `work/system-entrypoint-scripts.test.mjs` | 1 条红（`reset-auto-plant-secrets.cmd` 本身就是 LF） |
| `work/system-queue-dashboard-view.test.mjs` 系列 | 1 条红（仓库缺一个 docs 文件） |

每搬完一批至少跑：`_missing2.mjs` + `runtime-artifact-baseline.test.mjs`（**必须 4/4**）+ `system-package-plan.test.mjs`（合并后必须 7/7）+ 该批涉及的模块测试。

## 7. 提交纪律

- **每批拆完立刻提交**，别攒。commit message 用 `refactor(dryrun): 拆出 <模块名>（纯搬迁）`。
- 提交前 `bin\node\node.exe runtime/tmp/merge-pkg.mjs` 一次。
- **不许 `git push`**（项目守则明确禁止自动推送）。

## 8. 汇报给用户的方式（重要）

用户的原话要求：**「用 80 岁的老奶奶也能听懂的话来汇报」「能不能不要给我用内部变量代表一个事物？」**

- 说人话；技术名字放括号里当补充，不要用变量名当主语；
- **如实报失败与超限**，不粉饰；推翻自己旧结论要明确说「之前说的 X 是错的」；
- 每个「完成」都要给可复核证据（文件路径 / 测试通过数 / 行数前后对比）。

## 9. 最后一步：拆那个 17894 行的测试文件

`work/inspect-garden-cycle.test.mjs` 比源码还大。按业务域拆成多个 `.test.mjs`。
**注意**：里面有一批「按 dryrun 源码文本做正则断言」的用例，你拆 dryrun 源码时它们会失效。
处理原则（今天已验证可行，仓库里有两个现成先例）：
- **允许**改「读哪个文件 / 把几个文件拼起来读」；
- **禁止**改断言内容、放宽断言、加 skip；
- 先例：`work/fixtures/public-source-bundle.mjs`（拼接源夹具）、`work/runtime-artifact-baseline.test.mjs` 第 38 条（双文件断言）。

## 10. 一句话总结你的活儿

把 `work/inspect-garden-dryrun.mjs`（16052 行）和它的测试（17894 行）拆成几十个小模块，
**只搬家、不改逻辑**，每批验完就提交，最后全项目没有一个业务文件超 500 行、没有测试文件超 700 行。