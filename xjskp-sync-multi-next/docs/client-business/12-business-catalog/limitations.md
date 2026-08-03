# 未解析与未分类限制（370.0.22）

## 当前统计

- 机器业务地图共 3,064 个发现项，已分类 1,153 个，未分类 1,911 个；当前未分类原因均为 `no-client-domain-evidence`。证据：[business-map.json](../../../client-analysis/versions/370.0.22/generated/business-map.json)。
- [unresolved.json](../../../client-analysis/versions/370.0.22/generated/unresolved.json) 当前为空，表示现有规则没有记录到“以 `gs` 为根的动态计算属性”；这不是“客户端没有动态调用”的证明。
- 格式化后的源码可再次解析，但格式化不会恢复压缩/混淆前的全部业务语义。证据：[game.formatted.js](../../../client-analysis/versions/370.0.22/generated/game.formatted.js)、[manifest](../../../client-analysis/versions/370.0.22/manifest.json)。

## 不能据此断言的内容

1. 不能从 `*Ctrl`、`*Dlg`、`c_*` 或 `gs.*` 名称单独推导完整业务流程、权限、请求参数或服务端响应。
2. 不能把未分类项当作无业务含义或不再维护的代码；它们只是不满足当前机器分类规则。
3. 不能由登录相关界面标识推导会话令牌、登录回调与全局启动顺序。相关正面证据只到 [bonbon_xcxLoginDlg](../../../client-analysis/versions/370.0.22/generated/snippets/d99e8113fb286912.js)（`game.js:[5215038, 5215058)`）和 [SyncExtCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/67106e7270ee4024.js)（`[6295152, 6295167)`）。

## 后续处理

Task 8 应每次选择一个一级域；Task 9 在没有独立一级域时，应每次选择一个证据边界清晰的拆包，均结合控制器、界面、接口、配置和调用边补足人工说明。若要降低未分类比例，应先新增可验证的客户端证据规则和 fixture 回归测试，再重新生成版本化产物。不得通过读取现有自动化目录来改变客户端分类。
