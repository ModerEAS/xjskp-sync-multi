# story 与叙事命名表面（370.0.22）

## 范围与结论强度

本文件只覆盖真实 `business-map.json` 的 `story` 一级域：22 个节点，含控制器、界面、接口、配置表和调用点五类静态证据（其中接口与调用点共享 4 个范围）。分类只来自 `370.0.22` 的 generated 产物、版本化 snippet 与正式 UTF-8 `game.js`；没有读取自动化代码，也不以自动化覆盖或行为决定归类。

“story”“cyclic”“chapter”“section”“recv”“resetGiftCd”“enter”“unlock”“Gift”“Review”等文字只转述客户端静态标识或请求名。它们不能单独证明剧情完成、奖励、解锁、选项、权限、路由、数据变化、请求成功或任何本地/服务端结果。

## 入口与静态表面

- **控制器表面**：`ActCyclicStoryCtrl` 与 `StoryMainCtrl` 被索引为本域控制器标识。这只证明静态入口表面存在，不确认创建顺序、路由、数据所有权或前置条件。证据：[ActCyclicStoryCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/366a39cecefaed49.js)（原始 `game.js:[6227019, 6227041)`）与 [StoryMainCtrl](../../../client-analysis/versions/370.0.22/generated/snippets/673317d933e74239.js)（`[6181389, 6181406)`）。
- **界面命名表面**：`StoryMainDlg`、`StoryMainReviewDlg`、`PStoryMainDlg`、`PStoryMainReviewDlg`、`ActCyclicStoryGiftDlg` 与 `ActCyclicStoryHelpDlg` 是本域代表性静态界面标识。`Review`、`Gift`、`Help` 等字样不确认界面内容、选项、奖励、流程状态或服务端结果。证据：[StoryMainDlg](../../../client-analysis/versions/370.0.22/generated/snippets/340d78931981a597.js)（`[503413, 503427)`）、[StoryMainReviewDlg](../../../client-analysis/versions/370.0.22/generated/snippets/ded5be3481937b2c.js)（`[3405491, 3405531)`）、[PStoryMainDlg](../../../client-analysis/versions/370.0.22/generated/snippets/92049e65a2f68425.js)（`[3409262, 3409279)`）、[PStoryMainReviewDlg](../../../client-analysis/versions/370.0.22/generated/snippets/35ff098d232ad8e9.js)（`[3407122, 3407145)`）、[ActCyclicStoryGiftDlg](../../../client-analysis/versions/370.0.22/generated/snippets/267f902cde793dae.js)（`[2625673, 2625717)`）与 [ActCyclicStoryHelpDlg](../../../client-analysis/versions/370.0.22/generated/snippets/43082bb71c176e52.js)（`[2627138, 2627182)`）。

## 数据与配置表面

`c_storyMainChapter`、`c_storyMainSection`、`c_actStory` 与 `c_actCyclicStory` 被索引为本域配置标识。这只确认客户端静态引用这些名字；未恢复表字段、行数据、章节或段落内容、加载顺序、缓存语义、选项、资格或任何规则。证据：[c_storyMainChapter](../../../client-analysis/versions/370.0.22/generated/snippets/092636bf89185107.js)（`[272377, 272397)`）、[c_storyMainSection](../../../client-analysis/versions/370.0.22/generated/snippets/48e258e3a20373fb.js)（`[272431, 272451)`）、[c_actStory](../../../client-analysis/versions/370.0.22/generated/snippets/351cb393daf64bf7.js)（`[5732529, 5736213)`）与 [c_actCyclicStory](../../../client-analysis/versions/370.0.22/generated/snippets/4a6f9d05eb395c50.js)（`[281822, 281840)`）。

## 接口与可确认操作入口

