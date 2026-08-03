# 社交关系、展示与拍照命名表面（370.0.22）

## 范围与结论强度

本文件是冻结 Task 9 的第 1 拆包，只记录真实 `370.0.22` 机器索引中可发现的 `fml`、`frd`、聊天、展示/分享、拍照和房间（`room`）命名表面；未读取自动化模块、账号资料或运行数据。当前 `business-map.json` 的正式一级域中没有独立 `social` 域，因此本文件不是对客户端关系模型的重分类，也不把缩写 `fml` 自动解释为“家族”或把 `frd` 自动解释为“好友”。

`enter`、`inv`、`getFriendList`、`informChat`、`share`、`pushBase64`、`takePhoto` 等都只转述静态名称或请求名。它们不能单独证明社交关系建立、关系状态、权限、消息送达、照片上传/保存、展示发布、调用顺序、参数、响应、缓存、重试或任何本地/服务端结果。

## 入口与静态表面

- **控制器命名表面**：索引可见 `FmlCtrl`、`FrdCtrl`、`RoomCtrl` 与 `PhotoDecorateCtrl`。这仅证明相应控制器标识在客户端静态出现；不确认它们的创建时机、路由、数据所有权或 UI 行为。证据：[FmlCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/31df28a22195613e.js)（原始 `game.js:[6019609, 6019620)`）、[FrdCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/619ad51646d10c21.js)（`[6029390, 6029401)`）、[RoomCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/bcdf908a52ff1775.js)（`[6033012, 6033024)`）与 [PhotoDecorateCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/8c0a78a18d2e3d09.js)（`[6214999, 6215020)`）。
- **界面命名表面**：索引还可见 `ChatDlg`、`FmlHallDlg`、`FriendChooseDlg`、`PhotoPreviewDlg`、`PPhotoBaseDlg`、`PShareImgDlg` 等界面名。这些名字只用于指向待进一步核验的界面表面，不能恢复聊天内容、关系选择、相册、分享对象、拍照流程、授权或保存结果；本拆包不以这些名称推定功能。证据：[ChatDlg](../../../client-analysis/versions/370.0.22/generated/snippets/9c56a8926e399062.js)（原始 `game.js:[522708, 522734)`）、[FmlHallDlg](../../../client-analysis/versions/370.0.22/generated/snippets/afc482c2f97adb31.js)（`[2179722, 2179743)`）、[FriendChooseDlg](../../../client-analysis/versions/370.0.22/generated/snippets/83f11b7361230588.js)（`[1954460, 1954488)`）、[PhotoPreviewDlg](../../../client-analysis/versions/370.0.22/generated/snippets/9f1820caebdd4fd1.js)（`[4499710, 4499744)`）、[PPhotoBaseDlg](../../../client-analysis/versions/370.0.22/generated/snippets/d9d9aee85d56f2b6.js)（`[3391801, 3391841)`）与 [PShareImgDlg](../../../client-analysis/versions/370.0.22/generated/snippets/c1331d13153d8542.js)（`[617682, 617698)`）。

## 数据与配置表面

`c_fml`、`c_frd`、`c_chat` 和 `c_photo` 被配置表索引收录，只能确认客户端静态引用这些配置名，不能恢复字段、行数据、加载时机、缓存、关系结构、消息格式、照片格式、访问权限或任何规则。证据：[c_fml](../../../client-analysis/versions/370.0.22/generated/snippets/cc88426ce093927d.js)（原始 `game.js:[518190, 518197)`）、[c_frd](../../../client-analysis/versions/370.0.22/generated/snippets/17125564fd95c88e.js)（`[522153, 522160)`）、[c_chat](../../../client-analysis/versions/370.0.22/generated/snippets/f449646efc0f6334.js)（`[733981, 733989)`）与 [c_photo](../../../client-analysis/versions/370.0.22/generated/snippets/472faf36fe1c6e2c.js)（`[4501106, 4501115)`）。

## 接口与可确认操作入口

