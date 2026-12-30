# 风险与说明

- 数据审计只放宽两类已核对项，不放宽任意缺字段、任意行删除；`c_flowerVase.coordinate` 省略不影响 work 内任何消费者，但如未来客户端展示或投影读取 coordinate，应另核。
- 控制台 dataSync=blocked 是 00:17 左右使用主号引用的一次凭据失败遗留状态，不代表 550.0.7 数据不兼容；本轮不伪造该状态。
- 后续正式同步需在运行空闲且主号按既有安排停止后由控制台 `/api/system/game-data/sync` 完成；不得直接改 runtime 指针绕过。
- 本轮未修改正在运行的新业务文件（如 special-order-submit-line、automation-state 等），它们属于并行会话。