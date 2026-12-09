# WebUI 开关「连锁关系」审计 + 统一依赖声明表方案

Status: Draft（只读侦察 + 方案；**本轮未修改任何业务代码**）
日期: 2026-12-09
执行: 子代理 `switch-chain-spec`
范围: `work/system/setting-availability.mjs`（38 条接线登记）、`work/system/public/*.js`、
`work/system/profile-settings-*.mjs`、`work/automation-settings-*.mjs`、`work/*-state.mjs`、
`work/inspect-garden-dryrun.mjs`（只读检索，按函数名定位）
约束: 未改代码、未 git add/commit、未建分支/工作树、未跑 once、未连账号、未启停服务

> 行号说明：`work/inspect-garden-dryrun.mjs` 正在被 dryrun-integrator 独占维护，行号会漂。
> 本文对它的引用一律用**函数名 / 日志字符串**定位，不写行号。其它文件行号以本轮快照为准。

---

## 0. 一句话结论

控制台上 38 个开关之间的连锁关系，目前是**散落在多个文件里靠手写 `if` 拼出来的**：
10 组父子关系里，界面真正做了灰显的只有 **4 组**；同一个「累计签到档跟随签到主开关」在后端写了 **3 遍**、
执行侧又写了 1 遍、前端再写 1 遍（共 5 处）；另外 **6 组关系在界面上完全没有表达**
（能点、点了写进文件、但永远不生效）。所以用户会看到「父开关关了、子开关还能点」和「界面显示开、实际不生效」。

解法不是继续补 `if`，而是**一张依赖声明表**（`work/system/setting-chain.mjs`）：
后端用同一张表做归一化、前端用同一张表画禁用与文案，服务端像现在下发「接线登记」一样把这张表下发。
新增一条关系 = 只改 1 个地方，护栏测试保证「表里说的」和「代码干的」一致。
水车那组按用户要求做成单选组——但**实测数据表明它天然是「1 个总闸 + 1 个四选一」，不是纯四选一**（见 §5）。

---

## 1. 背景与目标

### 1.1 背景（用户原话）

> 没觉得很拧巴？现在视频桶到底是跳过还是不跳过？要不要你整理一下 WebUI？至少每个功能之间的连锁要考虑清楚吧？

后续追加要求里，用户点名两个已知案例：
1. **累计签到档跟随签到主开关**（已做，但做法是 toast 拦截 + 后端强制，交互不闭环）；
2. **团队订单两个保护开关有父子关系**（未做任何标注）。

### 1.2 目标

1. 把全部连锁/互斥/跟随/横切关系**列全**，每条都带代码证据（文件 + 符号名）；
2. 给出**一份声明表**，让 UI 与后端读同一份事实（不是两套逻辑各自漂移）；
3. 用「四选一单选组」的思路处理水车那组，并说清它实际有几种不同结果；
4. 给出**最小改动方案**（不新增设置键、不新增依赖、不引框架）与验收方式。

### 1.3 非目标

- **不改任何执行侧行为**：`inspect-garden-dryrun.mjs`、`waterwheel-state.mjs`、`video-reward.mjs`、
  `*-state.mjs` 的行为一行不改；本方案只收敛「账号设置的读取口径」与「界面的呈现/禁用」。
- **不新增、不删除、不改名任何设置键**（`DEFAULT_PROFILE_SETTINGS` 的 38 键保持原样）。
- **不评价「该不该这么默认」**（默认值策略属 `docs/specs/2026-12-08-default-skip-audit/`）。
- 不引入前端框架、不引入构建步骤，沿用 vanilla JS + 现有卡片样式。
- 不在本轮实现（Status: Draft，等用户确认后改 Frozen 才开工）。

---

## 2. 现状：38 个开关，6 类连锁关系

### 2.1 口径核对（本轮实测，不是估算）

```
DEFAULT_PROFILE_SETTINGS            38 键   work/system/profile-settings-defaults.mjs
SETTING_AVAILABILITY                38 条   work/system/setting-availability.mjs（wired 全 true）
PROFILE_SETTINGS_CANONICAL_KEYS     38 键   work/system/public/profile-settings-transaction-utils.js
PROFILE_SETTINGS_CONTROL_IDS        38 键 / 39 控件   work/system/public/app-ui-copy.js（1 键 ↔ 1 控件，仅
                                              experienceGuardMode 一键两 radio）
三者顺序与内容 100% 相等（脚本逐项比对通过）
```

> 旧 spec 写的是「31 个键」「8 direct + 6 conditional」，本轮复核为 **38 键**、**8 direct + 7 conditional**
> （`experience-settlement-iface.mjs` 的 `CONDITIONAL_EXPERIENCE_IFACES` 含 `gs.mail.pick` 与
> `gs.mail.pickOneKey` 两条）。见 §9。

### 2.2 关系一：父子 / 从属（10 组）

定义：**父关闭时，子开关的取值失去意义**。其中「跟随」= 后端会强制改写子的落盘值；「从属」= 只影响语义，不改值。

