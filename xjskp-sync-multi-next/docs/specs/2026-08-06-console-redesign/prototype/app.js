/* ============================================================
   控制台重构原型 · 交互模拟
   仅用于静态原型演示，不包含真实业务逻辑
   特性：中文习惯数字四分位 · 大 Tab 账号切换 · 全站状态联动
   ============================================================ */

// ---- 中文习惯数字四分位（四位一组） ----
// 12480 -> 1,2480    1284560 -> 128,4560
function cn4(n) {
  const s = String(n);
  return s.replace(/\B(?=(\d{4})+(?!\d))/g, ',');
}

// ---- 视图切换 ----
const VIEW_TITLES = {
  overview: '总览',
  control: '任务控制',
  monitor: '自动化监控',
  orders: '订单记录',
  settings: '设置',
};

const navItems = document.querySelectorAll('.nav-item');
const pageTitle = document.getElementById('page-title');

navItems.forEach((item) => {
  item.addEventListener('click', () => {
    const view = item.dataset.view;
    navItems.forEach((n) => n.classList.toggle('active', n === item));
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    const target = document.getElementById(`view-${view}`);
    if (target) target.classList.add('active');
    pageTitle.textContent = VIEW_TITLES[view] || view;
  });
});

// ---- 账号数据模型（每账号独立，数据隔离） ----
const ACCOUNTS = {
  alpha: {
    avatar: 'A', name: '账号 Alpha',
    badge: 'ok', badgeText: '● 运行中', cred: 'accent', credText: '凭据已验证',
    server: '百花庭 8 区', level: 46, exp: 12480, expMax: 18200,
    topStatus: '运行中', topDot: 'ok',
    // 总览 KPI
    task: '循环运行中', taskSub: '▲ 已稳定运行 2h 34m',
    cycle: '14 / 47',
    double: '18m 42s',
    risk: 0, riskSub: '近 1 小时无错误',
    // 土地概况
    landHarvest: '42 / 58', landHarvestBar: 72,
    landNext: '约 6 分钟后', landNextBar: 88,
    // 水资源概况（水滴数 = 现有/最高可拥有，非 VIP 上限 65）
    waterNow: 48, waterMax: 65, waterCart: 12, waterVideo: ['是 · 视频', 'accent'], waterCarrier: 8,
    // 雇佣概况
    hire: 86, hireSlots: '3 / 5', pearl: 4590,
    // 资产概况
    gold: 1284560, yuan: 12800, flower: 680, material: '320 / 146',
    // 订单概况（当日完成 / 当日上限；下一单：冷却剩余 / 可提交 / 视频订单）
    ordResident: '28 / 60',
    ordMaterial: '18 / 40', ordMaterialNext: ['约 12 分钟后', 'idle'],
    ordSatin: '25 / 30', ordSatinNext: ['可提交', 'ok'],
    // 自动化监控 · 普通居民订单 6 槽位（ready/video/refill/blocked/empty）
    ordinarySlots: [
      { mode: 'ready', req: ['荔枝*2', '肉包子*1'] },
      { mode: 'video' },
      { mode: 'refill', sec: 8 },
      { mode: 'ready', req: ['竹筒饭*3'] },
      { mode: 'blocked' },
      { mode: 'empty' },
    ],
    // 自动化监控 · 莳花纪闻（统计 / 阶段 / 3 订单面板）
    cyclicStory: {
      auto: true,
      phaseStatus: '可提交冷却结束且库存充足的订单',
      stats: [['待提交', '1'], ['阶段', '2'], ['阶段剩余', '1d 12h'], ['当前订单', '1 / 3'], ['集芳笺', '326'], ['经验订单', '3 / 5']],
      orders: [
        { label: '提交面板 1', kind: 'ready', statusText: '可提交', flower: '轻紫大花葱 × 12', id: '本单只消耗这一种花 · 花朵 ID 3052', metrics: [['需求 / 库存', '12 / 18'], ['冷却', '已结束'], ['残页', '26'], ['经验', '+1,240'], ['金币', '+9,800']] },
        { label: '提交面板 2', kind: 'cooling', statusText: '冷却中，暂不可提交', flower: '蓝叶苏铁 × 8', id: '本单只消耗这一种花 · 花朵 ID 3053', metrics: [['需求 / 库存', '8 / 14'], ['冷却', '4m 12s'], ['残页', '12'], ['经验', '+980'], ['金币', '+7,600']] },
        { label: '提交面板 3', kind: 'shortage', statusText: '库存不足，缺 4 朵', flower: '粉鹤芋 × 6', id: '本单只消耗这一种花 · 花朵 ID 3054', metrics: [['需求 / 库存', '6 / 2', 'shortage'], ['冷却', '已结束'], ['残页', '5'], ['经验', '+760'], ['金币', '+5,400']] },
      ],
    },
    // 自动化监控 · 组团订单归档（最近 7 天，按天分组）
    teamArchive: {
      total: 12,
      days: [
        { date: '08-06', items: [
          { time: '11:42', renewal: ['元宝续开', 'accent'], submitted: 4, refreshed: 1, skipped: 0, exp: '+2,8600', gold: '+24,0000', htmlName: '花朵图鉴/1024' },
          { time: '09:15', renewal: ['普通轮', 'idle'], submitted: 2, refreshed: 0, skipped: 1, exp: '+1,5200', gold: '+12,5000' },
        ] },
        { date: '08-05', items: [
          { time: '21:03', renewal: ['元宝续开', 'accent'], submitted: 3, refreshed: 2, skipped: 0, exp: '+2,4000', gold: '+20,6000', htmlName: '花朵图鉴/1025' },
          { time: '14:37', renewal: ['普通轮', 'idle'], submitted: 5, refreshed: 0, skipped: 1, exp: '+1,8600', gold: '+15,2000' },
        ] },
        { date: '08-04', items: [
          { time: '18:20', renewal: ['元宝续开', 'accent'], submitted: 4, refreshed: 1, skipped: 0, exp: '+2,6800', gold: '+23,1000', htmlName: '花朵图鉴/1026' },
          { time: '10:44', renewal: ['普通轮', 'idle'], submitted: 3, refreshed: 1, skipped: 0, exp: '+1,7400', gold: '+14,8000' },
        ] },
      ],
    },
    // 风险预警 [文本, badge 类]
    riskItems: {
      error: ['0 · 正常', 'ok'],
      login: ['已登录', 'ok'],
      cred: ['完整', 'ok'],
      double: ['已开启', 'accent'],
    },
    // 自定义控制项
    ctl: {
      expGuard: 0.5, autoOrdinary: true, flowerArt: '305101',
      pearlReserve: 100, matMidnight: true, matStart: '23:50', matCost: 2,
      autoStory: true, team49: true, teamPaid: false, teamGuard: 2,
    },
    // 启动向导步骤状态（done / active / pending）
    wizard: ['done', 'done', 'active'],
    wizardText: ['凭据完整', '已登录游戏', '等待开始循环'],
    // 订单记录 [时间, 挑战人数, 放行金币(0=等待), 结果]
    orders: [
      ['08-06 11:42', 99, 1240000, '已放行', 'ok'],
      ['08-06 09:15', 72, 0, '等待', 'idle'],
      ['08-05 21:03', 101, 1310000, '已放行', 'ok'],
      ['08-05 14:37', 85, 0, '等待', 'idle'],
      ['08-03 16:52', 98, 1198000, '已放行', 'ok'],
    ],
    credAccount: '账号 Alpha · 最后验证 08-06 09:28',
    credBadge: '完整 · 已验证',
    overviewAlert: '✔ 系统运行正常 · 当前账号循环稳定运行中',
    ordersAlert: '⚠ 组团订单挑战保护已开启 · 99 人阈值触发时自动放行',
  },
  beta: {
    avatar: 'B', name: '账号 Beta',
    badge: 'idle', badgeText: '○ 待命', cred: 'idle', credText: '凭据未验证',
    server: '凌波阁 3 区', level: 38, exp: 6210, expMax: 16000,
    topStatus: '待命', topDot: 'idle',
    // 总览 KPI
    task: '待命', taskSub: '未启动循环',
    cycle: '—',
    double: '—',
    risk: 0, riskSub: '暂无错误',
    // 土地概况
    landHarvest: '12 / 40', landHarvestBar: 30,
    landNext: '约 22 分钟后', landNextBar: 42,
    // 水资源概况（水滴数 = 现有/最高可拥有，非 VIP 上限 65）
    waterNow: 26, waterMax: 65, waterCart: 5, waterVideo: ['否 · 普通', 'idle'], waterCarrier: 3,
    // 雇佣概况
    hire: 32, hireSlots: '2 / 5', pearl: 1280,
    // 资产概况
    gold: 386200, yuan: 5600, flower: 210, material: '96 / 58',
    // 订单概况（当日完成 / 当日上限；下一单：冷却剩余 / 可提交 / 视频订单）
    ordResident: '12 / 60',
    ordMaterial: '6 / 40', ordMaterialNext: ['视频订单', 'accent'],
    ordSatin: '9 / 30', ordSatinNext: ['约 42 分钟后', 'idle'],
    // 自动化监控 · 普通居民订单 6 槽位
    ordinarySlots: [
      { mode: 'refill', sec: 15 },
      { mode: 'ready', req: ['桂花糕*2'] },
      { mode: 'empty' },
      { mode: 'ready', req: ['竹筒饭*1', '荔枝*1'] },
      { mode: 'video' },
      { mode: 'empty' },
    ],
    // 自动化监控 · 莳花纪闻
    cyclicStory: {
      auto: true,
      phaseStatus: '可提交冷却结束且库存充足的订单',
      stats: [['待提交', '2'], ['阶段', '2'], ['阶段剩余', '2d 05h'], ['当前订单', '2 / 3'], ['集芳笺', '184'], ['经验订单', '2 / 5']],
      orders: [
        { label: '提交面板 1', kind: 'ready', statusText: '可提交', flower: '星河映蕊 × 10', id: '本单只消耗这一种花 · 花朵 ID 3021', metrics: [['需求 / 库存', '10 / 16'], ['冷却', '已结束'], ['残页', '8'], ['经验', '+1,080'], ['金币', '+8,600']] },
        { label: '提交面板 2', kind: 'cooling', statusText: '冷却中，暂不可提交', flower: '粉樱月见草 × 8', id: '本单只消耗这一种花 · 花朵 ID 3022', metrics: [['需求 / 库存', '8 / 9'], ['冷却', '6m 40s'], ['残页', '3'], ['经验', '+860'], ['金币', '+6,900']] },
        { label: '提交面板 3', kind: 'ready', statusText: '可提交', flower: '金白德鸢 × 6', id: '本单只消耗这一种花 · 花朵 ID 3023', metrics: [['需求 / 库存', '6 / 7'], ['冷却', '已结束'], ['残页', '1'], ['经验', '+640'], ['金币', '+5,100']] },
      ],
    },
    // 自动化监控 · 组团订单归档
    teamArchive: {
      total: 6,
      days: [
        { date: '08-04', items: [
          { time: '18:20', renewal: ['元宝续开', 'accent'], submitted: 4, refreshed: 1, skipped: 0, exp: '+2,6800', gold: '+23,1000', htmlName: '花朵图鉴/2041' },
          { time: '10:44', renewal: ['普通轮', 'idle'], submitted: 3, refreshed: 1, skipped: 0, exp: '+1,7400', gold: '+14,8000' },
        ] },
        { date: '08-03', items: [
          { time: '20:11', renewal: ['普通轮', 'idle'], submitted: 2, refreshed: 0, skipped: 0, exp: '+1,3800', gold: '+11,2000' },
        ] },
      ],
    },
    // 风险预警 [文本, badge 类]
    riskItems: {
      error: ['0 · 正常', 'ok'],
      login: ['未登录', 'warn'],
      cred: ['未验证', 'warn'],
      double: ['已开启', 'accent'],
    },
    // 自定义控制项
    ctl: {
      expGuard: 0.5, autoOrdinary: false, flowerArt: '301722',
      pearlReserve: 80, matMidnight: true, matStart: '23:40', matCost: 1,
      autoStory: true, team49: false, teamPaid: false, teamGuard: 3,
    },
    // 启动向导步骤状态
    wizard: ['done', 'pending', 'pending'],
    wizardText: ['凭据完整', '已登录游戏', '等待开始循环'],
    // 订单记录
    orders: [
      ['08-04 18:20', 99, 1205000, '已放行', 'ok'],
      ['08-04 10:44', 96, 0, '等待', 'idle'],
    ],
    credAccount: '账号 Beta · 最后验证 08-05 17:12',
    credBadge: '未验证',
    overviewAlert: '○ 账号 Beta 处于待命状态 · 尚未启动循环',
    ordersAlert: '○ 当前账号尚未开启组团订单挑战保护',
  },
  gamma: {
    avatar: 'G', name: '账号 Gamma',
    badge: 'danger', badgeText: '● 凭据错误', cred: 'danger', credText: '凭据无效',
    server: '云梦泽 1 区', level: 29, exp: 1050, expMax: 12000,
    topStatus: '已停止', topDot: 'danger',
    // 总览 KPI
    task: '已停止', taskSub: '3 次错误，等待处理',
    cycle: '—',
    double: '—',
    risk: 3, riskSub: '3 个错误需处理',
    // 土地概况
    landHarvest: '3 / 22', landHarvestBar: 14,
    landNext: '约 40 分钟后', landNextBar: 10,
    // 水资源概况（水滴数 = 现有/最高可拥有，非 VIP 上限 65）
    waterNow: 9, waterMax: 65, waterCart: 1, waterVideo: ['否 · 普通', 'idle'], waterCarrier: 0,
    // 雇佣概况
    hire: 8, hireSlots: '1 / 5', pearl: 210,
    // 资产概况
    gold: 88200, yuan: 900, flower: 45, material: '12 / 30',
    // 订单概况（当日完成 / 当日上限；下一单：冷却剩余 / 可提交 / 视频订单）
    ordResident: '0 / 60',
    ordMaterial: '0 / 40', ordMaterialNext: ['—', 'idle'],
    ordSatin: '0 / 30', ordSatinNext: ['—', 'idle'],
    // 自动化监控 · 普通居民订单 6 槽位（凭据错误，全空）
    ordinarySlots: [
      { mode: 'empty' }, { mode: 'empty' }, { mode: 'empty' },
      { mode: 'empty' }, { mode: 'empty' }, { mode: 'empty' },
    ],
    // 自动化监控 · 莳花纪闻（凭据错误，未运行）
    cyclicStory: {
      auto: false,
      phaseStatus: '等待进入阶段 2',
      stats: [['待提交', '0'], ['阶段', '1'], ['阶段剩余', '—'], ['当前订单', '0 / 3'], ['集芳笺', '12'], ['经验订单', '0 / 5']],
      orders: [
        { label: '提交面板 1', kind: 'waiting', statusText: '等待阶段 2', messageText: '活动开始后刷新订单' },
        { label: '提交面板 2', kind: 'waiting', statusText: '等待阶段 2', messageText: '活动开始后刷新订单' },
        { label: '提交面板 3', kind: 'waiting', statusText: '等待阶段 2', messageText: '活动开始后刷新订单' },
      ],
    },
    // 自动化监控 · 组团订单归档（凭据错误，无记录）
    teamArchive: { total: 0, days: [] },
    // 风险预警 [文本, badge 类]
    riskItems: {
      error: ['3 · 需处理', 'danger'],
      login: ['登录失败', 'danger'],
      cred: ['无效', 'danger'],
      double: ['已开启', 'accent'],
    },
    // 自定义控制项
    ctl: {
      expGuard: 0.3, autoOrdinary: false, flowerArt: 'none',
      pearlReserve: 50, matMidnight: false, matStart: '23:30', matCost: 0,
      autoStory: false, team49: false, teamPaid: false, teamGuard: 1,
    },
    // 启动向导步骤状态
    wizard: ['pending', 'pending', 'pending'],
    wizardText: ['凭据完整', '已登录游戏', '等待开始循环'],
    // 订单记录（凭据错误，暂无新订单）
    orders: [],
    credAccount: '账号 Gamma · 凭据无效，请重置',
    credBadge: '无效',
    overviewAlert: '⚠ 账号 Gamma 凭据错误 · 任务已停止，请重置凭据',
    ordersAlert: '⚠ 账号凭据错误，无法获取订单记录',
  },
};

