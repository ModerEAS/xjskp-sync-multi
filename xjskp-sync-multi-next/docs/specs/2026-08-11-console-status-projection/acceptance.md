# Acceptance

1. 默认状态接口不包含 `gardenStatus`、`orderStatus` 或 `logs`，且投影覆盖现有控制台卡片依赖字段。
2. `?full=1` 返回旧结构，artifact 原始 JSON 链接仍可打开。
3. 同一状态使用响应 ETag 再请求时返回 304；状态变化后返回 200 与新 ETag。
4. 自动 5 秒轮询只发起 `/api/runtime` 与当前账号 `/status` 请求。
5. 首屏仍加载账号列表、迁移状态和游戏版本；手动刷新仍能重新加载这些静态数据。
6. 未进入组团订单页签时不请求组团订单；进入后加载并展示。
7. 真实页面无 console error/warn，账号切换后摘要与选中态一致。
8. `npm test` 与 `npm run check` 通过。

