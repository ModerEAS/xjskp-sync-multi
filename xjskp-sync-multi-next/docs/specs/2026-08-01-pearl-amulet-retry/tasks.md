# 任务拆分

Status: Complete

## T1 护身符抵挡后尝试下一位候选人

状态：已完成

### 目标

在现有珍珠自动雇佣流程中识别 `$ext.iv`，并在安全上限内复用同一空坑位尝试下一位世界推荐玩家。

### 实施步骤

1. 增加护身符抵挡后重试下一候选人的周期回归测试，并确认当前实现失败。
2. 将预生成的单次雇佣动作执行改为受限的动态逐次规划。
3. 保留普通失败、成功、雇佣书不足和保留量逻辑。
4. 运行定向珍珠测试及相关回归。
5. 更新验收、进度和风险记录。

### 验收方式

- `node --test --test-name-pattern="amulet" work/inspect-garden-cycle.test.mjs`
- `node --test work/pearl-state.test.mjs`
- `node --test --test-name-pattern="pearl|Pearl|珍珠|amulet" work/inspect-garden-cycle.test.mjs`
- `node --check work/inspect-garden-dryrun.mjs`
- `git diff --check -- work/inspect-garden-dryrun.mjs work/inspect-garden-cycle.test.mjs docs/specs/2026-08-01-pearl-amulet-retry`
