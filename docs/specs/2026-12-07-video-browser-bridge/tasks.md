# tasks：视频 / 广告单「模拟浏览器」备选方案

Status: Draft
> Draft 阶段只允许侦察与文档；下列 Task 2 起在 **Status: Frozen** 之后才能执行。
> 每个 Task 都能独立执行、独立验收。

---

## Task 1（已完成）｜客户端取证：服务端是否要求广告 token

- 目标：从 `work/game-pkg-latest/tar/game.js` 取证，确认 `ext.token` 是否必填、支付宝渠道是否会带 token。
- 做法：定位 `i.share` / `_` / `netShare` / `sdk.run("playVideo")` / `createVideoAd`，抄出上下文并标注行号+offset。
- 验收：`spec.md` §2.1 的 7 条证据（A~G）可被逐条复核（`src.slice(offset-200, offset+200)`）。
- 状态：**已完成**

## Task 2（已完成）｜ego-browser 可用性 + 注入原语最小验证

- 目标：证明「父页面可读改同源 iframe 内的 `G.gMgr.shareMgr.netShare`」这一原语在当前 ego-browser 上可用。
- 约束：只用 `about:blank` + `srcdoc` 合成 iframe；**不得打开游戏页**。
- 验收：输出 `hasG=true, patched=true, call1.ok=true, call2.err`；space 用完 `finish({keep:[]})` 关闭。
- 状态：**已完成**

## Task 3（已完成）｜浏览器资源基线实测

- 目标：给出常驻/按需两种模式的真实资源代价。
- 验收：记录「1 space + 1 空白页」与「`finish` 后」两组进程数/工作集，均进入 `spec.md` §5.6。
- 状态：**已完成**

## Task 4（待 Frozen）｜纯函数 transport 适配器 + 单测（不接线）

- 目标：新增 `work/system/video-browser-bridge.mjs`，只放两个纯函数，不做 IO、不 import 浏览器：
  - `planBrowserShareClaim(action)` → `{ shareId, ext }` 或 `null`（shareId 非法/非视频动作返回 null）
  - `classifyBrowserShareResult(result)` → `{ outcome: "ok"|"cooldown"|"retry"|"abort", cooldownMs?, reason? }`
- 约束：不改 `server.mjs` / `order-state.mjs` / 调度器；不在任何地方 import 它。
- 验收：
  1. `node --test work/system-video-browser-bridge.test.mjs` 全绿（≥8 例）；
  2. 覆盖 `orderFlower_tips1`→cooldown、`no-shareMgr`→abort、`done:false`→retry、`rsp`→ok；
  3. `npm run check` 退出码 0。
- 说明：Draft 阶段按 AGENTS.md §4 不落地（避免死代码），Frozen 后再写。

## Task 5（待 Frozen）｜桥的执行器（ego-browser 生命周期）

- 目标：新增 `work/system/video-browser-runner.mjs`（或并入 bridge 模块），负责：
  拉起/复用 task space → 等 `shareMgr` 就绪（超时即 abort）→ 注入+派发 → 轮询回包 → `finish`。
- 约束：
  - **独占前置校验**：拿到 action 前必须先确认该账号 ws 通道已停止，否则直接拒绝（防顶号）。
  - 一账号一 space 名（可追溯），结束必须 `finish({ keep: [] })`。
  - 失败只重开 1 次；注入点缺失一律 abort。
- 验收：注入 `page` 假对象做单测（成功/超时/缺 shareMgr/关闭），并人工跑通 1 单（见 acceptance AC-3）。

## Task 6（待 Frozen）｜调度接入（受控，默认关闭）

- 目标：在调度器里加**开关**，只有 `AUTO_VIDEO_BROWSER_BRIDGE=1` 且独占校验通过时，才把本轮视频单交给桥；否则仍走 ws。
- 约束：`order-state.mjs` 对外函数签名零改动；桥只做 transport 适配；失败必须回落 ws 且不污染订单状态。
- 验收：开关关闭时行为与现在**完全一致**（现有 `order-state.test.mjs` 89 例全绿）；开关打开但 ws 在跑时直接被拒绝。

## Task 7（待 Frozen，需用户配合）｜单账号实机验收

- 目标：按 `acceptance.md` AC-3/AC-4/AC-5 实机验证。
- 前置：用户提供一次扫码、允许停该账号 ws、确认时间窗口。
- 验收：见 `acceptance.md`。
