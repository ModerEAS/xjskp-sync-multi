import { loadFlowerNameMap } from "./status-format.mjs";

const FAILED_STATUSES = new Set([
  "error",
  "failed",
  "failure",
  "rejected",
  "server-rejected",
  "timeout",
]);

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function displayValue(value, fallback = "—") {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return "[unserializable]";
    }
  }
  return String(value);
}

export function loadArchiveFlowerNames() {
  try {
    return loadFlowerNameMap();
  } catch {
    return {};
  }
}

function resolvedArchiveFlowerName(event, flowerNames = {}) {
  const flowerId = event?.flowerId;
  const mappedName = flowerId === null || flowerId === undefined
    ? ""
    : String(flowerNames[String(flowerId)] ?? "").trim();
  return mappedName || (event?.flowerName ?? null);
}

function eventDescription(event) {
  return (
    event.description ??
    event.message ??
    event.error ??
    event.reason ??
    ""
  );
}

function actionText(action) {
  return {
    accept: "接取订单",
    submit: "提交订单",
    refresh: "刷新订单",
    "inventory-shortage": "库存不足",
    shortage: "库存不足",
    settle: "结算奖励",
    failure: "执行错误",
    stop: "停止任务",
    "paid-renew": "付费续单",
    "paid-renew-skipped": "跳过付费续单",
  }[action] || displayValue(action);
}

function statusText(status) {
  return {
    success: "成功",
    failure: "失败",
    timeout: "超时",
    "server-rejected": "服务端拒绝",
    unchanged: "状态未变化",
    pending: "等待确认",
    skipped: "已跳过",
    stopped: "已停止",
  }[status] || displayValue(status);
}

function descriptionText(event) {
  const description = eventDescription(event);
  if (
    !description
    && ["inventory-shortage", "shortage"].includes(event?.action)
  ) {
    return "库存不足";
  }
  return {
    "paid-resource-disabled": "付费续单已禁用",
    "paid-renew-protection-enabled": "元宝续次数保护已开启",
    "paid-renew-protection-read-failed": "保护设置读取失败",
    "invalid-paid-renew-config": "付费续单配置异常",
    "insufficient-yuanbao": "元宝余额不足",
    "paid-renew-server-rejected": "服务端拒绝付费续单",
    "paid-renew-result-unknown": "付费续单结果无法确认",
    "server-confirmed": "服务端已确认付费续单",
    "user-stopped": "用户停止任务",
    "request-result-unknown": "请求结果暂无法确认",
    "truth-confirmed": "已由服务端状态确认",
    "result-in-doubt": "请求结果等待确认",
    "unknown-state-limit": "未知状态次数达到上限",
    "request-limit": "请求次数达到上限",
    "server-window-ended": "服务端挑战窗口已结束",
    "server-rejected": "服务端拒绝请求",
    "server-rejected-recovered": "服务端拒绝后已恢复",
    settle: "结算奖励",
    "idempotent-confirmed": "已确认重复结算结果",
    "request-pending": "请求仍在处理中",
    "unknown-status": "服务端返回未知状态",
    "missing-order-config": "缺少当前订单配置",
    "insufficient-inventory": "库存不足",
    "runner-error": "组团订单执行异常",
  }[description] || displayValue(description, "");
}

function detailResultText(detail) {
  if (detail.action === "submit" && detail.status === "success") {
    return "已提交";
  }
  if (["inventory-shortage", "shortage"].includes(detail.action)) {
    return "库存不足";
  }
  if (detail.action === "refresh" && detail.status === "success") {
    return "刷新成功";
  }
  return statusText(detail.status);
}

function consumedFlowerCount(event) {
  const explicit = Number(event?.flowerConsumed);
  if (Number.isFinite(explicit) && explicit >= 0) return explicit;
  if (event?.action !== "submit" || event?.status !== "success") return 0;
  const before = Number(event?.inventoryBefore);
  const after = Number(event?.inventoryAfter);
  if (!Number.isFinite(before) || !Number.isFinite(after)) return 0;
  return Math.max(0, before - after);
}

