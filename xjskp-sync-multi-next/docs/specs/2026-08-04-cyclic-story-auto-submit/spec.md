# 莳花纪闻自动提交规格

Status: Complete
Date: 2026-08-04

## 目标

依据官方 `391.0.25` 客户端和当前 `g-data.2f3f6.text`，为 `xjskp-sync-multi-next` 增加“莳花纪闻”订单自动提交能力。

## 官方客户端事实

- 活动：`actCyclicStory`，`tmpType = 4003`，名称“莳花纪闻”。
- 活动货币：item `1108`，名称“花史残页”。
- 当前订单：`act.ext.cyclicStory.orderInfo`。
- 单个订单协议固定为 `{ orderId, flowerId, orderTime, validTime }`，因此每单只消耗 `flowerId` 指向的一种花；数量为 `c_actCyclicStory[orderId || 1].cost`，没有第二种花或其他提交材料。
- 提交接口：`gs.actCyclicStory.recvOrderRwd({ batchId, orderIdx })`。
- 客户端红点条件：活动 phase 为 `2`、订单 `validTime <= now`、库存中的 `flowerId` 数量不少于 `c_actCyclicStory[orderId || 1].cost`。
- phase 不是活动记录的 `status`。官方 `getPhase(0)` 使用 `bms / ems / duration_before / duration_after` 和当前时间实时计算：`0 未开放 / 1 预告 / 2 进行 / 3 兑换 / 4 结束`。
- 官方奖励展示公式：前 `$expValueMax = 400` 单显示经验；经验为 `ceil(c_flower[flowerId].exp * cost * ($expValue / 10000))`，当前 `$expValue = 12500`。
- 每单还固定展示金币 `ceil(c_flower[flowerId].gld * cost * ($goldValue / 10000))`；配置奖励数量乘以花朵品质对应的 `$qualityValue`。当前 `$goldValue = 20000`，各品质倍率均为 `1`。
- 当前配置有 4 档数量：80、90、100、120；奖励分别为花史残页 8、9、10、12。
- 最新静态配置包含 532 条有效 `c_flower`、1,345 条有效 `c_flowerArt` 和 5,976 条有效 `c_item`；花名派生文件已由该配置重新生成。

## 实现规则

1. 按官方时间字段实时计算 phase，只在活动存在、phase 为 `2` 且 batchId 有效时处理；绝不把活动记录 `status` 当作 phase。
2. 先调用 `gs.actCyclicStory.enter({ batchId })` 刷新活动真值。
3. 只提交倒计时已结束、配置完整、花朵库存足够的当前订单。
4. 每次只提交一单，成功后再次 `enter`，按刷新后的状态重新规划。
5. 单轮最多提交 3 单，避免异常响应造成无限循环。
6. `recvOrderRwd` 纳入现有经验保护；经验预测未知时失败关闭。
7. 单个订单失败后停止本轮莳花提交，不继续发送其他莳花写请求。
8. 状态 JSON、自动化队列、日志和周期摘要必须暴露可提交数、成功数和失败数。

## 明确排除

- 不调用 `reRandomOrder`。
- 不调用 `removeOrderCd`，不花元宝跳过倒计时。
- 不调用 `giftBuy`、`resetGiftCd`、进度奖励 `recv` 或商店购买。
- 不修改种植、居民订单、组团订单或其他活动规则。
- 默认构建和离线验收不执行真实账号写接口，也不自行启动或重启自动化循环；真实运行验收必须取得单独明确授权。

## 风险控制

- 客户端代码没有直接写出 `gs.actCyclicStory.enter` 字符串；控制器继承 `ActBaseCtrl.enter`，且官方参数 schema 明确为 `{ batchId }`。因此将其作为只读刷新接口使用，并保留独立日志。
- `recvOrderRwd` 可能增加玩家经验和消耗 80 至 120 朵花，不能绕过经验保护，也不能用离线测试冒充真实账号验收。
- 工作区已有未提交修改；实现只做定点增量，不覆盖或整理既有改动。
