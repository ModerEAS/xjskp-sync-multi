# 验收标准

Status: Frozen

## 自动验收

- [x] 官方源码基线：测试/文档固定 `advList.includes(count + 1)` 视频桶识别和 `skip({}) → recv({})` 普通领取顺序，不把视频桶改为直接 recv。（T1 离线完成）
- [x] 设置层：父开关默认 `true`，子开关默认 `false`。（T2 离线完成）
- [x] 设置层：`mergeProfileSettings` 可分别保存两个布尔值，拒绝字符串或数字。（T2 离线完成，另覆盖 null）
- [x] 设置链：settings API 与 runtime settings 文件保留两个键，账号之间互不影响。（T2 离线完成）
- [x] 自动化层：父开关关闭时不调用 `gs.waterwheel.recv/skip`，返回 `actionCount=0`、`receivedCount=0`，并记录 `profile-setting-disabled`。（T3 离线完成）
- [x] 自动化层：开关开启时，既有“权威水滴不足 + 目标土地组 + 非视频桶”领取路径不变。（T3 完整循环回归通过）
- [x] 自动化层：视频桶且子开关关闭时不调用 `skip/recv`，原因是 `next-bucket-video-retained`。（T3 离线完成）
- [x] 自动化层：视频桶且子开关开启时，请求顺序严格为当前桶 `gs.waterwheel.skip({}) → gs.waterwheel.recv({})`，不得直接 recv，也不得先移动到下一桶。（T3 离线完成）
- [x] 自动化层：skip 失败时不调用 recv；skip 成功但 recv 失败时停止本轮且不重复 skip。（T3 离线完成）
- [x] 自动化层：recv 成功后按普通桶基础范围 3–7 校验水滴和同步状态，并计入 `receivedCount`/`videoBaseReceivedCount`。（执行层 T3 完成，状态汇总 T4 已暴露）
- [x] 状态层：父开关关闭时 `waterwheel.autoReceiveEnabled === false`、`pendingWaterwheelActions` 为空、水车队列 `pending === 0`。（T4 离线完成）
- [x] 状态层：profile 配置开启但 `AUTO_HANDLE_WATERWHEEL=0` 时，`configuredAutoReceiveEnabled === true`、`effectiveAutoReceiveEnabled === false`、原因是 `runtime-disabled`，且不改写 profile。（T4 离线完成）
- [x] 状态层：同时暴露父子开关各自的 configured/effective 值和 `videoBaseReceivedCount`；父关闭时子配置值保留但 effective 为 false；skip 本身不伪造水滴，复合动作成功后由 recv 记录基础水滴。（T4 离线完成）
- [x] 状态层：开关关闭时仍保留水滴、水桶余量、下一桶和视频桶信息。（T4 离线完成）
- [x] 独立性：关闭水车水桶领取不直接关闭挑水工免费水，不绕过种植/浇水缺水门禁。（T6 离线完整循环与独立步骤证据）
- [x] UI：水车卡片存在父开关 `waterwheelBucketReceiveToggle` 和下级开关 `waterwheelVideoBucketSkipToggle`。（T5 离线完成）
- [x] UI：父关闭或无账号时子开关置灰；重新开启父开关后恢复已保存的子开关值。（T5 离线完成）
- [x] UI：两个开关 checked/disabled/文案可增量回显，重复渲染不产生无意义 DOM 写入。（T5 离线完成）
- [x] UI：checked 只跟随当前 profile 保存值；旧运行状态或 `AUTO_HANDLE_WATERWHEEL=0` 只能显示实际未生效提示，不能把已保存的勾选值改掉。（T5 离线完成）
- [x] UI：子开关旁明确说明其效果是免看视频领取当前桶基础 3–7 水滴，不是丢弃当前桶或推进到下一桶。（T5 离线完成）
- [x] UI：两个开关变更分别调用 profile settings API；保存失败能回滚对应控件。（T5 离线完成，复用既有账号设置事务与控件强制回显链）
- [x] 回归：相关定向测试、`npm run check`、`npm test` 通过。（T6 全量 955/955）

