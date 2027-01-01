# 进度

- 只读定位：顾客上限在 `getCustomerOrderDailyLimitStatus` 读静态配置；花架已有显式 `FLOWER_RACK_GROUP_SIZE` 覆盖。
- 顾客上限只新增正值整数覆盖与一条测试；未改官方数据或梯度/日计数规则。
- 为加载环境值短暂重启空闲控制台时发现主号刚被启动，随即恢复；为脱离托管后台又以独立进程重启一次，主号于 18:42:15 恢复运行。
- 最终 node PID 1940，主号 `desiredState=running`，测试号 `desiredState=stopped`；未额外启动测试号或发送游戏请求。
- c1 实际状态已确认 352、13、6 组、78 件。
