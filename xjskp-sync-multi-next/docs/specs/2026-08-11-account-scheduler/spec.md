# 账号级调度器与共享权威快照规格

Status: Implemented and Accepted

## 背景

真实运行日志确认，单账号在两次业务循环之间仍每 5 秒执行一组游戏端刷新：`lazySync`、土地、庄园土地、水车状态，随后再次执行经验保护 `lazySync`。每轮 30～58 秒休眠约产生 6～11 组重复请求；资产同步又独立执行一次 `lazySync`。低频模块也缺少统一的账号级到期时间。

## 目标

1. 每个账号会话只创建一个调度器，不跨账号共享可变状态。
2. 调度项统一记录 `nextRunAt`；未到期模块不得访问游戏接口。
3. 空闲阶段的状态、资产和经验观察共用一次权威快照，不再各自刷新。
4. 状态产物仍可按 5 秒节奏由缓存快照生成，但默认不因此访问游戏接口。
5. 权威快照默认每 30 秒刷新一次；在线心跳保持 60 秒语义。
6. 动作前经验保护、动作后结算复核、订单动作后的权威回读保持原有强制刷新语义。
7. 以相同时间窗口对比，空闲游戏接口请求数至少下降 80%。

## 非目标

- 不进入第 6 项，不拆分 `inspect-garden-dryrun.mjs` 的业务域结构。
- 不改变种植、浇水、收获、订单结算、经验保护和付费规则。
- 不跨 Worker 合并不同账号的快照或调度状态。
- 不改变控制台 API 路径和现有启动入口。
- 不引入第三方队列、数据库或消息中间件。

## 设计约束

- 调度器是账号会话内对象，由主循环同时传给业务循环和空闲等待。
- 权威快照刷新必须 single-flight；同一账号同一时刻只有一个刷新任务。
- `nextRunAt` 只能在对应执行完成或明确延期时推进，时间回拨不得形成忙循环。
- 低频业务模块首轮仍执行；后续按 `nextRunAt` 到期执行。
- 未显式配置的旧 `ASSET_SYNC_INTERVAL_SECONDS` 不再启动第二套默认资产刷新；显式配置仍保留兼容路径。
- `STATUS_REFRESH_INTERVAL_SECONDS` 继续表示状态产物节奏；新增 `ACCOUNT_SNAPSHOT_INTERVAL_SECONDS` 表示权威快照节奏，默认 30 秒。
- 调度摘要不得包含 token、cookie、请求参数或完整服务端响应。

## 模块默认节奏

| 调度项 | 默认间隔 | 说明 |
| --- | ---: | --- |
| `authoritativeSnapshot` | 30 秒 | 共享 `lazySync`、土地、庄园土地与水车状态 |
| `statusArtifact` | 5 秒 | 只使用当前账号缓存快照写状态产物 |
| `onlineHeartbeat` | 60 秒 | 维持在线状态 |
| `flowerUpgrade` | 5 分钟 | 首轮执行，确定性拒绝退避仍保留 |
| `fmlLand`、`flowerRack` | 2 分钟 | 成熟/出售类低频扫描 |
| `pearl`、`materialShop` | 5 分钟 | 雇佣、商店类低频扫描 |
| `cyclicStory`、`cyclicNote` | 2 分钟 | 周期活动扫描 |

核心土地处理、水源判断、订单与主任务在本项仍按原业务循环执行，避免改变时效和结算顺序；它们后续可在同一调度器上继续收敛，但不作为本项验收前提。

## 兼容性

- 不传 `accountScheduler` 直接调用 `runGardenCycle` 或 `waitWithOnlineHeartTick` 时仍可独立运行。
- 显式传入旧测试间隔时保持可控的毫秒级测试行为。
- `runAutomationSession`、`runGardenCycle`、`waitWithOnlineHeartTick` 的既有调用方式保持有效。
