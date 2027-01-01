# 验收

- [x] `node --test work/order-config.test.mjs`：6 通过、0 失败。覆盖 351 未到 352、非法值 0 回退 350。
- [x] 实际 `getTargetArt` 在进程环境 13 下返回 `groupSize=13,targetGroups=6`。
- [x] 独立控制台启动后主号健康运行；c1 `step=cycleSummary`、`ok=true`；测试号保持停止。
- [x] 主号 live 状态 `projection.garden.customerOrders.dailyLimit.dailyLimit=352`。
- [x] 主号 live 花架目标及推荐 `groupSize=13`；目标花艺 `targetGroups=6,have=78,need=78`。
- [ ] 全仓全套测试未重跑；本次只跑直接相关测试与 live 状态核对。
