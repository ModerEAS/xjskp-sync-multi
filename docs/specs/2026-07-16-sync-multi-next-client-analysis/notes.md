# xjskp-sync-multi-next 安全副本与客户端源码解析说明与风险

Status: Frozen
Date: 2026-07-16

## 已解决问题

### 副本名称

结论：使用 `xjskp-sync-multi-next`。

### 复制边界

结论：复制程序、测试、客户端包和 `bin`；排除 `runtime`、`outputs` 和所有运行数据。

### 客户端解析路线

结论：采用完整格式化、机器索引和人工业务文档结合的混合方案。

### 文档分类原则

结论：客户端事实文档必须按客户端实际业务组织，不能按现有自动化业务拆分。自动化覆盖和优化建议放在独立开发分析层。

### 真实账号边界

结论：本需求不启动真实账号，不执行收益动作。后续如果独立优化任务需要真实验证，默认账号可按项目规则选择“言若”，但仍需该任务明确授权运行行为。

## 当前源工作树风险

- `xjskp-sync-multi` 当前已有大量未提交修改。
- 安全副本必须复制实际文件状态，否则会漏掉当前实现。
- 不能用 `git clone`、普通工作树或 HEAD 文件列表代替实际复制。
- 不能用“工作树不干净”判定本需求修改了源目录，必须建立任务前文件哈希基线。

## 当前测试基线风险

- `work/pearl-state.mjs` 当前珍珠雇佣卡保留量为 20。
- 相关测试仍按保留 6 张断言。
- 当前已定位为 6 个测试失败。
- 本需求只记录该冲突，不决定 6 或 20 哪个正确，也不修改相关业务或测试。

## 客户端解析风险

- `game.js` 为单行压缩代码，格式化产物会明显增大。
- AST 能恢复语法结构，但不能自动恢复被压缩或混淆掉的业务命名。
- 动态属性、运行时注入、字符串拼接接口和框架注册可能无法完整静态解析。
- 名称包含 `Ctrl` 或 `Dlg` 不必然代表真实业务控制器或界面，最终分类需要引用关系去噪。
- 当前约 476/650/652/277 的数量来自初步正则侦察，不作为最终验收硬编码值。
- 活动数量多且版本变化快，需要区分活动框架、具体活动和历史残留代码。

## 依赖风险

- 当前运行包没有生产依赖。
- 解析工具拟使用 `acorn`、`acorn-walk`、`astring`，必须隔离在工具目录并由锁文件固定。
- 新增依赖只服务离线客户端分析，不得被 Worker、控制台或打包运行时加载。
- 实施计划需要在安装前核验依赖兼容 Node.js 22、许可证和锁定版本。

## 性能与存储风险

- 完整 9.24 MB JavaScript AST 可能占用数百 MiB 内存。
- 必须记录真实解析耗时和峰值内存，必要时按阶段释放 AST 或拆分生成步骤。
- 格式化源码、snippet 和多版本目录会增加仓库体积。
- 历史版本必须保留，但后续可单独设计生成物保留策略；本需求不提前删除版本。

## 文档质量风险

- 机器索引不能替代人工业务说明。
- 人工文档不能由现有自动化覆盖范围反推客户端业务边界。
- 每条关键结论都需要客户端代码证据，不能只依据控制器名称猜测。
- 解析工具不得覆盖人工文档。
- 后续客户端版本更新时，应先生成新业务地图和差异报告，再决定需要更新哪些人工文档。

## 安全与外部边界

- 不读取或记录账号凭据内容。
- 不复制 `runtime/accounts`、`runtime/settings`、日志、状态和锁。
- 不把客户端源码或解析产物上传到外部服务。
- 不在说明文档中写入本地绝对路径；文档使用副本内相对路径。

## 冻结结论

