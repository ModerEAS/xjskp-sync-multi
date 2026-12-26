function iface(domain, name, argKeys = [], options = {}) {
  const [, namespace, method] = /^gs\.([^.]+)\.(.+)$/.exec(name) || [];
  // options.argSchema：客户端方法名被混淆、IArg schema 名与推导规则不一致时显式指定。
  // 例：gs.taskSys.<混淆方法名> 的 schema 是 G.GS.TaskSysIface.IArg_RecvLvlRwd，
  // 按 IArg_<method> 推导会得到不存在的名字。
  // options.composed：客户端用 "gs."+this._ifaceName+".方法名" 动态拼接口名（例如为紫打call），
  // 客户端包里既没有连续字面量，也没有对应的 IArg schema；改由 extractComposedInterfaceEvidence
  // 按「_ifaceName 赋值 + 动态拼接口名 + 参数字段」验证，不再按 IArg schema 校验。
  const evidence = options.composed
    ? "composed"
    : options.dynamic
      ? "dynamic-schema"
      : options.reference
        ? "reference"
        : options.literal
          ? "literal"
          : "schema";
  const sortedArgKeys = Object.freeze([...argKeys].sort());
  const ignoredArgKeys = Array.isArray(options.ignoredArgKeys) && options.ignoredArgKeys.length
    ? Object.freeze([...options.ignoredArgKeys].sort())
    : null;
  return Object.freeze({
    iface: name,
    domain,
    evidence,
    ...(options.composed
      ? { argKeys: sortedArgKeys, ...(ignoredArgKeys ? { ignoredArgKeys } : {}) }
      : options.literal || options.reference
        ? {}
        : {
          argSchema: options.argSchema || `G.GS.${namespace}Iface.IArg_${method}`,
          argKeys: sortedArgKeys,
          ...(ignoredArgKeys ? { ignoredArgKeys } : {}),
        }),
  });
}

