# 双倍金币续期修复 0313eeb 独立只读复核（r89）

- 日期：2026-12-29
- 审查者：review-wip（独立于实现者，未参与本轮修复）
- 任务：task-253 rev110；Timeline tree=tree-4d8edd577e4b1db5；tasks=doublegold-renewal-review-r89
- 审查对象：0313eeb（fix: wait for double-gold buff expiry before renewing）。父提交：b78030b（iteration 记录）、de89658（findings 诊断）。当前 HEAD=b78030b，work/ 内容与 0313eeb 一致（git diff --stat 0313eeb HEAD -- work/ package.json tools/ 为空）。
- 只读声明：未改业务、测试、设置、默认值或运行状态；未实机、未请求、未重启/停 worker；未执行 git 写操作。唯一写入是本文件。复核时在 runtime/tmp 看过/生成过的临时 TAP 已删除。

## 已读手册

- AGENTS.md（当前版本）
- docs/guides/README.md
- docs/guides/workflow.md
- docs/guides/automation.md
- docs/guides/safety.md
- docs/guides/code-gates.md
- docs/guides/splitting.md

（六份手册本轮确认未变，沿用本会话的完整阅读。）另读：本目录 findings.md、plan.md、progress.md；0313eeb 全量 diff；相关代码与运行日志。

## 结论

**可以安全加载（未发现阻断级、未发现中等级缺陷；建议通过）。**
改动方向与根因证据一致：旧门控在 buff 仍 active 的 20 分钟窗内提前发 share(11) 续期，实测连续回 $dataErr；新门控只在「不在 active」时才尝试，到期后首轮请求成功；这消掉了每约 4 小时 2 次必败请求，且没有新增请求频率、阈值、额度或默认开关。

但必须把以下几点写进验收口径（均为已知边界或既有行为，不是本次引入的缺陷）：

1. 只证明「减少无效请求、修复门控」；**不证明「0 空档」或「增收」**。buff 到期后要等下一轮循环才续上，存在一个周期的机会成本（旧版成功同样发生在到期后，实测旧空档约 84 秒；新版该空档不会更小，通常同量级）。
2. findings §6 的「必要防线」——share11 的 $dataErr 冷却改为覆盖到旧 eTime——**没有实现**。若本地时钟略快于服务器（或同步里的 eTime 偏旧），到期瞬间仍可能吃一次 $dataErr，然后被现有 **10 分钟** unknown 冷却挡住，空档可从「一轮」变成「约 10 分钟」。计划/进度已写明这是本轮不做的边界，由现有冷却兜底；不是回归（旧版失败更多）。
3. 「缺 sync / 无 videoDouble」时仍允许盲探；若该状态持续，会每约 10 分钟一次请求（每次失败 600 秒冷却）直到状态恢复或 buff 结束。这是旧有兜底，本次明确保留。
4. 旧 env 路径（AUTO_CLAIM_VIDEO_SHARE=1 + AUTO_CLAIM_SHARE_IDS 含 11）不过新门控；本机现日志未见走此路径（门控后的周期里 share11 均为 skip、无请求）。默认环境变量未设置。
5. 没有实机加载验证（本轮限制就是如此）；本结论只覆盖源码、静态比对、纯单测与只读日志复核。

## 一、改了什么（0313eeb）

生产文件 4 个：

| 文件 | 改动 |
| --- | --- |
| work/automation-settings-defaults.mjs | 删除 DOUBLE_GOLD_RENEW_LEAD_MS（20*60*1000 默认 + AUTO_DOUBLE_GOLD_RENEW_LEAD_SECONDS 覆盖）及其说明；121–122 行留 R88 事实注释。没有其它默认变更 |
| work/automation-settings-readers.mjs | 删除旧常量 import；shouldClaimDoubleGoldVideo 改为 (syncValue, nowMs = Date.now()) { if (!syncValue || typeof syncValue !== "object") return true; return !getDoubleGoldStatus(syncValue, nowMs).active; }（1153–1157） |
| work/video-share-line.mjs | 删旧常量 import 与旧阈值注释；循环里 decisionAtMs=Date.now() 同一时刻同时用于 gate 与 skip 日志的 remainingMs（288–298）；active 时打 skip 后 continue，不进入 targets；其余逻辑未动 |
| work/system/action-log-rule-tables.mjs:72 | 文案改为「双倍金币 buff 仍有效，等到期后再续，本轮跳过」 |

