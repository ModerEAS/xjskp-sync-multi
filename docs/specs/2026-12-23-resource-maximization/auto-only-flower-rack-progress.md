# AUTO_ONLY=flower-rack 最小隔离门进度

- 日期：2026-12-24
- 任务：`tree-4d8edd577e4b1db5` / `flower-rack-gate`（团队任务 `task-143`）
- 依据：`docs/specs/2026-12-23-resource-maximization/flower-rack-preflight.md` §4.1（本次未改该预检文档，也未改 `first-live-plan.md`）
- 状态：代码与单测完成；**未实机**（未连接游戏、未跑 once、未启动/停止控制台、未读取或修改账号设置、未改 runtime、未提交 Git）

## 1. 实现范围

只做 `AUTO_ONLY=flower-rack` 的最小隔离门、未知 `AUTO_ONLY` 的启动前拒绝、以及聚焦单测；默认值、自动选艺开关、现有目标/预算判定逻辑都没有改。

### 1.1 修改文件

- `work/automation-settings-readers.mjs`：新增 `assertAutoOnlyValueKnown`、`resolveFlowerRackOnlyAutoLoop`；`assertRegularGardenCycleAllowed` 增加 flower-rack 反向拒绝；pearl 解析器原返回形状保持不变。
- `work/flower-rack-only-gate.mjs`（新增）：阶段/阈值/预算校验、计划白名单断言、严格动作执行（无 catch/重试）。
- `work/inspect-garden-dryrun.mjs`：启动路由接入 flower-rack once 路径（登录同步后、`runGardenCycle` 之前），常规轮加反向拒绝，保留 pearl 原路径。
- `work/inspect-garden-cycle.auto-only-flower-rack.test.mjs`（新增）：13 条聚焦测试。
- `work/inspect-garden-cycle.auto-only-pearl.test.mjs`：按 lead 确认的新安全契约，原「未知 AUTO_ONLY 被忽略」用例改为启动前拒绝；补未设置 AUTO_ONLY 的普通整轮回归用例。
- `work/system/package-green.mjs`：WORK_FILES 增加 `flower-rack-only-gate.mjs`，避免绿色包缺新模块。
- 本文件。

未改：`automation-game-contract.mjs`、`experience-settlement.mjs`、`automation-settings-defaults.mjs`、`work/system/profile-settings-defaults.mjs`。门只用既有 3 个接口，不新增接口，因此无契约/经验归类变更；无新依赖、无分支/worktree、无 Git 提交。

## 2. 门的设计

### 2.1 启动前判定

- `AUTO_ONLY`：未设置或空字符串保持旧行为；`pearl` 仍走原 pearl 门；`flower-rack` 走新门；**任何非空未知值**在 `mainInternal` 最前（读取配置、登录之前）以 `AUTO_ONLY_UNKNOWN` 拒绝。这是 lead 确认的新安全契约。
- `resolveFlowerRackOnlyAutoLoop(env)`：只有 `AUTO_ONLY=flower-rack` + `ACTION=auto-loop` + `Number(MAX_CYCLES)=1` 返回 `{requested:true, enabled:true, reason:"flower-rack-only-single-cycle"}`；flower-rack 非 once 抛 `AUTO_ONLY_FLOWER_RACK_UNSAFE`（带 `reasons`）。非 flower-rack 值返回未启用对象。
- `assertRegularGardenCycleAllowed(env)`：`AUTO_ONLY=flower-rack` 直接抛 `AUTO_ONLY_FLOWER_RACK_REGULAR_CYCLE_FORBIDDEN`，不会退回整轮；`AUTO_ONLY=pearl` 原行为不变；未设置/空值不拦。
- `resolveFlowerRackOnlyStage(env)` 在登录前校验，缺失/非法抛 `AUTO_ONLY_FLOWER_RACK_SETUP_UNSAFE`：
  - 必须显式 `FLOWER_RACK_ONLY_PHASE=make|sell|collect`（不传或未知值拒绝）。
  - 必须显式 `FLOWER_RACK_TARGET_GROUPS=2`、`FLOWER_RACK_REQUIRED_ART_COUNT=24`（代码默认值仍是 6 组/72 件，不在此处改默认）。
  - 必须显式 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS >= 3000` 与正整数 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE`，且不超过该阶段上限（make/sell=5、collect=6；G0 可设 4）。
  - `AUTO_HANDLE_FLOWER_RACK=0` 时拒绝，避免绕过既有停用开关。
