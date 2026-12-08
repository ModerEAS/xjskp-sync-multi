# 任务拆分（激励视频奖励逐入口审计）

Status: Draft（只读阶段仅完成任务 1–3）

| Task | 目标 | 依赖 | 验收方式 | 状态 |
| --- | --- | --- | --- | --- |
| T1 | 从 `focus-dumps.json` 提取 `c_share` 全表（88 行）与 `c_shop_giftbag`（20 行），确认 limit/cd/award/openId 字段 | 无 | 逐字段打印对照，v522_0_8 与 v522_0_14 差分为 0 | ✅ 完成 |
| T2 | 解码本地 `c_open`（394 行），确认各 share openId 的 `closed` 状态 | 无 | `share_ShopFreeDmd2` 检出 `closed=1`，其余 10 个未关闭 | ✅ 完成 |
| T3 | 在 `game.js` 中逐入口定位 `UT.share` 调用点，提取**确切的 ext 形状** | 无 | 56 处 `UT.share` 全部列出，重点 7 入口给出偏移+原样片段 | ✅ 完成 |
| T4 | 交叉核对 `order-state.mjs` 对 shareId 5/19/34 的既有覆盖 | 无 | 确认 `ORDER_VIDEO_SHARE_IDS` = 5/19/34 且已实机验证 | ✅ 完成 |
| T5 | 输出实现缺陷清单 D1–D5 | T1–T4 | 每条缺陷有客户端证据 + 工程落点行号 | ✅ 完成 |
| T6 | 实机数据交叉复核（Q1–Q5） | fix-giftbag-path 实机完成 | 只读日志比对，不自行跑 once | ⏳ 阻塞中 |
| T7 | 若 lead 派单修 D1/D2/D3 | T5 + 用户确认 | 先写失败测试再改，遵守 TDD | ⏳ 未启动 |

## 说明

- T1–T5 全程只读，未修改任何业务代码。
- T6 需等 fix-giftbag-path 释放实机窗口；本代理只读 `runtime/logs/2088422287159905`。
- T7 属于代码修改，须 lead 明确派单且需求目录状态改为 Frozen 后才可执行。