测试文件 2 个：work/video-share-confirmed-quota.test.mjs（+75 行：纯 gate、A 路径 active 0 请求、到期 1 次原参数、unknown 冷却）、work/system-action-log.test.mjs（+9 行文案断言）。两个测试文件的 diff 中只有新增行，没有任何既有断言被删除或放宽（git show -U0 核对）。

删除项清净度：全仓 grep DOUBLE_GOLD_RENEW_LEAD_MS、AUTO_DOUBLE_GOLD_RENEW_LEAD_SECONDS、renewLeadMs、buff-remaining-above-renew-lead 在 work/ 下只剩「测试断言旧字段不存在」和 R88 自己的文档；没有遗漏 import / re-export / config 引用。文档中的旧引用都在 findings/plan 的历史叙述里，不改是合理的。

## 二、门控语义核对

旧（0313eeb^，readers 1149–1154）：

```js
if (!syncValue || typeof syncValue !== "object") return true;
const doubleGold = getDoubleGoldStatus(syncValue, Date.now());
if (!doubleGold.active) return true;
return Number(doubleGold.remainingMs) < DOUBLE_GOLD_RENEW_LEAD_MS;
```

新：`return !getDoubleGoldStatus(syncValue, nowMs).active;`。其中 getDoubleGoldStatus（garden-state-time-status.mjs:107–121）：
`eTimeMs = toTimeMs(videoDouble.eTime); remainingMs = eTimeMs ? max(0, eTimeMs - now) : 0; active: remainingMs > 0`。
所以新规则精确等价于「eTime 有效且未到 → 不续；到期（含等于）→ 允许；无同步/无 videoDouble/eTime 无效 → 允许（unknown）」。边界点与旧实现「到期时 !active → true」一致；旧「active 且 remaining<20 分钟 → true」的分支被有意删掉。

- 单次采样一致：video-share-line.mjs:288 取 decisionAtMs 后同时传入 shouldClaimDoubleGoldVideo 与 :290 的 getDoubleGoldStatus，skip 日志里的 remainingMs 与 gate 用的是同一时刻，没有旧代码「两次 Date.now() 各算一次」的微小不一致。
- 作用域只限 share11：条件在 :289 是 entry.shareId === VIDEO_SHARE_IDS.doubleCoin（video-reward.mjs:21 doubleCoin:11）；循环里其它 share（9/10/13/14，及 giftbag 分支不吃 kind==="share"）都不受影响。我另做独立内联复核（向 node 喂 stdin，不落文件）：DOUBLE_GOLD_ONLY 再加 claimPearlVideoReward 且 videoDouble 剩 5 分钟 → 只有 shareId 10 的 gs.usr.share 被调用，share 11 无调用，并输出 videoShareDoubleGoldSkipped（reason=buff-active-wait-expiry, remainingMs=300000）。**没有误挡其它 share。**
- 到期后仍走原路径：纯函数测试 at(0)/at(-1) 为 true；A 路径到期用例 1 次 gs.usr.share {shareId:11,ext:{opType:1}}。我用同形状桩复核：eTime=startMs-1000 → 1 次请求并返回 {videoDouble:{eTime:...}}（以便主文件 560–562 行 mergeLandSync 后，下一轮 gate 看到 active 停发）。ext、限额（c_share 11=999）、60s 最小间隔、10 分钟 unknown 冷却、失败分类器均未改。
- 本轮无任何默认开关变更（claimDoubleGoldVideo 仍默认 true）。