- `mainInternal` 入口先 `assertAutoOnlyValueKnown()`，再解析 pearl/flower-rack 路由并在启用 flower-rack 时先校验 stage，然后才做原有恢复/配置读取/登录；非 once 或门设置不完整时不会建立游戏登录。

### 2.2 阶段与计划白名单（发送前断言）

复用现有 `summarizeFlowerRackStatus`（含账号设置只读、自动选艺、库存/花瓶资格、订单压力与双倍金币状态），由 `assertFlowerRackOnlyPlan` 断言；目标固定为 `300206`（vase 3002，花材顺序 `[23006, 23007, 23005]`），双倍须未开启且收取倍率为 1，恰有 2 个花架（rackId 1、2）：

- **make**：目标来源允许 `auto` 或 `profile`，且必须指向固定 300206（显式设置 `flowerRackTargetArtId=300206` 时来源为 `profile`，也允许）、当前 300206 库存 0、`makeNeededCount=24`、`availableAfterMake=24`、两格均空；计划恰有 1 条 make 动作，可按现有计划附带 1 条未来 sell（只做断言、不执行）。实际只发送 1 条 `gs.flowerArt.makeFlowerArt {vaseId:3002, flowersIds:[23006,23007,23005], num:24}`；计划里的 sell 即使存在也绝不发送。
- **sell**：目标来源允许 `auto` 或 `profile` 且必须指向固定 300206、库存 24、`makeNeededCount=0`、`sellableGroups=2`、两格均空；计划恰有 1 条 sell，实际只发送 1 条 `gs.flowerRack.sellOneKey {sellMap:{1:[300206,12],2:[300206,12]}}`，不发送 make/collect/sell(单格)。
- **collect**：要求自动选艺/目标已恢复关闭（`targetArt.enabled=false, targetArtSource=none`），两格均为 `300206 ×12` 且 `collectable=true, remainingMs=0`；计划恰有 2 条 collect，只按 rackId 1、2 顺序发送 `gs.flowerRack.recvSellMoney {rackId}`。第一条失败/超时立即抛出，不发送第二条、不重试。
- **G0 默认关零动作**：仅当目标关闭且两格为空、计划为空时返回空动作数组并正常写 `cycleSummary`（`autoOnly=flower-rack`、各计数 0）；任何其它状态（非空花架、非空计划、倍率异常等）都在发送前抛 `AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE`。
- 执行只经 `requestSync` + 现有 `flowerRackActionLocalDeltas` / `applyLocalItemDeltasForUnchanged` / `mergeGameSync`；无 catch、无降级、无换配方、不调用 `autoHandleFlowerRack`，不进入 `runGardenCycle` 或任何其它业务模块。回包缺 `value` 视为结果未知抛 `AUTO_ONLY_FLOWER_RACK_UNCERTAIN_RESPONSE`。
- 若请求队列已激活，runner 校验队列策略与已校验 env 完全一致，并在发送前用 `cycleSentCount + 计划动作数 > maxRequestsPerCycle` 拒绝；不会调用 `beginCycle` 重置预算。
- 门只读账号设置（经 `readProfileAutomationSettings` 透传给既有 `summarizeFlowerRackStatus`），从不写设置；不开启 `flowerRackAutoSelectTargetArt`。

### 2.3 运行期 env（实机前操作清单）

```text
AUTO_ONLY=flower-rack
ACTION=auto-loop
MAX_CYCLES=1
FLOWER_RACK_ONLY_PHASE=make | sell | collect
FLOWER_RACK_TARGET_GROUPS=2
FLOWER_RACK_REQUIRED_ART_COUNT=24
AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS=3000
AUTO_REQUEST_QUEUE_MAX_PER_CYCLE=5（make/sell）或 6（collect）；G0 可用 4
```

`flowerRackAutoSelectTargetArt` / `flowerRackTargetArtId` 由操作者按预检流程控制：G0 默认关；要固定制作/上架 300206 时可显式设置 `flowerRackTargetArtId=300206` 且 `flowerRackAutoSelectTargetArt=false`（状态来源为 `profile`，门允许）；只开 `flowerRackAutoSelectTargetArt=true` 且 targetId 留 null 时，仅当自动推荐选中 300206（`auto`）才允许；G3 前恢复为 false/null。门本身不会替操作者改这些值。

## 3. 测试与结果

