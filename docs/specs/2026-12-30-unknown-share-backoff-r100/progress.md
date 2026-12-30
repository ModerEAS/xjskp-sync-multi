# 进度：未知分享码5201的保守有界退避（r100，2026-12-30）

已读手册：`AGENTS.md`、`docs/guides/workflow.md`、`automation.md`、`safety.md`、`code-gates.md`、`splitting.md`、`README.md`（本会话此前已完整读）。

## 边界

- 本轮仅离线代码/测试/文档；没有连接账号、没有发真实请求、没有调用 settings/启停 worker/43722/runtime 生产档案、没有 commit。仅用临时目录 `os.tmpdir()` + 内存 stub 驱动真实 throttle / `claimFreeGiftbagsOnce` 路径；证据在未跟踪 `runtime/tmp/r100-*.tap/.txt`。lead 在本轮实施期间停止了测试号，阻断约22:17再撞。
- lead 实机证据（非本代理复测）：opt-in 生效后 21:57 worker c1 的 share11/14/礼包8 回结构化 `{"code":5201,"args":[]}`；原10分钟内存冷却后约22:07 c14 share11/14 再5201。官方 `c_msgCode` 1654条无5201。**5201 语义未知，没有官方文案；不得推断活动结束/永久失效/账号异常**。

## 只读侦察（改前）

- `classifyVideoShareFailure` 只认 claimed/guild 白名单，其余均 generic unknown→`VIDEO_SHARE_UNKNOWN_FAILURE_COOLDOWN_MS=10m`，写 `state.videoShareClaimCooldownUntil` 内存 Map；11/14各1个ext，每10min各重撞1次；13有2个ext，unknown第一次调用内仍连发两档位；原测试明确断言 generic unknown 不写终态持久账本、新 state 可立即再试。
- `free-giftbag-line.claimFreeGiftbagsOnce` 调 `claimFreeGiftbag` 的 `gs.usr.share`；低层 catch 返回 `{ok:false,error}`，原调用方忽略返回值。唯一保护是发请求前写的 `freeGiftbagCache`（shopId→lastAt，`(bag.cdSeconds||7200)*1000`），同进程挡到cd，进程重启丢失；而且 `gs.shopGiftbag.enter` 在查该cache之前，启用且额度未耗尽时每轮仍发。5201完全没进 videoShare 冷却。以上是极小修复范围依据。

## TDD 红→绿（真实数字）

- 改前基线：`node --test work/video-share-cooldown.test.mjs work/video-share-claim-cache.test.mjs work/video-share-confirmed-quota.test.mjs work/video-reward.test.mjs` → **70/70 pass / exit0**（`r100-baseline-video-share.tap`）。
- 先写 `work/video-share-unknown-backoff.test.mjs`（此时生产模块/接线均无）：`node --test work/video-share-unknown-backoff.test.mjs` → **1 test / 0 pass / 1 fail / exit1**，ERR_MODULE_NOT_FOUND（`r100-red.tap`）。
- 实现模块/state/两路径接线后首跑：**8/8 pass / exit0**（`r100-green-attempt1.tap`，当时8项）。随后追加解析器默认路径、礼包第3/4次增长及礼包非结构化保持断言，最终 **9/9 pass / exit0**（`r100-green-attempt2.tap`）。
- 初版实现后原视频相关回归：**77/77 pass / exit0**（`r100-video-regression-attempt1.tap`，7文件：原 cooldown/cache/quota/confirmed-usage/video-reward/waterwheel-bucket-line/system-package-green）。补终态命中清streak后最终新9+既有77合跑 **86/86 pass / exit0**（`r100-related-green.tap`）。
- 最终门禁：`npm run typecheck` exit0（4111诊断，忽略4105+查询串6，致命0/基线0，`r100-typecheck.txt`）；`npm run check` exit0（语法检查 **782 文件**，类型致命0/基线0，`r100-check.txt`）；`git diff --check` exit0（`r100-diff-check.txt`）。未运行全仓全部慢测。

