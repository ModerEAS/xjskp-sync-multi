# DI 化 NOTES

## 1. 命名风险：`automationState` 与主文件的 `refreshCycleState` 无关（2026-12-09 DI-1）

- **发现**：lead 复核时指出，主文件里早就有一个局部函数 `refreshCycleState`（作用是「刷新同步数据」，
  `const refreshCycleState = async (errorStep, currentSyncValue, fn) => runCycleStep(...)`，被调用 **10 次**），
  而 spec 里原本把我新建的状态对象叫 `cycleState` —— **两者只差一个词，语义完全无关**。
  将来极容易改错：有人在 `refreshCycleState` 里以为手上有 state，或者反过来。
- **决定：改名**（不是加注释了事）。成本对比：改名前只有 3 处引用；DI-2 到 DI-6 做完会变成几十处；
  而 `refreshCycleState` 在主文件里是 11 处（1 定义 + 10 调用），是高频名字，越晚改越贵。
- **改成了**：
  - 模块 `work/automation-state.mjs`（原 `cycle-state.mjs`，已删）
  - 工厂 `createAutomationState()`（原 `createCycleState()`）
  - 实例 `automationState`（原 `cycleState`），仍在主文件模块求值期创建一次
  - 类型 `AutomationState`（原 `CycleState`）
- **两个新文件头部都写了「与 refreshCycleState 无关」的说明**（`automation-state.mjs` 与 `benefit-box-line.mjs`）。
- **改名后复核**：主文件里 `cycleState` / `CycleState` / `cycle-state.mjs` 精确匹配 **0 处残留**；
  `refreshCycleState` 仍是 **11 处**（1 定义 + 10 调用），未受影响。
- **教训**：给状态对象起名时，先 grep 一遍主文件里已有的近似名。`state` 这个词在主文件里已经很多了。

## 2. 测试夹具的响应形状（DI-1 写用例时踩到）

- `requestSync` 内部用 `washResponse(raw)` 解析响应，而 `washResponse` 读的是**协议原始形状** `{ v, d, m }`，
  **不是** `{ value, dsName }`。第一版用例写的是 `{ dsName: "G.ISyncData", value: sync }`，
  结果 `washResponse` 拿到的 `value` 是 `undefined` ⇒ 同步包没更新 ⇒ 同一轮里宝箱反复可领，用例红。
- **正确写法**：`{ v: sync }`（需要 dsName 时加 `d`，需要错误时加 `m`）。已在用例里加注释说明。
- 这个坑以前在别处也踩过（`collection-state.test.mjs` 等用的是 `{ value: ... }`，因为它们测的是纯函数、
  自己解析响应；一旦走到 `requestSync` 就必须用协议原始形状）。

## 3. 写回型状态不能解构（DI-2 每日任务）

- `benefitBoxFailureUntil`、`orderMilestoneFailureUntil` 只被 Map 的 `get/set/delete` 方法读写，
  所以 `const { xxxFailureUntil } = state;` 解构是安全的（拿到的是 Map 引用）。
- 但 `dailyTaskEnterAttemptAtMs` 是**一个数字**，函数里既有读也有**整体赋值**。
  写成 `const { dailyTaskEnterAttemptAtMs } = state;` 会让后面的写回变成「给常量赋值」⇒ 运行期 TypeError。
- **正确写法**：只有需要写回的字段保留完整路径 `state.dailyTaskEnterAttemptAtMs`，其余照常解构。
- 代价是这一批的差异行数从 1 变成 4（签名 + 1 行解构 + 读改 1 行 + 写改 1 行）。
- **给后续 DI 批的判据**：搬状态前先问一句「函数里会不会**整体赋值**这个字段」。
  会 ⇒ 保留 `state.x` 全路径；不会（只调方法）⇒ 可以解构。两种都符合「只改取状态的方式、不改逻辑」。

## 4. DI-2 里发现但不改的原设计（§18.4 记录）

- **每日任务面板进入失败不写冷却**：`catch` 里只 `console.log({ step: "dailyTaskEnterFailed" })`，
  回写 `state.dailyTaskEnterAttemptAtMs` 早在发请求**之前**就做了，所以下一轮只靠 5 分钟节流挡，
  没有 10 分钟冷却。看起来像漏写，但改它等于改请求频率 ⇒ 属于行为改造，不是搬迁。**本批只记录，不改。**
- **里程碑失败冷却只在「领取」失败时写**，进面板失败不写（同上道理，同一次调用里进面板失败会直接走 `entered=false` 分支）。
- 两处都建议在后续「请求纪律」专项任务里单独评估，别塞进 DI 批。

