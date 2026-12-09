# 拆分批次

> 原则：**一次一批，一批一提交**。每批拆完必须先跑测试确认数字不变，再开下一批。
> 批次顺序按「风险从低到高、依赖从叶子到根」。

## 批次 0：dryrun 底座七个模块（进行中）

| 模块 | 声明数 | 行数 | 状态 |
| --- | ---: | ---: | --- |
| `garden-resource-status.mjs` | 6 | 36 | ✅ |
| `garden-action-time.mjs` | 9 | 131 | ✅ |
| `garden-item-utils.mjs` | 7 | 132 | 🔄 |
| `garden-plant-context.mjs` | 1 | 206 | ⏳ |
| `automation-errors.mjs` | 16 | 240 | ⏳（**最后搬**，三个新功能依赖它） |
| `game-protocol-codec.mjs` | 15 | 198 | ⏳ |
| `game-protocol-gateway.mjs` | — | ~250 | ⏳ |

## 批次 1：dryrun 业务功能模块化（最大工程）

把 1.7 万行剩余部分按业务能力拆开。候选边界（按域）：

| 域 | 说明 |
| --- | --- |
| 状态读取与账本投影 | 同步包解析、各类账本字段 |
| 永续动作 | 浇水 / 施肥 / 除草 / 收获 / 播种 |
| 订单线 | 顾客单 / 居民单 / 团队单动作 |
| 花架线 | 上架 / 收货 / 选目标花艺 |
| 商店线 | 材料商店 / 礼包 |
| 奖励领取线 | 每日任务 / 宝箱 / 视频 / 分享 / 邮件 / 签到 / 花艺三线 / 周活跃 |
| 经验保护线 | 门槛计算 / 放行判定 |
| 轮次编排 | 主循环与汇总 |

## 批次 2：dryrun 测试拆分

`work/inspect-garden-cycle.test.mjs` **17832 行**（比源码还大）→ 按域拆成 `inspect-garden-cycle.<域>.test.mjs`。

## 批次 3：订单线

`order-state.mjs`(2707) + `team-order-runner.mjs`(2593) + 测试 `order-state.test.mjs`(3996) / `team-order-runner.test.mjs`(4579)

## 批次 4：控制台后端

`system/process-manager.mjs`(2266) + `system/server.mjs`(2180) + `system/profile-store.mjs`(1418)

## 批次 5：控制台前端

`system/public/app.js`(3871) + `styles.css`(2758) + `queue-dashboard-view.js`(1355) + `profile-settings-transaction-state.js`(1394)

## 批次 6：状态与经验

`garden-state.mjs`(1639) + `experience-guard-state.mjs`(1532) + `experience-settlement.mjs`(1463)

## 批次 7：杂项

`sync-latest-static-config.mjs`(1471) + `account-command-gateway.mjs`(1336)

## 提交纪律

每批一个 commit：
```
refactor(<scope>): 拆分 <文件名> 为 <N> 个功能模块（纯搬迁，测试数字不变）
```
