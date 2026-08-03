# 扩展玩法与个性化命名表面（370.0.22）

## 范围与归类边界

本文件是冻结 Task 9 的第 2 拆包，只记录真实 `370.0.22` 机器索引中精灵、珍珠、动物园、装扮/时装相关的控制器、配置、界面和请求名；不读取自动化代码、账号资料或运行数据。它不是新的正式一级业务域：当前地图的 `FlowerElves` 67 个节点均归入既有 `flower` 域；`Pearl`（44）、`Zoo`（123）、`Fashion`（33）和 `Decorate`（70）匹配节点仍有大量 `unclassified` 项，少量节点分别留在既有 `account`、`market`、`flower` 或 `activity-framework` 域。因此，本拆包不重分类，也不把名称相似性当作完整玩法、资产、经济或活动流程的证明。

“draw”“hire”“unlock”“feed”“read”“equip”“build”“recv”“refresh”等均只转述静态标识或请求名；它们不能单独证明抽取、雇佣、解锁、喂养、读取、穿戴、建造、领取、刷新、消耗、货币、奖励、条件、概率、权限、请求参数、响应、缓存、计时、事件、服务端处理或任何本地/服务端结果。

## 精灵：既有花卉域的交叉入口

`FlowerElvesCtrl`、`c_flowerElves` 与 `gs.flowerElvesPlace.dispatch` 可在同一正式 `flower` 域中追溯；这只确认精灵命名表面同时存在控制器、配置和请求入口。详细的精灵场位命名表面及 `speedUp` 不可推定为定时/付费规则的限制，仍以[花卉与花艺](../04-flower-and-flower-art/README.md)为准，不能因本拆包改归为独立扩展玩法。证据：[FlowerElvesCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/0d81fb31afdaa93b.js)（原始 `game.js:[6205560, 6205579)`）、[c_flowerElves](../../../client-analysis/versions/370.0.22/generated/snippets/56cbc35772070360.js)（`[972399, 972414)`）与 [flowerElvesPlace.dispatch](../../../client-analysis/versions/370.0.22/generated/snippets/1fea3de95b1deab7.js)（`[6199627, 6199657)`）。

## 珍珠命名表面

- **控制器与数据表面**：`PearlPlaceCtrl`、`PearlCtrl`、`c_pearl` 与 `c_pearlDraw` 是当前可回溯的静态标识。它们不确认珍珠实体、场位、背包、抽取内容、字段、行数据、加载顺序、缓存、拥有关系或规则。证据：[PearlPlaceCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/48868d786a81f210.js)（原始 `game.js:[6124353, 6124371)`）、[PearlCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/f8185b4744ec8f92.js)（`[6126889, 6126902)`）、[c_pearl](../../../client-analysis/versions/370.0.22/generated/snippets/2a3831520af3f4eb.js)（`[1504549, 1504558)`）与 [c_pearlDraw](../../../client-analysis/versions/370.0.22/generated/snippets/6880dfa0778344ac.js)（`[1624513, 1624526)`）。
- **请求命名表面**：`gs.pearl.draw`、`gs.pearl.refresh`、`gs.pearlPlace.hire`、`gs.pearlPlace.unlockPlace` 是静态请求名；不确认抽取、刷新、雇佣、场位解锁、前置条件、概率、冷却、奖励、扣除、参数、返回或状态写入。证据：[pearl.draw](../../../client-analysis/versions/370.0.22/generated/snippets/dda95da0d346df68.js)（`[6126270, 6126285)`）、[pearl.refresh](../../../client-analysis/versions/370.0.22/generated/snippets/939bb2f75287fab5.js)（`[6126438, 6126456)`）、[pearlPlace.hire](../../../client-analysis/versions/370.0.22/generated/snippets/adf2b3340edfe015.js)（`[6124137, 6124157)`）与 [pearlPlace.unlockPlace](../../../client-analysis/versions/370.0.22/generated/snippets/514de9ee18490657.js)（`[6124955, 6124982)`）。

## 动物园命名表面

- **控制器与数据表面**：`ZooCtrl`、`ZooPetCtrl`、`ZooDecorateCtrl`、`c_zoo`、`c_zooPet`、`c_zooDecorate` 证明静态控制器和配置名出现；不恢复动物园/宠物/装饰的数据模型、字段、位置、状态、归属、加载、缓存或界面流程。证据：[ZooCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/01a0813ddda66e59.js)（原始 `game.js:[6406285, 6406296)`）、[ZooPetCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/9690299002d00632.js)（`[6408460, 6408474)`）、[ZooDecorateCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/0dcbafc6a9324381.js)（`[6403384, 6403403)`）、[c_zoo](../../../client-analysis/versions/370.0.22/generated/snippets/6c834c6493009ded.js)（`[435645, 435652)`）、[c_zooPet](../../../client-analysis/versions/370.0.22/generated/snippets/780ef57a0828867a.js)（`[1138065, 1138075)`）与 [c_zooDecorate](../../../client-analysis/versions/370.0.22/generated/snippets/880d51ad0ce31089.js)（`[431146, 431161)`）。
- **请求命名表面**：`gs.zoo.initZoo`、`gs.zoo.enterZoo`、`gs.zoo.feedPets`、`gs.zoo.readSouvenir` 与 `gs.zooDecorate.equip` 是可回溯的静态请求名。它们不证明初始化/进入顺序、喂养、纪念品读取、装饰穿戴、物品使用、资产变化、奖励、权限或服务端结果。证据：[zoo.initZoo](../../../client-analysis/versions/370.0.22/generated/snippets/ce9274b81034bc5a.js)（`[6405881, 6405897)`）、[zoo.enterZoo](../../../client-analysis/versions/370.0.22/generated/snippets/9351c2d8e9453a7c.js)（`[6405957, 6405974)`）、[zoo.feedPets](../../../client-analysis/versions/370.0.22/generated/snippets/fdc8bfd48c8875ac.js)（`[6407532, 6407549)`）、[zoo.readSouvenir](../../../client-analysis/versions/370.0.22/generated/snippets/2f5fe9e5e52b9421.js)（`[6409200, 6409221)`）与 [zooDecorate.equip](../../../client-analysis/versions/370.0.22/generated/snippets/7484b4310c3a98e4.js)（`[6402963, 6402985)`）。

