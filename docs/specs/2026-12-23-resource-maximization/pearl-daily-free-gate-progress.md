# 珍珠每日免费单次隔离门：方案与进度

- 日期：2026-12-25（Asia/Shanghai）
- 任务：task-242（实现子任务）；当前状态：**代码、聚焦测试与门禁完成；未实机**。
- 本轮边界：未连接账号、未运行 once、未启停控制台、未修改真实 runtime 或账号设置；所有测试仅用临时目录与假数据。

## 1. 背景与最小方案

测试号既有只读证据显示珍珠每日免费可领，奖励为雇佣书；旧 `work/garden-pearl-line.mjs` 的 `AUTO_ONLY=pearl` + `AUTO_ONLY_PEARL_STAGE=recv-only` 明确只发 `gs.pearlPlace.recvOneKey`，不含 `gs.pearl.recvDailyFree`；完整 `AUTO_ONLY=pearl` 还会继续雇佣等动作。本轮新增独立 `AUTO_ONLY=pearl-daily-free`：不改旧 `AUTO_ONLY=pearl`、旧 `recv-only`、普通整轮与默认值。

- 仅 `AUTO_ONLY=pearl-daily-free` 且 `ACTION=auto-loop`、`MAX_CYCLES=1`、显式安全队列 env 同时满足才启用；未知/拼错/非 once 在登录前抛错。
- 独立模块 `work/pearl-daily-free-gate.mjs`，状态文件为 `runtime/system/pearl-daily-free-gate/<profileId>.json`（version 1）。
- 唯一业务接口 `gs.pearl.recvDailyFree {}` 恰好 1 次；成功后配对 `gs.usr.lazySync {}` 恰好 1 次。禁止 `recvOneKey`、刷新推荐、雇佣或任何其它业务接口。
- 不进入 `runGardenCycle`；启动同步后直接路由，结束即关闭 WS。

## 2. 账本与确认口径（只采信服务端实际字段）

现有 `work/pearl-state.mjs` 的 `summarizePearlStatus(syncValue)` 读取 `pearlTot.pearl.recvDailyDate` 并给出 `exists`、`canRecvDailyFree`、`recvDailyDate`、`hireItemCount`、`dailyFree`。规划时必须同时满足：存在真实 `pearlTot.pearl` 对象、`status.exists===true`、`status.canRecvDailyFree===true`、`recvDailyDate` 是显式有效日期且不是本地今天。日期缺失/非法不当作 0，直接零业务。

配对 `gs.usr.lazySync` 的**本次实际回包载荷**（不是与旧状态合并后的结果，避免旧字段掩盖缺失）再经 `summarizePearlStatus`。仅当以下任一条成立才 confirmed：
1. 后置 `exists===true`、`canRecvDailyFree===false`，且显式 `recvDailyDate` 与本次本地日相同（今日已领标志明确）；
2. 奖励配置 `dailyFree` 给出道具号/数量（文档记录当前静态配置为 `[1003,2]`，核心不写死），且发前/发后原始背包字段都显式存在，发后恰好等于发前加配置数量。

缺失数据保持 `null`，不默认为 0；任何未确认（同步失败、字段缺失、日期不降、库存不增或仍不足）都落 `verification-unknown`。

## 3. 队列预算与保守余量

启动前 resolver 强制显式 `AUTO_REQUEST_QUEUE_MIN_INTERVAL_MS` 为安全整数且 >=3000，强制显式 `AUTO_REQUEST_QUEUE_MAX_PER_CYCLE` 为 7 或 8（0/缺省无限不被接受）。

最坏路径计数：启动同步 3 条（lazySync + usrLand.refresh + 经验保护刷新）+ 本门领取 1 条 + 网关/经验保护成功回包后可能自动附加的 lazySync 1 条 + 本门配对确认 1 条 + 额外未分配余量 1 条 = 7。`gs.pearl.recvDailyFree` 目前归经验 `none`，但本轮仍保守为自动附加同步留位，不依赖该分类永不变化。运行期 active queue 必须 max 为 7 或 8、min>=3000、sentCount 安全非负且 `sentCount + 4 <= max`（4 = 领取 1 + 自动附加同步预留 1 + 配对 1 + 额外余量 1）；否则 `queue-budget-blocked` 且零业务、不落 attempt。

## 4. 两阶段状态与终态

状态只含 version、attempts、updatedAtMs；每条 attempt 只含序号、阶段短码、占位数字、白名单布尔/短码、数字时间戳，不含 profileId、token、原始响应、原始错误文本或路径。

