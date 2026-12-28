# 验收

## 自动验收
- [x] A1：完整后端 label（如 `301006【双倍每架…】(天青瓶+红玫瑰x2+黄百合)`）经前端后显示 `天青瓶+红玫瑰x2+黄百合【双倍每架…】`，不以数字 artId 开头。
- [x] A2：旧形状 `300307(云纹瓶+红玫瑰)` 与 `名称 (artId)` 均显示真实名称在前。
- [x] A3：保留项（recipe.materials 的 vase + flower 名称、数量）显示名称在前，`artId` 与匹配不变。
- [x] A4：无名称数据时显示 `名称未收录（编号 <artId>）【…】`，不把裸编号或 `0`/`物品-…`/`花-…`/`待定` 当名称。
- [x] A5：选项 value 仍为 artId，保存/回显链路（`flowerRackTargetArtId`）未改；DOM refresh 测试中选中值 `305101` 与各 option value 不变。
- [x] A6：针对性测试通过；`npm run typecheck` 退出 0；改动文件 `node --check` 退出 0；`npm run check` 退出 0；`git diff --check` 退出 0。

## 自动验证记录（2026-12-28）
- `node --test` 11 个相关测试文件：139/139 通过，0 失败（含新增 `work/system-vase-picker-label.test.mjs` 5 条与 `work/system-public-app-refresh.test.mjs` 20 条）。
- `npm run typecheck`：退出 0；致命类型错误 0 处（基线 0）。
- `node --check` 改动三文件：退出 0（`work/system/public/app-queue-views-secondary.js`、`work/system-vase-picker-label.test.mjs`、`work/system-public-app-refresh.test.mjs`）。
- `npm run check`：退出 0；语法检查 759 个文件通过，类型门禁通过。
- `git diff --check`：退出 0（无输出）。
- 只读全配模拟（临时脚本已删除，未改配置）：1723 条配方中 1654 条正常名称显示、69 条降级、0 条异常。

## 人工/实机验收
- 未实机（本轮明确不连账号/游戏/控制台，不改运行中状态）。如需实机：打开网页端「不常用」→「花架金币」，确认下拉以真实花瓶/花艺名开头、选中后刷新仍选中原名、保存请求只含原 artId 设置。