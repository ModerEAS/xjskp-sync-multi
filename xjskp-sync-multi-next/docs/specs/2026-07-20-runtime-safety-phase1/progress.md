# 多账号运行时安全一期进度

Status: Frozen

## 2026-07-20：Task 5 “言若”授权账号最终验收

### 当前 Task

用户确认唯一候选即为本次仅可使用的“言若”账号后，恢复 M1-M4；不操作任何其他账号，不修改生产代码。

### 已完成

- 本地真实浏览器页面已选择唯一授权账号。
- 页面保存珍珠雇佣卡保留量 101，并通过刷新后的 API 读取确认；未通过第二个账号或双启动验证并发。
- 对该账号运行一次完整 `once` 周期：HTTP 200，周期正常完成，运行态已清空。
- 脱敏日志确认本轮使用 `reserveCount=101`，未命中 `reserveCount=20`。
- 页面将设置恢复为 100，并通过后续读取确认。
- 已关闭浏览器和便携服务；43723 未监听，服务锁和任务锁不存在，隔离目录无相关 Worker、循环或旧自动化进程。

### 已修改文件

- `docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/notes.md`

### 已运行命令

- 本地页面选择、101 保存、刷新确认与 100 恢复确认。
- 单账号完整 `once` 周期：HTTP 200、正常完成。
- 周期后 API/锁/进程/端口清理检查：通过。
- 最终脱敏扫描：隔离 runtime 日志/状态、三个规格记录和 Task 5 报告的凭据字段、会话令牌、Cookie/Authorization 值模式均为 0 个匹配。

### 当前结论

冻结 Task 5 的便携包、页面设置、一次完整周期、珍珠配置传递与清理验收均已完成；实际账号操作仅限用户确认的唯一候选。

### 下一步

一期验收结束；隔离运行时副本未纳入提交，后续如需清理由用户在安全策略允许时处理。

## 2026-07-20：Task 5 账号映射复核（身份确认阻塞）

### 当前 Task

用户明确仅允许“言若”账号后，按“唯一包含候选 → 最小验证 → 游戏返回身份确认”的安全映射规则恢复 M1-M4；不修改生产代码。

### 已完成

- 只读检查既有受控运行时后，“包含言若”的候选数为 1；只将该候选的加密账号文件及同账号运行时设置复制到隔离运行时，原文件未修改。
- 隔离控制台识别为 1 个账号且 `hasCredentials=true`。
- 最小验证动作返回 HTTP 200，未报告会话过期，且未启动第二个账号或并发任务。
- 验证结束后运行时活动账号数为 0；停止服务后服务锁、任务锁均不存在，43723 未监听，隔离目录无相关 Worker、循环或旧自动化进程。

### 阻塞

- 游戏返回状态没有可确认实际显示名为精确“言若”的字段。依照授权边界，未保存珍珠保留量、未执行只查订单之外的动作、未进入完整自动化周期。

### 已修改文件

- `docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/notes.md`

### 已运行命令

- 唯一候选只读检查与隔离复用：1 个候选、未覆盖源文件。
- 最小验证动作：HTTP 200；游戏显示名确认结果为不可判定。
- 停止和进程/锁复核：通过。

### 当前结论

候选可登录，但无法从游戏返回状态证明其为精确授权账号；真实设置与完整周期仍保持阻塞。

### 下一步

需要用户提供可从返回状态确认实际显示名的方法，或明确允许在当前唯一候选上继续，才能恢复 M2-M3。

## 2026-07-20：Task 5 集成与便携包验收（真实账号阻塞）

### 当前 Task

执行冻结的 Task 5 集成、便携包、本机安全流程和已授权账号验收；不修改生产代码。

### 已完成

- `npm run check` 退出码 0。
- `npm test` 为 440 通过、0 失败、0 取消、0 跳过；冻结定向回归集合为 242 通过、0 失败、0 取消、0 跳过。
- `npm run package-system` 退出码 0；当前隔离目录本身带 `PORTABLE-RUNTIME.txt`，打包脚本按既有约定未生成嵌套包。
- 从该便携目录以 43723 启动控制台：`/api/health` 与 `/api/session` 返回 200，Session 响应为 `no-store`；无令牌停止和恶意 Origin 写请求均返回 403。
- 本地真实浏览器页面正常加载控制台，但仅显示 0 个账号。Playwright 截图仅保留在本地 `output/playwright/`，不纳入提交。
- 已停止便携服务；运行时快照无活动账号，服务锁和任务锁均不存在，隔离目录无遗留自动化进程。