## 实现文件

- 新增 `work/video-share-unknown-backoff.mjs`：结构化数字码提取（只认网关 `前缀: JSON对象` 尾部的正整数/纯数字串）；纯调度 `advanceUnknownShareBackoff`（10m→1h→6h→24h封顶、换码重置）；`resolveVideoShareUnknownBackoffDir`（显式>env `VIDEO_SHARE_UNKNOWN_BACKOFF_DIR`>PROFILE_SETTINGS_PATH/PROFILE_ID推导>仅内存）；按shareId的 `hydrateUnknownShareBackoff`/`recordUnknownShareFailure`/`clearUnknownShareBackoff`；原子JSON文件只含version/shareId/code/count/untilMs；坏文件→该次新state按24h内存fail-closed；写失败→内存取至少24h并标记；成功清除。
- `work/automation-state.mjs`：新显式 Map `videoShareUnknownBackoff`，无模块级可变状态。
- `work/video-share-line.mjs`：classify unknown 增加 `unknownCode`（解析不到为null，原until/cooldown不变）；节流gate在旧冷却/终态逻辑后叠加持久记录；每次invocation失败结束只更新一次同码streak，`values.length>0`/成功/终态清streak；实际有效until覆盖原log的cooldownMs/untilMs并附安全字段 unknownCode/consecutiveFailures/persisted/backoffPersistence；非结构化保持原10m内存路径。
- `work/free-giftbag-line.mjs`：保留原cache/enter/额度；仅对 `claimFreeGiftbag` 的 `ok:true` 清共享streak，对`ok:false`的结构化数字error记一次；最小注入 `options.clock/env/requestSync/shareConfigRows/shopGiftbagConfigRows/unknownBackoffDir` 默认全部走原函数/process.env/Date.now，方便离线走真实失败路径。新日志只有固定枚举/count/数字code/untilMs，没有message原文；写失败日志为安全error code。
- `work/system/package-green.mjs`：只加 `"video-share-unknown-backoff.mjs"` 一行（保留原混合换行，diff仅+1）。
- 未改 `video-reward.mjs`、免费礼包低层、usage/quota账本、任何奖励开关默认或settings。

## 残余验证

- 新代码未部署/未实机重跑，无法声称下个实机窗口请求数下降；本轮只证明离线真实函数路径。lead 后续需评估是否/何时部署与观察，禁止再在固定10分钟窗口重撞的旧代码上等。

## lead 受控部署与实机验证（2026-12-30 22:29–22:41 CST）

- 先 commit b6f6ef0；两号均 stopped、只测试号 settings `businessRejectionBreakerEnabled=true`、主号 false/未动且旧控制台安全 env 保持；22:29:54 CST 官方 start 仅重启测试号，新进程 tag222954。
- c1（22:30）：安全日志仍 `materialShopHandleSkip disabled`、`flowerUpgradeGuardSkip no-candidates`、无升级/购物。share11、14、礼包8各收到5201后：视频 share11/14 写 `videoShareClaimCooldown kind=unknown unknownCode=5201 consecutiveFailures=1 cooldownMs=600000 persisted=true`；礼包 share8 写 `videoShareUnknownBackoff consecutiveFailures=1 cooldownMs=7200000 persisted=true`。实际持久账本3份：share11与14 count1 until约22:40:01；share8 count1 until约00:30:02（原shop cd下限2h）。
- 22:35 c7中途：健康/错误0，金币仍5183（没有再次购物/升级），exp66581、珍珠25540。
- **到期验证**：22:40约c15，share11、14各只再尝试1次，均5201；日志 `consecutiveFailures=2 cooldownMs=3600000 persisted=true`，持久until约23:40:33。礼包8仍在2h下限内未重试。22:41:33 c16：share11/14均仅冷却跳过，无立即重试；健康/错误0，exp66695，金币5183、珍珠25580，未再异常消费。
- 结论：已实机验证“首次10分钟→同码第二次升1h→后续轮跳过并更新磁盘”，未验证6h/24h及跨重启继承（留给后续自然到期或受控重启）；5201仍语义未知，不计成功、不判终态。

