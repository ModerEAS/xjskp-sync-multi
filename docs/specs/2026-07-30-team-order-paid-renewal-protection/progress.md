# 组团订单元宝续次数保护进度

## 2026-07-30：Draft 与只读侦察

- 当前状态：Draft。
- 本轮只读核对当前 `390.0.28` 游戏包、静态配置、真实客户端付费续开路径、
  现有免费 Runner 和控制台按账号设置链路。
- 已确认当前成本为 60 元宝/次，配置原值为 `[1, 60]`。
- 已确认真实客户端成功领奖后在 `!cantBuy && remainingNum > 0` 时允许付费续开，
  接受路径调用 `takeOrder(true, true)`。
- 已确认当前平台永久跳过付费续开，仅调用 `takeOrder(true, false)`。
- 已创建 Draft 需求包。
- 未修改业务代码，未启动浏览器或账号 Worker，未调用真实组团接口，未消费元宝。
- 下一步：等待用户明确回复“确认冻结并实施”。

## 2026-08-01：需求冻结

- 用户已明确回复“确认冻结并实施”。
- 冻结前根据当前源码与真实归档修正边界：`$buyMax=1`，同一自然触发最多付费续开 1 次，
  不是无限连续续开。
- 当前开始执行 Task 1：设置契约与运行时读取。

## 2026-08-01：Task 1 完成

- 新增账号设置 `teamOrderPaidRenewProtectionEnabled`，默认为 `true`，仅接受布尔值。
- 设置已纳入现有 API 白名单、账号原子持久化和 Worker 运行时设置文件。
- 组团会话运行时的 `capability()` 已暴露当前保护值；
  `getPaidRenewProtectionEnabled()` 在付费决策点可重新读取文件，不依赖 Worker 重启。
- RED 证据：设置测试首轮 `16/19`，新增 3 项失败；运行时重读测试首轮 `0/1`。
- GREEN 验证：
  - `node --test work/system-profile-store.test.mjs`：`19/19`。
  - 运行时保护定向测试：`1/1`。
  - `node --test work/system-runtime-settings-store.test.mjs`：`1/1`。
  - `node --test work/system-server.test.mjs`：`23/23`。
  - `node --test work/system-process-manager.test.mjs`：`52/52`。
  - `node --test --test-reporter=dot work/inspect-garden-cycle.test.mjs`：exit 0。
  - `npm.cmd run check`：exit 0。
- 本轮未启动账号、未调用真实 `gs.orderTeam.*`、未消费元宝。
- 下一步：Task 2，实现每个自然触发最多 1 次的付费续开状态机与审计。

## 2026-08-01：Task 2 完成

- 在领奖成功后的现有 Runner 中加入受保护的单次付费续开决策，不新增接口路径；
  唯一付费调用为 `gs.orderTeam.takeOrder({isAgree:true,isCost:true})`。
- 付费前实时读取账号保护设置，并检查客户端 `finishCantBuy`、`remainingNum`、
  静态配置元宝成本、当前元宝余额、最新经验保护和停止信号。
- 服务端确认新挑战后重置付费轮的时序安全状态并在同一 Runner 继续；付费轮禁止
  第二次购买，从而维持“每个自然触发最多 1 次”。
- 服务端拒绝和结果未知使用独立审计原因；未知结果只做一次权威同步确认，不盲目重发。
- 归档增加付费事件字段、自动购买次数和已确认元宝消耗总额，并兼容旧归档缺失字段。
- 为把 Task 1 的动态读取入口真正送达决策点，最小补充了检查点到 Runner 的保护设置与
  最新经验保护回调接线。
- RED 证据：新增定向用例首轮 `1/5`，4 项按预期失败。
- GREEN 验证：
  - `node --test work/team-order-runner.test.mjs`：`95/95`。
  - `node --test work/team-order-archive.test.mjs`：`21/21`。
  - 动态设置与检查点接线定向测试：`2/2`。
  - `node --test work/system-team-order-artifacts.test.mjs`：`13/13`。
  - `node --test --test-reporter=dot work/inspect-garden-cycle.test.mjs`：exit 0。
  - `npm.cmd run check`：exit 0。
