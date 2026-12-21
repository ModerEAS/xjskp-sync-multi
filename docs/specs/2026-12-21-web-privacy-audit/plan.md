# 网页与对话个人信息暴露审查方案（2026-12-21）

Status: Draft（只读审查；本次只补规则和本方案，未改业务代码）

## 1. 背景、范围与口径

- 背景：用户 2026-12-21 发现网页里有很多个人信息，要求「派个子代理找一下相关的提示词放进 agents.md 里」。
- 本任务：只读审计个人信息暴露面；把防护规则补进 `AGENTS.md`；把发现和后续修复建议落到本文件。
- 审查范围：项目控制台/网页、状态 HTML/Markdown/JSON、控制台 API 响应、操作日志与错误信息、登录/二维码页面、DSH Web 会话页面里的回复与工具回显，以及仓库已有的隐私规范。
- 只读约束：没有发 HTTP 或游戏请求；审查期间控制台 43722 由主线保持运行，本任务没有访问、重启、拉起或关闭它；没有改业务代码、没有建分支/worktree、没有 commit/push。
- 脱敏口径：本文只用字段名、占位符和计数。不写真实账号编号、昵称、本机用户名、含用户名的绝对路径。运行时文件一律写成 `runtime/status/<账号>/…`、`runtime/logs/<账号>/…` 这类占位。
- 方法：读当前源码（行号见下）+ 对 `runtime/`、`outputs/` 的现有产物做只读扫描。扫描脚本只打印字段名、是否为空、长度、计数，不打印原值；脚本放 `runtime/tmp/web-privacy-audit/`（未跟踪，不进 docs）。
- 计数是末次采样：审查期间自动化仍在写状态和日志，两次采样数字有变化，只能当量级证据。

## 2. 结论摘要

**规则此前只写了 docs，执行层没有脱敏。** 旧 §4.1 只规定「docs 不写私人信息」，并把含账号标识的原始记录放去 `runtime/`；旧 §11 只有 token/cookie/凭据和「把敏感信息写入日志」这类笼统说法，没有个人信息的定义，也没有把对话、工具回显、API 响应、状态页面纳入。

- 控制台 API 与状态产物把**完整账号标识、其他玩家 UID、本机绝对路径**原样写出、原样响应。
- DSH Web 把工具输出原样显示。此前任何人（包括 agent）用 `read` / `Get-Content` / `grep` 看 `runtime/` 里的状态或日志，原值就直接进了页面。
- 控制台默认监听所有网卡；允许局域网 IP 作为 Host；GET 请求不校验会话 token；任何能访问该端口的来源都能读走上面这些数据和登录二维码。

**最大的泄露点**：控制台 API + 状态产物的「原样出口」，再经 DSH Web 的工具回显放大。最集中的两个入口是 `GET /api/profiles/<账号>/status?full=1` 和 `GET /api/profiles/<账号>/logs`；页面产物里最直接的是 `garden-status.html` / `.md` 的「账号 …」一栏和「雇佣玩家」列。

## 3. 发现清单（按严重度）

严重度口径：P0 = 直接暴露可识别个人的完整值，或让泄露面在网络上可直接读取；P1 = 页面/日志产物里的成片暴露；P2 = 路径、字段或单点暴露。

### P0-1 控制台 API 原样返回完整账号标识、状态原文、日志和本机路径

