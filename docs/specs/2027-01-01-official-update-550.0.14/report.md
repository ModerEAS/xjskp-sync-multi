# 官方 550.0.7 → 550.0.14 增量升级与兼容审计

- 日期：2027-01-01（Asia/Shanghai）。授权依据：用户 2026-12-21 长期授权与每日巡检任务。
- 已读手册：docs/guides/workflow.md、docs/guides/automation.md、docs/guides/safety.md、docs/guides/code-gates.md。

## 1. 工件与差异

- 官方版本查询和随后控制台检查均返回 **550.0.14**。下载解包于 `runtime/tmp/official-550.0.14/`。
- 包：3,261,522 B，SHA-256 `5dfecf1b…6036`；`tar/game.js`：12,387,760 B，SHA-256 `6e3721c3…2399`；数据 `g-data.690eb.text`：8,436,875 B，SHA-256 `ccdc22f3…099b`，381 表、47,692 行；资源索引 `resources-config-0620d.json`：1,823,123 B，SHA-256 `f0fb0b68…db92`；tar 压缩包 12,620,800 B。
- 对比 550.0.7/f950a：381→381 表、47,693→47,692 行，9 张表变动：`c_decorate`、`c_flower`、`c_flowerArt`、`c_flowerVase`、`c_item`、`c_itemTime`、`c_mentor`、`c_mentorTask`、`c_sound`。
- 代码面：字面量 gs 接口 804→804，新增 0、删除 0；既有契约与代码兼容审计 `compatible`、0 原因。
- 数据审计：550.0.7→550.0.14 初次 `manual-review`，2 条 `row-removed:c_item:1242`、`row-removed:c_item:1243`。核对：1242「豪华出师礼」、1243「名师点」是已关闭师徒系统相关旧物品，带名称/类型并非通用信用点/可领取奖励；新版相关配置已清理，旧币种引用不构成可领取入口。
- 将 1242、1243 加入逐项复核清单 `REVIEWED_ITEM_REMOVALS`（原 550.0.7 白名单重命名，仍保留全部旧项）；新增回归测试先红后绿，未知删除和悬空引用仍拦截。重跑后数据审计 `compatible`、0 原因、17/17 负载器。

## 2. 落地结果

- work 基线已替换为 550.0.14 的包 bin、`game-pkg-latest`（CERT/SIGN/Manifest/tar）、`latest-game-info.json`、`work/g-data.690eb.text`、`work/resources-config-0620d.json`；逐文件与官方哈希一致。
- 门禁 7 文件 **50/50**；`tools/check-all.mjs` 语法 **786 个文件通过**、类型诊断 4161 条中 4155 条既有非致命、6 条误报忽略，致命 0；`audit-final` 契约 true、代码自比 compatible、数据自比 compatible、加载器 17/17；相关回归 61/61。
- 控制台最终已用正式接口同步：`sync` HTTP 200（约22.4秒），`codeUpdated=true`；data.activeVersion=690eb、activeSourceCodeVersion=550.0.14、compatible/latest/phase complete、previousVersion=f950a、previousCodeVersion=541.0.24、activeCodeVersion=550.0.14、lastError=null；随后 `check` HTTP 200，local=remote=550.0.14、same、lastSuccessfulCheckAt 2027-01-01T06:10:36.054Z。最终界面：codeReview=current、codeComparison=same、dataActive=690eb、dataSource=550.0.14、compatible/latest、err=null。

## 3. 运行与重启说明

- 本轮开始（14:02 左右）控制台 pid 18872、runtime 空闲；14:04 成功用测试号原始内部标识完成官方检查，remote=550.0.14、lastError 清空。使用 API 脱敏列表中的展示 id 调 check 会得到 PROFILE_NOT_FOUND；不能把脱敏 id 当真实标识，诊断和正式调用均使用未展示的原始标识。
- 升级 work 后第一次 sync 返回 422 manual-review（仍是 1242/1243）：运行中的旧控制台进程已加载旧审计模块，不识别刚改的白名单。确认 runtime 空闲（runningCount=0、activeTasks=0、active=false、两个 desiredRuns 均 stopped）后，通过正式 `POST /api/system/stop` 关闭旧控制台，并以受管后台任务重新启动 `work/system/server.mjs --port=43722`。新 pid=14788；随后正式 sync→check 成功。
- 重启仅用于加载更新后的兼容审计规则；未停启任何账号 worker，未中止在途任务。重启前已确认空闲。
- 最终 runtime 仍 `runningCount=0`、`activeTasks=0`、`active=false`，两个 desiredRuns 均 stopped；health=ready pid=14788；没有账号在线。