- 本轮未运行 `npm.cmd test`，按冻结任务顺序留到 Task 4 全量收尾。
- 本轮未启动账号、未调用真实 `gs.orderTeam.*`、未消费元宝。
- 下一步：Task 3，在控制台标注位置增加“元宝续次数保护”勾选项、确认与失败回滚。

## 2026-08-01：Task 3 完成

- 在组团订单 `49/99` 保护项右侧增加按账号生效的“元宝续次数保护”勾选项，
  缺失设置时默认勾选并明确说明不会自动消费元宝。
- 取消勾选前显示持续付费授权确认，明确当前每次最多 60 元宝、每个自然触发最多续开
  1 次，以及每天第 50/100 单都出现机会时最多可能消费 120 元宝。
- 关闭保护后明确显示将自动购买次数并继续组团；保存沿用现有账号设置接口，失败时
  回滚当前账号的复选框并显示错误提示。
- 修正 `49/99` 保护关闭态的旧说明，避免继续错误宣称付费永久禁用；未改变该保护逻辑。
- RED 证据：新增 UI 定向用例首轮 `0/1`；旧说明定向用例首轮 `0/1`。
- GREEN 验证：
  - `node --test work/system-public-app.test.mjs`：`24/24`。
  - `node --test work/system-profile-settings-state.test.mjs`：`2/2`。
  - `node --check work/system/public/app.js`：exit 0。
  - `node --check work/system/public/profile-settings-state.js`：exit 0。
  - `git diff --check -- <Task 3 files>`：exit 0。
  - `npm.cmd run check`：exit 0。
- 隔离浏览器验收使用真实前端资源与模拟账号 API：1920×1080 下两个保护项同排；
  390×844 下自动纵向换行且无横向溢出；取消确认、保存成功、账号隔离和保存失败回滚
  均通过，页面无调试覆盖层和控制台错误。
- 真实控制台只做只读布局检查；未修改真实账号设置、未调用真实 `gs.orderTeam.*`、
  未启动账号、未消费元宝。
- 下一步：Task 4，执行全量回归、静态检查与最终文档收尾。

## 2026-08-01：Task 2 元宝余额 P1 修正

- 再次核对 `390.0.28` 官方客户端后确认：物品 `1` 通过用户字段 `dmd` 保存，当前项目
  资源状态也从 `$usrTot.data.dmd` 读取元宝；原 `paidRenewBalance()` 只读取 `bag[1]`，
  会把真实账号余额误判为 0。
- 付费续次余额判断改为复用现有 `getGardenResourceStatus()` 的元宝解析，保持 `dmd`
  优先、旧 `bag[1]` 结构兼容，不改变保护、次数、成本和请求状态机。
- 测试夹具改为官方结构 `dmd=120` 且故意设置 `bag[1]=0`：
  - RED：付费请求实际 `0` 次、预期 `1` 次，定向测试 `0/1`。
  - GREEN：同一定向测试 `1/1`。
- 回归验证：
  - `node --test work/team-order-runner.test.mjs`：`95/95`。
  - `node --test work/team-order-state.test.mjs`：`14/14`。
  - `node --test --test-reporter=dot work/inspect-garden-cycle.test.mjs`：exit 0。
  - `npm.cmd run check`：exit 0。
  - `git diff --check -- work/team-order-runner.mjs work/team-order-runner.test.mjs`：exit 0。
- 本轮未启动账号、未调用真实 `gs.orderTeam.*`、未消费元宝。
- 下一步：单独处理官方拒绝语义与成功确认强度的 P2 复核，不在本修正中扩大范围。

## 2026-08-01：Task 2 官方拒绝协议 P2 修正

- 重新核对当前本地官方包：`latest-game-info.json` 的 `appVersion=390.0.28`，
  `game.js` SHA-256 为
  `94913887F41D0D96975DB156723F1795C75C3D7FB53FF097D67FEC6629A80D8E`。
- 官方 `OrderTeamFinishDlg` 在 `!cantBuy && remainingNum>0` 时显示付费弹窗；
  `OrderTeamCheckBuyDlg` 确认调用 `takeOrder(true,true)`，关闭/拒绝调用
  `takeOrder(false,true)`。
