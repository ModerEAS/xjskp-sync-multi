# 基线解析加固：缺包引用数据时必须报错，不许按 token 猜

Status: Frozen
日期：2026-12-09
授权：用户明确「你整就行」（承接 2026-12-09 夜间巡检 notes 的建议项，任务板 task-2）

## 1. 背景

`work/static-config-path.mjs` 解析"当前基线配置"的规则是：优先用当前游戏包引用的那份
`g-data.<token>.text`，如果**找不到**，就退化成"把 token 当数字取最大"。

token 是随机十六进制，与新旧无关。2026-12-09 夜间巡检中，`work/` 里 9 份历史数据，
`fe15e`（token 值 1040734）胜出，而它远早于 522.0.8：只有 270 张表，真实基线是 355 张表。
控制台因此把 13 条 `missing-field:c_item.name1` 当成"数据不兼容"，界面红了。

当时的处置只是**补数据**（把真实的 `7eb77` 与 `resources-config-f80f3.json` 放进 `work/`），
"猜"的代码还在，下次再缺一份就会重播同样的假失败。

## 2. 目标

1. 包引用**可解析**但本地缺那份文件时，解析必须显式失败，报告"期望哪个文件"，不再退回 token 猜测。
2. 包引用**不可解析**（没有 modules.json / 没有 resources-config / 没有对应资源项）时，保留既有
   token 兜底，避免打断历史场景与单元测试。
3. 严格模式只开启在**数据基线/审计链路**（同步服务解析历史基线处），不改业务模块的默认配置解析，
   把影响面限制在出问题的那条链路上。

## 3. 非目标

- 不改 9 份历史 `g-data.*.text` 的存在与内容；
- 不改 `findLatestStaticConfigFile` 的既有返回语义（业务默认值仍走原逻辑）；
- 不引入网络下载（缺文件只报错，由人来补）。

## 4. 方案

```
describePackageReferencedStaticConfig(dir, fs)
  ├─ { status: "resolved", fileName }           包引用已解析且文件存在
  ├─ { status: "missing",  fileName }           包引用已解析但文件不存在
  └─ { status: "unknown" }                      无法从包推导引用（无 modules.json 等）

requirePackageReferencedStaticConfigFile(dir, fs)   // 严格解析
  ├─ resolved → fileName
  ├─ missing  → throw STATIC_CONFIG_PACKAGE_REFERENCE_MISSING（消息含期望文件名与目录）
  └─ unknown  → 退回 findLatestStaticConfigFile（既有 token 兜底）

findLatestStaticConfigPath({ ..., strictPackageReference: true })
  └─ 无 active release / active data bundle 时改用严格解析

game-data-sync-service.mjs
  ├─ readCurrentActive()      fallback 分支用严格解析（已包在 try/catch 内）
  └─ resolveLegacyBaseline()  用严格解析；缺基线时抛 GAME_DATA_BASELINE_MISSING
```

## 5. 验收标准（摘要）

- 包引用缺失 → 严格解析报错，错误码与消息可读；宽松解析行为不变（向后兼容）；
- 包引用存在 → 严格/宽松都返回该文件；
- 无包引用信息 → 严格模式也不报错，退回 token 兜底；
- 数据同步服务在"包引用缺失"时报 `GAME_DATA_BASELINE_MISSING`，且不注册任何陈旧基线；
- 既有 static-config-path / data-candidate / sync-service / 兼容门测试全绿。
