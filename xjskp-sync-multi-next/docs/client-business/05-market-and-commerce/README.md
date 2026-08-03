# 市场与商业（370.0.22）

## 范围与结论强度

本文件只覆盖真实 `business-map.json` 的 `market` 一级域：154 个节点，包含控制器、界面、接口、配置表和调用点五类静态证据。分类来自 `370.0.22` 客户端产物，不读取现有自动化模块，也不将自动化的行为或覆盖情况作为分类依据。

“市场”“商业”“购买”等文字只转述客户端静态标识或请求名。它们不能单独证明价格、货币种类、支付或充值、库存、成交、扣除/发放结果、权限、服务端校验或本地状态合并。

## 入口与静态表面

- **通用商店表面**：`ShopCtrl` 是本域的控制器标识，`ItemBuyDlg` 是购买命名的界面标识。它们证明客户端存在相应静态入口表面，不能确认路由、打开顺序或进入条件。证据：[ShopCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/da8eb397ceee46e1.js)（原始 `game.js:[6053337, 6053349)`）与 [ItemBuyDlg](../../../client-analysis/versions/370.0.22/generated/snippets/36bdfb844601d43c.js)（`[524241, 524264)`）。
- **命名子表面**：`ShopCultivateCtrl`、`ShopGiftbagCtrl`、`ShopFmlUsrCtrl` 和 `ShopFmlRaceCtrl` 是同一一级域内的独立控制器标识；仅凭这些名称不能把它们还原为同一商品、价格或权限模型。证据：[ShopCultivateCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/d14eb592ba9dc462.js)（`[6160720, 6160741)`）、[ShopGiftbagCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/9c13326d20216547.js)（`[6159891, 6159910)`）、[ShopFmlUsrCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/38122ed99d164062.js)（`[6163192, 6163210)`）和 [ShopFmlRaceCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/6ab0cce9f443b350.js)（`[6163715, 6163734)`）。
- **交易命名**：`tradeCtrl` 也被地图归入本域；当前可确认的仅是该控制器标识存在，不能据此推断交易对象、撮合、结算或完成状态。证据：[tradeCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/6ea510c411b20997.js)（`[4201811, 4201822)`）。

## 数据与配置表面

`c_shop`、`c_shop_cultivate`、`c_shop_giftbag`、`c_shop_fml` 与 `c_fashionShop` 进入本域配置表索引。这只能证明客户端静态引用这些配置标识；索引没有恢复表字段、行数据、商品定价、货币、折扣、可见性、解锁条件或生效顺序。证据：[c_shop](../../../client-analysis/versions/370.0.22/generated/snippets/351cb393daf64bf7.js)（原始 `game.js:[5732529, 5736213)`）、[c_shop_cultivate](../../../client-analysis/versions/370.0.22/generated/snippets/fa05c2de73ef7254.js)（`[1743949, 1743967)`）、[c_shop_giftbag](../../../client-analysis/versions/370.0.22/generated/snippets/0fa1a94f7275d1c1.js)（`[424077, 424093)`）、[c_shop_fml](../../../client-analysis/versions/370.0.22/generated/snippets/7609dd635b1cb255.js)（`[2289569, 2289581)`）和 [c_fashionShop](../../../client-analysis/versions/370.0.22/generated/snippets/a99ac3de3c343eb4.js)（`[3397654, 3397669)`）。

## 接口与可确认操作入口