- **`storyMain` 命名空间**：`gs.storyMain.enter` 与 `gs.storyMain.unlock` 是当前可回溯的静态请求名。`enter` 和 `unlock` 只说明命名入口存在，不确认进入、解锁、前置条件、章节状态、权限、请求参数、响应或服务端结果。证据：[storyMain.enter](../../../client-analysis/versions/370.0.22/generated/snippets/e413fafd8492c5c3.js)（`[6181226, 6181246)`）与 [storyMain.unlock](../../../client-analysis/versions/370.0.22/generated/snippets/ead2cb2c4178d01b.js)（`[6181303, 6181324)`）。
- **`actCyclicStory` 命名空间**：`gs.actCyclicStory.recv` 与 `gs.actCyclicStory.resetGiftCd` 也是静态请求名。`recv`、`resetGiftCd` 和 `Gift` 均不证明接收、奖励、冷却、重置、状态变更、计时或任何本地/服务端结果。证据：[actCyclicStory.recv](../../../client-analysis/versions/370.0.22/generated/snippets/3cf5b8ae60344d94.js)（`[6226431, 6226455)`）与 [actCyclicStory.resetGiftCd](../../../client-analysis/versions/370.0.22/generated/snippets/c600bafd23d9219d.js)（`[6226536, 6226567)`）。

## 初始化、进入、刷新、操作与退出

| 阶段 | 当前静态证据 | 结论 |
| --- | --- | --- |
| 初始化 | 无独立 `init`/创建调用边 | 未确认数据加载来源、缓存、初始化时机或数据所有权。 |
| 进入 | `gs.storyMain.enter` | 仅确认静态请求名；不确认路由、调用顺序、前置条件、章节状态或服务端结果。 |
| 刷新 | 无独立 `refresh` 调用边 | 未确认刷新范围、缓存合并、重试、定时或界面更新。 |
| 操作 | `unlock`、`recv`、`resetGiftCd` 等名称 | 仅确认这些命名操作入口；不确认解锁、接收、奖励、重置、剧情完成、选项、权限或服务端结果。 |
| 退出 | 无独立退出调用边 | 不推断关闭界面、离开本域或状态清理流程。 |

上表的进入和操作结论分别由 [storyMain.enter](../../../client-analysis/versions/370.0.22/generated/snippets/e413fafd8492c5c3.js)（原始 `game.js:[6181226, 6181246)`）及 [actCyclicStory.resetGiftCd](../../../client-analysis/versions/370.0.22/generated/snippets/c600bafd23d9219d.js)（`[6226536, 6226567)`）支持；初始化、刷新与退出是当前地图未发现相应调用边的限制记录，并非反向证明客户端从未存在这些过程。

## 事件、定时与跨域边界

当前业务地图没有给出本域可验证的定时器、心跳、事件处理器、推送订阅、事件负载或跨域数据流控制流。`resetGiftCd` 的静态名称不能替代计时、冷却、事件或状态结果的证据。

`ActDunHuangDeerStoryDlg` 与 `ActDunHuangDeerStoryViewDlg` 被地图归入本域，但只记录为静态交叉命名表面；不在本文件展开活动实例、剧情流程、选项、奖励、权限或数据所有权。证据：[ActDunHuangDeerStoryDlg](../../../client-analysis/versions/370.0.22/generated/snippets/004dbb5895b31b92.js)（`[4363844, 4363898)`）与 [ActDunHuangDeerStoryViewDlg](../../../client-analysis/versions/370.0.22/generated/snippets/77a48f50f77f2874.js)（`[4391458, 4391509)`）。

每个上述重要引用均已逐项对照当前 [snippets/index.json](../../../client-analysis/versions/370.0.22/generated/snippets/index.json)、snippet 内容和 SHA256，并以正式输入 `work/game-pkg-latest/tar/game.js` 的 `Buffer.subarray(start, end)` 复核 UTF-8 半开范围。完整节点、调用边和分类边界见 [business-map.json](../../../client-analysis/versions/370.0.22/generated/business-map.json)、[interfaces.json](../../../client-analysis/versions/370.0.22/generated/interfaces.json) 与 [call-sites.json](../../../client-analysis/versions/370.0.22/generated/call-sites.json)。
