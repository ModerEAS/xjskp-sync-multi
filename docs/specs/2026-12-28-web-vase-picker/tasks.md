# 任务
- [x] T1：落盘本目录六份文档（Draft 起，引用用户授权后 Frozen）。
- [x] T2：先写/改测试（合成 fixture）：选项名称文本在前、保留项、无名称降级、artId/回显不回归；确认对旧实现失败。
- [x] T3：最小改 `work/system/public/app-queue-views-secondary.js` 的标签格式化与名称解析；不改后端、默认、规则、请求。
- [x] T4：跑针对性测试、`npm run typecheck`、改动文件 `node --check`、`npm run check`、`git diff --check`；更新 progress/acceptance/notes。

验收方式：合成 fixture 目标测试通过；门禁绿；git diff --check 无输出；无敏感信息与绝对路径写入交付。