## 5. 第 5 条硬规矩：状态按「在函数里怎么被用」分五类，取用方式不同（DI-3）

lead 在 DI-3 开工前提醒「五个工厂单例不是 Map 也不是数字，先搞清形状再决定解构还是全路径」。
实测下来，光看「工厂返回什么」还不够，**关键是看这只东西在函数体里怎么被用**：

| 在函数里的用法 | 例子 | 取用方式 | 差异行数 |
| --- | --- | --- | ---: |
| 只调它的方法（`get/set/delete`、`isBlocked/markFailure/clear`） | `benefitBoxFailureUntil`、`orderMilestoneFailureUntil`、`dailyTaskFailureUntil` | `const { x } = state;` 解构 | 1 |
| 同上，但工厂返回的是**带方法的普通对象**（方法用闭包里的 Map，不依赖 this） | `mailFailureCooldown` | 解构也可，方法一起搬走 | 2（多一行签名） |
| **整只透传给下游**（`tracker: XXX`） | 三个 `createXxxClaimTracker()` | 解构成局部量再传，或直接 `state.x`，两者等价 | 4 |
| **整体赋值**（`x = now;`） | `dailyTaskEnterAttemptAtMs` | 必须全路径 `state.x`，解构会变成给常量赋值 ⇒ TypeError | 4 |
| **`.value` 盒子**（`{ value: false }`） | `VIDEO_ORDER_PATH_B_WARNED` | 保留盒子，写 `state.x.value` | 3 |

**特别提醒**：`createMailFailureCooldown()` 返回的对象带 `get size()` 与三个方法，看起来像「不能用解构的类实例」。
实际上可以解构 —— 它是个普通对象字面量，方法用闭包变量 `until`，不依赖 `this`。
**判断标准是「方法体里有没有 `this`」，不是「有没有方法」。** 本项目的五个工厂全是闭包式，都没有 `this`。

## 6. 取状态必须放在 try 外面（DI-3 签到线发现的坑）

- `claimDailySignOnce` / `claimLevelRewardsOnce` / `claimTaskExtraRewardsOnce` / `claimCollectionTiersOnce`
  这四个薄壳函数**整个函数体包在 `try/catch` 里**，catch 里只打日志并 `return null`。
- 如果把取状态写成 `tracker: state.xxx` 放在 `runXxxRound({...})` 的实参里，那么
  **漏传 state 的 TypeError 会被自己的 catch 吞掉**，表现为「每周期记一条失败日志、返回 null」，
  静默空转 —— 正是 DI 第 2 条硬规矩（漏传必须当场炸）要防的情况。
- **正确做法**：把 `const ... = state.xxx;` 挪到 `try {` 之前。求值顺序不变（都发生在第一次请求之前），
  只是把「读状态」从 catch 的保护范围里挪出来。
- 本批四个薄壳都这么改，签到线因此差异 4 行（比邮件线的 2 行多两行），这是**必要的**，不是没必要的啰嗦。

## 7. DI-3 里发现但没改的两处（§18.4 记录）

- **`LEVEL_REWARD_CLAIM_TRACKER` 的注释块与它的函数错位**：注释块在 `claimTaskExtraRewardsOnce` 之前，
  而 `claimLevelRewardsOnce` 排在 `claimTaskExtraRewardsOnce` 之后。属早前多次插入留下的顺序错乱。
  搬迁时按「注释跟状态走、函数跟函数走」各自归位，**没有调整 dryrun 里的原顺序**（避免顺手改无关结构）。
- **`DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND` 与 `resolveSignEntryGate` 在 dryrun 里只剩导入行、没有使用处**：
  这两个名字是改动前就存在（不是本批搬出来的），判定入口门槛的逻辑在 `sign-claim.mjs` 内部。
  对着无用导入动手不属于本次搬迁范围，**保留原样并记录在此**，建议归到阶段二的「清理欠账」。

## 8. 批量生成测试文件时踩到的错，被类型门禁当场抓住（DI-3 第 3 次写盘）

- 三个薄壳的测试文件是用同一个模板生成的，模板里有个变量名错误：
  「两份状态互不共享」那条用例的断言写成了 `state.xxx`，但那个用例作用域里只有 `first` / `second`。
- 结果 `node --check` **全过**（语法没问题），三个文件同时报 `TS2304 Cannot find name 'state'`，
  类型门禁 5 处致命直接红，三处一次性全暴露。
