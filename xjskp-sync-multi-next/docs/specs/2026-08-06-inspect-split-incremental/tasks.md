# 任务拆分

Status: Increment 1 Complete / Increment 2 Complete / Increment 3 Complete

## Increment 3：原子状态产物写入器

### Task 9：冻结导出面并先写失败测试

目标：以当前工作树 33 个语义导出项和 export 块 SHA-256 `b49bb2c2389d5a149cd5af08979dceaa6403339ae06535c56f74180615ef15b3` 为结构基线；新增模块直测，覆盖 EPERM 重试、非重试错误立即失败和单目标失败不阻断后续目标。

状态：完成；测试先因新模块不存在失败，随后 3 项写入器契约通过。

### Task 10：抽取原子写入簇

目标：新增 `work/status-artifact-writer.mjs`，迁移 `sleepSync`、`isRetryableRenameError`、`writeStatusArtifacts`；主入口改为 import 并继续原样 re-export `writeStatusArtifacts`。

硬约束：不改变 `.tmp` 路径、mkdir/write/rename 顺序、重试次数、错误结果字段、调用顺序和 worker 文件系统拦截语义。

状态：完成；`EACCES` 仍可重试，非瞬态 `EINVAL` 只尝试一次，失败字段保持 `errorMessage`。

### Task 11：打包、回归与可见运行验收

目标：加入 precheck 和绿色包闭包；定向、核心、全量、导出面和差异检查通过；按维护前活动账号快照执行可见重启，只恢复原活动账号并确认状态文档持续更新。

状态：完成；在并发前端改动稳定后，完整 1304/1304 通过，且测试前后正式 runtime 只读快照一致。

## Increment 2：订单状态文档

### Task 6：先写订单状态文档失败测试

目标：固定 `order-status.json` 的 mapping、三类待提交动作、规则文案、`runHistory`、时间格式、默认/显式路径和写失败日志。

状态：完成；3 个测试先因模块不存在失败，模块实现后通过。

### Task 7：抽取 `writeOrderStatusDocument`

目标：新增 `work/order-status-document.mjs`；直接 import `order-state.mjs`、`run-history.mjs`、`status-format.mjs`，由主文件注入 `runHistory` 和 `writeStatusArtifacts`。

硬约束：新模块不得 import 主文件，不迁移 `logOrderStatusParsed`，不改变状态汇总或动作执行。

状态：完成；主文件仅保留调用点，并显式注入 `runHistory` 与 `writeStatusArtifacts`。

### Task 8：打包、回归与可见运行验收

目标：加入语法/绿色包闭包，完成定向、核心循环、全量回归和活动账号重启验证。

状态：代码、打包和离线回归完成；可见运行验收见 `progress.md`。

## Task 1：先写纯格式化模块失败测试

目标：冻结 `escHtml`、`mdCell`、`formatMaturitySeconds`、`formatPlainSeconds` 的字符串与边界行为。

验收：新测试在模块不存在或实现不完整时失败，不修改主文件业务逻辑。

## Task 2：抽取 HTML/Markdown/秒数格式化

目标：新增 `work/status-format-html.mjs`；只依赖既有 `status-format.mjs`，禁止 import 主文件。

验收：主文件删除对应定义、改为 import；新模块测试通过；原导出面不变。

## Task 3：先写水滴展示/流转模块失败测试

目标：冻结以下纯展示函数：

- `decorateWaterDropStatus`
- `compactWaterDropSnapshot`
- `buildWaterDropFlow`
- `buildLoopRefreshWaterDropFlow`

验收：覆盖恢复倒计时、浇水前后流转和休眠快照；不触及权威来源判断。

## Task 4：抽取水滴状态展示/流转格式化

目标：新增 `work/water-drop-status.mjs`，只依赖格式化模块；主文件保留水滴权威状态所有权和动作顺序。

硬约束：不得迁移 `normalizeWaterDropAuthority`、`mergeAuthoritativeWaterDropSync`、日志函数、网络刷新函数或任何模块级可变状态。

## Task 5：打包、语法、导出面和全量回归

目标：

- 新模块加入 `package-green.mjs` 与语法检查闭包；
- 定向测试、`npm run check`、全量测试、`git diff --check` 通过；
- 对照第 5 项边界快照，只复核 Increment 1 新增差异；
- 可见窗口重启并验证入口、双账号循环和 301 源码修复。

## 后续候选（Increment 2 不执行）

- 水滴权威合并逻辑：需先抽取或注入 `readOwnItemValue`、`getWaterDropStatus`、`mergeLandSync` 和日志端口。
- `writeStatusDocuments` 整簇：高耦合，继续排除。
- 5 秒状态写盘频率：属于性能专项，不属于结构拆分。
- 水滴权威状态模块：子代理已确认可采用“纯核心 + 主文件薄日志包装器”，但需冻结时间注入、合并恢复和 post-refill 可信度语义，作为后续独立增量。