### 阻塞

- 包内没有标签精确为“言若”的账号。只读追溯既有受控运行时后，未找到可按授权精确匹配的账号；未复制账号文件，未执行登录、只查订单、设置写入或完整自动化周期。

### 已修改文件

- `docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/notes.md`

### 已运行命令

- `npm run check`：退出码 0。
- `npm test`：440 通过、0 失败、0 取消、0 跳过。
- 冻结定向 `node --test ...`：242 通过、0 失败、0 取消、0 跳过。
- `npm run package-system`：退出码 0。
- 脱敏扫描：对三个规格记录和 Task 5 报告的凭据字段、会话令牌、Cookie/Authorization 值模式扫描为 0 个匹配。

### 当前结论

离线门槛与本机安全 API 验证通过；账号依赖步骤因无法精确匹配用户授权的账号而阻塞，未扩大为其他账号测试。

### 下一步

用户提供或确认可精确匹配“言若”的受控账号来源后，重新执行 M1-M4 的真实账号验收。

## 2026-07-20：Task 4 第三轮复审修复

### 当前 Task

修复 Task 4 Review 3 指出的一次性任务锁粒度；不进入 Task 5。

### 已完成

- `process-manager` 新增 `beginRunOnce(profile, mode)`：仅完成启动准入、遗留任务处理与 spawn，返回不暴露执行句柄的 `waitForExit()`；既有 `runOnce()` 仍通过该入口后等待完成，返回形状不变。
- Server 对 `once`、`orders` 在账号 coordinator 内重新读取 profile 并 begin/spawn，随后在锁外等待完成；`loop` 仍维持原有完整启动语义。
- 新增无 sleep Worker 门闩：`once` 与 `orders` 各自验证 Worker 已 spawn、未 exit 时 settings POST 已成功写入 runtime 文件，Runner runtime 仍报告托管任务；放行 exit 后原 HTTP 响应仍为 200。
- 覆盖 begin/spawn 失败后准入可重试、completion 失败不影响后续 coordinator settings 操作，以及 pending one-shot 可由 `stop` 停止。

### 已修改文件

- `work/system/process-manager.mjs`
- `work/system-process-manager.test.mjs`
- `work/system/server.mjs`
- `work/system-server.test.mjs`
- `acceptance.md`
- `progress.md`
- `notes.md`

### 已运行命令

- 红：`node --test --test-name-pattern "releases the profile settings coordinator after spawning" work/system-server.test.mjs`：once/orders 在 Worker 未退出时均超时，复现 coordinator 被 `runOnce` completion 占用。
- 绿：`node --test work/system-process-manager.test.mjs work/system-server.test.mjs work/system-profile-operation-coordinator.test.mjs work/system-runtime-settings-store.test.mjs`：56 通过、0 失败。
- `npm run check`：退出码 0。
- `npm test`：440 通过、0 失败。

### 当前结论

Review 3 的 once/orders 锁粒度问题已修复；未改写历史提交，未执行便携包、浏览器烟测或真实账号。

### 下一步

等待独立复审。

## 2026-07-20：Task 4 第二轮复审修复

### 当前 Task

修复 Task 4 Review 2 的反向 settings/start 交错；不进入 Task 5。

### 已完成

- 新增 `profile-operation-coordinator.mjs`，以 profile ID 为键将 settings 更新事务与 Worker 启动事务串行；不同账号仍可并行，失败操作不会阻断后续请求。
- `start`、`once`、`orders` 与 bulk start 在协调事务内重新加载可执行 profile，再写 runtime settings 并创建 Worker；外层预检捕获的旧快照不再直接交给 Runner。
- 反向门闩回归：`/start` 先捕获旧 reserve=100 并暂停，合法 settings POST 完成 reserve=20 后放行；最终 runtime 文件及 Worker 在 `workerFactory` 中读取的配置均为 20。保留既有正向门闩，并改为观察 coordinator 入队以适应启动事务持锁的新语义。

