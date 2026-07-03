# 鲜花小镇自动化项目

项目路径：`E:\00__company_code\Codex\xjskp`

## 双击启动

- `run-auto-plant.cmd`：持续循环自动化。
- `run-auto-plant-once.cmd`：只执行一轮。
- `reset-auto-plant-secrets.cmd`：重置并重新录入凭据。

## 命令启动

```powershell
npm run auto
npm run once
npm run orders
npm run reset-secrets
```

## 输出文件

运行期间会实时更新 `outputs` 目录：

- `outputs/garden-status.html`：主要查看页面。
- `outputs/garden-status.md`：Markdown 状态文档。
- `outputs/garden-status.json`：原始状态数据。
- `outputs/auto-plant-*.log`：运行日志，默认只保留最近 10 个旧日志；如需调整可用 `work\run-auto-plant.ps1 -KeepLogs 20`，设为 `0` 可临时关闭清理。

手动清理旧自动日志：

```powershell
npm run prune-logs
```

## 项目进程对话

当前 Codex 线程的可见对话和历史事件归档在 `docs/process-dialogue`。归档文件已对登录态 token、ctoken、openid、userId 等敏感信息做脱敏处理。

## 凭据

游戏接口凭据保存在 `work/game-secrets.json`。文件内容使用当前 Windows 用户的 DPAPI 加密，只适合在本机当前用户下使用，不应提交到代码仓库。

## 校验

```powershell
npm run check
npm test
```

如果 `npm` 不可用，也可以直接运行：

```powershell
node --check work\inspect-garden-dryrun.mjs
node --check work\order-state.mjs
node --check work\run-history.mjs
node --check work\log-retention.mjs
node --test work\*.test.mjs
```