const $ = (id) => document.getElementById(id);

// ---- 经验保护提示 ----
// 距升级经验 = 当前等级满经验 - 当前经验
// 距保护线经验 = expMax * (1 - 保护阈值%) - 当前经验（≤0 表示保护已生效）
function expUpgradeHint(acct) {
  return `距升级还需 ${cn4(acct.expMax - acct.exp)} 经验`;
}
function expGuardHint(acct) {
  const guardLine = acct.expMax * (1 - acct.ctl.expGuard / 100);
  const diff = Math.floor(guardLine - acct.exp);
  return diff <= 0 ? '保护已生效' : `距保护线 ${cn4(diff)}`;
}

function renderOrders(acct) {
  const tbody = $('orders-tbody');
  if (!acct.orders.length) {
    tbody.innerHTML =
      '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:20px;">暂无订单记录</td></tr>';
    return;
  }
  tbody.innerHTML = acct.orders
    .map(([time, count, gold, status, cls]) => {
      const amount =
        gold > 0
          ? `<td class="mono amount-win">+${cn4(gold)}</td>`
          : '<td class="mono">—</td>';
      return `<tr><td class="mono">${time}</td><td>${acct.name.replace('账号 ', '')}</td><td class="mono">${count}</td>${amount}<td><span class="badge ${cls}">${status}</span></td></tr>`;
    })
    .join('');
}