- **账号对象带完整值**：`GET /api/profiles` 返回的 `profiles[].id`、`label`、`pcUserId` 都来自 `toProfileSummary`（`work/system/profile-store-protocol-state.mjs:287-306`）。导入档案时 `id` 默认就等于 `PC_USER_ID`，`label` 默认等于 `id`（`work/system/profile-store.mjs:54,69`），所以账号标识同时出现在卡片、接口路径和 artifact URL 里。
- **状态接口**：`GET /api/profiles/<账号>/status` 的 `summary` 带 `profileId`（`work/system/status-summary.mjs:30-31`）、`artifacts` 的 4 个绝对路径（`status-summary.mjs:106-113`）、`logs[]` 的文件路径（`work/system/status-store.mjs:110-130`）；`?full=1` 还会原样返回 `gardenStatus`、`orderStatus` 和最近 8 个日志文件清单（`work/system/server-api-profile-actions.mjs:260-326`，`sendJson` 在 312-325）。`readJsonFileSafe` 把 `path` 绝对路径放进返回对象（`work/system/status-store.mjs:7-31`）。
- **日志接口**：`GET /api/profiles/<账号>/logs` 无 `name` 时列出文件（带绝对 `path`），带 `name` 时原样返回整个日志（`work/system/server-api-profile-actions.mjs:332-346`；`readLogFile` 的 `path`/`content` 见 `work/system/status-store.mjs:170-183`）。
- **操作日志接口**：`GET /api/profiles/<账号>/action-log` 每条带 `raw`：原始日志块经 `JSON.stringify` 后截 1200 字符，不做脱敏（`work/system/action-log-describe.mjs:254-260`、`work/system/action-log-service.mjs:174-183`）。
- **设置等其它接口**：`GET /api/profiles/<账号>/settings` 和 validate 等响应也带 `profile` 摘要（`work/system/server-api-profile-actions.mjs:18-24,118-124`），因此同样带 `pcUserId`。

实测（末次只读采样，数值只写计数）：

- 两个账号的 `runtime/status/<账号>/garden-status.json` 里，与账号目录名相同的 16 位值分别出现 47 次、18 次，且是文件中全部 16 位数字；对应的 HTML 出现 3 次、2 次，Markdown 出现 2 次、2 次。
- 同一 JSON 里的盘符绝对路径（`configSourcePath`、`historyPath`、`bucketStatePath` 等）分别 39 处、20 处。
- `runtime/logs/` 下 105 个文件、约 1.53 亿字符；与账号目录名相同的值出现 77,990 次，盘符路径 45,659 处。

### P0-2 DSH Web 的回复和工具回显原样展示（用户最先看到的那个表面）

- DSH Web 的会话页面会显示 assistant 的文字回复和工具调用的输出。本轮会话的上下文本身也带当前工作目录（本机用户目录下的工程路径）。这是平台行为，非本项目代码；本次没有另开截图或复制页面内容，以免再往会话里带原值。
- 只要 agent 在会话里 `read` 状态/日志文件、`Get-Content` 或 `grep` 原始数据，页面就会显示完整账号、路径，甚至昵称/UID。工具输出没有脱敏层，**对话和工具结果落进会话历史后也收不回**。
- 旧规则没有覆盖这里：旧 §4.1 只写「docs 不写私人信息」「原始记录放 runtime」，容易被理解成「只要不在 docs 就随便贴」；旧 §11 没有个人信息的定义；旧 §16 汇报模板没有脱敏提示；旧 §18.8 还要求「用文件路径、测试通过数、日志片段当证据」，没有说证据要先脱敏。
- 本次修正了 `AGENTS.md`，但这只是约束文字。要真正防止复发，仍需工具侧的脱敏入口（见 §6.7）。

### P0-3 控制台默认对局域网放行，GET 接口和 artifact 不需要 token

（以下全部来自代码，未实机发请求验证。）

- `listenHost` 默认 `::`（`work/system/server.mjs:52`），即监听所有网卡；`lanAccessUrls` 也会给 LAN 地址。
- `isAllowedHost` 接受 `127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16` 和 allowedHosts 白名单（`work/system/local-request-guard.mjs:133-150`）。
- `handleApi` 只在 POST 时调用 `assertMutation`（`work/system/server.mjs:311-319`）；GET 只需要 Host 通过。`/api/session` 在 GET 时就把会话 token 交给通过 Host 校验的任何人（`server.mjs:312-318`）。
- `/artifacts/<账号>/garden-status.html`、`.json`、日志与团队订单文件由 GET 直接下发（`work/system/server.mjs:281-283`，`work/system/server-static.mjs:34 起`），没有 token 校验。
- 因此同网段的设备（或白名单反向代理上的访问者）可直接读 `/api/profiles`、`/status?full=1`、`/logs`、`/artifacts/…`、`/api/alipay-login/status`、`/api/alipay-login/qr`，也能先 GET `/api/session` 再发 POST。

### P1-1 状态 HTML / Markdown / JSON 文件本身带账号、他人 UID、绝对路径

