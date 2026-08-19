# 验收标准

Status: Frozen

## 自动验收

- [x] `submitOrder` 响应后，300ms 锁和 `experienceGuardVerifyAfterAction` 并行启动。
- [x] 经验复核耗时小于 300ms 时，网关使用并行等待模型，不再串行叠加 runner 的 300ms。
- [ ] 经验复核耗时大于 300ms 时，需在真实延迟 fixture 中进一步核对网关释放时间；实现已使用 `Promise.all` 等待复核完成。
- [x] runner 未经过官方锁网关时仍等待原 `nextActionMs`；经过网关时不重复等待。
- [x] 49/99 触发保护、reservation 相关测试通过；异常恢复定向组团测试通过。

验证命令：

```text
node --test work/team-order-runner.test.mjs work/account-command-gateway.test.mjs
node --test work/team-order-experience-history.test.mjs work/order-state.test.mjs
```

结果：组团 runner 105/105、账号网关 22/22、组团经验历史与订单状态 59/59 通过。

## 人工验收

- [ ] 在实际 402.0.8 运行日志中核对连续提交间隔和官方客户端节奏。
- [ ] 核对异常响应、超时和经验复核失败不会绕过保护。
