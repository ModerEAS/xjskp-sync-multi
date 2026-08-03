# 客户端格式化与基础索引实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans task-by-task.

**Goal:** 将 AST 输入转换为格式化源码、稳定的基础发现索引、字节范围 snippet 与 unresolved 清单。

**Architecture:** 新增纯函数 `buildBasicIndex({source, ast})`，只抽取字符串/静态成员表达式证据；发布构建回调把 `generated/` 写入 Task 4 原子发布 API。业务分类留给 Task 6。

## Constraints

- 只写副本 `client-analysis/tools`、三份任务记录和本计划；原目录 SHA256/Git 状态前后不变。
- Task 5 fixture 测试先行；不得执行真实 `game.js` 发布、创建真实 `versions` 或进入 Task 6。
- 生成项包含 `game.formatted.js`、controllers/dialogs/interfaces/config-tables/call-sites/unresolved JSON、`snippets/`；每项原始字节范围，snippet 文件名及 SHA256 稳定。
- 动态计算属性必须进入 unresolved；控制器、界面、接口、配置表去重、排序稳定。

### Task 5: 基础机器索引

**Files:** Create `src/indexer.mjs`, `src/snippets.mjs`, `test/indexer.test.mjs`; modify `package.json` only if adding a fixture test script is required; update acceptance/progress/notes.

1. 先新增 fixture：静态 `FooCtrl`、`PBarDlg`、`gs.usrLand.plantBatch`、`c_flower`、动态 `gs[name]`；测试公开 `buildBasicIndex` 输出排序去重、范围、unresolved 与稳定 snippet hash。
2. 运行 `node --test test/indexer.test.mjs`，预期因模块缺失失败。
3. 实现只读 AST 遍历和原始 source slice：所有 JSON 条目带 `name`、`start`、`end`；静态调用生成 call-site；`formatJavaScript(ast)` 写格式化文本；snippet 文件使用 SHA256 前缀和稳定内容。
4. 用 Task 4 `publishClientVersion` 的 fixture build 回调写全套 generated 产物，验证重新解析格式化代码。
5. 运行所有工具测试、源目录基线、diff check；F 中仅勾 Task5 已覆盖的基础产物项，更新 progress/notes，提交 `feat(analysis): add basic client indexes` 后停止。
