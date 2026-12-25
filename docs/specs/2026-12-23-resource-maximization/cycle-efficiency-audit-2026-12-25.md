# 常规循环请求量与净收益只读审计（2026-12-25 23:27）

- 范围：测试号持续运行启动后 23:08:13–23:27:04 的24个cycle、1017条经验结算审计；另对照23:04单项终结普通轮。只读、未改代码、未操作运行中worker。
- 局限：日志为时间切片且worker仍在写；审计29条不等于最终成功到账，只有经验审计实际正增量可直接作证。

## 观察计数（24轮切片）

- lazySync 364（authority-refresh221、none143），gs.usrLand.refresh144、harvest210、plant62、water62、waterwheel.enter51、shopGiftbag.enter24、orderPalace.enter24、speedUpFree21、heartTick19、waterwheel.recv审计11、genOrder5、rejectOrder5、pearlPlace.recvOneKey4、orderFlower.finishOrder3、makeFlowerArt2、orderCustomer.finishOrder2，其余更低。
- 直接正经验：harvest210条均actualExpDelta>0，合计3074；orderFlower.finishOrder3条合计781；orderCustomer.finishOrder2条合计459。只能证明经验，不把接口数当金币/物资净收益。
- 失败日志：fmlLandStatusRefreshError37、waterwheelReceiveError11、videoShareClaimFailed2、mailClaimFailed2。当前没有风控/封禁证据，风险是单轮数百次请求的密集度。

## 可执行结论

1. **高优先、低风险**：`gs.fml.enter` 24轮37次全部失败(服务端码109)，0成功；已有 `AUTO_HANDLE_FML_LAND=0` 可停该刷新/公会地块扫描。先仅在测试号下一次安全重启时加入，观察错误消失、确认不误伤其它收益；若以后公会地块真正可用再恢复。
2. **中优先**：状态快照默认30秒，每次串联 lazySync→usrLand.refresh→fml.enter→waterwheel.enter；可评估放慢至60–120秒减少重复进入，但可能延后经验保护/水滴权威刷新，本批不改，仅记录需测试。
3. **保留**：harvest、订单提交、浇水和种植等有直接经验或为收获前置；不能因不直接出经验就关闭。福利宝箱冷启动8次 draw 是真实领取，之后调度未盲领；视频分享已有冷却。
4. **暂不盲关**：waterwheel recv/enter需要保留真实水滴来源；mail.pick经验预估未知跳过、分享已领冷却属游戏级拒绝，不能算成功收益；订单 gen/reject、palace/giftbag enter尚无足够独立收益证据也未找到明确安全开关，留作后续证据。
5. **队列现状**：requestQueue当前`maxRequestsPerCycle=0`(不限)、`minIntervalMs=0`，靠模块自限。以后可评估有限轮预算/最小间隔，但影响经验保护与步骤顺序，未实机不直接改。
6. **VIP风险边界**：普通 loop 仅在 `AUTO_VIP_TIMING` 显式开启时调用VIP时机动作；默认未开、此切片无VIP请求。月花自动购买只在专用 `AUTO_ONLY=month-flower-buy` 启，普通loop没有月花购买请求；仅靠操作调度，并非绕过。新增时点硬门与自动购买基础仍需接完整调度后才算完成。

## 下一步（实机预算）

- 00:03:30新款月花任务停现有worker后，按定时提醒以受控方式scan/buy，再恢复常驻env时追加`AUTO_HANDLE_FML_LAND=0`；其他安全开关保持一致。
- 下一轮只读观察一个时段：fml失败计数应归零、收花/种植/订单继续，guard0异常；若误伤其它收益再复盘并恢复。
