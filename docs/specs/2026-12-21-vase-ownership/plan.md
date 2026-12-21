# 顾客订单花瓶拥有判定口径修正方案

- 日期：2026-12-21
- 任务：task-114（顾客订单花瓶拥有判断）
- 状态：用户 2026-12-21 已明确批准修正；本方案先落盘，再按 TDD 实施
- 修改范围：`work/customer-order.mjs` 与对应测试；本文档目录
- 只读依据：现有代码、测试、既有分析文档、`runtime/status` 只读快照；本任务不调用控制台、不向游戏发请求

## 1. 目标与口径

把顾客订单里「有没有花瓶」的判断从「背包库存」改为「永久拥有」，与花架 `c843adc` 已修好的口径一致：

- **花瓶是永久解锁、不消耗**：看同步数据 `vaseTot.vaseMap` 中是否有该花瓶记录（有记录即拥有）；**不能**看背包 `bag[vaseId]` 的件数。
- **缺数据时 fail-closed**：同步数据里没有 `vaseTot.vaseMap`、或无法识别拥有状态时，按「未拥有」处理（`hasEnoughVase=false`），不猜测。
- **不按件消耗**：做多件缺的花艺也只需拥有 1 个花瓶；`needVase` 不再是 `missingArt` 件数，有缺件且配方有效时为 `1`。
- **复用现有花架判定**：调用 `work/flower-rack-target-art-cycle.mjs` 导出的 `resolveFlowerRackVaseOwnership` / `assessFlowerRackVaseAvailability`（支持普通对象 / Map / 数组、大小写、字符串或数字键、值里的 vaseId 字段），不在顾客订单侧另写一套解析。
- **不改请求与动作流程**：当前 `hasEnoughVase` / `haveVase` 等字段只出现在顾客订单汇总结果里，没有任何动作选择或提交逻辑按其门禁（`order-actions.mjs` 只用 `order.vaseId` 构造 `makeFlowerArt` 参数）。本次只修判断字段口径，不新增/修改请求、不改默认值、不改动作顺序与提交流程。

## 2. 依据

### 2.1 代码依据（已核实）

- `work/customer-order.mjs:173-177`：当前 `needVase = hasRecipe && missingArt > 0 ? missingArt : 0`；`haveVase = hasRecipe ? toNumber(bag[artConfig.vaseId] ?? bag[String(artConfig.vaseId)], 0) : null`；`missingVase = max(0, needVase - haveVase)`；`hasEnoughVase = missingArt === 0 || (hasRecipe && haveVase >= needVase)`。即按「每缺 1 件要 1 个花瓶库存」判断。
- `work/flower-rack-target-art-cycle.mjs`：`c843adc` 新增 `resolveFlowerRackVaseOwnership`（读同步顶层 `vaseTot.vaseMap`，也兼容 `$usrTot.vaseTot.vaseMap` / `$usrTot.data.vaseTot.vaseMap`）与 `assessFlowerRackVaseAvailability`（返回 `known / owned / code / reason`，缺 `vaseTot.vaseMap` 时 `known=false` 并按未拥有处理）。
- `work/flower-rack-art-config.mjs:276-285`：花架自动选艺优先使用调用方显式传入的 `vaseOwnership / ownedVaseIds / vaseTot / vaseMap`，否则读同步数据的 `vaseTot.vaseMap`。顾客订单按同样优先级传参。
- `work/order-actions.mjs:297` 只在制作步骤里使用 `order.vaseId`；全仓检索 `haveVase / hasEnoughVase / missingVase / needVase`，生产代码只出现在 `work/customer-order.mjs`，测试断言只出现在 `work/customer-order-actions.test.mjs:341-342`。
- `work/status-document-store.mjs` 的顾客订单展示只显示 `order.vaseId`，未显示 `haveVase / hasEnoughVase`；本次字段修正不影响现有界面展示。
- 运行期数据来源已确认：`work/loop-measurements.mjs:101-114` 的 `collectVaseMap` 读取 `syncValue.vaseTot.vaseMap` 并写入测量快照 `measurements.lastRound.start.vases`；`work/customer-order.mjs` 的 `summarizeOrderCustomerStatus(sync, options)` 收到的就是同一份完整同步数据。

