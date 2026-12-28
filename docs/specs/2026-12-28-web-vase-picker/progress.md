# 进度
已读手册：AGENTS.md、docs/guides/workflow.md、automation.md、safety.md、code-gates.md、splitting.md（本轮当前版本全部完整读）。

## 2026-12-28
- task-255：只读核查完成。网页已有 `flowerRackTargetSelect`：value 为 artId，选择后 `handle` 写 `flowerRackTargetArtId = Number(event.target.value)`，后端用 c_flowerArt 校验；后端推荐 label 以数字 artId 开头，实际花瓶/花材名在括号末尾（前端的 `formatFlowerRackOptionLabel` 同样以 artId 开头）。结论：未达到“按实际花瓶名称文本选择”，需最小补前端展示。
- T1 完成：已落盘 `spec.md`、`plan.md`、`tasks.md`、`acceptance.md`、`progress.md`、`notes.md`（先 Draft，引用用户授权后 Frozen）。
- T2 完成：新增 `work/system-vase-picker-label.test.mjs`（5 条测试：完整推荐 label、旧 label / 名称+编号 label、保留项 recipe.materials、无名称诚实降级、保存字段与下拉 value 源码形状）；更新 `work/system-public-app-refresh.test.mjs` 的文案期望并新增 option value 断言。先跑确认旧实现失败（实际仍为 `301006【…】(天青瓶+…)`，期望 `天青瓶+…【…】`）。
- T3 完成：只改 `work/system/public/app-queue-views-secondary.js`。`formatFlowerRackOptionLabel` 返回 `${nameText}【${priceText}】`；新增 `resolveFlowerRackRecipeName`、`stripFlowerRackNamePrefix`、`isFlowerRackPlaceholderName`。未改后端、默认值、选择/自动规则、请求、依赖。
- 只读全配模拟（临时脚本已删除）：1723 条 c_flowerArt 配方经 `formatFlowerRackOptionLabel` 处理，1654 条显示真实名称、69 条诚实降级、0 条异常；无名称数据时不会把裸编号/`0`/`物品-…`/`花-…`/`待定`当成名称。
- T4 完成：目标回归 11 个测试文件 139/139 通过；`npm run typecheck` 退出 0（致命 0）；3 个改动文件 `node --check` 退出 0；`npm run check` 退出 0（语法 759 文件 + 类型门禁）；`git diff --check` 退出 0。
- 未改账号/实机状态，未联网，未启停控制台，未 git add/commit/push，未建分支/worktree；工作树里开工前已有的无关未跟踪目录未触碰。
- 下一步：lead 复核并提交；实机人工验收仅列为后续可选（本轮按用户要求不碰实机）。