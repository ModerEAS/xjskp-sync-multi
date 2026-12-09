# 任务拆分（WebUI 开关连锁：依赖声明表）

Status: Draft —— 本文所有 Task 都要等用户把 spec 改为 **Frozen** 之后才允许执行。
关联: spec.md

---

## 阶段 0：需要用户拍板的 2 件事（不阻塞批 1）

### T0-1 水车四选一的切法（对应 notes Q1）

- 现象（实测）：按用户措辞「跳过视频桶 × 自动收桶」切四格，其中两格**结果完全相同**（收桶关 × 跳过开 / 收桶关 × 跳过关 都是整条链不跑）。
- 选项 A（推荐）：**1 个总闸 + 1 个四选一**，四选一改按「跳过视频桶 × 领取水车视频奖励」切（4 格结果全不同，见 spec §5.2）。
- 选项 B：严格按「收桶 × 跳过」切四选一，接受其中两个选项效果相同（必须在选项文案里写明「两者无差别」）。
- 验收：用户选一个，写回 notes.md；spec §5.3 已按 A 写成示例，选 B 时只改 §5.3 文案。

### T0-2 两处 env 回退（fail-open）是否本轮一并收敛

- P0-2：`isWaterwheelVideoRewardEnabledForCycle` 在账号设置没表达意图时回退 `AUTO_CLAIM_VIDEO_SHARE`。
- P0-3：`claimConfiguredVideoShares` 在 env 总开关打开时追加 shareId 列表。
- 这两处属**执行侧**（dryrun），按 spec「执行侧一行不改」本轮不动；但用户可能认为「我关了它还在发请求」更严重。
- 选项 A（推荐）：本轮只登记，UI 上加「⚠ env 可覆盖」徽标；另开 spec 改执行侧。
- 选项 B：本轮顺带改执行侧（需 dryrun-integrator 单写权配合，超出本 spec 范围）。

---

## 阶段 1：声明表 + 后端收敛（零 UI 变化，行为必须等价）

### T1 新增 `work/system/setting-chain.mjs`

- 目标：把 spec §4.1 的 `SETTING_CHAIN` + `applySettingChain` + `getSettingChain` 落成代码。
- 硬约束：
  - 文件 ≤ 300 行；**只放纯函数与只读常量**（AGENTS §18.12：`let` / `new Map()` 缓存 / 工厂单例一律不搬）。
  - 不 import 任何会读磁盘的模块（与 `setting-availability.mjs` 同约束，避免 `profile-store` 循环依赖）。
  - 表里**不写默认值**（读 `profile-settings-defaults.mjs`）、**不写中文名**（读 availability / UI copy）。
  - 对外导出补 JSDoc 签名（AGENTS §18.11）。
- 验收：`npm run typecheck` 0 条新增；`node --check` 通过。

### T2 `work/system-setting-chain.test.mjs`（先写测试再写实现，TDD）

- 目标：spec §4.5 的 6 条断言。
- 必须覆盖：
  1. 键存在（表里每个 key 都在 38 键内）；
  2. 双向覆盖（38 个可见键至少被引用一次）；
  3. 无环无自引用；
  4. 幂等；
  5. force-off 生效且 `{parent:true, child:true}` 不被改写；
  6. 前端不自己猜（读 `work/system/public/*.js` 源码文本，断言不再有硬编码父键比较）。
- 验收：`bin\node\node.exe --test work/system-setting-chain.test.mjs` 全绿；**实现前必须红一次**。

### T3 后端 3 处手写跟随 → `applySettingChain`

- 目标：
  - `work/system/profile-settings-merge.mjs` 的 `normalizeProfileSettings`（累计档跟随）
  - `work/system/profile-settings-merge.mjs` 的 `mergeProfileSettings` 末尾（同上）
  - `work/automation-settings-normalize.mjs` 的 `normalizeProfileSettings`（逐字复制的同一段）
- 验收：`--test work/system-profile-store*.test.mjs work/system-profile-settings*.test.mjs work/inspect-garden-cycle*.test.mjs` 全绿（**证明行为等价**）；diff 净减少行数。
- 依赖：T1。

---

## 阶段 2：下发 + 前端只读表（禁用从 4 组扩到 10 组）

### T4 服务端下发 `settingChain`

- 目标：`work/system/server.mjs` 的 `GET /api/profiles` 响应加 `settingChain`（只加字段，向后兼容）。
- 验收：`--test work/system-server*.test.mjs work/system/setting-availability.test.mjs` 全绿；旧前端忽略该字段仍正常。