- 用户已于 2026-07-16 审阅并明确确认 `Frozen`。
- Task 1 的安全复制范围当前为 144 个文件、158,530,404 字节。
- `work/game-secrets.json` 必须排除；名称包含 credentials/token 的程序源码不能因为文件名被误排除。
- 副本根目录在 Task 1 生成本地 `.gitignore`，保护 `/bin/`、`/runtime/`、`/outputs/`、`/work/game-secrets.json`、日志、临时文件和锁文件不被误提交。
- Task 1 完成后必须停止等待复核，不得进入包名和端口隔离。

## Task 1 实施说明

- `bin/node/node.exe` 已复制并参与 SHA256 验证，但由副本本地 `.gitignore` 保持不提交，延续原包对便携 Node 的本地运行策略。
- `reset-auto-plant-secrets.cmd`、凭据管理源码和测试属于程序文件，已复制；真实 `work/game-secrets.json` 未复制。
- `copy-manifest.json` 保存的是 Task 1 建立时的源基线，后续每个 Task 必须继续与该清单比较。

## Task 2 身份隔离边界

- 副本默认端口 `43722` 与原包 `43721` 隔离；本 Task 只完成静态验证，未启动任一控制台。
- 副本绿色包固定使用 `release\\xjskp-sync-multi-next`，避免入口脚本回落到原包的发布目录。
- `ANALYSE.md` 中的历史旧包文本、测试临时目录前缀和客户端包内部字符串不属于运行身份，未为清空字面量搜索而修改。
- Frozen 实施计划 Step 6 已在审查修正中改用 `xjskp-sync-multi(?!-next)` 与 `43721` 的静态检查，避免新名称前缀误报并确认不存在旧运行身份。

## Task 3 解析工具边界

- 工具代码和解析依赖只位于 `client-analysis/tools`；根运行包没有新增解析依赖，也不允许 Worker、控制台或绿色包直接导入工具依赖。
- `acorn@8.17.0`、`acorn-walk@8.3.5`、`astring@1.9.0` 均为 MIT 依赖，版本由 package-lock v3 固定。
- `node_modules` 是本地安装产物，必须保持忽略且不得提交；便携 `bin/node/node.exe` 可用于工具测试。
- Task 3 只验证最小 AST 工具链，不读取真实 `game.js`、不创建 `client-analysis/versions/`；真实客户端输入校验和原子发布只能在 Task 4 开始后实现。

## Task 4 输入与发布边界

- `readClientInput` 只读取调用方提供根目录下的版本 JSON 与 `game.js`；本 Task 的验证使用临时 fixture，未读取真实客户端源码内容。
- `publishClientVersion` 先在 `versions/.<version>.tmp-*` 写入构建产物和 manifest，验证 `generated/` 后才原子移动到正式版本目录；`latest.json` 也通过临时文件原子替换。
- 已存在版本只允许相同 SHA256 幂等返回；同版本不同 SHA256 必须拒绝，避免静默覆盖历史解析结果。
- Task 4 没有生成真实版本、格式化源码、索引、snippet 或业务文档；真实客户端发布和产物哈希稳定性仍是 Task 11 门禁。

## Task 5 基础机器索引边界

- `buildBasicIndex` 只使用 AST 节点与原始 source slice；索引中的 `start`、`end` 始终对应原始输入，而非格式化文本。
- `Ctrl`、`Dlg`、`gs.*` 与 `c_*` 仅为机器发现信号，不是客户端业务分类结论；Task 6 以后仍必须结合引用关系和真实客户端业务进行归类。
- 动态计算属性不会猜测静态接口名，统一记录为 `unresolved.json` 并附 `dynamic-computed-property` 原因。
- Task 5 仅以临时 fixture 验证生成物；没有读取真实客户端，也没有在副本写入真实版本目录或 `latest.json`。

## Task 6 客户端业务地图边界

