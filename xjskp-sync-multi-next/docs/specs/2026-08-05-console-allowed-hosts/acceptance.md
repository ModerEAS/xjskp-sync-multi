# 验收标准

## 自动验收

| 编号 | 验收项 | 结果 | 备注 |
|---|---|---|---|
| A1 | system-settings-store 写入后可读、内容正确 | 已通过 | system-system-settings-store.test.mjs |
| A2 | system-settings-store 覆盖写正确（以最新为准） | 已通过 | system-system-settings-store.test.mjs |
| A3 | system-settings-store 空/损坏文件读取返回默认值不抛错 | 已通过 | system-system-settings-store.test.mjs |
| A4 | guard 未设置白名单时 CGN Host 拒绝（403） | 已通过 | system-local-request-guard.test.mjs |
| A5 | guard 调用 setAllowedHosts 后对应 Host 立即放行 | 已通过 | system-local-request-guard.test.mjs |
| A6 | guard 再次 setAllowedHosts([]) 后恢复拒绝 | 已通过 | system-local-request-guard.test.mjs |
| A7 | GET /api/system/settings 返回当前白名单 | 已通过 | system-server.test.mjs「saves allowed hosts and applies them without a restart」内覆盖 |
| A8 | POST /api/system/settings 保存后新 Host 立即放行（同一进程，无需重启） | 已通过 | system-server.test.mjs 302 行用例 |
| A9 | POST 非法输入（如越界 IP、坏格式）返回 400 且不落盘 | 已通过 | system-server.test.mjs 330 行用例 |
| A10 | 服务重启后从 system.json 加载白名单并生效 | 已通过 | system-server.test.mjs 351 行用例 |
| A11 | 未配置任何白名单时节点小宝地址访问返回 403 | 已通过 | system-server.test.mjs 234 行用例（rejects invalid Host before API） |
| A12 | 前端 view 模块解析/格式化 Host 列表正确 | 已通过 | allowed-hosts-view.test.mjs 5/5 |

## 人工验收

| 编号 | 验收项 | 结果 | 备注 |
|---|---|---|---|
| M1 | 本机打开控制台可见「远程访问设置」按钮，点击展开内嵌面板（非弹窗） | 未验证 | |
| M2 | 输入 `100.66.1.2` 保存成功后，通过节点小宝地址访问控制台 → 200 可操作 | 未验证 | |
| M3 | 清空保存后，节点小宝地址访问恢复 403 | 未验证 | |
