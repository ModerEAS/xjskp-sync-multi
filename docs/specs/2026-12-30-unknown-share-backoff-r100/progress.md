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
