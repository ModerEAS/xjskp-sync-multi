# 进度记录

## 2026-12-08（video-reward-audit）

### 当前阶段

阶段 1：只读代码/配置分析（**未修改任何业务代码**）

### 已完成

- 读取交接文档 `激励视频奖励-实现交接文档.md`（325 行）
- 读取 `work/video-reward.mjs`（379 行）与既有 spec/acceptance/notes
- 从 `runtime/tmp/official-522.0.14/out/focus-dumps.json` 提取 `c_share`（88 行）、`c_shop_giftbag`（20 行）
- 解码本地 `work/g-data.fe15e.text` 的 `c_open`（394 行）、`c_item`、`c_waterwheel`、`c_fmlBld`、`c_gameCfg`
- 在 `work/game-pkg-latest/tar/game.js` 定位 56 处 `UT.share` 调用点，提取 7 个重点入口的证据偏移
- 核对 `order-state.mjs` 对 5/19/34 的覆盖（`ORDER_VIDEO_SHARE_IDS`）
- 输出 `spec.md`（含逐入口清单表、证据偏移、缺陷 D1–D5）

### 已修改文件

- 新增 `docs/specs/2026-12-08-video-reward-audit/spec.md`
- 新增 `docs/specs/2026-12-08-video-reward-audit/tasks.md`
- 新增 `docs/specs/2026-12-08-video-reward-audit/acceptance.md`
- 新增 `docs/specs/2026-12-08-video-reward-audit/progress.md`
- 新增 `docs/specs/2026-12-08-video-reward-audit/notes.md`
- **未修改任何 work/ 下的业务代码**

### 已运行命令（全部只读）

- `Invoke-WebRequest http://127.0.0.1:43722/api/health`（只读探测）
- `bin\\node\\node.exe` 运行临时提取脚本（输出到 runtime/tmp，未改源码）
- `Get-Process` / `Get-CimInstance`（确认控制台归属）

### 测试结果

只读阶段无代码变更，未运行单测。

### 当前结论

- 所有视频奖励共用 `gs.usr.share {shareId, ext}`，PC 端可直接发
- **13 和 14 必须带 `ext.id`**（交接文档遗漏），当前接线不传 → 必然失败
- **5/19/34 已被 order-state 覆盖**，路径 A 若误配会重复扣额度
- **15 在当前静态表无对应礼包行**，理论可达但无候选
- **11 无 award**，是 buff 状态，不能用背包差值验证

### 下一步

1. 等 fix-giftbag-path 实机数据，只读复核 Q1–Q5
2. 把 D1/D2/D3 提交 lead 派单
3. 不自行修改代码