### 2.2 既有文档与设计意图（已核实）

- `docs/specs/2026-12-17-benefit-max/code-audit.md`：「花瓶是一次性永久解锁、制作不扣花瓶」；并明确记录 `work/customer-order.mjs:174` 用 `bag[vaseId]` 判 `haveVase` 是「已知自动化口径问题」，与游戏用 `vaseTot.vaseMap` 判已解锁不一致。
- `docs/specs/2026-12-16-material-sustain/plan.md` 第 4 项待验证：「花瓶是否按件消耗」；记录花架路径 `stockRequired:false`，顾客订单路径却要求 `haveVase >= missingArt`。
- `docs/specs/2026-12-17-benefit-max/plan.md`：顾客订单只从已拥有花瓶的配方池生成；`order-flower-art.mjs` 对配方展示 `vaseNeed = vaseId ? 1 : 0`（每个配方需 1 个花瓶的语义）。
- 原测试 `work/customer-order-actions.test.mjs:303-342` 标题是「makes flower art when flowers are enough even if vase stock is not visible」：它本来就在保护「背包里看不到花瓶库存也不阻止制作花艺」；其中 `hasEnoughVase=false`、`missingVase=2` 是照旧按库存口径写的断言，不代表预期业务口径。

### 2.3 只读快照与实测证据（只读，未发请求）

- `runtime/status/<测试号>/garden-status.json` 的测量字段 `lastRound.start.vases = {"3001":1,"3002":1,"3003":1}`：测试号当前 `vaseTot.vaseMap` 拥有 3001、3002、3003；不含 3061。
- `runtime/status/<主号>/garden-status.json` 本次未记录 vase 测量值（主号未跑循环）；主号历史证据见 `docs/specs/2026-12-17-benefit-max/plan.md`（日志拥有证据仅 3001~3008、3014~3017、3029 等，未动主号）。
- 两个账号当前 `customerOrders.orders` 均为空，无法从状态文档直接观察 `haveVase`；回归以单元测试与后续实机验证为准。

### 2.4 仍缺 / 待实机确认

- 测试号当前没有「顾客订单 + 已拥有花瓶」的现成可观察样本（`customerOrders.orders` 为空）；实机验证需由主线统一安排（见第 5 节）。
- 本次不验证游戏服务端是否对未拥有花瓶的订单直接拒单（与本次字段口径修正无关，动作门禁仍保持原样）。

## 3. 改动方案

### 3.1 生产代码：`work/customer-order.mjs`（最小改动）

1. 从 `./flower-rack-target-art-cycle.mjs` 导入 `resolveFlowerRackVaseOwnership`、`assessFlowerRackVaseAvailability`（该模块只依赖 `flower-rack-target-art-inventory.mjs`，无循环依赖；已在绿色包清单中）。
2. 新增小函数 `resolveCustomerOrderVaseOwnership(sync, options)`：若 `options` 显式含 `vaseOwnership` / `ownedVaseIds` / `vaseTot` / `vaseMap` 则按花架同口径优先使用；否则 `resolveFlowerRackVaseOwnership({ sync })`。
3. `summarizeOrderCustomerStatus` 解析一次 `vaseOwnership`，传给 `normalizeCustomerOrder`。
4. `normalizeCustomerOrder` 中：
   - `hasRecipe` 定义保持不变（配方有花材列表且有 `vaseId`）。
   - `vaseId = artConfig?.vaseId ?? null`；有配方时调用 `assessFlowerRackVaseAvailability(vaseId, vaseOwnership)`；无配方时相关状态为 `null`。
   - `needVase = hasRecipe && missingArt > 0 ? 1 : 0`（永久拥有 1 个即可）。
   - `haveVase = hasRecipe ? (vaseOwned ? 1 : 0) : null`（0/1；不再读背包库存）。
   - `missingVase = hasRecipe ? Math.max(0, needVase - haveVase) : null`。
   - `hasEnoughVase = missingArt === 0 || (hasRecipe && vaseOwnershipKnown && vaseOwned)`（缺拥有数据时 fail-closed 为 false）。
   - 返回对象追加诊断字段（与现有 `artActivated / artActivationKnown / artActivationSource` 风格一致）：`vaseOwned`（boolean|null）、`vaseOwnershipKnown`（boolean|null）、`vaseOwnershipSource`（string|null）。