- `buildBusinessMap` 仅消费基础机器索引和客户端命名/调用证据；不导入或读取现有自动化模块。
- `activity-framework` 与 `activity-instance:<名称>` 是可重复生成的机器分类，真实客户端中存在的动态属性、运行时注册或历史活动残留仍可能进入 `unclassified`，不能据此断言完整活动覆盖。
- `generated-reports/business-catalog.md` 是机器目录草案，禁止替代或覆盖后续人工 `docs/client-business/` 客户端事实文档。
- Task 6 只以临时 fixture 验证，未读取真实 `game.js`、未发布版本目录，真实产物规模与分类质量留待后续任务复核。
- `unresolved` 发现项不允许因缺少静态接口名而从地图静默丢失；当前统一标记为 `missing-static-evidence`，保留其原始索引原因供后续人工核验。
- 未解析节点的 `reason` 是业务地图的分类结论；`sourceReason` 是基础索引输入的原始原因，两者必须同时保留，不能互相覆盖。

## Task 7 真实客户端解析与文档边界

- 首次发现的 `370.0.22` 正式目录具有正确输入 SHA256 和格式化源码，但控制器、界面、接口、配置、调用点、snippet 与业务地图都为空，不能作为 Task 7 的事实证据。该旧派生产物已保留移入 `client-analysis/quarantine/`，未删除。
- 真实压缩客户端的大多数业务标识保存在静态字符串中，而不是 `Identifier`；字符串形式的 `*Ctrl`、`*Dlg`、`c_*` 与 `gs.*` 必须进入发现清单。作为 `CallExpression` 直接参数的静态 `gs.*` 字符串还必须进入调用点，才能构造可验证的 `calls` 边。
- 本轮真实产物的 `unresolved.json` 为空，只说明现有“以 `gs` 为根的动态计算属性”规则没有命中；不能解释为客户端不存在动态调用、运行时注入或字符串拼接调用。
- Task 7 文档只描述由真实 snippet 和原始范围支撑的静态事实。登录/会话/启动顺序尚未恢复为控制流，必须保持“未确认”，不能由自动化现状补齐。
- 本轮解析没有启动账号、控制台或自动化循环；输入和输出均留在副本本地工作区，未上传客户端源码或产物。

## Task 8 账户域边界

- `account` 是真实业务地图当前的一个一级域，包含 145 个节点和五类静态证据；其分类来自客户端控制器、界面、接口、配置和调用点，未读取自动化模块。
- 当前账户域可证明 `UsrCtrl`/`UsrInfoDlg`、`c_usr`、资料修改、展示资产、升级、领取及若干状态维护接口名的存在；参数、响应、缓存、重试、定时周期和服务端规则仍未确认。
- 背包、货币和物品模型没有被当前机器地图独立归入 `account`。本次不为满足“资产”标题而推断其数据结构，后续需要先有可验证的客户端分类证据再决定其正式文档边界。

## Task 8 花园域边界

- `garden` 是真实业务地图当前的一个一级域，包含 111 个节点和五类静态证据；分类来自控制器、界面、接口、配置表和调用点，未读取自动化模块。
- 当前静态证据可证明用户土地的解锁、种植、浇水、收获、清除、加速与刷新请求名，以及免费水、水车和 `fmlLand`/`fmlForest` 命名空间表面；不能恢复请求参数、响应、资源扣减、广告资格、服务器校验或操作顺序。
- 本域不存在可验证的初始化、退出、事件处理、推送订阅或定时器控制流；`refresh`、免费水和水车接口名不得被解释为完整生命周期或奖励规则。

## Task 7/8 P0：原始字节范围与发布完整性