- **教训**：模板批量生成的文件，`node --check` 只保证语法，抓不到名字错；必须等类型门禁。
  按 §18.11 的顺序「类型门禁 → node --check → 目标测试」，这类错在第二步之前就暴露了。
- 反过来说：如果先跑测试，会看到三条用例各自 ReferenceError，要跑三轮才能逐个改完。

## 9. DI-4 只读侦察（2026-12-09，未改代码）

- 完整侦察报告单独成文：**`di-4-recon.md`**（同目录，288 行）。里面有两状态清单、耦合关系、
  三批切分建议、9 条风险与对应验证手段、要新增的用例清单、行数预估。
- **纠正一处前提**：lead 交办时说「`runHistory` 有落盘」。实测它**没有落盘读回** ——
  `createRunHistory()` 只接受 `{ now }`，构造体里只有 `new Date()` 与两个空数组；
  所谓「落盘」是把它整只**写进状态文档**（`order-status-document.mjs:76` 的 `runHistory: options.runHistory`），
  启动时不读回。所以「重启后行为」= 每次进程启动都是空历史 + 新的启动时间，搬家不改变这一点。
- **两个待拍板**：①`runHistory` 进 state 后，仍在主文件的 `writeStatusDocuments`（DI-6 才搬）那 8 处读取怎么办；
  ②拆两批还是三批。报告 §2.2 与 §3 给了三个方案与推荐（A 方案 = 留一行过渡别名；三批）。

## 10. `automation-state.mjs` 变胖（登记，属阶段三）

- 现状：DI-3 结束 **55 行 / 10 个字段**；DI-4 完成后将到 **12 个字段**；20 个状态全搬完估计 **100+ 行**，
  并且要 import 六七个 `*-state.mjs` 只为拿工厂（`createSignClaimTracker`、`createLevelRewardClaimTracker`、
  `createTaskExtraClaimTracker`、`createCollectionClaimTracker`、`createMailFailureCooldown`、`createRunHistory`…）。
- 判断：「状态宿主」自己会变成新的耦合点。**但按 §18.12b 的阶段划分，这属于阶段三（架构优化）话题**，
  阶段一（拆完）与阶段二（清欠账）都不该动它。
- 本轮动作：**只登记，不实现、不提方案**（lead 2026-12-09 明确）。
- 附：`DEFAULT_MAX_SIGN_CLAIMS_PER_ROUND` / `resolveSignEntryGate` 两个改动前就存在的无用导入，见 §7；
  已按 lead 指示归入阶段二「拆分欠账」的遗留清理项，本轮不改。

## 11. 类型门禁抓不到「模块里有声明、但忘了 export」（DI-4a 实测复现）

- **现象**：`autoSubmitOrdinaryResidentOrders` 搬到新模块时忘了加 `export `，主文件却照常 import 它。
  类型门禁**没有报**（当时它只报了另一个模块漏 import `fs` 那一条），是跑测试才炸出来的（154 / 16 / 138，全红）。
- **已用探针分离出两种情形**（都为实测）：

| 情形 | 类型门禁 | 说明 |
| --- | --- | --- |
| 导入一个**模块里根本没有**的名字 | ✅ 报 `TS2305` | 探针：`import { definitelyNotExportedName } from "./automation-state.mjs"` |
| 导入一个**模块里有声明但没 export** 的名字 | ❌ **不报** | 复现：去掉 `export ` 后跑门禁仍是「致命 0」 |

- **根因未查明**。怀疑与 `checkJs` 下「未导出的顶层声明仍算模块内符号」有关，但没有证据，不瞎猜。
- **应对**：本批新增的 `work/dryrun-callsite-arity.test.mjs` 只守参数个数，守不住这一条；
  真正兜住它的是**跑一遍会 import dryrun 的测试**（装载期就会抛 `does not provide an export named ...`）。
  也就是说：**搬迁后「至少跑一个会真正 import 主文件的测试」不能省**，`node --check` 与类型门禁都不够。
- 已记入阶段二观察项：若以后要补，可以让门禁额外扫「dryrun 里 import 的名字 ≠ 目标模块 export 列表」。

## 12. 水车收桶有一条时钟敏感的既有时红（DI-4a 期间暴露）

- 用例：`runGardenCycle consumes exactly one local bucket when the receive advances the daily claim count`
  （`work/inspect-garden-cycle.waterwheel-bucket.test.mjs`）。
