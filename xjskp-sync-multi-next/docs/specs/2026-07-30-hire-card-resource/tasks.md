# 任务拆分

Status: Complete

## T1 增加雇佣卡资源卡片

状态：已完成

### 目标

把现有运行状态中的珍珠雇佣卡数量透出到状态摘要，并在资源区新增“雇佣卡”卡片。

### 实施步骤

1. 先补充状态摘要字段和前端资源列表的回归测试，确认当前行为缺失。
2. 在 `work/system/status-summary.mjs` 增加 `resources.hireItemCountText`。
3. 在 `work/system/public/app.js` 追加“雇佣卡”资源项。
4. 运行定向测试和 `npm run check`。
5. 在不破坏当前自动化进程的前提下刷新运行实例并完成页面验证。
6. 更新验收和进度记录。

### 验收方式

- `node --test work/system-status-summary.test.mjs work/system-public-app.test.mjs`
- `npm run check`
- 浏览器打开 `http://127.0.0.1:43722`，确认资源区显示“雇佣卡 49”或当前实时数量，且无控制台相关错误。
