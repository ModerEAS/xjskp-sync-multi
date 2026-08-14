# 备注

Status: Frozen

## 已确认并冻结的决策点

1. **目标目录**：仅 `xjskp-sync-multi-next`，不改其他副本。
2. **开关文案**：`领取水车水桶`。
3. **设置键**：`autoReceiveWaterwheelBuckets`。
4. **默认值**：`true`，保持现有自动领取行为；用户手动关闭后按账号持久化。
5. **关闭范围**：禁止 `gs.waterwheel.recv/skip`；仍同步并展示水车状态。
6. **独立功能**：挑水工免费水不受此开关直接控制，种植/浇水继续执行现有水滴门禁。
7. **子开关文案**：主文案 `跳过视频桶`；必须补充“跳过视频观看，领取当前桶基础 3–7 水滴；不是丢弃该桶”。
8. **子设置键**：`skipWaterwheelVideoBuckets`。
9. **子开关默认值**：`false`，保持现有视频桶保留策略。
10. **父子关系**：父开关关闭时子开关置灰但保留已保存值；父开关重新开启后恢复。
11. **官方 skip 语义**：子开关开启后，对当前视频桶按 `skip → recv` 执行；skip 跳过视频要求，recv 领取当前桶基础 3–7 水滴。

## 只读证据

- `work/inspect-garden-dryrun.mjs`
  - `refreshWaterwheelStatusSnapshot`：现有 `AUTO_HANDLE_WATERWHEEL=0` 会直接跳过水车状态刷新。
  - `autoReceiveWaterwheelBuckets`：当前水桶领取入口，内部执行权威水滴刷新、领取判断、`gs.waterwheel.recv` 和领取后同步。
  - `printSummary`：当前通过 `getAutoWaterwheelActions(waterwheelStatus)` 无条件生成 `pendingWaterwheelActions` 与队列 pending。
- `work/system/profile-store.mjs`
  - `DEFAULT_PROFILE_SETTINGS`、`PROFILE_SETTING_INPUT_KEYS`、`normalizeProfileSettings`、`mergeProfileSettings` 构成账号设置白名单与校验层。
- `work/system/public/app.js`
  - `updateProfileSettings` 已提供保存、乐观更新、失败回滚链路。
  - `buildWaterwheelQueueView` 当前只组装水滴、水桶和下一桶展示值。
- `work/system/public/queue-dashboard-view.js`
  - “水车水滴”当前是 generic card；可参考普通居民订单卡片的 `queue-switch` 控件和增量 patch 模式。

## 实施注意点

- 自动化侧与控制台 profile store 各有一套默认设置/normalize，必须同步修改，避免 UI 显示开启但 worker 默认关闭或相反。
- 新开关关闭路径应放在水桶领取函数入口，但不能修改 `refreshWaterwheelStatusSnapshot` 的调用条件，否则会错误停止状态展示。
- 状态层动作列表必须在开关关闭时归零；否则卡片会显示有待领取动作，造成执行与展示不一致。
- skip 本身不要求桶序号推进或水滴变化；官方客户端在 skip 成功回调内直接 recv，因此自动化也必须保持同一复合动作顺序。
- skip 失败时禁止 recv；skip 成功但 recv 失败时禁止本轮再次 skip，下一轮先刷新状态再处理当前桶。
- 官方视频领取走 `UT.share(9, { opType: 1 })`，本需求没有观看视频能力，也没有授权领取视频奖励；不得把子开关实现成视频奖励领取。
- 旧 `AUTO_HANDLE_WATERWHEEL=0` 保持更强的总禁用语义；本次不废弃、不迁移、不改名。
- UI 复选框必须回显 profile 保存值，不能优先采用可能滞后的 worker 状态；worker 另行输出配置值、实际生效值和运行时覆盖原因。
- skip/recv 任一阶段失败后的下轮行为不能凭接口名推断；必须先 enter，以刷新后的 `count/advList` 重新判断。只禁止同一轮盲目重试，不禁止下轮在仍为视频桶时重新走完整官方顺序。
- 默认开启是兼容性选择，不代表关闭后自动化可以忽略缺水。水不足时仍应按现有规则跳过种植或浇水。

