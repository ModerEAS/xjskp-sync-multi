# 记录（激励视频/分享奖励合并）

## 补丁来源与立场

补丁来自外部会话（逆向游戏客户端 + 线上包 391.0.25）。工程侧只做合并与风险隔离，
不改变其默认关闭策略。

## 关键取舍

1. **保留 superset**：两个补丁版本的差异是「礼包路径 C」；合并取包含礼包的完整版。
2. **path B 处置**：不默认接线或接线但强制默认关闭 + 与里程碑互斥。理由：同一 RPC 两种 target 语义，
   误用会给已领档位打冷却或报错。
3. **经验归类**：`gs.usr.share` 已在 dryrun 局部归类为无经验；新增 `gs.shopGiftbag.enter` 需一并归类，
   否则经验保护会以「上界未知」永久跳过。
4. **契约基线**：`runtime-artifact-baseline.test.mjs` 会扫描所有 `work/**/*.mjs` 里的 `gs.x.y` 字面量，
   与冻结契约做**集合相等**比较 → 任何新增 iface 必须登记，否则测试必红。

## 未决问题

- PC 渠道 `c_share` 可用性（`sys_noAd`）
- path B 的真实 target 语义
- 礼包 `ext.id` 定位档位的服务端校验

## 接线落地补充（2026-12-08）

### path B 不接线的依据（实测本工程真实结构）

外部补丁的 `claimVideoOrderRewards` 依赖 `collectVideoOrderCandidates(orderStatus)` 返回
`[{ target: boxId }]`，其实现按 `orderStatus.{ordinary,satin,decorate}.orders` 取数组。本工程：

- `ordinary` 是 `{ orders: [...] }`，每项含 `boxId` / `isVideo`（`summarizeOrdinaryResidentOrder`），**结构匹配**；
- `satin` / `decorate` 是**单个订单对象**（`summarizeSpecialOrder`），只返回
  `isVideo / videoClaimable / videoShareId / videoRwd / npcId / finishCnt / cdTime` 等字段，
  **不返回 boxId**（它只从 `order.boxId ?? order.box ?? order.id` 的 authority 校验里读，不回填状态），
  因此这两类拿不到 path B 需要的 target。

再加两条冲突，结论是 **path B 不接线**（tasks.md T7 允许「直接不接线」）：

1. ordinary 视频单奖励已由既有已实机验证链路领取（`order-state.mjs` `getAutoSubmitVideoOrderActions`
   → `gs.usr.share` shareId 5/19/34，普通单还带 `ext.id = boxId`），再接 path B 会重复领取；
2. `gs.orderFlower.recvOrderRwd` 的 `target` 在本工程已被「居民订单里程碑」占用（15/30/45/60 档位，
   契约注释 `{target:1..4}`），外部主张 `target = boxId` 未实机确证；boxId 若与 15/30/45/60 重合会误领/误冷却。

落地方式：dryrun 里保留 `claimVideoOrderRewards`（空实现 + 一次性日志 `videoOrderPathBNotWired`），
受 `AUTO_CLAIM_VIDEO_ORDER` 控制但**不发请求**；`work/video-reward.mjs` 的
`claimOrderVideoReward` / `collectVideoOrderCandidates` 保留但未被调用。

### 新增 env 开关（全部默认关闭）

| env | 默认 | 作用 |
| --- | --- | --- |
| `AUTO_CLAIM_VIDEO_SHARE` | 关闭 | A：通用 `gs.usr.share` 领奖 + A+ 水车视频桶 |
| `AUTO_CLAIM_SHARE_IDS` | 空 | 要尝试的 shareId 列表（如 `9,11,5`） |
| `AUTO_CLAIM_SHARE_INTERVAL_MS` | 60000 | 同一 shareId 最小间隔 |
| `AUTO_CLAIM_FREE_GIFTBAG` | 关闭 | C：免费元宝/水滴礼包（`gs.shopGiftbag.enter` → `gs.usr.share`） |
| `AUTO_CLAIM_VIDEO_ORDER` | 关闭 | B：仅打印「不接线」说明，不发请求 |

### 契约登记说明

`runtime-artifact-baseline.test.mjs` 扫描的是 `work/**/*.mjs` 里的**字面量**（含未调用的常量表），
所以 `video-reward.mjs` 里的 `gs.shopGiftbag.buy`、`gs.orderFlower.ressuieOrderRwd` 也必须登记。
这两个接口本工程不调用（buy 是付费分支；ressuie 是客户端原始拼写），登记时已用注释标明「仅记录」。
审计结果：3 个新 iface 在 `game-pkg-latest/tar/game.js` 与 `game-pkg/tar/game.js` 中
`IArg_` schema 均存在且字段一致（`present:true`）。


## 「看视频领奖励」UI 化的关键取舍（2026-12-08）

1. **env 兜底必须读原始 JSON**：`readProfileAutomationSettings()` 会把缺省项规范化成默认 false，
   如果直接拿规范化结果判 `typeof value === "boolean"`，就永远无法区分「用户显式关闭」与「用户没配置过」，
   env 兜底会永久失效。因此 `readVideoRewardAutomationSettings` 额外用
   `readRawProfileAutomationSettings()`（原始 JSON）判断「是否显式配置过」。
2. **13/14 之前必然失败**：旧接线没给 `ext.id`。客户端证据（`PFreeWaterComp._receiveWater` /
   `_tap_btn_ad`）要求 13 带 `id=receiveIdx(0/1)`、14 带 `id=1`；本次用
   `buildShareExtVariants` 补齐，13 会依次尝试 0 与 1 两档（每档仍受 60s 间隔限制）。
3. **5/19/34 硬过滤**：这三个 shareId 已由 `order-state.mjs` 的每日链路领取，
   若用户旧 env `AUTO_CLAIM_SHARE_IDS=5,19,34` 仍生效会重复扣额度，故在旧 env 路径里过滤并记日志
   `videoShareOrderStateOwnedFiltered`。
4. **卡片顺序**：要求「水车之后、丝绸之前」，因此新增卡片的布局类是
   `queue-layout-common-video-reward`（非数字后缀，避免与既有 `queue-layout-common-N` 的网格规则重合；
   `.queue-matrix .queue-card { grid-column: span 3 }` 自动生效）。
5. **中文文案不暴露 env 名**：UI 只写入口名（如「领取水车视频奖励」）与「每日 N 次 + 奖励」，
   内部 env 名仅出现在代码/日志里。

## 遗留风险

- 风险 1：7 个入口均为「免视频月卡」式直接领取，绕过广告，违反平台规则与用户协议，可能触发风控/封禁。
  已在 UI 卡片 rule 文案中显式告知；默认全关。
- 风险 2：share 11（双倍金币）无 award 字段，只能读 `lazySync.videoDouble.eTime` 验证，不能用背包差值。
- 风险 3：share 15（水滴礼包）当前线上 `c_shop_giftbag` 无对应行，开关打开也不会产生候选。
- 风险 4：实机验证（M5–M9）尚未执行，控制台与 9905 被另一子代理独占。

