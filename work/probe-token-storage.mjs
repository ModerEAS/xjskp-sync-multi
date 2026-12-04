// 探针：列出游戏页（含同源 iframe）的所有 localStorage / sessionStorage / cookie 键名与值特征，
// 定位 BABI token 与 open_id 的真实存储位置。
const fs = await import("node:fs/promises");
const path = await import("node:path");

const OUT = "C:/Users/user/Apps/xjskp-sync-multi-next/runtime/tmp/probe-storage.json";
const GAME_URL = "https://www.wanyiwan.top/game/xjskp";

const task = await taskSpace("xjskp 存储探针");
const page = (await task.pages())[0] || (await task.newPage());
await page.goto(GAME_URL, { timeout: 60000 });
await page.waitForTimeout(9000);

const dump = () => page.evaluate(() => {
  const mask = (v) => {
    const s = String(v ?? "");
    if (s.length <= 8) return s;
    return `${s.slice(0, 6)}…${s.slice(-4)}(${s.length})`;
  };
  const dumpStore = (store) => {
    const out = {};
    if (!store) return out;
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      try { out[k] = mask(store.getItem(k)); } catch (e) { out[k] = "<err>"; }
    }
    return out;
  };
  const result = {
    url: location.href,
    cookieNames: document.cookie.split(";").map((x) => x.split("=")[0].trim()).filter(Boolean),
    cookiePairs: Object.fromEntries(document.cookie.split(";").map((x) => {
      const i = x.indexOf("=");
      return i > 0 ? [x.slice(0, i).trim(), mask(x.slice(i + 1))] : null;
    }).filter(Boolean)),
    localStorage: dumpStore(window.localStorage),
    sessionStorage: dumpStore(window.sessionStorage),
    frames: [],
  };
  for (const f of Array.from(document.querySelectorAll("iframe"))) {
    try {
      const w = f.contentWindow;
      const d = w.document;
      result.frames.push({
        src: (f.getAttribute("src") || "").slice(0, 160),
        origin: (() => { try { return w.location.origin; } catch (e) { return "cross-origin"; } })(),
        cookieNames: d.cookie.split(";").map((x) => x.split("=")[0].trim()).filter(Boolean),
        localStorage: (() => { try { return dumpStore(w.localStorage); } catch (e) { return { err: String(e && e.message).slice(0, 60) }; } })(),
        sessionStorage: (() => { try { return dumpStore(w.sessionStorage); } catch (e) { return { err: String(e && e.message).slice(0, 60) }; } })(),
        gamesGlobals: (() => {
          try {
            const keys = [];
            for (const k of ["mo", "G", "cc"]) keys.push(`${k}:${typeof w[k]}`);
            return keys.join(",");
          } catch (e) { return "err"; }
        })(),
      });
    } catch (e) {
      result.frames.push({ src: (f.getAttribute("src") || "").slice(0, 160), error: String(e && e.message).slice(0, 80) });
    }
  }
  return result;
});

const data = await dump();
await fs.mkdir(path.dirname(OUT), { recursive: true });
await fs.writeFile(OUT, JSON.stringify(data, null, 2), "utf8");

const summarize = (obj) => Object.entries(obj || {}).map(([k, v]) => `${k}=${v}`).join("\n  ");
console.log("URL:", data.url);
console.log("TOP cookies:", data.cookieNames.join(","));
console.log("TOP localStorage:\n  " + summarize(data.localStorage));
console.log("TOP sessionStorage:\n  " + summarize(data.sessionStorage));
for (const f of data.frames) {
  console.log("FRAME", f.src, "origin=", f.origin || f.error);
  if (f.localStorage) console.log("  ls:\n  " + summarize(f.localStorage));
  if (f.sessionStorage) console.log("  ss:\n  " + summarize(f.sessionStorage));
}
await task.finish({ keep: [] });