## 测试边界

- 离线测试应覆盖设置校验、无请求短路、状态归零、UI 回显和失败回滚。
- 真实 `gs.waterwheel.recv` 是账号写操作，不能因用户提出功能需求就默认获得运行验证授权。
- 若后续需要打包重启验证，必须使用用户可见、可手动关闭的独立控制台窗口；不得隐藏启动或使用后台会话代替。
- 真实 `gs.waterwheel.skip` 同样是账号写操作；离线源码和 mock 测试可以证明分支设计，不能替代当次授权后的真实 `skip → recv` 基础领取验证。

## T1 实施记录

- 状态层已加入 `WATERWHEEL_IFACES.skip` 和 `receiveWaterwheelVideoBucketBase` 复合动作。
- 复合动作显式保存两个阶段及空参数接口顺序，不把 skip 解释成领取成功或桶序号推进。
- 父开关关闭和父开关开启/子开关关闭均在纯状态层归零动作；资源字段不被裁掉。
- 本阶段没有把新选项传入自动化执行器，因此不会出现“状态层新增动作后立即操作账号”的越界行为；执行接线属于 T3。

## T2 实施记录

- profile 默认值、白名单、normalize 和 merge 已支持两个水车开关。
- `server.mjs` 动态读取 `PROFILE_SETTING_INPUT_KEYS`，保存后把完整 normalize settings 写入共享 runtime store，因此不需要为两个新键增加硬编码分支。
- `runtime-settings-store.mjs` 原子写入完整 normalize settings；`process-manager.mjs` 启动前写入并注入 `PROFILE_SETTINGS_PATH`，均无需生产代码修改。
- 已新增/更新 profile、API、runtime 文件、进程启动快照和双账号隔离测试。
- 自动化脚本尚未读取这两个字段；从 runtime settings 映射到 T1 的 `autoReceiveEnabled/skipVideoBuckets` 属于 T3。

## T3 实施记录

- 自动化侧加入与 profile store 一致的父子默认值及严格布尔 normalize；历史 runtime settings 缺字段时仍保持父开、子关。
- `getWaterwheelAutomationSetting()` 统一读取当前账号 runtime settings，并计算 configured/effective、来源以及 `profile-setting-disabled`/`runtime-disabled`。
- 父账号开关只包住领取写路径，不修改 `refreshWaterwheelStatusSnapshot` 的调用条件；进程级 `AUTO_HANDLE_WATERWHEEL=0` 的既有总禁用语义保留。
- 视频桶复合动作严格执行 `skip({})` 成功后 `recv({})`；skip 响应只合并状态，不失效水滴权威、不计领取、不推断桶号已推进。
- recv 后没有复制同步逻辑，而是继续复用原有桶状态确认、权威水滴刷新、缺失快照保护和 3–7 差值诊断。
- skip/recv 两阶段失败均 fail-closed，并记录精确 failureStage；catch 后立即退出水车循环，保证同一轮不会重复 skip。
- 运行中热更新也 fail-closed：每个 planned 写动作前重新读取设置；skip 完成到 recv 之间再读取一次。父开关或进程级总开关中途关闭时，将已 skip 的部分动作记录为 `stoppedReason`，并固定 `stoppedStage=receive-base-reward` 后停止；若仅子开关在 skip 后关闭，则完成已经开始的官方复合动作，避免只 skip 不领取。
- 新接口原先会被经验保护视为 unknown；根据官方源码确认 skip 无奖励后，在自动化请求分类中将其标记为 none，同时保留意外经验响应的冲突审计。
- 本阶段没有修改 `printSummary` 的配置/实际生效字段、`pendingWaterwheelActions`、自动化队列或 UI；这些仍属于 T4/T5。

## T4 实施记录