- 状态渲染模板把 `customerHistorySummaryText` 原样放进 HTML 和 Markdown（`work/status-document-store.mjs:831-832,1238,1412`）；其中「账号 …」就是 `flowerCurrencySelection.historyAccountId`，即完整账号标识。
- 「雇佣玩家」列取 `laborDisplayText ?? laborUid`（`work/status-document-store.mjs:833-843,1265`）。`work/pearl-state.mjs:297-302` 写的是 `昵称 (UID)` 或纯 UID：本次采样 `pearl.placeRows` 中有一个账号 3 行非空 `laborUid`，是 14/13 位数字（`laborNickname` 当前为空，所以只显示 UID）；一旦解析到玩家名，同一个字段就会带昵称。
- JSON 中与账号目录名相同的字段：`runHistory.customerOrderChecks[].flowerCurrencySelection.historyAccountId`（6 次）、`runHistory.customerOrderChecks[].flowerCurrencyHistoryAccountId`（6 次）、`customerOrders.flowerCurrencySelection.historyAccountId`（1 次）、`customerOrders.customerOrderFlowerCurrencyHistory.accountId`（1 次）。
- JSON 还带 `configSourcePath`、`historyPath`、`bucketStatePath` 等本机绝对路径（见 P0-1 的计数）。HTML/Markdown 当前样本未见盘符路径，但仍有账号和 UID。
- 这些文件在 `runtime/status/<账号>/`，同时可由 `/artifacts/` 直接取得；旧的 `outputs/garden-status.json`（未跟踪）也带同类字段和盘符路径。渲染只做 HTML 转义（`escHtml`），不做个人信息脱敏。

### P1-2 操作日志 raw 与日志正文

- UI 的「操作日志」把 `entry.raw` 放进可展开的 `<pre>` 里（`work/system/public/action-log-view.js:75-94,159-196`）。
- 抽样读最近 4 个日志文件由 `readProfileActionLog` 生成的条目：一个账号 348 条，另一个 500 条（总数 787，已截断）。`raw` 含盘符路径的条目分别 3 条、2 条；这份抽样里没有 16 位账号值，但整份日志正文里有 77,990 次（见 P0-1）。也就是说，块内容一旦带账号/路径/昵称，`raw` 会照样显示。
- 日志正文本身也是数据源：`runtime/logs/<账号>/auto-plant-*.log` 每份都含完整账号标识和盘符路径（105 个文件全部如此）。

### P1-3 支付宝扫码登录的 status 与二维码

- `GET /api/alipay-login/status` 返回 `profile`（完整摘要，含 `pcUserId`）、`message`（可能含账号 `label`/`id`，`alipay-login-service.mjs:255-261`）、`pageUrl`、`logTail`、`clip`、`viewport` 等（`alipay-login-service.mjs:285-302`）。`pageUrl` 来自 bridge 写入的 `snapshot.url`（`work/alipay-login-bridge.mjs:264-270`），可能带登录跳转参数；登录失败时 `logTail` 是日志尾部。
- `GET /api/alipay-login/qr` 直接返回二维码 PNG（`work/system/server-api-alipay.mjs:39-49`）。二维码内容等价于一次登录凭据，按敏感信息处理：不能贴截图或复制内容。
- 同样受 P0-3 影响：这两个 GET 也不需要会话 token。`clip`/`viewport` 只是矩形和视口尺寸，本身不敏感。

### P2-1 健康/运行时接口与错误信息带绝对路径

- `GET /api/health` 返回 `rootDir`、`runtimeDir`、`canonicalRuntimeDir`、`lockPath`、`pid` 等（`work/system/server.mjs:321-334`）；`GET /api/runtime` 还带 runner 快照（`server.mjs:345-362`）。
- 顶层异常处理返回 `message: err.message` 和 `reportPath`（`work/system/server.mjs:286-305`）；`readJsonFileSafe` 的错误对象带 `path` 和 `message`（`work/system/status-store.mjs:7-31`）。Node 的文件错误通常把绝对路径写进 `message`，当前没有统一过滤。

### P2-2 账号标识还出现在 URL、DOM 和归档 JSON

