# 最小实现计划（r128）

日期：2026-12-31。依据：`spec.md`、用户原话、lead 指派。

## 审计结论（只读代码，2026-12-31）

- 顾客：`customer-order.mjs:383` 生成 `customerDoubleGoldGate` 并传入 `normalizeCustomerOrder`，但 `gate` 只解构（146）未参与状态/动作判定；`order-actions.mjs:229` 的完成动作只看 `canFinish`/`flowerCurrencyDecision`。→ 无门控。
- 居民普通：`resident-order.mjs` 的 `summarizeOrderFlowerStatus` 没有 doubleGold 字段/判定；`order-actions.mjs:217` 普通订单仅按 `canFinish && !isVideo && boxId`。`ordinary-resident-order-line` 每轮重新 `summarizeOrderFlowerStatus` 后再经 `getOrdinaryResidentPreflightActions`→`getAutoSubmitOrderActions`。→ 无门控。
- 宫廷：`palace-order.mjs:99` 默认 `ignoreDoubleGold = options.ignoreDoubleGold !== false`（默认忽略）；`garden-palace-order-line.mjs:81` 与 `order-status-log.mjs:85` 均按 `env !== "1"` 默认忽略。阈值/分支已存在（`waiting-double-gold`），只是默认未启用。
- 花架：`flower-rack-state.mjs` 已算 `doubleGoldGate.ready`（`remainingMs > 60s`），但注释 116 明言双倍只影响金额、不影响是否收；`collectableRows` 总生成 `recvSellMoney`，`emptyOrCollectedRows = empty || collectable` 仍把它们当可上架槽位。→ 无门控。
- 其它入口：`getAutoSubmitOrderActions` 还被 `special-order-submit-line`（未传普通自动提交开关→无 ordinary actions）、状态文档（只读展示）调用；`getAutoSubmitCustomerOrderActions` 被 `customer-order-line` 循环/复评与状态文档调用；`getAutoSubmitPalaceOrderActions` 只被宫廷线与状态文档调用；`recvSellMoney` 仅 `flower-rack-state.mjs` 生成、`garden-flower-rack-line.mjs` 执行（受限 `AUTO_ONLY=flower-rack` 也走同一 summary）。
- 视频续期：见 `spec.md` 第二半与 `audit.md`；现有 active 跳过/到期尝试符合证据，不改。

## 步骤

1. 新增红测文件 `work/double-gold-only-four-flows.test.mjs`（四类各：无 buff 0 动作/不足余量 0/有效放行/边界与时间推进/准备动作不阻塞/日志字段脱敏）。
2. 最小改生产代码：customer-order、resident-order、palace-order、garden-palace-order-line、order-status-log、flower-rack-state、garden-flower-rack-line；不新增设置，不改请求顺序。
3. 更新被新需求推翻的旧测试断言（只把过时默认改为新规则/补有效 buff），不以删测代替。
4. 目标测试 + 相邻订单/花架/时间权威测试 + `npm run typecheck` + `node --check` 改动文件 + `npm run check`。
5. 写 `audit.md`、更新 `progress.md`/`acceptance.md`/`notes.md`。

## 实机预算

本轮 0 请求、0 实机、0 启停、0 网络。后续实机需 lead 单独授权，只测试号、先定预算；不拿本轮单测声称实机到账。

## 待定/风险

- 未在真实服务端验证 buff 倍率；花架收取时是否真的按 `videoDouble` 2 倍，只沿用既有客户端证据。
- 主循环 `inspect-garden-dryrun.mjs` 的旧注释仍说“刷不到 buff 按 1 倍绝不阻塞”，本轮按规则不写该文件（dryrun-integrator 专属），交 lead 提 patch。
- `AUTO_ONLY=flower-rack` 受限实机路径共用 summary，若其测试 fixture 未给有效 buff 会随新门控变红，按新要求更新测试不改生产旁路。
- 旧 env `AUTO_CLAIM_SHARE_IDS` 可追加 share11 且未过 active 门，当前日志未走该来源；仅记录不下手。