// ---- 自动化监控 · 普通居民订单 6 槽位（参照现有控制台槽位展示） ----
function renderOrdinarySlots(acct) {
  const text = {
    empty: '空槽位',
    video: '视频订单',
    blocked: '等待刷新',
    refill: (s) => (s.sec ? `等待补位 ${s.sec} 秒` : '等待服务端补位'),
  };
  $('ordinary-slots').innerHTML = acct.ordinarySlots
    .map((s) => {
      if (s.mode === 'ready') {
        return `<div class="ordinary-resident-order-slot ready"><span class="slot-req">${s.req.join('</span><span class="slot-req">')}</span></div>`;
      }
      return `<div class="ordinary-resident-order-slot ${s.mode}"><span class="slot-status">${text[s.mode](s)}</span></div>`;
    })
    .join('');
}

// ---- 自动化监控 · 莳花纪闻（统计 + 自动开关 + 阶段状态 + 3 订单面板，参照正式版控制台） ----
function renderCyclicStory(acct) {
  const st = acct.cyclicStory;
  $('story-stats').innerHTML = st.stats
    .map(([k, v]) => `<div class="queue-stat"><span>${k}</span><strong>${v}</strong></div>`)
    .join('');
  $('story-auto').checked = st.auto;
  $('story-auto-state').textContent = st.auto ? '开启' : '关闭';
  $('story-phase-status').textContent = st.phaseStatus;
  $('story-orders').innerHTML = st.orders
    .map(
      (o) => `
      <section class="cyclic-story-order-panel ${o.kind}">
        <header><strong>${o.label}</strong><span class="cs-status">${o.statusText}</span></header>
        ${
          o.messageText
            ? `<p class="cyclic-story-empty-message">${o.messageText}</p>`
            : ''
        }
        ${
          o.flower
            ? `<div class="cyclic-story-order-content">
          <div class="cyclic-story-flower"><strong>${o.flower}</strong><small>${o.id}</small></div>
          <div class="cyclic-story-order-metrics">${o.metrics
            .map(([k, v, cls]) => `<div class="${cls || ''}"><span>${k}</span><strong>${v}</strong></div>`)
            .join('')}</div>
        </div>`
            : ''
        }
      </section>`
    )
    .join('');
}