| # | 子键 | 父键 | 后端是否强制 | 前端是否禁用 | 证据 |
|---|---|---|---|---|---|
| 1 | `skipWaterwheelVideoBuckets` | `autoReceiveWaterwheelBuckets` | 是（`waterwheel-state.mjs` `autoReceiveEnabled && …`） | **是，但写了两处** | `app-settings-view.js` `dependencyBlocked`；`app-queue-views.js` `videoBucketSkipDisabled` |
| 2 | `cyclicStoryOnlyHighestExperienceOrder` | `autoSubmitCyclicStoryOrders` | 否（父关时整条不跑） | 是 | `app-settings-view.js` `dependencyBlocked`；`cyclic-story-view.js` `onlyHighestExperienceDisabled` |
| 3 | `autoCompleteCyclicNoteHighestRewardTask` | `autoHandleCyclicNote` | 否 | **是，但也写了两处** | `app-settings-view.js` `dependencyBlocked`；`app-queue-views-status.js` `autoCompleteDisabled` |
| 4 | `claimSignGradeReward` | `claimDailySignReward` | **是，写了 3 处**（+执行侧 1 处） | 否，只 toast 拦截 | 见 §2.7 |
| 5 | `mailClaimRespectExperienceGuard` | `claimMailRewards` | 否 | **否（缺）** | `claimMailRewards` 默认 false、保护默认 true ⇒ 默认状态下「保护开着但永不生效」 |
| 6 | `teamOrderPaidRenewProtectionEnabled` | `teamOrderTriggerProtectionEnabled` | 否 | **否（缺）** | 父=保护（默认 true）⇒ 团队单永不触发 ⇒ 付费续开永不发生；见 `resident-board.mjs` `teamOrderReady` |
| 7 | `flowerRackAutoSelectTargetArt` | `flowerRackTargetArtId` | 否（父非 null 时自动选被跳过） | **否（缺）** | `flower-rack-target-art-cycle.mjs` `pickDefaultTargetArtId`：`configuredArtId` 非空 ⇒ 完全尊重用户选择 |
| 8 | `materialShopRefreshWindowStart` | `materialShopMidnightRefreshEnabled` | 否 | **否（缺）** | `automation-settings-readers` → dryrun `getMaterialShopMidnightRefreshOptions` |
| 9 | `materialShopRefreshMaxCostYuanbao` | `materialShopMidnightRefreshEnabled` | 否 | **否（缺）** | 同上 |
| 10 | `experienceGuardThresholdPercent` | `experienceGuardMode` | **是**（follow ⇒ 阈值按 0） | 是 | `experience-settlement-threshold.mjs` `resolveExperienceGuardThresholdPercent`；`queue-dashboard-card-experience-guard.js` `thresholdIgnored` |

结论：**10 组里只有 4 组（#1/#2/#3/#10）在界面上真的禁用了，6 组没做**（#4 只做了「事后 toast 拉回」，
不是禁用）；其中 #1 与 #3 各自被前端**写了两遍**（设置面板一处 + 卡片视图一处）。

### 2.3 关系二：互斥 / 复合（3 组）

| # | 控件 | 键 | 现状 | 问题 |
|---|---|---|---|---|
| 11 | 水车两个并列 checkbox | `skipWaterwheelVideoBuckets` × `claimWaterwheelVideoReward` | 两个独立 `if` 分支（`app-settings-change-handler.js`） | 用户以为互斥，实际是 4 种真实不同结果，**且其中两格会卡死整条领取链** |
| 12 | 顾客订单 3 个收益 checkbox | `customerOrderFlowerCurrencyRewardReleaseMask`（0..7 掩码） | change handler 里手算位运算 | 掩码=0 时整张卡 `blocked`；无等价数字回显 |
| 13 | 等级布防 2 选 1 | `experienceGuardMode`（protect/follow） | **已做成 radio 单选组**（`queue-dashboard-card-experience-guard.js`）+ 一键两控件（`PROFILE_SETTINGS_CONTROL_IDS` 允许数组） | 无问题，**这正是本方案要复用的现成范式** |

> #13 的存在很关键：它证明「1 控件 ↔ 多键 / 1 键 ↔ 多控件」的框架**已经有了**
> （`app-settings-view.js` 的 `controlIds = Array.isArray(...) ? ... : [...]`，
> `app-profile-settings.js` 的 `getControlIdsForSettingKeys` 已支持数组）。
> 所以水车改单选组**不需要新框架**，只需要一张映射表 + 一次提交多键。

### 2.4 关系三：共享配额与顺序（3 组）

| # | 组 | 共享什么 | 后果 |
|---|---|---|---|
| 14 | `claimLevelSysReward` + `claimRoadGrowReward` | `level-reward-state.mjs` `DEFAULT_MAX_CLAIMS_PER_ROUND = 5` | 两个都开时一轮最多 5 次请求，谁先谁后决定谁能领到 |
| 15 | `claimTaskWeekReward` + `claimRoadGrowBoxReward` | `task-extra-state.mjs` 同样 5/轮，且**强制顺序**：周活跃 → 重读账本 → 宝箱 | 顺序写在 `task-extra-state.mjs` 注释里（"第一阶段/第二阶段"），UI 完全没有表达 |
| 16 | 全部 `gs.usr.share` 入口 | `VIDEO_SHARE_CLAIM_CACHE`（60s 最小间隔）+ `checkVideoShareQuota`（`c_share.limit` 日额度） | 水车 share(9) 的 A 路径与 A+ 路径抢同一个缓存；额度用尽后 A+ 只打日志不发请求 |

> 这三条都不是「谁错了」，而是「用户看不见」：界面上 5 个开关彼此独立的样子，
> 实际共享额度、有强制顺序。属 P2（呈现即可，不改行为）。

### 2.5 关系四：横切闸门（2 个）

| # | 闸 | 影响面 | 问题 |
|---|---|---|---|
| 17 | `experienceGuardMode` + `experienceGuardThresholdPercent` | **8 个 direct + 7 个 conditional** 经验接口全停/放行（`experience-settlement-iface.mjs`） | 界面把它当独立卡片，其它卡片 0 处「受它约束」提示 |
| 18 | `residentOrderDailyTarget`（每日完成上限） | **交花单（普通/丝绸/建材）全停，视频单照领** | 旧 spec 把它标成「#16 自动提交居民订单的子项」——**这是错的**：`order-actions.mjs` `getAutoSubmitOrderActions` 里 `dailyTarget.reached` 在**特殊单（丝绸/建材）**分支就先短路了，与「自动提交居民订单」开关无关。见 §9 |

