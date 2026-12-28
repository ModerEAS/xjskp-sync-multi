# 备注与后续
- 只改网页端显示，不改后端 `work/flower-rack-art-config.mjs` 的 `recommendedArts[].label`（仍为数字开头，供状态日志等使用）；以免扩大范围。
- 名称来源：`work/order-config.mjs` 的 `loadItemNameMap` 从静态配置 c_item 的 name 读取；只读统计 c_flowerArt 1723 条配方中 122/129 个 vaseId 有名称（66 条配方缺花瓶名或含占位物）。
- 当前配置 vase+花材组合无重复，可用名称区分；若后续配置出现重名组合，需另行设计消歧（本次不处理）。
- 降级判定：空、纯数字、`0`、`-`、`上次选择`、`配方待更新`、`待定`、`物品-<数字>`、`花-<数字>` 以及含任一占位 token 的组合名，统一显示 `名称未收录（编号 <artId>）【价格】`。
- 未实机、未联网、未读账号配置、未改运行中状态；无新增依赖、无 git 写操作；与开工前已有的无关未跟踪目录无关。
- 已知边界：本次未做真实浏览器截图/E2E；DOM 刷新测试使用 `RefreshRace` 假文档和合成 fixture。若需要，实机人工验收见 acceptance.md。