- Runner 在保护开启、余额不足、配置异常或经验保护主动跳过真实付费机会时，改为发送
  一次官方拒绝元组 `{isAgree:false,isCost:true}`；这不是购买请求。
- 拒绝发送前沿用停止、挑战时限和请求上限检查；无论服务端拒绝还是传输失败都不重试，
  也不进行可能误判为购买成功的权威刷新。
- RED 证据：两个定向测试均失败，官方拒绝请求实际 `0` 次、预期 `1` 次。
- GREEN 验证：
  - 付费续次、拒绝和停止定向测试：`7/7`。
  - `node --test work/team-order-runner.test.mjs`：`96/96`。
  - `node --test work/team-order-state.test.mjs`：`14/14`。
  - `node --test --test-reporter=dot work/inspect-garden-cycle.test.mjs`：exit 0。
  - `npm.cmd run check`：exit 0。
  - `git diff --check -- <本轮文件>`：exit 0。
- 本轮未启动账号、未调用真实 `gs.orderTeam.*`、未消费元宝，也未进入 Task 4。
- 下一步：单独处理剩余 P2——付费成功必须同时具备次数减少或元宝扣减等更强服务端证据。

## 2026-08-01：Task 2 付费成功证据 P2 修正

- 重新核对当前 `390.0.28` 官方包及哈希未变化；官方
  `ITEM.__itemId2PropName[1]="dmd"`，确认物品 `1` 的权威用户余额字段是 `dmd`。
- 将成功判据从“出现 `status=2/3`”收紧为“出现 `status=2/3`，且
  `remainingNum` 减少或 `dmd` 恰好减少静态配置成本”。
- 直接响应证据不足时只刷新一次权威状态；刷新后仍无次数/余额变化则归档为结果未知，
  不增加购买次数或确认成本，也不重发购买请求。
- 权威刷新收养新挑战身份后，会把未知付费尝试锁重新绑定到该身份；跨后续 `handle()`
  调用仍只允许原来的 1 次购买请求。
- 付费事件新增余额前后与确认依据字段，JSON 归档白名单同步保留这些字段。
- RED 证据：
  - 仅返回活动状态时错误计为成功，权威刷新实际 `0` 次、预期 `1` 次。
  - 第一次判为未知后再次处理同一服务端挑战，权威刷新/购买确认会从 1 次增至 2 次。
  - 成功事件缺少余额前后与确认依据；归档会丢弃新增字段。
- GREEN 验证：
  - 成功证据 Runner 定向测试：`3/3`。
  - 付费审计归档定向测试：`1/1`。
  - `node --test work/team-order-runner.test.mjs`：`98/98`。
  - `node --test work/team-order-archive.test.mjs`：`21/21`。
  - `node --test work/team-order-state.test.mjs`：`14/14`。
  - `node --test --test-reporter=dot work/inspect-garden-cycle.test.mjs`：exit 0。
  - `npm.cmd run check`：exit 0。
  - `git diff --check -- <本轮文件>`：exit 0。
- 本轮未启动账号、未调用真实 `gs.orderTeam.*`、未消费元宝，也未进入 Task 4。
- 下一步：若继续，先评估是否进入 Task 4 全量收尾；真实扣费验证仍需单独明确授权。

## 2026-08-01：Task 4 完成

- 执行全量 `npm test`：`721/721`，0 失败、0 跳过，exit 0，耗时约 62.3 秒。
- 执行 `npm run check`：exit 0，项目检查清单中的生产脚本语法全部通过。
- 对本需求规格、生产代码和测试文件执行 `git diff --check`：exit 0；仅出现 Git 的
  LF 到 CRLF 工作区提示，不影响校验结果。
- 自动验收与 Task 3 隔离 UI 验收均已完成，`acceptance.md` 对应项目已勾选。
- Frozen `spec.md`、`tasks.md` 保持不变；本轮仅更新验收、进度和备注文档，没有新增
  业务代码修改。
- 本轮未启动账号、未修改真实账号设置、未调用真实 `gs.orderTeam.*`、未消费元宝。
- 当前结论：离线实施与验收完成；真实付费接口的响应形态和真实扣费链路仍需另行获得
  明确授权后验收，不属于本 Task 的完成条件。
