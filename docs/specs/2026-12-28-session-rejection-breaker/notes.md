# Notes / 后续

- 名称 legacy：目录 `session-rejection-breaker` 沿用12-28计划，但新状态、代码、日志全部是中性业务拒绝语义；不要将5000文案当会话过期专用或已证根因。
- 首层默认关；独立env `AUTO_BUSINESS_REJECTION_BREAKER=1|true`。启用不改变任何既有奖励开关/设置默认。
- 人工reset需同 worker 的 `PROFILE_SETTINGS_PATH`/`PROFILE_ID` 或显式 `AUTO_BUSINESS_REJECTION_BREAKER_STATE_PATH`；先官方停止测试号并人工确认根因/恢复，再 `node work/repeated-business-rejection-breaker-reset.mjs`，再按现有流程人工启动。不要为测试主动制造5000。
- 实机最省请求：仅在批准窗口给测试号显式开env，用自然复发零主动探测观察；记录触发轮计数、触发后已发/被阻断/后续轮请求数、无重启和guard跨重启；不达标/不复发如实未验证。
- 若需把未上报的内部拒绝也纳入，须先证明模块身份与计数时机；不要直接读取/打印原始message或args。
