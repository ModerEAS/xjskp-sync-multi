# xjskp-sync-multi-next 安全副本与客户端源码解析

Status: Frozen
Date: 2026-07-16
Scope: 创建隔离副本、建立客户端源码解析流水线、按客户端实际业务形成开发说明文档

## 背景

当前 `xjskp-sync-multi` 已经采用每账号一个 Worker、进程模式兜底、集中日志和控制台管理，但只读性能分析仍发现控制面阻塞、状态与日志 I/O、重复游戏请求及批量接口利用不足等优化空间。

后续优化不能只依据现有自动化代码推测客户端行为。当前客户端 `370.0.22` 的 `game.js` 为约 9.24 MB 的单行压缩代码，虽然能够通过关键词定位接口，但缺少可重复生成的格式化源码、业务地图、交叉索引和面向后续开发任务的说明文档。

用户要求保留 `xjskp-sync-multi` 原目录不动，在独立副本中继续工作，并先把压缩客户端源码解析为可追溯的客户端业务知识基础。

## 已确认决策

1. 新副本目录命名为 `xjskp-sync-multi-next`。
2. 副本复制当前工作树中的程序、测试、客户端包和 `bin`，不使用只包含 Git 已提交状态的副本。
3. 明确排除 `runtime/`、`outputs/`、账号凭据、日志、状态文件和运行锁。
4. 原 `xjskp-sync-multi` 在整个需求中只读，不允许反向同步修改。
5. 新控制台默认端口使用 `43722`，避免与原包 `43721` 冲突。
6. 客户端采用“完整格式化 + 机器索引 + 客户端业务文档”的混合解析方案。
7. 解析依赖隔离在 `client-analysis/tools`，不加入自动化运行包生产依赖。
8. 文档首先按客户端实际业务组织；现有自动化覆盖情况和优化建议放在独立开发分析层。
9. 本需求不启动真实账号，不执行收益动作。

## 目标

### 目标 1：建立可验证的隔离副本

- 从当前 `xjskp-sync-multi` 实际文件状态创建副本。
- 生成复制清单，记录源 Git 提交、排除规则和复制前文件 SHA256。
- 在复制后及本需求结束前重新校验源目录，证明源文件未被本需求修改。
- 在副本中完成包名、发布目录名、默认端口和相关静态断言的身份隔离。

### 目标 2：建立版本化客户端解析流水线

- 读取 `work/latest-game-info.json` 与 `work/game-pkg-latest/tar/game.js`。
- 校验客户端版本、输入文件和 SHA256。
- 使用独立锁定依赖的 AST 工具解析 JavaScript。
- 生成格式化源码、控制器索引、界面索引、`gs.*` 接口索引、配置表索引、调用位置、稳定代码片段和未解析项清单。
- 每个客户端版本使用独立目录；同版本不同哈希禁止互相覆盖。
- 所有产物先写临时目录，验证完成后再发布并更新 `latest.json`。

### 目标 3：按客户端实际业务形成开发说明文档

- 以控制器、界面、接口命名空间、配置表、数据对象和调用关系共同建立客户端业务地图。
- 每个发现项必须进入某个客户端业务域或 `unclassified`，禁止静默丢失。
- 活动业务根据实际存在的 `Act*Ctrl`、`PAct*Dlg`、`gs.act*` 和 `c_act*` 分活动建档。
- 客户端事实文档不得以现有自动化模块为拆分依据。
- 自动化覆盖、差异和优化候选放在独立开发分析文档中，并引用客户端事实文档作为证据。

## 非目标

- 不修改 `xjskp-sync-multi` 的任何程序、测试、客户端包或运行数据。
- 不复制 `runtime`、`outputs` 或账号数据。
- 不在本需求中实施控制面缓存、状态写入、轮询去重、批量种植/浇水等性能优化。
- 不修复当前珍珠雇佣卡保留量 6 与 20 的业务基准冲突。
- 不把压缩客户端源码上传到外部分析服务。
- 不声称静态分析能够完整解析动态属性、运行时注入或所有混淆调用。
- 不启动 `43721` 或 `43722` 控制台，不验证真实账号行为。

## 总体架构