- `node --test work/inspect-garden-cycle.auto-only-flower-rack.test.mjs`（实现前先跑，因新模块不存在报 `ERR_MODULE_NOT_FOUND`，确认红灯；实现后）：
  - 13 条通过、0 失败（`node --test --test-reporter=dot ...`，exit 0）。
  - 覆盖：resolver 精确 once 与 unsafe；未知 AUTO_ONLY 拒绝、未设置/空值/pearl/flower-rack 通过；阶段/阈值/预算/kill-switch 设置不完整拒绝；计划被篡改（非 300206、非 auto/profile 来源、花材顺序、make 数量、非允许接口、额外动作、缺动作）全部拒绝；flower-rack 非 once 启动前失败；未设门时 runner 拒绝、常规轮反向拒绝；默认关零请求零动作且设置文件/两处默认值未变；make 仅发固定 makeFlowerArt 且本地扣 24 份花材；sell 仅发固定 sellOneKey；collect 仅按序发两条 recvSellMoney；collect 首条异常只发 1 条；队列剩余预算不足时零业务请求；目标变为 300108 或阶段错配时零请求。
- `node --test work/inspect-garden-cycle.auto-only-pearl.test.mjs`：8 条通过、exit 0（含把未知 AUTO_ONLY 改成 `AUTO_ONLY_UNKNOWN` 启动前拒绝的新用例、未设置 AUTO_ONLY 的普通整轮回归用例）。
- 相关回归（`--test-reporter=dot`）：`flower-rack-state.test.mjs`、`flower-rack-state-auto-select.test.mjs`、`flower-rack-state-non-double-gold.test.mjs`、`inspect-garden-cycle.flower-rack-art.test.mjs`、`inspect-garden-cycle.flower-rack-gold.test.mjs`、`system-package-plan.test.mjs`、`system-check-script.test.mjs` 与上述新/旧门测试合计通过（见最终汇报的当次计数）。
- `npm run typecheck`：致命缺失名字/模块/导出 0 处（基线 0），exit 0。
- `npm run check`：699 个文件 `node --check` 通过；类型门禁 0 致命，exit 0。
- 未实机：本轮未发任何游戏/HTTP 请求，未读取账号设置或 runtime 状态，以上均为离线单测与静态门禁。

## 4. 未实机边界与风险

1. **G0–G3 全未执行**：服务器是否接受首次 `makeFlowerArt`、制作后 `makeFlowerArtPendingSync` 是否确实阻止同轮上架、实际 `sellOneKey`/`recvSellMoney` 回包结构都未验证；单测的 mock 回包不能当作实机回执。
2. **启动请求预算未经新门实测**：预检的 4 条启动/同步请求是旧 pearl 轮基线；门未改变启动链，但需新门 G0 实测后由 lead 按预检 §5.1 重批预算。实机若启动请求数不同，门会在剩余预算不足时拒绝发送业务动作（零业务请求），但仍需人工按实测核对并更新预算，不可硬套。
3. **严格锁死 300206/24 件/两格 1、2**：这是本次最小验证的 fail-closed 边界，不是通用花架自动化；配方、价格、库存、花瓶或花架布局一变会直接拒绝发送，需要另行评审后才能扩大。
4. **计数口径提示**：沿用现有 `autoHandleFlowerRack` 的计数定义：`flowerRackShelvedCount` 是 `sellMap` 的槽位数（本路径为 2，即 2 格 ×12=24 件），`flowerRackActionCount = 收取次数 + 制作动作数 + 上架槽位数`（make=1、sell=2、collect=2）。预检文字里的 `shelvedCount=24` 是件数口径；实机记录请同时保留 `flowerRackActions[].args.sellMap` 或按件数自行换算，勿把 2 误当失败。
5. `flowerRackOnlyPhase` 会出现在 `cycleSummary` 日志里，但现有状态文档汇总持久化未收录该新字段（测试仅依赖既有 `flowerRack*` 计数与 `autoOnly`）；实机分阶段证据以 env/日志和动作 iface 序列为准。
6. 实机前仍需操作者按预检设置测试号开关并记录/恢复；本门不修改设置、不会自动开启自动选艺，也不会自动进入下一阶段。实机应在每段独立进程、每次 once 后停止并核对请求队列与设置恢复（G2 后立即恢复 false，再做 G3）；本任务不包含这些操作。

## 5. 下一步

由 lead 按预检 §4.2 / §5 使用测试号依次执行 G0 默认关零请求断言、G1 make、G2 sell、G3 collect；每段先记录基线再跑，严格按实际采样重批预算，任何非预期 iface/计数/超时即停并只做只读对账。全部通过前不得把「花架自动选艺/售出」标为实机验证，不改变默认值、不启用主号、不提交 Git。

## 6. 2026-12-25 缺陷修复：允许显式固定 300206 的来源 `profile`

