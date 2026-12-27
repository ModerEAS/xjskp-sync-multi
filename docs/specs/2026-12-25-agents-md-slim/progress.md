# 进度记录

## 2026-12-25 · AGENTS.md 拆分执行

- **当前 Task**：T1–T5 本轮一起完成。
- **用户确认**：「拆一下吧，我觉得agents.md里要有最关键的部分的提示词，其他的部分根据需要用一种严厉的方式去让agent去读就行了，只要别漏读就好」。
- **已修改文件**：`AGENTS.md`（重写并精简）。
- **已新增文件**：
  - `docs/guides/README.md`、`workflow.md`、`automation.md`、`safety.md`、`code-gates.md`、`splitting.md`
  - `docs/specs/2026-12-25-agents-md-slim/spec.md`、`tasks.md`、`acceptance.md`、`progress.md`、`notes.md`
  - `plan.md` 为本任务此前已有，本次追加执行记录。
- **已运行命令**：
  - `git show HEAD:AGENTS.md`（只读，拆分前基准：856 行 / 42,566 字节）
  - 自定义 Node 只读核对：新旧体积、原行内代码片段与标题覆盖、全部相对 Markdown 链接
  - `npm run check`（最终 exit 0；语法 732 文件通过；类型门禁致命 0 处 / 基线 0 条）
- **测试结果**：全部门禁通过；纯文档任务，未改代码，未运行额外业务测试或实机。
- **当前结论**：主文件 15,460 字节 / 90 行（−63.7% / −89.5%），5 本按需手册 + 索引；强制阅读纪律与旧章节对照已落地；没有自动 commit/push。
- **下一步**：请用户抽查新的 `AGENTS.md` 和手册；后续真实任务按 §0 留下「已读手册」回执；可选再做链接/体积自动检查。
