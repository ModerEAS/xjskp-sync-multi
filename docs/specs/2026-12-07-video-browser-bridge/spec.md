# 视频 / 广告单「模拟浏览器」备选方案（video-browser-bridge）

- Status: Draft
- 提出日期：2026-12-07
- 来源：用户原话「像是刷视频的那种，如果直接用脚本处理不好处理的话，也可以考虑模拟浏览器操作，毕竟现在也有很方便的浏览器可以用」
- 侦察：子代理 `video-browser`（只读侦察，未改动业务代码，未打开游戏页）
- 关联现状报告：`runtime/tmp/video-order-research.md`、`runtime/tmp/HANDOVER-2026-12-07.md`（均在 `.gitignore` 内）
- 账号标识：本文档一律使用占位账号 `9000000000000001`，不写真实账号 ID。

## 1. 背景与要回答的三个问题

游戏里**视频单 / 视频水桶**需要播放支付宝激励广告。客户端链路：

```text
_tap_btn_ad
  → UT.share(shareId, {opType:1, id:boxId})
  → sdk.run('loadVideo') → sdk.run('playVideo')
  → 支付宝 my.createRewardedAd（广告回调可能带 rsp.token）
  → shareMgr.netShare(shareId, ext)      // ext 可能含 token
  → ws 请求 "gs.usr.share" {shareId, ext}
```

当前实现是**纯 ws 直发** `gs.usr.share {shareId, ext}`，不带广告 token。2026-12-04 已有 **6 次 `err=null`**
的成功记录（订单被换单、`completedCount` +1），说明这条路本身能通。

用户提出「脚本处理不好就上浏览器」的备选思路。本 spec 要做的事只有三件：

1. 从客户端代码确认**服务端到底要不要广告 token**；
2. 判断**模拟浏览器能不能解决这个问题**（能 / 不能 / 能解决别的问题）；
3. 给出一个可落地的浏览器桥设计（本阶段不实现、不实跑）。

## 2. 只读侦察结论（客户端取证）

> 取证对象：`work/game-pkg-latest/tar/game.js`（11,600,437 字符 / 184 行，极端压缩，正文集中第 111、134、137、146 行）。
> 下文「第 N 行 @offset」= 该文件行号 + 字符偏移，可直接用 `src.slice(offset-200, offset+200)` 复核。
> **引用片段做了去压缩换行/加空格处理，语义未改**；判据以 offset 处的原始字符串为准。

### 2.1 结论一：支付宝渠道的官方客户端**本身就不发 token**

这不是「服务端不校验」，而是更强的一条：**在支付宝渠道上，客户端根本没有 token 可发**。

**证据 A｜token 是可选的合并，不是必需** —— 第 111 行 @802015

```js
// function w(i, r, a) 内，playVideo 的完成回调
if (!s || y) console.log("激励视频观看完成", "token:" + (c && c.token)),
  c && c.token && (n || (n = {}), n.token = c.token),   // ← 只有 rsp.token 存在才写进 ext
  ...
  _(o, n, i, r, a)                                      // ← n 就是 ext，可能仍不含 token
```

`s` = err，`c` = rsp。`c && c.token` 为假时，`ext` 原样透传。

**证据 B｜领取函数把 ext 原样交给 netShare** —— 第 111 行 @798543 至 第 146 行 @8176716

```js
function _(i, o, n, r, a) {                      // 行 111 @798543
  e.shareMgr.netShare(i, o, 成功回调, 失败回调);   // i=shareId, o=ext
}
n.prototype.netShare = function (e, r, n, o, a) {  // 行 146 @8176716
  this.request2("gs.usr.share", { shareId: e, ext: r }, n, o, a);
}
```

**证据 C｜支付宝广告适配器成功回调只传 null** —— 第 134 行 @6992857

```js
this.yxtClient.createVideoAd(t => {
  "0" === t.errorCode
    ? (r(null), ...)                              // ← 成功回调只传 null，没有 rsp
    : (r({ code: 9007, msg: t.errorMessage }), ...) // ← 失败也只有 code/msg
})
```

**证据 D｜广告回包 payload 里没有 token 字段** —— 第 137 行 @7033138 / @7033731