### 2.6 关系五：运行时门（「账号设置开」≠「真的在跑」）

| # | 模块 | 账号设置之外的额外前提 | 是否在界面体现 |
|---|---|---|---|
| 19 | 水车 | `AUTO_HANDLE_WATERWHEEL` ≠ "0"；**花园需要补种** 且 **水滴 < 阈值**；或处于 22:30–24:00 临期窗口 | 仅状态行一句 `reasonText`，前置条件完全不可见 |
| 20 | 团队订单 | `AUTO_HANDLE_TEAM_ORDERS` ≠ "0"；`capability.ready`（配置 160 行 × duration 50 × maxOrderNum 160 × refreshPerSecond 4 + 4 个 schema 字段齐全）；**且双倍金币剩余 > 3 分钟** | 已做三态文案（未放行 / 已放行 / 已放行但仍强制保护）✓ |
| 21 | 材料商城 | **3 个 env 优先级高于账号设置**：`AUTO_REFRESH_MATERIAL_SHOP_BEFORE_MIDNIGHT`、`MATERIAL_SHOP_REFRESH_WINDOW_START`、`MATERIAL_SHOP_REFRESH_MAX_COST_YUANBAO` | 未标注 ⇒ 设了 env 后 UI 显示的值就是假的 |
| 22 | 花笺集芳 | `AUTO_HANDLE_CYCLIC_NOTE` ≠ "0"（`getCyclicNoteNaturalCompletionSetting` 里 `enabled = configured && runtime`） | 未标注 |
| 23 | 花架 / 珍珠 / 花升级 / 公会社地 / 土地 / 浇水 / 加速 | **没有账号总开关**，只有 `AUTO_*` env（默认开） | 珍珠卡只有「保留量」，花架卡只有「上架花艺」——看起来像坏了，其实是 env 层 |

> 这一类正是用户抱怨「界面显示开、实际不生效」的主因：**账号设置只是投票，不是开关**。

### 2.7 现状实现分布（这是「零散 disabled 堆出来」的直接证据）

同一个「累计签到档跟随签到主开关」写了 **5 遍**（后端 3 遍 + 执行侧 1 遍 + 前端 1 遍）：

| 位置 | 写法 |
|---|---|
| `work/system/profile-settings-merge.mjs` `normalizeProfileSettings` | `claimSignGradeReward: settings?.claimDailySignReward === true && settings?.claimSignGradeReward !== false` |
| `work/system/profile-settings-merge.mjs` `mergeProfileSettings` 写入路径末尾 | `if (settings.claimDailySignReward !== true) settings.claimSignGradeReward = false;` |
| `work/automation-settings-normalize.mjs` `normalizeProfileSettings`（dryrun 侧） | 同第一处，逐字复制 |
| `work/sign-claim.mjs` `resolveSignSettings` | `claimSignGradeReward: daily && settings?.claimSignGradeReward !== false` |
| `work/system/public/app-settings-change-handler.js` | 打开时检查父开关，不满足就 `checked = false` + `showToast` |

其它关系同理：#1 与 #3 在前端也被写了两遍（设置面板一处 + 卡片视图一处）。
10 组父子关系里：4 组已灰显（#1/#2/#3/#10）、1 组只做事后拉回（#4）、**5 组完全没阻止（#5–#9）**。

---

## 3. 问题清单

### P0（会误导决策 / 会卡死收益）

| # | 问题 | 证据 | 后果 |
|---|---|---|---|
| P0-1 | 水车「跳过视频桶」与「领取水车视频奖励」两个并列 checkbox 暗示互斥，实际是叠加且**两格卡死整条链** | §5 + `waterwheel-state.mjs` 状态机：`skip=关 && nextBucketIsVideo` ⇒ `reason=next-bucket-video-retained` ⇒ `canReceive=false` ⇒ 领取循环 `planned` 为空直接 break | 用户以为「只领奖励更保守」，实际基础水滴 0 且当天整条水车领取停摆 |
| P0-2 | 关闭水车视频奖励后，**A+ 路径仍可能因 env 回退而发请求** | `inspect-garden-dryrun.mjs` `isWaterwheelVideoRewardEnabledForCycle`：先判断账号设置，不满足就 `return isVideoShareEnabled()`（不区分「用户显式关」与「没配过」） | 用户显式关闭 ≠ 关闭 |
| P0-3 | 关闭水车视频奖励后，**A 路径仍可能因 env 追加 shareId 列表而发请求** | `claimConfiguredVideoShares` 里 `if (isVideoShareEnabled()) { getLegacyShareIdTargets() … targets.push({ source: "env" }) }` | 同上，两条路径两个机制 |
| P0-4 | 邮件「领取前检查经验保护」默认开，但「邮件自动领取」默认关 ⇒ 默认状态下永久无效 | 两个默认值：`claimMailRewards: false` / `mailClaimRespectExperienceGuard: true` | 界面显示「开」，实际没有任何动作 |

### P1（用户能点到无效操作）

P1-5 #5 / #6 / #7 / #8 / #9 五组父子关系**前端完全不做禁用**，父关闭时子仍可点，点了写进文件但永不生效。
P1-6 #4 累计签到档：父关时点得下去，靠 change handler 事后 `checked=false` + toast 拉回；若事务层重放/多标签页，仍可能出现「界面勾上、文件里是 false」。
P1-7 材料商城 3 项：env 可静默覆盖账号设置，界面完全不标注（fail-open，与「用户显式选择」语义冲突）。
P1-8 团队订单「元宝续次数放行」可在「49/99 触发放行」关闭时被打开（默认就是这状态）——用户看到两个都「开」，实际第二个永远不会发生。