### 已修改文件

- `work/system/profile-operation-coordinator.mjs`
- `work/system-profile-operation-coordinator.test.mjs`
- `work/system/server.mjs`
- `work/system-server.test.mjs`
- `package.json`
- `acceptance.md`
- `progress.md`
- `notes.md`

### 已运行命令

- 红：`node --test --test-name-pattern "reloads settings updated after its old profile snapshot" work/system-server.test.mjs`：Worker 读取旧值 100，期望 20；新增 coordinator 单测在模块缺失时 `ERR_MODULE_NOT_FOUND`。
- 绿：`node --test work/system-profile-operation-coordinator.test.mjs work/system-runtime-settings-store.test.mjs work/system-server.test.mjs work/system-process-manager.test.mjs`：51 通过、0 失败。
- `npm run check`：退出码 0。
- `npm test`：435 通过、0 失败。

### 当前结论

Review 2 指出的反向交错已被账号级线性化与双向门闩回归覆盖；未改写既有提交，未启动便携包或真实账号。

### 下一步

等待独立复审。

## 2026-07-20：Task 4 复审修复

### 当前 Task

修复 Task 4 Review 1 的存量类型归一化、runtime settings 跨模块竞态与三个低风险边界项；不进入 Task 5。

### 已完成

- 账号文件与 dryrun runtime settings 只接受 `typeof value === "number"` 的非负安全整数；字段缺失、字符串 `"20"`、小数、负数、超安全整数均回退 100，`Number.MAX_SAFE_INTEGER` 合法。
- 新增共享 `runtime-settings-store.mjs`：按账号串行、唯一临时文件、失败后队列继续可用。`createSystemServer` 与其默认 Runner 注入同一个实例；Runner 写入启动快照后会 drain 已入队的 settings 保存，再 spawn Worker。
- 新增门闩 Server 回归：启动旧快照写入持有时，合法设置 POST 已入队；释放后最终 settings 文件及 Worker 环境路径读取新值，旧快照不会覆盖。
- 页面输入先 `trim()`，空白不再转换成 0；保留 `Number.MAX_SAFE_INTEGER` 覆盖；新的 runtime settings 模块进入 `npm run check`。

### 已修改文件

- `work/system/profile-store.mjs`
- `work/inspect-garden-dryrun.mjs`
- `work/system/runtime-settings-store.mjs`
- `work/system/process-manager.mjs`
- `work/system/server.mjs`
- `work/system-profile-store.test.mjs`
- `work/inspect-garden-cycle.test.mjs`
- `work/system-runtime-settings-store.test.mjs`
- `work/system-server.test.mjs`
- `work/system-public-app.test.mjs`
- `work/system/public/app.js`
- `package.json`
- `acceptance.md`
- `progress.md`
- `notes.md`

### 已运行命令

- I1 红：`node --test work/system-profile-store.test.mjs work/inspect-garden-cycle.test.mjs`：字符串/非法存量值未回退，dryrun 标准化导出缺失。
- I2 红：`node --test work/system-runtime-settings-store.test.mjs`：`ERR_MODULE_NOT_FOUND`，尚无共享 writer。
- 绿：`node --test work/system-runtime-settings-store.test.mjs work/system-server.test.mjs work/system-profile-store.test.mjs work/pearl-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs work/system-ui-copy.test.mjs work/system-process-manager.test.mjs`：224 通过、0 失败。
- `npm run check`：退出码 0。
- `npm test`：433 通过、0 失败。

### 当前结论

Review 1 的 I1、I2 与 Minor 已在 Task 4 范围内修复；未改写前一提交，未启动便携包或真实账号。

### 下一步

完成最终全量验证与独立复审。

## 2026-07-20：Task 4 珍珠雇佣卡保留量配置

### 当前 Task

Task 4 已完成；不进入 Task 5 的便携包、本机控制台烟测或真实账号验收。

### 已完成