```js
initRewardedVideoAdAlipay(e) {                    // 行 137 @7033138
  this.advideo = my.createRewardedAd({ adUnitId: e });
  this.advideo.onClose(e => {
    e && e.isEnded || void 0 === e
      ? a.adcallback({ errorCode: "0", errorMessage: "视频播放完成" })   // ← 无 token
      : a.adcallback({ errorCode: "101", errorMessage: "视频广告关闭" });
  });
}
createVideoAd(e) {                                 // 行 137 @7033731
  // 只产 { errorCode: "102"/"103"/"106"/"1", errorMessage }，没有任何 token
}
```

**证据 E｜有的渠道直接不看广告就领取** —— 第 111 行 @800289

```js
if (e.UT.isAdCard()) return void _(o, n, r, a);   // 广告卡渠道：跳过广告，直接 netShare
```

**证据 F｜协议字段存在，但我们的渠道不填** —— 第 146 行 @7929223

```js
mo.DS.setSingle("G.IShareExt", { opType: 0, token: 1, id: 100, batchId: 101 });
// token 索引 1（string），字段是合法的，但支付宝渠道上面三条说明它不会被填
```

> 全文 148 次 `token`。在 share/playVideo 模块区间 `[798000, 803500)` 内只命中 5 次，
> **全部属于 @801993~@802048 这同一条语句**（即上面证据 A），该模块内没有任何其它 token 生产代码。
> 其余 token 用途是登录 token、道具/礼包 URL 拼接、`G.IThirdToken` 之类，与视频单无关。

**证据 G｜实机三方对照**（已有产物，非本次新造）

| 产物 | 现象 | 结论 |
|---|---|---|
| `runtime/tmp/share-capture.json` | `loadVideo` 空成功 → `playVideo` 返回 `{code:909007,"视频广告错误"}`，**无 token** | PC 浏览器广告必失败 |
| `runtime/tmp/direct-share.json` | 无 token 直发 `{shareId:5, ext:{opType:1,id:1}}` → `{code:"orderFlower_tips1"}`（操作频繁），**不是** token 校验错误 | 服务端没报 token 相关错 |
| `runtime/logs/.../auto-plant-20261204-*.log` | 6 次 `gs.usr.share err=null`，ext 无 token，订单被换单、`completedCount` +1 | 无 token 能被受理 |

**结论**：就支付宝渠道而言，`ext.token` 是**可选字段且官方客户端永不填**，因此服务端必然接受无 token 的
`gs.usr.share`。交接文档里「服务端不校验 token」的说法偏保守，可以升级为「客户端根本不发」。

> ⚠️ 但这**不等于奖品一定到账**：订单会被受理并换单，而 `videoRwd`（元宝等）**是否真的进背包**没有证据
> —— 见 `runtime/tmp/video-order-research.md` §7.1 的验证方法（提交前后对比 `$usrTot.data.bag[1]`）。
> 这件事**与 token 无关**，换浏览器方案同样解决不了。

### 2.2 结论二：PC 浏览器**永远拿不到 token**

`909007` 的处理分支 —— 第 111 行 @802918：

```js
} else if (909007 == i) {
  var o = window.CCB && window.CCB.MG;
  e.UT.isZfb() && "Browser" == o.getSystemInfoSync().platform
    ? mo.MSG.show(3720, function () { e.uiMgr.show("common/dlg/AdCardCheckDlg") })
    : mo.MSG.show(2107);
}
```

代码自己把「支付宝 + Browser 平台」单列为广告不可用分支。token 只可能由**支付宝客户端内的广告 SDK** 产生，
所以：**任何基于桌面浏览器的方案都不可能获得真实广告 token**。浏览器方案的价值必须从别处找。

### 2.3 结论三：浏览器注入通道技术上完全可行，且项目里已有两套成功先例

游戏本身就是 H5：`https://www.wanyiwan.top/game/xjskp`，业务跑在同源 `iframe[src*="gameIframe"]` 里，
父页面可以直接摸到 `frame.contentWindow.G`。

| 先例 | 做法 | 结果与判读 |
|---|---|---|
| `work/capture-video-order.mjs` | hook `sdk.run` + `netShare`，调 `G.UT.share(5,{opType:1,id:1})` | **卡死在 `playVideo` 909007**，走不到 `netShare` |
| `work/probe-direct-share.mjs` | 直接改写 `G.gMgr.shareMgr.netShare` 并调用 | **成功发出并拿到服务端回包**（产物 `direct-share.json`） |
| `work/system/alipay-login-bridge.mjs` | ego-browser 打开登录页，读 `localStorage` 取 PC 凭据 | 已在生产使用 |