### P2（呈现缺失，不改行为）

P2-9 共享配额（#14/#15）与强制顺序（#15）在界面无表达。
P2-10 横切闸门（#17 经验保护、#18 每日上限）在其它 12 张卡片上无任何提示。
P2-11 「默认值」与「是否已实机验证」只能从注释里读，且注释已经漂移：
`app-ui-copy.js` 写「看视频奖励 7 个开关（默认全关）」，实际默认全开；
`profile-settings-transaction-utils.js` 4 处「默认关闭/默认开启」与实际全反；
`queue-dashboard-cards-secondary.js` 花架自动选标的「默认开启」与状态文案「默认关闭」自相矛盾。
P2-12 珍珠 / 花架等 5 个模块「没有账号总开关」这件事界面没说。

---

## 4. 目标模型：一张依赖声明表同时驱动 UI 与后端

### 4.1 表的 schema（新文件 `work/system/setting-chain.mjs`）

纯数据 + 纯函数，**不碰磁盘、不依赖 `profile-store`**（避免循环依赖，与
`work/system/setting-availability.mjs` 同一套约束：`profile-store.mjs` 会 import 它）。

```js
export const SETTING_CHAIN = [
  // ── 父子 / 跟随 ──
  {
    id: "waterwheel-skip-follows-receive",
    kind: "parent-child",
    child: "skipWaterwheelVideoBuckets",
    parent: "autoReceiveWaterwheelBuckets",
    whenParentOff: "force-off",   // force-off = 归一化强制 false；disable-only = 只灰显
    ui: "done",                   // done / missing / wrong  ← 现状事实，供审计与进度跟踪
    note: "父关 ⇒ 整条链不跑，子值无意义",
  },
  // 其余 9 组（#2..#10）同构

  // ── 互斥 / 复合 ──
  {
    id: "waterwheel-video-bucket-mode",
    kind: "exclusive",
    keys: ["skipWaterwheelVideoBuckets", "claimWaterwheelVideoReward"],
    options: [
      { id: "mode-skip-only",   label: "跳过视频，只拿基础水滴", patch: { skipWaterwheelVideoBuckets: true,  claimWaterwheelVideoReward: false } },
      { id: "mode-skip-reward", label: "跳过视频 + 另领视频奖励", patch: { skipWaterwheelVideoBuckets: true,  claimWaterwheelVideoReward: true  } },
      { id: "mode-keep-only",   label: "保留视频桶，什么都不领", patch: { skipWaterwheelVideoBuckets: false, claimWaterwheelVideoReward: false } },
      { id: "mode-keep-reward", label: "保留视频桶，但照领视频奖励", patch: { skipWaterwheelVideoBuckets: false, claimWaterwheelVideoReward: true  } },
    ],
    singlePatch: true,            // 一次事务提交两个键，只弹 1 个 toast
  },
  {
    id: "customer-order-reward-mask",
    kind: "mask",
    key: "customerOrderFlowerCurrencyRewardReleaseMask",
    bits: [{ bit: 1, label: "收益 1" }, { bit: 2, label: "收益 2" }, { bit: 4, label: "收益 3" }],
    warnWhenZero: "放行 0 档会让整张顾客订单卡 blocked",
  },

  // ── 共享配额 / 顺序 ──
  { id: "level-reward-shared-quota", kind: "shared-quota", keys: ["claimLevelSysReward", "claimRoadGrowReward"], maxPerRound: 5 },
  { id: "task-extra-shared-quota",   kind: "shared-quota", keys: ["claimTaskWeekReward", "claimRoadGrowBoxReward"], maxPerRound: 5, order: ["claimTaskWeekReward", "claimRoadGrowBoxReward"] },

  // ── 横切 ──
  { id: "experience-guard-crosscut", kind: "crosscut", gateKeys: ["experienceGuardMode", "experienceGuardThresholdPercent"], affects: [/* 15 个接口 */] },

  // ── 运行时门（账号设置开 ≠ 在跑） ──
  { id: "waterwheel-runtime", kind: "runtime-gate", keys: ["autoReceiveWaterwheelBuckets", "skipWaterwheelVideoBuckets"], envKey: "AUTO_HANDLE_WATERWHEEL", extra: "需要补种且水滴低于阈值；22:30 后强制跳过视频桶" },
  { id: "material-shop-env-override", kind: "runtime-gate", keys: ["materialShopMidnightRefreshEnabled", "materialShopRefreshWindowStart", "materialShopRefreshMaxCostYuanbao"], envKey: "AUTO_REFRESH_MATERIAL_SHOP_BEFORE_MIDNIGHT", note: "env 优先于账号设置" },
  // 团队订单 / 花笺集芳 / 各无总开关模块同理

  // ── 跨卡前置 ──
  { id: "double-gold-prereq", kind: "cross-prereq", key: "claimDoubleGoldVideo", enables: ["花架收款与上架", "团队单 49/99 放行"], note: "界面跨 3 张卡，关掉等于那两处停摆" },
];
```

**关键设计约束（都是硬要求）：**

1. **表里不写默认值**。默认值唯一事实来源仍是 `DEFAULT_PROFILE_SETTINGS`，
   前后端都从那里读；表只描述「关系」。这样不会出现第三处默认值。
2. **表里不写 key 的中文名**。文案唯一事实来源是 `setting-availability.mjs` 的 `label`
   与 `app-ui-copy.js` 的控件文案；表只引用 key。
