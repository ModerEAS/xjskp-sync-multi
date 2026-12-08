# 验收（升级弹窗分享奖励协议化）

## 自动验收

| # | 验收项 | 方式 | 结果 |
| --- | --- | --- | --- |
| A1 | 等级未变 → 不发请求 | `node --test work/level-up-share-reward.test.mjs` 「等级未变 → 不发请求」 | 通过 |
| A2 | 涨 1 级 → 发 1 次，参数 `{shareId:4, ext:{opType:1, id:新等级}}` | 同上「涨 1 级 → 发 1 次」 | 通过 |
| A3 | 同一等级重复同步 → 不发（含进程重启后） | 同上两项去重用例 | 通过 |
| A4 | 每天超过 3 次 → 不发 | 同上「每天最多 3 次」 | 通过 |
| A5 | 设置关闭 → 不发（且只记基线） | 同上「设置关闭」 | 通过 |
| A6 | 跳级（5→7）只领当前等级 1 次，绝不遍历历史 | 同上「跳级（5→7）」 | 通过 |
| A7 | 服务端受理但未发奖（无 `$usrTot`）→ awarded=false 且占用当日次数 | 同上 | 通过 |
| A8 | 请求失败 → 记录 error 且占用当日次数，不抛出 | 同上 | 通过 |
| A9 | 状态文件损坏 → 按空状态处理并告警，不崩 | 同上 | 通过 |
| A10 | 状态路径落在 `runtime/system/level-up-share-rewards/<profileId>.json` | 同上 | 通过 |
| A11 | 设置键 `claimLevelUpShareReward` 默认 false、非布尔拒绝 | `node --test work/system-profile-store.test.mjs work/system-profile-settings-protocol.test.mjs`（51/51） | 通过 |
| A12 | 控制台控件映射/提示文案/卡片视图三者一致 | `node --test work/system-public-app.test.mjs work/system-ui-copy.test.mjs`（94/94） | 通过 |
| A13 | 新模块登记进打包清单 | `node --test work/system-package-plan.test.mjs`（7/7） | 通过 |

## 人工验收（未执行，需用户在控制台操作）

| # | 步骤 | 预期 |
| --- | --- | --- |
| M1 | 打开 `http://127.0.0.1:43722/`，选中 9905，进入「看视频奖励」卡片 | 看到第 7 个开关「升级弹窗分享/看视频奖励」，默认**关闭**，描述含「每升 1 级 1 次、每天最多 3 次，元宝×5 + 水滴×5 + 金币×1000；绕过广告直发，有风控风险」 |
| M2 | 打开该开关 | 提示「升级弹窗分享/看视频奖励已开启…注意：这是绕过广告/分享 SDK 直接发请求，违反平台规则，账号存在风控或封禁风险；且只在等级真的上涨时触发一次，协议层错过就补不回来。」 |
| M3 | 经验保护卡片 | 常驻一行「升级弹窗提醒：…想拿请手动点一下。」 |
| M4 | 点「重新布防当前等级」 | 确认框里出现同一条提醒 |
| M5 | 让 9905 升 1 级（布防解除后） | 日志出现 `levelUpShareRewardClaimPlan` → `levelUpShareRewardClaim`（awarded=true）→ `levelUpShareRewardSummary`；元宝 +5、水滴 +5、金币 +1000；同轮只 1 次请求 |
| M6 | 状态文件 | `runtime/system/level-up-share-rewards/2088422287159905.json` 生成，`claims` 一条 `{level, at, awarded:true}` |

## 明确未验证

1. **dryrun 接线**尚未合入（文件由 dryrun-integrator 独占），补丁在
   `runtime/tmp/dryrun-patch/levelup-ad-reward.md`，已在副本上 `--check` 通过但**未在真实文件上生效**，
   因此 M5 之前必须先由 integrator 合入。
2. 控制台 43722 在复核时已无进程（pid 21612 消失），M1–M4 需先重启控制台才能人工验收。
3. 「当日 3 次上限」只按本地状态计数（服务端 `c_share[4].limit=50` 更宽松），没有用服务端
   `shareTot` 反查真实已领次数——这是有意的保守设计（见 notes.md 风险 4）。
