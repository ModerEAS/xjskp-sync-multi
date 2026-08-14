# 游戏代码版本与数据版本拆分进度

Status: Frozen

## 2026-08-12：需求分析与只读侦察

### 用户需求

- 当前游戏代码版本和数据版本均落后。
- 顶部版本对比必须区分代码版本与数据版本。
- “检查游戏官方版本”后增加“同步最新版游戏数据”按钮。
- 花朵、花艺等数据允许直接同步。
- 游戏代码逻辑版本必须结合官方源码单独分析。
- 用户明确认可：新版数据表可能依赖新版代码结构，因此不能无条件覆盖，兼容校验必须成为同步门槛。

### 已核对现状

- 当前顶部只显示“运行版 / 最新版”，未区分代码与数据。
- 当前本地游戏包 `Manifest.xml` 为 `391.0.25`。
- 最近缓存的官方版本为 `400.0.15`。
- 当前默认数据解析到 `work/g-data.2f3f6.text`。
- 最近同步证据显示 `2f3f6` 来自 `391.0.25` 包资源索引，最近一次兼容审计通过。
- 当前花名映射为 535 项。
- `client-analysis/latest.json` 指向 `380.0.25`，不能把本地包版本当作已完成源码分析版本。
- 现有完整同步脚本会同时更新官方包、资源索引和 `g-data`。
- 现有默认数据选择优先依赖本地包 `modules.json`，不支持代码包保持旧版而数据独立激活的可靠场景。

### 已完成

- 将任务判定为 Level 2 新功能。
- 建立 Draft 开发包。
- 冻结前方案采用代码/数据双状态模型。
- 将候选下载、兼容校验、原子激活、失败回滚列为强制门槛。
- 定义版本化数据包和活跃指针，解决多文件半更新与数据选择耦合。
- 定义运行任务阻断、全局互斥、API、UI、测试和真实只读验收边界。

### 修改文件

- `docs/specs/2026-08-12-game-code-data-version-split/spec.md`
- `docs/specs/2026-08-12-game-code-data-version-split/tasks.md`
- `docs/specs/2026-08-12-game-code-data-version-split/acceptance.md`
- `docs/specs/2026-08-12-game-code-data-version-split/progress.md`
- `docs/specs/2026-08-12-game-code-data-version-split/notes.md`

### 运行命令

- 只读检查需求目录是否存在。
- 定向检索现有代码/数据版本拆分相关实现。
- 未运行测试；本阶段未修改业务代码。

### 当前结论

需求已经形成可执行开发包，并于 2026-08-12 冻结。本次尚未进入业务代码实现。

## 2026-08-12：规格冻结

### 用户确认

- 用户明确回复“冻结规格”。
- `spec.md` 中原“冻结前待确认”的五项默认决策全部转为冻结基准。

### 本次变更

- 五份需求文档状态由 `Draft` 更新为 `Frozen`。
- 在规格、任务、验收、进度和记录中补充冻结状态与后续执行边界。
- 未修改业务代码，未进入 Task 1。

### 当前结论

- 可以在后续独立执行中进入 Task 1。
- 每次仍只允许执行一个 Task，并遵守先测试、后实现、再验收的流程。

## 下一步

1. 下一次独立执行从 Task 5“集成回归、绿色包与真实验收”开始。
2. Task 5 开始前必须重新确认真实账号、全部任务已停止及只读调用边界。
3. 未经用户明确进入 Task 5，不执行真实官方查询、真实数据同步或绿色包实机验收。

## 2026-08-12：Task 1 活跃数据版本模型与路径解析

### 执行边界

- 本次只实施 Task 1，未进入候选下载、兼容审计服务、系统 API 或顶部 UI。
- 使用三个子代理分别只读审计静态配置入口、花名/绿色包入口和原子状态风险；子代理未修改文件。
- 在已有大量用户修改的工作区上做定向追加，没有覆盖或回退无关修改。

### TDD 证据

- RED：首次定向测试因 `game-data-version.mjs` 尚不存在而失败；同时证明旧路径仍优先选择代码包数据、花名仍读取旧映射。
- GREEN：新增数据包解析、严格原子指针、首次基线登记和路径接入后，定向测试 25/25 通过。
- 全量：`npm.cmd run check` 通过；`node --test --test-reporter=dot work/*.test.mjs` 通过，运行时共报告 1303 个通过测试、0 个失败。