export function buildOrderDetails(events = [], flowerNames = {}) {
  return events
    .filter((event) => [
      "submit",
      "refresh",
      "inventory-shortage",
    ].includes(String(event?.action ?? "")))
    .map((event, index) => ({
      sequence: index + 1,
      eventSequence: event.sequence ?? null,
      timestamp: event.timestamp ?? null,
      orderNum: event.orderNumBefore ?? event.orderNumAfter ?? null,
      orderNumAfter: event.orderNumAfter ?? null,
      flowerId: event.flowerId ?? null,
      flowerName: resolvedArchiveFlowerName(event, flowerNames),
      need: event.need ?? null,
      inventoryBefore: event.inventoryBefore ?? null,
      inventoryAfter: event.inventoryAfter ?? null,
      flowerConsumed: consumedFlowerCount(event),
      action: event.action ?? null,
      actionText: actionText(event.action),
      status: event.status ?? null,
      statusText: statusText(event.status),
      submitted:
        event.action === "submit"
        && event.status === "success",
      description: displayValue(eventDescription(event), ""),
      descriptionText: descriptionText(event),
    }));
}

function formatChineseNumericGroup(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return displayValue(value);
  const [integerPart, fractionPart] = String(numeric).split(".");
  const sign = integerPart.startsWith("-") ? "-" : "";
  const digits = sign ? integerPart.slice(1) : integerPart;
  const grouped = digits.replace(/\B(?=(\d{4})+(?!\d))/g, ",");
  return `${sign}${grouped}${fractionPart ? `.${fractionPart}` : ""}`;
}