- 账号设置新增 `pearlHireItemReserveCount`，标准默认值统一为 `100`；缺失、非法、负数或非安全整数的既有文件值回退 `100`，更新 API 对显式非法输入返回 `400 INVALID_PROFILE_SETTINGS`，`0` 保持合法。
- Runner 复用账号设置标准化结果写入 `runtime/settings/<profileId>.json`；Worker 环境继续使用既有 `PROFILE_SETTINGS_PATH`。
- 珍珠纯决策默认保留 `100`，执行层、日志、状态 JSON/HTML/Markdown 与队列规则均从当前账号设置读取，不再使用硬编码保留量。
- 原有 3 个纯决策与 3 个周期雇佣测试均显式配置 `6`，保持原来的 6 张策略断言；新增默认 100、0/6/20/100、非法值、旧文件兼容、运行时设置文件和页面输入回归。
- 控制台“珍珠采集”卡片新增按账号保存的数字输入，客户端拒绝负数、非整数和非安全整数，并通过既有 Task 2 会话令牌请求封装保存。

### 已修改文件

- `work/system/profile-store.mjs`
- `work/system/profile-store.test.mjs`
- `work/system/process-manager.mjs`
- `work/system-process-manager.test.mjs`
- `work/system-server.test.mjs`
- `work/pearl-state.mjs`
- `work/pearl-state.test.mjs`
- `work/inspect-garden-dryrun.mjs`
- `work/inspect-garden-cycle.test.mjs`
- `work/system/public/app.js`
- `work/system/public/styles.css`
- `work/system-public-app.test.mjs`
- `work/system-ui-copy.test.mjs`
- `acceptance.md`
- `progress.md`
- `notes.md`

### 已运行命令

- `node --test work/system-profile-store.test.mjs work/pearl-state.test.mjs work/system-public-app.test.mjs work/system-ui-copy.test.mjs`（红）：新增默认值、严格校验、纯决策参数和 UI 契约均按预期失败；旧隐式 6 张用例已改为显式传入 6。
- `node --test work/system-profile-store.test.mjs work/pearl-state.test.mjs work/inspect-garden-cycle.test.mjs work/system-public-app.test.mjs work/system-ui-copy.test.mjs work/system-process-manager.test.mjs`（绿）：207 通过、0 失败。
- `npm run check`：退出码 0。
- `node --test work/system-server.test.mjs`：13 通过、0 失败；settings API 读取默认 100、保存自定义 20 并在后续设置更新中保留该字段。
- `npm test`：429 通过、0 失败。

### 当前结论

Task 4 的 A10-A12 已由离线回归验证；本任务没有改动冻结 `spec.md`，没有启动控制台、便携包或真实账号。

### 下一步

由主任务执行 Task 5 集成、便携包和已授权账号验收。

## 2026-07-20：Task 3 审查证据补强

### 当前 Task

补齐 Task 3 Review 1 指出的可控并发与原子覆盖失败证据；不进入 Task 4 或 Task 5。

### 已完成

- Server runtime settings 写入支持仅限工厂注入的 `runtimeSettingsFs` 与入队观察钩子，用于离线测试精确控制文件写入，而默认运行仍使用原生 `fs`。
- 受控 Server 集成回归先让首个 settings 临时文件写入并阻塞，确认第二个携带 Task 2 固定本地令牌的请求已入队后才释放；两次请求均返回 200，最终 JSON 与最后提交的账号 settings 一致。
- 新增固定 `.tmp` 的独立受控复现：第二次覆盖写入占用同一临时文件时，第二次 rename 稳定得到 `ENOENT`，不再依赖 Promise 调度偶然重叠。
- Profile Store 故障回归改为先提交完整初始 JSON，再 arm 一次 rename 失败；确认拒绝后旧文件内容不变且无临时文件残留，后续 validation 写入可恢复。

### 已修改文件

- `work/system/server.mjs`
- `work/system-server.test.mjs`
- `work/system-profile-store.test.mjs`
- `acceptance.md`
- `progress.md`
- `notes.md`
- `.superpowers/sdd/task-3-report.md`（scratch，不提交）

### 已运行命令