3. **`ui` 字段是「现状事实」，不是配置**：它登记「这个关系现在界面做没做」，
   和 `setting-availability.mjs` 的 `wired` 同一角色——护栏测试能让它自动变红。
4. **`verified`（是否已实机验证）是新增的**事实字段，落在 `setting-availability.mjs` 的条目上
   （**不是**新的设置键），用来兑现用户 §18.2 的「界面必须能看出是否已实机验证」。

### 4.2 后端怎么用

```js
// work/system/setting-chain.mjs
export function applySettingChain(settings) { /* 纯函数、幂等：按 parent-child 强制子值 */ }
export function getSettingChain() { /* 可安全 JSON 序列化的副本 */ }
```

接入点只有 2 处，且都是**等价替换**（行为不变，用现有测试证明）：

| 文件 | 现有代码 | 改成 |
|---|---|---|
| `work/system/profile-settings-merge.mjs` `normalizeProfileSettings` | 手写 `claimSignGradeReward: daily && …` | `return applySettingChain({ ...original })` |
| `work/system/profile-settings-merge.mjs` `mergeProfileSettings` 末尾 | `if (daily !== true) grade = false;` | 同上 |
| `work/automation-settings-normalize.mjs` `normalizeProfileSettings` | 逐字复制的同一段 | 同上 |

`work/sign-claim.mjs` 的 `resolveSignSettings` 属于**执行侧**，本轮不动（它自带 fail-closed 语义，
且被 `sign-claim.test.mjs` 锁死）；只在 chain 表里登记「这里也有一份，后续统一」。

### 4.3 前端怎么用（不自己猜）

完全复用现有 `setting-availability` 的管道，只加一个字段：

```
work/system/server.mjs          GET /api/profiles  →  { …, settingAvailability, settingChain }
work/system/public/app-refresh.js   state.settingChain = profilesData?.settingChain || state.settingChain || []
work/system/public/app-settings-view.js  disabled 由 chain 推导（替换写死的 3 个 if）
work/system/public/app-queue-views.js    disabled 由 chain 推导（替换写死的 2 处）
```

`applyProfileSettingsControlStates` 的新逻辑（伪代码，**净减少行数**）：

```js
const blocked = new Map(
  (state.settingChain || [])
    .filter((r) => r.kind === "parent-child" && r.whenParentOff !== "disable-only")
    .filter((r) => settings?.[r.parent] === false)
    .map((r) => [r.child, r]),
);
// …control.disabled = !canMutate || blocked.has(key) || customerRewardBlocked || unwiredBlocked
```

好处：**新增一组父子关系 = 只改 1 个文件（`setting-chain.mjs`）**，
前端与后端同时生效，不需要再在 3 个地方各写一遍。

### 4.4 与现有两份登记表的分工（避免三张表打架）

| 表 | 回答什么 | 唯一事实 | 谁消费 |
|---|---|---|---|
| `setting-availability.mjs`（已有） | 「这个开关**接线通没通**」「**实机验证过没**」 | `wired` / `verified` | 服务端下发 → 前端灰显 + 徽标；`profile-store` 强制未接线键为 false |
| `profile-settings-defaults.mjs`（已有） | 「默认值是开还是关」 | `DEFAULT_PROFILE_SETTINGS` | 前后端都读它 |
| `setting-chain.mjs`（**新增**） | 「开关之间**谁管谁**、谁能点、一次改几个键、有没有运行时门」 | `SETTING_CHAIN` | 服务端归一化 + 下发 → 前端禁用/文案 |

三张表**互不复制内容**：chain 不写默认值（读 defaults）、不写文案（读 availability/UI copy）。

### 4.5 护栏测试（这是「机器保证」，不是纪律）

新增 `work/system-setting-chain.test.mjs`，6 条断言：

1. **键存在**：`SETTING_CHAIN` 里出现的每个 key 都在 `DEFAULT_PROFILE_SETTINGS` 内（反之不要求，允许无关键）。
2. **双向覆盖**：38 个可见键至少被某条关系引用一次（漏登记即红）。
3. **无环无自引用**：`parent-child` 的 parent ≠ child，且按 parent → child 建图无环。
4. **幂等**：`applySettingChain(applySettingChain(x)) === applySettingChain(x)`。
5. **强制生效**：对每条 `whenParentOff === "force-off"` 的关系，
   `applySettingChain({ [parent]: false, [child]: true })[child] === false`；
   且 `{ [parent]: true, [child]: true }` 不被改写。
6. **前端不自己猜**：读 `work/system/public/*.js` 源码文本，
   断言不再出现 `skipWaterwheelVideoBuckets` / `cyclicStoryOnlyHighestExperienceOrder` /
   `autoCompleteCyclicNoteHighestRewardTask` 的**硬编码父键比较**（形如
   `key === "…" && … === false`）——与 `setting-availability.test.mjs` 用源码文本证明
   「前端消费服务端事实」同一手法。

> 这条测试的价值：任何人想「临时加个 if 先跑起来」，测试立刻红，逼着把关系写进表。

---

## 5. 水车那组：四选一该怎么切（用户点名的部分）

### 5.1 先回答「跳过视频桶 × 自动收桶」到底有几种结果

用户要求「跳过视频桶 × 自动收桶」用四选一整理。按代码实测，这四格**只有 3 种不同结果**：