- **通用商店**：`gs.shop.enter`、`gs.shop.refresh`、`gs.shop.buy` 与 `gs.shop.sync` 都作为接口和调用点进入地图。请求名可证明其静态入口存在，不能确认参数、响应、刷新范围或购买结果。证据：[enter](../../../client-analysis/versions/370.0.22/generated/snippets/d1984e1dc1834b7b.js)（`[6054778, 6054793)`）、[refresh](../../../client-analysis/versions/370.0.22/generated/snippets/45c4191e2375e7e8.js)（`[6052777, 6052794)`）、[buy](../../../client-analysis/versions/370.0.22/generated/snippets/89412177a00d55af.js)（`[6052664, 6052677)`）和 [sync](../../../client-analysis/versions/370.0.22/generated/snippets/9356dc8687ffc3e7.js)（`[6056020, 6056034)`）。
- **培养商店命名空间**：`gs.shopCultivate` 有 `enter`、`refresh`、`buy` 和 `buyOneKey` 静态请求名；`buyOneKey` 的字面名称不证明批量内容、价格、扣除或完成结果。证据：[enter](../../../client-analysis/versions/370.0.22/generated/snippets/f8ef141575e08918.js)（`[6160264, 6160288)`）、[refresh](../../../client-analysis/versions/370.0.22/generated/snippets/1ec61034a5fcfffc.js)（`[6160346, 6160372)`）、[buy](../../../client-analysis/versions/370.0.22/generated/snippets/c3a495f6a0f41898.js)（`[6160428, 6160450)`）与 [buyOneKey](../../../client-analysis/versions/370.0.22/generated/snippets/e83ccec9d7866dbc.js)（`[6160518, 6160546)`）。
- **礼包与 `fml` 命名表面**：`gs.shopGiftbag.enter`/`buy` 和 `gs.shopFmlUsr.enter`/`refresh`/`unlockSlot`/`buy`/`buyAll`/`buildShop` 均是静态请求名；其中 `fml` 不在本任务中展开为任何组织、权限或资源含义，`unlockSlot`、`buyAll` 与 `buildShop` 也不证明解锁条件、批量结算或建造完成。证据：[shopGiftbag.enter](../../../client-analysis/versions/370.0.22/generated/snippets/6adad37673c7f0f1.js)（`[6159702, 6159724)`）、[shopGiftbag.buy](../../../client-analysis/versions/370.0.22/generated/snippets/ab6f590f8c84e00d.js)（`[6159805, 6159825)`）、[shopFmlUsr.enter](../../../client-analysis/versions/370.0.22/generated/snippets/030af8e3c9d5c230.js)（`[6161334, 6161355)`）、[refresh](../../../client-analysis/versions/370.0.22/generated/snippets/18d513142c14e278.js)（`[6161413, 6161436)`）、[unlockSlot](../../../client-analysis/versions/370.0.22/generated/snippets/0a13c4e3bbf07fe1.js)（`[6161244, 6161270)`）、[buy](../../../client-analysis/versions/370.0.22/generated/snippets/fe6e94e2e0bc705a.js)（`[6161512, 6161531)`）、[buyAll](../../../client-analysis/versions/370.0.22/generated/snippets/4f3f388d6fe85988.js)（`[6161604, 6161626)`）与 [buildShop](../../../client-analysis/versions/370.0.22/generated/snippets/3c501688b8985c01.js)（`[6161688, 6161713)`）。
- **竞赛商店命名表面**：本域中可直接回溯到 `gs.shopFmlRace.buy`，但当前未发现同一命名空间的独立 `enter` 或 `refresh` 调用边；不补写缺失的流程。证据：[gs.shopFmlRace.buy](../../../client-analysis/versions/370.0.22/generated/snippets/797e862c00343141.js)（`[6163621, 6163641)`）。

## 初始化、进入、刷新、操作与退出

| 阶段 | 当前静态证据 | 结论 |
| --- | --- | --- |
| 初始化 | 无独立 `init`/创建调用边 | 未确认商店数据的加载来源、缓存或初始化时机。 |
| 进入 | `gs.shop.enter`、`gs.shopCultivate.enter`、`gs.shopGiftbag.enter`、`gs.shopFmlUsr.enter` | 仅确认这些请求入口；不确认路由、前置条件或调用顺序。 |
| 刷新 | `gs.shop.refresh`、`gs.shopCultivate.refresh`、`gs.shopFmlUsr.refresh` | 仅确认静态请求名；不确认缓存合并、重试、刷新周期或展示更新。 |
| 操作 | `buy`、`buyOneKey`、`unlockSlot`、`buyAll`、`buildShop` | 可确认命名操作入口；不确认价格、交易完成、资产变化、权限或服务端规则。 |
| 退出 | 无独立退出调用边 | 不推断关闭界面、离开商店或状态清理流程。 |

上表的进入、刷新和操作结论分别由 [通用 enter/refresh/buy](../../../client-analysis/versions/370.0.22/generated/snippets/d1984e1dc1834b7b.js)（原始 `game.js:[6054778, 6054793)`）、[培养 refresh](../../../client-analysis/versions/370.0.22/generated/snippets/1ec61034a5fcfffc.js)（`[6160346, 6160372)`）及 [fml unlockSlot](../../../client-analysis/versions/370.0.22/generated/snippets/0a13c4e3bbf07fe1.js)（`[6161244, 6161270)`）支持；初始化与退出为当前地图未发现相应调用边的限制记录，并非反向证明客户端永不存在这些过程。

## 计时、事件与跨域边界

`gs.shop.sync` 只证明存在一个带 `sync` 名称的静态请求入口，不能替代计时器、心跳周期、事件处理器、推送订阅或事件负载的证据。当前业务地图没有给出本域可验证的定时器或事件控制流。证据：[gs.shop.sync](../../../client-analysis/versions/370.0.22/generated/snippets/9356dc8687ffc3e7.js)（原始 `game.js:[6056020, 6056034)`）。

本域与培养、礼包、`fml` 命名表面和时装配置存在静态交叉，但不由这些名称推断跨域数据所有权、权限关系或结算链路。花卉市场、订单、任务、剧情和活动的实际流程仍必须按它们各自在业务地图中的一级域或后续独立证据建档；本文件不把它们合并为已确认的市场流程。完整节点、调用边与分类边界见 [business-map.json](../../../client-analysis/versions/370.0.22/generated/business-map.json)、[interfaces.json](../../../client-analysis/versions/370.0.22/generated/interfaces.json) 与 [call-sites.json](../../../client-analysis/versions/370.0.22/generated/call-sites.json)。