## 三、空档、冷却、时钟偏差（逐问回答）

### 3.1 空档会不会变大或漏续

- 新策略下 buff 有效期间 0 请求；第一次允许是在本地读到 remainingMs=0 的那一轮。按默认循环：loop-interval.mjs:15–16 为随机 30–58 秒一次 sleep；每个周期走到 video-share 步骤（inspect-garden-dryrun.mjs:554）之前还有前置步骤（如 refreshLand 等），所以空档至少是一轮的剩余等待 + 当轮前置耗时，量级几十秒到 1–2 分钟。旧实测空档 84 秒（findings:35、70），新版是同一量级（旧版成功本身也只在到期之后）。
- 没看到新策略引入「漏续」：不在 active 期间，就没有冷却状态；到期后第一次请求若成功，响应 videoDouble 经 560–562 行合并，下一轮变 active 不会再发（旧版也是这个路径）。unknown/无同步下照旧可探。
- 机会成本：空档内双倍金币不生效，若恰有花架收金币会按 1 倍；上文证据没有量化到具体金币，findings:70 明说「没有可确认的金币少收」，本次也不应宣称已损失/未损失。该空档是服务端拒绝提前续的必然代价，不是本提交新增。

### 3.2 冷却：findings 的「冷却到旧 eTime 之后」未实现（已知边界）

- 现状：$dataErr 仍由 classifyVideoShareFailure 归 unknown（video-share-line.mjs:86–90）→ 600000ms 冷却并写入 videoShareClaimCooldownUntil（:220，VIDEO_SHARE_UNKNOWN_FAILURE_COOLDOWN_MS=:61）；冷却内 0 请求（:157–183）。
- 触发面缩小但未归零：正常 active 已被 gate 拦下；但若本地钟快于服务器（或 sync 的 eTime 偏旧/不一致），gate 会在实际到期前 δ 放行一次 → $dataErr → 600 秒冷却 → 下次约在到期后 600−δ 秒才成功。也就是 **δ∈(0,600s) 时，空档从约一轮变成约 10 分钟**。δ≥600s 时每 10 分钟再撞一次直到到期；δ 在时钟慢一侧（本地钟慢 δ）则空档 +δ。progress.md:48 与 plan.md:52 已承认该边界「由现有 10 分钟冷却兜底，未新增时钟缓冲」。
- 更具体的既有原因：gate 传的是数值 Date.now()。getDoubleGoldStatus → resolveGardenNowMs(syncValue, timeInput)：garden-action-time.mjs:27–30 对 number 直接返回，不再读 $timeAuthority 校正；旧实现同样传 Date.now()（旧 readers 1151）。所以「使用未经校正的本地钟来做精确到期边界」是旧有口径，但新门控把边界从 20 分钟提前量挪到 0，令这个偏差更敏感。这是我对本轮「安全加载」最主要的保留风险；不反对加载，但建议后续优先做 findings:77 那条（冷却覆盖到旧 eTime + 时间权威/缓冲）。
- 结论：有界（最坏由 600 秒冷却兜底，不会死循环/不会丢额度）；不是无风险。

### 3.3 unknown / 缺 sync

- shouldClaimDoubleGoldVideo(undefined) / ({}, nowMs) → true（readers 1154–1156；单测 237–239 行）；视频奖励路径无 sync 或缺 videoDouble 时照旧首探。首探失败 → 600 秒冷却 → 之后才可再试。
- 「有界」是速率有界（约每 10 分钟最多 1 次），不是「一定只打 1 次」。若 sync 长期缺 videoDouble，一次 4 小时 buff 窗口最多可多出约 20 次无效 share11 请求（旧版同样）。findings:55、79 及 plan 明确保留这一兜底而不扩大修复；本次实测日志没有出现「缺 videoDouble」条件（c218/c233 都有明确 active），属设计边界。

## 四、日志 / 动作日志文案是否连贯

