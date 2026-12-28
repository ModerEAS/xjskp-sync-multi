# 验收

## 自动验收（已过）

- [x] 红测先复现：成功结果未附 responseValue；包装不返回新快照；主循环 bare await 丢弃。
- [x] 成功且 awarded=true、回包含 $usrTot：合并出新快照、原快照不原地改变、同次成功只发一次请求。
- [x] 无奖、失败、关闭、等级未变或重复终态：不返回新快照，不改原值，不重发。
- [x] 最小编译/类型/差异门禁及直接相邻回归通过；未改预算、账本、默认值。

## 实机验收（2026-12-28 R41自然升级已通过）

- [x] 常规无optin thread114加载7b4a280后，R41自然升级19→20，cycle2真实分享领奖 awarded=true且响应含$usrTot；同轮水值5被立即采用并消耗，元宝实际+5，未见旧值延迟。仅只读观察，未制造升级。
- [x] 该次记录一次领奖事件，claimsToday=1、remainingToday=2、pending=null；后续无重复领取证据。R41全段healthBad0/otherGuardIssues0，最终guard正常、worker健康、主号stopped零操作。

未观察到自然升级时保持未验证，不以离线测试代替实机。