- Acorn AST 的 `start`/`end` 是 JavaScript UTF-16 code-unit 偏移，不能直接标注为 UTF-8 文件字节范围。公开机器索引、snippet 索引和人工文档中的“原始字节范围”一律使用原始 `game.js` 的 UTF-8 半开字节范围；实现时应在 AST 边界前计算或转换对应的字节偏移。
- 2026-07-17 已发现并隔离旧的 code-unit 版本派生产物，保留在 `client-analysis/quarantine/`，不删除也不作为文档证据；正式 `370.0.22` 以 UTF-8 字节范围重建。每个公开范围须同时能被 `Buffer.subarray(start, end)` 和对应 snippet 内容/SHA256 验证。
- Windows 对包含完整 snippet 树的目录 `rename` 可能返回 `EPERM`。发布允许仅在该错误码下回退复制，但必须独占创建目标、逐文件校验路径类型、大小和 SHA256，且只能在完整树校验后写入 manifest 和更新 `latest.json`；其他错误、复制失败或遗漏文件均不得发布。
- `FmlLandCtrl`、`fmlLand` 和 `fmlForest` 仅证明对应命名空间/控制器表面存在；本需求证据不足以把 `fml` 展开为“家族”或推定权限模型。业务文档应使用“`fmlLand` 相关土地表面”等中性描述，等待独立证据。
- Task 7 的其余五份事实文档已在同一 P0 修正中完成范围回填；连同 `account`、`garden`，29/29 文档引用均已对照当前索引和原始 `Buffer` 切片验证。后续文档修改仍必须保持这一逐条校验门槛。

## Task 8 花卉与花艺域边界

- `flower` 是真实业务地图当前的一个一级域，含 305 个节点和控制器、界面、接口、配置表、调用点五类静态证据；其分类来自版本化客户端产物，未读取自动化模块。
- 当前静态证据可证明 `FlowerArtCtrl`/`FlowerArtDlg`、`c_flower`/`c_flowerArt`/`c_flowerLvl`、`gs.flowerArt.makeFlowerArt`，以及若干 `flowerElvesPlace`、礼盒和展示命名表面的存在；不能恢复材料配方、消耗、概率、请求参数、响应、缓存、推送或服务端规则。
- `speedUp` 只是 `gs.flowerElvesPlace` 的接口名，不能被解释为客户端定时器、冷却周期或付费规则；花艺本身未发现独立 `refresh` 或退出调用边。
- 市场、订单和活动命名表面可与花卉前缀交叉出现，但不应由此文件推定交易、订单或活动流程，后续必须以各自客户端证据单独建档。

## Task 8 市场与商业域边界

- `market` 是真实业务地图当前的一个一级域，包含 154 个节点和控制器、界面、接口、配置表、调用点五类静态证据；其分类来自版本化客户端产物，未读取自动化模块。
- 当前静态证据可确认 `ShopCtrl`、`ShopCultivateCtrl`、`ShopGiftbagCtrl`、`ShopFmlUsrCtrl`、`ShopFmlRaceCtrl`、`tradeCtrl`、`c_shop*`/`c_fashionShop` 及若干 `gs.shop*` 命名请求入口；这些都不能恢复字段、定价、货币、支付/充值、库存、成交、资产扣除/发放、权限、参数、响应、缓存或服务端规则。
- `gs.shop.sync` 仅是请求名，不能推定计时器、同步周期、事件处理器、推送订阅或事件负载；当前地图也没有独立初始化、退出或可验证事件/计时控制流。
- `fml`、培养、礼包、时装和交易命名表面仅记录为静态交叉；不在本任务中展开其组织含义、权限模型、跨域数据所有权或结算链路。订单、任务与剧情仍须按各自客户端证据逐域建档，Task 8 整体未完成。

## Task 8 订单与履约命名表面边界

- `order` 是真实业务地图当前的一个一级域，包含 64 个节点和控制器、界面、接口、配置表、调用点五类静态证据；其分类来自版本化客户端产物，未读取自动化模块。
- 当前静态证据可确认 `OrderCustomerCtrl`、`OrderPalaceCtrl`、`OrderTeamCtrl`、`c_order*`/`c_actMerge2Order` 以及若干 `gs.orderCustomer`、`gs.orderPalace`、`gs.orderTeam` 请求名的存在；不能恢复字段、订单内容、请求参数、响应、缓存、重试、价格、权限、奖励结算、订单提交、交付成功或服务端规则。
- `finishOrder`、`submitOrder`、`recvRwd`、`removeOrderCd`、`convertMoney` 等仅是静态接口名，不能由其推定完成、领取、计时、兑换、货币变化或任何本地/服务端结果；当前地图没有独立初始化、退出、可验证事件处理、推送订阅或定时器控制流。
- `actCyclicStory`、`actMerge2`、`customerOrderRqst`、`teamOrderPopup`、`rchgOrderToMoney` 与 `ttMoneyTask` 只记录为静态交叉命名表面；任务、剧情和活动流程仍须按各自客户端证据独立建档，Task 8 整体未完成。