- 表现：`gs.waterwheel.recv` 发了 **2** 次，用例断言 1 次。
- **不是 DI-4a 引入**：把主文件换回改动前的 HEAD 版（8231 行）跑同一条，**同样失败**；
  同一时点连跑 3 次稳定失败，说明它取决于时钟（用例自己造了 30 秒生成窗口的水桶状态），不是随机抖动。
- 影响：验收集红数会 **18/19 之间漂移**。以后拿「154 / 136 / 18」当基线前，先单独确认这条。
- 建议：进 `known-red-baseline.md`，归类为「时间敏感 / 待修」，并考虑改成注入 `nowMs` 而不是用真实时钟。

## 13. 订单线测试基线口径修正（DI-4a 期间）

- 我在 DI-4 侦察报告里口头报的「订单线 35 个文件 219 / 205 / 14」**复现不出来** —— 当时没把文件清单记下来。
- 现在把清单钉死在 `runtime/tmp/_di4a-order-files.txt`（35 个文件，dryrun 订单/顾客/特价/居民/宫殿/时间权威相关），
  实测基线 **224 / 209 / 15**，15 条红名与 27 条总红里的订单相关项完全对得上。
- **以后一律以这份清单 + 224 / 209 / 15 为准**；之前那个 219 / 205 / 14 是我记错了。

## 14. dryrun 里有 182 个改动前就存在的死导入（只记录，不改）

- DI-4a 搬迁时做「孤儿 import」扫描，发现**改动前就已经有 182 个导入名在主文件里出现 0 次**（只在 import 行出现）。
  例：`mergeExperienceSync`、`getState as getBaseState`、`loadAccountLevelConfig`。
- 本轮只删「因为本批搬迁才变成孤儿」的 7 个（`createRunHistory`、`getDefaultStaticConfigPath`、
  `getPalaceReservedFlowerBag`、`loadOrderFlowerConfig`、`markOrdinaryResidentOrderRefill`、
  `ordinaryResidentOrderAuthorityIdentity`、`writeOrderStatusDocument`），
  **那 182 个一个没动**（§3 只改与当前任务相关的区域）。
- 归入阶段二「遗留清理」。清掉它们大约能再减 180 行，且是纯删除、风险低，建议和 DI-6 收尾一起做。

## 15. 冷却表「读在 helper、写在业务函数」，本批只测了读端（DI-4b）

- videoOrderFailureUntil 的使用形态：isVideoActionCoolingDown 只读（2 个调用点），
  autoSubmitSpecialOrders 里 3 处失败分支写、1 处成功分支清。
- 新增的 work/video-order-failure-cooldown.test.mjs（5 条）覆盖读端：键拼法、窗口边界（差 1ms / 到点）、
  非视频动作直接放行、两份 state 互不共享、漏传 state 当场 TypeError（含字段名写错也报）。
- **没覆盖写端**：要断言「失败后表里确实多了这一条」，得构造完整的订单同步夹具（syncValue + 订单状态 + 动作列表 + 服务端拒绝响应）。
  成本高于本批收益；写端目前由订单线 35 个既有测试文件兜底（它们覆盖了失败→下一轮不重试的整条链）。
- 若以后要补，建议从 autoSubmitSpecialOrders 里抽一个更小的「失败即记冷却」纯函数
  （如 recordVideoOrderFailure(action, state, nowMs)），单独测它比测整个函数便宜。
  **这属于结构性拆分，须另立任务，本批不做。**

## 16. 「调用点实参个数」断言的覆盖取证法（DI-4b 起照此办）

- 断言会「自动纳入新函数」这件事**不能只靠推理**，必须做一次负向取证：
  1. 备份主文件；
  2. 在某个新函数的调用点上**少写一个实参**（或删掉新增的那行实参）；
  3. 跑 work/dryrun-callsite-arity.test.mjs，必须变红，且报出**函数名 + 形参个数 + 实参个数**；
  4. 还原，必须变绿；还原后核对行数（本批 7460）。
- 本批实测输出：[{"name":"autoSubmitSpecialOrders","expected":8,"actual":7}]。
- 这条取证代价约 30 秒，但它是「自维护口径真的生效了」的唯一证据。
- **反例提醒**：isVideoActionCoolingDown 尾参是 nowMs = Date.now()，不在自维护口径内（口径要求尾参字面为 state）。
  这类函数要单独写用例，或者干脆把 state 放末尾。本批选择前者（state 放中间能让两个内部调用点少改实参顺序）。

## 17. DI-3 遗留一条失效源码断言（本批发现，未改）