- **`fml`/`frd` 命名空间**：`gs.fml.enter`、`gs.fml.inv`、`gs.frd.enter` 和 `gs.frd.getFriendList` 是可回溯的静态请求名。它们不确认进入条件、邀请或关系建立、名单内容、权限、服务端处理或任何操作结果。证据：[fml.enter](../../../client-analysis/versions/370.0.22/generated/snippets/906687b35dae7760.js)（原始 `game.js:[6017866, 6017880)`）、[fml.inv](../../../client-analysis/versions/370.0.22/generated/snippets/26c426182cdd389e.js)（`[6018227, 6018239)`）、[frd.enter](../../../client-analysis/versions/370.0.22/generated/snippets/4f8f45b5b03a310c.js)（`[6026020, 6026034)`）与 [frd.getFriendList](../../../client-analysis/versions/370.0.22/generated/snippets/53c948a271b00efe.js)（`[6026341, 6026363)`）。
- **聊天及通知名称**：`gs.im.delChatPri` 和 `gs.sys.informChat` 是静态接口名；前者不证明删除了哪类会话、消息或状态，后者不证明通知机制、送达、推送订阅、事件负载或用户可见结果。证据：[im.delChatPri](../../../client-analysis/versions/370.0.22/generated/snippets/9309439d68d1f090.js)（原始 `game.js:[6033653, 6033671)`）与 [sys.informChat](../../../client-analysis/versions/370.0.22/generated/snippets/ebbffe3bade2f50a.js)（`[6081302, 6081321)`）。
- **展示与分享名称**：`gs.fmlFlowerShow.getShowInfo`、`gs.fmlFlowerShare.share` 与 `gs.usr.share` 是静态请求名。`show`/`share` 不证明展示内容、公开范围、接收对象、权限、传输、发布成功或奖励/状态变化。证据：[fmlFlowerShow.getShowInfo](../../../client-analysis/versions/370.0.22/generated/snippets/7a0c7124d6303526.js)（原始 `game.js:[6138530, 6138560)`）、[fmlFlowerShare.share](../../../client-analysis/versions/370.0.22/generated/snippets/32338d1b79bea4e4.js)（`[6140797, 6140822)`）与 [usr.share](../../../client-analysis/versions/370.0.22/generated/snippets/90be7b0c55a24bff.js)（`[5977420, 5977434)`）。
- **拍照名称**：`gs.photo.enter`、`gs.photo.pushBase64` 与 `gs.photo.takePhoto` 是静态请求名。它们不确认房间、邀请、拍照图像、Base64 数据、上传、持久化、访问控制或服务端返回。证据：[photo.enter](../../../client-analysis/versions/370.0.22/generated/snippets/9d97ba6057112f46.js)（原始 `game.js:[6206688, 6206704)`）、[photo.pushBase64](../../../client-analysis/versions/370.0.22/generated/snippets/fbf3f85fd994a02f.js)（`[6207951, 6207972)`）与 [photo.takePhoto](../../../client-analysis/versions/370.0.22/generated/snippets/d371c84ccf46a83a.js)（`[6213820, 6213840)`）。

## 初始化、进入、刷新、操作与退出

| 阶段 | 当前静态证据 | 结论 |
| --- | --- | --- |
| 初始化 | 无可独立归属本拆包的初始化调用边 | 未确认加载来源、缓存、数据所有权或初始化时机。 |
| 进入 | `gs.fml.enter`、`gs.frd.enter`、`gs.photo.enter` | 仅确认三个静态请求名；不确认路由、前置关系、调用顺序或结果。 |
| 刷新 | 本拆包没有可归属为完整社交流程的独立 `refresh` 调用边 | 不能据此反向证明不存在刷新；当前仅未恢复刷新范围、定时、缓存合并或重试。 |
| 操作 | `inv`、`getFriendList`、`delChatPri`、`share`、`pushBase64`、`takePhoto` 等名称 | 只确认命名操作入口，不能推定邀请、关系变更、消息处理、展示发布、上传、拍照或保存。 |
| 退出 | 无可独立归属本拆包的退出调用边 | 不推定关闭页面、房间离开、连接清理或状态回收。 |

上表中“进入”与“操作”的正向静态证据分别见 [fml.enter](../../../client-analysis/versions/370.0.22/generated/snippets/906687b35dae7760.js)（原始 `game.js:[6017866, 6017880)`）及 [photo.takePhoto](../../../client-analysis/versions/370.0.22/generated/snippets/d371c84ccf46a83a.js)（`[6213820, 6213840)`）；其余阶段均是当前机器索引未恢复相应独立调用边的限制记录，不是客户端不存在该过程的证明。

## 事件、定时与跨域边界

当前选定的静态索引未给出可验证的本拆包定时器、心跳、事件处理器、推送订阅、事件负载或跨域数据流控制流。`informChat`、`pushBase64`、`share` 及界面名不能替代这类控制流证据。

`fmlFlowerShow`、`fmlFlowerShare` 与 `PhotoDecorateCtrl` 分别和花卉/花艺、账户展示或拍照装饰等名称交叉，但本拆包不扩展其数据所有权、经济行为、权限、消息传输或界面流程；`fml` 相关土地、森林、竞赛、商店和活动红色信封表面也保留给后续按独立客户端证据拆包。

每个上述重要引用均已逐项对照当前 [snippets/index.json](../../../client-analysis/versions/370.0.22/generated/snippets/index.json)、snippet 内容和 SHA256，并以正式输入 `work/game-pkg-latest/tar/game.js` 的 `Buffer.subarray(start, end)` 复核 UTF-8 半开范围。正式输入锚点为 [manifest.json](../../../client-analysis/versions/370.0.22/manifest.json)；完整原始分类、接口与调用位置见 [business-map.json](../../../client-analysis/versions/370.0.22/generated/business-map.json)、[interfaces.json](../../../client-analysis/versions/370.0.22/generated/interfaces.json) 与 [call-sites.json](../../../client-analysis/versions/370.0.22/generated/call-sites.json)。
