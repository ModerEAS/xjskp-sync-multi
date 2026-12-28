已读手册：AGENTS.md、docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

# R88 最小修复计划：双倍金币 buff 仍有效时不再提前续期

- 状态：**已实施，待 Lead 复核与统一部署**（工作树代码已改并通过本地测试/门禁；运行中旧worker未被触碰）。

- 任务：`task-250` rev50，`doublegold-renewal-fix-r88`。依据同目录 `findings.md`（de89658 已提交）与用户明确授权。
- 本轮只做最小可靠性修复：不发已知必被 `$dataErr` 拒绝的提前续期请求，不宣称直接增收。当前运行中的测试号继续使用旧代码到跨日验收，本轮不部署、不重启、不联网、不请求、不实机、不提交。

## 1. 事实与问题

- active 时旧门控 `shouldClaimDoubleGoldVideo` 在剩余不足20分钟（1,200,000ms）仍返回true。c218（余约1,155秒）、c233（余约531秒）均回 `$dataErr`；c248在旧buff显示已过期后的首次成功把 `videoDouble.eTime` 推到约成功时刻+14,400秒，较旧到期+14,484秒。
- 现有失败冷却将本次 `$dataErr` 归 unknown，只记10分钟；首次失败后冷却越过20分钟阈值解除时仍active，于是第二次必败；再冷却后跨过期才成功。单次失败已有界，但提前触发阈值与当前服务端生命周期不符。
- 证据只支持“observed active期间被拒、过期后同形请求成功”的强时序关联；没有服务端源码，不冒充官方规则，也不靠改请求ext、绕过校验或乱发探针。

## 2. 最终选定的门控（不引入新时间阈值）

以 `getDoubleGoldStatus(syncValue, nowMs)` 的权威投影为准：

| 投影 | 新决定 | 理由 |
| --- | --- | --- |
| `active=true`（`remainingMs>0`，无论剩3小时还是3秒） | **不请求**share11 | active不再有“提前量”可续；旧20分钟阈值及env覆盖删除，不留死配置 |
| `videoDouble`存在且已到期（`remainingMs===0`） | **允许**请求一次 | c248已证同形请求在到期后可成功；由后续轮询/最小间隔自然约束 |
| 无同步/无`videoDouble`/无法证明active（unknown） | **仍允许**尝试 | 保留未知状态可自愈；不新增永久封锁。失败沿用10分钟冷却，成功带`videoDouble`后下一轮变active即停；60秒最小间隔与冷却不变，有界 |

- 新规则不用数值lead：不引入“到期后固定等待N秒”的新猜测。`shouldClaimDoubleGoldVideo(syncValue, nowMs = Date.now())` 的`nowMs`仅作可选时钟注入以测边界；生产一参调用不变。
- 只改 share11 的续期目标选择；其它share、道具结算、额度、冷却分类、默认开关、UI及运行中worker全部不动。
- `DOUBLE_GOLD_RENEW_LEAD_MS`及`AUTO_DOUBLE_GOLD_RENEW_LEAD_SECONDS`不再参与任何决定，仅两处生产引用（defaults/readers）及日志字段；无仓内外部消费者。本轮删除该常量/覆盖和reader导入，避免保留一个看似可调但已无效的值。`findings.md`历史引用不改。

## 3. 日志与动作日志文案

- 目标选择阶段日志`videoShareDoubleGoldSkipped`只在active时出现：保留`cycle`/`remainingMs`，删去虚假的`renewLeadMs`；`reason`改为`buff-active-wait-expiry`（buff仍有效、等自然到期后续），不写“above-lead”或“没到续期时间”（当前没有提前续期窗口）。
- `work/system/action-log-rule-tables.mjs`的`CHECK_STEP_LABELS.videoShareDoubleGoldSkipped`同步改为“双倍金币 buff 仍有效，等到期后再续，本轮跳过”。该路径文件不在任务最初列的扁平路径中，但属于任务明确允许的“动作日志文案映射”实际位置，需一并改并在此说明。
- 不改其它日志规则或原始行为事件。

## 4. 红测与最小实现顺序

1. 先写失败测试（`work/video-share-confirmed-quota.test.mjs`，复用现有只走桩request的setupRuntime/captureLogs；必要时只强化同文件harness）：
   - 纯gate：active即使只剩5分钟也false（旧码true→红）；到期/缺状态仍有界允许。
   - A路径：active剩5分钟，开启claimDoubleGoldVideo也0请求且原始skip日志`reason=buff-active-wait-expiry`、无`renewLeadMs`（旧码会请求且旧reason→红）。
   - 到期后同设置同步，桩接受→恰1次请求。
   - unknown（无videoDouble/缺同步）开启时：第一次失败`$dataErr`依旧只允许一次；最小间隔已过但冷却未过0请求；冷却过后才可下一次，不循环失控。
   - 已有`video-share-cooldown.test.mjs`继续证明失败冷却/成功清除等；必要时补该专项的回归断言。
   - 动作日志渲染：`videoShareDoubleGoldSkipped`渲染新文案（旧映射→红）。
2. 仅改`work/automation-settings-defaults.mjs`（清理常量/注释）、`work/automation-settings-readers.mjs`（简化gate/清理import）、`work/video-share-line.mjs`（日志字段/注释/清import）及上述日志映射；不新增文件/依赖/配置。
3. 先跑目标红测确认因旧行为失败，再最小实现转绿；跑相关共享测试与全量`npm run typecheck`、`npm run check`、相关`node --test`，记录真实结果。
4. `progress.md`更新状态、命令、失败/通过证据、未做与部署注意；不git add/commit。若发现提前续期有合法接受条件、门控依赖时钟有不可接受风险或需改范围外文件，停报而非硬做。

## 5. 验收与风险边界

- Acceptance：active零请求；expired允许；unknown仍可尝试但每次失败有10分钟冷却、快速循环零额外请求；错误/跳过/动作日志不谎称仍在用20分钟提前量；其它共享测试不回归。
- 已知边界：到期瞬间若本地/服务端时钟偏差仍可能撞一次`$dataErr`，只由现有冷却兜底；本轮不加新时钟等待。新代码只在下次统一部署且重启生效；测试号当前旧进程不受本轮工作树改动影响。
- 不承诺buffed每分钟金币实测翻倍、不量84秒空档收入、不手工清冷却/请求服务。
