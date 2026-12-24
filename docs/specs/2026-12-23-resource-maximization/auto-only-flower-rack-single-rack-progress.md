# AUTO_ONLY=flower-rack 单架 12 件安全模式进度

- 日期：2026-12-25
- 任务：`tree-4d8edd577e4b1db5` / `flower-rack-gate-fix`（团队任务 `task-235`）
- 关联设计：`docs/specs/2026-12-23-resource-maximization/flower-rack-preflight.md`、`flower-rack-economics.md`、`auto-only-flower-rack-progress.md`（本次未改这三份；仅新建本进度文档）
- 状态：代码与离线单测完成；**未实机**（未连接账号、未启停控制台、未调用 once、未读取或修改 runtime/账号设置、未提交 Git，单 `main`、未建分支/worktree）

## 1. 缺陷与目标

测试号当前花材 33/28/14、300206 库存 0、两格空、金币 85949；余料只够制作 300206 一组 12 件。既有隔离门把阈值固定为 `FLOWER_RACK_TARGET_GROUPS=2`、`FLOWER_RACK_REQUIRED_ART_COUNT=24`，无法安全使用余料。

目标：在不改生产默认、不改自动推荐算法、不放宽既有 2 组/24 件路径和其它安全条件的前提下，新增显式单架 1 组/12 件模式；混合或其它组数/件数必须在启动前拒绝。

## 2. 可行性与服务端载荷核对（只读）

- 现有 `summarizeFlowerRackStatus` 在 `targetGroups=1`、`requiredArtCount=12`、固定 300206、两格空、库存 0 时生成：`targetGroups=1`、`need=12`、`makeNeededCount=12`、`availableAfterMake=12`、`sellableGroups=1`；make 动作 `num=12`，上架预览 `sellMap={1:[300206,12]}`。库存变为 12 后 sell 计划仍为同一条单格 `sellOneKey`。
- 只读核对 `work/game-pkg-latest/tar/game.js`：`_fillSellData` 只遍历 `getRackState()==0` 的花架，按 `T=Math.min(剩余花艺, 每格上限)` 分配并在有分配时写入 `sellMap[rackId]=[iid,T]`；12 件只填满一格，另一格不写入键。`_tap_btn_sellOne` 只判断 `_sellMap` 非空，不要求两格都填写。因此单键 `sellMap={1:[300206,12]}` 是客户端现有计划与请求格式可表达的载荷，不需要臆造参数。
- 说明：以上是现有客户端代码与既有计划构造的只读核对，**不代表服务端已实机接受**；是否接受单键 sellMap 仍需实机验证。
- collect 依据实际可收格：单架模式允许实际 1 格或 2 格可收（另一格为空），仍只允许 `recvSellMoney` 逐个 `{rackId}`；不能把未成熟/错花艺/错数量/错剩余时间的行当作可收。

## 3. 最小改动

- `work/flower-rack-only-gate.mjs`：
  - 新增显式模式 `FLOWER_RACK_ONLY_MODES`：`twoRacks24`（2 组/24 件，sellMap 键 `[1,2]`）与 `oneRack12`（1 组/12 件，sellMap 键 `[1]`）；物理花架行仍必须恰好是 2 行且 rackId 为 `[1,2]`。
  - `resolveFlowerRackOnlyStage` 只接受精确配对 `FLOWER_RACK_TARGET_GROUPS=2` + `FLOWER_RACK_REQUIRED_ART_COUNT=24` 或 `1` + `12`；混合 `1/24`、`2/12` 及 `3/...`、`0/0`、小数、空值等启动前以 `AUTO_ONLY_FLOWER_RACK_SETUP_UNSAFE` 拒绝；返回新增 `mode`、`targetGroups`、`requiredArtCount`，旧字段不变。
  - `assertFlowerRackOnlyPlan(status, phaseName, modeName='twoRacks24')` 第三参默认保持旧调用方行为；make/sell 的数量、参数、`sellMap` 键集由模式决定，固定目标仍为 300206/花瓶 3002/花材 `[23006,23007,23005]`/配方与花瓶资格/倍率/接口白名单全部保留。
  - 单架 collect：遍历两行，空行须 `empty=true, selling=false, collectable=false`；非空行须 `empty=false, collectable=true, selling=false, artId=300206, num=12, remainingMs=0`；实际可收行必须是 1 或 2 行，动作数必须逐行相等并按 rackId 升序逐个 `gs.flowerRack.recvSellMoney {rackId}`；多动作、少动作、错格、错接口、错行状态全部拒绝。
  - 既有 2 组/24 件分支代码路径与错误语义保留，`twoRacks24` 下只允许双键 `sellMap`，单键和缺键继续拒绝；collect 仍要求两格都可收且精确两条。