- 新尝试：`pending` 落盘成功后再 `in-flight` 落盘，随后才发唯一业务请求；任一落盘失败即停止，零请求。
- 请求异常：业务拒绝/经验保护阻断→`rejected`；传输/超时等未知→`delivery-unknown`。成功回包后配对同步失败→`verification-unknown`。
- 配对同步成功但确认不足→`verification-unknown`；确认成立→`confirmed`。
- 除 `confirmed` 外的任何历史 attempt、损坏/版本不符状态都会阻断后续；confirmed 的同一本地日也阻断，下一自然日且服务端账本再次可领时才能再有一次（每轮仍恰好上限 1 次）。绝不重发不确定请求。

## 5. 验证记录（持续更新）

- **TDD 红**：先写 `work/inspect-garden-cycle.auto-only-pearl-daily-free.test.mjs` 后运行，因 `work/pearl-daily-free-gate.mjs` 尚未创建报 `ERR_MODULE_NOT_FOUND`，1/1 失败；实现后转绿，再补两阶段落盘测试。
- **新门聚焦**：`node --test work/inspect-garden-cycle.auto-only-pearl-daily-free.test.mjs` → **13 tests / 13 pass / 0 fail**（约 2.6 秒）。覆盖独立模式与旧模式保持、登录前零网络拒绝、普通轮保护、各账本不可领零业务、恰好一次领取+配对同步、`+2` 入账确认、动态配置奖励不写死、确认缺失/不降/失败阻断、拒绝/未知/损坏状态阻断、同日不重领/次日可领、接口参数白名单、运行期队列与模拟自动附加 sync、状态隐私白名单、pending→in-flight 发前落盘与写失败零请求。
- **旧行为回归**：旧 `AUTO_ONLY=pearl`（含 recv-only/full）测试 **13/13** 通过；旧 `pearl-state`、`pearl-sync-water`、`pearl-hire` 三组 **14/14** 通过。另 `pearl-and-harvest` 中 1 条与本门无关的既有速度刷新用例失败（缺 `gs.shopCultivate.enter`，已在只读 HEAD 单文件副本复现同样失败；未改该测试或相关业务）；该文件其余 3 条通过。未改任何默认值或奖励配置。
- **语法/静态门禁**：全部 5 个新增或修改 `.mjs` 运行 `node --check` 通过；`node tools/typecheck.mjs` → 致命（TS2304/TS2552/TS2307/TS2305/TS2724/TS2614）**0 处 / 基线 0**；`node tools/check-all.mjs` → 语法 724 个文件通过 + 类型致命 0。
- **格式**：`git diff --check` 通过；`work/system/package-green.mjs` 按原字节只插入 1 行（原文件混合行尾未整体转换，`git diff --numstat` 为 1/0）。
- **仍完全未实机**：未连接账号、未运行 once、未启停控制台、未读写真实 runtime/settings。真实登录后的服务端回包字段形状、自动附加 sync 是否发生、真实到账仍需后续受控 once 验证；本轮不声称可投产。

## 6. 修改文件与审计入口

- `work/pearl-daily-free-gate.mjs`：新独立门常量/状态读写（`:26`、`:162`、`:262`）、纯账本计划（`:335`）、动作白名单断言（`:384`）、实际回包确认（`:444`）、运行期队列检查（`:517`）、单次执行状态机（`:541`）。
- `work/automation-settings-readers.mjs`：新值白名单（`:282`）、专用 resolver（`:759`）、普通轮反向保护（`:894`）。
- `work/inspect-garden-dryrun.mjs`：新门导入（`:106`）、包装器（`:1027`）、启动路由变量（`:2919`）/路由（`:3311`）/导出（`:3575`）；只新增该模式路径，不改旧 pearl 或普通线。
- `work/system/package-green.mjs:58`：加入 `pearl-daily-free-gate.mjs`。
- `work/inspect-garden-cycle.auto-only-pearl-daily-free.test.mjs`：新增 13 条聚焦测试（未塞进既有超大测试文件）。
- `docs/specs/2026-12-23-resource-maximization/pearl-daily-free-gate-progress.md`：本进度文档。

## 7. 风险与提交建议

- 未实机是唯一投产阻塞；优先后续由主线安排受控 once（严格预算/测试号），先核对实际 `pearlTot.pearl.recvDailyDate` 与背包回包形状，若字段与文档不符应保持 `verification-unknown` 失败关闭并另行修正，不得重试。
- 核心确认依赖配置 `dailyFree` 的 `[itemId,count]` 形状与显式背包字段；若运行期形状不同，日期证据仍可确认，否则保守阻断。未把 1003/+2 写死进核心。
- `confirmed` 后若最后状态落盘失败，本轮返回 `confirmed` 且 `statePersisted:false`，磁盘仍保留 `in-flight`，后续会被阻断（安全但需人工审计）。
- 建议提交信息：`feat(pearl): add isolated pearl daily free once gate`。未执行 git add/commit/push，未建分支或工作树，仅 main。
