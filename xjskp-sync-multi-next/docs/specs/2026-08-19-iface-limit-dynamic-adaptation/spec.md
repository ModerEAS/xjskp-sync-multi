# IFACELIMIT 调研与决策记录

Status: Analysis / Reverted
Date: 2026-08-19

## 背景

对照官方客户端 410.0.21 源码（`runtime/game-code/versions/410.0.21-59de88e2e283/tar/game.js`）确认官方存在 IFACELIMIT 接口限频机制：

- `G.BaseCtrl.request2` 入口经 `IFACELIMIT.ifaceLimitMgr.hasCfg(iface)` 检查，命中配置的接口走 `packRequest`；
- `packRequest` 维护滑动时间窗口：窗口 `time` 毫秒内最多 `limit` 次请求，`reqHist.length >= limit` 时**客户端本地直接拒绝发送**（默认 errCode 263，`_procCbErr` 本地展示）；
- 配置来源为服务端登录同步数据 `$gsTot.commonCfgs`（type===4 的 commonCfg）：
  - `ICommonCfg { type:0, cfgScope:1, content:"2:ICommonCfgContent", uTime, cTime }`
  - `ICommonCfgContent { proCfg, quickMs, slowMs, slowCols, ifaceLimit:"4:{[ifaceName:string]:IIfaceLimitCfg}" }`
  - `IIfaceLimitCfg { limit:0, time:1, ignoreParams:2, dataKeys:3, errCode:4, errCbData:"5:ISyncData" }`

## 关键事实

- **IFACELIMIT 是客户端本地节流**：`packRequest` 在窗口满时由客户端自身拒绝发送（`_procCbErr`），errCode 263 是客户端本地提示，不是服务端返回的错误码。服务端是否独立强制限频，官方客户端源码不可见（服务端逻辑不在包内）。
- 自动化平台此前未解析 `commonCfgs`：登录同步 `$gsTot` 时只提取 `gsInfoList`。
- `rate-limit-guard.mjs` 已有 IFACELIMIT 语义的滑动窗口 + 服务端限频错误（errCode 263 / 文案）指数退避；默认 `maxRequestsPerWindow=0` 不限制窗口内次数，只在收到服务端限频错误后退避。这是既有机制，属于安全底线。

## 实施与回退

曾尝试实现"主动解析服务端 ifaceLimit 配置并按 per-iface 窗口限频"，包含：

- 新增 `work/iface-limit-config.mjs`（解析/规范化/注入）；
- 扩展 `rate-limit-guard.mjs` 支持 `setIfaceLimit(iface, {limit, time})`；
- `account-command-gateway.applyIfaceLimitConfig`；
- 登录挂载 `$ifaceLimitConfig` 并注入。

**用户决策：不合适，已全部回退。** 原因：自动化的目标是"在官方客户端规则的范围内完成更多订单"，尤其组团订单需要高吞吐；主动按 IFACELIMIT 限频会模拟人手点击节奏，反而拖慢订单提交。IFACELIMIT 是客户端本地节流（人手模拟），不是服务端硬性约束，主动对齐它会牺牲自动化收益。

## 保留的决定

- **不主动限频**：不解析、不应用服务端 `ifaceLimit` 配置。
- **保留被动退避**：收到服务端限频错误（errCode 263 / 限频文案）时，`rate-limit-guard` 指数退避（300ms 起步、30s 封顶）——这是既有机制，只在服务端真正拒绝时保护账号，不降低正常吞吐。
- **修复打包缺陷**：`rate-limit-guard.mjs` 是 `account-command-gateway.mjs` 的运行时依赖，此前未加入绿色打包 `WORK_FILES` 清单（`system-package-plan.test.mjs` 会检测到缺失）；已补入清单，不改变任何业务行为。

## 文件变更（相对基线）

- `work/system/package-green.mjs`：`WORK_FILES` 补入 `rate-limit-guard.mjs`（打包缺陷修复，业务行为不变）。
- 其余本次尝试的改动（`iface-limit-config.mjs`、gateway 方法、登录挂载、测试用例、package.json、rate-limit-guard 扩展）已全部回退。
