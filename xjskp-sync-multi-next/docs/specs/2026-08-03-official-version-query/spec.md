# 官方游戏版本只读查询规格

Status: Complete

## 目标

- 提供不依赖浏览器的 `npm run query-version` 命令。
- 直接调用支付宝游戏中心官方 `queryPcGameInfo` 接口。
- 只输出版本、应用标识、游戏名和官方包地址，不下载、不解包、不修改本地版本文件。
- 复用本地 Profile Store 或环境变量中的凭据，任何输出不得包含令牌。
- 现有完整同步命令复用同一官方查询实现，避免查询逻辑分叉。

## 非目标

- 不执行登录游戏服、`lazySync` 或任何业务接口。
- 不自动刷新已经失效的网页登录凭据。
- 不下载官方包；下载与源码提取继续由 `npm run sync-config` 完成。

## 调用链

1. 从环境变量或本地 Profile Store 读取凭据。
2. Node.js `fetch` 直连 `webgwmobiler.alipay.com` 官方接口。
3. 校验 HTTP 状态、官方 `success` 字段、`appVersion` 和 `pkgUrl`。
4. 向标准输出打印脱敏后的规范 JSON。

## 安全边界

- 查询命令不写版本、包、资源或查询结果文件。
- 不打印 `CTOKEN`、`PC_TOKEN`、`PC_USER_ID` 或账号秘密。
- 多个完整账号存在时要求显式指定 `XJSKP_QUERY_PROFILE_ID`。
