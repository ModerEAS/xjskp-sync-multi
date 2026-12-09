#!/usr/bin/env node
// 类型检查门禁（只检查、不产出）——把「找不到名字 / 找不到模块 / 没有该导出」变成提交前失败。
//
// 背景：2026-12-09 一天内 35 个超大文件被拆成单职责模块，过程中出现 7 次同一类事故：
//   代码搬到新模块后，函数体里「按名字调用」的别的函数在新作用域里不存在，
//   运行到那一行才 ReferenceError（formatDateTime / fs / path / GameWs / formatGoldCount /
//   normalizeFlowerRackTargetArtId / isSafeNonNegativeInteger）。
//   这类问题编译期可查，靠跑测试才发现太晚。详见
//   docs/specs/2026-12-09-typescript-gate/spec.md
//
// 做法：调本地 node_modules/typescript 的 tsc（noEmit，不产出任何文件），
//   只保留下面几类错误码，其余全部丢弃（但会统计条数打印出来）。
//     TS2304 Cannot find name                       —— 名字在当前作用域不存在（漏 import 的主力）
//     TS2552 Cannot find name … Did you mean …      —— 同上，只是 tsc 找到了近似名字（同一个家族）
//     TS2307 Cannot find module                     —— import 路径错 / 文件被搬走
//     TS2305 Module has no exported member          —— 拿了一个对方没导出的名字
//     TS2724 has no exported member … Did you mean …—— 同上，只是 tsc 找到了近似名字（同一个家族）
//     TS2614 Module has no default export           —— 默认导出被改名/移走
//   为什么不止 spec 里写的三个码：实测每个「家族」都有带拼写提示的兄弟码
//   （2552 之于 2304、2724 之于 2305），只守一半会漏掉相当一部分真实事故。
//   与 tools/typecheck-baseline.json 对比：新增即失败，减少只提示。
//
// 用法：
//   node tools/typecheck.mjs                 门禁模式（CI / npm run typecheck）
//   node tools/typecheck.mjs --verbose       额外打印被忽略错误的错误码分布
//   node tools/typecheck.mjs --update-baseline  重写基线（必须单独一次提交并说明原因）
//
// 退出码：0 通过 / 1 有新增（门禁红）/ 2 门禁自身出问题（tsc 跑不起来、基线读不了等）

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const TSCONFIG = path.join(ROOT, "tsconfig.json");
const BASELINE_PATH = path.join(HERE, "typecheck-baseline.json");
const TSC_PATH = path.join(ROOT, "node_modules", "typescript", "bin", "tsc");

// 只守这几类。其余错误码（隐式 any、类型不匹配、找不到属性……）一律不进门槛。
// spec 的 D3 只写了三个码（2304 / 2307 / 2724），实测后按「同一家族补齐」：
//   - 2552 是 2304 带「你是不是想写 xxx」提示的版本（本次实测案例 7 就是它，只守 2304 会漏）；
//   - 2305 是 2724 不带提示的版本（普通「导入了对方没导出的名字」都走 2305）；
//   - 2614 是「没有默认导出」，属同一类「导出被改名/搬走」。
// 这三个补充码当前工程里都是 0 条，不会让基线变脏；漏掉它们才是真的漏。
const FATAL_CODES = new Set(["TS2304", "TS2552", "TS2307", "TS2305", "TS2724", "TS2614"]);

const SNIPPET = {
  TS2304: "找不到名字",
  TS2552: "找不到名字",
  TS2307: "找不到模块",
  TS2305: "模块没有导出这个名字",
  TS2724: "模块没有导出这个名字",
  TS2614: "模块没有默认导出",
};