export const AUTOMATION_GAME_CONTRACT = Object.freeze({
  interfaces: Object.freeze([
    iface("session", "gs.index.login", [], { literal: true }),
    iface("session", "gs.usr.lazySync"),
    iface("session", "gs.usr.heartTick"),

    iface("garden", "gs.usrLand.refresh"),
    iface("garden", "gs.usrLand.plant", ["landId", "flowerId"]),
    iface("garden", "gs.usrLand.plantBatch", ["landIds", "flowerId"]),
    iface("garden", "gs.usrLand.water", ["landId"]),
    iface("garden", "gs.usrLand.waterBatch", ["landIds"]),
    iface("garden", "gs.usrLand.harvest", ["landId"]),
    iface("garden", "gs.usrLand.harvestOneKey"),
    iface("garden", "gs.usrLand.speedUpFree"),
    iface("cultivate", "gs.cultivate.upgrade", ["flowerId"]),
    // 订单驱动新花培育开种：{flowerId}；客户端 ICultivate.cultivate / IArg_cultivate={flowerId:0}；默认关。
    iface("cultivate", "gs.cultivate.cultivate", ["flowerId"]),
    // 已成熟培育成果领取：{flowerId}；客户端 ICultivate.recv / IArg_recv={flowerId:0}。
    iface("cultivate", "gs.cultivate.recv", ["flowerId"]),

    iface("resident-order", "gs.orderFlower.enter"),
    iface("resident-order", "gs.orderFlower.finishOrder", ["boxId"]),
    iface("resident-order", "gs.orderFlower.finishSatinOrder", [], { literal: true }),
    iface("resident-order", "gs.orderFlower.finishDecorateOrder", [], { literal: true }),
    // 视频单（广告单）走 gs.usr.share {shareId, ext:IShareExt}，不是 orderFlower 接口。
    iface("resident-order", "gs.usr.share", ["shareId", "ext"]),
    // 居民订单里程碑奖励：{target:1..4}
    iface("resident-order", "gs.orderFlower.recvOrderRwd", ["target"]),
    // 视频单「补发」奖励（客户端原始拼写 ressuie），官方 DS IArg={}；本工程只记录、不发送。
    iface("resident-order", "gs.orderFlower.ressuieOrderRwd"),
    // 以下四个是项目内部"权威快照"标识符，只在本地字符串比较中使用，从不发送请求，
    // 因此不做 IArg schema 校验（客户端包里也没有对应 IArg）。
    iface("resident-order", "gs.orderFlower.finish", [], { reference: true }),
    iface("resident-order", "gs.orderFlower.refreshOrder", [], { reference: true }),
    iface("customer-order", "gs.orderCustomer.enter", [], { reference: true }),
    iface("customer-order", "gs.orderCustomer.refreshOrder", [], { reference: true }),
    iface("customer-order", "gs.orderCustomer.genOrder", ["guestNpcIdList"]),
    // 官方 IArg 是 {npcId:0, guestNpcIdList:1}（game.js@8330285 起 OrderCustomerCtrl），
    // 客户端调用 request2("...finishOrder",{npcId:e,guestNpcIdList:r})。本工程只发 npcId，
    // guestNpcIdList 是访客 NPC 可选载荷，故登记为 ignoredArgKeys（不发送、不参与全等校验）。
    iface("customer-order", "gs.orderCustomer.finishOrder", ["npcId"], { ignoredArgKeys: ["guestNpcIdList"] }),
    iface("customer-order", "gs.orderCustomer.rejectOrder", ["npcId"], { ignoredArgKeys: ["guestNpcIdList"] }),
    iface("customer-order", "gs.flowerArt.makeFlowerArt", ["vaseId", "flowersIds", "num"]),
    iface("palace-order", "gs.orderPalace.enter"),
    iface("palace-order", "gs.orderPalace.finishOrder"),
    iface("palace-order", "gs.orderPalace.refreshOrder"),
    iface("team-order", "gs.orderTeam.takeOrder", ["isAgree", "isCost"]),
    iface("team-order", "gs.orderTeam.submitOrder"),
    iface("team-order", "gs.orderTeam.refreshOrder"),
    iface("team-order", "gs.orderTeam.recvRwd"),
    iface("team-order", "gs.orderTeam.storeOrder"),
    iface("team-order", "gs.orderTeam.takeStoredOrder", ["npcId"]),

    iface("flower-rack", "gs.flowerRack.sell", ["rackId", "iid", "num"]),
    iface("flower-rack", "gs.flowerRack.sellOneKey", ["sellMap"]),
    iface("flower-rack", "gs.flowerRack.recvSellMoney", ["rackId"]),
    iface("flower-rack", "gs.flowerRack.recvOneKey", ["standId"]),
    iface("material-shop", "gs.shopCultivate.enter"),
    iface("material-shop", "gs.shopCultivate.refresh"),
    iface("material-shop", "gs.shopCultivate.buy", ["shopId"]),
    iface("material-shop", "gs.shopCultivate.buyOneKey", [], { literal: true }),
    // 商城礼包（视频/分享奖励补丁）：enter 只读拉列表，免费礼包领取仍走 gs.usr.share（ext.id=shopId）；
    // buy 是付费分支，本工程只记录、不调用。默认关闭，见 docs/specs/2026-12-08-video-share-rewards。
    iface("shop-giftbag", "gs.shopGiftbag.enter"),
    iface("shop-giftbag", "gs.shopGiftbag.buy", ["shopId", "num"]),

    iface("family-land", "gs.fml.enter", [], { literal: true }),
    iface("family-land", "gs.fmlLand.harvest", ["landIds"]),
    iface("family-land", "gs.fmlLand.harvestAll"),
    iface("free-water", "gs.freeWater.recv", ["idx"]),
    iface("waterwheel", "gs.waterwheel.enter"),
    iface("waterwheel", "gs.waterwheel.skip"),
    iface("waterwheel", "gs.waterwheel.recv"),

    iface("pearl", "gs.pearl.recvDailyFree"),
    iface("pearl", "gs.pearl.getRecommendList"),
    iface("pearl", "gs.pearl.getHireStateByUids", ["uids"]),
    iface("pearl", "gs.pearl.refresh"),
    iface("pearl", "gs.pearlPlace.hire", ["placeId", "dstUid"]),
    iface("pearl", "gs.pearlPlace.recv", ["placeId"]),
    iface("pearl", "gs.pearlPlace.recvOneKey"),

    // 到达型等级奖励（历史档位补领，见 docs/specs/2026-12-08-level-paid-reward §10.2）。
    // 客户端证据：game.js@8262720 G.TaskCtrl_sys.getLvlRewardInfo + 同类的
    //   request2("gs.taskSys.<混淆方法名>", { classify: this.d.classify, lvl: e })
    // IArg 证据：mo.DS.setSingle("G.GS.TaskSysIface.IArg_RecvLvlRwd", { classify: 0, lvl: 1 })
    //   —— 方法名在客户端被混淆，schema 名仍是 IArg_RecvLvlRwd，所以显式指定 argSchema。
    // 只发任务系统等级奖励（c_task_sys_lvl.rwdO），不会产生经验。
    iface("level-reward", "gs.taskSys.recvLvlRwd", ["classify", "lvl"], {
      argSchema: "G.GS.TaskSysIface.IArg_RecvLvlRwd",
    }),
    // 客户端证据：game.js@8320039 RoadGrowCtrl.recv -> request2("gs.roadGrow.recv", { id: e })；
    // IArg：mo.DS.setSingle("G.GS.roadGrowIface.IArg_recv", { id: 0 })。
    // 只领 c_task_roadGrow 的节点奖励（元宝/随机土壤），不会产生经验。
    iface("level-reward", "gs.roadGrow.recv", ["id"]),
    // 成长之路宝箱（c_task_roadGrow.$grade/$gradeReward，idx = 下标 0..3，不是门槛值）。
    // 客户端证据：game.js@8325419 RoadGrowCtrl.recvBox -> request2("gs.roadGrow.recvBox",{idx:e})；
    //   入口 PRoadGrowRewardItem._tap_itemIcon@4166217；红点 Red_roadGrow.logic_rwdBox@406239
    //   （score >= $grade[idx] 且 gradeRecord 内无该 idx）。
    // IArg 证据：mo.DS.setSingle("G.GS.roadGrowIface.IArg_recvBox",{idx:0}) @8064256。
    // 只发宝箱奖励（金币/VIP特权卡/花种），不含经验道具(2)。
    iface("level-reward", "gs.roadGrow.recvBox", ["idx"]),
    // 周活跃任务（c_task_week 5 行 30260001..30260005，门槛 100/200/350/500/650）。
    // 客户端证据：game.js@8384704 TaskCtrl_week.recv -> request2("gs.taskWeek.recv",{id:e})；
    //   入口 PTaskCell._tap_btn_get@2797004；进度 taskTot.week.progress[3026]、已领 recvMap[taskId]。
    // IArg 证据：mo.DS.setSingle("G.GS.taskWeekIface.IArg_recv",{id:0}) @8065822。
    // 奖励 = 元宝+水滴/雇佣书/加速卡/花坊币，不含经验道具(2)。
    iface("task-week", "gs.taskWeek.recv", ["id"]),
    // 花艺三线「达档即领」（c_flowerCollect type=11/12/13，见 work/collection-state.mjs）。
    // 客户端证据：game.js 里 G.CollectRwdMgr.recv(type) -> request2("gs.collectRwd.recv", { type: t })；
    // IArg 证据：mo.DS.setSingle("G.GS.collectRwdIface.IArg_recv", { type: 0 })。
    // 注意本工程**只发 type**（不是 {id}）：服务端按 type 判定该线的可领档位。
    // recvArtCreateRwd / recvArtCreateRwdByVase 不登记（死接口 / 需先做出作品的另一条玩法）。
    iface("collection", "gs.collectRwd.recv", ["type"]),

    // 成就累计里程碑单次领取（work/achievement-claim-gate.mjs）：只发白名单免费项 {id}，不发 recvOneKey。
    // 客户端证据：game.js TaskCtrl_ach.recv → request2("gs.taskAch.recv", { id: e })。
    // IArg 证据：mo.DS.setSingle("G.GS.TaskAchIface.IArg_recv",{id:0})（真实 schema 名 TaskAch 大写）。
    // c_task_ach 17 条奖励均花种/花瓶，不含经验道具(2)，经验归类见 experience-settlement-iface.mjs。
    iface("achievement", "gs.taskAch.recv", ["id"], { argSchema: "G.GS.TaskAchIface.IArg_recv" }),

    iface("main-task", "gs.taskMain.recv", [], { literal: true }),
    iface("daily-task", "gs.taskDly.enter", [], { literal: true }),
    iface("daily-task", "gs.taskDly.recv", [], { literal: true }),
    iface("daily-task", "gs.taskDly.recvBox", [], { literal: true }),
    iface("benefit-box", "gs.benefitBox.draw", [], { literal: true }),

    // ── 邮件（系统/补偿/活动结算邮件）自动领取，见 runtime/tmp/module-patch/impl-mail.md ──
    // 客户端证据：game.js@5857614 G.MailMgr.enter -> request2("gs.mail.getList", {}, ...)；
    //   @5854331 G.MailCtrl.pick -> request2("gs.mail.pick", {msId, allId})；
    //   @5857692 G.MailMgr.pickOneKey -> request2("gs.mail.pickOneKey", {})。
    // IArg 证据：mo.DS.setSingle("G.GS.mailIface.IArg_getList",{}) / IArg_pick {msId:0,allId:1}
    //   / IArg_pickOneKey {} / IArg_read|oper|del 同为 {msId:0,allId:1} / IArg_delOneKey {mode:...}。
    // 本工程实际只发 gs.mail.pick（列表来自 gs.usr.lazySync 的 mailTot）；getList 只在
    // 同步里缺 mailTot 时用作补拉。read/oper 不发；del/delOneKey 是删除，永不发送，
    // 但 work/mail-state.mjs 的 MAIL_IFACES 里保留了这 7 个字面量，而契约集合必须与代码字面量
    // 集合完全相等（work/runtime-artifact-baseline.test.mjs），所以 7 个全部登记。
    iface("mail", "gs.mail.getList"),
    iface("mail", "gs.mail.pick", ["msId", "allId"]),
    iface("mail", "gs.mail.pickOneKey"),
    iface("mail", "gs.mail.read", ["msId", "allId"]),
    iface("mail", "gs.mail.oper", ["msId", "allId"]),
    iface("mail", "gs.mail.del", ["msId", "allId"]),
    iface("mail", "gs.mail.delOneKey", ["mode"]),
    // ── 为紫打call（tmpType 5801）每日免费道具，见 docs/specs/2026-12-09-gameplay-handbook/activities.md §4.3 ──
    // 客户端证据：PActYzCallPanel._dailyRecv@4207059 → gMgr.actYzCallCtrl.dailyRecv(batchId)；
    //   面板 _initUI 进界面就自动调 ⇒ 等价行为。
    // 接口名来源：ActYzCallCtrl.ctor_b 里 `this._ifaceName="actYzCall"`，dailyRecv 里是
    //   request2("gs."+this._ifaceName+".dailyRecv",{batchId:e},…)。包里没有连续字面量，
    //   也没有 G.GS.actYzCallIface.IArg_dailyRecv 这条 DS schema（只有 G.IActYzCallExt），
    //   所以按 composed 证据登记，由 _ifaceName 分段 + 动态拼接口名 + 参数字段验证。
    // 纯领取：每日免费 3 个荧光棒（道具 1034，不产经验）；档位奖必须先投棒，本工程不做投棒。
    iface("act-yz-call", "gs.actYzCall.dailyRecv", ["batchId"], { composed: true }),
    // ── 每日签到 + 累计签到档位奖励，见 runtime/tmp/module-patch/impl-signin.md §1 ──
    // 客户端证据：game.js@1081858 G.SignCtrl.sign(patchDay) -> request2("gs.sign.sign",{patchDay})；
    //   recvGradeRwd(i) -> request2("gs.sign.recvGradeRwd",{gradeIdx})；
    //   sign_seven(day) -> request2("gs.sign.sign_seven",{day})。
    // IArg 证据：mo.DS.setSingle("G.GS.signIface.IArg_sign",{patchDay:0})
    //   / IArg_recvGradeRwd {gradeIdx:0} / IArg_sign_seven {day:0}
    //   / G.GS.signTypeIface.IArg_enter|IArg_recv {type:0}。
    // gs.sign.enterSign 是 @1316529 埋点入口 dailySign -> request2("gs.sign.enterSign",{point:[15,bi]})，
    //   1546 条 DS schema 里**没有对应 IArg**（埋点接口不声明），故按 literal 登记。
    // sign_seven / signType.* 依赖活动期或渠道身份，只登记、不发送（见 work/sign-state.mjs）。
    // c_sign / c_signReward 全表奖励道具为 {1,7,11,957,1001,1002,1223,1401~1436,21281}，不含经验(2)。
    iface("sign", "gs.sign.enterSign", [], { literal: true }),
    iface("sign", "gs.sign.sign", ["patchDay"]),
    iface("sign", "gs.sign.recvGradeRwd", ["gradeIdx"]),
    iface("sign", "gs.sign.sign_seven", ["day"]),
    iface("sign", "gs.signType.enter", ["type"]),
    iface("sign", "gs.signType.recv", ["type"]),
    iface("cyclic-note", "gs.actCyclicNote.enter", ["batchId"], { dynamic: true }),
    iface("cyclic-note", "gs.actCyclicNote.recvTaskRwd", ["batchId", "taskId"]),
    iface("cyclic-story", "gs.actCyclicStory.enter", ["batchId"], { dynamic: true }),
    iface("cyclic-story", "gs.actCyclicStory.recvOrderRwd", ["batchId", "orderIdx"]),
    // ── 一日 VIP 特权卡用卡 + 每日 VIP 礼包（默认关闭，未实机；vip-timing-impl）──
    // 客户端证据：game.js UT.useItem→ItemUseDlg→usrCtrl.use(iid,num,0)→request2("gs.bag.use",{iid,num,useDstValue})
    //   / RchgCardCtrl.recv→request2("gs.rchgCard.recv",{type:this.data.type})。
    // IArg 证据：mo.DS.setSingle("G.GS.usrIface.IArg_use",{iid:0,num:1,useDstValue:2})；
    //   本工程只发 {iid:1008,num:1}，useDstValue 是可选目标槽（忽略项）。
    // gs.rchgCard.recv 在 game.js / g-data 中未找到对应 IArg schema，按 literal 登记；只发 {type:1}。
    iface("vip-timing", "gs.bag.use", ["iid", "num"], { argSchema: "G.GS.usrIface.IArg_use", ignoredArgKeys: ["useDstValue"] }),
    iface("vip-timing", "gs.rchgCard.recv", [], { literal: true }),
    // ── 月度 VIP 专属花单次购买（默认关闭、未实机；month-flower-gate）──
    // 客户端证据：game.js MonthFlowerCtrl.buy -> request2("gs.monthFlower.buy", {}, ...)；
    //   PShopNobleCell._tap_btn_buy 先 UT.isNoble() 再 checkItemEnough，随后才调 buy。
    // IArg 证据：mo.DS.setSingle("G.GS.monthFlowerIface.IArg_buy", {})；参数为空对象。
    // 只买当前 monthFlower 指向的月度专属种子 1 颗；不触碰返场/其它商品/多颗。
    iface("month-flower", "gs.monthFlower.buy"),
  ]),
  responseSchemaRoots: Object.freeze([
    "G.ISyncData",
    "G.IUsrTot",
    "G.IUsrLandTot",
    "G.ICultivateTot",
    "G.IOrderFlowerTot",
    "G.IOrderCustomerTot",
    "G.IOrderPalaceTot",
    "G.IOrderTeamTot",
    "G.IFlowerArtTot",
    "G.IFlowerRackTot",
    "G.IShopCultivate",
    "G.IFmlTot",
    "G.IWaterwheel",
    "G.IFreeWater",
    "G.IPearlTot",
    "G.ITaskTot",
    "G.IActTot",
    "G.IStatisticsTot",
    "G.IVideoDouble",
    "G.IRchgTot",
  ]),
});

