# 方案

## 目标与判断标准
用户要求网页端能按花瓶映射到的实际名称文本选择花架目标制作物。现状（2026-12-28 只读）：已有 `flowerRackTargetSelect`，value=artId，名称来自 c_item 映射且出现在括号内；但选项以数字 artId 和价格开头，属数字主导。判定为需最小补前端展示。

## 结论与依据
- 代码（已核对）：`work/system/public/app-queue-views-secondary.js` 的 `formatFlowerRackOptionLabel(artId, label, salePrice, rackGold)` 返回 `${artId}【${priceText}】${recipeText}`；`normalizeFlowerRackOption` 与 `buildRetainedFlowerRackOption` 都走它。
- 代码（已核对）：`queue-dashboard-cards-secondary.js` 的 `patchFlowerRackOptions` 用 `option.artId` 作为 option.value、`option.label` 作为文本，所以改文案不动 value。
- 代码（已核对）：`app-settings-change-handler.js` 的 `flowerRackTargetSelect` 分支把 `Number(event.target.value)` 写入 `flowerRackTargetArtId`；后端 `normalizeFlowerRackTargetArtId` 用 c_flowerArt 校验，持久化与刷新回显逻辑不用改。
- 配置（只读计数）：c_flowerArt 1723 条配方；vaseId 129 个（122 个有 c_item 名）；c_item 中花瓶名与同编号花艺品名一致（1628 条相同、0 条不同）；vase+花材组合无重复（0 组重复），名称可区分不同配方；66 条配方缺花瓶名（会走占位兜底）。
- 实测（现有测试）：`work/system-public-app-refresh.test.mjs` 断言选项文本为 `300307【双倍每架2万1600金币】(云纹瓶+红玫瑰)`。
- 仍缺：未实机打开网页端；本次只改文案层，配合合成 fixture 与现有 DOM 测试验证。

## 改动步骤
1. `formatFlowerRackOptionLabel` 改为名称在前的 `${nameText}【${priceText}】`；新增纯函数从原 label 解析配方名（兼容 `artId【…】(名称)`、`artId(名称)`、`名称 (artId)` 旧形状）。
2. 名称解析必须排除：只含数字、只有价格段、占位名（`0`、`物品-<id>`、`花-<id>`、`上次选择`、`配方待更新` 等）；命中则返回 `名称未收录（编号 <artId>）`。名字多个花材仍保持 `+` 与 `x数量` 原文，不改写花种/数量。
3. 不改 `normalizeFlowerRackOption` 返回的 `artId`/`description` 结构；不改 `buildRetainedFlowerRackOption` 的 artId 匹配规则；不改 option.value、保存请求体、后端校验或默认值。
4. 新增 `work/system-vase-picker-label.test.mjs`（合成 fixture）覆盖：后端完整 label、旧 `artId(名称)`、`名称 (artId)`、保留项 recipe.materials、无名称降级、artId 保留；更新 `work/system-public-app-refresh.test.mjs` 里两处下拉选项文案期望。
5. 运行针对性测试 → `npm run typecheck` → 改动文件 `node --check` → `npm run check` → `git diff --check`。

## 请求预算与风险
- 实机请求预算：0。纯前端文案与单测，不连账号、不联网、不启动/停止控制台、不改运行中状态。
- 风险：老状态/夹具的 label 形状不一，解析需容错；只展示文案变更，若用户/其他端依赖旧文案需知悉。后端状态里的 label 仍保持数字在前（本次只改网页端显示）。
- 待定：是否需要把后端推荐的 `label` 也改成名称在前？本次按最小改动不改后端，网页端用前端格式化覆盖。