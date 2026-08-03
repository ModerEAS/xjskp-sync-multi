# 控制器、界面、接口与配置表交叉目录

## 机器索引

- [controllers.json](../../../client-analysis/versions/370.0.22/generated/controllers.json)：236 个控制器标识。
- [dialogs.json](../../../client-analysis/versions/370.0.22/generated/dialogs.json)：1,245 个界面标识。
- [interfaces.json](../../../client-analysis/versions/370.0.22/generated/interfaces.json)：651 个静态 `gs.*` 接口标识。
- [config-tables.json](../../../client-analysis/versions/370.0.22/generated/config-tables.json)：276 个 `c_*` 配置表标识。
- [call-sites.json](../../../client-analysis/versions/370.0.22/generated/call-sites.json)：656 个直接接口调用参数。
- [business-map.json](../../../client-analysis/versions/370.0.22/generated/business-map.json)：节点、调用边、域和未分类统计。
- [snippets/index.json](../../../client-analysis/versions/370.0.22/generated/snippets/index.json)：每项原始范围、snippet 文件名和 SHA256。

## 交叉查找方式

以 `name + start + end` 作为索引项的稳定定位键：先在一个机器索引中找到名称，再用同一范围在 `snippets/index.json` 查找片段，最后核对原始 `game.js` 的 `[start, end)`。

例如，`gs.fmlLand.plant` 在接口索引和调用点索引均出现；其接口片段为 [05ff0a81b34dec42.js](../../../client-analysis/versions/370.0.22/generated/snippets/05ff0a81b34dec42.js)，范围为 `game.js:[6137485, 6137503)`。业务地图将对应接口/调用点建为节点，并以同名关系产生 `calls` 边。

## 解释约束

同名接口出现在索引中证明静态字符串或成员表达式被发现；调用点只在该接口字符串作为 `CallExpression` 直接参数时建立。它不自动恢复参数值、响应结构、鉴权要求或完整控制流。
