# 拆分过程中的「原代码问题」记录

> 规则：搬迁过程中**只记录、不修改**。每条都要先证原设计意图（AGENTS.md §18.4）才允许动。
> 记录人：dryrun-integrator；汇总：lead。

## 1. 水车 flush 窗口的兜底语义偏「静默兜底」

- **位置**：原 `work/inspect-garden-dryrun.mjs` 的 `getWaterwheelFlushBeforeResetMinutes`，现 `work/garden-action-time.mjs`
- **现象**：`raw === undefined || raw === ""` → 90；`Number.isFinite(value) && value >= 0` → 用 value；**其它一律 90**。
  也就是把配置设成 `-5` 或 `abc` 会**静默变成 90**，而不是 `0` 或不生效。
- **为什么没改**：这个窗口决定「水车什么时候 flush，水滴会不会白白浪费」，改语义要先证原意。
- **待办**：查 `work/inspect-garden-dryrun.test.mjs` 里有没有对非法值的既有断言；有就说明是刻意设计。

## 2. `getMinutesUntilDailyReset` 用本地时区算 0 点

- **位置**：同上，现 `work/garden-action-time.mjs`
- **现象**：用 `setHours(24,0,0,0)`（本地时区），注释说「水桶每日 0 点重置」——服务端重置是北京时间 0 点。
- **实测本机**：`Intl.DateTimeFormat().resolvedOptions().timeZone` = `Asia/Shanghai`，`getTimezoneOffset()` = -480，`TZ` 环境变量未设。
  ⇒ **本机当前无问题**。
- **风险**：若进程在别的时区跑（换机器 / 设了 `TZ` / 云端部署），窗口会算错。
- **为什么不改**：改「本地时间 → 固定 +08:00」属于行为变更，需要先确认现有测试是否依赖本地时区（`time-authority-*` 系列可能用了假时钟）。

## 3. 搬迁暴露的引用完整性问题（已处理，非 bug）

- 抽出后 8 个私有函数需要补 `export`，否则 dryrun 里 import 报 `does not provide an export named`。
- `getResourceActionNowMs` 原本是 dryrun 里唯一带 `export` 的时钟函数，且被 `work/time-authority-order-actions.test.mjs` **从 dryrun 里直接 import**。
  ⇒ 搬迁后在 dryrun 的 `export { ... }` 块里**保留再导出**，对外接口不变。
- **结论**：以后搬任何模块，都要先 grep 一遍「谁从 dryrun import 了它」，再决定要不要保留再导出。

## 4. 搬迁工具绝不能数括号（真实事故记录）

**事故**：搬 `garden-item-utils.mjs` 时，我用「逐字符数 `{` / `}` 找函数结尾」的脚本定位代码块。
目标函数 `getStructuredRequestError` 里有一行 `const message = err?.message || String(err || "")` 之后是
`message.indexOf("{")` —— **字符串字面量里的 `{` 被当成真括号**，配对从此错位，
脚本把 `work/inspect-garden-dryrun.mjs` 从 17598 行**砍到 2245 行**并写盘。

**怎么发现的**：写完立刻跑 `node --check` 通过（因为截断处恰好在语法边界），
但紧接着的测试全部报错、`import` 只拿到 1 个导出 —— 才发现行数荒唐。
**教训：语法检查通过 ≠ 文件完整**。

**恢复**：`git checkout -- work/inspect-garden-dryrun.mjs` 回到 HEAD（17446 行），
再把当天合的两个 patch（level-guard-relax 14 hunk / art-first-share 6 段）逐条重放，
按标识符出现次数复核（见 §5）。**零数据丢失**。

**从那天起的强制流程（五步，一步都不能省）**：

1. **备份**：`fs.copyFileSync(dryrun, "runtime/tmp/dryrun-backup-<yyyymmdd-hhmmss>.mjs")`，并断言备份与源逐字节相同；
2. **精确锚点整段匹配**：把要动的整段原文逐字写进脚本，`assert(src.split(block).length === 2)`（出现且只出现一次）；
   **禁止数括号、禁止按行号猜边界**；
3. **写临时文件 + 死值断言**：先写 `runtime/tmp/dryrun.new.mjs`，对它跑 `node --check`，
   再断言 `实测行数 === 预期行数`（预期值是「上一次实测 − 搬走行数 + 新增 import 行数」算出的**写死的数字**，
   差 1 行就中止并回滚）；
4. **原子替换**：`fs.renameSync(tmp, dryrun)`；
5. **立刻复验**：`runtime/tmp/_measure.mjs` 重新量 bytes/chars/lines/sha256，跑该模块相关测试，报「预期 vs 实际」。

**行数测量口径（本项目已因此吵过一次）**：

- **必须**用 `bin\node\node.exe runtime/tmp/_measure.mjs <文件>`，它的 `lines` 是 `wc -l` 口径（数换行符）；
- **禁止**用 PowerShell `(Get-Content $f).Count` —— 它按非 UTF-8 解码，中文双字节会把紧跟的换行吞掉，
  实测同一个文件少算 237 行；
- `bytes` 与 `chars` 是两个不同数字（中文 1 字 = 3 字节），报「字节」时不要报字符数。

## 5. 拆分进度（第一批）

| 模块 | 声明数 | 行数（模块） | 状态 |
| --- | ---: | ---: | --- |
| garden-resource-status.mjs | 6 | 36 | ⏳ |
| garden-item-utils.mjs | 10（7 + 3 内部辅助） | 132 | ✅ 已搬并回归 |
| garden-action-time.mjs | 9 | 131 | ✅ 已搬并回归 |
| garden-plant-context.mjs | 1 | 206 | ⏳ |

第二批（等新功能接线全部完成后才动）：`automation-errors.mjs`(16/240) / `game-protocol-codec.mjs`(15/198) / `game-protocol-gateway.mjs`