const HINT = {
  TS2304: (name) =>
    '这通常是「拆文件 / 搬代码时漏了 import」：确认 ' + name + " 现在在哪个模块导出，在文件顶部补一行 import（node 内置模块写成 import fs from \"node:fs\"）。",
  TS2552: (name) =>
    '同上（tsc 找到了近似名字，所以码是 2552）：确认 ' + name + " 现在在哪个模块，文件顶部补一行 import。",
  TS2307: (_name) =>
    "路径写错了，或者被引用的文件被搬走了 —— 搬走之后这里要改成新路径。",
  TS2305: (_name) =>
    "从这个模块拿了一个它没导出的名字 —— 是不是搬走/改名后 import 那句没跟着改？还是 export 列表漏了？",
  TS2724: (_name) =>
    "从这个模块拿了一个它没导出的名字（提示里给了近似名字）—— 是不是名字拼错，或搬走/改名后 import 没跟着改？",
  TS2614: (_name) =>
    "这个模块没有默认导出 —— 是不是 export default 被改成具名导出了？改成 import { xxx } from ...",
};

function parseArgv(argv) {
  const options = { updateBaseline: false, verbose: false };
  for (const arg of argv) {
    if (arg === "--update-baseline") options.updateBaseline = true;
    else if (arg === "--verbose" || arg === "-v") options.verbose = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error("不认识的参数：" + arg + "（可用：--update-baseline / --verbose / --help）");
  }
  return options;
}

function toPosix(p) {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

function truncate(text, maxLines) {
  const lines = String(text || "").trimEnd().split(/\r?\n/);
  if (lines.length <= maxLines) return lines.join("\n");
  return lines.slice(0, maxLines).join("\n") + "\n   …（还有 " + (lines.length - maxLines) + " 行，已省略）";
}

function die(message, detail) {
  console.error("\n❌ 类型门禁自身出问题：" + message);
  if (detail) {
    const lines = truncate(detail, 20).split("\n");
    // 异常栈的第一行通常就是「Error: 同一条消息」，去掉避免重复刷屏
    if (lines.length > 1 && /^(?:\w*Error:\s*)?/.test(lines[0]) && lines[0].includes(message)) lines.shift();
    console.error(lines.join("\n"));
  }
  console.error("\n   这不是代码里的问题，是门禁没跑起来 —— 修好再跑，别当成通过。\n");
  process.exit(2);
}

function readTypescriptVersion() {
  try {
    const raw = fs.readFileSync(path.join(ROOT, "node_modules", "typescript", "package.json"), "utf8");
    return JSON.parse(raw).version || "unknown";
  } catch {
    return "unknown";
  }
}

function runTsc() {
  if (!fs.existsSync(TSC_PATH)) {
    die(
      "找不到本地 typescript（" + toPosix(path.relative(ROOT, TSC_PATH)) + "）。",
      "先装依赖（在仓库根目录）：" +
        "\n     npm install --save-dev --save-exact typescript@5 @types/node@22" +
        "\n   两个都只是开发期依赖，运行期仍然零依赖。",
    );
  }
  if (!fs.existsSync(TSCONFIG)) die("找不到 tsconfig.json（" + toPosix(path.relative(ROOT, TSCONFIG)) + "）。");

  const startedAt = Date.now();
  const args = [TSC_PATH, "-p", TSCONFIG, "--noEmit", "--pretty", "false"];
  let stdout = "";
  let stderr = "";
  let status = 0;
  try {
    stdout = execFileSync(process.execPath, args, {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    // tsc 的退出码约定（实测 tsc 5.9.3 + noEmit）：
    //   0 = 没有诊断；1 / 2 = 有诊断（noEmit 下是 2，且实测不产出任何文件）；3+ = 项目配置坏了。
    // 所以 1 和 2 都是正常路径，诊断信息在 stdout 里；只有 >= 3 才是门禁自身跑不起来。
    status = typeof err.status === "number" ? err.status : 1;
    stdout = err.stdout ? String(err.stdout) : "";
    stderr = err.stderr ? String(err.stderr) : "";
    if (err.code === "ENOENT") die("调不起 node 进程来跑 tsc。", err.message);
    if (status > 2) {
      die("tsc 运行失败（退出码 " + status + "，通常是 tsconfig.json 或依赖有问题）。", stdout + "\n" + stderr);
    }
  }
  return { stdout, stderr, status, elapsedMs: Date.now() - startedAt };
}

// 诊断行形如：work/foo.mjs(12,5): error TS2304: Cannot find name 'x'.
const DIAGNOSTIC_RE = /^(.+?)\((\d+),(\d+)\): (error|warning|info) (TS\d+): (.*)$/;

function extractName(code, message) {
  let match;
  if (code === "TS2304" || code === "TS2552") {
    match = /Cannot find name '([^']+)'/.exec(message);
    if (match) return match[1];
  } else if (code === "TS2614") {
    match = /Module '"([^"]+)"' has no default export/.exec(message);
    if (match) return match[1] + "#default";
  } else if (code === "TS2307") {
    match = /Cannot find module '([^']+)'/.exec(message);
    if (match) return match[1];
  } else if (code === "TS2724") {
    match = /Module '"([^"]+)"' has no exported member named '([^']+)'/.exec(message);
    if (match) return match[1] + "#" + match[2];
  } else if (code === "TS2305") {
    match = /Module '"([^"]+)"' has no exported member '([^']+)'/.exec(message);
    if (match) return match[1] + "#" + match[2];
  }
  const fallback = /'([^']+)'/.exec(message);
  return fallback ? fallback[1] : message.slice(0, 80);
}