- `/api/profiles/<账号>/…`、`/artifacts/<账号>/…` 的路径段就是档案 id；默认等于 `PC_USER_ID`（`work/system/profile-store.mjs:54`）。
- 前端账号卡片用 `profile.label || profile.id` 做标题（`work/system/public/app-render.js:76-105`）；`label` 默认也是 id。完整值还可能被写进 `data-profile-id` 等属性和 DOM 文本。
- `runtime/status/<账号>/team-orders/*.json` 顶层有 `profileId`（等于账号目录名）和 14 位 `uid`；`GET /api/profiles/<账号>/team-orders` 的清单也返回这两个值（`work/system/team-order-artifacts.mjs:92-93`）。对应 HTML 当前样本不含账号目录名。

### P2-3 现有脱敏只有一小块，且不管个人信息

- 仅有 `work/team-order-archive-sanitize.mjs:1-2,43-50` 的 `redactSensitiveText`：只认 token / cookie / authorization / password / session / credential / login 这些关键词，命中就整段变 `[REDACTED]`；不认账号、UID、昵称、本机路径。
- `toProfileSummary` 会把 `CTOKEN` / `PC_TOKEN` / `BABI_TOKEN` / `OPEN_ID` 换成 `__protected__`（`work/system/profile-store-protocol-state.mjs:13,287-306`），这一点是好的；但 `PC_USER_ID` 原样返回。本次未逐个验证所有接口是否都只走这个摘要。

### 已确认没有问题的部分

- 只读扫描 `docs/` 文本文件（扫描时 155 个）与 `AGENTS.md`：与当前两个账号目录名相同的值 0 处，`Users/<本机用户名>` 路径 0 处。98 处 16 位数字均不等于当前账号目录名（历史清理后留下的固定假值/占位或其它编号）。
- 历史规范 `docs/specs/2026-12-17-history-cleanup/plan.md` 说明 2026-12-17 已把历史提交里的两个账号编号和本机用户名路径全部改写；但那只处理被 Git 跟踪的文本，不处理 `runtime/`、内存和网页显示。
- `docs/specs/2026-12-17-benefit-max/plan.md` 和之后多份 plan 各自写了一句 docs 脱敏约定（如 2026-12-21 的 state-storage、benefit-simulation 等），都是各文档自己遵守，没有代码层约束，也互不覆盖网页/对话；`docs/specs/2026-12-17-benefit-max/code-audit.md` 里没有隐私规则。

## 4. 根因

1. **规则只覆盖 docs**：旧 §4.1 的触发点是「docs 会推到 GitHub」；「原始记录放 runtime（已被 git 忽略）」被当成「runtime 里随便看、随便贴也没事」。`runtime/` 只是不进 Git，不等于脱敏。
2. **没有任何一层做统一脱敏**：状态渲染是字段直通（只做 HTML 转义）；`status` / `logs` / `action-log` / 设置 / 登录接口把内部对象原样 `sendJson`；`pcUserId` 没有在摘要里遮住；档案 id 默认就是账号。
3. **日志在写的时候就把完整值写进去**：账号目录名、绝对路径在日志源里就是明文，读日志的接口和界面自然一起泄露。
4. **访问边界太宽**：默认 `::` 监听 + 接受局域网 IP 作 Host + GET 免 token，本地数据网络上可读。
5. **汇报要求和脱敏要求打架**：旧 §18.8 要「文件路径、测试通过数、日志片段」当证据，旧 §16 的模板也没有提醒先脱敏；执行者为了「可复核」就倾向于贴原文。
6. **没有回归测试守门**：现有测试主要测功能与结构，没有对状态 HTML/MD/JSON、API 响应检查「不得出现账号/路径/UID 模式」的断言（本次未全量核查全部测试）。

## 5. AGENTS.md 本次改了什么

文件从 35,858 字节变为 39,299 字节；diff 显示新增 32 行、改写 1 行（净 +31 行）。原有规则未删。

