# progress：视频 / 广告单「模拟浏览器」备选方案

## 2026-12-07（首轮：只读侦察 + 设计）

- 执行代理：`video-browser`（子代理）
- 当前阶段：Draft（未改任何业务代码）
- 当前 Task：Task 1 / 2 / 3（均已完成）

### 已读文件

- `work/game-pkg-latest/tar/game.js`（11,600,437 字符 / 184 行，只读抽样取证，未整读）
- `work/order-state.mjs`（`:20-80`、`:1150-1210`、`:2330-2390`）
- `work/order-state.test.mjs`（grep 命中行）
- `work/probe-direct-share.mjs`、`work/capture-video-order.mjs`（全文）
- `work/alipay-login-bridge.mjs`（全文）、`work/system/alipay-login-service.mjs`（`:130-220`）
- `runtime/tmp/HANDOVER-2026-12-07.md`、`runtime/tmp/video-order-research.md`（关键节）、
  `runtime/tmp/direct-share.json`、`runtime/tmp/share-capture.json`
- `work/automation-game-contract.mjs`、`work/monitor-run-health.mjs`、`work/experience-settlement.mjs`（grep 命中行）

### 已运行命令

| 命令 | 结果 |
|---|---|
| `ego-browser --version` | 0.6.4.31 / chromium 158.0.8127.89 / node v26.13.0 |
| `ego-browser skill` | 24,502 字符，读到 `[ego-browser:skill] end of guide v2.2.1` |
| `ego-browser nodejs -e "await import(.../p1.mjs)"` | 成功：空白页 + `srcdoc` iframe，读改 `netShare` 并回收 rsp/err |
| `ego-browser nodejs -e "await import(.../p2.mjs)"` | `space 3 finished` |
| `ego-browser nodejs .../mem.mjs`（后台） | 采到内存基线，`space 4 finished` |
| `Get-Process ^ ego\|chrom` | 19 进程 / ≈2110 MB（含 1 space）→ `finish` 后 17 进程 / ≈2068 MB |
| 自写 Node 取证脚本（落系统临时目录，未进仓库） | 20 个锚点**全部**命中，行号/offset 已记入下表 |

### 客户端锚点实测（复核用）

| 内容 | 行 | offset |
|---|---|---|
| `i.share=function` | 111 | 799907 |
| `function _(i,o,n,r,a)`（领取） | 111 | 798543 |
| `if(e.UT.isAdCard())return void _(o,n,r,a)` | 111 | 800289 |
| `function w(i,r,a)`（playVideo 分支） | 111 | 801656 |
| `e.sdk.run("playVideo"` | 111 | 801756 |
| `c&&c.token&&(n||(n={}),n.token=c.token)` | 111 | 802015 |
| `909007==i` 分支 | 111 | 802918 |
| `n.prototype.netShare=function` | 146 | 8176716 |
| `mo.DS.setSingle("G.IShareExt")` | 146 | 7929204 |
| `t.register("playVideo"`（支付宝适配器） | 134 | 6992401 |
| `"0"===t.errorCode?(r(null)` | 134 | 6992857 |
| `initRewardedVideoAdAlipay(e)` | 137 | 7033138 |
| `createVideoAd(e)` | 137 | 7033896 |
| `e.isEnded\|\|void 0===e?a.adcallback` | 137 | 7033731 |
| `"usr_kick"==r`（顶号分发） | 146 | 8147982 |
| `r.prototype.setUserKicked=function` | 146 | 8118106 |
| `99999==e.sdkInitData.sdkId` | 111 | 800256 |
| `mo.ifaceJHMgr.set(["gs.usr.share",...],!1)` | 146 | 8177076 |

### 结论

1. **支付宝渠道官方客户端永不发 `ext.token`**（广告回调无 token 字段、playVideo 成功回调 `r(null)`）→ 服务端必然接受无 token 请求。
2. **PC 浏览器永远拿不到 token**（`909007` + 源码把「支付宝+Browser」单列分支）。
3. 浏览器注入原语可用，但**必须走直接 `netShare`**，走 `G.UT.share` 必失败。
4. 浏览器桥不产生纯 ws 做不到的能力；常驻成本 ≈2 GB。**建议仅作受控兜底，默认不启用。**

### 已修改文件

- 新增 `docs/specs/2026-12-07-video-browser-bridge/spec.md`
- 新增 `docs/specs/2026-12-07-video-browser-bridge/tasks.md`
- 新增 `docs/specs/2026-12-07-video-browser-bridge/acceptance.md`
- 新增 `docs/specs/2026-12-07-video-browser-bridge/progress.md`
- 新增 `docs/specs/2026-12-07-video-browser-bridge/notes.md`
- **未修改任何业务代码**（`work/**` 零改动）

### 下一步

1. 等 lead / 用户回答 `spec.md` §10 的 4 个问题（尤其是「是否真的需要浏览器」）。
2. 若确认要做：把状态改为 Frozen，按 `tasks.md` Task 4 → 5 → 6 → 7 顺序推进。
3. 若确认不做：把本目录标为 `Status: Rejected` 或归档，并在 `notes.md` 记录判断依据（避免后人重复投入）。