### 已完成

- 新增 `runtime/game-data/versions/<token>/` 版本包与 `runtime/status/game-data-active.json` 活跃指针模型。
- 活跃包必须同时具备静态配置、花名映射、清单和兼容报告，并验证 schema、token、兼容状态、文件大小及 SHA-256。
- 指针和版本目录只接受受控 token；通过 realpath 约束阻止符号链接或 junction 越界。
- 原子指针写入严格等待并抛出终态错误；重命名失败时旧指针字节不变且临时文件被清理。
- 默认静态配置优先读取已验证活跃包；无指针或指针无效时保持原有 `modules.json -> 本地最高 token -> 内置基线` 回退顺序。
- 花名映射与静态配置按同一活跃包解析；存在合法活跃包时不再合并旧 `work/`、`outputs/` 映射。
- 首次旧安装基线登记为显式操作，不在 GET、模块导入或默认路径读取中隐式写盘；源文件也必须位于应用根目录内。
- 绿色包白名单包含新解析模块，并在覆盖打包时同时保留 `runtime/status` 与 `runtime/game-data`。
- 当前真实工作区未创建活跃指针，仍按旧安装规则解析，避免 Task 1 擅自改变现有运行数据。

### 当前结论

Task 1 已完成并通过定向及全量回归。Task 2 至 Task 5 尚未实施；特别是“同步最新版游戏数据”按钮和实际同步流程目前仍不存在。

## 2026-08-12：Task 2 候选发现、兼容校验与原子激活

### 执行边界

- 本次只实现无 API、无账号协调的候选核心服务，未进入系统路由、状态持久化或前端按钮。
- 三个子代理分别只读审计候选发现副作用、生产加载器/语义契约和原子激活/回滚；子代理未修改文件。
- 未联网、未读取真实账号凭据、未启动服务或 Worker、未执行任何游戏业务接口。

### TDD 证据

- RED：新花名纯函数、兼容审计和候选同步模块均不存在，三组测试按预期失败。
- GREEN：Task 2 与 Task 1 联合定向测试 54/54 通过。
- 真实本地 smoke audit：当前 `g-data.2f3f6.text` 通过 17 个生产加载器，派生花名 535 项。
- 全量：`npm.cmd run check` 通过；`npm.cmd test` 共 1338 项通过、0 项失败。

### 已完成

- 将现有完整同步流程中的静态资源下载能力抽成可注入函数，原 CLI 的默认路径和命令保持不变。
- 新候选发现入口要求显式候选目录，将官方包、解压文件、`modules.json`、资源配置和 `g-data` 全部隔离在单次作业目录。
- 候选 `g-data` 在写入前验证 HTTP 结果、非空、合法 JSON；记录字节数和 SHA-256。
- 花名生成已抽为无网络、无写盘副作用的 `buildFlowerNameMap()`；直接执行 CLI 时仍保持原输出行为。
- 兼容门禁覆盖 23 张必需表、文件/token/hash、表解码、依赖字段类型、ID、花朵/物品/花艺/花瓶引用、花名派生和全部生产加载器。
- 发现原同步审计遗漏 `c_lvl` 账号等级读取器；已抽成生产加载器并将审计清单从 16 项补齐为 17 项。
- 只新增合法花朵、物品和花艺可判定 `compatible`；缺表、类型变化、引用断裂、加载器失败判定 `incompatible`。
- 编码方式变化、旧行删除和组团订单代码硬耦合值变化进入 `manual-review`，不提供强制启用。
- `manual-review`、`incompatible` 和下载失败候选保留脱敏报告，但不进入正式版本目录、不切换指针。
- 兼容候选先在 `.stage-*` 写完并校验配置、花名、兼容报告和清单，再原子提交版本目录，最后切换指针。
- 同 token 不同内容明确阻断；同 token 同内容可复核而不重复改写活跃版本。
- 下载、审计、stage 写入、指针阶段和切换后复核失败均保持或恢复上一活跃指针；残留 stage 不会被路径解析器承认为版本。
- 版本包校验补充兼容报告 schema/hash，并校验 `runtime` 写入路径的真实路径仍位于应用根目录。
- 新模块已进入绿色包白名单和静态检查清单。

### 不变性证据

以下文件在 Task 2 前后 SHA-256 完全一致：