```text
xjskp-sync-multi (只读源)
        |
        | 安全复制：排除 runtime / outputs / 运行数据
        v
xjskp-sync-multi-next
        |
        +-- 原自动化程序与测试
        |
        +-- client-analysis/tools
        |      输入校验 -> AST 解析 -> 格式化 -> 索引 -> 业务地图
        |
        +-- client-analysis/versions/<appVersion>
        |      manifest + generated + generated-reports
        |
        +-- docs/client-business
        |      客户端事实层
        |
        +-- docs/development-analysis
               自动化对照与后续优化层
```

## 副本目录和隔离规则

### 复制范围

- 复制 `xjskp-sync-multi` 根目录的程序入口、说明文件和包配置。
- 复制 `work/` 中的程序、测试、脚本、客户端包和静态配置。
- 复制 `bin/`，保持后续便携包验证能力。

### 排除范围

- `runtime/`
- `outputs/`
- 任何 `*.log`、状态临时文件、任务锁和服务锁
- 账号与设置运行数据
- 复制过程自己的临时目录

### 源目录保护

- 复制前保存源文件相对路径、大小和 SHA256。
- 记录复制前 `git status --short -- xjskp-sync-multi`，用于识别原有未提交状态。
- 所有写入命令必须以 `xjskp-sync-multi-next` 为目标。
- 每个实现 Task 结束时重新计算源文件清单并与基线比较。
- 不能用“Git 工作树干净”作为验收条件，因为源目录当前已有用户改动；必须比较本需求开始前后的文件哈希和状态快照。

## 客户端解析工具

### 工具边界

- 工具位于 `xjskp-sync-multi-next/client-analysis/tools/`。
- 工具使用独立 `package.json` 和 `package-lock.json`。
- 使用 `acorn`、`acorn-walk` 和 `astring` 完成 ESTree 解析、遍历和格式化输出。
- 分析工具只在离线解析任务中运行，不被控制台、Worker 或自动化循环导入。
- Node.js 最低版本沿用项目约束：`>=22`。

### 输入

- `work/latest-game-info.json`
- `work/game-pkg-latest/tar/game.js`
- 需要交叉确认时读取 `work/game-pkg-latest/tar/modules.json`、`work/g-data.*.text` 和 `work/resources-config-*.json`

### 版本化输出

```text
client-analysis/
├─ tools/
├─ latest.json
└─ versions/
   └─ 370.0.22/
      ├─ manifest.json
      ├─ generated/
      │  ├─ game.formatted.js
      │  ├─ controllers.json
      │  ├─ dialogs.json
      │  ├─ interfaces.json
      │  ├─ config-tables.json
      │  ├─ call-sites.json
      │  ├─ business-map.json
      │  ├─ unresolved.json
      │  └─ snippets/
      └─ generated-reports/
         ├─ business-catalog.md
         └─ unclassified.md
```

`manifest.json` 至少记录：客户端版本、原始 `game.js` SHA256、输入大小、解析工具版本、生成时间、各产物 SHA256、发现项数量和未分类数量。

`generated-reports/` 只放可重复生成的机器目录和统计，禁止人工编辑。经过人工核验的客户端业务说明统一放在副本根目录的 `docs/client-business/`，解析工具不得覆盖该目录。

### 失败行为

- 版本、输入或哈希无法确认：失败退出，不创建正式版本目录。
- AST 解析失败：输出语法位置和错误类型，不生成伪完整索引。
- 同版本目录已存在但输入哈希不同：失败退出，要求显式使用区分后的版本标识。
- 发布前验证失败：删除本次临时目录，保留原 `latest.json` 和历史版本。
- 动态调用不能确认：写入 `unresolved.json` 并在限制文档中说明。

## 客户端业务地图

### 建图证据

业务域不能只依据名称前缀决定，至少综合以下证据：

- `*Ctrl` / `*Controller` 控制器
- `P*Dlg` 等界面与对话框
- `gs.<namespace>.*` 服务端接口
- `c_*` 配置表
- 控制器对接口、配置表和界面的引用
- 初始化、页面进入、刷新、定时器、红点和事件监听关系

当前正则侦察仅作为规模参考，发现约 476 个控制器标识、650 个界面标识、652 个 `gs.*` 接口和 277 个配置表标识。最终数量必须以 AST 和去噪后的解析清单为准。

### 客户端事实层

客户端事实文档放在：