- `node --test --test-name-pattern "profile store write queue recovers" work/system-profile-store.test.mjs`（红）：0 通过、1 失败；缺少 armable rename 故障注入。
- 受控固定 `.tmp` 复现：首写与第二写均由门控推进，第二次 rename 明确拒绝 `ENOENT`；该预期失败由回归断言捕获。
- `node --test work/system-profile-store.test.mjs work/system-server.test.mjs`（绿）：21 通过、0 失败。
- `npm run check`：退出码 0。
- `npm test`：421 项中 415 通过、6 失败；失败集合仍严格为 Task 4 珍珠保留量用例（127、148、149、253、254、256）。

### 当前结论

Task 3 的 A8、A9 现在均由可控而非时序偶然的离线证据支撑；未修改冻结 `spec.md`、珍珠、真实账号或便携包范围。

### 下一步

等待 Task 3 审查复核；通过后才可执行 Task 4。

## 2026-07-20：Task 3 账号级持久化串行化

### 当前 Task

Task 3 已完成；不进入 Task 4 或 Task 5。

### 已完成

- `profile-store.mjs` 以账号 ID 建立独立写队列，使 `importProfile`、设置更新、验证标记和凭据重置在同一账号内串行执行完整的读取—合并—校验—原子写。
- 账号文件原子写改用可注入文件系统和包含进程 ID、时间戳、随机片段的临时文件；重命名失败会清理临时文件，且失败队列不会毒化下一次写入。
- `server.mjs` 为 `runtime/settings/<profileId>.json` 增加独立账号队列和唯一临时文件；同账号并发 settings 请求均使用 Task 2 的本地会话令牌并可成功完成。
- 新增离线回归：同账号 settings + validation 字段保留、一次 rename 故障后的恢复、不同账号不互相阻塞，以及服务端并发 settings 文件可解析且与最终账号摘要一致。

### 已修改文件

- `work/system/profile-store.mjs`
- `work/system-profile-store.test.mjs`
- `work/system/server.mjs`
- `work/system-server.test.mjs`
- `acceptance.md`
- `progress.md`
- `notes.md`

### 已运行命令

- `node --test work/system-profile-store.test.mjs`（红）：5 通过、2 失败、1 取消；同账号并发固定 `.tmp` 发生 `ENOENT`，注入 fs 尚未生效，跨账号阻塞测试无法启动。
- `node --test work/system-server.test.mjs`（红）：11 通过、1 失败；两个同账号完整 settings 请求中第二个返回 500。
- `node --test work/system-profile-store.test.mjs work/system-server.test.mjs`（绿）：20 通过、0 失败。
- `npm run check`：退出码 0。
- `npm test`：420 项中 414 通过、6 失败；失败集合仍严格为 Task 4 珍珠保留量用例（127、148、149、253、254、256）。

### 当前结论

Task 3 的 A8、A9 已由离线回归验证。写队列只按账号键串行化，写失败后下一次同账号操作会从已处理的链继续；未修改珍珠、真实账号、便携包或其他 Task 范围。

### 下一步

执行 Task 4：珍珠雇佣卡保留量配置。

## 2026-07-20：Task 2 审查修复 - 禁止 GET 触发旧凭据迁移

### 当前 Task

修复独立安全审查发现的无令牌 GET 状态变更路径；不进入 Task 3 至 Task 5。

### 已完成

- `GET /api/profiles` 在账号列表为空且旧凭据完整时只返回账号列表与迁移状态，不再调用 `legacyMigrator.migrate()`。
- 旧凭据实际迁移仍仅由既有受请求守卫保护的 `POST /api/migration/legacy-credentials` 执行。
- 新增接近真实的调用计数服务器回归：GET 不调用迁移；无令牌与跨站 POST 被拒绝；带合法 JSON 和令牌的 POST 才调用迁移。
- 更新真实 `game-secrets.json` 流程回归，证明 GET 前账号目录保持为空，合法 POST 后才可验证迁移账号。

### 已修改文件

- `work/system/server.mjs`
- `work/system-server.test.mjs`
- `acceptance.md`
- `progress.md`
- `notes.md`
- `.superpowers/sdd/task-2-report.md`

### 已运行命令

