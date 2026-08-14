# 账号凭据重置与 runtime 一致清理验收标准

Status: Frozen
Acceptance: Accepted

## 语义与 profile

- [x] “重置账号凭据”不删除 profile，不改变 id/label/createdAt/settings/settingsEpoch/settingsRevision/settingsKeyRevisions。
- [x] secrets、lastValidatedAt、serverIdx/serverText 等凭据验证状态被清空。
- [x] reset 前后 settings/epoch/revisions 深比较完全相同。
- [x] legacy profile 原本缺失 epoch/revision 字段时 reset 后仍缺失，不在 reset 路径隐式迁移 schema。
- [x] 重复 reset 幂等，不生成新 epoch/revision。
- [x] 未引入隐式 purge account 行为。

## quiescent 与并发

- [x] 在线 reset 对 active、scheduled/running recovery、desired running 或未解析 active-task 返回 `409 PROFILE_RESET_REQUIRES_STOP`，零写入。
- [x] 在线 reset 进入 canonical profile Q，其他账号可并行。
- [x] reset-in-progress 时 start/recovery 返回/记录 `PROFILE_RESET_INCOMPLETE`，不能启动。
- [x] 离线 CLI 持有与 server 相同 maintenance guard；server/worker 存在时 fail closed。
- [x] 检查与执行之间没有 server start 竞态。

## artifacts 与归档

- [x] inventory 覆盖 accounts、runtime settings、desired-runs、active-task(s)、last-task-exit(s)、status、logs 和嵌套 stop/team-order markers。
- [x] 离线 `all` target 是上述所有 store 的 canonical ID 并集；只有 artifacts、没有 account record 的孤儿 target 不会被漏掉。
- [x] 孤儿 target 只清理/归档控制 artifacts，不创建 profile、settings epoch/revision 或虚构 credential reset；在线缺失账号仍 404/零写入。
- [x] canonical alias collision 或 legacy artifact 无法唯一归属时在任何写入前 fail closed，不自动选择候选。
- [x] desired record 变为 stopped/reason=credentials-reset；有 profile 时使用权威 profile epoch，不沿用不匹配的旧 epoch。
- [x] 孤儿 desired 缺少可验证 epoch/结构损坏时被隔离且 current desired path 不再可恢复，未捏造 epoch。
- [x] 对应 runtime settings、active-task 和 last-exit 控制记录已清除。
- [x] 实际活进程存在时绝不通过删除 active-task 文件冒充已停止。
- [x] status/log 从当前路径移入 operationId/profileId 归档，当前 UI 不再读取旧结果。
- [x] system-wide settings、game-version cache 和其他账号 artifacts 不受影响。

## journal 与失败恢复

- [x] journal 不包含 secrets/account JSON 内容，只含非敏感摘要和步骤状态。
- [x] 每一步后原子更新；任一步故障后 resume 从首个未完成步骤继续。
- [x] `503 PROFILE_RESET_INCOMPLETE` 返回 operationId 和安全步骤摘要，不返回 secrets。
- [x] verify 失败时非零退出且 profile 保持不可启动；完成后 journal 标记 completed。
- [x] credential record 不做秘密备份；status/log 归档可恢复。

## 脚本、UI 与绿色包

- [x] 双击脚本在可见终端显示影响账号数并要求明确确认；取消时零写入。
- [x] 非交互执行必须显式确认参数，不能因 stdin 重定向自动继续。
- [x] UI 提示先 stop、再 reset，不自动强杀。
- [x] `.cmd → .ps1 → Node` 正式与绿色包链路通过。
- [x] package upgrade 保留 `runtime/system/account-reset` journal/archive。
- [x] 根级包装器不会吞掉 release 子脚本的失败码；自动化使用 `XJSKP_NO_PAUSE=1` 时 server-running reset 返回 1、stop 返回 0，默认双击仍保留 pause。

## 回归与边界

- [x] focused tests、`npm run check`、`npm test`、PowerShell parser 和文档检查通过。
- [x] 未修改 settings 业务规则、未调用游戏接口；可见 E2E 仅使用两个现有账号记录的隔离副本，未输出或记录 secret 值，测试后全部临时副本的 secrets/validation 已清空。
- [x] 未把 credential reset 扩成账号彻底删除。

## 可见端到端证据

- 绿色包直接入口和物理正式根目录重定向入口均完成 `.cmd → .ps1 → Node`。
- 中文正式入口在可见 TTY 显示 2 个目标并要求 `RESET-CREDENTIALS`；输入 `CANCEL` 后显示“已取消，未修改任何文件”，隔离 runtime 前后文件哈希 0 新增、0 删除、0 变化。
- 显式确认后两个目标事务均为 completed，每个目标 6 个步骤完成；profile/settings 保留，secrets/validation 清空，desired 均为 stopped，status/log 已归档。
- 人工构造仅缺最后 verify 的非敏感 incomplete journal 后，通过正式入口按 operationId resume；事务 completed、lastError 清空、两个目标均补齐 6 步。
- 同一隔离 runtime 的服务运行时，确认重置没有创建新事务，原 instanceId 持续健康；随后 stop 正常退出并清锁。