| 自动收桶 `autoReceiveWaterwheelBuckets` | 跳过视频桶 `skipWaterwheelVideoBuckets` | 自动化实际行为 | 每桶基础水滴 |
|---|---|---|---|
| 开 | 开 | 视频桶 `skip` + `recv`；普通桶 `recv` | 3–7 |
| 开 | 关 | 遇到视频桶 ⇒ `next-bucket-video-retained` ⇒ `canReceive=false` ⇒ 领取循环直接 `break` | **0，且当轮整条领取链停摆** |
| 关 | 开 | 整条链不跑（`waterwheelReceiveSkip reason=profile-setting-disabled`） | 0 |
| 关 | 关 | **与上一格完全一致** | 0 |

⇒ 硬做四选一会出现**两个选项效果相同**——这本身就是新的「界面与实际不符」。
正确的形态是 **「1 个总闸 + 1 个四选一」**。

### 5.2 真正需要四选一的是「跳过视频桶 × 领取水车视频奖励」

这四格才是**互不相同**的真实结果（`claimWaterwheelVideoReward` 走通用分享循环 share(9)，与水桶无关）：

| 跳过视频桶 | 领取水车视频奖励 | 自动化实际行为 | 净得 | 副作用 |
|---|---|---|---|---|
| 开 | 开（**默认状态**） | 视频桶 skip+recv；通用分享循环另外领 share(9) | 基础 3–7 + 30×≤6/日 | A+ 与 A 抢同一 60s 节流缓存，A+ 大概率被跳过 |
| 开 | 关 | 视频桶 skip+recv；不发 share(9) | 基础 3–7 | 无 |
| 关 | 开 | 视频桶整桶保留 ⇒ 领取链停摆；share(9) 照领 | 0 基础 + 30×≤6/日 | **整条水车领取停摆**，只能等 22:30 临期窗口 |
| 关 | 关 | 同上且 share(9) 也不发 | 0 | 损失最大 |

**关键事实（用户最需要知道的一句）**：关闭「跳过视频桶」**并不会**变成「看视频拿 30」，
而是「什么都不做，并把后面所有普通桶一起卡住」。
而且 22:30–24:00 临期窗口里，状态机会把它**强制当成跳过**
（`waterwheel-state.mjs`：`skipVideoBucketsEnabled = autoReceiveEnabled && (configuredSkip || forceReceive)`）。
所以「不跳过」这个状态在自动化里几乎不存在，只有「白天停摆」一种后果。

### 5.3 推荐的控件形态

```
┌─ 水车水滴 ────────────────────────────────────────────── [状态徽标] ─┐
│ [✓] 自动收桶（总闸）                                                 │
│     前置：需要有补种的土地组，且种植前水滴低于阈值                   │
│          22:30–24:00 临期窗口会强制跳过视频桶（不受下面选择影响）     │
│                                                                     │
│     视频桶怎么处理？（四选一；改这一处会同时改两个设置，只弹 1 次提示）│
│     (•) 跳过视频，只拿基础水滴            ≈ 6 桶 × 3–7 ≈ 18–42 水滴  │
│     ( ) 跳过视频 + 另领视频奖励           ＋ share(9) 30 × ≤6  ≈ 180+  │
│         ⚠ 会把 share(9) 与 skip+recv 连发，客户端从不这么做           │
│     ( ) 保留视频桶，什么都不领            ⚠ 会卡住后面所有普通桶      │
│     ( ) 保留视频桶，但照领视频奖励        0 基础 + 30 × ≤6            │
│         ⚠ 同上，领取链会停摆                                         │
│                                                                     │
│ 本轮：今日已领 3/60 桶　下一桶 #7（视频桶）　今日剩余额度 57         │
└─────────────────────────────────────────────────────────────────────┘
```

要点：
- 总闸关闭 ⇒ 整组单选**灰显不可选**（与 #1/#2/#3 现有禁用行为一致，不回退）；
- 一次提交 `{ skipWaterwheelVideoBuckets, claimWaterwheelVideoReward }`，**只弹 1 个 toast**，
  避免两次事务、两次提示、中间态；
- 收益文案统一带「约」，并在气泡里注明「按配置区间估算」，数据缺失显示 `-` 不猜；
- 「前置」那句必须常驻——它解释了 90% 的「为什么没在领」。

---

## 6. 最小改动方案（分 4 批，每批 ≤ 8 文件）

不新增设置键、不新增依赖、不引框架。每批可独立验收、独立回滚。

### 批 1：声明表 + 后端收敛（零 UI 变化，可闭环验证）

| 文件 | 改动 | 规模 |
|---|---|---|
| `work/system/setting-chain.mjs`（新增） | 表 + `applySettingChain` + `getSettingChain` | 新增 ~150 行（≤300 ✓） |
| `work/system-setting-chain.test.mjs`（新增） | §4.5 的 6 条断言 | 新增 ~180 行 |
| `work/system/profile-settings-merge.mjs` | 2 处手写跟随 → `applySettingChain` | 净 -2 行 |
| `work/automation-settings-normalize.mjs` | 1 处逐字复制 → `applySettingChain` | 净 -1 行 |

验收：现有 `system-profile-store*.test.mjs`、`system-profile-settings-*.test.mjs`、
`inspect-garden-cycle*.test.mjs` 全绿（**证明行为等价**），新增 chain 测试全绿。

### 批 2：下发 + 前端只读表（禁用从 4 组变 10 组）

| 文件 | 改动 |
|---|---|
| `work/system/server.mjs` | `/api/profiles` 响应加 `settingChain`（+1 字段，向后兼容） |
| `work/system/public/app-refresh.js` | 存 `state.settingChain` |
| `work/system/public/app-settings-view.js` | `dependencyBlocked` 的 3 个写死 if → 读表 |
| `work/system/public/app-queue-views.js` | `videoBucketSkipDisabled` 的写死判断 → 读表 |
| `work/system/public/app-queue-views-status.js` | `autoCompleteDisabled` 的写死判断 → 读表 |
| `work/system-setting-chain.test.mjs` | 补「前端不自己猜」的源码断言 |
| `work/system-public-app.test.mjs` 等 | 同步断言 |

