# 备注与风险（task-128）

- 未实机验证：默认关闭由 env `AUTO_VIP_TIMING` 严格显式开启；未新增账号设置键，控制台不会识别新键。
- `gs.bag.use` 官方 schema `G.GS.usrIface.IArg_use` 为 `{iid:0,num:1,useDstValue:2}`；本任务按要求只发 `{iid:1008,num:1}`，合同以 `ignoredArgKeys:["useDstValue"]` 登记该可选字段。服务端是否容忍缺省未实测。
- `gs.rchgCard.recv` 在客户端仅有字面量调用 `{type:this.data.type}`；本地最新 game.js / g-data 未检索到对应 IArg schema，因此合同按 `literal` 登记。若后续客户端包出现 schema，应补充参数校验。
- 时间语义假设：`invalidTime`/`receiveTime` 采用客户端同款精确时间比较与本地自然日比较；支持毫秒/秒数值时间戳和可解析字符串。若服务端用其他格式，会被判未知并零请求。
- `cardMap` 键按 `"1"`（VIP 特权）读取；若线上结构不是以类型 1 为键，会被判 `vip-unknown` 不发。`expire` 字段未参与生效判定，沿用客户端 `isValid` 口径。
- 当前生效判定无法区分“未知”和“确定无 VIP”时一律未知阻断；空 `cardMap:{}` 视为确定无 VIP，允许用卡。`$nobleState:"unknown"` 一律未知；`$nobleState:"known-none"` 在缺 `cardMap` 时按无 VIP 处理（来自经验结算合成字段）。
- 背包只读取 `$usrTot.data/usr/usrTot` 下 `bag`/`itemMap` 的数字键；若实际同步包结构不同会 `bag-unknown` 不请求。
- 每日礼包仅依赖 `receiveTime` 是否落在本地今日；未解析 `receiveList`（客户端 `hasReceived` 同样只看 `receiveTime`）。若官方客户端已领但 `receiveTime` 未同步，存在重复请求风险；本地 `lastSuccessDay` 能防自动化自身当日重复。
- 单轮调用内至多 1 次请求；同轮用卡成功后礼包留待下一轮，需要真实新同步或回包合并出有效 VIP 才会发礼包。
- 失败/未知冷却 30 分钟；成功当日阻断再次发送；跨本地自然日后若账本仍满足条件可再尝试（用卡最多每日 1 次成功，礼包每日 1 次）。
- 状态目录 `runtime/system/vip-timing` 已加入 `RUNTIME_DIRS_TO_PRESERVE` 与打包测试；删除状态文件会丢失防重/冷却，按运维事故处理。
- 本次未运行全量回归、未实机、未调用控制台 API、未重启服务；并行任务对其它文件的改动未触碰。
