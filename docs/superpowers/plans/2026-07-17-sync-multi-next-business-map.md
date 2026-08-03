# 客户端业务地图实施计划

**Goal:** 从 Task 5 基础索引建立客户端证据节点、关系、业务域、未分类统计与活动框架/实例区分。

## Task 6

1. 新增 fixture 测试：输入 controllers/dialogs/interfaces/configTables/callSites，要求生成稳定排序节点与边；每个发现项必须归域或 unclassified；一个域至少含两类证据；`Act*Ctrl`/`PAct*Dlg`/`gs.act*`/`c_act*` 区分 generic activity framework 与具体实例。
2. 先运行新测试确认缺少 business-map 模块失败。
3. 新增 `client-analysis/tools/src/business-map.mjs`，纯函数 `buildBusinessMap(indexes)`，仅按客户端命名和调用证据分类，不导入自动化代码；生成 nodes、edges、domains、unclassified、statistics。
4. 在 Task5 fixture 发布 build 中增加 `business-map.json` 和业务目录草案，保持 Task4 原子发布；不写人工 docs/client-business。
5. 运行全部工具测试、源144哈希检查，更新 G 验收/进度/说明，提交后停止，不进Task7。