验收：10 组父子关系全部灰显正确；现有测试同步更新（**只按新结构改写，不允许删断言**）。

### 批 3：水车卡四选一（改动最敏感，单独一批）

| 文件 | 改动 |
|---|---|
| `work/system/public/queue-dashboard-cards-common.js` | 水车卡 2 个 checkbox → 1 个总闸 + 4 个 radio |
| `work/system/public/app-ui-copy.js` | `PROFILE_SETTINGS_CONTROL_IDS` 支持一键多控件（已支持数组，补登记 4 个 radio id） |
| `work/system/public/app-settings-change-handler.js` | 一次提交两键，只弹 1 个 toast |
| `work/system/public/app-queue-views.js` | `buildWaterwheelQueueView` 增加 `videoBucketMode` 与前置文案字段 |
| `work/system/public/styles-queue-cards.css` | `.queue-radio-group`（约 20 行，紧邻现有 `.waterwheel-video-bucket-skip-switch`） |
| `work/system-queue-dashboard-cards.test.mjs` | 241/250 行的控件断言 |
| `work/system-queue-dashboard-view.test.mjs` | 234-303 行的控件与文案断言 |
| `work/system-public-app.test.mjs` | 90/138/217/222/229/233 行的映射与文案断言 |

验收：见 §7。

### 批 4：默认值与「是否已实机验证」上界面（消除 §3 P2-11 的漂移）

| 文件 | 改动 |
|---|---|
| `work/system/setting-availability.mjs` | 每条记录加 `verified: false`（不新增键，只加事实字段） |
| `work/system/public/app-queue-views.js` / `app-queue-views-secondary.js` | 卡片上渲染「默认开/默认关」「已验证/未验证」两个徽标 |
| `work/system/public/app-ui-copy.js`、`profile-settings-transaction-utils.js`、`queue-dashboard-cards-secondary.js` | 修正与实际相反的注释与文案（**只改文案，不改逻辑**） |

验收：徽标与 `DEFAULT_PROFILE_SETTINGS` 逐项一致（用一条测试断言 38 键）；
diff 里不含 `if` / `===` / `??` 的逻辑变更。

### 6.1 打包与门禁：本 spec **不需要**改 `package-green.mjs` / `package.json`

两条实测结论（本轮核对过源码）：

1. **新文件会自动进绿色包**：`work/system/package-green.mjs` 的 `buildPackagePlan`
   对 `work/system/` 目录用 `discoverRelativeFiles` **全量递归扫描**（只有 `.tmp` 与 `*.test.mjs` 被排除），
   所以新增 `work/system/setting-chain.mjs` 不需要登记 `WORK_FILES`（`WORK_FILES` 只管 `work/` 根目录的 .mjs）。
   新增的测试文件 `work/system-setting-chain.test.mjs` 落在 `work/` 根且不在 `WORK_FILES` 里，**不会被打进包**。
2. **本 spec 不触发 AGENTS §18.6 的 5 项门禁**：那 5 项针对「会发请求的新接口」；
   `setting-chain.mjs` 是纯数据 + 纯函数，一个请求都不发，也不碰 `automation-game-contract.mjs`
   / `experience-settlement.mjs`。
3. **本轮铁律禁止改 `package.json`**，所以 `npm run check` 里**不会**加 `node --check work/system/setting-chain.mjs`。
   这是一个已知缺口：新模块的语法检查只靠 `npm run typecheck`（§18.11，已覆盖 TS2304/TS2307 等 6 个致命码）
   与手跑 `node --check`。若用户要求补进 `check`，需另开任务（改 `package.json` 属现行铁律禁区）。

---

## 7. 验收方式

### 7.1 自动验收

| # | 命令 | 期望 |
|---|---|---|
| A1 | `bin\node\node.exe --test work/system-setting-chain.test.mjs` | 6 条断言全绿；**先红后绿**（TDD） |
| A2 | `--test work/system-profile-store*.test.mjs work/system-profile-settings*.test.mjs` | 批 1 后仍全绿（证明行为等价） |
| A3 | `--test work/system-queue-dashboard-cards.test.mjs work/system-queue-dashboard-view.test.mjs work/system-public-app.test.mjs work/system-ui-copy.test.mjs` | 批 3 后全绿（只改断言，不删断言） |
| A4 | `node --check` 所有改动的 `.js` / `.mjs` | 全过 |
| A4b | `npm run typecheck`（AGENTS §18.11 类型门禁） | **0 条新增**（基线当前是 0，任何一条新增即失败）。批 1 新建 `work/system/setting-chain.mjs` 必须补JSDoc 签名 |
| A5 | 38 键不变 | `DEFAULT_PROFILE_SETTINGS` 键集合与顺序 diff 为空 |
| A6 | 依赖不变 | `package.json` 未改（本轮**不允许**动它，见铁律 4） |
| A7 | 文件规模 | 新增 `setting-chain.mjs` ≤ 300 行；每个改动文件增量 ≤ +60 行 |

### 7.2 人工验收（浏览器）