// ---- 自动化监控 · 组团订单归档（最近 7 天，按天分组，参照现有控制台） ----
function renderTeamArchive(acct) {
  const ar = acct.teamArchive;
  $('team-archive-count').textContent = `最近 7 天 · ${ar.total} 条`;
  $('team-archive').innerHTML = ar.days.length
    ? ar.days
        .map(
          (d) => `
        <div class="team-order-day-group">
          <div class="team-order-day-title">${d.date} · ${d.items.length} 条</div>
          <div class="team-order-day-grid">${d.items
            .map(
              (it) => `
            <div class="team-order-archive-item">
              <div class="team-order-card-heading">
                <div class="team-order-card-heading-main"><span class="toa-time mono">${it.time}</span><span class="badge ${it.renewal[1]}">${it.renewal[0]}</span></div>
                ${it.htmlName ? `<a class="team-order-detail-link" href="#">详情</a>` : '<span class="team-order-detail-link disabled">详情不可用</span>'}
              </div>
              <div class="toa-metrics"><span>提交 <b>${it.submitted}</b></span><span>刷新 <b>${it.refreshed}</b></span><span>跳过 <b>${it.skipped}</b></span></div>
              <div class="toa-rewards"><span class="toa-exp">经验 ${it.exp}</span><span class="toa-gold">金币 ${it.gold}</span></div>
            </div>`
            )
            .join('')}
          </div>
        </div>`
        )
        .join('')
    : '<div class="team-order-empty">暂无组团订单完成记录</div>';
}