- `Manifest.xml`：`0fb22194afd6e71d0f90608651eb33e4cb5fc478077440aef1b780e840f046f5`
- `game.js`：`b0bdb6eeae3e2cda4e072de1de0805b51273ce1982bb447c3f905ca0b316e0c2`
- `modules.json`：`f04709cee46848cf1d49346f7eb1cc029e69f56aebab9f0c745f5da66d8c6e2e`
- `client-analysis/latest.json`：`249917fe4ec2224abad2a00c1e628209b445fd0f76231e35b9abfc701b7e05a2`

### 当前结论

Task 2 已完成。源码现在具备“只同步数据”的安全核心能力，但尚未接入 Profile Store、全局运行锁和 HTTP API，因此用户界面仍不能触发真实同步；这些属于 Task 3 和 Task 4。

## 2026-08-12：Task 3 系统协调与 API

### 执行边界

- 本次只实施系统协调、状态持久化和 HTTP API，未修改顶部版本 UI 或新增前端按钮。
- 三个子代理分别只读审计字段受限凭据、运行态竞态与 API/状态契约；子代理未修改文件。
- 未联网、未读取真实账号凭据、未启动服务或 Worker、未执行游戏业务接口，也未进行真实官方数据同步。

### TDD 证据

- RED：系统级维护协调器、数据同步服务、持久同步屏障和代码分析状态投影均不存在，对应新测试按预期失败。
- GREEN：Task 3 定向联合回归 150/150 通过；覆盖 GET 兼容契约、字段受限凭据、阶段状态、错误脱敏、运行门禁、并发互斥、重启恢复、API 和绿色包闭包。
- 静态检查：`npm run check` 通过。
- 全量：`npm test` 共 1356 项通过、0 项失败。

### 已完成

- `GET /api/system/game-version` 保留原顶层字段和调度状态，同时新增独立 `code`、`data` 投影；GET 只读本地清单、缓存、活跃数据与状态文件。
- `code` 从 `client-analysis/latest.json` 读取可信分析版本；本地包版本不再被误认为已完成源码分析。
- 新增 `POST /api/system/game-data/sync`，请求只接受 `profileId`，包 URL、资源 origin、路径和兼容结论均由服务端控制。
- 官方查询与数据同步统一只解密 `CTOKEN`、`PC_USER_ID`、`PC_TOKEN` 三个字段；旧查询 CLI 也不再调用完整五字段 `loadProfileEnv()`。
- 数据同步服务只在内存中持有官方包 URL，并将固定 HTTPS CDN 白名单传给 Task 2 核心；状态文件不保存 URL、Token、请求头或上游正文。
- 新增系统级 fail-fast 协调器，使手动/定时版本检查、数据同步和账号启动转换原子互斥；失败后锁在 `finally` 中释放。
- Runner 最终启动 admission 覆盖 loop、once、orders 和 recovery；同步门禁错误对恢复流程按可重试处理，不会把期望运行状态永久改为 blocked。
- 同步开始后创建 `runtime/status/game-data-sync.lock` 持久屏障；独立 PowerShell 启动器和 Node 主入口均在读取凭据或启动业务前复核，服务启动时只清理确认失活的旧锁。
- 同步前和激活前均读取 fresh Runner 状态；运行任务、旧进程、desired running/unresolved 和 scheduled/starting/running recovery 都会返回 `GAME_DATA_SYNC_RUNTIME_ACTIVE`。
- Task 2 核心增加严格 await 的阶段通知与激活前复核 hook，状态可持久化为 downloading、validating、activating、latest、blocked 或 failed。
- `runtime/status/game-data-status.json` 使用严格原子写；服务重启把遗留瞬态阶段恢复为脱敏的 `GAME_DATA_SYNC_INTERRUPTED`，GET 本身不修复或写盘。
- 失败 API 响应包含真实当前 `activeDataVersion`、安全阶段、候选版本和受控相对报告路径；`manual-review` 与 `incompatible` 均为 422 且不激活。
- 托管 Worker 明确删除继承的 `STATIC_CONFIG_PATH`，避免静态配置与花名映射跨版本混源；独立诊断 CLI 的显式覆盖能力未删除。
- 新系统模块由 `work/system` 递归进入绿色包，闭包测试和覆盖保留测试通过。

### 不变性证据

Task 3 完成后以下 SHA-256 与 Task 2 基线完全一致：