- `work/inspect-garden-dryrun.mjs`：仅把已校验的 `stage.mode` 传给 `assertFlowerRackOnlyPlan`，无其它流程改动。
- `work/inspect-garden-cycle.auto-only-flower-rack.test.mjs`：旧 16 条测试断言保持不动；新增 10 条聚焦测试。
- 未改：`automation-settings-defaults.mjs`、`profile-settings-defaults.mjs`、自动推荐/配方逻辑、接口契约、请求队列策略、游戏代码、runtime、账号设置。

## 4. TDD 与测试结果

- 先加测试后跑 `node --test work/inspect-garden-cycle.auto-only-flower-rack.test.mjs`：共 26 条、19 通过、7 失败、exit 1（新增 stage、正例 plan 及 5 条单架 runner/默认关用例红灯；失败码为模式未支持或 `AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE`）。
- 最小实现后同命令：**26 条通过、0 失败、0 跳过，exit 0**。新增 10 条覆盖：
  - stage 只接受 `1/12` 与 `2/24`，拒绝混合及其它阈值、单架模式下 kill-switch；
  - 1x12 的 make/sell/collect 正例计划（含仅第 2 格可收的 collect 正例、两格均可收、默认关空计划）；
  - 单架 make 拒绝错组数/错件数/错 artId/错来源/错状态、错 `num`/`vaseId`/花材顺序、双键 `sellMap` 预览、错接口、额外 sell/collect 动作；
  - 单架 sell 拒绝双键/错键/错数量/错花艺 `sellMap`、错接口、缺失或额外动作、错 target 字段；
  - 单架 collect 拒绝错 rackId、错接口、额外/缺失动作、错 artId/未成熟剩余时间、未成熟行、逆序双动作；
  - 单架 runner：固定 profile 300206 的 make 只发 1 条 `makeFlowerArt {vaseId:3002, flowersIds:[23006,23007,23005], num:12}` 且本地扣 12；sell 只发 1 条 `sellOneKey {sellMap:{1:[300206,12]}}`；collect 实际 1 格发 1 条、实际 2 格发 2 条；默认关 zero 请求且设置文件不变。
- 花架相关 7 个测试文件合计：**84 条通过、0 失败**，exit 0。
- `node tools/typecheck.mjs`：exit 0，致命缺失名字/模块/导出 0 处（基线 0）。
- `node --check`：`work/flower-rack-only-gate.mjs`、`work/inspect-garden-dryrun.mjs`、更新后的测试文件均 exit 0。
- `node tools/check-all.mjs`：exit 0，720 个文件语法检查通过，类型门禁致命 0 处 / 基线 0。
- `git diff --check`：通过。

## 5. 未实机边界与风险

1. 本轮未连接账号、未 once、未启停控制台、未写 runtime/账号设置；所有请求与计数证据来自 mock 回包的单测，不能当实机回执。
2. 服务端是否接受单键 `sellMap={1:[300206,12]}` 尚未实机验证；客户端 `_fillSellData` 已有只填一格的行为且 `_tap_btn_sellOne` 接受非空 map，但实机仍可能因服务端校验/状态差异失败，首轮须只读记录并核对。
3. 单架 collect 允许实际 1 或 2 格可收：若历史遗留两格已成熟会发送两条 `recvSellMoney`；若仅一格可收只发该格。任一格状态不符会整体拒绝而不是猜测发送。
4. 仍需 lead 在测试号先按原流程记录状态与预算，显式固定 300206 且设置 `FLOWER_RACK_TARGET_GROUPS=1`、`FLOWER_RACK_REQUIRED_ART_COUNT=12`，逐段 verify make→sell→collect，再恢复设置；成功前不得把单架路径标为实机验证通过。
5. 既有 2 组/24 件路径代码分支未删除；实机前仍应回归其旧测试（本轮 84 条相关测试含旧 16 条全绿）。
