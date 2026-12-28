# 跨日额度验证与次日统一加载 Runbook（2026-12-29 制定）

Status: Draft（等待 2026-12-30 00:00 Asia/Shanghai；不提前重启）

## 目标与顺序

1. **先验收 `shareId=10` 修复（75bcacc）**：保持当前测试号进程不重启，等到本地日滚到 12-30 后，同一新进程内对珍珠视频奖励最多两次成功，然后第三次调度必须零请求。
2. **验收通过后再部署**：通过本地控制台正式接口只重启测试号，让当前工作树的新代码加载（Phase2A `24071a4`、Phase2B `3c05af5`、双倍金币门控 `0313eeb`；另有已加载的之前修复）。主号始终不碰。
3. **加载后观察**：首轮状态、到期事件、moduleHealth、双倍金币 active 期内无请求及到期一次成功。验证未完成前不把新码称为已实机。

## 当前等待基线（只读）

- 当前测试号进程启动：2026-12-28T17:47:10.116Z（CST 01:47）；已加载 `75bcacc` 成功确认计数修复；**没有**加载 Phase2A/B 与 `0313eeb`。
- 主号 startedAt：2026-12-28T15:52:06.104Z，手动运行；不得 stop/start/restart，不读取它作验证。
- 测试号 desiredState=running，recoveryStatus=running；仅一个 node 进程；控制台匿名健康端点 403 是预期。
- 直到 12-30 00:00 前最多只做只读状态/日志核对；不手动发 `gs.usr.share(10)`，不人为制造第三次请求，不重启测试 worker，不改设置/默认/代码。

## 一、午夜后先读取证据（不改进程）

1. 记录测试号需求态、活动任务 startedAt/pid（进程启动时间必须仍是 17:47:10.116Z）、当前 cycle 与本地日。
2. 从测试号本轮自动日志与 action-log 中筛出本地 12-30 00:00 后的 `shareId=10`：
   - 正常预期：第 1、2 次 `videoShareClaim shareId=10 ok:true`（各自实际落一次请求，必须同日）；
   - 成功回执仅证明服务端接受，珍珠真实到账尚需读权威余额前后差（不能把 `videoShareClaim` 或 action-log `ok` 当到账）。
   - 第二次成功后，下一轮及后续调度应为额度跳过（预期日志 `videoShareQuotaExhausted`，`limit=2`、`usedCount=2`、`usedSource=confirmed-success`、`confirmedUsedCount=2`），**不得出现第三次 `gs.usr.share(10)`、不得出现 code=12 超限拒绝**。
3. 判定口径：若在成功两次后仍发第三次 → 修复未实机通过，停止，不加载新码；若到定时点因掉线/未运行/没有尝试而未得到“两次成功+随后零请求”，结果记为未验证/未知，不冒充通过；继续只读排查。
4. 将原始 TAP/日志留在 runtime，报告只写脱敏计数、时间、短哈希、字段范围。

## 二、证据成立后统一加载（只测试号）

1. 加载前确认 HEAD 与工作树一致且无未提交代码；核对提交存在：`24071a4`、`3c05af5`、`0313eeb`。
2. 记录两账号 desiredState/recoveryStatus、测试 startedAt、主号 startedAt；再次确认当前测试号仍运行。
3. 只用已经验证过的本地控制台正式接口停测试号：`POST /api/profiles/<测试号>/stop`（`server.mjs:418` 的 profile 路由；`server-api-profile-actions.mjs:63`），请求用本机已授权的会话、`Content-Type: application/json` 与空 JSON 对象；只在内存使用鉴权标识，绝不打印到文档/终端。等任务退出/无活动测试 worker；主号不受影响。若 stop 未完成不 start。
4. 只启动测试号：`POST /api/profiles/<测试号>/start`（同上路由，`apiProfileActions` 调用 loop），同样不打印鉴权或账号标识。等状态 ready 并确认新 startedAt；对照主号 startedAt 未变、主号无任何写操作。
   - 历史已证：缺 `Content-Type` 的裸 POST 会得到 415，且不能把失败当停止；应重新只读确认仍活动后，用正确 JSON 请求完成一次停止，不重复发业务请求。
5. 不修改任何设置、默认或开关；新代码是已审阅的等价搬迁和门控修复，不引入新业务请求。

## 三、加载后必须观察

- **存活/健康**：若干 cycle 正常推进，登录 normal，cycleErrorCount=0，模块健康无新增异常；失败即只读记录、考虑停测试号、不自动重试。
- **Phase2A/B**：观察 `customerOrderDueEvent` / `customerOrderDueEventHandled` 日志与 moduleHealth/measurements。独立审查提示旧端到端到期用例仍是既有红，需看真实到期事件；无自然到期就如实写未验证，绝不人工触发。
- **双倍金币**：若旧 buff 仍 active，加载后应只出现 `videoShareDoubleGoldSkipped reason=buff-active-wait-expiry`，不再出现 `renewLeadMs` 或因提前续期发出的 share11。到期后的首个正常周期预期一次 `videoShareClaim shareId=11 ok:true`，不要 `$dataErr`；随后新 eTime 应约前进 14,400 秒（不是旧剩余叠加）。若时钟偏差/无同步未知而出现一次 `$dataErr`，保留原10分钟冷却、不追加试探；记录边界不宣称完美。
- **回归**：不把既有6条/其他 known-red 当成本次新增；若出现新红或异常，停止测试号并回报，不自动 rollback、不改默认、不碰主号。

## 完成标准

- 有脱敏实证：测试号同一旧进程跨日后两次 share10 成功，之后第三次调度0请求；真实到账差分若可读则诚实记录，不可读标未知。
- 加载后连续观察无新错/健康；Phase2A/B 到期分支与双倍金币续期若自然发生则记录结果，否则标“尚未实机发生”，不把静态/单测当实机通过。
- 更新 timeline 及 iteration-log，分次提交只含各自证据的提交，不 push；目标完成判定仍以所有资源缺口与验收为准，本次只是其中一步。