## 补丁：enter 前门控（2026-12-30 晚，仍仅离线）

- 新实机缺口（lead 提供）：新进程 c1–c18 每轮仍出现 `freeGiftbagPlan`，说明虽然 share8 已有未到期持久退避，`gs.shopGiftbag.enter` 仍每轮发到约 00:30。该流量不能再称为必要恢复探测；本轮只补这个最小缺口，不实机、不启停、不commit、不改 settings/runtime。
- 首版范围（其中“按整个启用集合判定”已被下方实际静态候选交集修正替代）：仅 `work/free-giftbag-line.mjs` 与 `work/video-share-unknown-backoff.test.mjs`（另更新本目录文档）；未新增模块、未改调度/账本格式、未改 `video-share-line`/reward/quota/usage/成功路径。门控在原有 `enabledGiftbagShareIds` 经过额度计划 blocked 删除后、首次 enter 前；只有非 legacy、剩余启用集合非空且**每个** shareId 都有未到期的结构化未知退避（含坏账本24h内存degraded、写失败保守记录）才 `return`，只写固定字段 `freeGiftbagEnterSkipped`（reason/shareIds/earliestUntilMs/remainingMs，无原文/路径/token）。
- 红测：在原测试文件更新两处旧“活跃退避仍会 enter”的期望为0，并新增4项（启用8/15全部活跃零enter且legacy保守照旧、仅8活跃而15可行动仍enter并只试15、额度挡住15后仅剩活跃8才可跳过且无退避时额度不挡为剩余8探测、坏账本不可用24h零enter且到期恢复并修复）。实现前 `node --test work/video-share-unknown-backoff.test.mjs` → **13 tests / 9 pass / 4 fail / exit1**（`runtime/tmp/r100-enter-red.tap`）：旧礼包主测在enter断言失败；新的全活跃、额度剩余活跃、坏账本三项失败；部分可行动一项作为旧行为对照当时即过。
- 实现后首跑：**13/13 pass / exit0**（`runtime/tmp/r100-enter-green-attempt1.tap`）。覆盖有效退避未到期/到期边界（基座 exp/新 state 与坏账本24h）、启用集合8+15全部或部分活跃、额度 blocked 移除、legacy env、普通shop缓存、非结构化 unknown/timeout 不参与跳过。
- 相关回归（新测试13 + 原7文件77）：**90/90 pass / exit0**（`runtime/tmp/r100-enter-related-green.tap`）。最终 `npm run typecheck` exit0（4116诊断=忽略4110+6查询串，致命0/基线0；`r100-enter-typecheck.txt`）；`npm run check` exit0（语法782文件通过，fatal0/基线0；`r100-enter-check.txt`）；修正新增测试EOF空行后 `git diff --check` exit0。补丁尚未部署/实机；之前 lead 的实机验证只属于基础退避版本，不可当补丁实机证据。

## 修正：enter门控只按实际静态礼包候选shareIds（2026-12-30 深夜，离线）