- 任务：`tree-4d8edd577e4b1db5` / `flower-rack-gate-fix`（团队任务 `task-221`）。
- 缺陷：自动推荐会随库存/收益变化；当前推荐 300205（1839 金币/h）高于 300206（1813 金币/h），而测试号库存有 24 件 300206。显式设置 `flowerRackTargetArtId=300206`、`flowerRackAutoSelectTargetArt=false` 后，状态解析为 `targetArtSource=profile`；旧门只允许 `auto`，在 G2 make 前抛 `AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE`（`target art must come from auto selection`），0 业务请求。
- 修复：仅将 `validateFixedTarget` 的目标来源白名单改为 `auto` 或 `profile`，错误文案改为 `target art source must be auto or profile`，并补充注释说明自动推荐可变而隔离门仍固定 300206。`enabled=true`、`artId=300206`、`vaseId=3002`、花材精确 `[23006, 23007, 23005]`、配方/花瓶资格、计划动作/接口/参数与队列限制均未放宽；collect 阶段仍要求关闭且 `targetArtSource=none`。未改自动推荐算法、生产默认或账号设置。
- TDD 记录：先改测试后跑 `node --test work/inspect-garden-cycle.auto-only-flower-rack.test.mjs`，16 条中 14 条通过、2 条失败（新增 profile 固定 300206 的 make/sell 计划断言和 make 实际执行用例均报 `AUTO_ONLY_FLOWER_RACK_PLAN_UNSAFE`），确认红灯。修复后同一命令 16 条通过、0 条失败，exit 0。覆盖新增：profile+300206 的 make/sell 正向计划、profile 固定 300206 的 make 执行、来源 `none`/`default` 拒绝、artId=300205/300108 拒绝、错花材/错花瓶/错参数/错接口/缺动作/额外动作/错 sellMap 拒绝。
- 回归与门禁：花架相关 7 个测试文件合计 74 条通过、0 条失败，exit 0；`node tools/typecheck.mjs` 致命缺失名字/模块/导出 0 处（基线 0），exit 0；两个改动 `.mjs` 的 `node --check` 通过；`node tools/check-all.mjs` 715 个文件语法检查通过、类型门禁 0 致命，exit 0。
- 实机状态：**未实机**（本子任务未连接账号、未启停控制台、未调用 once、未读取/修改账号设置或 runtime，未 commit/push，单 main、未建分支/worktree）。需由 lead 在测试号上按新配置显式设置 `flowerRackTargetArtId=300206`、`flowerRackAutoSelectTargetArt=false` 后复跑 G2（及后续 G3 恢复），确认门放行后只发允许的 make 请求、计数与本地扣料符合预期、设置文件未被改写；成功前花架路径仍不算实机已验证，请求预算与前后状态对账按原预检流程执行。

## 7. 2026-12-25 实机收尾结论（R4–R19）

- §6 的「未实机」仅指该修复子任务交付时的状态；后续实机结果与完整流水见 `iteration-log.md` 的「2026-12-24 晚—12-25 花架 R4–R19 实机迭代及修复纪要」。
- R4–R14 为本次接手前已完成的实机结果（交接记录）；R15–R18 按同一隔离门逐段成功，每轮实到账金币 +3864，R18 末金币 81421、花材 57/52/38。各段后均恢复 `auto=false`、基础控制台两个 `HANDLE=0`、两账号 stopped；主号未动。
- 修复 `99debe0` 经隔离门 16/16、其余花架回归 58/58（共 74 条）及 `check-all` 715 个文件 / 0 致命验证。R18 G2 于 03:28:37、R19 G1 于 04:21:41、R19 G2 于 04:23:20 在临时显式 pin `flowerRackTargetArtId=300206` + `autoSelect=false`（`profile` 来源）下重试成功，每次预算 5、实际 4 条；随后立即恢复 `target=null`、`auto=false`、基础控制台两 `HANDLE=0`、两账号 stopped；主号未改，未自动 push。
- R19 G2 上架后 300206 库存 0、两格 `selling 2`，到期 05:11:21；R19 G3 于 05:13:34 收取成功（5/6 条），金币 **81421→85285（+3864）**，花材 33/28/14 与其余资产未变、两格空闲、库存 0；19 轮累计实到账金币 +73416。R19 后余料不足再做完整 24 件轮，不盲目改配方/买料。默认值未改，仍为默认关。
- VIP 窗口约束不变：12/25 20:00 前不领 60 分 VIP 宝箱、不启用/不使用 VIP 卡；20:00 后按既有计划执行；12/26 00:00 后先 `scan` 新花。
