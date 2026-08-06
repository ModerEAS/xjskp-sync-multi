# 进度记录

## 2026-08-05

- 状态：**Frozen**（用户确认 3 个决策点后冻结）。
- 决策结论：
  1. 环境变量 `XJSKP_ALLOWED_HOSTS` 完全移除（配置入口唯一化为控制台）。
  2. 配置形式：逗号分隔列表。
  3. UI 入口：内嵌面板（非弹窗）。
- 需求来源：用户报告「开启节点小宝，代理 IP 加端口访问返回 LOCAL_REQUEST_FORBIDDEN」。
- 已做只读侦察：
  - 确认当前服务（PID 6612）为新版 `server.mjs --open`，监听 `0.0.0.0:43722`，本机 /api/health 200 正常。
  - 确认 `XJSKP_ALLOWED_HOSTS` 环境变量（机器/用户/进程级）均为空 → 白名单为空 → 节点小宝 CGN 地址被 403。
  - 确认现有机制：`work/system/local-request-guard.mjs` 的 `allowedHosts` 在 guard 创建时固化；`server.mjs` CLI 从环境变量解析一次传入；白名单变更需重启服务。
  - 确认控制台 UI 结构：`index.html` topbar 布局、`app.js` 模块化加载、独立 view 模块（如 experience-guard-view.js）可复用。
  - 确认 `runtime/settings/` 目录当前为空，`runtime-settings-store.mjs` 为 profile 级原子写存储，可参考其模式（但 normalizeProfileSettings 白名单式过滤不可直接复用）。
- 未修改任何业务代码（Draft 阶段只允许只读侦察与文档）。

### Task 1：system-settings-store 持久化（已完成）

- 新增 `work/system/system-settings-store.mjs`：`createSystemSettingsStore`，原子写（tmp + rename + 写队列），`read()`/`write()`/`exists()`/`drain()`；`exists()` 区分「从未保存」与「已保存空数组」。
- 新增 `work/system-system-settings-store.test.mjs`：写入后可读、覆盖写、空/损坏文件容错、并发写队列全部通过。

### Task 2：guard 动态更新白名单（已完成）

- `createLocalRequestGuard` 返回对象新增 `setAllowedHosts(hosts)`，内部重新归一化白名单并立即生效。
- `work/system-local-request-guard.test.mjs` 新增用例：未设置拒绝 → 设置后放行 → 清空后恢复拒绝，全部通过。

### Task 3：server API 与启动加载（已完成）

- `server.mjs` 新增 `GET /api/system/settings` 与 `POST /api/system/settings`（校验 → 持久化 → `setAllowedHosts` 立即生效）；`listen()` 启动时 `systemSettingsStore.exists()` 为真则加载持久化白名单。
- 已删除 server.mjs CLI 的 `XJSKP_ALLOWED_HOSTS` 环境变量解析，全仓无残留（grep 0 matches）。
- `work/system-server.test.mjs` 29/29 通过，新增 3 个集成用例：保存后立即放行（A8）、非法 400 不落盘（A9）、启动加载持久化（A10）。

### Task 4：前端内嵌面板 UI（已完成）

- 新增 view 模块 `work/system/public/allowed-hosts-view.js`（parse/format 纯函数），`work/allowed-hosts-view.test.mjs` 5/5 通过。
- `index.html` topbar 新增「远程访问设置」按钮，`</header>` 后新增内嵌面板（非弹窗，含 textarea 逗号分隔输入与保存按钮）。
- `app.js` 新增 `toggleRemoteAccessPanel`/`loadSystemSettings`/`saveAllowedHosts`，事件绑定 + 初始化加载。
- `styles.css` 新增 `.remote-access-panel` 系列样式。
- `system-ui-copy.test.mjs` 新增面板静态断言测试通过（ok 20）；仅既有测试 17 失败（见 notes.md，与本次需求无关）。

### Task 5：全量回归（已完成）

- `allowed-hosts-view + local-request-guard + system-settings-store`：34/34 通过。
- `system-server.test.mjs`：29/29 通过。
- `system-public-app.test.mjs`：29/29 通过（app.js 改动无回归）。
- `system-ui-copy.test.mjs`：19/20（测试 17 为既有失败，详见 notes.md）。

### 下一步

- 由用户人工验收 M1-M3（打开面板、配置 100.66.1.2 保存、节点小宝访问验证、清空后恢复 403）。
