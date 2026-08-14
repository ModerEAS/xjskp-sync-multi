# 官方客户端水车与视频桶逻辑分析

Status: Frozen Evidence
Date: 2026-08-09

## 1. 分析基线

| 项 | 值 |
| --- | --- |
| 官方游戏 | 我的花园世界 |
| appId | `2021004163668677` |
| appVersion | `391.0.25` |
| 官方包清单 | `work/game-pkg-latest/Manifest.xml` |
| 客户端代码 | `work/game-pkg-latest/tar/game.js` |
| 当前静态配置 | `work/g-data.2f3f6.text` |
| `game.js` SHA256 | `B0BDB6EEAE3E2CDA4E072DE1DE0805B51273CE1982BB447C3F905CA0B316E0C2` |
| `g-data.2f3f6.text` SHA256 | `6930A2C1A91CC61710F6E52C4D6C5CFC4D76493AB9AD6100CC223371027751B1` |

本分析只使用 `xjskp-sync-multi-next` 中已下载的支付宝游戏中心官方包和该包资源清单实际引用的 `g-data.2f3f6.text`。没有调用真实账号水车写接口，也没有重新联网确认 2026-08-09 是否存在高于 `391.0.25` 的版本。

交叉稳定性证据：旧包 `351.0.2` 与当前已下载包 `391.0.25` 的 `PWaterWheelAdDlg` 模块正文长度均为 1431 字节，SHA256 同为 `1E1DE86CE35A88E27FBACA2AE7C51CCEB6CA8D591CDF35E8F23EDE2C6CE6ADFC`；`skip → recv`、普通奖励文本和 share 9 路径在两个版本中一致。

## 2. 控制器接口

`game.js` 的 `WaterwheelCtrl` 模块位于半开字节范围 `[6577547, 6577936)`：

- `enter(t,e)` → `request2("gs.waterwheel.enter", {}, t, e)`
- `recv(t,e)` → `request2("gs.waterwheel.recv", {}, t, e)`
- `skip(t,e,r)` → `request2("gs.waterwheel.skip", {}, t, e, r)`

结论：`skip` 是官方独立写接口，参数为空对象；不能用 `recv` 参数模拟 skip，也不能省略 skip、直接对仍标记为视频桶的当前桶调用 recv。

## 3. 视频桶识别

`BucketMgr` 主模块位于 `[1700843, 1708144)`。`_removeBucket` 读取：

- `s = waterwheelCtrl.d.count`
- `c = waterwheelCtrl.d.advList`
- `l = c && c.indexOf((s || 0) + 1) !== -1`

因此官方视频桶识别公式为：

```text
nextBucketNo = (count || 0) + 1
nextBucketIsVideo = advList includes nextBucketNo
```

当前 `work/waterwheel-state.mjs` 已使用相同公式，后续实现必须保留。

## 4. 官方点击处理顺序

### 4.1 普通桶

`BucketMgr._removeBucket` 在非视频桶分支直接调用 `recvWater()`，后者调用 `waterwheelCtrl.recv(...)`。

### 4.2 视频桶且视频入口不可用/已达限制

官方分支为：

```text
waterwheelCtrl.skip(success => recvWater())
```

即必须等 `skip` 成功回调后再 `recv`，不是并发，也不是直接 `recv`。

### 4.3 视频桶弹窗“普通领取”

`PWaterWheelAdDlg` 模块位于 `[1710813, 1712301)`；`_tap_btn_get` 位于约 `[1711397, 1711807)`：

```text
skip(success => recv(success => close))
```

`_onEnter` 同时准备 `_normalRwdStr=3~7` 与 `_adRewardNum=30`，而 `_tap_btn_get` 使用 `skip → recv`。因此该按钮的真实语义是：跳过当前视频桶的视频要求，然后通过 recv 领取当前桶的普通基础水滴；不是丢弃当前桶后领取下一桶。

### 4.4 视频奖励按钮

`_tap_btn_ad` 调用：

```text
UT.share(9, { opType: 1 }, success)
```

它不调用 `waterwheel.recv`。当前 `c_share[9]`：

- `name`: 水车领取水桶看视频奖励
- `tag`: `sharingBucket`
- `limitType`: `1`
- `limit`: `6`
- `hasVideo`: `1`
- `award`: `[[7, 30]]`，即 30 水滴

本需求没有视频播放/分享能力，因此明确不实现这一路径。

### 4.5 关闭视频弹窗

`_onExit` 在 `_isRecv` 为 false 时执行：

```text
bucketMgr.onBucketClickEnd()
waterwheelCtrl.skip()
```

结论：官方允许只 skip、不 recv；但“普通领取”完整路径必须是 `skip → recv`。只 skip 代表解除/放弃视频处理，但没有完成基础水滴领取。

## 5. 水桶配置

当前 `c_waterwheel[-1]`：

- `$bucketCreateCd = 30`
- `$bucketExistMax = 8`
- `$bucketGetMax = 60`
- `$bucketWaterNum` 的水滴数为 `3,4,5,6,7`
- `$bucketAdvRate = 1000`
- `$bucketShareId = 9`

普通桶基础奖励范围为 3–7 水滴；视频奖励配置为 30 水滴。skip 本身不是奖励领取，后续 recv 才为当前桶发放基础水滴。

## 6. 对自动化实现的直接约束

1. 父开关关闭：不调用 `recv`，也不调用 `skip`。
2. 父开启、子关闭、下一桶视频：保持现状，不调用 `skip/recv`。
3. 父开启、子开启、下一桶视频且现有权威缺水门禁通过：对当前桶调用 `skip({})`。
4. skip 请求成功后，严格复刻官方 success callback，对当前桶调用 `recv({})`；中间不要求 count 推进，也不切换到下一桶。
5. skip 本身不增加水滴、不计领取；recv 后继续执行现有 `getWaterwheelReceiveSyncState`、权威水滴刷新和 3–7 基础水滴校验。
6. skip 失败时不 recv；skip 成功但 recv 失败时停止本轮并记录失败阶段，禁止本轮再次 skip；下一轮先 enter，再按刷新状态重判。
7. `skip → recv` 作为一次视频桶基础领取复合动作；recv 确认成功后进入 `receivedCount`，并可另记 `videoBaseReceivedCount`。

## 7. 推导与未确认边界

- **源码确认**：接口名、空参数、视频桶识别公式、官方 `skip → recv` 调用顺序、弹窗关闭只 skip、视频奖励走 share 9。
- **配置确认**：普通桶 3–7 水滴、视频奖励 30 水滴、每日视频次数配置 6。
- **源码与配置联合确认**：弹窗准备普通 3–7 与视频 30 两种奖励；普通领取按钮执行 `skip → recv`，所以 recv 领取的是当前视频桶的基础奖励。
- **静态源码未确认**：`gs.waterwheel.skip` 服务端响应的完整字段和异常码。实现按官方回调顺序只在 skip 请求成功后 recv；任一阶段报错都 fail-closed。
- **自动化安全策略，不冒充官方规则**：官方弹窗在关闭/异常清理时可能再次调用 skip，但该行为耦合 UI 生命周期；自动化不复制这一副作用，而采用本轮停止、下轮先 enter 后重判。由于静态源码没有证明 skip 是否修改 `advList`，下一轮不能预设一定直接 recv 或一定再次 skip。
- **不在范围**：真实账号视频播放、分享计数、视频奖励领取、广告 SDK 可用性模拟。