5. `haveVase` 保持数值（0/1）以兼容原有字段类型；`missingVase` / `needVase` 仍为数值或 null。`vaseId`、`status`、`statusText`、`actionText`、`canFinish`、`canMakeArt` 等行为字段不改。

### 3.2 测试方案

1. **新增回归测试文件** `work/customer-order-vase-ownership.test.mjs`（先写、先在旧代码上跑红）：
   - 背包 `bag[vaseId]=0`（或缺失），但 `vaseTot.vaseMap` 拥有该花瓶、`missingArt=3`：`haveVase=1`、`needVase=1`、`missingVase=0`、`hasEnoughVase=true`、`vaseOwned=true`、`vaseOwnershipKnown=true`（旧代码会得到 `haveVase=0`、`needVase=3`、`missingVase=3`、`hasEnoughVase=false` ⇒ 红）。
   - 背包有 3 个花瓶库存，但 `vaseTot.vaseMap` 无该记录：`hasEnoughVase=false`、`missingVase=1`、`vaseOwned=false`、`vaseOwnershipKnown=true`（旧代码按库存会判 true ⇒ 红，证明不再看库存）。
   - 完全缺 `vaseTot.vaseMap`（即使背包有库存）：fail-closed，`hasEnoughVase=false`、`vaseOwnershipKnown=false`、`haveVase=0`、`missingVase=1`（旧代码按库存会判 true ⇒ 红）。
   - 无缺件（`missingArt=0`）时 `needVase=0`、`missingVase=0`、`hasEnoughVase=true`（保持原语义）。
   - 无有效配方（无 `vaseId` 或 `flowerIds` 为空）时 `haveVase=null`、`missingVase=null`、`vaseOwned=null`、`vaseOwnershipKnown=null`、`vaseOwnershipSource=null`。
   - 同步结构兼容：`vaseTot.vaseMap` 支持普通对象/Map/字符串或数字键由花架 helper 既有测试覆盖；顾客订单侧额外验证显式 `options.ownedVaseIds` 覆盖同步数据、以及 `Map` 变体经 helper 解析。
2. **更新原断言** `work/customer-order-actions.test.mjs:303-342`：
   - 该用例夹具补 `vaseTot.vaseMap: { 3061: { vaseId: 3061 } }`（说明 3061 已永久拥有；保留 `bag[3061]=0` 以证明不看库存），断言改为 `haveVase=1`、`hasEnoughVase=true`、`missingVase=0`，并保留动作输出断言不变。
   - 测试名与注释同步改为「拥有花瓶但背包库存为 0 时仍可制作花艺」，注明 2026-12-21 用户批准的口径变更。
   - **为什么不是放宽**：原断言 `false/2` 编码的是已确认错误的库存口径；改后同一场景显式给出拥有证据并断言「拥有 ⇒ 足够」，同时新增的未拥有/未知/仅有库存三类反例断言 `false` 与 `missingVase=1`，覆盖更严。
3. 目标测试命令：`bin\node\node.exe --test work\customer-order-vase-ownership.test.mjs work\customer-order-actions.test.mjs`，再跑全部 `work\*customer-order*.test.mjs` 与 `work\order*.test.mjs` 相关目标测试（不跑全量回归）。
4. 门禁：`bin\node\node.exe tools\typecheck.mjs`、`bin\node\node.exe --check work\customer-order.mjs`、`bin\node\node.exe --check work\customer-order-vase-ownership.test.mjs`、`bin\node\node.exe --check work\customer-order-actions.test.mjs`。

### 3.3 不改的内容