// ---- 应用账号：整站状态立即联动 ----
function applyAccount(acct) {
  // 账号条
  $('acct-avatar').textContent = acct.avatar;
  $('acct-name').textContent = acct.name;
  const badge = $('acct-badge');
  badge.className = `badge ${acct.badge}`;
  badge.textContent = acct.badgeText;
  const cred = $('acct-cred');
  cred.className = `badge ${acct.cred}`;
  cred.textContent = acct.credText;
  $('acct-server').textContent = acct.server;
  $('acct-level').textContent = acct.level;
  $('acct-exp').textContent = `💧 经验 ${cn4(acct.exp)} / ${cn4(acct.expMax)}`;

  // 顶部状态条
  const topStatus = $('top-status');
  topStatus.innerHTML = `<span class="dot ${acct.topDot}"></span>${acct.topStatus}`;

  // 总览 · KPI
  $('kpi-task').textContent = acct.task;
  $('kpi-task-sub').innerHTML = acct.taskSub.startsWith('▲')
    ? `<span class="trend-up">▲</span> ${acct.taskSub.slice(1)}`
    : acct.taskSub;
  $('kpi-cycle').textContent = acct.cycle;
  $('kpi-double').textContent = acct.double;
  $('kpi-risk').textContent = acct.risk;
  $('kpi-risk').style.color = acct.risk > 0 ? 'var(--danger)' : 'var(--ok)';
  $('kpi-risk-sub').textContent = acct.riskSub;

  // 总览 · 土地概况
  $('land-harvest').textContent = acct.landHarvest;
  $('land-harvest-bar').style.width = `${acct.landHarvestBar}%`;
  $('land-next').textContent = acct.landNext;
  $('land-next-bar').style.width = `${acct.landNextBar}%`;

  // 总览 · 水资源概况（水滴数 = 现有/最高可拥有，非 VIP 上限 65）
  $('res-water-total').textContent = `${acct.waterNow} / ${acct.waterMax}`;
  $('res-water-cart').textContent = `${acct.waterCart} 桶`;
  const waterVideo = $('res-water-video');
  waterVideo.textContent = acct.waterVideo[0];
  waterVideo.className = `badge ${acct.waterVideo[1]}`;
  $('res-water-carrier').textContent = `${acct.waterCarrier} 桶`;

  // 总览 · 雇佣概况
  $('res-hire').textContent = cn4(acct.hire);
  $('res-hire-slots').textContent = acct.hireSlots;
  $('res-pearl').textContent = cn4(acct.pearl);

  // 总览 · 资产概况
  $('res-gold').textContent = cn4(acct.gold);
  $('res-yuan').textContent = cn4(acct.yuan);
  $('res-flower').textContent = cn4(acct.flower);
  $('res-material').textContent = acct.material;

  // 总览 · 订单概况（居民订单当日已提交 + 建材/绸缎当日完成 + 下一单状态）
  $('ord-resident').textContent = acct.ordResident;
  $('ord-material').textContent = acct.ordMaterial;
  const ordMatNext = $('ord-material-next');
  ordMatNext.textContent = acct.ordMaterialNext[0];
  ordMatNext.className = `badge ${acct.ordMaterialNext[1]}`;
  $('ord-satin').textContent = acct.ordSatin;
  const ordSatinNext = $('ord-satin-next');
  ordSatinNext.textContent = acct.ordSatinNext[0];
  ordSatinNext.className = `badge ${acct.ordSatinNext[1]}`;

  // 总览 · 风险预警
  $('risk-error').className = `badge ${acct.riskItems.error[1]}`;
  $('risk-error').textContent = acct.riskItems.error[0];
  $('risk-login').className = `badge ${acct.riskItems.login[1]}`;
  $('risk-login').textContent = acct.riskItems.login[0];
  $('risk-cred').className = `badge ${acct.riskItems.cred[1]}`;
  $('risk-cred').textContent = acct.riskItems.cred[0];
  $('risk-double').className = `badge ${acct.riskItems.double[1]}`;
  $('risk-double').textContent = acct.riskItems.double[0];

  // 总览提示条
  $('overview-alert').textContent = acct.overviewAlert;

  // 任务控制 · 启动向导
  const steps = document.querySelectorAll('#wizard-steps .step');
  steps.forEach((step, i) => {
    step.className = `step ${acct.wizard[i] || 'pending'}`;
    const num = step.querySelector('.step-num');
    num.textContent = acct.wizard[i] === 'done' ? '✓' : String(i + 1);
    step.lastChild.textContent = acct.wizardText[i] || '';
  });

  // 任务控制 · 经验保护提示（距升级 / 距保护线）
  $('exp-upgrade-hint').textContent = expUpgradeHint(acct);
  $('exp-guard-hint').textContent = expGuardHint(acct);

  // 任务控制 · 自定义控制项
  const c = acct.ctl;
  $('ctl-exp-guard').value = c.expGuard;
  $('ctl-auto-ordinary').checked = c.autoOrdinary;
  $('ctl-flower-art').value = c.flowerArt;
  $('ctl-pearl-reserve').value = c.pearlReserve;
  $('ctl-mat-start').value = c.matStart;
  $('ctl-mat-midnight').checked = c.matMidnight;
  $('ctl-mat-cost').value = String(c.matCost);
  $('ctl-auto-story').checked = c.autoStory;
  $('ctl-team49').checked = c.team49;
  $('ctl-team-paid').checked = c.teamPaid;
  $('ctl-team-guard').value = c.teamGuard;

  // 自动化监控 · 普通居民订单槽位 / 莳花纪闻 / 组团订单归档
  renderOrdinarySlots(acct);
  renderCyclicStory(acct);
  renderTeamArchive(acct);

  // 订单记录
  renderOrders(acct);
  $('orders-alert').textContent = acct.ordersAlert;

  // 设置 · 凭据管理
  $('cred-account').textContent = acct.credAccount;
  const credBadge = $('cred-badge');
  credBadge.textContent = acct.credBadge;
  credBadge.className = `badge ${acct.badge}`;
}

