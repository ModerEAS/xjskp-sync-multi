# 备注

Status: Frozen

## 需要用户确认的决策点

1. **开关默认值**：默认 `false`（与普通居民订单等级提升开关一致）。若需默认开启请说明。
2. **开关文案**："自动提交莳花纪闻订单"（与"等级提升自动提交普通居民订单"风格一致）。
3. **状态回显来源**：服务端状态 `cyclicStory.autoSubmitEnabled` 优先，其次本地 profile 设置（与 ordinary 开关一致）。

## 不确定点

- `inspect-garden-dryrun.mjs` 是超大文件（11862 行），修改必须定点增量，避免整文件重构。
- `summarizeCyclicStoryStatus` 共 5 处调用点：第 4663 行（`refreshCyclicStoryStatus` 内部，仅被提交函数调用）保持缺省；第 8973、11094、11144、11201 行已传 `autoSubmitEnabled`。
- 状态 JSON 中 `...cyclicStoryStatus` 展开会覆盖 `pendingAutoSubmitActions`，因此不能只在执行函数加开关，必须在状态层同步生效。

## 测试缺口

- `inspect-garden-cycle.test.mjs`（大型集成测试）中莳花纪闻相关断言较少，T3 需评估是否补充状态组装级单测。
- UI 测试 `system-queue-dashboard-view.test.mjs` 的 `CONTROL_IDS` 列表需加入新控件 id。

## 测试发现

- `work/system-ui-copy.test.mjs` 第 425 行断言 `/min:\s*"0\.01"/` 与 `work/system/public/queue-dashboard-view.js` `createExperienceGuardCard` 的 `min: "0"` 不一致——系历史需求"经验保护阈值支持 0% 配置"实施时未同步该断言，为**预先存在问题**，与本次需求无关；已修复：断言改为 `/min:\s*"0"/`，`node --test work/system-ui-copy.test.mjs` 20/20 通过（2026-08-05）。
- `assert.deepEqual(fixture.writes, [含 node 引用])` 在**断言失败路径**会因 inspect 循环引用 DOM 节点导致 Node 卡死（约 144 秒后报 `Array buffer allocation failed`）；断言相等（通过路径）不受影响。规避：让断言走通过路径，或先 `map` 掉 node 引用再对比（T4 排障中确认）。
- `buildCyclicStoryView` 返回的 `enabledText` 是构造时缓存字段，不随 `autoSubmitEnabled` 自动重算；测试用 `withValue` 只改 `autoSubmitEnabled` 时需同步更新 `enabledText`，以模拟 app.js 每次重建 view 时字段一并重算的真实行为（T4 排障中确认）。
- `work/system-process-manager.test.mjs` 第 532-545 行 settings 文件 deepEqual 断言缺 `teamOrderGuardMultiplier: 2`，该缺口为工作区未提交新代码的**预先存在问题**（`git show HEAD` 确认 HEAD 版本不含该用例），与本次改动无关；已补全 expected 使其与 `normalizeProfileSettings` 真实输出一致。
- 测试必须从仓库**根目录**运行（`node --test work/xxx.test.mjs`），不能 `cd work` 后运行：`DEFAULT_STATIC_CONFIG_PATH` 为相对路径 `work/g-data.69b61.text`。
- 默认值 `false` 生效后，既有提交路径测试（`runGardenCycle submits one ready cyclic story order`、`runGardenCycle lets experience protection block cyclic story submission`）必须显式写 `autoSubmitCyclicStoryOrders: true` 的 settings 文件并设置 `PROFILE_SETTINGS_PATH`，否则走关闭路径导致断言失败（T3 已补）。
- `work/system-ui-copy.test.mjs` 第 197 行断言 `/cyclicStory:\s*buildCyclicStoryView\(/` 为宽松正则，T5 改三参数调用后仍匹配，无需修改；该文件唯一剩余失败仍为 425 行预存在问题（T5 确认）。

## 环境说明

- 工作区存在未提交修改；本次仅修改 T2 相关文件。
- 不启动、不操作真实账号；涉及真实写接口的验收必须单独授权。

## 运行验证发现（2026-08-05 打包重启）

- 根目录存在 `PORTABLE-RUNTIME.txt` 时，`package-system.ps1` 不带 `-OutputDir` 会提示 "already the portable package" 并跳过打包；必须显式传 `-OutputDir`（且不得写到 release 之外）。
- 服务以打包产物根目录为 RootDir：lock 文件在 `release\xjskp-sync-multi-next\runtime\system\server.lock.json`，账号 profile 在 `release\xjskp-sync-multi-next\runtime\accounts\<id>.json`，不在工作区根目录。
- toast 实际文案为"自动提交莳花纪闻订单已开启/关闭。"（含句号），与 acceptance 初始草拟的"莳花纪闻自动提交已开启"措辞不同，验收记录已按实际文案更新。
- "未选账号开关置灰"的 UI 实测受限：当前环境仅一个账号且自动选中，无法在 UI 上取消选中；已用代码层证据（`disabled: !options?.hasProfile` 与 `hasProfile` 传参）替代确认，T4 测试已覆盖 disabled 写入逻辑。
- playwright 快照的 ref 在页面刷新后会变化，需重新 snapshot 后再操作；toast 元素 class 为 `.toast`，淡出期间 `visible` 为 false，判断 toast 需配合刷新清场后重新走流程。