### T5 前端存 + 读表

- 目标：
  - `work/system/public/app-refresh.js`：`state.settingChain = profilesData?.settingChain || state.settingChain || []`
  - `work/system/public/app-settings-view.js`：`dependencyBlocked` 的 3 个写死 if → 读表
  - `work/system/public/app-queue-views.js`：`videoBucketSkipDisabled` 写死判断 → 读表
  - `work/system/public/app-queue-views-status.js`：`autoCompleteDisabled` 写死判断 → 读表
- 验收：`--test work/system-public-app*.test.mjs` 全绿（同步断言，**不允许删断言**）。

### T6 缺的 6 组补禁用 + 写明原因

- 目标：邮件 / 团队订单 / 花架 / 材料商城×3 六组父子关系在界面上灰显，且灰显控件带 `data-chain-reason`（例：「父开关 xxx 关闭时本项无效」）。
- 验收：人工 M4 / M5 两条（spec §7.2）。

---

## 阶段 3：水车卡四选一（改动最敏感，单独一批）

### T7 `PROFILE_SETTINGS_CONTROL_IDS` 支持一键多控件（补登记 4 个 radio id）

- 现状已支持数组（`experienceGuardMode` 是现成先例），本 Task 只是登记，不改框架。
- 验收：`--test work/system-ui-copy.test.mjs`（如需改断言则同步）。

### T8 水车卡：2 个 checkbox → 1 个总闸 + 4 个 radio

- 目标：`work/system/public/queue-dashboard-cards-common.js` 改结构；保留 `waterwheelBucketReceiveToggle` 这个 id（被映射表与测试引用），移除 `waterwheelVideoBucketSkipToggle` / `waterwheelVideoRewardToggle` 两个 checkbox。
- 验收：DOM 里只有 1 个 checkbox + 4 个 radio；`--test work/system-queue-dashboard-cards.test.mjs` 全绿（同步断言）。

### T9 change handler：一次提交两个键，只弹 1 个 toast

- 目标：`work/system/public/app-settings-change-handler.js` 用 `setting-chain` 里 `options[].patch` 提交。
- 验收：人工 M2。

### T10 样式 `.queue-radio-group`

- 目标：`work/system/public/styles-queue-cards.css` 新增约 20 行，紧邻现有 `.waterwheel-video-bucket-skip-switch`。
- 验收：`--test work/system-queue-dashboard-cards.test.mjs` 的样式断言（如被锁）。

### T11 `buildWaterwheelQueueView` 增加 `videoBucketMode` + 前置文案字段 + 「本轮预计」

- 验收：人工 M1 / M3。

---

## 阶段 4：默认值与「是否已实机验证」上界面

### T12 `setting-availability.mjs` 加 `verified` 事实字段

- 目标：兑现 AGENTS §18.2「界面必须能看出默认开还是关、以及是否已实机验证」。
- 硬约束：**不新增设置键**，只在现有 38 条记录上加字段。
- 验收：`--test work/system/setting-availability.test.mjs` 全绿（同步断言）。

### T13 卡片渲染两个徽标（默认值 / 已验证）

- 验收：38 键逐项与 `DEFAULT_PROFILE_SETTINGS` 一致（一条测试断言）。

### T14 修正与实际相反的注释与文案

- 范围：`work/system/public/app-ui-copy.js`（「看视频奖励 7 个开关默认全关」实为全开）、`profile-settings-transaction-utils.js`（4 处默认值注释）、`queue-dashboard-cards-secondary.js`（花架自动选标签「默认开启」与状态文案「默认关闭」自相矛盾）。
- 验收：diff **不含** `if` / `===` / `??` 的逻辑变更（用 `git diff` 人工核对）。

---

## 顺序与依赖

~~~
T0-1(用户) ─┐
T0-2(用户) ─┼─> T1 ─> T2 ─> T3 ─> T4 ─> T5 ─> T6 ─> T7 ─> T8 ─> T9 ─> T10 ─> T11 ─> T12 ─> T13 ─> T14
            └──────────────────────────────────────────────────────────────────────────────────────┘
~~~

- T0-1 / T0-2 不阻塞 T1–T3（模型层先把「未定」做成数据字段）。
- T8 / T9 / T10 / T11 都改同一条水车链路，**必须串行**，不要并行写。
- 每批完成后立刻更新 `progress.md` 与 `acceptance.md`。
