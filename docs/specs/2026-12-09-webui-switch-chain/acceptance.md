# 验收标准（WebUI 开关连锁重构）

Status: Draft（当前无实现，全部为「待验证」）

---

## 一、自动验收（可脚本化）

| # | 项 | 标准 | 当前状态 |
|---|---|---|---|
| A1 | 模型层单测 | node --test work/system-switch-chain-model.test.mjs 全绿，且覆盖水车 4 组合 × 从属 7 组 × 通知 3 类 | 待验证 |
| A2 | 语法检查 | --check 通过所有改动的 .js | 待验证 |
| A3 | 受影响回归 | node --test work/system-queue-dashboard-view.test.mjs work/system-public-app.test.mjs work/system-ui-copy.test.mjs work/waterwheel-state.test.mjs 全绿 | 待验证 |
| A4 | 无新增设置键 | profile-store.mjs 的 diff 只含注释，DEFAULT_PROFILE_SETTINGS 31 键不变 | 待验证 |
| A5 | 无新增依赖 | package.json 未改 | 待验证 |
| A6 | 文件规模 | 新增模型文件 ≤ 300 行；queue-dashboard-view.js 增量 ≤ +120 行 | 待验证 |

## 二、人工验收（浏览器，6 条）

| # | 步骤 | 期望 |
|---|---|---|
| M1 | 打开控制台 → 队列看板 → 水车卡 | 只有 1 个父开关 + 1 个「视频桶怎么处理」单选组（4 项）+ 本轮预计行；原两个并列 checkbox 消失 |
| M2 | 依次切换 4 个选项 | 每次只弹 1 个 toast；刷新后选项仍与账号设置一致；无中间态回跳 |
| M3 | 关闭「领取水车水桶」 | 单选组整组禁用（与现有 3 组从属禁用行为一致，不回退） |
| M4 | 「看视频奖励」卡 | 商城水滴礼包一行带「⚠ 当前版本没有可领礼包」；双倍金币行下方有「花架 / 团队单 49/99 依赖它」 |
| M5 | 任一订单/任务卡片 | 12 处「受经验保护约束」徽标可见；经验保护卡有「越过保护线后全部涨经验动作暂停」说明 |
| M6 | 全页 | 浏览器控制台无报错；样式与现有卡片一致（无新主题、无布局跳动） |

## 三、必须同时满足的「不变式」

1. **默认值不变**：31 个设置键默认值与 work/system/profile-store.mjs:29-100 完全一致（改造只改呈现）。
2. **执行侧不变**：inspect-garden-dryrun.mjs / waterwheel-state.mjs / video-reward.mjs 一行不改
   （T0-2 若选 B 属例外，需单独 spec）。
3. **禁用逻辑不回退**：现有 3 组从属禁用（skip←waterwheel、highestStory←story、highestNote←note）必须保留。
4. **不谎报**：任何未实机验证的收益数字必须标「约 / 未实机验证」。

## 四、本轮（只读侦察）已完成

| 项 | 状态 |
|---|---|
| 31 个设置键两处默认值逐项比对 | 已完成，31/31 一致 |
| 水车视频桶客户端原始逻辑取证（game.js 反混淆片段） | 已完成 |
| 水车 4 种开关组合的真实行为推导（基于代码路径） | 已完成，**未实机验证** |
| 注释/文案漂移清单 10 处 | 已完成 |
| UI 重构方案（6 组 + 单选/从属规则） | 已完成（方案，无代码） |
| 水车组合实机验证 | 未做（需用户授权账号，见 tasks T0-1） |