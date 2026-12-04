// 探针：在游戏页安装网络钩子，抓取 /game/login 与 /pack/init 的请求响应，
// 找出 BABI token 与 open_id 的真实来源。只读，不改页面状态。
const fs = await import("node:fs/promises");
const path = await import("node:path");

const OUT = "C:/Users/user/Apps/xjskp-sync-multi-next/runtime/tmp/probe-babi.json";
const GAME_URL = "https://www.wanyiwan.top/game/xjskp";

const HOOK = `
(() => {
  if (window.__capInstalled) return;
  window.__capInstalled = true;
  window.__cap = [];
  const keep = (u) => /babigame|game\\/login|pack\\/init|h5sdk/i.test(String(u || ""));
  const push = (item) => {
    try {
      if (window.__cap.length > 60) window.__cap.shift();
      window.__cap.push(item);
    } catch (e) {}
  };
  const origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (input, init) {
      const url = typeof input === "string" ? input : (input && input.url) || "";
      const p = origFetch.apply(this, arguments);
      if (keep(url)) {
        p.then((r) => r.clone().text().then((text) => push({ via: "fetch", url, status: r.status, text: String(text).slice(0, 4000) })).catch(() => {}))
         .catch(() => {});
      }
      return p;
    };
  }
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__capUrl = url;
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const url = this.__capUrl || "";
    if (keep(url)) {
      this.addEventListener("load", () => {
        let text = "";
        try { text = String(this.responseText || "").slice(0, 4000); } catch (e) {}
        push({ via: "xhr", url, status: this.status, reqBody: typeof body === "string" ? body.slice(0, 600) : null, text });
      });
    }
    return origSend.apply(this, arguments);
  };
})();
`;

const task = await taskSpace("xjskp 凭据来源探针");
const page = (await task.pages())[0] || (await task.newPage());

await page.cdp("Page.addScriptToEvaluateOnNewDocument", { source: HOOK });
await page.goto(GAME_URL, { timeout: 60000 });
// 等游戏发起登录（首页通常自动登录；必要时补点一次开始）
await page.waitForTimeout(12000);

const readCap = () => page.evaluate(() => {
  const out = { top: window.__cap || [], frames: [] };
  for (const f of Array.from(document.querySelectorAll("iframe"))) {
    try {
      const w = f.contentWindow;
      if (w && w.__cap && w.__cap.length) out.frames.push({ src: f.getAttribute("src") || "", items: w.__cap });
    } catch (e) {}
  }
  return out;
});

let cap = await readCap();

// 如果什么都没有，尝试点一次“开始游戏”触发登录
if (!cap.top.length && !cap.frames.length) {
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll("button,div,span,a"))
      .find((el) => /开始游戏|进入游戏/.test((el.textContent || "").trim()));
    if (btn) btn.click();
  });
  await page.waitForTimeout(10000);
  cap = await readCap();
}

const all = [...cap.top, ...cap.frames.flatMap((f) => f.items)];
const hits = all.map((item) => {
  const text = String(item.text || "");
  const token = (text.match(/[?&]token=([^&"\\\\]+)/) || [])[1] || "";
  const openId = (text.match(/[?&]open_id=([^&"\\\\]+)/) || [])[1] || "";
  return {
    via: item.via,
    status: item.status,
    url: String(item.url || "").slice(0, 220),
    tokenLen: token.length,
    tokenHead: token.slice(0, 12),
    openId,
    textHead: text.slice(0, 300),
  };
});

await fs.mkdir(path.dirname(OUT), { recursive: true });
await fs.writeFile(OUT, JSON.stringify({ capturedAt: new Date().toISOString(), count: all.length, hits }, null, 2), "utf8");
console.log(JSON.stringify({ count: all.length, hits }, null, 2).slice(0, 6000));
await task.finish({ keep: [] });
