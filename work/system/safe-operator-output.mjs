// 运维命令行安全输出边界：只构造/投影白名单字段与固定错误码，不读取环境、文件或网络。

const HEALTH_CHECK_LABELS = Object.freeze({
  "boot.auth": "启动鉴权 pcAuth",
  "boot.pack": "游戏包加载",
  "boot.login": "登录链路",
  "loop.cycles": "循环轮次",
  "loop.errors": "每轮错误计数",
  "loop.sleep": "循环休眠（非崩溃退出）",
  "orders.parse": "订单状态解析",
  "orders.video": "视频单提交",
  "guard.video": "视频链路未被经验保护拦截",
  "guard.other": "其他接口经验保护跳过",
  "errors.none": "无未处理错误值",
  "crop.harvest": "收获链路",
  "crop.plant": "种植链路",
  "order.customer": "顾客单链路",
  "sys.pearl": "珍珠一键收获",
  "sys.waterwheel": "水车",
  "sys.rack": "花架",
});
const HEALTH_CHECK_IDS = new Set(Object.keys(HEALTH_CHECK_LABELS));
const HEALTH_STATUSES = new Set(["PASS", "FAIL", "WARN", "INFO"]);
const CYCLE_FIELDS = Object.freeze([
  "cycle", "planted", "watered", "harvested", "special", "ordinary",
  "customer", "pearl", "fml", "rack", "waterwheel", "errCount",
]);
const OFFICIAL_VERSION_FIELDS = Object.freeze([
  "queriedAt", "source", "gameId", "appId", "appName", "appVersion", "packageUrl",
]);
const FILESYSTEM_ERROR_CODES = new Set([
  "ENOENT", "EACCES", "EPERM", "ENOSPC", "EEXIST", "ENOTDIR", "EISDIR", "EROFS", "EBUSY",
]);
const CATEGORY_CODES = Object.freeze({
  io: FILESYSTEM_ERROR_CODES,
  input: new Set([
    "MISSING_CREDENTIAL", "PROFILE_UNAVAILABLE", "NO_PROFILE", "MULTIPLE_PROFILES",
    "INVALID_STOP_REQUEST", "INVALID_INPUT", "INCOMPATIBLE_DATA_CONFIG",
  ]),
  network: new Set(["REQUEST_FAILED"]),
  response: new Set([
    "INVALID_RESPONSE", "INVALID_JSON", "OFFICIAL_QUERY_FAILED",
    "MISSING_APP_VERSION", "MISSING_PACKAGE_URL",
  ]),
  timeout: new Set(["TIMEOUT"]),
  unknown: new Set(["UNKNOWN"]),
});

function isAllowedHttpCode(code) {
  return code === "HTTP_ERROR" || /^HTTP_[1-5][0-9]{2}$/.test(code);
}

function isAllowedCategoryCode(category, code) {
  if (category === "http") return isAllowedHttpCode(code);
  return Boolean(category && CATEGORY_CODES[category]?.has(code));
}

/** 构造只带固定类别/码的安全异常；堆栈也不含运行路径。 */
export function makeSafeOperatorError(category, code) {
  if (!isAllowedCategoryCode(category, code)) throw new TypeError("invalid safe operator error");
  const error = new Error(code);
  error.name = "OperatorOutputError";
  error.category = category;
  error.code = code;
  error.stack = `OperatorOutputError: ${code}`;
  return error;
}

/** 任意错误 -> 白名单错误类别/码；绝不读取 message、stack、cause 或 path。 */
export function projectOperatorError(error) {
  try {
    if (
      error?.name === "OperatorOutputError"
      && isAllowedCategoryCode(error.category, error.code)
    ) {
      return { ok: false, error: { category: error.category, code: error.code } };
    }
    if (typeof error?.code === "string" && FILESYSTEM_ERROR_CODES.has(error.code)) {
      return { ok: false, error: { category: "io", code: error.code } };
    }
    if (error?.name === "AbortError" || error?.name === "TimeoutError") {
      return { ok: false, error: { category: "timeout", code: "TIMEOUT" } };
    }
  } catch {
    // 外部对象可能带会抛错的 getter；投影失败按 unknown 处理。
  }
  return { ok: false, error: { category: "unknown", code: "UNKNOWN" } };
}

/** 官方版本查询成功结果只保留公开元数据的固定字段。 */
export function projectOfficialVersionResult(result) {
  const source = result && typeof result === "object" ? result : {};
  const out = {};
  for (const field of OFFICIAL_VERSION_FIELDS) {
    out[field] = typeof source[field] === "string" ? source[field].slice(0, 1000) : null;
  }
  return out;
}

function safeCount(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(Math.floor(value), 1_000_000_000)
    : 0;
}

/** 健康巡检只输出已知检查项/状态和受控数字，原 detail、错误文本、路径及未知键均被丢弃。 */
export function projectHealthReport({ checks = [], cycles = [] } = {}) {
  const safeChecks = (Array.isArray(checks) ? checks : []).map((raw) => {
    if (!raw || typeof raw !== "object" || !HEALTH_CHECK_IDS.has(raw.id)) {
      return { id: "report.unknown", status: "FAIL" };
    }
    const status = HEALTH_STATUSES.has(raw.status) ? raw.status : "FAIL";
    return { id: raw.id, status };
  });
  const counts = { PASS: 0, FAIL: 0, WARN: 0, INFO: 0 };
  for (const check of safeChecks) counts[check.status] += 1;
  const safeCycles = (Array.isArray(cycles) ? cycles : []).map((raw) => {
    const source = raw && typeof raw === "object" ? raw : {};
    const out = {};
    for (const field of CYCLE_FIELDS) out[field] = safeCount(source[field]);
    return out;
  });
  return {
    ok: counts.FAIL === 0,
    summary: {
      checks: safeChecks.length,
      pass: counts.PASS,
      fail: counts.FAIL,
      warn: counts.WARN,
      info: counts.INFO,
      cycles: safeCycles.length,
    },
    checks: safeChecks,
    cycles: safeCycles,
  };
}

/** 只渲染已投影报告；不接收或拼接原始日志、错误、目录、路径。 */
export function formatHealthReportText(report) {
  const safe = projectHealthReport(report);
  const icon = { PASS: "PASS", FAIL: "FAIL", WARN: "WARN", INFO: "...." };
  const lines = [
    `运行健康：${safe.ok ? "全部通过" : `${safe.summary.fail} 项 FAIL`}${safe.summary.warn ? `，${safe.summary.warn} 项 WARN` : ""}`,
  ];
  for (const check of safe.checks) {
    lines.push(`[${icon[check.status]}] ${HEALTH_CHECK_LABELS[check.id] ?? "未识别检查项"}（${check.id}）`);
  }
  if (safe.cycles.length) {
    lines.push("轮次明细:");
    for (const c of safe.cycles) {
      lines.push(`  cycle ${c.cycle}: plant=${c.planted} water=${c.watered} harvest=${c.harvested} special=${c.special} ordinary=${c.ordinary} customer=${c.customer} pearl=${c.pearl} fml=${c.fml} rack=${c.rack} ww=${c.waterwheel} err=${c.errCount}`);
    }
  }
  lines.push(`结论: ${safe.summary.fail ? `${safe.summary.fail} 项 FAIL` : "全部通过"}${safe.summary.warn ? `，${safe.summary.warn} 项 WARN` : ""}`);
  return lines.join("\n");
}