本次还做了**最小化验证**（不碰游戏页，只用 `about:blank` + 同源 `srcdoc` iframe）：
在 `about:blank` 里挂同源 `srcdoc` iframe，成功完成「读子页 `G.gMgr.shareMgr` → 改写 `netShare` → 派发 → 回收 rsp/err」全链路
（`hasG=true, patched=true, call1.ok=true, call2.err=orderFlower_tips1`）。即：桥所需的**唯一原语已被证明可用**。

> 重要推论：浏览器方案必须走「直接 `netShare` 注入」，**不能走 `G.UT.share`**——后者一定卡在 909007。
> 于是浏览器方案实际发的请求，和纯 ws 发出的**完全同一个协议**，区别只在传输通道。

## 3. 目标 / 非目标

### 目标

- G1：把「服务端要不要 token」这个问题从"推测"变成"客户端代码级确认"。
- G2：给出浏览器桥的完整设计（注入点、回传、错误分类、生命周期、与现有 order-state 的对接面）。
- G3：明确浏览器桥的**真实收益边界**，避免为了它付出 2 GB 内存却换不到任何能力。

### 非目标

- N1：本阶段不实现、不接线、不实跑（Draft 阶段，且账号自动化由别的代理占用，双开会顶号）。
- N2：不追求「拿到真广告 token / 真播放广告」——已证不可能（§2.2）。
- N3：不改造 `order-state.mjs` / `server.mjs` / 调度器；桥只能作为**可选 transport**，默认关闭。
- N4：不做多账号并发浏览器（预算与顶号风险未确认，留作后续）。

## 4. 三个候选方案对比

| | A. 纯 ws 直发（**现状，已跑通**） | B. ego-browser 注入 `netShare`（本 spec） | C. ego-browser 走官方 UI `UT.share` |
|---|---|---|---|
| 能否领到视频单 | 能（6 次 `err=null`） | 能（协议同 A） | **不能**（909007） |
| 是否拿得到 token | 不拿 | 不拿 | 不拿 |
| 依赖 | gsToken + ws 长连接 | 浏览器登录态 + 页面注入 | 同 B |
| 附加资源 | 一个 Node 进程 | **≈2.07 GB 常驻 + 每页增量**（实测） | 同 B |
| 单次启动成本 | 0 | 60~75 s（游戏首屏 + 点开始加载） | 60~75 s |
| 能否读真实 UI 状态自检 | 需另拉 sync | 能（直接读 `orderFlowerCtrl.d`） | 能 |
| 顶号风险 | 低（单连接） | **高**（同账号双连接互踢） | 高 |
| 结论 | **保留为默认** | 仅作演练/兜底 | 淘汰 |

**结论**：方案 B 不产生方案 A 做不到的能力（token 拿不到、协议一样），
唯一独有价值是「看起来是一个真客户端」+「能直接读页面真实状态做自检」。
因此不建议默认启用，**只保留为受控兜底**。

## 5. 方案 B 设计（浏览器桥）

### 5.1 链路图

```text
[Node 侧]                                    [ego-browser 侧]                     [游戏服务端]
order-state.getAutoSubmitVideoOrderActions()
        │ action = { iface:"gs.usr.share",
        │            args:{shareId, ext} }
        ▼
video-browser-bridge.claim(action)
        │ ① 选 space/profile（一账号一 profile）
        ▼
ego-browser nodejs <bootstrap.mjs>  ──►  开页面 https://www.wanyiwan.top/game/xjskp
                                         ② 等 iframe[src*="gameIframe"] 就绪
                                         ③ 点「开始」→ 等 G.gMgr.shareMgr 出现
                                         ④ 注入 hook：改写 netShare 记录 sent/rsp/err
                                         ⑤ 调 mgr.netShare(shareId, ext, null, null)
                                                    │ ws（页面自己的连接，自带登录态）
                                                    ├──────────────►  gs.usr.share
                                                    │ ⑥ 回包写 win.__vb = {done, ok, rsp|err}
        ◄── ⑦ page.evaluate 轮询 win.__vb ────────┘
        ▼
{ ok, rsp|err, sent, elapsedMs }  → 交回调度器（成功/冷却/放弃）
                                         ⑧ task.finish({ keep: [] })
```

### 5.2 页面内注入契约（关键：只改 `netShare`，不碰 `UT.share`）

