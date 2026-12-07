# notes：视频 / 广告单「模拟浏览器」备选方案

## 一、本轮新增的关键事实（相对 `runtime/tmp/video-order-research.md`）

1. **修正一处措辞**：research 文档 §7 说「官方客户端一定带 token」。
   实测反证：**支付宝渠道官方客户端根本没有任何 token 可带**——
   `initRewardedVideoAdAlipay` 的 `onClose` 只回 `{errorCode, errorMessage}`（第 137 行 @7033138/@7033731），
   适配器 `playVideo` 成功时 `r(null)`（第 134 行 @6992857），
   客户端侧唯一的 token 使用点是 `c && c.token && ...`（第 111 行 @802015），从未生成的字段自然永远为假。
   ⇒ 「服务端不校验 token」应升级为「**支付宝渠道不存在 token**」。
2. research 文档 §4.2 的表格「浏览器/ego 打开官方页面点击 = 不能」是**对的，但只针对 `G.UT.share` 路径**。
   直接注入 `netShare` 可以绕过广告（`work/probe-direct-share.mjs` 已实测发得出去）。
   本 spec 已把这条区别写死在 §5.2。

## 二、不确定点（未验证，不要当结论）

1. `videoRwd` 是否真到账（research §7.1）——**本 spec 未触碰**，由实机验证代理负责。
   注意：这条与「要不要 token」是**两个问题**；桥同样解决不了它。
2. 游戏页在浏览器里打开后的真实内存增量（本次只测到空白页 +42 MB）。
3. ego lite 是否支持「一账号一 profile」的稳定切换（skill 明确要求非用户要求不要选 profile；
   多账号场景需要先 `help("profiles")` 确认可用性）。
4. 桥的注入点 `iframe[src*="gameIframe"]` + `G.gMgr.shareMgr` 在下次游戏包升级后是否仍在。
5. `usr_kick` 是「同 token 双连接必踢」还是「同设备/同 IP 才踢」——服务端行为未验证。
   因此独占约束目前按**最坏假设**设计（双连接即视为危险）。

## 三、为什么本阶段没有落地 `work/system/video-token-bridge.mjs`

lead 允许「可选新增纯函数模块 + 测试」，但本需求处于 **Draft**，
AGENTS.md §4 规定 Draft 只允许侦察/文档，且未接线的模块属死代码。
因此把该模块拆成 `tasks.md` Task 4，等 Frozen 后再写（设计契约已完整写在 `spec.md` §5.4/§5.5，可直接照着实现）。

## 四、一个容易被忽略的成本

ego lite 是**常驻应用**：即使本代理只用了一个空白页并 `finish`，系统里仍有 17 个 `ego` 进程、≈2.07 GB 工作集。
也就是说这套方案不是「用完就走」的轻量兜底；如果目标机器还要跑多个账号的自动化，内存预算必须先算清。

## 五、建议的判据（给 lead 决策用）

只有同时满足下面两条，才值得投入浏览器方案：

- (a) 实机验证发现「无 token 的 `gs.usr.share` 只换单、不发放 `videoRwd`」（即 §2.1 的疑点被证伪）；
- (b) 且已确认存在某个只能在真客户端环境里满足的校验（例如设备指纹 / 行为校验）。

否则应当**放弃浏览器方案**，把精力放在：(1) 核对 `videoRwd` 到账；(2) 节流/吞吐调参；
(3) 若确实需要「真广告」，唯一的正路是真机 + 真支付宝客户端，而不是桌面浏览器。

## 六、环境备注

- `ego-browser` 可在 `PATH` 中直接调用（绝对路径见 `work/system/alipay-login-service.mjs` 的
  `DEFAULT_EGO_PATH` 常量，本文档不重复记录本机路径）。
- ego-browser 的脚本输出走 **stderr**（stdout 为空），抓日志时别漏。
- PowerShell 5.1 不能把多行/双引号脚本传给 `-e`，必须写 UTF-8 `.mjs` 文件再用
  `ego-browser nodejs -e "await import('file:///.../x.mjs')"`；`>` 重定向会写成 UTF-16。