## Task 8 任务与成就命名表面边界

- `task` 是真实业务地图当前的一个一级域，包含 124 个节点和控制器、界面、接口、配置表、调用点五类静态证据；分类来自版本化客户端产物，未读取自动化模块。
- 当前静态证据可确认 `TaskDlg`/`TaskRwdDlg`、`*TaskCtrl`、`c_task*`、`c_fmlRaceTask`、`c_battlePassTask` 及多组 `gs.*Task*`/`gs.task*` 请求名的存在；不能恢复字段、任务条件、进度、奖励、权限、请求参数、响应、缓存、重试、事件、定时或服务端规则。
- `takeTask`、`finishTask`、`recv*`、`taskDone`、`updateTaskMap`、`refresh*` 等仅是静态接口名，不能推定接取、完成、领取、进度变更、条件达成、奖励发放、权限通过或任何本地/服务端结果；当前地图没有独立初始化、退出、可验证事件处理、推送订阅或定时器控制流。
- `actCardCollect`、`actCyclicNote`、`actPaper`、`battlePass`、`playerBack`、`gameClub`、`fmlRace` 与 `ttMoneyTask` 只记录为静态交叉命名表面；`story` 仍待按独立客户端证据建档，不能从 `actCyclicNote` 等名称推定剧情流程。Task 8 整体仍未完成。

## Task 8 story 与叙事命名表面边界

- `story` 是真实业务地图当前的一个一级域，包含 22 个节点和控制器、界面、接口、配置表、调用点五类静态证据；分类来自版本化客户端产物，未读取自动化模块。
- 当前静态证据可确认 `ActCyclicStoryCtrl`、`StoryMainCtrl`、`StoryMain*Dlg`、`ActCyclicStory*Dlg`、`c_storyMainChapter`、`c_storyMainSection`、`c_actStory`、`c_actCyclicStory` 以及 `gs.storyMain.*`/`gs.actCyclicStory.*` 命名入口的存在；不能恢复字段、章节或段落内容、请求参数、响应、缓存、路由、选项、权限、事件、定时或服务端规则。
- `recv`、`resetGiftCd`、`enter`、`unlock` 和 `Gift` 都仅为静态名称或请求名；不得由名称推定剧情完成、奖励、解锁、选项、权限、状态写入或任何本地/服务端结果。当前地图没有独立初始化、刷新、退出、可验证事件处理、推送订阅或定时器控制流。
- `ActDunHuangDeerStory*Dlg` 仅记录为同一地图域中的静态交叉命名表面；不在本任务中展开活动实例、剧情流程、数据所有权或任何业务结果。Task 8 的七个一级域至此完成，Task 9 尚未开始。

## Task 9 第 1 拆包社交关系、展示与拍照边界

- 当前正式 `business-map.json` 只有八个一级域，未建立独立 `social` 域；本拆包据真实控制器、界面、接口、配置和调用点记录 `fml`、`frd`、聊天、展示/分享、拍照与 `room` 命名表面，绝不把自动化覆盖作为分类依据。
- `fml` 仍只是命名空间/缩写表面，不能扩展为“家族”或推定成员关系、组织、职位、邀请、权限或规则；`frd`、`getFriendList`、`inv` 等同样不足以证明关系建立、名单内容或服务端结果。
- `informChat`、`delChatPri`、`pushBase64`、`takePhoto`、`savePhoto`、`share` 等仅为静态名称；当前证据不能确认消息送达/推送、会话删除、上传、拍照保存、展示发布、请求参数、响应、缓存、重试或任何本地/服务端结果。
- 当前机器索引未恢复可独立归属本拆包的初始化、退出、定时器、事件处理器、推送订阅或跨域数据流控制流；这只是静态分析限制，不能反向证明客户端不存在这些过程。扩展玩法、经济和活动仍留待后续 Task 9 拆包。