function rewardDisplayText(reward) {
  if (Array.isArray(reward?.items) && reward.items.length > 0) {
    return reward.items
      .map((item) => (
        `${displayValue(item.itemName, `物品 #${displayValue(item.itemId)}`)} ${
          formatChineseNumericGroup(item.displayedAmount ?? item.rawAmount)
        }`
      ))
      .join("；");
  }
  if (reward?.displayText) return String(reward.displayText);
  return displayValue(reward);
}

const BEIJING_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function formatBeijingDateTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return displayValue(value);
  const parts = Object.fromEntries(
    BEIJING_DATE_TIME_FORMATTER
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function formatDuration(milliseconds) {
  let remainingSeconds = Math.floor(
    Math.max(0, Number(milliseconds) || 0) / 1_000,
  );
  const days = Math.floor(remainingSeconds / 86_400);
  remainingSeconds %= 86_400;
  const hours = Math.floor(remainingSeconds / 3_600);
  remainingSeconds %= 3_600;
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  return [
    days ? `${days}天` : "",
    hours ? `${hours}小时` : "",
    minutes ? `${minutes}分` : "",
    seconds || (!days && !hours && !minutes) ? `${seconds}秒` : "",
  ].join("");
}

function summarize(ledger) {
  let successfulSubmissions = 0;
  let shortages = 0;
  let protectedFlowerSkips = 0;
  let refreshes = 0;
  let failures = 0;
  let flowersConsumed = 0;

  for (const event of ledger.events) {
    const action = String(event.action ?? "");
    const status = String(event.status ?? "");
    if (action === "submit" && status === "success") {
      successfulSubmissions += 1;
      const explicitConsumed = Number(event.flowerConsumed);
      const inventoryBefore = Number(event.inventoryBefore);
      const inventoryAfter = Number(event.inventoryAfter);
      if (Number.isFinite(explicitConsumed) && explicitConsumed >= 0) {
        flowersConsumed += explicitConsumed;
      } else if (
        Number.isFinite(inventoryBefore) &&
        Number.isFinite(inventoryAfter)
      ) {
        flowersConsumed += Math.max(0, inventoryBefore - inventoryAfter);
      }
    }
    if (
      action === "inventory-shortage" ||
      action === "shortage" ||
      event.inventoryShortage === true
    ) {
      shortages += 1;
    }
    if (action === "protected-flower" && status === "skipped") {
      protectedFlowerSkips += 1;
    }
    if (action === "refresh") {
      refreshes += 1;
    }
    if (
      !["inventory-shortage", "shortage"].includes(action)
      && event.inventoryShortage !== true
      && FAILED_STATUSES.has(status)
    ) {
      failures += 1;
    }
  }

  return {
    successfulSubmissions,
    shortages,
    protectedFlowerSkips,
    refreshes,
    failures,
    flowersConsumed,
  };
}

export function renderTeamOrderArchiveHtml(ledger, options = {}) {
  const flowerNames = options.flowerNames ?? loadArchiveFlowerNames();
  const summary = summarize(ledger);
  const startedMs = Date.parse(ledger.startedAt);
  const finishedMs = ledger.finishedAt ? Date.parse(ledger.finishedAt) : NaN;
  const duration =
    Number.isFinite(startedMs) && Number.isFinite(finishedMs)
      ? formatDuration(finishedMs - startedMs)
      : "进行中";
  const account = ledger.label
    ? `${displayValue(ledger.label)} (${displayValue(ledger.uid)})`
    : displayValue(ledger.uid);
  const rows = ledger.events
    .map((event) => {
      const orderProgress =
        event.orderNumBefore === undefined && event.orderNumAfter === undefined
          ? "—"
          : `${displayValue(event.orderNumBefore)} → ${displayValue(event.orderNumAfter)}`;
      const flowerName = resolvedArchiveFlowerName(event, flowerNames);
      const flower =
        event.flowerId === undefined && event.flowerName === undefined
          ? "—"
          : `${displayValue(flowerName)} (#${displayValue(event.flowerId)})`;
      return `<tr>
        <td>${escapeHtml(event.sequence)}</td>
        <td>${escapeHtml(formatBeijingDateTime(event.timestamp))}</td>
        <td>${escapeHtml(orderProgress)}</td>
        <td>${escapeHtml(flower)}</td>
        <td>${escapeHtml(displayValue(event.need))}</td>
        <td>${escapeHtml(displayValue(event.inventoryBefore))}</td>
        <td>${escapeHtml(actionText(event.action))}</td>
        <td>${escapeHtml(statusText(event.status))}</td>
        <td>${escapeHtml(descriptionText(event))}</td>
      </tr>`;
    })
    .join("\n");
  const item = (label, value) =>
    `<dt>${label}</dt><dd>${escapeHtml(displayValue(value))}</dd>`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>组团订单归档 ${escapeHtml(ledger.runId)}</title>
  <style>
    :root { color-scheme: light; font-family: system-ui, sans-serif; }
    body { margin: 0; padding: 24px; color: #172033; background: #f4f7fb; }
    main { max-width: 1280px; margin: 0 auto; }
    h1 { margin: 0 0 18px; font-size: 26px; }
    dl { display: grid; grid-template-columns: repeat(4, minmax(130px, 1fr)); gap: 1px; background: #d9e1ec; border: 1px solid #d9e1ec; }
    dt, dd { margin: 0; padding: 10px 12px; background: white; overflow-wrap: anywhere; }
    dt { color: #526074; font-weight: 600; }
    table { width: 100%; margin-top: 22px; border-collapse: collapse; background: white; }
    th, td { padding: 10px; border: 1px solid #d9e1ec; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    th { background: #edf2f8; white-space: nowrap; }
    tbody tr:nth-child(even) { background: #f8fafc; }
  </style>
</head>
<body>
<main>
  <h1>组团订单归档</h1>
  <dl>
    ${item("账号", account)}
    ${item("区服", ledger.serverIdx)}
    ${item("触发来源", ledger.trigger)}
    ${item("开始时间", formatBeijingDateTime(ledger.startedAt))}
    ${item(
      "结束时间",
      ledger.finishedAt ? formatBeijingDateTime(ledger.finishedAt) : "进行中",
    )}
    ${item("持续时间", duration)}
    ${item("初始订单号", ledger.initialOrderNum)}
    ${item("服务端最终订单号", ledger.serverOrderNum ?? ledger.finalOrderNum)}
    ${item("完成订单数", ledger.completedOrderCount)}
    ${item("成功提交", summary.successfulSubmissions)}
    ${item("库存不足", summary.shortages)}
    ${item("保护花跳过次数", summary.protectedFlowerSkips)}
    ${item("刷新次数", summary.refreshes)}
    ${item("失败次数", summary.failures)}
    ${item("累计消耗鲜花", summary.flowersConsumed)}
    ${item("最终倍率", ledger.multiplier)}
    ${item("奖励", rewardDisplayText(ledger.reward))}
    ${item("最终状态", ledger.finalStatus)}
    ${item("停止原因", ledger.stopReason)}
    ${item(
      "付费续单",
      Number(ledger.paidRenewPurchasedCount) > 0
        ? "已自动购买并完成续开"
        : ledger.paidRenewSkipped
        ? "检测到并已跳过"
        : ledger.paidRenewAvailable
          ? "可用但未执行"
          : "否",
    )}
    ${item("自动购买次数", ledger.paidRenewPurchasedCount ?? 0)}
    ${item("已确认元宝消耗", ledger.paidRenewConfirmedCost ?? 0)}
  </dl>
  <h2>完整操作流水</h2>
  <table>
    <thead>
      <tr><th>序号</th><th>时间</th><th>订单进度</th><th>花朵</th><th>数量</th><th>提交前库存</th><th>操作</th><th>状态</th><th>说明</th></tr>
    </thead>
    <tbody>
${rows}
    </tbody>
  </table>
</main>
</body>
</html>
`;
}