function splitTopLevelFields(literal) {
  const fields = [];
  let start = 1;
  let quote = null;
  let escaped = false;
  let depth = 0;
  for (let index = 1; index < literal.length - 1; index += 1) {
    const ch = literal[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "{" || ch === "[") depth += 1;
    else if (ch === "}" || ch === "]") depth -= 1;
    else if (ch === "," && depth === 0) {
      fields.push(literal.slice(start, index));
      start = index + 1;
    }
  }
  if (start < literal.length - 1) fields.push(literal.slice(start, -1));
  return fields;
}

function parseSchemaLiteral(literal) {
  const schema = {};
  for (const field of splitTopLevelFields(literal)) {
    const match = /^\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*:\s*([\s\S]+?)\s*$/.exec(field);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (/^-?\d+(?:\.\d+)?$/.test(rawValue)) schema[key] = Number(rawValue);
    else if (rawValue === "true" || rawValue === "false") schema[key] = rawValue === "true";
    else if (rawValue === "null") schema[key] = null;
    else if (
      (rawValue.startsWith('"') && rawValue.endsWith('"'))
      || (rawValue.startsWith("'") && rawValue.endsWith("'"))
    ) {
      schema[key] = rawValue.slice(1, -1);
    } else {
      schema[key] = rawValue;
    }
  }
  return schema;
}