- `node --test work/system-server.test.mjs`（红）：11 项中 9 通过、2 失败；GET 返回 `attempted: true/migrated: true` 并已迁移账号。
- `node --test work/system-server.test.mjs`（绿）：11 通过、0 失败。
- `node --test work/system-local-request-guard.test.mjs work/system-server.test.mjs work/system-status-store.test.mjs work/system-public-app.test.mjs`：40 通过、0 失败。
- `npm run check`：退出码 0。
- `npm test`：416 项中 410 通过、6 失败；失败仍仅为 Task 4 的既有珍珠保留量断言。

### 当前结论

所有状态变更路径均保持在受保护 POST 路由内；本审查发现的 GET 自动迁移路径已移除。

### 下一步

等待复审；通过后执行 Task 3。

## 2026-07-20：Task 2 本地请求防护与路径安全

### 当前 Task

Task 2 已完成；不进入 Task 3 至 Task 5。

### 已完成

- 新增每进程本地会话令牌守卫：所有 API 请求限制为当前端口的 `127.0.0.1` 或 `localhost`，写请求额外校验 Origin、Fetch Metadata、JSON 类型、令牌恒定时间比较和 256 KiB 请求体上限。
- 新增只读 `/api/session` bootstrap 接口；页面写请求自动带 `x-xjskp-session-token`，令牌失效时最多刷新并重试一次。
- 账号 ID、日志名采用正向语法校验；状态、日志、静态资源和 artifact 最终路径均以 `path.resolve` 与 `path.relative` 确认仍在配置根目录内。
- 新增跨站停止、编码账号路径、日志穿越、守卫边界和页面令牌封装回归；现有本机合法读写用例保持通过。

### 已修改文件

- `work/system/local-request-guard.mjs`
- `work/system-local-request-guard.test.mjs`
- `work/system/server.mjs`
- `work/system/status-store.mjs`
- `work/system-server.test.mjs`
- `work/system-status-store.test.mjs`
- `work/system/public/app.js`
- `work/system-public-app.test.mjs`
- `acceptance.md`
- `progress.md`
- `notes.md`

### 已运行命令

- `node --test work/system-local-request-guard.test.mjs`（红）：模块缺失，`ERR_MODULE_NOT_FOUND`。
- `node --test work/system-local-request-guard.test.mjs`（绿）：5 通过、0 失败；追加 Fetch Metadata RED/GREEN 后为 6 通过、0 失败。
- `node --test work/system-server.test.mjs work/system-status-store.test.mjs`（红）：3 失败；跨站停止返回 200、编码账号路径返回 200、日志路径解析到目录外。
- `node --test work/system-public-app.test.mjs`（红）：18 通过、1 失败；缺少会话令牌 bootstrap 与一次重试封装。
- `node --test work/system-local-request-guard.test.mjs work/system-server.test.mjs work/system-status-store.test.mjs work/system-public-app.test.mjs`（绿）：39 通过、0 失败。
- `npm run check`：退出码 0。
- `npm test`：415 项中 409 通过、6 失败；失败仍仅为 Task 4 的既有珍珠保留量断言。

### 当前结论

Task 2 的 A4-A7 已由离线回归验证。未启动本地控制台、未执行真实账号或便携包烟测，这些仍属 Task 5。

### 下一步

等待独立复审；通过后执行 Task 3。

## 2026-07-20：Task 1 第二轮独立审查修复

### 当前 Task

修复首次运行锁登记失败且清理失败时，Runner 运行快照未显示内存托管句柄的缺口。

### 已完成

- `runtime()` 合并仅内存托管的“登记失败待清理”句柄，使 `active`、`activeByProfile`、`activeTask` 和 `runningCount` 统一反映实际受管实例。
- 该状态显式使用 `registrationStatus: startup-persistence-failed-pending-cleanup` 与 `lockStatus: not-persisted`，并只暴露结构化的登记/清理错误代码和消息，不伪装为持久化运行锁。
- Worker 回归验证运行快照可见性、单账号停止和停止后快照清理；process 回退回归验证快照可见性和批量停止。
- 未扩展 HTTP 响应；组合错误诊断仍保留在 Runner 返回的结构化错误字段，HTTP 层留给 Task 2 规格范围。

### 已修改文件

- `work/system/process-manager.mjs`
- `work/system-process-manager.test.mjs`
- `docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/notes.md`

### 已运行命令

