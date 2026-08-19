# 进度记录

Status: Reverted
Date: 2026-08-19

## 2026-08-19

### 调研（已完成，结论保留）

对照官方 410.0.21 `game.js` 确认：

- IFACELIMIT 是客户端本地滑动窗口节流（`packRequest` 窗口满本地拒绝，errCode 263 本地提示），配置来自 `$gsTot.commonCfgs`（type 4）。
- 自动化平台未解析 `commonCfgs`；`rate-limit-guard.mjs` 已有滑动窗口 + 服务端限频错误退避，默认不限窗口次数。
- `rate-limit-guard.mjs` 未加入绿色打包 `WORK_FILES`（打包缺陷）。

### 实施（已回退）

- 首次实现：新增 `iface-limit-config.mjs`、扩展 guard、gateway 方法、登录挂载、测试、打包清单、package.json。
- 定向回归 176/176 通过；`npm run precheck` / `check` 通过。

### 回退（用户决策）

- 用户指出不合适：自动化目标是在官方客户端规则范围内完成更多订单（尤其组团订单），主动按 IFACELIMIT 限频会模拟人手节奏、拖慢订单提交。
- 全部回退：删除 `iface-limit-config.mjs` 与测试；恢复 guard 全局语义；移除 gateway 方法与登录挂载；恢复 gateway 测试；恢复 package.json。
- 保留：`rate-limit-guard.mjs` 加入打包 `WORK_FILES`（既有打包缺陷修复，业务行为不变）；既有被动退避机制不变。

### 结论

- 自动化保持"尽量多完成订单"的高吞吐策略，不主动模拟人手限频。
- 服务端限频错误（errCode 263 / 文案）仍触发指数退避保护账号。