- `Manifest.xml`：`0fb22194afd6e71d0f90608651eb33e4cb5fc478077440aef1b780e840f046f5`
- `game.js`：`b0bdb6eeae3e2cda4e072de1de0805b51273ce1982bb447c3f905ca0b316e0c2`
- `modules.json`：`f04709cee46848cf1d49346f7eb1cc029e69f56aebab9f0c745f5da66d8c6e2e`
- `client-analysis/latest.json`：`249917fe4ec2224abad2a00c1e628209b445fd0f76231e35b9abfc701b7e05a2`

真实工作区仍无 `runtime/status/game-data-active.json` 和 `runtime/status/game-data-status.json`，本次没有通过测试或初始化改变当前数据选择。

### 当前结论

Task 3 已完成。后端已经具备安全数据同步 API、可恢复状态和系统级互斥；控制台尚未显示双版本状态，也没有同步按钮，这些仅属于下一次 Task 4。

## 2026-08-12：Task 4 顶部版本拆分与同步按钮

### 执行边界

- 本次只实施控制台 UI、独立视图模型和受控本地页面验收，未进入 Task 5。
- 三个子代理分别只读审计 DOM/响应式布局、前端状态/API 契约和测试夹具；子代理未修改文件。
- 未读取真实账号凭据、未访问官方服务、未启动自动化 Worker、未执行真实游戏数据同步或业务写接口。

### TDD 与回归证据

- RED：独立 `game-version-view.js`、双版本 DOM、同步按钮和同步中 GET 阶段恢复均不存在；新增测试按预期失败。
- GREEN：Task 4 定向联合测试 88/88 通过，覆盖双胶囊、按钮顺序、最小三字段凭据门禁、全局运行态门禁、阶段恢复、成功/失败文案、精确 DOM patch 和同步状态 GET。
- 受控可见夹具测试 1/1 通过；夹具仅监听 `127.0.0.1`，使用临时 runtime、虚拟账号、零 Worker、零外部游戏调用。
- 静态检查：`npm run check` 通过。
- 全量：`npm test` 共 1366 项通过、0 项失败。

### 已完成

- 顶部旧单版本胶囊拆为代码和数据两个独立胶囊，代码状态和数据状态分别维护 `data-state`、标题和字段。
- 代码胶囊展示本地代码、最近官方代码和源码分析状态；数据同步不会把代码状态改为已适配。
- 数据胶囊展示当前活跃 token、来源代码版本、候选/兼容/同步阶段、最近成功、失败后仍使用版本和报告路径。
- “同步最新版游戏数据”按钮紧跟“检查游戏官方版本”，按官方查询所需三个字段判断凭据，不要求无关的 BABI_TOKEN/OPEN_ID。
- 前端镜像后端运行门禁：运行任务、旧进程、desired/recovery 和当前账号操作过渡态均禁用同步；后端仍是最终权威。
- 同步期间本地轮询 GET 状态，显示下载、校验和激活阶段；页面刷新从服务端状态恢复，不使用 localStorage 猜测。
- 版本检查成功后重新读取组合状态，避免丢失 `code`/`data`；同步使用 generation 阻止旧 refresh/poll 覆盖最终结果。
- 成功反馈包含原版本、新版本、来源代码、加载器数量和代码仍需单独分析；失败/复核/不兼容反馈明确旧数据继续生效。
- 运行中的同步状态只有在协调器确实持有同步操作时按瞬态公开；无持有者的遗留瞬态仍投影为 interrupted，保持重启恢复语义。

### 浏览器验收

- 桌面 1280×720：两个胶囊与两个按钮清晰可见，页面 `scrollWidth=clientWidth=1265`。
- 窄屏 390×844：页面实际内容宽度 375，`scrollWidth=clientWidth=body.scrollWidth=375`；两个胶囊宽 372，两个操作按钮各宽 168 且均在视口横向边界内。
- 受控同步中显示“校验中”“正在兼容校验，当前数据 2f3f6 继续生效”，检查和同步按钮同时禁用。
- 受控成功后数据由 `2f3f6` 更新为 `abc12`、来源 `400.0.15`、17 个加载器兼容；代码胶囊仍为 `391.0.25 / 400.0.15 · 待分析`。
- 浏览器控制台 error/warn 为 0；页面刷新后成功结果保持。

### 不变性证据

Task 4 完成后四个代码/分析文件 SHA-256 仍与 Task 2/3 基线完全一致：