```js
// 在父页面 evaluate 内执行；一次 evaluate 完成「注入 + 派发」
const frame = document.querySelector('iframe[src*="gameIframe"]');
const win = frame.contentWindow;
const mgr = win.G && win.G.gMgr && win.G.gMgr.shareMgr;
if (!mgr || typeof mgr.netShare !== "function") return { ok: false, reason: "no-shareMgr" };

win.__vb = { done: false };
const orig = mgr.netShare.bind(mgr);
mgr.netShare = function (shareId, ext, cb, errCb) {
  win.__vb.sent = { shareId, ext };
  return orig(shareId, ext,
    (rsp) => { win.__vb = { done: true, ok: true, rsp }; if (typeof cb === "function") cb(rsp); },
    (err) => { win.__vb = { done: true, ok: false, err }; if (typeof errCb === "function") errCb(err); });
};
mgr.netShare(shareId, ext, null, null);
return { ok: true };
```

**红线**：

- **禁止**改写或调用 `win.G.UT.share(...)`（§2.3 已证必失败）；
- 注入点只依赖两个稳定符号：`iframe[src*="gameIframe"]` 与 `win.G.gMgr.shareMgr.netShare`；两者缺失即 abort，不猜别的位置；
- 不注入任何「改单/改数据/改签到」的代码，只读 `shareMgr` + 调 `netShare`。

### 5.3 回传契约

- 通道：`page.evaluate` 直接返回 JSON（默认）。需要审计时**写**一份
  `runtime/tmp/video-browser-bridge/<iso>-<uid>.json`——仅记录 `shareId`、`ext` 的字面量、
  服务端 `rsp` / `err`，**不落** cookie / token / gsToken（遵守 AGENTS.md §11 安全规则）。
- 单次领取的 CDP 往返：注入派发 1 次 + 取结果 1~2 次（轮询 500 ms，总超时 15 s）。

### 5.4 与现有 `order-state` 的对接面（不改 order-state）

桥消费的是现有动作对象，形状不变（`work/order-state.mjs` 已产出）：

```js
// 现有形状，桥只读
iface: "gs.usr.share",
args: { shareId, ext: kind === "ordinary" ? { opType: 1, id: boxId } : { opType: 1 } }
```

桥只做**transport 适配**，签名建议：

```js
// 纯函数：把 action 转成注入参数（可单测，零 IO）
export function planBrowserShareClaim(action)      // → { shareId, ext } | null
// 纯函数：把页面回包分类成调度决策（可单测）
export function classifyBrowserShareResult(result) // → { outcome: "ok"|"cooldown"|"retry"|"abort", cooldownMs?, reason? }
// 有副作用：真正跑浏览器（不在本阶段）
export async function claimViaBrowser(action, options)
```

启用条件（三条同时成立才允许走桥）：

1. `AUTO_VIDEO_BROWSER_BRIDGE=1`；
2. 该账号 ws 通道**已停用**（桥必须独占，见 §6 R1）；
3. 该 profile 已有可用浏览器登录态（一账号一 profile，首次需一次扫码，见 §8）。

### 5.5 错误分类与处理

| 页面回包 | 判读 | 处理 |
|---|---|---|
| `ok:true, rsp` 任意 | 服务端受理 | 计数 +1，继续下一单 |
| `err.code = "orderFlower_tips1"` | 节流 / shareId 与槽位不匹配 | 冷却 5~10 min，本轮跳过该单，不改订单状态 |
| 15 s 内 `done:false` | 页面连接失活 | 关页面重开 **1 次**；再失败则放弃桥、本轮回退纯 ws |
| `win.G` / `shareMgr` 缺失 | 注入点失效（包升级或反自动化） | **立即 abort + 报警**，不重试、不写任何订单结果 |
| 出现 909007 / 9010 / 9007 | 说明误走了 `UT.share` 或广告路径 | 代码缺陷，abort 并报警 |
| 广告「无库存」 | 桥根本不请求广告（§2.2） | **与本方案无关**；真正相关的是服务端 `c_share.limit` 每日次数与 `orderFlower_tips1` 节流 |

### 5.6 生命周期与资源（实测基线）

| 状态 | 进程数 | 工作集内存 |
|---|---|---|
| ego lite 应用 + 1 个 task space（含 `about:blank` 页） | 19 | **≈2110 MB** |
| `task.finish()` 关闭该 space 后（ego 应用仍在） | 17 | ≈2068 MB |
| 单页增量（空白页） | +2 | ≈+42 MB |

即：**ego lite 应用本身是常驻的，固定成本 ≈2 GB / ≈17 进程**；单页增量很小，但游戏页（Cocos + 11.6 MB game.js + 资源）
增量会显著高于空白页（**待实测**）。