```text
docs/client-business/
├─ 00-client-architecture/
├─ 01-platform-runtime/
├─ 02-account-assets-progression/
├─ 03-garden-and-cultivation/
├─ 04-flowers-art-market/
├─ 05-orders-tasks-story/
├─ 06-family-social-community/
├─ 07-collection-companions-zoo/
├─ 08-decoration-fashion-photo/
├─ 09-economy-shop-payment/
├─ 10-activities/
├─ 11-mini-games/
└─ 12-business-catalog/
```

以上为依据当前客户端标识得到的一级候选结构。正式目录必须在业务地图生成后复核，允许依据客户端证据合并、拆分或改名，但不得按现有自动化文件结构调整。

每个业务文档至少说明：

- 业务目标和客户端入口
- 主要控制器、界面和数据对象
- 读取的配置表
- 调用的 `gs.*` 接口及可识别参数
- 初始化、进入、刷新、操作和退出流程
- 定时器、红点、事件和跨业务依赖
- 对应稳定 snippet 和原始 `game.js` 字节范围
- 静态分析不能确认的内容

### 开发分析层

```text
docs/development-analysis/
├─ automation-coverage.md
├─ client-vs-automation.md
├─ optimization-candidates.md
└─ implementation-risks.md
```

开发分析层只能引用客户端事实层，不得反向改变客户端业务分类。

## 数据安全与版权边界

- 客户端源码和解析产物只保存在当前本地工作区。
- 不上传源码、代码片段或配置到外部服务。
- 文档以解释和索引为主，不在对话回复中复制大段客户端源码。
- 账号凭据、token、cookie 和真实运行状态不进入解析输入或文档。

## 测试策略

### 解析器 TDD

- 使用最小压缩 JavaScript fixture 覆盖控制器、界面、接口、配置表和调用关系。
- 覆盖普通字符串、模板字符串、计算属性、别名、嵌套调用和无法静态解析的表达式。
- 先确认缺失行为对应测试失败，再实现最小解析逻辑。
- 格式化产物必须能够再次通过 JavaScript 语法解析。

### 真实客户端验证

- 对 `370.0.22` 完成一次完整解析。
- 同一输入重复执行时，除生成时间字段外，生成文件哈希必须一致。
- 所有生成文档链接、snippet 和索引引用必须存在。
- 每个发现项必须有业务域或 `unclassified` 状态。
- 抽样核对核心域、活动域和平台域的控制器、界面、接口和配置关系。

### 原包不变验证

- 每个 Task 后比较源目录基线哈希。
- 比较源目录 Git 状态快照，新增差异必须为零。
- 不以副本测试通过代替源目录未修改证明。

## 现有基线与约束

- `npm run check` 在当前源工作树通过。
- 当前测试存在 6 个珍珠雇佣相关失败：实现保留量为 20，而相关测试仍按 6 张断言。
- 本需求不得通过修改珍珠代码或测试消除该既有失败。
- `game.js` 当前大小为 9,237,472 字节且为单行压缩文件。
- 完整 AST 解析可能消耗较多内存；实施时必须记录耗时和峰值内存，但分析工具资源占用不得影响运行包架构判断。

## 验收标准摘要

1. `xjskp-sync-multi-next` 安全创建且排除运行数据。
2. 原 `xjskp-sync-multi` 相对任务前基线没有新增变化。
3. 新副本身份与端口隔离完成。
4. 客户端解析工具依赖与生产依赖隔离。
5. `370.0.22` 格式化源码、机器索引、业务地图和限制清单生成成功。
6. 客户端文档按客户端实际业务组织，并能追溯到稳定 snippet 与原始字节范围。
7. 自动化对照与优化建议位于独立开发分析层。
8. 重复解析具备可重复性，解析失败不会破坏旧版本结果。
9. 不启动真实账号，不执行收益动作。

## 风险

- 当前源目录有大量未提交改动，复制和不变验证必须基于文件哈希而不是 Git clean 状态。
- 压缩代码中的动态属性和运行时注册可能无法完整恢复调用关系。
- AST 格式化后的源码可能显著增加仓库体积。
- 活动模块数量多且版本变化快，文档必须区分通用活动框架和具体版本活动。
- 解析得到的名称相似性不能单独作为业务归属证据。
- 当前珍珠测试基线不一致可能干扰全量测试结论，必须单独记录。

## 状态门禁

用户已于 2026-07-16 明确确认 `Frozen`。后续严格按 `tasks.md` 顺序执行，每次只执行一个 Task；Task 1 只建立源目录基线和安全副本，不进入身份隔离、解析依赖安装或业务优化。
