# notes —— 答题类活动自动化研究（Draft）

Status: **Draft** ｜ 2026-12-09 ｜ quiz-research

本文件只记录**不确定点 / 风险 / 未验证项 / 复现索引**。结论见 [spec.md](spec.md)。

---

## 1. 未验证项（不得当结论用）

| # | 不确定点 | 现状 | 需要什么才能定论 |
|---|---|---|---|
| N1 | 灯谜（6701）/ 花游太空（7501）/ 反诈问答 当前是否处于活动期 | 活动 `bms`/`ems` 来自服务端同步包 `actTot.tmpMap`，**静态配置无任何时间字段**；`runtime/status/*/garden-status.json` 里也搜不到这三个活动 | 一次真实同步包，按 `ActCtrl.getPhase`（game.js @8202414）本地算 |
| N2 | 反诈问答 100 元宝是「一次性」还是「每日重置」 | 口径分歧：`docs/specs/2026-12-08-yuanbao-coverage/spec.md:173,197,210` 记「一次性」；`Red_antiFraud.logic_rwd@587838` 含 `DATE.equalsDay(..., rwdMgr.getMb(2).uTime)` 判断，倾向每日 | 观察 `c_rwd#2` 的 `uTime` 跨天行为（需账号） |
| N3 | 花游太空 `$reward=[[1735,10]]` 是单题发放还是阶段发放 | 客户端 UI 只用到 `$freeNum/$maxNum/$active/$cd`，`$reward` 未被 UI 直接消费 | 服务端返回结构 / 一次真实答题回包 |
| N4 | 灯谜答错后服务端是否换题 | `_onWrong` 后重新 `_initQuestion()` 仍读 `drawData.questionId`（客户端不换），服务端行为未见 | 一次真实答题回包 |
| N5 | `c_item[1735].change=[[11,300]]` 的确切含义（1 航天币 = 300 金币？还是 300 金币可兑 1？） | `change` 字段语义未在项目文档中定义 | 查 `work/` 里 `change` 字段的既有用法，或游戏内兑换商店实测 |
| N6 | 反诈问答 `GmCount` 扩展题通道是否在运营环境启用 | 代码默认 `Math.min(n.length, GmCount)`，正常为 0 | 同步包 `sys_antiFraudQA.ext` 实值 |

## 2. 已确认（可直接引用）

- 355 张表全量解码，题库 100% 在本地：`c_actLanternFestivalQuestion`(340行) / `c_actSpace`(65行) / `c_antiFraudQA`(11行)
- 服务端只下发 `questionId`，题干/选项/答案全部本地：`questionId` 全量 18 处，来源仅 `ext.spaceData.questionId` 与 `ext.drawData.questionId`
- 灯谜客户端 `console.log("--------  正确答案：...")` @5296597
- 灯谜时限 `$time=60` 秒、罚时 `$cd=15` 秒；花游太空无答题时限、罚时 `$cd=3` 秒
- 无「连错惩罚」逻辑
- `c_rchg` 元宝口径：¥6/63 元宝 ≈ ¥0.095/元宝
- 元宵福袋(1234) 元宝期望 0.2857 / 个（权重合计 2100）

## 3. 风险点

| 风险 | 说明 |
|---|---|
| R1 合规（高） | 「代玩家答题」性质属绕过玩法设计；反诈答题属规避风控教育。无协议原文可依，见 spec §4.3 |
| R2 配置漂移 | 本次激活版本 `35eb7`（355 表），与 `docs/specs/2026-12-08-yuanbao-coverage` 的 `fe15e`（270 表）已不同；`$reward` 已变（`[[1223,10]]` → `[[1234,1]]`）。任何基于旧文档的数字必须重解 |
| R3 选项打乱 | 灯谜 `_shuffleOptions` 打乱**显示**顺序，`optionId` 与 `answer` 映射不变。若将来做自动化，必须按 `optionStr` 反查，不能用界面序号 |
| R4 误伤其它改动 | 本次侦察发现 `work/experience-guard-state.mjs` 等 4 个文件在 `git status` 中显示 modified，**非本任务所为**（本任务只写 `docs/specs/2026-12-09-quiz-research/` 与 `runtime/tmp/quiz-research/`） |

## 4. 复现索引

脚本目录：`runtime/tmp/quiz-research/`（只读 `runtime/game-data`，不写业务文件）

```powershell
& bin\node\node.exe runtime\tmp\quiz-research\01-enumerate-tables.mjs   # 解密 355 表名
& bin\node\node.exe runtime\tmp\quiz-research\02-fields.mjs             # 全表字段 -> all-tables-fields.json
& bin\node\node.exe runtime\tmp\quiz-research\03-dump-quiz.mjs          # 三张题库表全量 -> quiz-tables-dump.json
& bin\node\node.exe runtime\tmp\quiz-research\04-meta.mjs               # `$time/$cd/$num/$reward`
& bin\node\node.exe runtime\tmp\quiz-research\13-value.mjs              # 元宝折算 + 福袋期望
```

产物：
- `runtime/tmp/quiz-research/tables.json`（355 表名 + 行数）
- `runtime/tmp/quiz-research/all-tables-fields.json`（全表字段名）
- `runtime/tmp/quiz-research/quiz-tables-dump.json`（340 + 65 + 11 行完整题库）
- `runtime/tmp/quiz-research/segments.txt`（game.js 三段原文摘录）

## 5. 文档缺口

按 AGENTS.md，Draft 目录应含 `tasks.md` / `acceptance.md` / `progress.md`。
本次为**研究任务**，结论未定（不建议做），故只出 `spec.md` + `notes.md`；
lead 确认方向后再补 `tasks.md`（P1 只读展示面板）与 `acceptance.md`。
