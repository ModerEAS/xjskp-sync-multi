# 进度记录：522.0.8 → 522.0.15

日期：2026-12-09
当前任务：T10 已完成，T11 进行中

## 2026-12-09 01:10 ~ 02:00

### 已执行

1. **版本查询**（profile 2088422287159905）：
   ```
   appVersion  = 522.0.15
   packageUrl  = .../LUEuSbwcQPAAAAAAgDAAAAgAegz7AQBr
   ```
   上次记录是 522.0.14，**官方已推进一格**。

2. **包取证**：下载并解包到 `runtime/tmp/official-522.0.15/extract`
   - 包 3,079,601 B，sha256 `43587874…`
   - `tar/game.js` 11,632,140 B，sha256 `58710477…`
   - resource config `assets/resources/config.5447a.json` → g-data token `35eb7`

3. **代码面 diff**（522.0.8 / 522.0.14 / 522.0.15 三份真实包）：
   - `gs.*.*` 接口 772 → 772，**0 增 / 0 删 / 0 改名 / 0 次数变化**
   - DS schema 1,546 → 1,546，**0 增 / 0 删**
   - 0.14 → 0.15 的 `game.js`：27 hunk / 净 +413 B，全部是资源 hash、版本常量、
     NPC 站点门控、NPC 皮肤 60113 特判、`judge_npc_count` 新手引导

4. **配置面 diff**：
   - 0.14 → 0.15：只有 `c_guide` 3 行（`judge_npc_count:1,12`）
   - 0.8 → 0.15：9 张表（c_flower / c_flowerVase / c_guide / c_help / c_item / c_npc /
     c_npcDialog / c_npcPlot / c_rwd），全部与自动化无关
   - 自动化强相关表（c_share / c_orderFlower / c_benefitBox / c_task_dly / c_waterwheel /
     c_gameCfg / c_actCyclicNote / c_actCyclicStory / c_sign / c_mail）**零变化**

5. **活动面**：`c_act*` 113 张表，表集合与行数 0.14 → 0.15 完全一致，无新增、无下架、
   无达到归档判据的活动。

6. **修 reference 接口误判**（T5）：
   - 先写回归测试（`reference-only contract interfaces never count as unverified`）→ 红；
   - `auditGameCodeCompatibility` 增 `options.referenceInterfaces` 过滤；
   - `game-release-candidate-sync.mjs` 传入契约的 reference 列表；
   - 复跑 → 绿；三版本 9 组互比全部 compatible。

7. **修 guestNpcIdList 契约噪音**（T6）：
   - 先写回归测试（正向 + "未登记新增字段仍报错"反向）→ 红；
   - 契约条目增 `ignoredArgKeys`，两个顾客单接口登记 `["guestNpcIdList"]`；
   - 复跑 → 绿；三份真实包的 contract 审计均 0 reasons。

8. **换掉陈旧数据基线**（T7）：
   - 落盘 `work/g-data.7eb77.text`（7,551,174 B / 355 表 / 45,009 行）与
     `work/resources-config-f80f3.json`；
   - 提交 bundle `7eb77`（sourceCodeVersion 522.0.8）并写 active 指针；
   - `7eb77 → 35eb7` 审计：**compatible，0 reasons，17/17 loader 通过**；
   - 原先 13 条 `missing-field:c_item.name1` 假失败消失。

9. **升级本地包与版本状态**（T8）：
   - `work/game-pkg-latest` 全量替换为 522.0.15；
   - `work/game-pkg-2021004163668677-latest.bin`、`work/latest-game-info.json` 刷新；
   - `work/g-data.35eb7.text`、`work/resources-config-5447a.json` 落盘；
   - 代码 bundle `522.0.15-587104770c06`、数据 bundle `35eb7`、
     联合指针 `522.0.15-587104770c06--35eb7`；
   - 控制台 `/api/system/game-version` → local=remote=522.0.15、`reviewStatus=current`。