- 文件：work/level-reward-state.test.mjs:447，用例名
  「dryrun wiring keeps the module imported, defaults off (pending verification) and the guard bypass explicit」。
- 断言内容：dryrun 源码里必须还有这段导入
  import { DEFAULT_MAX_CLAIMS_PER_ROUND, LEVEL_REWARD_IFACES, createLevelRewardClaimTracker, runLevelRewardClaimRound } from "./level-reward-state.mjs";
- 现状：dryrun 里 level-reward-state.mjs 的导入块**已经不存在**，DEFAULT_MAX_CLAIMS_PER_ROUND 出现 0 次。
- 取证：DI-3（7dad64d，2026-12-09 21:31）搬走 claimLevelRewardsOnce 时该导入块变死导入被一并删除；
  该测试文件最后一次被改是 b78f71e（同日 15:10）⇒ **DI-3 把它改红，且一直红着**。
- 为什么一直没被发现：work/level-reward-state.test.mjs **不在** 59 文件的 inspect-garden-cycle.* 集合里，
  也不在订单线 35 文件里，所以各批标准读数都绕过了它。
- 处理：按规矩本批**不改**（属阶段二第 5 项欠账「拆分期间被改写的源码断言，逐条确认没被放宽」）。
  修法建议：把断言目标从 dryrun 换成 work/level-reward-line.mjs（真正接线的地方），
  或在 dryrun 断言「已不再直接 import 等级奖励底层模块」，两者取其一，需与 lead 确认口径。
- **教训**：批量搬迁删死导入时，被删的导入名可能正被某条源码断言盯着。
  以后删死导入前，先 grep 测试目录里有没有该导入名的字面量。

## 18. 全项目 265 文件跑出来的另外 4 条红（只记录，不属本批）

- 范围：runtime/tmp/testlist.txt 里的 265 个测试文件，实测 **2203 / 2170 / 33**。
- 33 条里 28 条能与 59 文件基线 + 水车收桶对上；剩余 4 条（不含 §17 那条）逐条看过原因：
  1. system-experience-guard-view.test.mjs 两条：实际值多了 settlementUncertain: false，期望对象里没有
     ⇒ 用例期望没跟上「经验结算」那批改动，属过期断言。
  2. account-command-gateway-lifecycle.test.mjs 一条：命令网关共享用例。
  3. system-server-api-runtime.test.mjs 一条：多账号批量启停接口用例。
- 这 4 条与订单线 / 冷却表 / dryrun 搬迁都无关，**未逐条深挖**（超出本批范围），归入阶段二第 1 项「既有红逐条定性」。
- **重要口径提醒**：「全量」= work/inspect-garden-cycle.*.test.mjs（59 文件 / 225 条用例），
  不是 testlist.txt 的 265 文件（2203 条用例）。两者数字不能混着报。

## 19. §17 那条失效断言的修法，lead 已定（2026-12-09）

- **口径：第一种 —— 把断言目标改成 `work/level-reward-line.mjs`（真正接线的地方）。**
- lead 给的理由（要点）：这类源码断言的目的是「保证接线还在」，那它就该盯着**真正发请求的那个模块**；
  主文件的 import 列表会随着搬迁一直变，盯它等于盯一个注定漂移的东西 —— 这次就是这么失效的。
- **不采用第二种口径**（断言主文件「已经不再直接 import 底层模块」）：它断言的是「搬迁的中间状态」，
  等 DI-6 把这整条线搬完，这个断言就永远成立、等于自己废掉自己。
- **现在不动手**，原因：它属阶段二欠账清单第 5 项；且改它要动测试文件，会和当前批次的读数混在一起。
  **等所有 DI 批次搬完再统一改。**
- 将来执行时的检查清单：① 断言目标换成 `level-reward-line.mjs` 后，要确认它真的 import 了那几个底层函数；
  ② 跑 `work/level-reward-state.test.mjs` 与 DI 全部专项；③ 顺手 grep 一遍还有没有别的「盯着主文件 import 列表」的源码断言。
- 相关证据与文件位置见 §17。

## 20. DI-4c 的两个新坑（都是「自制扫描器 vs 真实语法」的边界）