- `node --test work/system-process-manager.test.mjs`（红）：34 项中 32 通过、2 失败；Worker 和 process 清理失败后的 `runtime().runningCount` 均错误为 0。
- `node --test work/system-start-admission.test.mjs work/system-process-manager.test.mjs`（绿）：37 通过、0 失败。
- `npm run check`：退出码 0。
- `npm test`：405 项中 399 通过、6 失败；失败仍仅为 Task 4 的珍珠规则断言。

### 当前结论

Task 1 的清理失败路径现在既继续阻止重复启动，也在控制台/API 使用的 Runner 运行快照中一致可见并可停止；冻结 Task 1 不包含 HTTP 错误体字段扩展。

### 下一步

等待独立复审；通过后执行 Task 2。

## 2026-07-20：Task 1 独立审查修复

### 当前 Task

修复 Task 1 审查发现的运行锁登记失败失管风险和 `runOnce` 覆盖缺口。

### 已完成

- 当首次运行锁登记失败且停止 Worker/进程也失败时，保留 `activeRuns` 中的执行句柄，阻止同账号和全局容量重新准入。
- 清理失败错误保留原登记错误的 `code`、`cause` 和 `persistenceError`，并附加 `cleanupError`、账号与运行模式，供调用方诊断。
- 成功停止后等待执行句柄退出清理，再移除托管状态；已有成功清理路径仍可重试启动。
- 使用可控 Fake Worker 增加 `runOnce` 的同账号并发、全局上限和失败后重试回归。
- `npm run check` 已显式检查 `work/system/start-admission.mjs`。

### 已修改文件

- `work/system/process-manager.mjs`
- `work/system-process-manager.test.mjs`
- `package.json`
- `docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/notes.md`

### 已运行命令

- `node --test work/system-process-manager.test.mjs`（红）：34 项中 32 通过、2 失败；Worker 与 process 清理失败路径只返回原 `EIO`，未保留清理错误证据。
- `node --test work/system-start-admission.test.mjs work/system-process-manager.test.mjs`（绿）：37 通过、0 失败。
- `npm run check`：退出码 0，包含 `work/system/start-admission.mjs`。
- `npm test`：405 项中 399 通过、6 失败；失败仍仅为 Task 4 的珍珠规则断言。

### 当前结论

审查指出的失管执行句柄与 `runOnce` 覆盖缺口均已由离线回归覆盖；Task 1 仍不处理 Task 4 的 6 个珍珠失败。

### 下一步

等待独立复审；通过后执行 Task 2。

## 2026-07-20：Task 1 启动准入与并发上限

### 当前 Task

Task 1 已完成，等待执行 Task 2。

### 已完成

- 新增 `start-admission.mjs`，将启动中预占与运行中账号合并计入同一账号去重和全局并发上限。
- `startLoop` 与 `runOnce` 均在停止遗留任务、创建执行句柄和启动确认期间持有预占，并在成功或异常时释放。
- 运行锁首次写入失败时，Runner 会移除内存运行记录、停止已创建的执行句柄并等待日志写入结束后重新抛出原错误。
- 新增独立准入模块和 Runner 并发/登记失败回归测试。

### 已修改文件

- `work/system/start-admission.mjs`
- `work/system-start-admission.test.mjs`
- `work/system/process-manager.mjs`
- `work/system-process-manager.test.mjs`
- `docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/notes.md`

### 已运行命令

- `node --test work/system-start-admission.test.mjs`（红）：失败，`ERR_MODULE_NOT_FOUND`，缺少 `start-admission.mjs`。
- `node --test work/system-start-admission.test.mjs`（绿）：3 通过、0 失败。
- `node --test work/system-process-manager.test.mjs`（红）：26 通过、3 失败；两个并发场景均创建了 2 个 Worker，运行锁写入失败没有拒绝启动。
- `node --test work/system-start-admission.test.mjs work/system-process-manager.test.mjs`（绿）：32 通过、0 失败。
- `npm run check`：退出码 0。
- `npm test`：400 项中 394 通过、6 失败；六项均为既有珍珠保留量断言，属于 Task 4，Task 1 未修改该领域。

### 当前结论

