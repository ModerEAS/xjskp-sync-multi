# 验收
- [x] A1 新模块导出且无外部依赖；错误投影不输出任意 message/stack/cause/path/body。
- [x] A2 巡检文本和 --json 含合成哨兵日志时不出现哨兵、日志路径、目录名、原始 err 或 detail；数字/状态仍可读。
- [x] A3 版本查询 HTTP 503、坏 JSON、网络异常、选择档案失败均仅输出固定 category/code；成功只输出允许的公开版本字段。
- [x] A4 停止请求读取坏 JSON 时 console.error 不含合成账号目录/文件名/原始 message；返回的 reason/profileId 契约保持不变。
- [x] A5 针对性测试 19/19 通过；node --check 8 个文件通过；npm run typecheck 退出 0（无 TS 错误）。

验证记录（2026-12-28）：
- `node --test work/safe-operator-output.test.mjs work/automation-stop.test.mjs work/official-game-info.test.mjs`：退出 0，tests 19/pass 19/fail 0。
- `npm run typecheck`：退出 0。
- 八个新增或修改源码/测试逐个 `node --check`：退出 0。
未运行全量测试、npm run check 或实机；本轮改动不涉及实机与网络。

## Lead独立复核（2026-12-28）
- 三组目标测试与既有停止收尾相邻两文件均复跑通过（19/19及8/8）；`npm run check` exit0，语法检查756文件通过、类型门禁致命0（基线0）；`git diff --check -- work` exit0。
- 仅针对修改边界，未声称全仓全量业务测试全部通过；真实日志残留清理、其它CLI原始错误面尚未在本批修改。