- 不改 `work/flower-rack-target-art-cycle.mjs`、`work/flower-rack-art-config.mjs`、`work/order-actions.mjs`、`work/order-state.mjs`、`work/inspect-garden-dryrun.mjs`、`work/system/package-green.mjs`、`AGENTS.md`。
- 不改游戏配置、同步逻辑、请求队列、动作门禁、默认值。

## 4. 实机验证计划（本任务不执行；由主线统一安排）

- 账号：只用测试号（尾号 9905）；主号不碰。
- 前置：等待 9905 当前受控循环按计划停止（约 17:40），确认运行状态空闲后再由主线决定是否跑一次受控 `once`。
- 请求预算：**本任务 0 请求**；实机阶段若只读状态文档则 0 游戏请求；如需刷新同步，按主线批准的最多 1 次受控 `once` 执行（不跑 loop、不手动调用控制台/游戏接口）。
- 验证点：
  1. 读取 9905 生成的状态文档 / 同步快照，确认 `vaseTot.vaseMap` 含 3001、3002、3003；找一个配方 `vaseId` 属于 {3001,3002,3003} 且 `missingArt>0` 的顾客订单（若订单池暂时为空，可等订单刷新或仅用只读快照验证解析路径）：期望 `vaseOwnershipKnown=true`、`vaseOwned=true`、`haveVase=1`、`needVase=1`、`missingVase=0`、`hasEnoughVase=true`（即使 `bag[vaseId]` 为 0 或缺字段）。
  2. 对 `vaseId=3061`（未拥有）的配方（如出现）：期望 `vaseOwnershipKnown=true`、`vaseOwned=false`、`haveVase=0`、`missingVase=1`、`hasEnoughVase=false`。
  3. 确认动作输出与修复前一致（不因字段口径变化新增/减少请求；`makeFlowerArt` 的 `vaseId` 等参数不变）。
  4. 验证结束逐字段比对状态无新增副作用；只读验证无需恢复。
- 实机结果由主线写入对应记录；本目录 `acceptance.md` 会区分「自动验证已通过」与「实机待验证」。

## 5. 风险与待定

1. **实机样本不足风险**：测试号当前 `customerOrders.orders` 为空，实机可能暂时无法直接观察到有订单的字段输出；需要通过等待刷新或只读多轮状态补齐，属于验证排期问题，不影响代码逻辑。
2. **字段消费风险**：全仓无生产代码读取 `haveVase / hasEnoughVase`；若外部脚本/文档自行读取，数值从库存件数变为 0/1，且新增 `vaseOwned / vaseOwnershipKnown / vaseOwnershipSource` 字段。已检索仓库无其它消费者；文档提到的「顾客单选花瓶」字段语义已更新。
3. **模块依赖**：`customer-order.mjs` 新增依赖 `flower-rack-target-art-cycle.mjs`；已确认后者只依赖 `flower-rack-target-art-inventory.mjs`，无循环依赖，且两文件均在 `work/system/package-green.mjs` 的 WORK_FILES 中，不需要改打包清单。
4. **`options` 优先级**：与花架自动选艺一致，显式传入的 `vaseOwnership / ownedVaseIds / vaseTot / vaseMap` 优先于 `sync`；若调用方误传空对象 `{}` 作为 `vaseOwnership`，花架 helper 会按「已知但空集合」处理（不是 unknown），这是 helper 既有语义，本次不修改 helper。
5. **不涉及动作门禁**：本次不按花瓶拥有情况拦截请求；若后续要加门禁，属于行为变更，需另立任务与实机验证。

## 6. 进度记录

- 2026-12-21：完成只读侦察、方案落盘（本文件）；下一步按 TDD 先写回归测试并确认旧代码失败，再最小修复。
- 2026-12-21（实施完成）：新增回归测试 `work/customer-order-vase-ownership.test.mjs`（7 条）并在旧代码上确认失败（如 `needVase` 期望 1 实际 3）；按 §3.1 最小修复 `work/customer-order.mjs`；更新 `work/customer-order-actions.test.mjs` 原库存断言；专项测试与门禁结果见 `progress.md` / `acceptance.md`。