| 位置（改后行号） | 改动 |
| --- | --- |
| §4.1（94） | 在 docs 隐私条后加一条：这只是 docs 的底线，网页、控制台、API、对话与工具回显、日志等一律按 §11.1 执行。 |
| §11 禁止清单（358） | 新增禁止项「把未脱敏的个人信息写到任何用户可见面」。 |
| §11.1（362 起，新增 27 行） | 新增「个人信息保护（所有用户可见面，2026-12-21）」：敏感信息定义；适用面（含 API 响应、对话/工具回显、日志、错误、截图、示例、测试快照、提交信息、文档）；可保留的边界（runtime/本地配置、UI 默认遮掩、服务端下发前脱敏、占位写法）；输出前先想、违规后处理；5 条输出前自检。 |
| §16（549） | 汇报格式模板后加：引用证据先脱敏（字段名、计数、占位符），不贴原值。 |
| §18.8（673） | 「可复核证据」一条改为「脱敏后的日志片段或计数；先脱敏，见 §11.1」。 |

本次只改了 `AGENTS.md` 并新增本文件；没有改其它文档、没有改业务代码。

## 6. 后续修复建议（都要另立任务，本次不做）

建议顺序：先做 6.1 + 6.2（入口收口），再做 6.3～6.5（产物脱敏），最后 6.6～6.7。每个任务都要配隐私回归测试：对响应/渲染后的 JSON 扫描 16 位账号、14 位 UID、盘符路径、用户名、token 关键词，并单测掩码格式。

### 6.1 P0：服务端统一脱敏出口

- 给 profile/status/log/action-log/login 加统一的响应 DTO（白名单字段），不再把内部对象直接 `sendJson`。
- 脱敏字段至少包括：`pcUserId`、`label`、`profileId`（路径里的 id）、`historyAccountId`、`accountId`、`flowerCurrencyHistoryAccountId`、`laborUid`、`laborDisplayText`、`laborNickname`、`configSourcePath`/`historyPath`/`bucketStatePath` 等 `*Path` 字段、`artifacts.*`、`logs[].path`、`readJsonFileSafe().path`、`pageUrl`、`logTail`。
- 设计一个 `maskPersonalString` / `maskUid` / `maskPath`：只保留判别所需的最小信息（如末 4 位、`<本机用户目录>/…/<文件名>`、长度/是否为空）；`label` 用别名，没有别名就显示 `账号后四位`。不要只靠正则删 16 位数字，要按字段语义处理（`13`/`14` 位 UID 和昵称同样会漏）。
- `?full=1` 与 `/logs?name=` 的内部原文改成本机调试命令或带显式授权、显式脱敏的专用入口；网页和常规 API 不返回日志原文、完整状态文件。
- 验收：用假数据（固定假账号、假路径）构造状态与日志，断言 HTTP 响应里不出现假账号、假路径、昵称；并断言 UI 上只出现掩码；覆盖 `/api/profiles`、`/settings`、`/status`（含 `full=1`）、`/logs`、`/action-log`。

### 6.2 P0：收口控制台网络访问

- 默认 `listenHost` 改 `127.0.0.1`；LAN 访问改为用户显式开启（白名单 + 提示风险）。
- 所有 `/api/*`（含 GET 与 `/api/session`）和 `/artifacts/*` 都要求会话 token 或等价本地鉴权；不要把 `assertLocalHost` 当成授权。token 每次启动轮换。
- 响应加 `Cache-Control: no-store`；`/api/session` 不要对未认证的 LAN 请求发 token。
- 验收：从同网段另一台机器请求 `/api/profiles`、`/status?full=1`、`/logs`、`/artifacts/<账号>/garden-status.json`、`/api/alipay-login/status`、`/api/alipay-login/qr`、`/api/session`，应全部被拒；本机带上 token 才 200。

### 6.3 P1：状态 HTML / Markdown / JSON 与页面

- 在 `writeStatusDocuments` 的渲染前做脱敏投影：`账号 …` 一栏改别名或 `****`；`historyAccountId` 等改掩码；`laborDisplayText` 改 `玩家****1234` 这样的掩码，或干脆去掉「雇佣玩家」列只显示「有人/无人」；`configSourcePath` 等改成 `<花艺配置>` 这类逻辑名，不写真实路径。
- `runtime/status` 的旧文件、`outputs/` 的旧产物不能直接打开就看见原值；后续轮次用新格式覆盖，并提供清理/迁移说明（不要顺手删用户文件）。
- 加一个「隐私纹章」式测试：读渲染样例（假账号/假路径/假昵称），断言结果不含原值，含掩码；顺便把现有固定真实值测试快照改成假值。

### 6.4 P1：日志与操作日志

