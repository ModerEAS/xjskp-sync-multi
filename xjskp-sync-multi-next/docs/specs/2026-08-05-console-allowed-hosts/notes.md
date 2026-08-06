# 备注与风险

## 决策结论（2026-08-05 用户确认）

1. 环境变量 `XJSKP_ALLOWED_HOSTS`：完全移除（server.mjs CLI 删除解析代码；`2026-08-05-lan-accessible-console` 需求文档中的环境变量说明以本次 spec 为准）。
2. 配置形式：逗号分隔列表（推荐，可容纳多个穿透地址）。
3. UI 入口：内嵌面板（顶部按钮展开/收起，非弹窗）。

## 关键风险

- 系统无用户认证层，`GET /api/session` 公开下发 token。白名单配置错误（如填入公网 IP 或域名）会扩大暴露面，UI 需提示"仅填可信地址"。
- 域名条目若被 DNS 劫持存在被访问风险，建议优先使用 IP 形式（沿用既有安全提示）。
- 保存白名单是高风险操作（鉴权边界），必须走 `requestGuard.assertMutation` 的现有鉴权链路，不允许放宽。

## 环境说明

- 当前运行中的服务（PID 6612）由旧启动路径拉起，重启后生效的新逻辑（启动加载 system.json）需用户重新启动服务验证。
- 节点小宝本机地址：`100.66.1.2`（CGN 段，代理端口不定 → 建议使用不带端口的条目形式）。

## 遗留问题

- **既有测试失败（与本次需求无关）**：`system-ui-copy.test.mjs` 测试 17「console moves the editable experience guard fields into the automation card without duplication」断言 `min: "0.01"`，但 `work/system/public/queue-dashboard-view.js` 实际为 `min: "0"`。该文件与本需求无关（本会话未修改），且 `docs/specs/2026-08-05-experience-guard-zero-minimum/` 为 untracked 的先前任务目录（经验保护最小值允许 0）。属另一 spec 的断言陈旧，未修复，待对应需求收敛时处理。

## 人工验收待办（M1-M3）

- M1：本机打开控制台 → 点击「远程访问设置」按钮，确认展开内嵌面板（非弹窗）。
- M2：输入 `100.66.1.2` 保存 → 通过节点小宝地址访问控制台 → 200 可操作。
- M3：清空保存 → 节点小宝地址访问恢复 403。
- 注意：当前运行中的服务为旧逻辑，需重启服务后配置入口才可用（启动加载 + 内嵌面板 UI）。
