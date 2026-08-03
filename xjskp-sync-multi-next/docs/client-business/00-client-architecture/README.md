# 客户端总体架构（370.0.22）

## 事实边界

本版原始 `game.js` 为 9,237,472 字节的压缩脚本。离线解析生成了格式化源码、控制器、界面、接口、配置表、调用点、snippet 和业务地图；这说明当前事实层可从“原始字节范围 → snippet → 索引/地图”反向追溯，但不表示已恢复所有运行时注册。

机器发现统计：236 个控制器、1,245 个界面、651 个 `gs.*` 接口、276 个配置表、656 个接口调用点；地图有 3,064 个节点与 656 条调用边。来源：[manifest](../../../client-analysis/versions/370.0.22/manifest.json)、[业务地图](../../../client-analysis/versions/370.0.22/generated/business-map.json)。

## 静态层次

1. **控制器与界面层**：`UsrCtrl` 和 `UsrLandCtrl` 证明用户/土地控制器标识存在；`FarmPlantDlg` 证明种植界面标识存在。证据：[UsrCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/dfec4105eedb2784.js)（原始 `game.js:[5975244, 5975255)`）、[UsrLandCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/dd53e7a4e786db10.js)（`[6109568, 6109583)`）、[FarmPlantDlg](../../../client-analysis/versions/370.0.22/generated/snippets/aeff615db7b7125c.js)（`[1292514, 1292538)`）。
2. **服务接口层**：接口名以静态 `gs.*` 字符串发现；其中 `gs.fmlLand.plant` 同时出现在接口与调用点索引，形成一条可追溯的客户端调用证据。证据：[片段](../../../client-analysis/versions/370.0.22/generated/snippets/05ff0a81b34dec42.js)（`[6137485, 6137503)`）、[接口索引](../../../client-analysis/versions/370.0.22/generated/interfaces.json)、[调用点索引](../../../client-analysis/versions/370.0.22/generated/call-sites.json)。
3. **静态配置层**：`c_usr`、`c_farmLand` 等 `c_*` 标识进入配置表索引；这只证明客户端引用该配置表名，字段结构仍需后续结合配置数据核验。证据：[c_usr](../../../client-analysis/versions/370.0.22/generated/snippets/e35235634e6147f4.js)（`[539418, 539425)`）、[c_farmLand](../../../client-analysis/versions/370.0.22/generated/snippets/7cbde942dfb136a6.js)（`[1257728, 1257740)`）。

## 数据流概览

```text
原始 game.js
  -> AST / 原始字节范围
  -> 控制器、界面、接口、配置表、调用点索引
  -> 稳定 snippet
  -> business-map.json 与人工事实文档
```

此图描述的是离线证据流水线，不是对客户端运行时线程或网络时序的推断。完整文件清单见[交叉目录](../12-business-catalog/cross-reference.md)，边界见[限制说明](../12-business-catalog/limitations.md)。
