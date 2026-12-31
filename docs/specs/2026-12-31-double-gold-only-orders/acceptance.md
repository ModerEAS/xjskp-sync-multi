# 验收（r128）— 离线部分

- [ ] 顾客订单：无 buff / 余量不足 → `waiting-double-gold`、`canFinish=false`、`getAutoSubmitCustomerOrderActions` 无 finish 步骤；有效 buff → finish 动作仍按原结构；`make-art-ready`/拒绝动作等待期不被阻塞。
- [ ] 居民普通订单：无 buff / 余量不足 → `waiting-double-gold`、`canFinish=false`，普通动作 0；有效 buff → 普通动作存在；视频/特殊分支不回归。
- [ ] 宫廷订单：默认忽略值翻转为强制，`PALACE_ORDER_REQUIRE_DOUBLE_GOLD` 未设或=1 时无 buff 不发；显式 `ignoreDoubleGold:true`/env=0 才恢复旧放行。
- [ ] 花架：未 ready → 0 个 `recvSellMoney`、`receivedCount=0`；不把被拦的 collectable 当空槽上架；有真实空槽时 make/sell 仍生成；有效 buff → 原逐件收与上架逻辑保持。
- [ ] 四个 skip 日志固定 step、字段白名单、无余额/账号/原始时间文本/错误原文；每轮有界。
- [ ] 所有旧断言按新需求更新，不删测试；目标+相邻单测、typecheck、node --check、check 全绿。
- [ ] 文档注明未实机、5201/视频续期边界、残余风险。

实机验收（本轮不做，待授权）：仅测试号，无 buff 窗口四类 0 金币入账请求；buff 有效窗口成功；等待期准备动作持续；到账倍率核对；主号零操作。