## 人工验收

- [ ] 选择账号后，“水车水滴”卡片显示父开关“领取水车水桶”和缩进子开关“跳过视频桶”；首次未配置账号分别显示开启、关闭。
- [ ] 关闭开关后刷新页面仍显示关闭，水滴/水桶/下一桶信息仍可见。
- [ ] 开启开关后刷新页面仍显示开启。
- [ ] 父开关关闭时子开关置灰；父开关重新开启后子开关恢复此前保存值。
- [ ] 未选择账号时两个开关均置灰。
- [ ] （需单独授权真实账号运行）父开关关闭后的下一轮日志无 `gs.waterwheel.recv/skip`。
- [ ] （需单独授权真实账号运行）父开启、子关闭时遇到视频桶无 `skip/recv`；子开启时同一桶日志严格出现 `skip → recv` 并获得基础水滴。
- [ ] （需单独授权真实账号运行）模拟或遇到 skip/recv 部分失败后，本轮不重复写；下一轮先 enter，并按刷新后的当前桶状态选择直接 recv 或重新 `skip → recv`。

## T1 阶段验收记录

- [x] 普通桶在门禁通过时仍生成单步 `recvWaterwheelBucket`。
- [x] 视频桶且子开关关闭时无动作，reason 为 `next-bucket-video-retained`。
- [x] 视频桶且子开关开启时仅生成有序复合动作 `skip → recv`，没有直接 recv 或下一桶推断。
- [x] 父开关关闭时动作为空，资源状态仍保留，子开关保存意图不被覆盖。
- [x] 状态层和受影响水车循环定向测试通过；T1 不以此冒充执行层、UI 或真实账号验收。

## T2 阶段验收记录

- [x] 父默认 true、子默认 false；历史账号缺失字段可兼容补默认值。
- [x] 显式父 false、子 true 均被 normalize 保留，父关闭不会清除子开关保存值。
- [x] API 白名单接受两个新键，非法非布尔输入返回 400/`INVALID_PROFILE_SETTINGS` 且不污染已保存值。
- [x] API 保存后的 runtime settings 文件同时包含父 false、子 true。
- [x] `main/alt` 两个 profile 的账号文件和 runtime settings 文件互相隔离。
- [x] T2 四个设置链测试文件 117/117 通过；未以此冒充 T3 执行层或 T5 UI 验收。

## T3 阶段验收记录

- [x] 自动化默认值、严格布尔 normalize 和实时 runtime settings resolver 已覆盖。
- [x] profile 父关闭与 `AUTO_HANDLE_WATERWHEEL=0` 分别产生 `profile-setting-disabled`、`runtime-disabled`，且父关闭不清除子配置值。
- [x] 父关闭零写、子关闭保留、子开启严格 `skip → recv` 均有请求序列断言，参数均为 `{}`。
- [x] skip mock 返回同一桶状态后仍立即 recv，证明实现不依赖 skip 推进 count 或切换下一桶。
- [x] skip 失败不 recv；recv 失败时 skip/recv 各一次且本轮停止，失败阶段可审计。
- [x] enter 后父开关热关闭时不再发送 skip/recv；skip 成功期间父开关热关闭时不发送 recv，并记录停止原因与阶段。
- [x] 成功样本由 recv 增加 5 水滴，复用既有权威刷新与 3–7 差值诊断并计为一次领取；skip 不单独计数。
- [x] 完整 `inspect-garden-cycle.test.mjs` 184/184、T3 核心 7/7、热关闭 2/2、水车循环 17/17、水车状态 10/10、`npm run check` 通过。
- [x] T3 未扩展状态/队列/UI schema，也未以离线 mock 冒充真实账号验收。

## T4 阶段验收记录

