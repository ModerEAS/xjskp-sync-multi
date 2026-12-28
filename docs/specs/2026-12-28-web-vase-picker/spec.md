# 网页端花架目标按实际名称文本选择

Status: Frozen
日期：2026-12-28
授权：task-255（lead 转达用户需求）。用户要求网页端能设置“制作哪一个花瓶”（花架目标制作物），界面必须显示花瓶映射到的实际名称文本，不能只显示数字 ID；并补充若已完整满足则不做改动。用户已授权在确认不足后最小补齐。

## 背景与只读核查

网页端「花架金币」卡片已有目标下拉 `flowerRackTargetSelect`（`work/system/public/queue-dashboard-cards-secondary.js` 的 `createFlowerRackCard` / `patchFlowerRackOptions`）：
- 选项：`不自动上架` + 当前账号的推荐花艺（最多 5 个）+ 已选但不在推荐中的保留项。
- 选项 value 是数字 artId；选择后 `app-settings-change-handler.js` 把 `Number(event.target.value)` 写入 `flowerRackTargetArtId`，后端 `normalizeFlowerRackTargetArtId` 用 c_flowerArt 校验存在性，非法值不会保存。
- `work/flower-rack-art-config.mjs` 的 `summarizeFlowerRackRecommendations` 用 `itemName(vaseId, itemNameMap)` 得到 `vaseName`、用 `flowerName(...)` 得到花名，`label` 为 `${artId}【双倍每架…金币】(${vaseName}+${flowerText})`。名称来自静态配置 c_item 的 name 映射，不是前端杜撰。
- 前端 `app-queue-views-secondary.js` 的 `formatFlowerRackOptionLabel` 把标签重排为 `${artId}【${priceText}】${recipeText}`，最终下拉选项文本形如 `301006【双倍每架1万9200金币】(天青瓶+红玫瑰x2+黄百合)`。

结论：现有实现已显示名称，但数字 artId 在最前、实际名称在括号末尾，仍是数字主导，不满足“按实际花瓶名称文本选择制作对象”。需要最小改前端展示顺序。

## 目标
- 下拉选项显示真实花瓶/花艺名称文本在前，例如 `天青瓶+红玫瑰x2+黄百合【双倍每架1万9200金币】`；不再以数字 artId 开头。
- 选项 value 与保存字段 (`flowerRackTargetArtId`) 保持不变；刷新后仍回显当前选中项。
- 无名称数据（空标签、只有编号、只有价格、占位名 `0`/`物品-…`/`花-…`）时显示诚实降级 `名称未收录（编号 <artId>）【…】`，不把裸数字当文字名。

## 非目标
- 不改默认值（`flowerRackTargetArtId` 默认 null、`flowerRackAutoSelectTargetArt` 默认 false）、推荐/自动选择规则、业务校验、请求预算、请求顺序或机器人策略。
- 不改后端状态与数据结构、不新增网络请求、不新增依赖；不碰账号、控制台进程或实机数据。

## 技术约束
- 只改前端展示；复用后端现有 `label` 与推荐/保留项结构，不额外把配置、路径或账号字段传到前端。
- 名称只取现有 c_item 名称与配方组合，不编造别名，不把花种或组合读错。
- 测试只用合成 fixture，不读真实账号或 runtime；文档不写绝对路径、账号标识或原始 runtime 对象。

## 验收标准摘要
见 acceptance.md。