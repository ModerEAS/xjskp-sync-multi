# 备注

## 已确认（2026-12-16）

1. 主题方向：深色现代。
2. 范围：整站换肤 + 卡片架构。

## 风险

- 约 110 条 CSS 源码断言会失败（`system-ui-copy.test.mjs` 约 87 行、`system-public-app.test.mjs` 约 16 行、`system-public-app-ui.test.mjs` 约 8 行）。必须逐条按原意改写，不许删断言。
- 现有负向断言要保留原意：「丝绸建材」不占两倍宽、「材料商城」不占两倍或三倍宽。
- 假 DOM 夹具只实现了 `append` / `classList` / `setAttribute` / `hidden` 等；外壳加头 / 身 / 尾时不能用到它没有的能力。
- `system-queue-dashboard-view.test.mjs` 里有按函数名切片读源码的断言（`functionSlice`），重排函数顺序会失败。
- 容器查询（`@container`）需要 Chromium 105 以上；用户环境是 ego lite（Chromium），可用。
- 绿色包是否自动带上 `work/system/public/` 下的新文件，收尾时用 `system-package-plan.test.mjs` 验证。

## T1 视觉检查发现的既有缺陷（不是本次改动引入）

- 1600×1000 下「设置状态」提示条（`#settingsTransactionPanel`）会压在第一排卡片的标题上。
- 原因：`.monitor-panel` 写了 `grid-template-rows: auto minmax(0, 1fr)`，只够放「标题 + 卡片区」两个可见子块；一旦「设置状态」条或「自动化停止」横幅可见，就多出一个子块，第二行被算成 0px 高（实测行高 `68px 0px 514px`），提示条被挤进卡片区。
- 处理：T2 把监控面板改成纵向弹性布局，卡片区自己伸缩并内部滚动，子块数量变化不再影响排版。

## T3 记录

- `patchQueueCards` 在某张卡的数据缺失时传空对象（原来只有「为紫打call」这张卡这样处理）。现有流程里每个数据键都存在，行为不变；好处是以后加卡片时漏接数据不会让整个监控区崩掉。
- 既有红：`system-experience-guard-view.test.mjs` 2 条（期望对象缺 `settlementUncertain` 字段），不在本次范围，未修。
- 浏览器预览：T3 收尾时发现之前开的预览任务空间已被关闭（不是我主动关的），截图验收需要用户确认后再开。

## T4 / T5 记录

- 卡片尺寸登记：`lg` = 水车水滴、看视频奖励、到达型奖励领取、普通居民订单、花架金币；`full` = 经验保护；其余 `md`。用户定过的「丝绸建材、材料商城不占两倍宽」保持 `md`，并有测试守着。
- 网格用 `grid-auto-flow: row dense`：宽卡片占 2 格放不下时会留一个空格，后面的窄卡片会回填。卡片在页面上的先后顺序不变，只是空格被补上。
- `lg` 的「容器够宽」用容器查询（`@container cards (min-width: 612px)`）判断：两列各 300px 加间距。不支持容器查询的旧浏览器里 `lg` 卡片只占 1 格，不会破版。
- 开关行里的状态字（「开启」「关闭」「默认关闭」）原来一律是绿色，「关闭」也绿，容易误读，改成中性色。
- 「设置状态」提示条在 T2 之后已不再压住卡片（监控面板改成纵向弹性布局）。
- 浏览器预览空间：用户 2026-12-16 同意重开，之后的截图都在新空间里完成。

## 收尾记录（2026-12-16）

- 同一棵树上还有另一项在途工作（阶段三解耦）改了这些文件，**不是本次改动**：`work/inspect-garden-dryrun.mjs`、`work/request-queue.mjs`、`work/request-queue.test.mjs`、`work/request-queue-activation.test.mjs`、`work/status-document-store.mjs`、`work/status-document-state.test.mjs`、`docs/specs/2026-12-16-architecture-decoupling/progress.md`。本次没有碰它们。
- 前后对比截图在仓库外：`C:\Users\user\ego-shots\console-ui-20261216\`（`before-1600.png`、`after-1600.png`、`before-1600-full.png`、`after-1600-full.png`，以及各任务的过程截图）。
- 没做的事：
  - 浅色主题（用户选「深色现代」）。
  - 手机端专门适配（只保证不横向溢出）。
  - 在真实系统上的人工验收（M5）。
- 后续建议：
  - 「莳花纪闻」「花笺集芳」两个页签在有数据时的排版还没看过，预览账号没有这两类数据。
  - 卡片最小宽度 300px 是初值；如果 1920 以上宽屏觉得卡片太窄，调 `styles-guard-summary.css` 里 `.queue-matrix` 的 `minmax` 即可，容器查询阈值（612px）要跟着改成「两倍最小宽度加间距」。

## 不确定点

- 卡片最小宽度 300px 是初值，等 T4 截图后再定。
- 去掉 `queue-layout-*` 编号类后，有 4 条断言要改写。

## 预览与截图

- 预览服务用 `work/fixtures/task4-game-version-visible-server.mjs`：临时目录、假账号、worker 被拦截、零外部请求，可以安全看界面。
- 截图放仓库外的临时目录，不入库。Draft 阶段的「改动前」截图在 `C:\Users\user\ego-shots\console-ui-20261216\`（before-1600.png、before-1600-full.png）。