- [x] 父 profile 开关关闭时，父 configured/effective 均为 false；子 configured=true 仍保留、effective=false，短名均表示 effective。
- [x] profile 父子均开启但 `AUTO_HANDLE_WATERWHEEL=0` 时，configured 保持 true、effective 归零、原因是 `runtime-disabled`，profile 文件未被改写。
- [x] 父开关未生效时 pending 动作和队列数量均为 0，规则明确不调用 `skip/recv`，同时保留水滴、桶余量、下一桶及视频标记。
- [x] 子关闭的视频桶显示保留且 pending=0；子开启的视频桶显示一个 `skip → recv` 复合待处理动作且 pending=1。
- [x] 普通桶成功计为 total/normal/videoBase=`1/1/0`；视频桶基础领取成功计为 `1/0/1`；skip 失败不伪造领取计数。
- [x] loop refresh 实时重算开关、pending 和资源，本次动作/领取计数保持为 0，既有最后一次水滴流转展示不被覆盖。
- [x] 完整 `inspect-garden-cycle.test.mjs` 185/185、T4 主代理定向 8/8、水车状态 10/10、`npm run check` 通过。
- [x] T4 未修改公共 UI、控件保存与失败回滚逻辑，也未以离线状态产物冒充真实账号验收。

## T5 阶段验收记录

- [x] 水车卡片父子控件、固定文案与 16px 子级缩进均由静态 DOM/CSS 测试覆盖。
- [x] 缺失 profile 字段时父开关默认勾选、子开关默认不勾选；无账号时父子均 disabled。
- [x] 父开关关闭不会清除已勾选的子开关；父重新开启后子 checked 保持 true 且恢复可用。
- [x] runtime disabled 只更新水车状态文本，不改父子 checked；控件值严格来自 profile settings。
- [x] 父子五个动态字段逐项只写对应叶节点或属性；相同新对象快照零属性写、零结构写。
- [x] 两个 change handler 分别保存父子 setting，失败回滚映射分别指向对应控件。
- [x] T5 focused 测试 49/49、renderer 16/16、app 31/31、`npm run check` 与相关 `node --check` 通过。
- [x] T5 未修改自动化执行或状态规划逻辑；未启动服务、未操作账号，也未把静态 UI 测试冒充浏览器人工验收。

## T6 阶段验收记录

- [x] `npm test` 实际执行全部 `work/*.test.mjs`，最终 955/955 通过，0 失败、0 跳过、exit code 0。
- [x] `npm run check` 通过；check 未覆盖的 1 个生产 UI 文件与 8 个相关测试文件补充 `node --check`，9/9 通过。
- [x] `git diff --check` 与 6 份需求文档尾随空白检查通过；LF→CRLF 仅为 Git 工作区提示。
- [x] 水车父开关早退后仍继续独立执行 free-water step；已有完整循环同时证明免费水路径可运行、种植/浇水仍受权威水滴门禁约束。
- [x] 最终 diff 审查确认 6 个生产文件、8 个测试文件均在 Frozen 范围内，目标项目外 tracked 差异为 0。
- [x] 自动验收已全部完成；页面人工验收和真实账号写操作验收继续保持未勾选，没有用离线 mock 冒充真实运行。
- [x] Frozen `spec.md`、`tasks.md` 保持原文；T6 只收口 `acceptance.md`、`progress.md`、`notes.md`。

## 明确不以此冒充验收的证据

- 只看到设置文件包含新键，不能证明执行层没有发送请求。
- 只看到 UI 开关变化，不能证明自动化进程读取了新值。
- 只看到水车卡片仍有状态，不能证明关闭时待处理动作已归零。
- 只看到 `gs.waterwheel.skip` 返回成功，不能证明基础水滴已领取；必须看到后续 `recv` 及其水滴/桶状态同步结果。
- 离线 mock 通过不能替代真实账号运行验证；真实验证必须取得当次授权。
