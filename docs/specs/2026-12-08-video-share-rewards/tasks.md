# 任务拆分（激励视频/分享奖励合并）

Status: Frozen

| Task | 内容 | 影响文件 | 验收 |
| --- | --- | --- | --- |
| T1 | 落地纯函数模块（按补丁 superset，含礼包路径） | work/video-reward.mjs（新增） | 单测 15 例全过 |
| T2 | 单测文件 | work/video-reward.test.mjs（新增） | node --test 通过 |
| T3 | 接线：水车视频桶 share、`claimConfiguredVideoShares`、`claimFreeGiftbagsOnce`、循环入口 | work/inspect-garden-dryrun.mjs | 关闭开关时行为不变；开启时日志出现对应 step |
| T4 | 契约登记：`gs.shopGiftbag.enter`（及 path B 使用的接口，若保留） | work/automation-game-contract.mjs | runtime-artifact-baseline 4/4 |
| T5 | 经验归类：新接口标记为无经验/只读 | work/inspect-garden-dryrun.mjs 局部覆盖 | 经验审计不误拦 |
| T6 | 打包与检查：WORK_FILES + npm run check | work/system/package-green.mjs、package.json | system-package-plan 7/7 |
| T7 | path B 冲突处置：默认关闭 + 与里程碑互斥说明（或直接不接线） | work/inspect-garden-dryrun.mjs / spec | 文档与注释写明 |
| T8 | 独立验证：关闭态回归 + 开启态冒烟 | — | 见 acceptance |
