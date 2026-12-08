# 验收标准（激励视频奖励逐入口审计）

Status: Draft

## 自动验收（只读阶段）

- [x] A1 `c_share` 全表 88 行已提取，字段 `id/name/tag/limitType/limit/rwWay/hasShare/hasVideo/shareVideoConv/award/pram/cd/openId/shareBg` 完整
  - 结果：88 行，v522_0_8 → v522_0_14 **0 增删 0 变更**
- [x] A2 `c_shop_giftbag` 20 行已提取，type=1 行唯一（id=1, shareId=8, dLimit=["4"], cd=7200, items=[[1,5],[1,6],[1,7],[1,8]]）
- [x] A3 `c_open` 394 行已解码，11 个相关 openId 状态全部核对（仅 `share_ShopFreeDmd2` closed=1）
- [x] A4 `game.js` 中 56 处 `UT.share` 全部定位，7 个重点入口给出证据偏移与原样片段
- [x] A5 `gs.usr.share` RPC 定义、`shareOverRwd`/`checkShareOpen`/`refreshFuncMap` 语义均有字节级证据
- [x] A6 `c_item` 道具 id 对照核对：1=元宝、7=水滴、11=金币、15=公会财富、53=公会币、1006=珍珠、1106=绸缎、1340=建材

## 人工验收

- [ ] M1 8（免费元宝礼包）：实机 +5~8 元宝，且第二轮因 cd 7200s 跳过
- [ ] M2 9（水车）：额度重置后 +30 水滴
- [ ] M3 10（珍珠）：+500 珍珠，limit=2 生效
- [ ] M4 13（水滴补领）：补 `ext.id` 后能领
- [ ] M5 14（公会建设）：补 `ext.id=1` 后 +10 元宝
- [ ] M6 11（双倍金币）：确认 buff 状态字段，不用背包差值判定

## 明确未验证项（不得标记为通过）

- PC 渠道 `c_share` 是否被服务端 `sys_noAd` 关闭
- 服务端是否严格按 `c_share.limit` 校验（vs 仅客户端）
- `limitType=1` 的服务端重置时区（推断为按天，未确证服务端侧）
- share 15 的实际奖励数量（静态表无对应礼包行）