- 旧 skip 日志字段：step, cycle, remainingMs, renewLeadMs, reason="buff-remaining-above-renew-lead"；新：step, cycle, remainingMs, reason="buff-active-wait-expiry"。删 renewLeadMs 后全仓无消费方（grep 只命中测试里的「不得再有」断言）；全仓也无人再读旧 reason（只历史文档）。日志仍是合法 JSON。
- action-log-rule-tables.mjs:72 的 CHECK_STEP_LABELS 文案同步改；work/system/action-log-rules.mjs 等处无第二份映射；system-action-log.test.mjs 新增条目断言 check:true、新 label。旧文案不再出现于规则表（grep）。
- 其它 step 文案、videoShareClaim / videoShareClaimFailed / videoShareCooldownSkip / quota 逻辑与字段没有任何改动。我复跑 system-action-log、-view、-effects 均通过（见下）。
- 观察：active 的 skip 从「最后 20 分钟之前」扩大到「整个 active 段都打」，轮流量级和以前近似（以前 3 小时 40 分钟也打 skip）；不是新噪声问题。

## 五、独立复跑与证据核验（真实结果）

| 项 | 结果 |
| --- | --- |
| node --test work/video-share-confirmed-quota.test.mjs work/system-action-log.test.mjs | 39 tests / 39 pass / exit 0（与 progress「最初两文件 39 项」一致） |
| 8 个相关文件（confirmed-quota、video-share-cooldown、video-share-claim-cache、video-reward、system-action-log、-view、-effects、inspect-garden-cycle.waterwheel-video） | 128 tests / 128 pass / exit 0（与 lead 复核记录一致） |
| 更广 31 个相关文件（上列 + 所有引用 automation-settings-readers/defaults 的测试，含 auto-only-*） | 417 tests / 417 pass / 0 fail / exit 0（覆盖比 progress 称的 413 更广） |
| node --check 6 个改动文件 | 全部 exit 0 |
| node tools/check-all.mjs | exit 0：772 文件语法通过；tsc 5.9.3 诊断 4043 条、致命 0、基线 0（与 progress 一致） |
| git show -U0 0313eeb -- 两个测试文件 | 仅新增行，无删改既有断言；加测确实是针对新行为 |

运行日志独立核对（只读、只取字段，不抄账号/原始标识）：

- 找到一份覆盖 c216–c249 的旧进程日志：c216 skip remainingMs=1263237、c217=1213516（都 >1200000，旧门控尚不请求）；c218 与 c233 各一条 videoShareClaimFailed（shareId 11，$dataErr，ok:false）；c248 一条 videoShareClaim ok:true；c249 skip remainingMs=14360710。c217→c248 的 cycleSummary.doubleGoldEndTimeText 由 04:44:01 变为 08:45:25（差 14484 秒），remainingText c217 20分12秒 → c218 19分15秒 → c233 8分51秒 → c248 3小时59分58秒。**证据链与 findings.md 一致：active 期内被拒、过期后同参数成功、到期标签被推到新值。**
- 另外两段日志也出现相同「两次 $dataErr 后成功」：c49/c64→c77；c389/c404（同文件见后续成功与否未逐一追）。属旁证，不改变结论。
- 最新日志段（我看到的 cycles 约 262–385）：videoShareDoubleGoldSkipped 仍是旧字段 renewLeadMs=1200000 + 旧 reason，说明**运行中的 worker 仍是旧代码，本提交确未加载**；本轮我未做任何加载/重启。
- 日志里 c218/c233 的 message 明确是服务端 JSON {"code":"$dataErr","msg":"数据有误","args":[]}，与 findings 引用一致（我只核对了 code/msg 字段）。

## 六、发现（按级别）

没有阻断级/中等级缺陷。以下为低级与提示，供加载后决策和后续项：