两种运行模式：

- **按需拉起（推荐）**：每批领取前开 1 个 space，领完 `finish`。
  代价：每次启动 60~75 s（`work/capture-video-order.mjs` 实测按 50 s 兜底等待加载）。
- **常驻**：一次开好复用。省启动时间，但 2 GB 常驻 + 登录态长期暴露。

## 6. 风险

| # | 风险 | 等级 | 说明与缓解 |
|---|---|---|---|
| R1 | **顶号**：同账号第二条连接会踢掉第一条 | **高** | 客户端有 `usr_kick` / `usr_kickAll` 通知（第 146 行 @8147982）→ `cnnMgr.setUserKicked()` → `mo.MSG.show({type:90001})` + `this.stop()`。缓解：桥独占账号，与 ws 互斥，代码里强制校验 |
| R2 | **资源占用过高** | 高 | 实测常驻 ≈2.07 GB；多账号即线性叠加（每账号还需独立 profile） |
| R3 | **收益为零风险** | **高** | 拿不到 token（§2.2）、服务端不要求 token（§2.1）→ 桥不产生新能力。若目的只是「让视频单做得掉」，现状 A 已经做到了 |
| R4 | 注入点脆弱 | 中 | 依赖 `iframe[src*="gameIframe"]` + `G.gMgr.shareMgr.netShare`，包升级即可能失效；已设计为 abort + 报警 |
| R5 | 浏览器 profile / 登录态管理 | 中 | 一账号一 profile；凭据在浏览器 `localStorage`（`x-game-token-pcweb` / `x-game-uid-pcweb`），需要凭据加密存储与轮换策略 |
| R6 | 稳定性（页面崩溃、弹窗遮挡、加载慢） | 中 | 需要「关页面重开 1 次」的兜底；`work/capture-video-order.mjs` 里那段按坐标点弹窗的做法不可进生产 |
| R7 | 协议 / 合规风险 | 低 | 模拟客户端属用户自担范围；本 spec 不再展开 |
| R8 | 广告无库存 | 低 | 与桥无关（桥不请求广告）。相关的是 `c_share.limit` 与服务端节流 |

## 7. 验收标准摘要

完整验收见 `acceptance.md`。摘要：

- AC-1（自动）：spec 与其配套文档存在、`Status: Draft`、不含任何 token/cookie/绝对本地路径/真实账号 ID。
- AC-2（自动）：`planBrowserShareClaim` / `classifyBrowserShareResult` 单测通过（纯函数，零 IO）。
- AC-3（人工，需用户配合）：单账号实跑 1~2 轮，**全程不出现顶号提示**，且提交前后
  `$usrTot.data.bag[1]`（元宝）增量 == 该单 `videoRwd`。
- AC-4（人工）：桥失败时能正确回落：注入点缺失 → abort 不写订单状态；超时 → 重开 1 次后放弃并回纯 ws。

## 8. 需要用户配合什么

1. **一个测试账号的一次扫码登录**（首次建立该账号的浏览器 profile）；之后复用登录态。多账号 = 多次。
2. **允许暂时停掉该账号的 ws 自动化**（桥独占要求，否则互踢，见 R1）。
3. **允许打开游戏页**（进实现阶段才需要）。
4. 确认可接受 **≈2 GB 常驻内存** + **每批 60~75 s** 启动开销。

## 9. 工作量预估

| 项 | 预估 |
|---|---|
| 侦察 + 文档（已完成） | 0.5 人日 |
| 纯函数 transport 适配器 + 单测（不接线） | 0.5 人日 |
| ego-browser 生命周期封装（按需拉起/超时/重开/独占校验） | 1 ~ 1.5 人日 |
| 单账号实机联调（含一次扫码） | 0.5 人日 |
| **合计（不含多账号并发）** | **2.5 ~ 3 人日** |

## 10. 待用户 / lead 确认

1. 既然纯 ws 已 6 次成功，**是否真的需要引入浏览器**？（若只是「token 兜底」：不需要，浏览器也拿不到 token）
2. 若确需兜底，是否接受「**桥独占账号、与 ws 互斥**」这一硬约束？
3. 项目当前是单账号还是需要多账号并发？（决定 profile 数与内存预算）
4. 是否接受把「桥」的启用条件设为「ws 通道连续失败 N 次后的手动开关」，而不是自动切换？