// 有些 import 故意带 ?查询串 来击穿别名为缓存（例如 "./inspect-garden-dryrun.mjs?xxx=1"），
// node 能跑，tsc 解析不了，会误报 TS2307。这里做一次精确判定：
// 把 ?后面去掉，如果文件真实存在，就认定是误报（不计入门槛）。
function isCacheBusterFalsePositive(entry) {
  if (entry.code !== "TS2307") return false;
  const spec = entry.name;
  if (!/^\.{1,2}\//.test(spec)) return false;
  const queryIndex = spec.search(/[?#]/);
  if (queryIndex < 0) return false;
  const bareSpec = spec.slice(0, queryIndex);
  const target = path.resolve(ROOT, path.dirname(entry.file), bareSpec);
  return fs.existsSync(target);
}

function parseDiagnostics(stdout) {
  const all = [];
  const unparsed = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    const match = DIAGNOSTIC_RE.exec(line);
    if (match) {
      const [, file, lineNo, column, severity, code, message] = match;
      all.push({
        file: toPosix(path.relative(ROOT, path.resolve(ROOT, file))),
        line: Number(lineNo),
        column: Number(column),
        severity,
        code,
        message,
        name: extractName(code, message),
      });
      continue;
    }
    // tsc 自己报的配置级错误（没有文件位置），例如 TS2688 Cannot find type definition file for 'node'
    if (/error TS\d+:/.test(line) || /^\s{2,}/.test(rawLine)) unparsed.push(line);
  }
  return { all, unparsed };
}

function classify(all) {
  const fatal = [];
  const cacheBuster = [];
  const ignored = [];
  for (const entry of all) {
    if (!FATAL_CODES.has(entry.code)) {
      ignored.push(entry);
      continue;
    }
    if (isCacheBusterFalsePositive(entry)) {
      cacheBuster.push(entry);
      continue;
    }
    fatal.push(entry);
  }
  return { fatal, cacheBuster, ignored };
}

function baselineKey(entry) {
  return entry.file + "|" + entry.code + "|" + entry.name;
}

function groupByKey(fatal) {
  const map = new Map();
  for (const entry of fatal) {
    const key = baselineKey(entry);
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      if (entry.line < existing.first.line) existing.first = entry;
    } else {
      map.set(key, { key, file: entry.file, code: entry.code, name: entry.name, count: 1, first: entry });
    }
  }
  return new Map([...map.entries()].sort((a, b) => {
    if (a[1].file !== b[1].file) return a[1].file < b[1].file ? -1 : 1;
    if (a[1].code !== b[1].code) return a[1].code < b[1].code ? -1 : 1;
    return a[1].name < b[1].name ? -1 : 1;
  }));
}

function loadBaseline() {
  if (!fs.existsSync(BASELINE_PATH)) {
    return { exists: false, entries: new Map(), typescript: null };
  }
  let raw;
  try {
    raw = fs.readFileSync(BASELINE_PATH, "utf8");
  } catch (err) {
    die("读不了基线文件 " + toPosix(path.relative(ROOT, BASELINE_PATH)) + "。", err.message);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    die("基线文件不是合法 JSON。", err.message);
  }
  const entries = new Map();
  for (const item of Array.isArray(parsed.entries) ? parsed.entries : []) {
    if (!item || typeof item.file !== "string" || typeof item.code !== "string" || typeof item.name !== "string") {
      die("基线文件条目格式不对（缺 file/code/name）。");
    }
    entries.set(item.file + "|" + item.code + "|" + item.name, item);
  }
  return { exists: true, entries, typescript: parsed.typescript || null };
}

function writeBaseline(grouped, typescriptVersion) {
  const entries = [...grouped.values()].map((item) => ({
    file: item.file,
    code: item.code,
    name: item.name,
    count: item.count,
    sampleLine: item.first.line,
    sampleMessage: item.first.message,
  }));
  const payload = {
    _comment:
      "类型门禁基线：这些「找不到名字/模块/导出」是**已知且被容忍**的历史问题，只许减少不许增加。" +
      "新增一条门禁就红。更新本文件必须单独一次提交并说明原因。生成工具：tools/typecheck.mjs --update-baseline",
    typescript: typescriptVersion,
    fatalCodes: [...FATAL_CODES],
    updatedAt: new Date().toISOString(),
    totalEntries: entries.length,
    totalOccurrences: entries.reduce((sum, item) => sum + item.count, 0),
    entries,
  };
  fs.writeFileSync(BASELINE_PATH, JSON.stringify(payload, null, 2) + "\n", "utf8");
  return payload;
}

function formatLocation(entry) {
  return entry.file + ":" + entry.line;
}

function describeFatal(groupedItem) {
  const { code, name, first } = groupedItem;
  const lines = [];
  lines.push("  " + formatLocation(first) + (groupedItem.count > 1 ? "（共 " + groupedItem.count + " 处）" : ""));
  lines.push("    " + SNIPPET[code] + " " + name + " —— " + HINT[code](name));
  lines.push("    原始：error " + code + ": " + first.message);
  return lines.join("\n");
}

function main(argv) {
  const options = parseArgv(argv);
  if (options.help) {
    console.log("用法：node tools/typecheck.mjs [--update-baseline] [--verbose]");
    console.log("退出码：0 通过 / 1 有新增（门禁红）/ 2 门禁自身没跑起来（不等于通过）");
    return 0;
  }

  const typescriptVersion = readTypescriptVersion();
  console.log(
    "类型门禁：tsc " + typescriptVersion + " 只看「找不到名字 / 找不到模块 / 没有该导出」（只检查、不产出）",
  );

  const { stdout, elapsedMs } = runTsc();
  const { all, unparsed } = parseDiagnostics(stdout);
  if (all.length === 0 && unparsed.length > 0) {
    die("tsc 报了配置级错误，门禁没真正检查代码。", unparsed.join("\n"));
  }

  const { fatal, cacheBuster, ignored } = classify(all);
  const grouped = groupByKey(fatal);
  const currentCount = fatal.length;

  if (options.updateBaseline) {
    const payload = writeBaseline(grouped, typescriptVersion);
    console.log(
      "\n✅ 基线已重写：" +
        toPosix(path.relative(ROOT, BASELINE_PATH)) +
        "（" +
        payload.totalEntries +
        " 个条目 / " +
        payload.totalOccurrences +
        " 处）",
    );
    console.log("   ⚠️ 更新基线必须单独一次提交并说明原因（允许新增 = 门禁失效）。");
    return 0;
  }

  const baseline = loadBaseline();
  if (!baseline.exists) {
    die(
      "基线文件不存在：" + toPosix(path.relative(ROOT, BASELINE_PATH)) + "。",
      "先跑 node tools/typecheck.mjs --update-baseline 生成一份，人工抽查后再提交。",
    );
  }
  if (baseline.typescript && typescriptVersion !== "unknown" && baseline.typescript !== typescriptVersion) {
    console.log(
      "⚠️ 基线是 tsc " + baseline.typescript + " 生成的，当前是 " + typescriptVersion + "；换版本要重新定稿基线。",
    );
  }

  const added = [];
  const aggravated = [];
  for (const [key, item] of grouped) {
    const known = baseline.entries.get(key);
    if (!known) added.push(item);
    else if (item.count > (known.count || 0)) aggravated.push({ item, known });
  }
  const shrunk = [];
  for (const [key] of baseline.entries) {
    if (!grouped.has(key)) shrunk.push(key);
  }

  const ignoredByCode = new Map();
  for (const entry of ignored) ignoredByCode.set(entry.code, (ignoredByCode.get(entry.code) || 0) + 1);
  if (options.verbose) {
    console.log(
      "  被忽略的错误码分布：" +
        [...ignoredByCode.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 12)
          .map(([code, count]) => code + "×" + count)
          .join("  "),
    );
  }

  console.log("  耗时约 " + Math.round(elapsedMs / 100) / 10 + "s，共 " + all.length + " 条诊断");
  console.log("  已忽略 " + ignored.length + " 条非致命（隐式 any / 类型不匹配 / 找不到属性等，不进门槛）");
  if (cacheBuster.length > 0) {
    console.log("  已忽略 " + cacheBuster.length + " 条「带 ?查询串的本地模块」误报（文件真实存在）");
  }
  console.log(
    "  致命（" + [...FATAL_CODES].join("/") + "）：" + currentCount + " 处 / 基线 " + baseline.entries.size + " 个条目",
  );

  const failed = added.length > 0 || aggravated.length > 0;
  if (failed) {
    console.log("");
    console.log(
      "❌ 类型门禁失败：新增 " +
        (added.length + aggravated.length) +
        " 个「找不到名字 / 找不到模块」条目（基线只许减少不许增加）",
    );
    console.log("");
    for (const item of added) {
      console.log("  [新增] " + describeFatal(item));
      console.log("");
    }
    for (const { item, known } of aggravated) {
      console.log("  [变多] " + describeFatal(item) + "（基线 " + known.count + " 处，现在 " + item.count + " 处）");
      console.log("");
    }
    console.log("  怎么修：补 import / 改对路径 / 补导出。这类错误在运行时会变成 ReferenceError。");
    console.log("  不要用 --update-baseline 掩盖新增错误（那等于把门禁关掉）。");
    if (shrunk.length > 0) {
      console.log("");
      console.log("  ℹ️ 另有 " + shrunk.length + " 个基线条目已不再出现，可以顺手更新基线。");
    }
    return 1;
  }

  console.log("");
  console.log("✅ 通过：没有新增的「找不到名字 / 找不到模块 / 没有该导出」。");
  if (shrunk.length > 0) {
    console.log(
      "   ℹ️ 基线可以更小：" + shrunk.length + " 个条目已不再出现，可用 --update-baseline 更新（单独提交）。",
    );
  }
  return 0;
}

let exitCode;
try {
  exitCode = main(process.argv.slice(2));
} catch (err) {
  die(err && err.message ? err.message : String(err), err && err.stack);
}
process.exit(exitCode || 0);
