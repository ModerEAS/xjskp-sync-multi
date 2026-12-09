# 验收标准（WebUI 开关连锁：依赖声明表）

Status: Draft（**当前无任何实现，全部为「待验证」**；本轮只做只读侦察 + 方案）

---

## 一、自动验收

| # | 命令 | 标准 | 当前状态 |
|---|---|---|---|
| A1 | `bin\node\node.exe --test work/system-setting-chain.test.mjs` | 6 条断言全绿；**实现前必须红一次**（TDD） | 待验证（文件未创建） |
| A2 | `--test work/system-profile-store*.test.mjs work/system-profile-settings*.test.mjs work/inspect-garden-cycle*.test.mjs` | 批 1（T3）后仍全绿 ⇒ 证明「等价替换」 | 待验证 |
| A3 | `--test work/system-queue-dashboard-cards.test.mjs work/system-queue-dashboard-view.test.mjs work/system-public-app.test.mjs work/system-ui-copy.test.mjs` | 批 3 后全绿；**只允许按新结构改写断言，不允许删断言** | 待验证 |
| A4 | `node --check` 所有改动的 `.js` / `.mjs` | 全过 | 待验证 |
| A4b | `npm run typecheck`（AGENTS §18.11） | **0 条新增**（基线当前 0，任何一条新增即失败） | 待验证 |
| A5 | 38 键不变 | `DEFAULT_PROFILE_SETTINGS` 键集合与顺序 diff 为空 | 待验证 |
| A6 | 依赖不变 | `package.json` 未改（spec 非目标） | 待验证 |
| A7 | 文件规模 | 新增 `setting-chain.mjs` ≤ 300 行；每个改动文件增量 ≤ +60 行 | 待验证 |
| A8 | 执行侧未动 | `git diff --stat work/inspect-garden-dryrun.mjs work/waterwheel-state.mjs work/video-reward.mjs` 为空 | 待验证 |

---

## 二、人工验收（浏览器）

| # | 步骤 | 期望 | 当前状态 |
|---|---|---|---|
| M1 | 控制台 → 队列看板 → 水车卡 | 1 个总闸 checkbox + 1 个「视频桶怎么处理」四选一 + 常驻前置说明；两个旧 checkbox 消失 | 待验证 |
| M2 | 依次点 4 个选项 | 每次只弹 **1 个** toast；刷新后选项与账号设置一致；无中间态回跳 | 待验证 |
| M3 | 关闭总闸 | 四选一整组灰显不可选；重新打开后选项恢复可点且原值未被改写 | 待验证 |
| M4 | 「邮件附件自动领取」卡 | 「领取前检查经验保护」在父开关关闭时灰显，并写明原因 | 待验证 |
| M5 | 「团队订单」设置区 | 「元宝续次数放行」在「49/99 组团触发放行」关闭时灰显，并写明原因 | 待验证 |
| M6 | 全页 | 浏览器控制台无报错；样式与现有卡片一致（无新主题、无布局跳动） | 待验证 |
| M7 | 材料商城卡 | 三个控件都带「env 可覆盖」标注（P1-7） | 待验证 |
| M8 | 任一卡片 | 每个开关旁能看出「默认开/默认关」与「已实机验证/未验证」两个徽标 | 待验证 |

---

## 三、必须同时满足的「不变式」

1. **默认值不变**：38 键默认值与 `work/system/profile-settings-defaults.mjs` 的 `DEFAULT_PROFILE_SETTINGS` 完全一致（本方案只改呈现与归一化位置）。
2. **执行侧不变**：`work/inspect-garden-dryrun.mjs` / `work/*-state.mjs` 的行为一行不改；P0-2 / P0-3 两处 fail-open 属执行侧，本轮只登记不改（要改另开 spec）。
3. **禁用不回退**：现有 4 组已生效的父子禁用必须保留（批 2 是「从 4 组扩到 10 组」，不是重写）。
4. **不谎报**：任何未实机验证的收益数字必须标「约 / 未实机验证」。
5. **不跑 once、不连账号**：本 spec 全部验收都是纯函数单测 + DOM 快照，不需要实机。
6. **单分支无工作树**（AGENTS §18.10）：全程只在 main 上，不建分支、不建 worktree。

---

## 四、本轮（只读侦察）已完成的部分

| 项 | 状态 | 证据 |
|---|---|---|
| 38 键三处登记表一致性 | **已完成**：38/38 逐项相等（键集合 + 顺序） | 脚本比对：`DEFAULT_PROFILE_SETTINGS` / `SETTING_AVAILABILITY` / `PROFILE_SETTINGS_CANONICAL_KEYS` |
| 两处归一化结果一致性 | **已完成**：`normalizeProfileSettings` 39 字段逐项相等 | `work/automation-settings-normalize.mjs` vs `work/system/profile-settings-merge.mjs` |
| 父子关系全量盘点 | **已完成**：10 组（4 组已禁用 / 6 组未做） | spec §2.2 |
| 互斥 / 复合盘点 | **已完成**：3 组（含 1 组已是 radio 先例） | spec §2.3 |
| 共享配额与顺序 | **已完成**：3 组 | spec §2.4 |
| 横切闸门 | **已完成**：2 个（经验保护、每日上限）；**修正旧 spec 把每日上限当子项的结论** | spec §2.5 / §9 |
| 运行时门（账号设置开 ≠ 在跑） | **已完成**：5 类 | spec §2.6 |
| 水车「跳过视频桶 × 自动收桶」四格实测 | **已完成**：四格只有 3 种不同结果 | spec §5.1 |
| 水车「跳过视频桶 × 领取视频奖励」四格 | **已完成**：四格结果全不同 | spec §5.2 |
| 依赖声明表 schema | **已完成**（方案，未落代码） | spec §4.1 |
| 护栏测试方案 | **已完成**（6 条断言，未写测试文件） | spec §4.5 |
| 默认值/文案漂移清单 | **已完成**：约 20 处（`grep` 实测） | spec §3 P2-11 |
| 任何实现 | **未做**（Draft 阶段禁止改业务代码） | — |
| 实机验证 | **未做**（本 spec 无需实机） | — |

---

## 五、未验证 / 不承诺

- 「每桶 3–7 水滴」来自配置区间，未在本轮重新实解 `g_WaterWheel` 配置；UI 文案一律用「约」。
- 「share(9) 每天上限 6 次」引自 `work/share-quota.mjs` 注释里的实解值，本轮未复核配置表。
- `work/inspect-garden-dryrun.mjs` 正在被 dryrun-integrator 独占维护，本轮只按**函数名 / 日志字符串**引用，不保证行号。