# 验收标准

Status: Reverted
Date: 2026-08-19

## 本次改动已全部回退

- [x] `work/iface-limit-config.mjs` 及其测试已删除。
- [x] `rate-limit-guard.mjs` 恢复为全局窗口语义（无 per-iface 配置注入）。
- [x] `account-command-gateway.mjs` 移除 `applyIfaceLimitConfig` 方法。
- [x] `inspect-garden-dryrun.mjs` 移除 `$ifaceLimitConfig` 提取/挂载/注入。
- [x] `account-command-gateway.test.mjs` 移除追加的 2 个集成用例。
- [x] `package.json` precheck 恢复原状。
- [x] `work/system/package-green.mjs` 移除 `iface-limit-config.mjs`；保留 `rate-limit-guard.mjs`（打包缺陷修复，非本次功能改动）。

## 保留项

- [x] `rate-limit-guard.mjs` 加入绿色打包 `WORK_FILES`（修复既有打包缺陷；`system-package-plan.test.mjs` 此前会因缺失失败）。
- [x] 既有被动退避机制（服务端 errCode 263 / 限频文案 → 指数退避）保持不变，业务行为不变。

## 验证

- [x] 定向回归（rate-limit-guard、account-command-gateway、system-package-plan 等）通过。
- [x] `npm run precheck`、`npm run check` 通过。