- lead 实机反证（77fd7f9 首版门控）：22:54:44 新进程载该提交后 c1 日志仍出现 `freeGiftbagEnterKeys`、`freeGiftbagPlan candidateCount1(shopId1/shareId8)`、`videoShareUnknownBackoffSkip share8(count1 until00:30)`，enter未跳。原因是账户 `claimShopGiftbagYuanbaoVideo=true` 且 `claimShopGiftbagWaterVideo=true` 让首版集合含15，但实际静态配置/计划只有share8免费候选；15从未发出请求、永远无退避记录，导致“所有enabled全退避”永假。lead已再次只停测试号止损；本代理未live。
- 最小修正：`work/free-giftbag-line.mjs` 仅引入已有 `isFreeGiftbag` 纯函数，在enter前用已加载 `shopGiftbagConfigRows` 按与 `collectFreeGiftbags` 相同的静态筛选（type=1/shareId>0且id正整数）得到实际配置shareIds，与本轮额度过滤后的enabled集合取交集。仅非legacy、交集非空、且交集内每个shareId都有未到期结构未知退避才skip；日志shareIds也仅列实际交集。未加任何请求/IO、未改状态/账本格式/逐礼包退避/额度/成功路径。无实际启用候选时不当空集全退避，保留旧enter探测（且不会越权发其它未启用share）；legacy仍保守不套用。
- 复现红测（`runtime/tmp/r100-candidates-red.tap`）：在已提交77fd7f9上新增2项——①账户同时启用8/15，但静态配置仅share8免费候选（另加type2及id0的share15诱饵，均不是真实候选），先以该真实组合让8留下5201退避；10min后新state期望enter与share皆0且skip.shareIds仅[8]，旧版因等15而错误enter；随后不改8退避、仅在配置中新增真实免费share15，期望enter1并只尝试15（8仍被挡）。②启用8活跃退避但静态只剩未启用15的真实候选（交集为空），期望不把缺配置/空交集当全退避证明，仍旧enter1但share0；旧版错误按enabled8跳过。结果：**15 tests / 13 pass / 2 fail / exit1**，两项均按预期红。
- 修正后：**15/15 pass / exit0**（`runtime/tmp/r100-candidates-green.tap`）。新增测试还断言新增15失败后只写15独立退避（count1, until=now+shop cd2h）、8 count仍1、确认成功额度总和0；诱饵付费/无效id行不使15成为必须可行动；skip字段无原文。此前13项（含全8/15真实静态候选全活跃、部分可行动、额度、legacy、坏账本）继续全绿。
- 相关回归（新15 + 原7文件77）：**92/92 pass / exit0**（`runtime/tmp/r100-candidates-related-green.tap`）。`npm run typecheck` exit0：4118诊断，忽略4112+6查询串，致命0/基线0（`r100-candidates-typecheck.txt`）；`npm run check` exit0：语法782文件通过，fatal0/基线0（`r100-candidates-check.txt`）；`git diff --check` exit0。修正版本仍是未提交工作树改动，仅离线绿色，未部署/未实机；77fd7f9实机失败证据仅说明首版失效，不可当修正版验证。

## lead 候选交集修正实机结果（2026-12-30 23:04–23:05 CST）

- 77fd7f9首版实机反证：22:54:44新进程c1仍出现 `freeGiftbagEnterKeys`、`freeGiftbagPlan`（share8）及`videoShareUnknownBackoffSkip`；因测试号同时开8/15，而真实静态候选仅8。立即stop止损，未继续旧版。
- 修正e732e3a：lead独立新测+相邻共92/92、npm run check exit0/致命0；确认全停且两号stopped后，23:04:25 CST仅官方start测试号（前次23:04前为stopped、主号未动）。
- **实机通过enter门控与跨重启**：新进程c1、c2每轮只出现 `freeGiftbagEnterSkipped reason=all-enabled-shares-structured-unknown-backoff shareIds=[8] earliestUntilMs=…`；`freeGiftbagPlan`次数0，无enter、无share8重发。share11/14均 `videoShareCooldownSkip reason=structured-unknown-code-backoff unknownCode=5201 consecutiveFailures=2`，remaining约2161秒（到期约23:40:33）；即新进程已从持久账本读取先前同码失败次数并跳过，证明跨重启继承生效（不只是旧进程内存）。
- c2最后只读（23:05:42 CST）：ok、healthy/unhealthy0、cycleError0、login normal、guardBlocked false；21级经验67613、金币5599、珍珠25660、花坊币629、元宝1727、水滴0/65，无购物/升级、无新业务请求。
- 尚未到23:40:33，所以下一档6小时实际到期重试、之后24h及礼包00:30恢复一次enter仍待下轮/后续只读。