| # | 步骤 | 期望 |
|---|---|---|
| M1 | 打开控制台 → 队列看板 → 水车卡 | 1 个总闸 checkbox + 1 个「视频桶怎么处理」四选一 + 前置说明行；两个旧 checkbox 消失 |
| M2 | 依次点 4 个选项 | 每次只弹 **1 个** toast；刷新后选项与账号设置一致；无中间态回跳 |
| M3 | 关闭总闸 | 四选一整组灰显不可选；再打开总闸，选项恢复可点且值未被改写 |
| M4 | 打开「邮件」卡 | 「领取前检查经验保护」在「邮件自动领取」关闭时灰显，并写明原因 |
| M5 | 打开「团队订单」 | 「元宝续次数放行」在「49/99 组团触发放行」关闭时灰显，并写明原因 |
| M6 | 全页 | 控制台无报错；样式与现有卡片一致（无新主题、无布局跳动） |

### 7.3 必须同时满足的不变式

1. **默认值不变**：38 键默认值与 `DEFAULT_PROFILE_SETTINGS` 完全一致（本方案只改呈现与归一化位置）。
2. **执行侧不变**：`inspect-garden-dryrun.mjs` / `*-state.mjs` 的行为一行不改；
   P0-2 / P0-3 两处 fail-open 属执行侧，**本轮只登记不改**（要改需另开 spec）。
3. **禁用不回退**：现有 4 组已生效的父子禁用必须保留（批 2 是「从 4 组扩到 10 组」，不是重写）。
4. **不谎报**：任何未实机验证的收益数字必须标「约 / 未实机验证」。
5. **不跑 once、不连账号**：本轮与后续实现都不需要实机；测试全部是纯函数 + DOM 快照。

---

## 8. 风险与非目标

| 风险 | 影响 | 缓解 |
|---|---|---|
| 批 2 会让 6 组「原来能点」的开关变成灰显 | 用户可能以为功能坏了 | 灰显必须带 `title`/`data-reason` 写「父开关 xxx 关闭时本项无效」；progres 记录前后对比截图 |
| 一次提交两个键可能一成一败 | 账号设置出现意外中间态 | 走同一 `updateProfileSettings` patch（现有事务层已支持 CAS + 冲突回显）；失败强制重新拉服务端回显 |
| dryrun 正在被独占维护，行号会漂 | 文档引用失效 | 本文已改为按函数名引用；实现时用符号名 grep |
| 批 1 的「等价替换」若语义不严格等价 | 会静默改行为 | 先写测试：把现网 3 处手写逻辑与 `applySettingChain` 对 38 键 × 全布尔组合做**穷举比对**（2^38 不可行，退化为「对每条关系做 2 键 × 4 组合」，即 10 组 × 4 = 40 个用例） |
| 用户可能认为「四选一」应该严格按「收桶 × 跳过」切 | 与用户措辞不一致 | §5.1 用实测数据说明「那两格结果相同」，把选择权交给用户（见 notes Q1） |
| 新建 `setting-chain.mjs` 时按名字调用其它函数 → `ReferenceError`（AGENTS §18.11 记录过 **7 次**同类事故） | 跑到那一行才炸 | 新建模块只放纯函数与只读常量（§18.12 硬规矩：模块级可变状态一律留在主文件）；写完立刻 `npm run typecheck`（15 秒） |
| 「等价替换」若语义不严格等价 | 会静默改行为 | 见上表「等价替换」一行 + `npm run typecheck` 双保险 |

非目标：不改默认值策略、不改执行侧、不新增设置键、不改 `package.json` / `package-green.mjs`。

---

## 9. 本轮复核：修正的三处旧结论

按 AGENTS §18.8「推翻旧结论要明确说出来」，逐条列：

| 旧结论（本目录上一版 spec） | 实际 | 证据 |
|---|---|---|
| 「31 个设置键」 | **38 个** | `DEFAULT_PROFILE_SETTINGS` 38 键；`SETTING_AVAILABILITY` 38 条；`PROFILE_SETTINGS_CANONICAL_KEYS` 38 键，三者逐项相等 |
| 「8 direct + 6 conditional 经验接口」 | **8 direct + 7 conditional** | `experience-settlement-iface.mjs`: `CONDITIONAL_EXPERIENCE_IFACES` 含 `gs.mail.pick` 与 `gs.mail.pickOneKey` |
| 「每日完成上限（`residentOrderDailyTarget`）是自动提交居民订单的子项（★B 父项 #16）」 | **是横切闸门**：`order-actions.mjs` `getAutoSubmitOrderActions` 里 `dailyTarget.reached` 在特殊单（丝绸/建材）就短路，与居民订单开关无关；且视频单照领 | `order-actions.mjs` 的 `dailyTarget.reached` 两处分支 |
| 「UI 只做了 3 处从属禁用」 | **4 处**（另有经验保护阈值在 follow 模式被禁用） | `queue-dashboard-card-experience-guard.js` `thresholdIgnored` → 输入框 `disabled` |

上一版 spec 的**水车取证（客户端 `PWaterWheelAdDlg` 二选一逻辑）与四种组合的行为推导仍然成立**，
本轮已吸收进 §5，并从「仅供参考」升级为「UI 文案必须遵守的事实」。

---

## 10. 下一步

1. 等用户回答 notes.md 的 Q1–Q3（尤其 Q1：水车四选一的切法）；
2. 用户确认后把 Status 改为 `Frozen`，按 §6 批 1 → 批 4 顺序做，**每批单独验收**；
3. 批 1 完成后即可让 dryrun-integrator 复用同一张表（它读写同一批 `*-state.mjs`），
   避免两条线各自实现父子关系。
4. **每个批次的开工自检**（AGENTS §18.11 / §18.12）：先跑 `npm run typecheck`（15 秒），
   再动手写文件；新模块只允许纯函数 / 类定义 / 只读常量，`let`／`new Map()` 缓存／工厂单例
   **一律留在主文件**，需要搬必须先改成显式传参（那是行为改造，不是搬迁）。
