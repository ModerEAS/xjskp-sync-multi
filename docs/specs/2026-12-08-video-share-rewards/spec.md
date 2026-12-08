# 激励视频/分享奖励接入（外部补丁合并）

Status: Frozen（2026-12-08 用户要求把四个文件合并进本工程）
来源：用户提供的 `激励视频奖励-实现交接文档.md` + `0002-video-share-rewards.patch`（含 (1) 变体）

## 1. 背景与结论

游戏里所有「看视频领奖励」最终都发同一个请求：

```
gs.usr.share { shareId: <9/10/11/8/15/...>, ext: { opType: 1, id?: shopId } }
```

支付宝渠道的广告 SDK 不产生完播凭证（`playVideo` 成功回调 `r(null)`），服务端只按
`c_share[shareId].limit` 计次。因此 PC 端不需要模拟看广告，直接发该请求即可，
等价于「免视频月卡用户」。

订单侧另有一条独立通道 `gs.orderFlower.recvOrderRwd { target }`（本身不带 token）。

## 2. 目标

把外部补丁中的能力合并进本工程，**默认全部关闭**（env 显式开启才生效），覆盖：

| 路径 | 能力 | 开关 |
| --- | --- | --- |
| A | 通用分享/视频奖励（`gs.usr.share`，按 `AUTO_CLAIM_SHARE_IDS` 指定 shareId，如 9 水车、10 珍珠、11 双倍金币） | `AUTO_CLAIM_VIDEO_SHARE=1` |
| A+ | 水车视频桶：在 skip 前先发 `share(9)` | 同上 |
| C | 免费元宝/水滴礼包：`gs.shopGiftbag.enter` 拉列表 → `gs.usr.share { shareId:8/15, ext:{opType:1,id:shopId} }`，按礼包 cd 与 dLimit 限流 | `AUTO_CLAIM_FREE_GIFTBAG=1` |
| B | 订单侧 `recvOrderRwd` 领取 | `AUTO_CLAIM_VIDEO_ORDER=1` |

## 3. 非目标

- 不改动现有已实机验证的视频单链路（`order-state.mjs` 走 `gs.usr.share` shareId 5/19/34）
- 不做模拟点击、不启动浏览器
- 不新增第三方依赖

## 4. 业务规则

- R1 所有开关默认关闭，未开启时行为与当前完全一致（可由契约/回归测试证明）
- R2 每个 shareId 最小间隔 60 秒（`AUTO_CLAIM_SHARE_INTERVAL_MS`）
- R3 礼包按 `cd`（默认 7200s）与 `dLimit` 限流；不调用付费分支 `gs.shopGiftbag.buy`
- R4 订单侧 path B 同一 target 默认 10 分钟内不重复尝试、每轮最多 3 单
- R5 任何失败只记日志，不阻塞主循环
- R6 新增接口必须登记进冻结契约（`automation-game-contract.mjs`），并补经验归类

## 5. 关键风险（必须保留在工程里）

1. **本方案绕过广告，等于让广告主白付曝光费**，违反平台规则与用户游戏协议，
   账号可能被风控或封禁。默认关闭、低频、仅自有账号；不要批量/多账号。
2. **path B 语义冲突（重要）**：本工程现有 `gs.orderFlower.recvOrderRwd` 已被
   居民订单里程碑使用（`target` = 15/30/45/60 档位）。外部文档主张
   `target = boxId` 用于视频单，二者是同一 RPC 的两种解释，**未实机确证**。
   合并时 path B 必须保持默认关闭，且不得与里程碑路径同时启用。
3. path A 的 `shareId` 表来自逆向，`4/6/12/7/31` 是触发型上限，不进每日循环。
4. `c_share` 是否在 PC 渠道被 `sys_noAd` 关闭未验证。
5. 水位/金币等余额变化需实机观察。

## 6. 技术约束

- 新模块 `work/video-reward.mjs`：纯函数 + 注入式 `request()`，无全局 WS 依赖
- 接线点：`work/inspect-garden-dryrun.mjs`
- 契约：`work/automation-game-contract.mjs` 登记新增 iface
- 打包：`work/system/package-green.mjs` 的 WORK_FILES
- 语法检查：`package.json` 的 check 脚本
- 经验保护：`gs.shopGiftbag.enter` 等只读/无经验接口需显式归类，避免被经验保护永久跳过

## 7. 验收

见 acceptance.md：单测（`video-reward.test.mjs`）、契约基线、关闭状态下零行为变化、
开启后单 shareId 单次实机冒烟。
