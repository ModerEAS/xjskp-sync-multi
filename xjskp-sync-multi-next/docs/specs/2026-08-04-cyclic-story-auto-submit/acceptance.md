# 莳花纪闻自动提交验收

Status: Complete

- [x] 当前官方包与配置证据记录为 `391.0.25` / `g-data.2f3f6.text`。
- [x] 状态解析只选择 `tmpType = 4003` 的活动，并只把 phase `2` 视为 active。
- [x] phase 按官方 `bms / ems / duration_before / duration_after` 实时计算，不把活动记录 `status` 当作 phase。
- [x] `orderInfo`、订单档位、花朵库存、倒计时和奖励均由真实字段解码。
- [x] 单个订单只消耗协议中唯一 `flowerId` 对应的一种花，数量严格来自订单档位 `cost`。
- [x] 面板完整显示残页、金币和经验预计奖励；品质倍率按当前官方 `$qualityValue` 处理。
- [x] 仅倒计时结束且库存足够的订单生成 `recvOrderRwd` 动作。
- [x] inactive、缺 batchId、缺配置、缺时间或库存不足均不发送提交。
- [x] 提交参数严格为 `{ batchId, orderIdx }`。
- [x] 成功后重新 `enter` 并按新状态规划，单轮最多 3 单。
- [x] `recvOrderRwd` 进入经验保护，前 400 单按官方公式预测，之后预测为 0。
- [x] 刷新、去冷却、礼包、进度奖励和商店接口没有被自动调用。
- [x] `garden-status.json`、自动化队列和周期摘要包含莳花纪闻状态与计数。
- [x] 最新客户端包、资源配置、静态配置、花朵/花艺/物品表和 535 条花名已同步。
- [x] 定向测试通过。
- [x] `npm run check` 通过。
- [x] 全量 `npm test` 通过（786/786）。
- [x] 取得用户授权后通过官方脚本受控重启，服务和账号循环稳定为 `ready/running`。
- [x] 真实 batch `286` 按官方时间字段确认为 phase `2`，记录状态 `status = 1` 未被误用。
- [x] 已记录 3 单真实 `recvOrderRwd` 成功及每单提交后的 `enter` 证据，预测经验与服务端实发一致，且 `cycleErrorCount = 0`。
