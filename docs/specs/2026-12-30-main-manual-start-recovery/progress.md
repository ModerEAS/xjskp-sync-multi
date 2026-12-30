# 进度记录

- 2026-12-30：已完整读手册并只读核对源码、测试；方案落盘。
- 2026-12-30 T1：先写 runner 与系统端到端回归测试。红测命令 `node --test --test-name-pattern="confirmFreshLogin|完整扫码写回|扫码写回后仍缺凭据" work/system-process-manager-recovery-flow.test.mjs work/alipay-login.test.mjs`：tests 3 / pass 1 / fail 2（runner 尚无接口；完整扫码写回后 runtime 仍见旧 session-expired）；未完成档案负例先绿。
- 2026-12-30 T2：`process-manager.mjs` 新增 `confirmFreshLogin(profileId)`；`server-profile-service.mjs` 仅在写回并重读完整靠后调用。同一命令复跑：tests 3 / pass 3 / fail 0，exit 0。
- 2026-12-30 T3（追加）：lead 回报真实扫码三项已捕获后写档案 rename 遇瞬时 EPERM，正式导入重试成功且旧档案未损。判断属同一扫码写回可靠性范围，按 lead 要求加 `profile-store.mjs` 有界重试：先写 2 个测试红（tests 2 / pass 0 / fail 2，import 后首次 rename 遇 EPERM 即失败），实现后同命令 tests 2 / pass 2 / fail 0，exit 0。仅重试 EACCES/EBUSY/EPERM，同一临时文件、最多 4 次重试（延迟 0/25/100/250ms）；耗尽仍抛最后一次原始错误，旧目标未被替换，finally 沿用临时文件清理；其他错误不重试。
- 2026-12-30 直接测试：`node --test work/system-process-manager-recovery-flow.test.mjs` 19/19 pass；`node --test work/alipay-login.test.mjs` 18/18 pass；`node --test work/system-profile-store-persistence.test.mjs` 16/16 pass；均 exit 0、fail 0。
- 2026-12-30 相邻测试（一次命令 7 个文件：profile-store、process-manager-lock-reconcile、profile-start-coordination、profile-start-coordination-integration、server-api-runtime、server、privacy-enforcement）：tests 94 / pass 94 / fail 0，exit 0。
- 2026-12-30 门禁：`npm run typecheck` exit 0（致命 0）；`npm run check` exit 0（node --check 782 个文件通过，类型门禁致命 0）；`git diff --check` exit 0。
- 收尾状态：实现与离线回归完成；未连接/启动/停止账号，未调用控制台端口，未跑 once/loop，未写 runtime，未 add/commit/push。实机主号扫码/手动启动由父级验收，本子任务不标为已实机验证。
- lead 独立复核（2026-12-31 00:32+ CST）：直接三文件 53/53、相邻 7 文件 94/94，均 exit 0；`npm run typecheck`、`npm run check`、`git diff --check` exit 0。复核三处生产改动后提交。
- lead 实机与部署边界：00:14 CST 用户扫码已捕获主号 CTOKEN/PC_USER_ID/PC_TOKEN；正在运行的旧控制台写回遇 EPERM，磁盘探针后目标可独占打开且无 tmp。lead 用正式档案导入接口对原有主号 ID 重试写回三项（旧 BABI_TOKEN/OPEN_ID 保留），随后官方 validate 于 00:22:06 完成 exit 0，00:22:33 正式 start 成功；00:32 c12 healthy/error0/login normal，超过旧约42秒失效点。测试号保持用户停止，只主号 running；已安排 07:30 CST 单次正式 stop。
- **本批 `confirmFreshLogin` 与 rename 重试尚未在运行中的旧控制台加载**，今晚不为了部署重启。上面的实机恢复走了旧的正式 import→validate→start 链路（validate 清除了旧退出记录），不是新代码路径实机通过；新代码路径目前证据为离线单测与端到端假 runner 回归，待明早关闭主号后再按需重启加载验证。

## lead 夜间只读观察（截至 2026-12-31 00:41 CST）

- 主号16:22:33 CST由正式手动启动，c19（00:36）与c26（00:41）均 healthy、unhealthy0、cycleError0、login normal；desired running，测试号保持 stopped。
- 同一主号凭据下，部分启用的分享奖励仍收到结构化`5201`：主号日志c1、c13出现share9/10/13/14 ClaimFailed（share13同轮两次），随后新持久退避生效，在c19/c26的各轮只见CooldownSkip。余额/升级等高风险自动步骤在已审日志仍被安全环境阻断或skip，没有新消费证据。
- **新发现的剩余风险**：`specialOrderSubmitFailed` c5/c11/c18各一次，`kind=ordinary`、`iface=gs.usr.share`、`videoShareId=5`、`cooldownMs=300000`，并非普通订单接口；这条订单类分享路径仍走旧5分钟内存冷却，没有吃刚才的持久未知码退避。到c26暂无第4次，主号仍健康；未临时改设置/停止或重启控制台，继续只读观察并在夜间收尾时评估是否补同码退避。