// ---- 大 Tab 账号切换（全局，整站立即联动） ----
let currentAccountKey = 'alpha';
document.getElementById('acct-tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.acct-tab');
  if (!tab) return;
  currentAccountKey = tab.dataset.account;
  document.querySelectorAll('.acct-tab').forEach((t) => {
    const active = t === tab;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
  });
  applyAccount(ACCOUNTS[currentAccountKey]);
});

// ---- 保护阈值实时联动：调整后立即刷新"距保护线"提示 ----
$('ctl-exp-guard').addEventListener('change', () => {
  const acct = ACCOUNTS[currentAccountKey];
  acct.ctl.expGuard = Number($('ctl-exp-guard').value) || 0;
  $('exp-guard-hint').textContent = expGuardHint(acct);
});

// ---- 队列标签页切换 ----
document.getElementById('queue-tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.qtab');
  if (!tab) return;
  document.querySelectorAll('.qtab').forEach((t) => t.classList.toggle('active', t === tab));
  document.querySelectorAll('[data-queue-panel]').forEach((p) => (p.hidden = true));
  const panel = document.getElementById(`tab-${tab.dataset.tab}`);
  if (panel) panel.hidden = false;
});

// ---- 顶部按钮（演示反馈） ----
document.getElementById('btn-refresh').addEventListener('click', () => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  document.getElementById('refresh-time').textContent =
    `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
});

// ---- 刷新时间自动走动 ----
setInterval(() => {
  document.getElementById('btn-refresh').click();
}, 1000);

// ---- 初始渲染：默认 Alpha ----
applyAccount(ACCOUNTS.alpha);