function findObjectEnd(source, objectStart) {
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let index = objectStart; index < source.length; index += 1) {
    const ch = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "{") depth += 1;
    else if (ch === "}" && --depth === 0) return index;
  }
  return -1;
}

export function extractGameProtocolEvidence(sourceText) {
  const source = String(sourceText || "");
  const literalInterfaces = new Set(source.match(/\bgs(?:\.[A-Za-z0-9_$]+){2,}\b/g) || []);
  const argSchemas = new Map();
  const allSchemas = new Set();
  const needle = 'mo.DS.setSingle("';
  let position = 0;
  while ((position = source.indexOf(needle, position)) >= 0) {
    const nameStart = position + needle.length;
    const nameEnd = source.indexOf('"', nameStart);
    if (nameEnd < 0) break;
    const name = source.slice(nameStart, nameEnd);
    const objectStart = source.indexOf("{", nameEnd);
    if (objectStart < 0) break;
    const objectEnd = findObjectEnd(source, objectStart);
    if (objectEnd < 0) break;
    allSchemas.add(name);
    if (/^G\.GS\.[A-Za-z0-9_$]+Iface\.IArg_[A-Za-z0-9_$]+$/.test(name)) {
      argSchemas.set(name, parseSchemaLiteral(source.slice(objectStart, objectEnd + 1)));
    }
    position = objectEnd + 1;
  }
  return { literalInterfaces, argSchemas, allSchemas };
}

