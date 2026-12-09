# 答题类活动自动化研究（题库位置 / 是否接 LLM / 收益 / 合规）

Status: **Draft**
日期：2026-12-09
作者：quiz-research（子代理，只读侦察）
范围：只读。未改 `work/` 源码、未 git、未连账号、未碰 43722 控制台、未跑 once。

---

## 0. 结论先行（三选一）

> ### ✅ **题在本地 → 查表，不需要 LLM**
>
> 三个带「题目+答案」的配置表全部实解成功，**题干、选项、正确答案 100% 在本地静态配置里**。
> 服务端只下发一个 `questionId`（题号），客户端拿题号去本地表取题、本地判对错。
> 因此：**零延迟、零成本、100% 正确率**，引入 LLM 在任何维度上都没有收益，只有额外错误率和合规风险。
>
> **但结论（能不能做）≠ 建议（该不该做）**：第四问合规判断认为「代玩家答题」性质属灰色到作弊，
> 反诈答题尤其；**建议不实现自动答题**，最多做「本地题库只读查询面板」。

---

## 1. 第一问（最关键）：题库是不是就在本地配置里？

### 1.1 扫描口径（实解，非估算）

所有数字由项目既有口径 **实解**，不是估算：

```js
// runtime/tmp/quiz-research/01~03-*.mjs
import { findLatestStaticConfigPath } from "../../../work/static-config-path.mjs";
import { decodeConfigRows, findConfigTable } from "../../../work/flower-level-config.mjs";
```

| 项 | 实解结果 |
|---|---|
| 激活配置路径 | `runtime/game-data/versions/35eb7/g-data.35eb7.text` |
| 文件大小 | 6,425,752 字符 |
| **表总数** | **355 张**（`Object.entries(config).length`，逐表解密表名） |
| 表名解密 | 复刻 `work/flower-level-config.mjs` 的 `decryptCharCodes` + `tableName`（`key = table.a`） |
| 行解码 | 直接调用项目函数 `decodeConfigRows(findConfigTable(cfg, name), name)` |