- **F-1（低，已知边界，非本提交引入）：时钟偏差 / eTime 偏旧时，到期瞬间的 $dataErr 会被 10 分钟冷却拖长空档。** 依据：readers 1153–1157 + video-share-line 288–290 用 Date.now()（resolveGardenNowMs 对 number 直接返回，garden-action-time.mjs:28–30，不走 $timeAuthority）；冷却 :61、:86–90、:220。最大约 600−δ 秒空档。**建议**：另立修复实现 findings:77——在 share11 的 $dataErr 后把 until 设为 max(now+600s, 旧 eTime+缓冲)，并优先用时间权威校正的 now；不在本提交里硬改。
- **F-2（低，既有兜底）：unknown/缺 sync 会每约 10 分钟盲探，不是一次即止。** 依据 readers 1154–1156；video-share-line 86–90、61。若 sync 长期缺 videoDouble，一个 4 小时窗口可多出约 20 次请求。findings:55/79 已列为设计风险，本轮计划明确不动它。**建议**：后续按 findings §6.2/§6.3 做「未取得可信 videoDouble 不无限盲探」时另测。
- **F-3（低，既有分叉路径）：旧 env 兜底可绕过新门控。** 门控只在 VIDEO_REWARD_SETTING_ENTRIES 循环内（video-share-line 289）；随后 :306–319 的 getLegacyShareIdTargets() 把 AUTO_CLAIM_SHARE_IDS 里的 shareId 直接加入 targets，不检查 shouldClaimDoubleGoldVideo。我内联验证：AUTO_CLAIM_VIDEO_SHARE=1、AUTO_CLAIM_SHARE_IDS=11、即使设置里 claimDoubleGoldVideo=false、videoDouble 剩 3 小时 → 仍发 1 次 share11 请求。默认未设该 env，当前日志也无此路径；属既往遗留的「兜底」设计。**建议**：若仍在用旧 env，补同一 gate 或在文档提醒别把 11 放进 AUTO_CLAIM_SHARE_IDS。
- **F-4（提示，证据留档）：没有保留本轮「先红」的 TAP/输出产物**（runtime/tmp 未见 r88 专项文件）。我确认测试是新增且 if 按旧逻辑在 active(5min) 时会请求/旧文案，具备判别力；最终复跑全绿。作为审计痕迹，建议后续把红/绿输出落盘到 runtime/tmp 留档（非功能性）。
- **F-5（提示，测试缺口）：新测试未覆盖** ① active 双倍金币跳过时其它 share 仍能发（我的内联检查已证不影响；建议补一条回归断言）；② 到期成功响应带 videoDouble → 主文件 merge → 下轮 skip 的串接（我的内联只证明 claimConfiguredVideoShares 返回 {videoDouble}，主文件合并未用桩端到端测）；③ 时钟快 1 秒 / 慢 1 秒的 gate 行为、legacy env 绕过。均为后续补强，不影响本次加载。

## 七、是否建议加载 / 剩余风险

**建议在主线批准的统一部署窗口加载 0313eeb。** 没有需要先改的阻断项。它与 Phase2A/2B 无关（仅改 video share 门控与常量/日志）。加载后的首轮观察建议：

- 等下一次旧 buff 到期（约 4 小时窗口）看：active 期间只有 videoShareDoubleGoldSkipped（reason=buff-active-wait-expiry，不再有 renewLeadMs），没有 shareId 11 的 videoShareClaimFailed/$dataErr；到期后第一轮出现一次 videoShareClaim ok:true，新 eTime 比旧约 +14400 秒。
- 若在到期附近看到一次 share11 的 $dataErr：对照服务器/本地钟差与 eTime，确认 F-1 的 10 分钟冷却情形，不要当成新故障。
- 观察 measurements/状态摘要的 doubleGoldRemainingText：到期到成功之间会短暂显示未开启；成功后恢复约 4 小时。

剩余风险汇总：本轮没有实机；F-1（时钟偏差下约 10 分钟空档）与 F-2（unknown 盲探）是已知未修边界；F-3 为既有 env 绕过；空档内金币机会成本未量化。相对旧实现，本次只减少必败请求、没有新增任何请求路径或额度消耗，因此可加载。
