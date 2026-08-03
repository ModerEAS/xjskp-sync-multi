# 正式客户端业务目录（370.0.22 首轮）

本目录以真实 `business-map.json` 的 8 个已分类域为准；其余 1,911 个发现项保留为 `unclassified`，不通过自动化代码或名称猜测强行归类。完整机器目录见[generated business catalog](../../../client-analysis/versions/370.0.22/generated-reports/business-catalog.md)。

| 域 | 发现项 | 已有多类证据 | 代表性可追溯证据 |
| --- | ---: | --- | --- |
| account | 145 | 控制器、界面、接口、配置、调用点 | [账户、资产与成长说明](../02-account-assets-progression/README.md)；[UsrCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/dfec4105eedb2784.js) `game.js:[5975244, 5975255)`；[c_usr](../../../client-analysis/versions/370.0.22/generated/snippets/e35235634e6147f4.js) `[539418, 539425)` |
| garden | 111 | 控制器、界面、接口、配置、调用点 | [花园与种植说明](../03-garden-and-cultivation/README.md)；[UsrLandCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/dd53e7a4e786db10.js) `[6109568, 6109583)`；[gs.fmlLand.plant](../../../client-analysis/versions/370.0.22/generated/snippets/05ff0a81b34dec42.js) `[6137485, 6137503)` |
| flower | 305 | 控制器、界面、接口、配置、调用点 | [c_flower](../../../client-analysis/versions/370.0.22/generated/snippets/c32c24b75b2a6136.js) `[242595, 242605)`；[gs.flowerMarket.enter](../../../client-analysis/versions/370.0.22/generated/snippets/2de9657ac82423a8.js) `[6167053, 6167076)` |
| market | 154 | 控制器、界面、接口、配置、调用点 | [ShopCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/da8eb397ceee46e1.js) `[6053337, 6053349)`；[c_shop](../../../client-analysis/versions/370.0.22/generated/snippets/351cb393daf64bf7.js) `[5732529, 5736213)` |
| order | 64 | 控制器、界面、接口、配置、调用点 | [gs.act.getOneOrderAward](../../../client-analysis/versions/370.0.22/generated/snippets/9f7c13d968c69f45.js) `[6216665, 6216690)` |
| task | 124 | 控制器、界面、接口、配置、调用点 | [ActTaskRcdCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/b8d47842ececd54a.js) `[5997650, 5997668)`；[gs.act.refreshTask](../../../client-analysis/versions/370.0.22/generated/snippets/85e96496db873a37.js) `[6002184, 6002204)` |
| story | 22 | 控制器、界面、接口、配置、调用点 | [ActCyclicStoryCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/366a39cecefaed49.js) `[6227019, 6227041)`；[c_actCyclicStory](../../../client-analysis/versions/370.0.22/generated/snippets/4a6f9d05eb395c50.js) `[281822, 281840)` |
| activity-framework | 228 | 控制器、界面、接口、配置、调用点 | [ActBaseCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/3f8677039a67e9a8.js) `[6217428, 6217443)`；[gs.act.syncBatchInfo](../../../client-analysis/versions/370.0.22/generated/snippets/46e34dfc9636b678.js) `[6006744, 6006766)` |

`activity-framework` 是通用活动框架，具体活动实例仍须按实际控制器、界面、接口和配置的共同引用另行成文。社交、家族、扩展玩法、装扮、经济等候选项中，尚无独立域或仍未分类的部分不得因而被认定为不存在；其中已经归入 `flower`、`account` 等正式域的跨域命名表面仍以相应域文档为准。

下一层业务说明必须从本表对应的机器证据开始，不得从自动化模块反向定义业务边界。