- `Manifest.xml`：`0fb22194afd6e71d0f90608651eb33e4cb5fc478077440aef1b780e840f046f5`
- `game.js`：`b0bdb6eeae3e2cda4e072de1de0805b51273ce1982bb447c3f905ca0b316e0c2`
- `modules.json`：`f04709cee46848cf1d49346f7eb1cc029e69f56aebab9f0c745f5da66d8c6e2e`
- `client-analysis/latest.json`：`249917fe4ec2224abad2a00c1e628209b445fd0f76231e35b9abfc701b7e05a2`

### 当前结论

Task 4 已完成。控制台已具备代码/数据双版本和安全同步交互；本次没有用真实账号或官方网络验证完整下载、激活和新 Worker 读取，下一次只从 Task 5 开始。

## 2026-08-12：Task 5 集成回归、绿色包与真实验收

### 回归与打包

- 修复首次同步组合缺口：没有活跃指针时，服务显式解析 legacy `g-data`、花名与 Manifest 版本并登记基线；真实 service + core 离线组合测试通过。
- 绿色包仅增加 `client-analysis/latest.json` 受控单文件，并显式验证 `game-version-view.js` 与同步服务闭包；不递归携带分析备份目录。
- 修复 canonical 覆盖打包只读取旧包 runtime、遗漏当前 root 新账号的问题。测试证明旧包独有账号保留、当前新增账号合并、同名文件由较新 mtime 胜出。
- 正式包 `release/xjskp-sync-multi-next` 构建成功，账号文件 2 个；代码分析索引与新 UI/同步模块存在且哈希匹配。
- 最终 `npm.cmd run check` 退出码 0；兼容门禁修正后的全量 Node 测试通过、0 项失败。

### 真实只读验收

- 使用可见独立终端启动正式包，账号为 `2088412652822060`；启动前和同步后运行任务、legacy 进程与 recovery pending 均为 0。
- 官方代码 `401.0.1`，候选数据 `5e747`，4,311,120 字节，SHA-256 `d315e52de12e70fa8ff4349f41808fe372d99c193e2c0a8067db6558cd638548`。
- 17/17 加载器通过。首次报告因 `critical-id-removed:c_item:12040065` 判定 `incompatible`，系统安全保持 `2f3f6`；随后对新旧静态表与两版 `game.js` 进行交叉审计，证明它是套装 `10065` 从 unit 20 到 unit 21 + 22 的闭合结构迁移，而非花朵/花艺引用破坏或代码硬编码删除。
- 按 TDD 修正通用门禁：普通删除不再因“所属表存在依赖字段”就被误判为代码关键 ID；新增服装引用闭包、显式 `codeCriticalIds`、同 ID 依赖字段差异和闭合服装拆分校验。真实候选离线复核为 `compatible`，随后正式同步原子激活 `5e747`。
- 实际只读调用限定为官方元数据、官方包、包声明资源配置和静态配置；未执行任何游戏业务写操作。
- 页面刷新后仍显示数据 `5e747/latest/compatible`，代码独立保持 `391.0.25/pending-analysis`；两个账号均存在。
- 正式包内新 Worker 解析到同一 `runtime/game-data/versions/5e747` 目录的 `g-data.5e747.text` 与 `flower-names.json`，`sameDir=true`、花名 538 项。
- 可见控制台 PID、服务 PID、43722 监听和同步锁已清理；首次阻断报告、最终兼容报告、`2f3f6` 基线和已验证 `5e747` 版本均保留为验收证据。

### 不变性证据

- `Manifest.xml`：`0fb22194afd6e71d0f90608651eb33e4cb5fc478077440aef1b780e840f046f5`
- `game.js`：`b0bdb6eeae3e2cda4e072de1de0805b51273ce1982bb447c3f905ca0b316e0c2`
- `modules.json`：`f04709cee46848cf1d49346f7eb1cc029e69f56aebab9f0c745f5da66d8c6e2e`
- `client-analysis/latest.json`：`249917fe4ec2224abad2a00c1e628209b445fd0f76231e35b9abfc701b7e05a2`

### 当前结论

Task 5 已完整验证失败保护、源码复核、通用门禁修正、正式绿色包、真实兼容激活、页面刷新恢复和新 Worker 同源读取。数据版本拆分功能完成；代码版本仍按冻结边界保持独立待分析。