## 装扮与时装命名表面

- **时装**：`FashionCtrl`、`FashionUnitCtrl`、`c_fashionSuit`、`c_fashionUnit`、`gs.fashion.read` 与 `gs.fashion.equip` 是同一命名簇的静态表面。它们不确认时装单元/套装字段、属性、获得方式、商店价格、读取范围、穿戴成功、展示或资产变更；`c_fashionShop` 仍属于现有[市场与商业](../05-market-and-commerce/README.md)的交叉表面。证据：[FashionCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/172654a822fe8e27.js)（原始 `game.js:[6172127, 6172142)`）、[FashionUnitCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/c033034ea3750f95.js)（`[6175256, 6175275)`）、[c_fashionSuit](../../../client-analysis/versions/370.0.22/generated/snippets/7ff1b3209258aaae.js)（`[533183, 533198)`）、[c_fashionUnit](../../../client-analysis/versions/370.0.22/generated/snippets/435ac5447edd13b4.js)（`[516427, 516442)`）、[fashion.read](../../../client-analysis/versions/370.0.22/generated/snippets/7cc8c222629a4b5b.js)（`[6174143, 6174160)`）与 [fashion.equip](../../../client-analysis/versions/370.0.22/generated/snippets/b8fd9b70c744680f.js)（`[6174069, 6174087)`）。
- **装扮**：`DecorateCtrl`、`DecorateUsrWearCtrl`、`c_decorate`、`c_decorateSuit`、`gs.decorate.build` 与 `gs.decorate.equip` 仅证明另一组静态标识和请求名存在，不确认建造、穿戴、套装、等级、繁荣、冷却、材料/货币消耗、奖励、状态更新或服务端结果。证据：[DecorateCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/70d67d7ff075caa8.js)（原始 `game.js:[6296875, 6296891)`）、[DecorateUsrWearCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/bc7b95bf179cd442.js)（`[6299981, 6300004)`）、[c_decorate](../../../client-analysis/versions/370.0.22/generated/snippets/29501b81bf559911.js)（`[800100, 800112)`）、[c_decorateSuit](../../../client-analysis/versions/370.0.22/generated/snippets/84d24d641badd68f.js)（`[1265843, 1265859)`）、[decorate.build](../../../client-analysis/versions/370.0.22/generated/snippets/730e30c3a9371c78.js)（`[6296200, 6296219)`）与 [decorate.equip](../../../client-analysis/versions/370.0.22/generated/snippets/7818f661bab01f35.js)（`[6299723, 6299742)`）。

## 初始化、进入、刷新、操作与退出

| 阶段 | 当前静态证据 | 结论 |
| --- | --- | --- |
| 初始化 | `gs.zoo.initZoo` 名称 | 仅确认请求名，不能确认动物园初始化时机、范围、数据所有权或缓存。 |
| 进入 | `gs.zoo.enterZoo` 名称 | 仅确认请求名；不确认路由、前置条件、调用顺序或结果。 |
| 刷新 | `gs.pearl.refresh` 名称 | 仅确认请求名；不确认珍珠刷新范围、频率、缓存合并、重试或定时器。 |
| 操作 | `draw`、`hire`、`feedPets`、`equip`、`build` 等名称 | 只确认命名入口，不能推定操作完成、资源结算、状态写入、权限或服务端结果。 |
| 退出 | 无可独立归属本拆包的退出调用边 | 不推定关闭界面、离开玩法、清理缓存或状态回收。 |

当前地图没有给出可独立归属本拆包的定时器、心跳、事件处理器、推送订阅、事件负载或跨域数据流控制流；`refresh`、`buildSuccess`、`recv` 等静态名称不能替代此类控制流证据。

## 证据与未进入范围

上述每个引用已对应当前 [snippets/index.json](../../../client-analysis/versions/370.0.22/generated/snippets/index.json) 的范围与 SHA256，并由正式输入 `game.js` 的 `Buffer.subarray(start, end)` 复核 UTF-8 半开范围。版本锚点是 [manifest.json](../../../client-analysis/versions/370.0.22/manifest.json)；完整分类与未分类原因见 [business-map.json](../../../client-analysis/versions/370.0.22/generated/business-map.json)，接口和调用位置见 [interfaces.json](../../../client-analysis/versions/370.0.22/generated/interfaces.json) 与 [call-sites.json](../../../client-analysis/versions/370.0.22/generated/call-sites.json)。

本拆包未进入 Task 9 的经济（商店、市场、充值、礼包、VIP、广告、货币）或活动（通用框架与具体活动实例）说明；这些仍须由真实控制器、配置、接口、调用边和版本化 snippet 另行建档。
