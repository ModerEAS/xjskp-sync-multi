# 官方游戏版本只读查询验收

Status: Complete

| 编号 | 验收项 | 状态 | 证据 |
| --- | --- | --- | --- |
| A1 | 直连官方接口，不使用浏览器 | 通过 | Node.js `fetch` 只调用 `webgwmobiler.alipay.com` 的 `queryPcGameInfo`。 |
| A2 | 输出最新版本与官方包地址 | 通过 | 真实查询返回 `391.0.17` 及 `mdn.alipayobjects.com` 官方包地址。 |
| A3 | 查询过程不写版本或包文件 | 通过 | 查询入口只有凭据读取、HTTP 请求和标准输出；下载与写文件仅保留在 `sync-config`。 |
| A4 | 输出不含凭据 | 通过 | 输出白名单仅含时间、来源、游戏/应用标识、名称、版本和包地址；脱敏测试通过。 |
| A5 | 现有同步流程复用同一查询模块 | 通过 | `sync-latest-static-config.mjs` 调用 `fetchOfficialGameInfo`。 |
| A6 | 定向及全量测试通过 | 通过 | 定向 24/24、入口复测 16/16；串行全量 750/750 通过。 |