10. **更新受基线影响的测试夹具**（T9）：
    - `experience-settlement.test.mjs`：`flowerArts.size` 1,446 → 1,724（陈旧基线 → 真实基线）；
      未知花样例 23700 → 23900（23700 在 522.0.8 就已存在）；
    - 复跑 28/28 通过。

11. **回归门禁**（T10）：见 [acceptance.md](acceptance.md)，104/104 + 203/203 全绿。

### 已修改文件

- `work/game-code-compatibility.mjs`（referenceInterfaces 过滤）
- `work/game-code-compatibility.test.mjs`（回归测试）
- `work/game-release-candidate-sync.mjs`（传入 referenceInterfaces）
- `work/automation-game-contract.mjs`（ignoredArgKeys + 两个顾客单接口登记）
- `work/automation-game-contract.test.mjs`（回归测试）
- `work/experience-settlement.test.mjs`（夹具对齐真实基线）
- `work/g-data.7eb77.text`、`work/resources-config-f80f3.json`（新增基线数据）
- `work/g-data.35eb7.text`、`work/resources-config-5447a.json`（新增 522.0.15 数据）
- `work/game-pkg-latest/*`、`work/game-pkg-2021004163668677-latest.bin`（522.0.15 包）
- `work/latest-game-info.json`（522.0.15）

### 已运行命令

```
.\bin\node\node.exe .\work\query-official-game-version.mjs
.\bin\node\node.exe runtime\tmp\official-522.0.15\fetch.mjs
.\bin\node\node.exe runtime\tmp\official-522.0.15\download-gdata.mjs
.\bin\node\node.exe --max-old-space-size=6144 runtime\tmp\official-522.0.15\iface-diff.mjs
.\bin\node\node.exe --max-old-space-size=6144 runtime\tmp\official-522.0.15\analyze-diff-0815.mjs
.\bin\node\node.exe --max-old-space-size=6144 runtime\tmp\official-522.0.15\hunk-diff2.mjs
.\bin\node\node.exe --max-old-space-size=6144 runtime\tmp\official-522.0.15\promote.mjs
.\bin\node\node.exe --test <兼容门 7 文件> / <版本链路 14 文件> / <业务回归 5 文件>
```

### 当前结论

522.0.15 对自动化是**兼容**版本（协议面与自动化相关配置面零变化），
本地包、本地数据基线、控制台版本状态已全部刷新到 522.0.15。

12. **受控重启控制台并刷新数据状态**：
    - 原进程（PID 22440）加载的是修复前的模块，导致"数据版本"仍显示历史失败记录；
    - `POST /api/system/stop` 优雅停止 → 受管后台任务启动 `server.mjs --port=43722`
      （jobId `pwsh-becba7ddcd82499a`，新 pid 13660，`lifecycle=ready`）；
    - 重新 `POST /api/system/game-data/sync` → **HTTP 200**：
      `compatibilityStatus=compatible`、`syncStatus=latest`、`loaderCount=17`、`lastError=null`；
    - 界面右上角：代码版本 = 已是最新，数据版本 = 最新。

13. **提交并推送**（T11）：
    - `0a7eec9 chore(gamedata): 游戏包与本地基线升级到 522.0.15`；
    - `git ls-remote origin main` = `0a7eec97dfc3ec250f0f5e235f6ac67d62369147`（与本地一致）。

### 当前结论（最终）

522.0.15 对自动化是**兼容**版本；本地包、本地数据基线、控制台代码/数据版本状态已全部
刷新到 522.0.15，界面显示"已是最新 / 最新"。门禁噪音（reference 接口误判、guestNpcIdList
契约噪音、陈旧数据基线）已修复并加回归测试。

### 下一步

- 无待办。后续每日巡检只需对比新版本；若官方再推版本，按本目录口径复跑即可。
- 建议（独立需求）：把 `static-config-path.mjs` 的"按 token 取最大"兜底改为缺失即报错，
  避免将来再出现"陈旧数据被当成基线"。