1. **单引号 import 骗过了我的依赖扫描器**：`work/inspect-garden-dryrun.mjs:330` 写的是
   `import { mergeAccountGatewaySync, requestSync } from './game-protocol-gateway.mjs';` —— **单引号**。
   我的解析器只认双引号，于是 `requestSync` 没进「它依赖谁」清单，新模块少了这个 import。
   `node --check` 全过（语法正确、只是名字在运行期不存在），**类型门禁一枪打中**
   （`customer-order-line.mjs:262 Cannot find name 'requestSync'`）。
   - 教训一：**别自己写扫描器去替 tsc 干活**（§18.11 早就写了这句，这次又验证一次）。
   - 教训二：临时脚本只用来**出计划**，最终判定一律交给类型门禁 + 真跑测试。
2. **注释里写「函数名＋左括号」会把源码扫描断言弄崩**：我在新模块头注释里写了
   `扫描器看到的是 customerOrderProcessor(`，而 `dryrun-callsite-arity.test.mjs` 是对**整份源码字符串**做文本扫描，
   它把注释里那个左括号当真调用去配对括号 ⇒ 直接抛「括号没配对」，第 5 条断言红。
   - 改法：注释里避免「标识符紧跟左括号」这种形状（改成「`customerOrderProcessor 的调用处`」）。
   - 教训：**源码断言扫描的是字符串，不是 AST；注释、字符串字面量都在它的射程内。**
     以后再往源码里加注释，若注释里要提到某个函数，别把左括号带上。
3. **自维护口径盖不住「先取引用再调用」**：`waitWithOnlineHeartTick` 里是
   `options.customerOrderProcessor || autoSubmitCustomerOrders` 取引用、之后调 `customerOrderProcessor(...)`。
   扫描器看到的名字不是被搬函数名 ⇒ 自维护口径只在 3 个直调点上生效。
   已给 `work/dryrun-callsite-arity.test.mjs` 加第 5 条断言专门守它，并做了「删掉实参必须变红」的负向取证。

## 21. DI-5 侦察报告（2026-12-09 23:5x，HEAD = 5ac259a，主文件 6641 行）

### 21.1 它依赖谁（用「排除属性访问」的精确扫描，已避开单引号坑）

扫描口径：先把注释与字符串整段抹成空格，再按 `(?<![\w$.])名字(?![\w$])` 匹配，**单引号/双引号 import 都解析**。

| 区段 | 行数 | 主文件顶层函数依赖 | 其它模块导出依赖 |
| --- | ---: | --- | --- |
| 视频/分享 + 免费礼包（4174–4467） | **294** | **0 个**（只依赖区内的 4 个函数与 3 个状态） | **8 个模块 / 20 个名字** |
| 水车收桶（865–1466） | **602** | **0 个**（只依赖区外的 2 个函数，见下） | **15 个模块 / 33 个名字** |

**关键结论**：两块都**没有依赖任何留在主文件里的函数**。唯一的跨区依赖是：
区 A 的 `claimVideoShareWithThrottle` 与 `isWaterwheelVideoRewardEnabledForCycle` 被区 B 的 `autoReceiveWaterwheelBuckets` 调用。
⇒ 只要把这两个 helper 放进区 A 的新模块、让区 B 的新模块 import 它，就是**单向依赖**，不会循环。
（反过来不行：区 A 不依赖区 B 任何东西。）

区 A 的 20 个名字 / 8 模块：`automation-config-cache`(3)、`automation-session-ws`(1: remainingMs)、`automation-settings-defaults`(1)、`automation-settings-readers`(3)、`game-protocol-gateway`(requestSync)、`garden-resource-status`(getDoubleGoldStatus)、`garden-share-reward-line`(getLegacyShareIdTargets)、`video-reward`(9)。

区 B 的 33 个名字 / 15 模块：`automation-config-cache`、`automation-errors`(2)、`automation-settings-readers`(2)、`game-protocol-gateway`、`garden-action-time`(2)、`garden-land-plant-line`(3)、`garden-land-refresh-line`(2)、`garden-plant-context`(1，用了 12 次)、`garden-resource-status`(2)、`garden-state`(mergeGameSync as mergeLandSync)、`garden-waterdrop-authority`(4)、`garden-waterwheel-state`(5)、`video-reward`(VIDEO_SHARE_IDS)、`waterwheel-bucket-state`(2)、`waterwheel-state`(4)。

### 21.2 调用点清单（含「先取引用再调用」排查）