Task 1 的 A1、A2、A3 已由离线回归测试验证。全量测试保留的 6 个珍珠失败不属于本 Task，不能作为 Task 1 回归处理。

### 下一步

执行 Task 2：本地请求防护与路径安全。

## 2026-07-20：规格冻结

### 当前 Task

编写详细 TDD 实施计划。

### 已完成

- 用户明确回复“冻结规格”。
- 五个规格文件状态统一更新为 `Frozen`。
- 冻结基准保持珍珠雇佣卡默认保留量 `100`。

### 已修改文件

- 本需求目录五个规格文件。

### 已运行命令

- 规格状态、默认值和未决内容一致性检查。

### 当前结论

需求基准已冻结，允许编写实施计划；尚未修改业务代码。

### 下一步

生成逐 Task、逐测试的实施计划，完成自审后选择执行方式。

## 2026-07-20：实施计划完成

### 当前 Task

等待选择实施计划的执行方式。

### 已完成

- 创建 `docs/superpowers/plans/2026-07-20-runtime-safety-phase1.md`。
- 将冻结的五个高层 Task 拆成逐步 TDD 操作、精确接口、测试命令和提交边界。
- 完成计划自审：规格目标均有对应 Task；未发现未决内容；代码围栏成对；接口命名一致；没有本地绝对路径。

### 已修改文件

- `docs/superpowers/plans/2026-07-20-runtime-safety-phase1.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`

### 已运行命令

- 计划未决内容扫描：通过。
- Markdown 代码围栏配对检查：86 个，数量为偶数。
- 冻结规格目标覆盖检查：通过。
- 五个规格文件状态检查：全部为 `Frozen`。

### 当前结论

详细实施计划已完成，业务代码仍未修改，验收项仍保持未执行状态。

### 下一步

由用户选择逐 Task 的执行方式，然后从 Task 1 的失败测试开始。

## 2026-07-20：需求澄清与设计批准

### 当前 Task

规格设计与书面审核准备。

### 已完成

- 对当前实现与 `370.0.22` 客户端事实进行只读对照。
- 离线复现同账号并发启动、并发上限、跨站停止、路径穿越、账号写入丢失和跨次日志保留问题。
- 用户批准第一阶段范围和小型职责边界方案。
- 用户确认控制台只在本机浏览器使用。
- 用户授权使用“言若”账号完成离线门槛后的全部现有测试操作。
- 用户确认珍珠雇佣卡保留量按账号配置，默认值为 `100`。
- 完成总体架构、组件数据流、错误处理和验收设计的逐段确认。
- 完成书面规格自审：未发现未决内容、状态矛盾、范围遗漏或默认值冲突。

### 已修改文件

- `docs/specs/2026-07-20-runtime-safety-phase1/spec.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/tasks.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/acceptance.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/progress.md`
- `docs/specs/2026-07-20-runtime-safety-phase1/notes.md`

### 已运行命令

- 只读源码检索与局部文件读取。
- `node --test work/system-process-manager.test.mjs work/system-server.test.mjs work/system-status-store.test.mjs work/system-profile-store.test.mjs`：42 项通过。
- 多个临时目录内的最小离线复现脚本；临时目录已清理。

### 当前结论

书面规格处于 Draft，尚未修改业务代码，也未启动真实账号验证。需要用户审核本目录文档并明确冻结后，才能编写详细实施计划和执行 Task 1。

### 下一步

用户审核书面规格；批准后将文档状态改为 `Frozen`，再生成逐步 TDD 实施计划。

## 2026-07-20：终审三项修复

- 红态：新增 snapshot 缺失和非法 Host 可读取 artifact/static 回归失败。
- 绿态：三项定向 `node --test` 3/3 通过，`npm run check` 与 `git diff --check` 通过。
- 未启动真实账号或收益动作；Task 5 已完成状态未改动。
- 后续全量测试暴露启动旧快照与设置保存的锁等待死锁；恢复账号锁外只读预检、锁内最新设置重载后，`work/system-server.test.mjs` 20/20 通过。
- 最终复审复现 one-shot 测试的间歇竞态；测试门闩已从 Worker 创建时点改为运行任务锁写入完成时点，6 个并行 `system-server` 套件均退出 0。
