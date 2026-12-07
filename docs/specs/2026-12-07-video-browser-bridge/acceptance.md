# acceptance：视频 / 广告单「模拟浏览器」备选方案

Status: Draft
> 自动验收与人工验收分开记录；**未验证项不得标记为通过**。

---

## 一、自动验收

| 编号 | 标准 | 状态 |
|---|---|---|
| AC-1 | `docs/specs/2026-12-07-video-browser-bridge/` 下 5 份文档齐备，`spec.md` 为 `Status: Draft` | ✅ 通过（2026-12-07） |
| AC-2 | 文档内路由的客户端证据可复核：`spec.md` §2.1 每条给出行号 + offset，按 `src.slice(offset-200, offset+200)` 能命中原文 | ✅ 通过（11 处锚点已逐个实测命中，见 `progress.md`） |
| AC-3 | 文档不含 token / cookie / 密码 / 本地绝对路径 | ✅ 通过（只出现 `localStorage` 键名与本机 ego 版本号，无凭据值） |
| AC-4 | `planBrowserShareClaim` / `classifyBrowserShareResult` 单测 ≥8 例全绿 | ⬜ 未开始（Task 4，Frozen 后） |
| AC-5 | `npm run check` 退出码 0 | ⬜ 未开始（本阶段未改任何业务代码，预期不受影响） |

## 二、人工验收

| 编号 | 标准 | 状态 |
|---|---|---|
| AC-6 | ego-browser 可用：`ego-browser --version` 返回版本；最小空间可开可关 | ✅ 通过（`0.6.4.31` / chromium `158.0.8127.89`；space 3、4 已 `finish`） |
| AC-7 | 注入原语可用：同源 iframe 内可读改 `netShare` 并回收 rsp/err | ✅ 通过（`probe-result.json`：`hasG/patched/call1.ok/call2.err` 全部符合预期） |
| AC-8 | 资源基线实测并记录 | ✅ 通过（`spec.md` §5.6） |
| AC-9 | 真机领 1 单：单账号、ws 已停，桥成功领取且**无顶号提示** | ⬜ 未验证（需用户配合，禁止本阶段执行） |
| AC-10 | 到账核对：提交后 `$usrTot.data.bag[1]`（元宝）增量 == 该单 `videoRwd` | ⬜ 未验证（另一实机代理负责 token 部分；桥侧待 Task 7） |
| AC-11 | 失败回落：注入点缺失 → abort 且不写订单状态；超时 → 只重开 1 次 | ⬜ 未实现（Task 5） |
| AC-12 | 开关关闭时行为与现状一致（`order-state.test.mjs` 89 例全绿） | ⬜ 未开始（Task 6） |

## 三、本阶段结论

- 侦察类目标（G1/G3）**已达成**：token 结论已由客户端代码确证；浏览器方案收益边界已界定。
- 实现类目标（Task 4~7）**全部未开始**，等 Frozen。
- **关键判断**：浏览器方案不能解决 token 问题，且现状纯 ws 已 6 次成功；是否投入 2.5~3 人日需用户先确认（`spec.md` §10）。