> 说明：`decodeConfigRows` 定义在 [work/flower-level-config.mjs](work/flower-level-config.mjs#L196)，
> 内部走 `normalizeTable` → `decodeFieldMap`（解 `table.m`）→ `decodeDataValue`（按 `id % 100` 行差 + 列哈希还原）→ `decryptCharCodes`（`colType 3/4` 字符/JSON 列解密）。
> 本报告全部数字都经过这条链路。

**扫描方法**：两步，避免只靠表名漏掉藏在其它表里的题库。

1. **按表名**：`question|quiz|answer|option|dati|timu|tiku|act` → 命中 **114 张**（其中 `c_act*` **113 张** + `c_liveActivity`），只有 3 张真带答案语义。
2. **按字段名**（更可靠）：把 355 张表全部解码，收集字段名，用 `^(que|ques|question|qid|qType|answer|ans|right|correct|option|opt|choices?|...)` 初筛 → **90 张候选**，逐张人工判定。

### 1.2 命中：3 张真题库表（+ 1 张非答题）

#### ① `c_actLanternFestivalQuestion` —— 灯游逐宵 / 元宵猜灯谜（tmpType **6701**）

| 项 | 实解 |
|---|---|
| 行数 | **340 行** = 339 题 + 1 meta 行（`id=-1`） |
| 字段 | `id`、`title`（题干）、`optionA` `optionB` `optionC` `optionD`、**`answer`（1~4）**、`group`（1/2/3 三组） |
| meta 行 | `{"$time":60,"$cd":15,"$num":10,"$reward":[[1234,1]],"id":-1}` |
| answer 分布 | 1→87、2→83、3→82、4→87（**均匀，无偏差**） |
| group 分布 | 1→115、2→113、3→111 |

样例行（实解，未编辑）：
```json
{"group":1,"title":"八十八(打一成语)？","optionA":"九死一生","optionB":"李代桃僵","optionC":"入木三分","optionD":"旗鼓相当","answer":3,"id":1}
{"group":1,"title":"素有\"瓷都\"之称的景德镇位于哪个省份?","optionA":"河南","optionB":"河北","optionC":"广东","optionD":"江西","answer":4,"id":5}
```

#### ② `c_actSpace` —— 花游太空 / 航天问答（tmpType **7501**，menuId **3024**）

| 项 | 实解 |
|---|---|
| 行数 | **65 行** = 64 题 + 1 meta 行 |
| 字段 | `id`、`title`、`optionA`~`optionD`、**`answer`（1~4）**（无 group） |
| meta 行 | `{"$maxNum":10,"$freeNum":5,"$active":60,"$cd":3,"$reward":[[1735,10]],"$change":[11,300],"id":-1}` |
| answer 分布 | 1→16、2→16、3→16、4→16（**完全均匀**） |

样例行（`c_actSpace` 的 `D.c_actSpace(id)` 返回解码后的中文）：
```json
{"title":"“夸父逐日”的故事中，夸父追逐的天体是什么？","optionA":"太阳","optionB":"月亮","optionC":"北斗星","optionD":"金星","answer":1,"id":1}
```

#### ③ `c_antiFraudQA` —— 反诈问答（系统功能 `sys_antiFraudQA`，非活动）

| 项 | 实解 |
|---|---|
| 行数 | **11 行** |
| 字段 | `id`、`title`、**`answerRight`（正确项文本）**、**`answerWrong`（干扰项文本，`|` 分隔多个）** |
| meta 行 | `{"$count":5,"$reward":[[1223,10]],"id":-1}` |

样例行：
```json
{"title":"好友私聊：“哈喽，你九个礼包码都拿了吗？加我微信我发你”，该行为属于以下哪种诈骗方式？","answerRight":"以福利/优惠为诱饵，引导前往第三方平台骗取个人信息","answerWrong":"感谢热心群众分享礼包码|官方私聊发放福利","id":1}
```

#### ④（排除）`c_actAnnivLetter` —— 52 行，有 `answer`/`quoteAnswer`/`inputTip`/`textLength`，但是**周年信件自由填空**，不是答题。

### 1.3 排除清单（看起来像、实际不是）

| 表 | 行数 | 排除理由 |
|---|---|---|
| `c_actAnnivLetter` | 52 | 周年信输入框，`answer` 是预期文本/枚举，无判分 |
| `c_actLightSpeakersExploreEvent` | 17 | `optionText1~3` 是**分支对话选项**，无正确答案字段 |
| `c_guide` / `c_guide_soft` | 497 / 158 | `option` 是新手引导分支 |
| `c_zooBubble` / `c_zooEvent` | 73 / 190 | 气泡文案 |
| `c_act2048` / `c_actElim` / `c_actCabinet` / `c_actDessert` | 12 / 25 / 45 / 12 | 小游戏分数门槛，无题 |
| `c_act*` 其余（抽奖/签到/合成等） | — | 字段里无 answer/option 语义 |

### 1.4 覆盖率：**100%（唯一例外见下）**

游戏里所有「选择类答题」的题目内容都在本地表，**服务端不下发题干**。
证据：`questionId` 在 `game.js` 全量出现 **18 次**，逐个检查取值来源，**只有两个来源**，都是服务端只给题号：

| 活动 | 题号来源（`game.js` 0-based 字符偏移） |
|---|---|
| 花游太空 | `@4251142` / `@4252643` / `@4248103` → `this._spaceData().questionId`（`ext.spaceData`） |
| 灯谜 | `@5295952` → `this._actCtrl.d.ext.drawData.questionId` |

例外（唯一，且概率为 0）：`c_antiFraudQA` 的 UI 会合并**服务端扩展题**：
```js
// @4193782 PAntiFraudQADlg._init
var r = e.gMgr.openCtrl.checkAndGetExt("sys_antiFraudQA");
for (var a in r) { var s = r[a]; if (!(s.length < 2)) {
  var c = s[0], l = s[1], p = s[2], d = s[3];
  n.push({ answerRight: l, answerWrong: p, title: c, weight: Number(d) });
}}
var _ = Number(r.GmCount[0]); _ = Math.min(n.length, _);
var h = this._rollQuestionWeight(_, n), u = o.length, f = i.$count;
// 本地取 $count - GmCount 题，其余由服务端 ext 补
for (var m = this._getRandomIdxLst(u, f - _), g = [], y = 0; y < m.length; y++) { ... }
```
`GmCount` 是 GM 配置位，正常运营为 0 → 本地 11 题覆盖 `$count=5` 全部。
即使非 0，扩展题的 `answerRight` 也在同一响应里明文给到，仍然可查表。

### 1.5 客户端读取链路 + game.js 偏移

`game.js` = `work/game-pkg-latest/tar/game.js`，11,605,655 字符（0-based 字符偏移口径）。

#### 花游太空（`ActSpaceCtrl` @8558xxx）

```js
// @8558750~8558865  接口定义（ActSpaceCtrl extends ActBaseCtrl）
n.prototype.beginQuestion = function(e, r, n, o) {
  this.request2("gs.actSpace.beginQuestion", { batchId: e, day: r }, n, o);
};
n.prototype.answerQuestion = function(e, r, n, o, a, s) {
  this.request2("gs.actSpace.answerQuestion", { batchId: e, day: r, questionId: n, optionId: o }, a, s);
};
// @8558609  每日可用次数
n.prototype.getTodayQuestionNum = function() {
  var n = ((r.d.ext||{}).spaceData||{}).flowerHarvestMap[今天] || 0;
  return Math.min(o.$freeNum + Math.floor(n / o.$active), o.$maxNum);   // min(5 + floor(收花/60), 10)
};
```

```js
// @4247927  PSpaceUI._updateQuesTion —— 本地取题（c_actSpace(a) 调用点 @4248144）
var a = i.questionId || 0, s = e.D.m_c_actSpace(), c = e.D.c_actSpace(a);   // ← 本地表！
var v = c.answer;
T.push({ id: a, answer: c.optionA, status: n.indexOf(1) > -1 ? (1 == v ? 2 : 1) : 0 });
//                                                  ^^^^^^^ 本地比对
```

```js
// @4251588  PSpaceUI.answerQuestion —— 提交后仍以本地表判对错
_.answerQuestion(l.d.batchId, d.day, a, i, function() {
  var r = e.D.c_actSpace(a);                    // ← 再次本地取答案
  if (r.answer == i) { o._leftTime = 1; ... }    // 答对：1 秒后自动下一题
  else { mo.MSG.show(4740); var h = e.D.m_c_actSpace(); o._errTime = h.$cd; ... }
});
```

#### 灯谜（`ActLanternFestival26Ctrl` @8613622）

```js
// @5295866  PActLanternFesQuestionUI._initQuestion —— 本地取题（c_actLanternFestivalQuestion(o) 调用点 @5295980）
var o = i.drawData && i.drawData.questionId;
if (this._cfg = e.D.c_actLanternFestivalQuestion(o), this._cfg) {   // ← 本地表！
  this._cfg.optionA && n.push({ optionId: 1, optionStr: this._cfg.optionA, answer: 0 });
  ...
  n = this._shuffleOptions(n);                                       // 显示顺序随机打乱
  this.setDataOnly({ _questionId: o, _optionList: n, _questionTxt: this._cfg.title,
                     _cdTime: this._mCfg.$time });                   // ← 60 秒倒计时
  for (...) { if (a.optionId == this._cfg.answer)
      console.log("--------  正确答案：" + a.optionStr); }            // @5296597 客户端打印答案
}
```

```js
// @5299429  PActLanternFesQuestionUI._tap_btn_answer —— 提交
e.gMgr.actLanternFestival26Ctrl.answer(
  { batchId: i._actCtrl.d.batchId, groupId: i.d.groupId,
    questionId: i.d._questionId, optionId: i._optionId },
  function (o) { /* 用返回的 $usrTot.oi.bi 判是否答对 */ });
```

> 注意：`_shuffleOptions` 只打乱**显示顺序**，`optionId` 仍指向原表选项、`answer` 仍指向原表序号，映射关系不变 → 查表依然 100% 可解。

#### 反诈问答（`usrExtraCtrl` @8594xxx）

```js
// @8595075 / @8595187  接口
r.prototype.updateAntiFraudQAStatus = function(e, r, n) { this.request2("gs.usrExtra.updateAntiFraudQAStatus", e, r, n); };
r.prototype.recvAntiFraudQARwd      = function(e, r, n) { this.request2("gs.usrExtra.recvAntiFraudQARwd", e, r, n); };
// @4195400 提交判定：_idx2select = {0:"a",1:"b",2:"c",3:"d"}，选对 isTrue 才允许 recv
```

### 1.6 第一问结论

> **题库在本地 → 根本不需要 LLM。** 查表即可，100% 正确、零延迟、零成本。
> 「部分在本地 / 服务端实时随机下发」两种情况**均不成立**（唯一扩展题通道 `GmCount` 连答案一起明文下发）。

---

## 2. 第二问：若必须 LLM，可行吗？

> ⚠️ 本节是**兜底论证**。由第一问已知不需要 LLM，本节逐项给数，用于证明「就算做了也不划算」。

### 2.1 `beginQuestion` → `answerQuestion` 的时限 / 超时后果

| 活动 | 时限 | 来源 | 超时后果 |
|---|---|---|---|
| **灯谜** | **60 秒/题** | `c_actLanternFestivalQuestion.$time=60`；UI `_cdTime: this._mCfg.$time`，`_answerTime = now + 1000*$time` | `_onInterval` 里 `e<0 && this._onWrong(!0)` → **判错** → 锁 `$cd=15` 秒 |
| **花游太空** | **无答题时限** | 未见任何答题倒计时；`_leftTime` 只用于「答对后 1 秒自动接下一题」 | 不适用 |
| **反诈问答** | **无时限** | 只有阅读/作答流程 | 不适用 |

额外约束（灯谜）：中途退出**不能重置计时**——`_onExit_b` 把剩余 `_cdTime` 存进 `gsStorage.actLanternFes_exitCdTime`，下次进入用它继续。

### 2.2 题目形态 / 能否完整读到

| 活动 | 形态 | 图片题 | 题干+选项能否完整读到 |
|---|---|---|---|
| 灯谜 | 4 选 1 单选（`optionA`~`optionD` + `answer` 1~4） | **无**（字段里无 icon/img） | **能，100%**（本地表；客户端甚至 `console.log` 正确答案） |
| 花游太空 | 4 选 1 单选 | **无** | **能，100%**（本地表） |
| 反诈问答 | 判断/单选，选项为中文文本（`answerRight` / `answerWrong` 按 `|` 拆分），UI 映射 a/b/c/d | **无** | **能，100%**（本地表） |

→ 不存在「只能靠理解图片/语义才能答」的题，**不存在 LLM 擅长而查表不能的题**。

### 2.3 LLM 延迟能否满足时限

- 灯谜 60 秒/题：任何模型都能满足（典型 1~5 秒）。**时限不是瓶颈。**
- 花游太空 / 反诈：无时限，更不是瓶颈。
- **真正的瓶颈是正确率**：查表 = 100%；LLM 即便 99% 也有因为「成语谜/游戏内知识题」这类题掉点（例：`"八十八(打一成语)？"`、`"公会竞赛个人积分超过1400可以获得的称号叫什么？"` 属于**游戏内私有知识**，通用模型答不对，只有本地表有）。→ **LLM 在这里是负收益。**

### 2.4 答错有惩罚吗

| 活动 | 单题答错惩罚 | 连错叠加惩罚 |
|---|---|---|
| **灯谜** | 锁 **15 秒**（`$cd`）；该题不计入「已答对」进度（`answerRightMap` 不增） | **未发现**任何连错累计/降级/清零逻辑 |
| **花游太空** | 锁 **3 秒**（`$cd`）；**并消耗 1 次每日答题机会**（`todayAnswerList` 记录已提交题号 → 答错也计入 `length`） | **未发现** |
| **反诈问答** | 答错不允许 `recv`，需重答（`_tap_btn_next` 仅在 `_isTrue` 时推进） | **未发现** |

→ 有「罚时」，**无「连错惩罚」**。也就是说答错只是拖慢，不会连坐扣奖励。
→ 但花游太空答错会烧掉每日次数（每日只 5~10 次），**代价是机会成本而不是扣钱**。

### 2.5 成本 vs 收益

若强行走 LLM（每期 30 题，题干 ~40 字 + 4 选项 ~40 字 + 输出 1 个数字 ≈ 600~800 token）：

| 项 | 数值 |
|---|---|
| 单次调用成本（Flash 级模型量级） | ≈ ¥0.0001 |
| 灯谜一期调用次数 | 30 题 → ≈ ¥0.003 |
| 需要新增的开发量 | 提示词工程 + 答案解析 + 失败重试 + 与 `optionId` 映射（`_shuffleOptions` 后必须按 `optionStr` 反查，不能用显示序号） |
| 查表方案成本 | **¥0**，代码量 ≈ 一次 `findConfigTable` + `Map` |
| 查表方案正确率 | **100%** |
| LLM 方案正确率 | 未知，游戏内私有知识题**预期显著低于 100%** |

> **结论：成本差异不是关键，关键是 LLM 把一件 100% 确定的事变成不确定。不值得。**

---

## 3. 第三问：收益值多少

### 3.1 元宝折算口径

`c_rchg` 中元宝（item id 1）售卖档实解：

| `c_rchg.id` | 人民币 | 元宝 | 单价 |
|---|---|---|---|
| 1 | ¥6 | 63 | **¥0.0952 / 元宝** |
| 2 | ¥30 | 330 | ¥0.0909 / 元宝 |
| 7 | ¥328 | 4002 | ¥0.0820 / 元宝 |
| 9 | ¥2998 | 29980 | ¥0.1000 / 元宝 |

→ 全文按 **1 元宝 ≈ ¥0.095** 折算（保守取首充档）。

### 3.2 三个答题点的收益

#### ① 灯谜（`c_actLanternFestivalQuestion`）

- 结构：3 组 × `$num=10` 题；每组**答对 10 题**开 1 箱，`$reward=[[1234,1]]`
- `c_item[1234]` = **元宵福袋**，开出：元宝 1~3 / 水滴 1~3 / 金币 1000~3000 / 加速卡 1~3 / 花坊币 1~3
- 实解权重：`items` 15 档，权重合计 **2100**
  - 元宝期望 = (1+2+3)×100 / 2100 = **0.2857 元宝 / 福袋**
  - 金币期望 = 238 金币 / 福袋
- 一期总收益 = 3 福袋 × 0.2857 ≈ **0.857 元宝 ≈ ¥0.081**

#### ② 花游太空（`c_actSpace`）

- 每日答题次数 = `min($freeNum=5 + floor(今日收花数/$active=60), $maxNum=10)` → **每日 5~10 次**
- 币种：`c_item[1735]` = **航天币**（`sType=7501`，活动兑换商店用）
- `$reward=[[1735,10]]`，`$change=[[11,300]]`（1 航天币折 300 金币口径，**未验证**是否为单题发放）
- 答对累计活动分数 → 阶段宝箱（`actTmpMgr` 的 `boxes`，分数门槛）
- **量级：每日 ≤ 0.02 元级，可忽略**

#### ③ 反诈问答（`c_antiFraudQA`）—— **这才是最大的一笔**

| 来源 | 实解 | 折元 |
|---|---|---|
| `c_gameCfg.$questionRwd` | `[[1,100]]` = **元宝 100** | **≈ ¥9.5** |
| `c_rwd#2` | `{"items":[[1,100]],"triggerByClient":1}` | 同上 |
| `c_rwd#3` | `{"items":[[1,2]],"triggerByClient":1}` | ≈ ¥0.19 |
| `c_antiFraudQA.$reward` | `[[1223,10]]` = 日常宝箱 ×10 → 期望 2.857 元宝 | ≈ ¥0.27 |

> ⚠️ **一次性还是每日？未验证，存在分歧**：
> - `docs/specs/2026-12-08-yuanbao-coverage/spec.md:173,197,210` 记为「**一次性**（100+4×25）」
> - 但 `Red_antiFraud.logic_rwd@587838` 含 `mo.DATE.equalsDay(mo.DATE.date(), rwdMgr.getMb(2).uTime)` 判断，**倾向每日重置**
> - 只读无法定论，需真实同步包/账号侧验证（本阶段禁止）。

### 3.3 收益结论

| 答题点 | 性质 | 单期/单日收益 | 值不值得做 |
|---|---|---|---|
| 灯谜 | 节日活动，一期一次 | **≈ ¥0.08** | ❌ 完全不值 |
| 花游太空 | 活动期每日 5~10 次 | **≈ ¥0.02/日级** | ❌ 完全不值 |
| 反诈问答 | 一次性或每日 | **≈ ¥9.5** | ⚠️ 值得，但**那是领奖问题，不是答题问题** |

**关键判断**：真正值钱的答题点（反诈 100 元宝）值钱在「领奖」，而答题只是前置条件；
一旦确认题库在本地，做的是「查表 → 答题 → 领奖」，技术上等价于一次配置读取，
**与「接 LLM」和「做答题 AI」毫无关系**。

---

## 4. 第四问：合规判断

### 4.1 为什么自动答题与自动领奖性质不同

| | 自动领奖 | 自动答题 |
|---|---|---|
| 玩家行为性质 | 服务端已判定「你符合条件」，客户端只是**取回** | 服务端等玩家**做判断**，客户端**替玩家做判断** |
| 绕过的东西 | 无（结果早已确定） | **玩法本身**（`$time` 60 秒限时 + `$cd` 罚时就是为「人类限时判断」设计的） |
| 是否制造虚假活跃 | 否 | **是**：答题活动的运营目的就是让玩家在活动里停留、参与 |
| 对其它玩家 | 无影响 | 可能影响排行榜/活动分配（灯谜按组进度、太空按分数阶段） |

**因此「自动答题」比「自动领奖」性质更重**，不能沿用「领奖是安全的」结论。

### 4.2 反诈答题是特例，性质最差

`c_antiFraudQA` 的存在目的是 **反诈教育**（`Red_antiFraud`、`sys_antiFraudQA`、`sys_preventScams`）。
脚本化 = 让「玩家已学习防骗知识」这个风控教育动作变成空转，**收益 100 元宝（≈¥9.5）**。
这一项即便技术上完全可行，**默认不应实现**。

### 4.3 协议依据：**不足，必须明说**

- 仓库内**没有**游戏《用户协议》/《服务条款》原文，搜索 `docs/` 仅有项目自拟口径。
- 项目内既有合规口径（可引用，但**不是游戏官方条款**）：
  - `docs/specs/2026-12-08-default-skip-audit/spec.md:147`：「绕过广告 = 广告主白付曝光费，违反平台规则与用户协议，账号可能被风控或封禁。**必须用户逐项显式开**」
  - `docs/specs/2026-12-07-video-browser-bridge/spec.md:315`：「模拟客户端属用户自担范围」
- **无法证明**「自动答题」被用户协议明文禁止，**也无法证明**被允许。
- 可以确定的事实：客户端没有反自动化校验（无验证码、无行为指纹、题号由服务端下发但答案本地可得），
  所以**技术上不会立刻失败**；但「技术可行」不等于「合规」。

### 4.4 合规结论

> **如实写：属灰色地带，倾向「作弊」。依据不足，不能宣称合规。**
>
> - 灯谜 / 花游太空：属于「绕过玩法设计」，收益极小（¥0.02~0.08），**风险收益比极差**。
> - 反诈问答：属于「规避风控教育」，性质最差，**不建议做**。
> - **唯一无风险形态**：把本地题库导出成**只读查询面板**（把题+正确答案展示给玩家/自己，由人手动点）。
>   这不代替任何判断，也不发任何请求，不构成自动化。

---

## 5. 建议

| 优先级 | 建议 | 理由 |
|---|---|---|
| **P0** | **不实现自动答题**。不引入 LLM。 | 题库在本地 → LLM 无收益；收益 ¥0.02~0.08；合规灰色 |
| P1 | 若用户仍想要：只做 **本地题库只读展示**（`c_actLanternFestivalQuestion` / `c_actSpace` / `c_antiFraudQA` 三表导出成可搜索 HTML，附正确答案） | 零请求、零风险、解决「不想自己查答案」的真实痛点 |
| P2 | 单独评估 **反诈问答 100 元宝**（≈¥9.5）的「一次性 vs 每日」 | 这是答题类里唯一值得的收益；但属于「领奖」范畴，且前置动作是答题 |
| P3 | 若最终仍要做答题自动化：**用查表，绝不用 LLM**。实现要点：`Map<questionId, {answer, optionStr}>`；灯谜必须按 `optionStr` 反查（`_shuffleOptions` 后显示序号 ≠ `optionId`） | 正确率 100%，无需模型 |

### 未验证清单（不能当作结论用）

1. 灯谜 / 花游太空 / 反诈 当前是否处于活动期（活动 `bms/ems` 来自服务端同步包，静态配置无时间字段；本阶段禁止连账号）
2. 反诈 100 元宝是「一次性」还是「每日重置」（`c_rwd#2` 口径分歧）
3. 花游太空 `$reward=[[1735,10]]` 是「单题发放」还是「阶段发放」
4. 灯谜答错后服务端是否换题（`_onWrong` 后重新 `_initQuestion` 仍读 `drawData.questionId`，服务端行为未见）
5. `c_actSpace.$active=60` 已确认是「每 60 朵花换 1 次机会」的计数阈值，**不是**题目时限
6. 复核差异：`docs/specs/2026-12-08-yuanbao-coverage/spec.md:197` 记 `c_actLanternFestivalQuestion.$reward=[[1223,10]]`，**本次实解为 `[[1234,1]]`** —— 配置版本已从 270 表（`fe15e`）更新到 355 表（`35eb7`），以本次实解为准

---

## 6. 复现（只读脚本）

全部脚本在 `runtime/tmp/quiz-research/`，仅读 `runtime/game-data`，不写业务文件：

| 脚本 | 作用 |
|---|---|
| `01-enumerate-tables.mjs` | 解密 355 张表名 + 行数 |
| `02-fields.mjs` | 全表解码，导出字段名（`all-tables-fields.json`） |
| `03-dump-quiz.mjs` | 三张题库表完整 dump（`quiz-tables-dump.json`） |
| `04-meta.mjs` | 题库表 meta 行（`$time/$cd/$num/$reward`） |
| `05~21-*.mjs` | game.js 偏移取证（接口、判定、罚时、倒计时、console 打印、精确偏移） |
| `20-counts.mjs` | 复核表数量口径（355 表 / 113 张 `c_act*`） |
| `13-value.mjs` | 元宝折算 + 福袋期望 |

```powershell
& bin\node\node.exe runtime\tmp\quiz-research\01-enumerate-tables.mjs
& bin\node\node.exe runtime\tmp\quiz-research\03-dump-quiz.mjs
```

---

## 附录 A：game.js 精确偏移表（0-based 字符偏移，实解）

文件：`work/game-pkg-latest/tar/game.js`（11,605,655 字符）

| 符号 | 偏移 |
|---|---|
| `PActLanternFesQuestionUI._initQuestion` | `@5295866` |
| ↳ `D.c_actLanternFestivalQuestion(o)` 调用点 | `@5295980` |
| ↳ 客户端 `console.log("--------  正确答案："…)` | `@5296597` |
| `PActLanternFesQuestionUI._onInterval`（60s 倒计时） | `@5297276` |
| `PActLanternFesQuestionUI._onWrong`（15s 罚时写入） | `@5298587` |
| `PActLanternFesQuestionUI._tap_btn_answer`（提交） | `@5299429` |
| `ActLanternFestival26Ctrl` | `@8613622` |
| `PSpaceUI._updateQuesTion` | `@4247927` |
| ↳ `D.c_actSpace(a)` 调用点 | `@4248144` |
| `PSpaceUI.answerQuestion`（`r.answer == i` 本地判定） | `@4251588` |
| `ActSpaceCtrl` / `beginQuestion` / `answerQuestion` | `@8558xxx` / `@8558703` / `@8558865` |
| `usrExtra.updateAntiFraudQAStatus` | `@8595075` |
| `usrExtra.recvAntiFraudQARwd` | `@8595187` |
| `PAntiFraudQADlg._init`（本地题库 + `GmCount` 扩展） | `@4193782` |

## 7. 待 lead 确认

1. 是否接受「不做自动答题、只做本地题库只读展示」的 P1 方案？
2. 反诈问答 100 元宝的「一次性 vs 每日」是否值得单独开一个只读/实测需求去验证？
3. `tasks.md` / `acceptance.md` / `progress.md` 待结论确认后再补（当前 Draft 只覆盖研究）。
