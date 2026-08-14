# 任务拆分

Status: Frozen

> 用户已于 2026-08-09 确认并冻结需求；每次只执行一个 Task，先补失败测试再实现。

## T1 水车状态层建模官方视频桶基础领取动作

- 目标：按官方客户端规则为视频桶增加可选 `skip → recv` 复合动作，不发送网络请求。
- 计划改动：
  - `work/waterwheel-state.mjs`
  - `work/waterwheel-state.test.mjs`
- 实现要点：
  1. `WATERWHEEL_IFACES.skip = "gs.waterwheel.skip"`。
  2. `summarizeWaterwheelStatus(sync, { autoReceiveEnabled, skipVideoBuckets })` 继续用 `advList.includes(count + 1)` 识别视频桶；父关闭时保留资源状态但不生成动作。
  3. 子开关关闭时 reason 为 `next-bucket-video-retained`，无动作。
  4. 子开关开启时生成 `receiveWaterwheelVideoBucketBase` 复合动作，接口顺序为 `[skip, recv]`，参数均为 `{}`。
  5. 状态层不假定 skip 会推进 `count`；领取结果仍由 recv 后同步状态确认。
- 验收：普通桶 recv、视频桶保留、视频桶基础领取复合动作三类纯函数测试通过。

## T2 设置体系加入两个账号级开关

- 目标：账号设置支持父开关 `autoReceiveWaterwheelBuckets=true` 和子开关 `skipWaterwheelVideoBuckets=false`，只接受布尔值。
- 计划改动：
  - `work/system/profile-store.mjs`
  - `work/system-profile-store.test.mjs`
  - 必要时补 `work/system-server.test.mjs` 与 `work/system-process-manager.test.mjs` 的设置链断言
- 验收：默认值、保存 `true/false`、拒绝字符串、runtime settings 写入均有自动测试。

## T3 自动化读取并执行父子开关

- 目标：开关关闭时短路水桶领取，开启时保持现有行为。
- 计划改动：
  - `work/inspect-garden-dryrun.mjs`
  - `work/inspect-garden-cycle.test.mjs`
- 实现要点：
  1. 自动化侧 profile 默认设置和 normalize 加入两个键。
  2. 新增单一设置读取函数，分别返回 profile 配置值、结合 `AUTO_HANDLE_WATERWHEEL` 后的实际生效值、来源和原因。
  3. 父开关关闭时在任何 `gs.waterwheel.recv/skip` 前短路。
  4. 视频桶且子开关开启时调用 `skip({})`；skip 请求成功后立即对当前桶调用 `recv({})`。
  5. skip 只合并状态，不单独计领取；recv 后继续执行现有水滴同步、权威刷新和基础水滴差值校验。
  6. skip 失败不调用 recv；skip 成功但 recv 失败时记录失败阶段并停止本轮，禁止本轮重复 skip；下一轮先 enter 刷新再按当前桶状态重判。
  7. 成功复合动作可记录 `videoBaseReceivedCount`，并正常计入 `receivedCount`。
- 验收：父关闭无写请求、子关闭保留视频桶、子开启严格 `skip→recv`、skip 失败不 recv、recv 失败不重试 skip 均有回归测试。

## T4 状态与队列随父子开关调整

- 目标：关闭时状态 JSON 和控制台队列不再显示待领取，同时保留水车资源状态。
- 计划改动：
  - `work/inspect-garden-dryrun.mjs`
  - 对应状态/循环测试
- 实现要点：
  1. 暴露 `configuredAutoReceiveEnabled/effectiveAutoReceiveEnabled` 与 `configuredSkipVideoBucketsEnabled/effectiveSkipVideoBucketsEnabled`；保留 `autoReceiveEnabled`、`skipVideoBucketsEnabled` 短名时，其语义固定为实际生效值。
  2. 父关闭时 `pendingWaterwheelActions=[]`，水车队列行 `pending=0`，状态文案说明开关关闭。
  3. 视频桶且子开启时状态动作显示“跳过视频并领取基础水滴”；子关闭时显示保留视频桶。
  4. 汇总分别记录普通桶领取与视频桶基础领取数量；两者成功后都进入 `receivedCount`。
- `waterDropText`、水桶余量、下一桶及视频桶标记继续来自现有状态汇总。
- 验收：状态关闭、待处理归零、资源信息保留三项同时成立。

## T5 水车卡片增加父子开关

- 目标：“水车水滴”卡片渲染并增量更新账号级开关。
- 计划改动：
  - `work/system/public/queue-dashboard-view.js`
  - `work/system/public/app.js`
  - `work/system-queue-dashboard-view.test.mjs`
  - `work/system-public-app.test.mjs`
- 实现要点：
  1. 水车卡片新增父控件 `waterwheelBucketReceiveToggle`、文案“领取水车水桶”和“开启/关闭”状态。
  2. 父控件下新增缩进子控件 `waterwheelVideoBucketSkipToggle`、文案“跳过视频桶”，并显示“跳过视频观看，领取当前桶基础 3–7 水滴；不是丢弃该桶”的说明。
  3. 父关闭或无账号时子控件 disabled，但不覆盖保存值。
  4. 两个控件的 checked 只来自当前 profile 保存值；自动化状态单独显示实际生效值和 `runtime-disabled/profile-setting-disabled` 原因，不能覆盖控件。
  5. 两个 change 事件分别保存对应设置，加入失败回滚控件映射。
- 验收：首次渲染、状态变更、重复渲染零写入、保存事件和失败回滚映射均有测试。

## T6 回归、文档与运行边界确认

- 目标：完成离线回归并更新验收记录。
- 计划改动：本需求目录的 `acceptance.md`、`progress.md`、`notes.md`。
- 验收：
  - 定向测试通过。
  - `npm run check` 通过。
  - `npm test` 通过，或如有预存在失败则提供可复核证据并确认与本需求无关。
  - 不擅自启动服务或操作真实账号；若用户另行授权运行验证，必须使用用户可见的独立控制台窗口。
