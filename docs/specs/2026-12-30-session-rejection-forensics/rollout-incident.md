# 2026-12-30 21:49 测试号重启误消费事故记录

- 状态：已止损、旧安全环境已恢复并经两个正常周期验证；游戏内金币损失不可撤销，无真实货币支付。
- 已读手册：AGENTS.md、workflow/automation/safety/code-gates（前文已读）；这是对已发生事故的如实记录，不是新功能。

## 原因与责任

lead为让控制台加载新 `businessRejectionBreakerEnabled` 设置模式，用官方API关闭旧控制台进程后，以新的最小环境重新启动了它，但**没有保存并复现旧控制台的进程环境**。旧进程一直带有安全启动参数：`AUTO_HANDLE_MATERIAL_SHOP=0`、`AUTO_HANDLE_FLOWER_UPGRADE=guard`、`FLOWER_UPGRADE_GUARD_WHITELIST=23002`、`AUTO_HANDLE_FML_LAND=0`（见既有资源计划和07:00前日志的 skip）。新进程没继承这四项，所以按代码默认开放了材料商店整篮购买、旧式花朵升级和FML土地扫描。这是lead未按重启前记录/比对环境的失误，不是新熔断功能或子代理改动造成的。

## 发生与止损

- 21:49:23 CST：只给测试号写入 `businessRejectionBreakerEnabled=true` 后启动新进程；主号持续stopped，未启动或写设置。
- 事故进程（13:49:23Z起）c1写日志时间21:49:37–39：材料商店连续8笔成功购买，合计**38,123金币**：农家肥×1 3,779、兽骨粉×1 4,951、蒜皮液×1 4,671、黄土×1 3,683、砂土×1 5,374、有机土×1 5,958、微光能量瓶×1 2,242、抑菌剂×2 7,465。另c1日志 `flowerUpgrade upgradedCount=4 failedCount=0`（4次成功升级；动作账本金额未记录）；还出现 `fmlLandScanError`，旧安全env下该步为 `fmlLandHarvestSkip disabled`。
- lead在读取c1状态时发现金币从启动前119,315掉到4,541，立即于c2用户停止阶段调用只测试号官方stop，HTTP200；未再恢复事故进程。之后检查完整事故窗动作（共146条，主要为正常自动收获/浇水/订单等，upgrade1条、shop8条）没有再发现可归属于本次缺env的其它成功缴费动作。
- 实际账面：金币119,315→4,541，净减少**114,774**；珍珠25,315→25,440（+125）、花坊币618→623（+5）、元宝1,677→1,727（+50）、经验62,793→63,199（+406）。这些是同轮所有收入/消耗混合后的终值差，不能把114,774全归升级；明确记录的材料支出38,123，4次升级的行为已确认但精确金币费用未被动作账本记录。已购材料/已升级效果留在游戏账号内，金币不能恢复。
- 全程仅测试号；没有花真钱、没有充值/支付、没有改主号设置或启动主号。

## 纠正和验证

- 通过官方 `/api/system/stop` 停止事故后控制台（当时唯一worker已被lead停掉，主号亦早已stopped）；用同一入口启动新控制台并为该新进程显式设置四项旧安全env。只在本次启动命令内设置，未写系统全局环境。
- 恢复后先只读核对测试号 `businessRejectionBreakerEnabled=true` 仍在、主号未变（不记录其内部数值）。21:57:05 CST仅启动测试号，新日志 c1/c2：`materialShopHandleSkip reason=disabled`、`flowerUpgradeGuardSkip reason=no-candidates`、`fmlLandHarvestSkip reason=disabled`，没有 materialShopBuyDone、flowerUpgrade、shop动作；金币维持4,541。c1/c2 cycleSummary ok、error0、healthy/unhealthy0、login normal、保护未触发。
- 事故进程安全开关当时仍未触发5000熔断条件；不能用这次周期证明熔断实机。恢复后测试号现在运行中，opt-in true且旧环境已恢复；仍只被动等自然5000复发，禁止为测试人工制造，禁止自动重登。

## 后续约束

- 以后重启控制台必须先从运行进程环境或已核实记录保存全部安全env，并在新进程首轮日志验证 skip；不能只重新读取账号设置就假设运行条件相同。此次违反既有资源计划“以后改环境...保留安全env”的教训再次确认。
- 本事故只产生游戏内资源损失，不涉及现实支付；不通过任何额外付费或超预算动作补回。
