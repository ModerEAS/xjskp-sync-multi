# 启动、登录、会话、同步与数据生命周期

## 可直接确认的入口信号

- 客户端包含 `bonbon_xcxLoginDlg` 界面标识，因此至少存在一个登录相关 UI 入口。证据：[snippet](../../../client-analysis/versions/370.0.22/generated/snippets/d99e8113fb286912.js)（原始 `game.js:[5215038, 5215058)`）。
- 客户端包含 `SyncExtCtrl` 控制器标识，因此存在名为同步扩展的控制器。证据：[snippet](../../../client-analysis/versions/370.0.22/generated/snippets/67106e7270ee4024.js)（`[6295152, 6295167)`）。
- `UsrCtrl` 与 `c_usr` 同时进入机器索引，构成用户控制器和用户配置引用的静态证据。证据：[UsrCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/dfec4105eedb2784.js)（`[5975244, 5975255)`）、[c_usr](../../../client-analysis/versions/370.0.22/generated/snippets/e35235634e6147f4.js)（`[539418, 539425)`）。
- `gs.act.syncBatchInfo` 同时作为接口和调用点出现，说明至少有一条活动批量同步请求名被直接作为调用参数使用。证据：[snippet](../../../client-analysis/versions/370.0.22/generated/snippets/46e34dfc9636b678.js)（`[6006744, 6006766)`）。

## 当前可写入的生命周期模型

当前索引可以确定“界面/控制器标识、配置标识、接口名和直接接口调用”四类静态事实。后续对某业务域的进入、刷新、操作和退出，应按下列证据链补全：

```text
入口界面或控制器 -> 相关 c_* 配置 -> gs.* 接口/调用点 -> 业务域文档
```

## 不可确认项

本轮没有把登录回调、会话令牌传递、全局启动顺序或事件总线订阅恢复为可证明的调用序列；因此不能把 `bonbon_xcxLoginDlg`、`SyncExtCtrl` 或 `gs.act.syncBatchInfo` 拼接为“完整登录—会话—同步流程”。这部分留待后续针对格式化源码的控制流/字符串调用分析，不能以现有自动化行为替代。

相关原始索引：[控制器](../../../client-analysis/versions/370.0.22/generated/controllers.json)、[界面](../../../client-analysis/versions/370.0.22/generated/dialogs.json)、[接口](../../../client-analysis/versions/370.0.22/generated/interfaces.json)、[调用点](../../../client-analysis/versions/370.0.22/generated/call-sites.json)。