| 被搬函数 | 调用点 | 形态 | 是否间接 |
| --- | --- | --- | --- |
| `autoReceiveWaterwheelBuckets` | 5018（runGardenCycle 里 `runCycleStep("waterwheelHandleError", …)` 内） | 单行 | 否 |
| `claimConfiguredVideoShares` | 4499（runGardenCycle 里 `if (anyVideoRewardEnabled …)` 内） | 多行 + 尾随逗号 | 否 |
| `claimFreeGiftbagsOnce` | 4519 | 单行 | 否 |
| `claimVideoShareWithThrottle` | 1130（区 B 内，A+ 路径）、4302（区 A 内，A 路径） | 多行 | 否（两处都在被搬区内） |
| `isWaterwheelVideoRewardEnabledForCycle` | 1102（区 B 内） | 单行 | 否 |

**「先取引用再调用」排查结果：0 处。** 已用 `(\|\|\|\?\?)\s*<函数名>`、`=\s*<函数名>\s*[;,)]` 两种正则扫全文件，无命中。
⇒ 三个主调用点都能被自维护 arity 口径自动覆盖（只要 `state` 放末尾）。

### 21.3 `state` 放末尾还是中间（第 11 条硬规矩）

| 函数 | 尾参现状 | 放哪 | 理由 |
| --- | --- | --- | --- |
| `autoReceiveWaterwheelBuckets` | `options = {}` | **末尾** | 1 个调用点、尾参是 options ⇒ 自维护口径自动覆盖 |
| `claimConfiguredVideoShares` | `options = {}` | **末尾** | 同上 |
| `claimFreeGiftbagsOnce` | `options = {}` | **末尾** | 同上 |
| `claimVideoShareWithThrottle` | `extra = {}, { id } = {}` | **中间**（插在 `cycle` 之后） | 尾参是解构默认值，若放末尾调用点必须显式写 `undefined` 占位，既难看又容易写错；插在 `cycle` 后两个调用点都只加一个实参。**代价：自维护口径盖不住 ⇒ 单独写用例**（与 DI-4b 的 helper 同处理） |

### 21.4 预计行数与逐字差异

| 项 | 数值 |
| --- | ---: |
| 区 A 删除（含前导空行） | **295** |
| 区 B 删除（含前导空行） | **603** |
| 本轮新产生死导入 | **33** 个 |
| 新增 3 行 import + 1 行调用点（尾随逗号那处） | +4 |
| **主文件 6641 → 5714 行**（净减 927，比目标 5800 还低 86） | |

三个新模块预计：`video-share-line.mjs` ≈ 130、`free-giftbag-line.mjs` ≈ 145、`waterwheel-bucket-line.mjs` ≈ 625。
`automation-state.mjs` 60 → 65 行（+3 字段，含 3 行 JSDoc）。

### 21.5 风险清单（这批会真发请求，一条都不许变）

| # | 风险 | 具体是什么 | 兜底手段 |
| ---: | --- | --- | --- |
| R1 | **`claimFreeGiftbagsOnce` 里有个同名局部变量 `let state;`**（第 4363 行，存 `gs.shopGiftbag.enter` 的返回体） | 加 `state` 形参后会**语法错**（`Identifier 'state' has already been declared`）。必须把局部变量改名 | 改名为 `enterState`（语义更准），**8 处**：4363/4366/4376/4381/4382/4383/4384/4397。这是本批唯一「被迫多改」的地方，纯改名、零语义变化 |
| R2 | 三个缓存搬出后**变成模块单例** | 去重失效 ⇒ 重复领奖 ⇒ 请求风暴 | 全部进 `automation-state.mjs` 工厂，**新模块不 new 任何 Map**；专项用例断言「两份 state 互不共享」 |
| R3 | **A 与 A+ 拿到不同的 `videoShareClaimCache`** | 同一 shareId 在最小间隔内会真发两次请求 | 单独写一条用例：同一份 state 依次喂给两条路径，断言第二次被 `skipped: true` 挡掉、且 `requestSync` 只被调用 N 次（用桩计数） |
| R4 | `claimVideoShareWithThrottle` 的「先写缓存再发请求」顺序 | 若把 `set` 挪到 `await` 之后就变成「失败不冷却」⇒ 失败重试风暴 | 逐字搬，**不动语句顺序**；用例断言「失败时也写进了缓存」 |
| R5 | `FREE_GIFTBAG_CACHE` 的 `set` 在 `await claimFreeGiftbag` **之前** | 同上：失败也得冷却 | 同上，逐字搬 |
| R6 | 免费礼包 `FREE_GIFTBAG_ENTER_KEYS_LOGGED` 是「全局只打一次」 | 搬错会每轮刷同一条日志 | 用例断言「连调三次只打一行」+「两份 state 各打一行」 |
| R7 | 区 B 的 `Math.max(getWaterwheelMaxReceivesPerCycle(), 60)` 临期窗口 | 它读的是真实时钟，与刚修的 §18.19b 同源 | 本批**不动**这行；那 9 个测试文件已有 `WATERWHEEL_FLUSH_BEFORE_RESET_MINUTES` 缺口记在阶段二欠账 |
| R8 | `autoReceiveWaterwheelBuckets` 602 行整块搬，漏 import | 602 行里 33 个外部名字 | 交给 §18.11 类型门禁；搬完立刻跑一个真正 import 主文件的测试 |