// 动态拼接接口名（`"gs."+this._ifaceName+".方法名"`）的提取：
// 客户端活动控制器在 ctor_b 里给 this._ifaceName 赋值（如 "actYzCall"），方法体里再拼出完整接口名。
// 做法：按每个 `this._ifaceName="xxx"` 赋值切段（到下一个赋值之前），在本段里找
// `"gs."+this._ifaceName+".方法"` 紧跟的对象字面量，解析出参数字段。
// 这样「方法定义在基类、赋值在子类」的写法不会被误配到别的控制器上（段内才算）。
export function extractComposedInterfaceEvidence(sourceText) {
  const source = String(sourceText || "");
  const assignments = [...source.matchAll(/this\._ifaceName\s*=\s*["']([A-Za-z0-9_$]+)["']/g)].map((match) => ({
    ifaceName: match[1],
    start: match.index,
  }));
  const composed = new Map();
  for (let index = 0; index < assignments.length; index += 1) {
    const assignment = assignments[index];
    const segmentEnd = index + 1 < assignments.length ? assignments[index + 1].start : source.length;
    const segment = source.slice(assignment.start, segmentEnd);
    for (const match of segment.matchAll(/"gs\."\s*\+\s*this\._ifaceName\s*\+\s*"\.([A-Za-z0-9_$]+)"\s*,\s*\{/g)) {
      const method = match[1];
      const objectStart = assignment.start + match.index + match[0].length - 1;
      const objectEnd = findObjectEnd(source, objectStart);
      if (objectEnd < 0) continue;
      const fields = Object.keys(parseSchemaLiteral(source.slice(objectStart, objectEnd + 1))).sort();
      const iface = `gs.${assignment.ifaceName}.${method}`;
      const previous = composed.get(iface);
      if (!previous) {
        composed.set(iface, { fields, occurrences: 1 });
      } else if (Array.isArray(previous.fields) && previous.fields.join("\0") === fields.join("\0")) {
        previous.occurrences += 1;
      } else {
        // 同一接口出现两种参数形状：按「无法确认」处理（fields=null），交给上层判不兼容。
        composed.set(iface, { fields: null, occurrences: previous.occurrences + 1 });
      }
    }
  }
  return composed;
}

export function auditAutomationGameContract(sourceText, contract = AUTOMATION_GAME_CONTRACT) {
  const evidence = extractGameProtocolEvidence(sourceText);
  const composedEvidence = extractComposedInterfaceEvidence(sourceText);
  const reasons = [];
  const interfaceResults = [];
  for (const entry of contract.interfaces || []) {
    if (entry.evidence === "reference") {
      interfaceResults.push({ ...entry, present: true });
      continue;
    }
    if (entry.evidence === "literal") {
      const present = evidence.literalInterfaces.has(entry.iface);
      if (!present) reasons.push(`missing-interface:${entry.iface}`);
      interfaceResults.push({ ...entry, present });
      continue;
    }
    if (entry.evidence === "composed") {
      const found = composedEvidence.get(entry.iface);
      const present = Boolean(found && Array.isArray(found.fields));
      if (!present) {
        reasons.push(`missing-composed-interface:${entry.iface}`);
      } else {
        const ignored = new Set(entry.ignoredArgKeys || []);
        const expected = [...(entry.argKeys || [])].sort();
        const actual = found.fields.filter((field) => !ignored.has(field));
        if (expected.join("\0") !== actual.join("\0")) {
          reasons.push(`composed-interface-fields-changed:${entry.iface}:expected=${expected.join(",")}:actual=${actual.join(",")}`);
        }
      }
      interfaceResults.push({ ...entry, present });
      continue;
    }
    const schema = evidence.argSchemas.get(entry.argSchema);
    const present = Boolean(schema);
    if (!present) {
      reasons.push(`missing-argument-schema:${entry.argSchema}`);
    } else {
      // ignoredArgKeys：官方 IArg 里存在、但本工程不发送的可选入参。
      // 例：gs.orderCustomer.finishOrder/rejectOrder 官方是 {npcId, guestNpcIdList}，
      // 我们只发 {npcId}。这类字段视为"可选新增"，不破坏既有契约；
      // 不在 ignoredArgKeys 内的新增字段仍然报错，避免整体放水。
      const ignored = new Set(entry.ignoredArgKeys || []);
      const expected = [...(entry.argKeys || [])].sort();
      const actual = Object.keys(schema).filter((field) => !ignored.has(field)).sort();
      if (expected.join("\0") !== actual.join("\0")) {
        reasons.push(`argument-schema-fields-changed:${entry.argSchema}:expected=${expected.join(",")}:actual=${actual.join(",")}`);
      }
    }
    interfaceResults.push({ ...entry, present });
  }
  for (const schemaName of contract.responseSchemaRoots || []) {
    if (!evidence.allSchemas.has(schemaName)) reasons.push(`missing-response-schema:${schemaName}`);
  }
  return {
    compatible: reasons.length === 0,
    reasons,
    interfaceResults,
    responseSchemaResults: (contract.responseSchemaRoots || []).map((schemaName) => ({
      schemaName,
      present: evidence.allSchemas.has(schemaName),
    })),
  };
}
