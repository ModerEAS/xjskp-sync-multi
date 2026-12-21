# 风险与待确认（2026-12-21 · task-127）

## 未实机风险（重要）

1. **开种请求的真实效果未知**：gs.cultivate.cultivate 是客户端按钮发出的接口；配置/客户端只确认参数 {flowerId}。但客户端开种前还会校验 4 个材料选择位（_tap_btn_start 检查 this._select[0..3]，缺则提示 2090）和材料库存（2083）。直接发 {flowerId} 服务端是否接受、是否扣 culCost、是否还把 status 置 1 与设置 culTime，都没有实机回包证据。若服务端要求额外参数/选择位，预期会返回错误码，本轮会记 accepted:false + 30 分钟冷却，不会重发。
2. **status=1 的语义**：客户端 getList(0/1/2) 与 checkPlant 表明 0 待开种、1 培育中（按 culTime 倒计时）、2 已可领取/可种植；而既有 recv 文档把 status===1 直接当「已成熟待领取」。本轮新增的 recv 守卫只按本地 now+culTime+2min 遮住刚开种的花；真正「status=1 但未到 culTime」是否会被服务端拒绝、拒绝后既有 recv 会不会按每花只试一次永久跳过，需要实机核对。若服务器 culTime 起算点/时区/时间偏差与本地不同，2 分钟余量可能不够；建议实机先验证守卫再放量。
3. **首次成熟领取链未验证**：开种 → 等 culTime → recv → share7 这条新组合没在实机跑过；既有 recv/share7 的实机证据是之前已成熟的状态，不能直接外推。
4. **本地时钟**：守卫用本地 Date.now()，不依赖服务端 timeTrusted；若本机时钟大幅漂移，可能提前/延后 recv。延后无害；提前有风险（见上）。
5. **升级与种植缺口**：新花 recv 后是否进升级候选、精英道具(22xxx)是否够、lvl 是否已>=2、库存是否为 0，都要看下一轮真实快照；当前 23008 库存 0，现有种植只选 bag[flowerId]>0 且 lvl>=2 的花，所以不会自动补库存。本版没有实现购买种子/鲜花，也不应该猜。
6. **材料账本口径**：直接读 $usrTot.data.bag 的现值；不合并 itemAddChg 的增量，不预测。缺快照 fail-closed；若真实同步不写 bag（仅 lazy itemMap），getBag 的兼容路径会退化为未知→不发（可接受的安全方向）。
7. **次数窗口**：按滚动 24h 用 attempts.atMs 计算（不是自然日 0 点）；「当日上限」与既有 recv 的本地日键口径略不同，文档已写清，若后续需要统一可另改。
8. **状态文件/回滚**：不要手删 runtime/system/cultivation-starts/<profileId>.json；它记录每花已尝试和预计成熟时间，删了等于丢去重，开种/recv 可能重发或抢跑。关闭只去 env；回滚代码用 git 还原（但本次未 commit）。

## 发现的原设计/未改项

- 既有 recv 没有 culTime 判定（已加可选守卫，默认不传保持原逻辑）。若后续想彻底用服务端 culTime 判成熟，需要另立 spec + 实机确认字段格式。
- 自动拒绝策略、花艺未激活、花瓶未知等属于 docs/specs/2026-12-21-customer-order-stock 的范围，本任务不改。
- 既有种植按 bag[flowerId] 判库存（flowerId vs 种子 21xxx 的口径疑问在旧 docs 里仍是未决项），本任务也不去猜。

## 实机前建议（不在本轮执行）

- 先用只读日志/快照确认：目标订单 uncultivatedFlowers 有且仅有 1 个候选；该花 cultivateMap.status=0；bag 覆盖 culCost；无旧 pending/attempts。
- 先默认关 once 验证零请求；再开 env 单次 once，核对恰好 1 条 cultivate、回包字段、status/culTime 变化、材料扣减；若失败读错误码后停，不绕过冷却重试。
- 任何额外请求/重试都要重新报预算批准。

## 本轮未做

- 未实机、未重启服务、未操作账号、未发请求。
- 未 git add/commit/push，未建分支/worktree（单分支 main）。
- 未改 customer-order*.mjs、order-actions.mjs、work/fixtures/**；work/system/ 仅按五件套改 package-green.mjs 并保留其他代理的改动。
