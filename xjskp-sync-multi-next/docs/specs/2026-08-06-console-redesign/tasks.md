# Tasks

## 阶段 A：原型（已完成）

## Task 1：产出高保真静态原型 ✅

- 目标：独立于业务代码，产出一个可双击打开、展示重构后布局与视觉的高保真静态原型。
- 输出：`docs/specs/2026-08-06-console-redesign/prototype/index.html`（含内嵌 CSS + 少量 JS 用于视图切换与模拟数据）。
- 验收：浏览器打开后可见侧边栏导航 + 顶部状态条 + 五个视图；点击导航可切换视图；模拟数据完整呈现。

## Task 2：编写原型视觉规范（设计 token 说明） ✅

- 目标：在原型内以注释形式或文档说明色板、间距、圆角、字体、状态色等设计 token，供实现阶段复用。
- 验收：原型文件头部包含 CSS 变量设计 token 块。

## 阶段 B：正式版改造（Frozen 后执行）

## Task 3：冻结后正式重构自动化监控页面

- 前置：用户确认 spec 后，状态改为 Frozen。
- 目标：按原型改造正式版 `release/xjskp-sync-multi-next/work/system/public/` 的自动化监控页面：
  1. 常用 tab「普通居民订单」卡片改造为 6 槽位展示（对齐 `queue-collections-view.js` 契约）。
  2. 莳花纪闻 tab 改为整行大卡片（统计区 + 自动提交 + 阶段状态 + 3 提交面板 + 空态）。
  3. 组团订单 tab 改为整宽卡片（保护控制 + 最近 7 天按天分组归档 + 详情链接）。
- 验收：三块展示与原型一致；真实数据渲染不破版；切换账号联动正确。

## Task 4：样式对齐与视觉收尾

- 目标：在 `styles.css` 补齐槽位、莳花纪闻面板、组团归档样式，对齐原型最终视觉（状态色、间距、圆角）。
- 验收：对比原型逐项核对视觉一致；lint 0 错误。

## Task 5：数据契约校准与回归

- 目标：对照真实 `status.queue`、`gardenData.ordinaryResidentOrders.orders`、`cyclicStory`、`team-orders` API 数据，校准 view 字段映射与渲染输出。
- 验收：真实数据渲染后布局不破版，空状态/错误状态正常；`node --check` 通过；相关回归测试通过。
