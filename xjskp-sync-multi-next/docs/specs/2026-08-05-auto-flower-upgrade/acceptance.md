# 收获后自动升级花朵验收

Status: Frozen

## 自动验收

- [x] flower-level-config 解码 `c_flower` 的 `eliteId` / `seedId` 正确（对齐 `g-data.2f3f6.text`）。
- [x] `getFlowerUpgradeRequirement`：Lv1-19 返回 gldCost / eliteCost；Lv20 及以上返回不可升级；缺配置返回安全空值。
- [x] `getFlowerUpgradeCandidates`：满级跳过、金币不足跳过、精华不足跳过、满足条件入选；空 cultivateMap 返回空数组。
- [x] 候选排序为等级升序、同等级 flowerId 升序。
- [x] 等级字段兼容 `lvl` / `level` / `lv`。
- [x] 主循环收获后触发升级步骤，参数严格为 `{ flowerId }`。
- [x] `AUTO_HANDLE_FLOWER_UPGRADE=0` 时不调用 upgrade。
- [x] upgrade 返回 errMsg 时记录 `flowerUpgradeError` 并继续其余花朵与后续逻辑。
- [x] 每轮升级所有可升级花朵（不限量）；同一朵花每轮最多尝试一次，升级成功后按刷新状态继续，无候选时结束。
- [x] 升级成功后 `mergeLandSync` 合并响应，资源（金币/精华）按响应刷新。
- [x] 相关定向测试通过；`npm run check` 通过。
- [x] `gs.cultivate.upgrade` 登记为 `none` 经验分类（升级不产出账号经验，`harvestExp` 在收获时结算），经验保护不再拦截升级请求。
- [x] 未修改种植、收获、订单等其他既有逻辑。

## 人工验收（需单独授权）

- [ ] 经授权后受控运行，观察日志出现 `flowerUpgrade` 步骤与成功计数。
- [ ] 游戏内确认对应花朵等级提升、cd 缩短生效。
- [ ] 金币与精华扣减与服务端一致，无异常报错。
