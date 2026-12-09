# 类型检查门禁（TypeScript 只检查、不产出）

Status: **Frozen**（2026-12-09 用户确认：「那就先用这种模式」——采用 JSDoc + tsc --noEmit 只检查不产出；无 .ts 文件、无产物）

## 1. 背景

2026-12-09 一天内把 35 个超大业务文件拆成单职责模块，过程中出现 **7 次同一类事故**：
代码搬到新模块后，函数体内**按名字调用**的其它函数在新作用域不存在，运行到那一行才 ReferenceError。

实例（全部由测试或扫描器抓到，没有一个是看代码看出来的）：
formatDateTime / fs / path / GameWs / formatGoldCount / normalizeFlowerRackTargetArtId / isSafeNonNegativeInteger。

这类问题在**编译期可查**。当前项目零依赖、纯 ESM 直接运行，没有任何静态检查，只能靠跑测试发现。

用户原话：
> 「这正好是 no-undef / tsc --noEmit 最擅长的事，而且一行运行代码都不用改」（同意方向）
> 「我不追求零依赖……但是我觉得直接用 ts 也不是事情，但是得规划好现在的项目结构」（要求先规划）
> 「这些考虑好了才是开始改成 ts 的前提」（确认前不动工）

## 2. 目标

1. 在**不改变运行方式**的前提下，获得编译期符号检查：
   - node work/xxx.mjs 仍然直接跑；
   - 没有构建步骤、没有产物文件；
   - 绿色包、测试路径、控制台前端全部不动。
2. 把「找不到名字 / 找不到模块 / 没有该导出」这三类错误变成**提交前失败**。
3. 从第一天起就是有效门禁（不要求 17 万行全部类型干净）。

## 3. 非目标

- **不做**全库类型标注（那是几个月的事，且与本次要解决的问题无关）；
- **不做** .ts 文件迁移；
- **不做**打包/构建流程改造；
- **不改**任何业务逻辑、默认值、请求行为；
- **不追求** tsc 全绿（隐式 any、类型不匹配一律不进门槛）。

## 4. 核心决策（已定，需用户确认）

### D1 代码形态：JSDoc + checkJs，**没有 .ts 文件**

类型用 JSDoc 注释写在原 .mjs 文件里，tsc 以 noEmit 模式只检查不产出。

理由：
- 一旦引入 .ts → 编译产物，就会出现「src 是真相、work 是产物」的两份真相；
- 本项目今天刚被「两处默认值不一致」坑过三次，**两份真相是同一类病且更隐蔽**；
- 绿色包直接打包 work/*.mjs 原文件，产物必须落地在 work/，路径冲突无解；
- 没有构建步骤是这个项目的优点，不该为类型检查放弃它。

### D2 目录布局

    work/                       不动。业务代码 + 测试，保持 .mjs，进绿色包
      *.mjs  *.test.mjs
      system/                   控制台后端（保持 .mjs）
        public/                 前端静态文件（保持 .js）
      fixtures/                 测试夹具

    tools/                    【新增】开发期工具，永不进绿色包
      typecheck.mjs             包装 tsc：过滤错误码 + 对比基线 + 人话输出
      typecheck-baseline.json   现有错误基线（只许减少）
      check-all.mjs             取代 package.json 里那条巨型 check 单行链

    types/                    【新增】只放 .d.ts（全局类型、第三方模块声明）

    tsconfig.json             【新增】allowJs + checkJs + noEmit
    node_modules/             【新增】.gitignore，只在开发机
    package-lock.json         【新增】提交，锁死 typescript 版本

### D3 检查范围：只守三类错误码

| 错误码 | 含义 | 对应今天的事故 |
| --- | --- | --- |
| TS2304 | Cannot find name | formatDateTime / fs / path / GameWs 等 |
| TS2307 | Cannot find module | 搬迁后 import 路径写错 |
| TS2724 | has no exported member named | 重导出漏名字 |

其余全部忽略（统计但不出错），包括隐式 any、类型不匹配、找不到属性。

### D4 强度：基线化「只许减少，不许增加」

第一次跑出多少条就记多少条进基线。之后：
- 新增一条 → 门禁失败；
- 减少不报错（自动提示可以更新基线）。

### D5 版本策略：**锁死** typescript 版本

类型检查器行为随版本变化，升级一次可能冒出几百条新错误，会把门禁变成噪音源。
升级必须单独一次做，并同步更新基线。

### D6 接入点

- package.json 的 check 调用 tools/check-all.mjs（含 node --check 全量 + typecheck）；
- AGENTS.md §18.6「契约与打包门禁」增加第 5 项：类型门禁必须绿；
- 每小时巡检提示词增加一条：门禁红必须当轮修掉或派单。

## 5. 明确不做的

- 不把 work/*.mjs 改名为 .ts；
- 不新建 src/ 目录（将来若要开这个口子，必须另立 spec 并配套「产物防手改」三道防呆）；
- 不因为 tsc 报错就改业务逻辑（JSDoc 补注释即可；真发现 bug 只记录，走正常修复流程）；
- 不纳入 node_modules 类型检查（skipLibCheck: true）。

## 6. 风险

| 风险 | 说明 | 缓解 |
| --- | --- | --- |
| 首次跑喷几千条 | 17 万行零类型代码 | 只守 3 类错误码 + 基线化 |
| 动态写法误报 | syncValue?.a?.b?.c 大量可选链、动态 import() | 只守 2304/2307/2724，属性类一律忽略 |
| 前端脚本误报 | work/system/public/*.js 是浏览器全局脚本，无 import | 单独决定是否纳入（见待决 Q7） |
| 检查变慢 | 535 个文件 | 实测；必要时只检查改动文件 + 全量做 CI 式周检 |
| 代理不遵守 | 新增门禁可能被绕过 | 塞进 check + 巡检提示词 |

## 7. 验收（不可降低）

**把今天 7 个真实事故逐一还原成故障态，检查器必须全部抓到。7/7 才算这条路成立。**

还原方法示例：删掉 automation-errors.mjs 里 formatDateTime 的 import，
跑 tools/typecheck.mjs，必须报 TS2304 Cannot find name 'formatDateTime'。