- 写入端把账号目录名/账号 id/绝对路径改成别名、相对路径或短哈希；如果运行需要可回溯，存稳定的不可逆关联 ID，不存明文账号。
- `/api/profiles/<账号>/action-log` 的 `raw` 要么删掉，要么在服务端用与状态相同的字段白名单 + 脱敏后再发；`/api/profiles/<账号>/logs?name=` 返回脱敏文本或改成本机只读命令。
- 历史日志可按需轮转清理；注意：清日志是破坏性操作，须单独立项并经用户同意。
- 验收：搜索 `runtime/logs` 和 API 响应不含账号值/盘符路径/昵称；UI 展开原始详情也不出现。

### 6.5 P1：支付宝扫码登录

- `/api/alipay-login/status` 只回 `phase`、`message`（不含 label/id）、`hasQr`、`qrVersion`、`clip`、`viewport`、`elapsedMs` 等必要字段；不要返回 `pageUrl`、`logTail`、`profile`、`credentialSummary`（或全部脱敏）。
- `/api/alipay-login/qr` 要求会话 token，限制同一时间一个会话、设短有效期、`Cache-Control: no-store`；页面提示用户不要把二维码/截图发给别人。
- 验收：未带 token 的 QR/status 请求被拒；失败状态的响应无路径/账号/URL 参数。

### 6.6 P2：其它接口、错误和前端

- `/api/health`、`/api/runtime` 不返回 `rootDir`/`runtimeDir`/`canonicalRuntimeDir`/`lockPath`/`reportPath`；只回逻辑名称/状态。
- 顶层错误响应不回 `err.message`、`reportPath`、`lastExit` 原文；回错误码 + 脱敏说明，需要详情时写本地日志（日志本身也按 6.4 脱敏）。
- 前端：账号卡片只显示别名/`账号****1234`；`data-profile-id`、URL 查询和 DOM 文本不放完整 `pcUserId`；需要稳定路由时用随机 opaque key（是否迁移旧档案另立任务）。
- 团队订单归档的 `profileId`、`uid` 同样脱敏；`team-order-archive-sanitize.mjs` 的关键词脱敏扩展不了这个场景，不要误以为已有保护。

### 6.7 P2：DSH Web 工具回显与 agent 输出

- `AGENTS.md` §11.1 已经给了执行规则（先脱敏再输出、自检清单）。但纯靠自觉不够：建议另立任务评估在工具输出层加脱敏（例如读 runtime 文件时先跑摘要脚本，不直接 `read` 原文；或在 DSH 插件层对输出做脱敏）。
- 不要再把 `runtime/status`/`runtime/logs` 原文 `read`/`grep` 进会话；需要排查时用只输出字段名/计数/长度的脚本（本次 `runtime/tmp/web-privacy-audit/` 的做法）。
- 本次改写不回收 DSH Web 会话历史里已经出现的原值；历史无法由本仓库清理，是否另案处理由主线/用户决定。

## 7. 本次验证与未验证

- 已验证：用脱敏脚本复核了 `AGENTS.md` 与本文件不含真实账号目录名、不含 `Users/<本机用户名>` 路径（写完后再扫）。扫描过 docs 文本文件与 `AGENTS.md`，无真实账号目录名、无用户目录路径。
- 未运行测试：本次只改文档/规则，没有代码可测；没有把读代码的推断说成实测通过。
- 未实机验证：43722 服务由主线保持运行，本任务按只读边界没有向它发任何 HTTP；API 结论均来自 handler 代码，不代表运行时一定能重现每一步（但数据字段已由 runtime 文件扫描佐证）。
- 未打开/截图 DSH Web 页面：该页面本身已包含待审个人信息，按只读口径没有复制截图或页面文本；DSH Web 的显示行为来自会话上下文和用户反馈。
- 没有全量枚举所有接口与所有测试，只看本次范围相关的 handler、状态/日志渲染、扫码、前端与工具脚本。

## 8. 本次临时文件

- `runtime/tmp/web-privacy-audit/` 下是本轮只读脱敏扫描脚本（不进 Git，未修改生产代码）：`scan-status-artifacts.mjs`、`scan-runtime-status.mjs`、`scan-logs.mjs`、`scan-action-log*.mjs`、`final-metrics.mjs` 等。