## Task 9 第 2 拆包扩展玩法与个性化边界

- `FlowerElves` 的 67 个当前匹配节点均位于正式 `flower` 域，仍以花卉与花艺文档为主；本拆包只提供其与 Task 9 范围的边界链接，不新建或重分类为独立精灵域。
- `Pearl`、`Zoo`、`Fashion`、`Decorate` 命名簇在当前机器业务地图中仍大多是 `no-client-domain-evidence`；其中少量节点落在既有 `account`、`market`、`flower` 或 `activity-framework`。控制器、配置和 API 名称只能证明静态表面，不能恢复数据模型、玩法规则、经济扣发、概率、奖励、权限、请求/响应、缓存、计时、事件或服务端结果。
- `initZoo`、`enterZoo`、`refresh`、`draw`、`hire`、`unlockPlace`、`feedPets`、`readSouvenir`、`equip`、`build` 等仅是静态请求名；当前没有可独立归属本拆包的完整初始化/退出控制流、定时器、心跳、事件处理器、推送订阅、事件负载或跨域数据流证据。
- 本次不处理商店、市场、充值、礼包、VIP、广告、货币或具体活动实例；Task 9 仍须以真实 `370.0.22` 的控制器、配置、接口、调用边和版本化 snippet 分别完成经济与活动拆包。

## Task 9 第 3 拆包经济与变现命名表面边界

- `market` 仍是 Task 8 已建档的真实一级域；`ShopGiftbagCtrl`、`c_shop_giftbag`、`gs.shopGiftbag.enter`/`buy` 继续只在市场文档中说明。本拆包仅链接其边界，不把市场、商店或礼包命名表面重分类为 `Rchg`/`recharge`、支付或结算。
- `Rchg`/`recharge`、`Vip`、`Ad`、`money`/`currency` 命名簇大多在正式机器地图中保持 `no-client-domain-evidence`。控制器、界面、配置和 `gs.*` 请求名仅证明静态表面；不能恢复价格、货币种类、余额、支付、充值、扣发、奖励、汇率、广告完成、资格、权限、请求/响应、缓存、重试或服务端结果。
- `gs.usr.updateVipService`/`clearVipService` 仍属 `account`，`gs.rchgOrderToMoney.convertMoney` 和 `gs.ttMoneyTask.genGldOrder` 保持 `order`/`task` 的既有交叉；不因名称将其迁入经济域或推断任何结果。
- 当前机器索引没有恢复可独立归属本拆包的初始化/退出、定时器、心跳、事件处理器、推送订阅、事件负载或跨域数据流控制流。`ActRchg*` 与 `ActSpringTotRchg*` 只记录为活动命名交叉，保留给 Task 9 的活动拆包。

## Task 9 第 4 拆包活动框架与实例边界

- 正式 `business-map.json` 的 `activity-framework` 有 228 个节点，覆盖调用点、配置表、控制器、界面和接口五类静态证据；`ActCtrl`、`actCtrl`、`c_act` 与 `gs.act.*` 仅证明被该版本的机器地图归入通用框架，不能恢复字段、路由、数据所有权、生命周期或业务规则。
- `ActFlowerBattle*` 的部分节点保持既有 `flower` 归属，`ActGame2048*`、`ActMerge2*`、`ActCallBack*` 与 `ActCyclicNote*` 的控制器/API 表面仍有 `unclassified` 项；`PAct*Dlg` 被索引到 `activity-framework` 不足以改变这些归属。不得因 `Act` 前缀进行重分类。
- `enter`、`recv`、`buy`、`giftBuy`、`get*`、`refresh*`、`sync*`、`move` 及类似名称仅为静态标识或请求名；不得解释为参与、奖励、开放时间、条件、结果、参数、响应、缓存、重试、状态变化或服务端规则。
- 当前机器索引未恢复可独立归属活动拆包的初始化/退出控制流、定时器、心跳、事件处理器、推送订阅、事件负载或跨域数据流；`actCallBack` 和各类接口/界面名不能替代这类证据。以上结论只限定于正式输入 `370.0.22`，不得外推至其他版本或当前可见状态。
- Task 9 的四个拆包至此完成；Task 10 已在独立开发分析层完成静态对照与 Draft 候选文档，未实施任何优化。

