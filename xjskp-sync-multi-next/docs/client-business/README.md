# 370.0.22 客户端事实层

本目录是后续客户端开发任务的本地事实入口。依据是 `370.0.22` 的离线 AST 解析产物，而不是现有自动化模块；解析输入 SHA256 为 `7ea29d08cf3888970db5b3e35fa983317f3f9eb2f86c4077b2cb80795ebd2dec`。

## 阅读顺序

- [总体架构](00-client-architecture/README.md)
- [启动、登录、同步与数据生命周期](01-platform-runtime/lifecycle.md)
- [账户、资产与成长](02-account-assets-progression/README.md)
- [花园与种植](03-garden-and-cultivation/README.md)
- [花卉与花艺](04-flower-and-flower-art/README.md)
- [市场与商业](05-market-and-commerce/README.md)
- [订单与履约命名表面](06-orders-and-fulfillment/README.md)
- [任务与成就命名表面](07-tasks-and-achievements/README.md)
- [story 与叙事命名表面](08-story-and-narrative/README.md)
- [社交关系、展示与拍照命名表面](09-social-family-and-sharing/README.md)
- [扩展玩法与个性化命名表面](10-extended-gameplay-and-customization/README.md)
- [经济与变现命名表面](11-economy-and-monetization-surfaces/README.md)
- [活动框架与实例静态表面](12-activity-framework-and-instances/README.md)
- [交叉目录](12-business-catalog/cross-reference.md)
- [正式客户端业务目录](12-business-catalog/README.md)
- [未解析与未分类限制](12-business-catalog/limitations.md)

## 证据规则

- 每个关键结论都链接到版本化 `snippets/` 文件，并标注原始 `game.js` 的半开字节范围 `[start, end)`。
- 片段内容、索引范围和 SHA256 已由离线校验逐项比对；格式化源码也已重新解析。
- 机器索引只证明静态出现、直接调用参数和名称关联，不把名称相似性当作完整业务流程证明。

完整机器产物位于 [client-analysis/versions/370.0.22](../../client-analysis/versions/370.0.22/)，其中 [manifest](../../client-analysis/versions/370.0.22/manifest.json) 是本目录的版本锚点。