### 21.6 请求次数不变的证据计划（lead 第三个关心点）

1. **搬前/搬后跑同一组 9 个相关测试文件**：`waterwheel-bucket / waterwheel-switches / waterwheel-video / waterwheel-water-authority / waterwheel-bucket-state / waterwheel-state / level-up-share-reward / level-up-share-reward-pending / flower-art-first-share-reward`。
   这 9 个文件的断言全是「`requestLog` 里某 iface 出现过几次 / 顺序如何」，**搬前读数 94 / 94 / 0 已记在 `runtime/tmp/di5-related-before.txt`**。
2. **逐字差异表**：只要差异行数严格等于「签名 + 取 state + 改名」，就不可能有请求次数变化。
3. **三组标准读数**（订单线 35 / 验收集 / 全量 59）红名逐条比对。

## 22. DI-5 落地后的三条补充（2026-12-10）

### 22.1 §B§read§B§ 工具的行号 ≠ §B§split§B§ 的行数（差 1）

- 用 §B§read§B§ 取整份文件时，§B§totalLines§B§ 与「§B§lines.length§B§」都等于**真实行数**，
  但真实行数的定义是「§B§split("\n").length - 1§B§」—— 因为文件末尾有换行符，§B§split§B§ 会多出一个空串元素。
- 我按 §B§read§B§ 的 §B§lines§B§ 数组直接 §B§join§B§ 回文件，把 60 行的 §B§automation-state.mjs§B§ 写成了 59 行（少了末尾换行）。
  行数断言当场拦住，没落进 §B§work/§B§。
- **规矩：所有行数断言一律用 node 的 §B§split("\n").length - 1§B§；编辑器行号、§B§Get-Content.Count§B§、§B§read§B§ 的 §B§totalLines§B§ 都不是这个口径。**

### 22.2 一条既有偶发红：customer-order-flower-currency-history 的并发用例

- 用例：§B§concurrent account updates preserve one atomic history snapshot§B§
  （§B§work/customer-order-flower-currency-history.test.mjs:104§B§），起 8 个 §B§Promise.all§B§ 抢写同一个 JSON 文件。
- 现象：DI-5 收尾那次订单线 35 文件跑出 **16 红**（基线 15），多出来的就是它；随后的两次复跑都是 **15 红、不含它**。
- 取证：① DI-4a 基线里它是绿的（TAP 原文 §B§ok 14§B§）；② 该模块与测试文件最后一次提交是 §B§b4e2d75§B§（2026-12-04），
  本批 §B§git diff§B§ 完全没碰它们；③ **单条隔离连跑 20 次 0 失败**；④ 整组复跑 2 次都不含它。
- 判定：**既有并发偶发**，与本批搬迁无关。**不修**，归入阶段二欠账第 1 项（既有红逐条定性）。
- 教训：订单线那么大一坨用例，偶尔多 1 条先别当回归 —— 先单条隔离跑、再整组复跑。

### 22.3 本批三处「差点悄悄失效」的检查，以及它们是怎么被兜住的

| 差点失效的 | 兜住它的 |
| --- | --- |
| 把 §B§automationState§B§ 当成选项对象属性塞进 §B§{ … }§B§ 里（而不是第 5 个实参） | **arity 断言**：§B§claimConfiguredVideoShares expected 5 actual 4§B§ |
| §B§claimFreeGiftbagsOnce§B§ 的形参一度写成 §B§enterState§B§，自维护口径就不认它了 | 落地后复核「本批 3 个主函数是否都在覆盖清单里」，发现它不在 ⇒ 改回 §B§state§B§ |
| §B§claimFreeGiftbagsOnce§B§ 局部变量与形参同名会语法错 | §B§node --check§B§（§B§Identifier 'state' has already been declared§B§），写盘前就拦住了 |

⇒ 与前几批一样：**判定一律交给 tsc / node --check / 源码断言 / 真跑测试**，肉眼复核只用来发现「检查本身没生效」。