## Task 10 自动化对照的证据与冻结边界

- Task 10 的四份文档位于 `xjskp-sync-multi-next/docs/client-analysis/`，是开发分析层而不是客户端事实层。客户端八个正式域与 `unclassified` 状态继续只由 `370.0.22` 的 `business-map.json`、索引、snippet 与 UTF-8 原始范围决定；自动化实现、运行日志和账号状态不得反向分类。
- 对照项同时引用客户端事实文件和 `xjskp-sync-multi-next` 中的静态自动化位置。它们仅说明当前代码的接口常量、动作构造或执行位置，不确认网络请求、参数、鉴权、奖励、扣发、状态合并或服务端结果。
- 优化候选只作为可独立拆分的 Draft 输入：D10-01 版本化接口白名单、D10-02 土地动作后收敛、D10-03 幂等收据、D10-04 订单契约分层、D10-05 不可逆动作授权闸门、D10-06 未分类表面的只读证据包。未实施、未运行任何候选。
- Task 10 静态基线：`copy-manifest.json` 144 个 `xjskp-sync-multi` 源文件 SHA256 全部匹配，33 条源 Git 状态基线保留；未启动账号、服务、控制台或自动化循环，未读取凭据，未执行收益动作，也未修改 `xjskp-sync-multi`。

## Task 11 最终重跑结论与剩余风险

- 此前 manifest 缺少逐产物 SHA256 的 P1 已关闭。当前正式 manifest 对 `generated/`、`generated-reports/` 共 2,337 个文件记录稳定 POSIX 相对路径、大小和 SHA256；读取既有版本、正式提升和 Windows `EPERM` 回退均由工具测试覆盖 artifact 清单校验。
- 此前缺少 `generated-reports/unclassified.md` 的 P1 已关闭。当前报告由 `businessMap.unclassified` 确定性生成，记录版本 `370.0.22`、1,911 个 `no-client-domain-evidence` 节点及原因统计；两级相邻全文均为 238,713 字节、SHA256 `fabf4105f6c705e0c992d75767059af128fd321833f0bf6816ad2e7c228587c7`。
- `npm run analyze:rebuild-same-source` 是正式同版本同哈希重建的唯一显式入口：先完整构建和自校验候选，归档旧正式版本，再提升候选并更新 `latest.json`；失败回滚行为和不同源拒绝由 32 项工具测试覆盖。Task 11 连续两次真实执行均退出码 0、`status=rebuilt`，新增两个 backup，未删除旧版本。
- 两次重建峰值工作集分别为 935.35 MiB 和 934.41 MiB；后续真实版本解析仍应至少按约 1 GiB 进程峰值预留，不应把它解释为运行包常驻内存。格式化源码单独重解析峰值为 704.55 MiB。
- 剩余已知风险仍是冻结前 6 个珍珠雇佣测试失败：实现默认保留量为 20，测试仍按 6 张及其动作链断言。Task 11 没有修改该实现或测试；394 项全量测试为 388 通过、6 个既有失败、0 个新增失败。
- 源目录运行可用性没有通过启动方式验证，因为 Task 11 明确禁止启动账号、服务或控制台；144/144 文件 SHA256 和 33/33 Git 状态精确一致只证明本 Task 未改变源目录。该限制不阻塞纯本地离线最终验收。
- `client-analysis/versions/` 下两个既有 `tmp-*-probe-*` 探针目录及全部 5 个 backup 均保留；按本 Task 约束未删除任何 backup 或临时目录。后续如需清理，必须另行明确授权并先确认用途。
- Task 11 全程未启动账号、控制台、服务或自动化，未读取凭据，未执行收益动作，未修改 `xjskp-sync-multi`，也未提交代码。