- `writeStatusDocuments` 每次写入时实时读取水车账号设置；传给状态层的是父 effective 值与子 configured 值，确保父关闭时仍保留子开关保存意图，再由状态层计算子 effective 值。
- 状态 JSON 显式输出 `configuredAutoReceiveEnabled`、`effectiveAutoReceiveEnabled`、`configuredSkipVideoBucketsEnabled`、`effectiveSkipVideoBucketsEnabled`；两个旧短名统一表示 effective，避免运行时覆盖与账号保存值混淆。
- `pendingWaterwheelActions` 与水车队列均从装饰后的当前状态重新计算。父/profile 或 runtime 关闭时动作归零且规则明确不发 `skip/recv`；子关闭时保留视频桶；子开启时一个复合动作显示为“跳过视频并领取基础水滴”。
- `runGardenCycle → printSummary → garden-status.json` 已接通普通桶与视频桶基础领取分类计数；只有 recv 同步成功才进入 received 分类，skip 不单独计数。
- loop refresh 采用“本次只读刷新”的计数语义，动作/领取计数为 0；开关、pending 和资源仍实时重算，既有 `lastActionWaterDropFlow` 保留规则不变。
- T4 只修改 worker 状态 schema、队列数据/文案及对应测试；没有修改 `work/system/public/app.js`、`queue-dashboard-view.js`、控件保存事件或 CSS，UI 接线留给 T5。

## T5 实施记录

- generic 水车卡片改为专用 `createWaterwheelCard/patchWaterwheelCard`，保留原水滴、水桶、下一桶指标和 status/rule patch，同时加入两个固定 checkbox；DOM 仍只创建一次。
- view contract 使用 `bucketReceiveEnabled/Disabled/EnabledText` 与 `videoBucketSkipEnabled/Disabled`。checked 只从当前 profile 保存值派生；子 disabled 只由无账号或保存的父开关关闭决定，不能由 runtime effective 值驱动。
- 子开关使用 `.waterwheel-video-bucket-skip-switch` 实际缩进 16px；内部说明采用 grid 分行、`overflow-wrap:anywhere` 和正常换行，避免窄卡片横向溢出。
- 父关闭、父重新开启及无账号真值表均有增量 patch 测试；已保存子 true 在父关闭期间仍保持 checked，重新开启父后恢复可操作。
- 两个 delegated change 事件分别调用账号设置 API；现有 `beginProfileSettingsUpdate/rollbackProfileSettingsUpdate` 提供乐观更新与单次失败回滚，新增 setting→control 映射负责强制回显对应控件。
- 同一账号多个设置请求并发时，既有整份 settings transaction 仍可能存在响应乱序风险；这是全局设置体系的既有并发问题，本 T5 不扩大为事务架构重构，后续如需处理应单独立项。
- 本阶段只修改 `queue-dashboard-view.js`、`app.js`、`styles.css` 和两个 focused test；没有启动服务、浏览器或真实账号。全量 `npm test` 与最终验收归 T6。

## T6 离线收尾记录

- 全量 `npm test` 执行 `node --test work/*.test.mjs`，955/955 通过，0 fail、0 skipped、exit code 0；这是当前完整工作区的最终离线回归结果。
- `npm run check`、补充 9 个文件的 `node --check`、`git diff --check` 和需求文档尾随空白检查均通过；LF→CRLF 为 Git 提示，不是差异错误。
- 独立性验收由三段证据闭合：profile 父开关关闭完整循环不发 waterwheel 写请求且不越过缺水门禁；生产主循环在 waterwheel step 后无条件进入独立 free-water step；waterwheel effective 关闭而 free water 开启的完整循环仍能领取免费水。
- 最终变更边界为 6 个生产文件、8 个测试文件和 6 个需求文档；tracked 代码差异全部位于 `xjskp-sync-multi-next`，未误改其他项目副本。
- 本次没有启动本地控制台、浏览器或账号，没有修改真实 profile 设置，也没有调用真实 `gs.waterwheel.skip/recv`。页面刷新持久化、真实视频桶基础领取和部分失败后的下一轮行为仍需用户当次明确授权。
- 既有 settings 乐观更新按整份对象事务处理；同账号多个设置并发保存的失败回滚/响应乱序是非 blocker 剩余风险。若未来处理，应单独设计 per-profile 串行、key-scoped rollback 或响应 generation，不能在本需求收尾阶段顺手重构。
- Frozen `spec.md`、`tasks.md` 保持不变；自动验收已完成，人工及真实账号验收继续保留为未执行状态。
