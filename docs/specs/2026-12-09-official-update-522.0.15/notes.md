# 风险与未验证项：522.0.8 → 522.0.15

日期：2026-12-09

## 1. 已消除的既有噪音（本次修复）

| 噪音 | 影响 | 处置 |
| --- | --- | --- |
| `reference:true` 的 4 个接口恒判 `unverified-interface` | `auditGameCodeCompatibility` 对**任意**新旧包恒 incompatible，升级门禁事实上永久失效 | 新增 `referenceInterfaces` 排除；release 链路传入；加回归测试 |
| `IArg_finishOrder/rejectOrder` 的 `argument-schema-fields-changed` | `auditAutomationGameContract` 对每个真实包恒 2 条噪音 | 契约增 `ignoredArgKeys`，登记 `guestNpcIdList`；加正反双向回归测试 |
| 陈旧数据基线 `fe15e`（270 表） | 候选审计恒报 13 条 `missing-field:c_item.name1`，控制台显示"不兼容" | 基线改为包实际引用的 `7eb77`（355 表） |

## 2. 已解决：控制台进程曾加载旧代码（已受控重启）

**现象**：修复前 `GET /api/system/game-version` 的 `data.syncStatus` 为 `failed`、
`compatibilityStatus` 为 `incompatible`（来自 12:06 与 17:44 两次尝试）。

**原因**：43722 控制台进程（PID 22440，启动于 2026-12-08 23:32）加载的是**修复前**的
`work/game-code-compatibility.mjs`。Node 的 ESM 模块不会热更新，所以即便磁盘上的代码已修好，
该进程内 `syncGameReleaseCandidate` 仍会走旧逻辑判 incompatible。已用离线脚本证明：

```
with referenceInterfaces     : compatible
without (old server behaviour): incompatible
```

**处置**：按"确需重启用受管后台任务"的方式受控重启（详见 acceptance.md §2.1）：
`POST /api/system/stop` → 受管后台任务启动 `server.mjs --port=43722`（jobId `pwsh-becba7ddcd82499a`）
→ `lifecycle=ready`（新 pid 13660）→ 重新触发同步得到 **HTTP 200 / compatible / latest / 17 loader**。

**当前用户可见状态**：右上角"代码版本"= 已是最新；"数据版本"= 最新（35eb7，来源代码 522.0.15）。

**遗留风险**：控制台不再由用户原来的终端窗口托管，而是跑在本次会话创建的后台任务里。
本次会话结束后若该后台任务被回收，需要用户用 `start-system.cmd` 重新拉起（正常流程，无数据损失）。

## 3. 数据基线的口径选择（需知悉）

`work/static-config-path.mjs` 的解析顺序是：
active release → active data bundle → **当前包 resources-config 引用的 g-data** → 按 token 取最大。

原 `work/` 下 9 份 `g-data.*.text` 没有任何一份等于 522.0.8 的 `7eb77`，
于是走了"按 token 取最大"的兜底分支，选中内容陈旧但 token 数字更大的 `fe15e`。
本次补入 `7eb77` **同时**更新了 `work/game-pkg-latest`（现在是 522.0.15 → 引用 `35eb7`），
所以兜底分支即便再次触发也会落在正确文件上。

**风险**：`work/` 下仍保留 9 份历史 `g-data.*.text`。若将来包被回滚而新 token 文件缺失，
兜底仍可能选到陈旧文件。建议后续把"按 token 取最大"的兜底改为"缺失时显式报错"（属独立需求）。

## 4. 未验证项

| 项 | 原因 |
| --- | --- |
| 522.0.15 客户端实机行为 | 本次无协议面变化，不需要协议级实机取证；未用 9905 跑 `once` |
| `c_flower.isBlockPic` 移除（23708/23724/23762）的业务含义 | 推测是审核屏蔽标记清零，需美术/前端确认；不影响数值自动化 |
| `c_rwd` 371 行 1117 数量 4→3 | 该档不在自动化奖励断言内，未逐条核对归属活动 |
| `c_actIpFlowerDance` 的活动窗口 | 该活动走 SDK 通道，配置里无标准 `$startTime/$endTime` 字段，无法按配置判"已结束" |

## 5. 已知既有红/噪音（非本次引入）

| 项 | 状态 |
| --- | --- |
| `experience-settlement` 的 1346/1446 配置漂移 | **本次已修**（基线换 7eb77 后 1,724，夹具同步） |
| `inspect-garden-cycle` 第 51 例顺序执行卡死 | 未跑全量，按约定用子集门禁 |
| `system-server-singleton` 端口复用 | 未运行该用例 |

## 6. 风险

- 本次替换了 `work/game-pkg-latest` 全部文件与 `work/game-pkg-*.bin`（都是仓库跟踪的二进制），
  提交体积约 3 MB。若需回滚，`git revert` 可完整恢复。
- 新增了两份 `g-data`（7eb77 / 35eb7，各约 7.5 MB）与两份 `resources-config`（各约 1.7 MB）。
  仓库体积会增加约 18 MB。这是"基线必须与真实包一致"的必要成本；若后续要控制体积，
  应改为"只保留当前包引用的那一份 + 显式下载流程"，属独立需求。
- 控制台进程未重启 → 其内存中的旧模块与磁盘代码不一致。若用户在此期间操作"同步最新版游戏代码和数据"，
  会看到一次基于旧逻辑的 incompatible（数据与代码实际都已就绪，不会损坏任何状态）。
