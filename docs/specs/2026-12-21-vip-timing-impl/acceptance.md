# 验收记录（task-128）

- 日期：2026-12-21
- 结论：**自动化验收通过；实机验收未执行**。未实机验证前功能保持默认关闭。

## 自动验收（已验证）

| 验收项 | 结果 | 证据/测试 |
| --- | --- | --- |
| 默认关闭时零请求、不落盘，状态 `defaultEnabled:false` / `realMachineVerified:false` / `envDisabled:true` | 通过 | `work/vip-timing.test.mjs` |
| 窗口边界：19:59:59 不发、20:00 发、22:59:59 发、23:00 不发；自定义窗口与非法配置 fail-closed | 通过 | 同上 |
| 开启但无卡、背包账本未知、非整数数量、VIP 字段未知、非法 `isMain`/`invalidTime` 均零请求 | 通过 | 同上 |
| 有卡且无生效 VIP 时窗口内仅发一次 `gs.bag.use {iid:1008,num:1}`，当日不重复 | 通过 | 同上 |
| 有效 VIP（`isMain` 或未来 `invalidTime`）阻断用卡；过期或 `invalidTime` 缺失按无生效 VIP | 通过 | 同上 |
| pending 两阶段崩溃恢复：恢复为 `unknown`、进入 30 分钟冷却、不重发 | 通过 | 同上（用卡与礼包 pending 各覆盖） |
| 请求抛错记失败、冷却中不重试、冷却后可再试，单轮失败仅 1 次 | 通过 | 同上 |
| 每日礼包仅有效 VIP 且当日未领（`receiveTime` 非今日）时发一次 `gs.rchgCard.recv {type:1}`，当日防重；昨日已领可领 | 通过 | 同上 |
| 礼包账本未知/未生效/今日已领/非法 `receiveTime` 零请求 | 通过 | 同上 |
| 用卡成功回包带入生效 VIP 后同轮不再发礼包；下一轮才发且每轮至多 1 次；总请求仅两个允许接口，无买卡 | 通过 | 同上 |
| 状态损坏 fail-closed；状态段脱敏、`lastRound` 不含原始回包 | 通过 | 同上 |
| 合同登记两接口及参数证据；`ignoredArgKeys` 含 `useDstValue` | 通过 | `work/automation-game-contract.test.mjs` |
| 经验归类两个接口为 `none` | 通过 | `work/experience-settlement.test.mjs` |
| 打包 `WORK_FILES` 收录新模块、保留 `runtime/system/vip-timing` 目录 | 通过 | `work/system-package-plan.test.mjs`、`work/system-check-script.test.mjs` |
| dryrun 接线与状态文档可加载（arity / source-bundle / status-document-state） | 通过 | 对应测试 |
| 类型门禁与全量语法检查 | 通过 | `node tools/check-all.mjs`（692 文件语法通过；致命类型 0/基线 0） |

## 未验证（实机/人工）

- [ ] 测试号当前无卡证据，本次未发任何游戏请求、未实机；`realMachineVerified` 保持 `false`。
- [ ] 用卡后服务端真实计时（+24h / 叠加 / 到期）与 `invalidTime` 单位/时区未实测。
- [ ] `gs.rchgCard.recv {type:1}` 实际回包结构、`receiveTime` 更新时机、每日重置时区未实测。
- [ ] 省略 `useDstValue` 时服务端是否接受未实测；若拒绝应保持冷却并按 notes 处理，不连续补发。
- [ ] 官方客户端/手机与自动化同时在线抢领礼包的竞争场景未实测。
- [ ] 跨时区/服务器时间与本机时间差异、0 点重置边界未实测。

## 复现命令

- `node --test work/vip-timing.test.mjs work/automation-game-contract.test.mjs work/experience-settlement.test.mjs`
- `node --test work/system-package-plan.test.mjs work/dryrun-callsite-arity.test.mjs work/dryrun-source-bundle.test.mjs work/status-document-state.test.mjs work/system-check-script.test.mjs`
- `node tools/check-all.mjs`
