// 进入游戏后调用 G.COMMON_CFG.getCfg("c_flower") 取真实花朵表，导出 23500+ 的 id→exp。
// 输出：<root>/runtime/tmp/gdata-flower-exp.json
import fs from "node:fs/promises";
import path from "node:path";

const ROOT = "C:/Users/user/Apps/xjskp-sync-multi-next";
const GAME_URL = "https://www.wanyiwan.top/game/xjskp";
const OUT = path.resolve(ROOT, "runtime/tmp/gdata-flower-exp.json");
const SHOT = path.resolve(ROOT, "runtime/tmp/gdata-probe.png");
const log = (...a) => console.log("[probe]", ...a);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function clickStartIfPresent(page) {
  await page.screenshot({ path: SHOT });
  const buf = await fs.readFile(SHOT);
  const hits = await page.evaluate(async (dataUrl) => {
    const img = new Image();
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
      img.src = dataUrl;
    });
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    const out = [];
    for (let y = 0; y < height; y += 2) {
      let runStart = -1;
      let best = { len: 0, x: -1 };
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const ok = r > 200 && g > 125 && g < 215 && b < 135 && r - b > 90;
        if (ok) {
          if (runStart < 0) runStart = x;
        } else if (runStart >= 0) {
          const len = x - runStart;
          if (len > best.len) best = { len, x: Math.round((runStart + x - 1) / 2) };
          runStart = -1;
        }
      }
      if (best.len > 80) out.push({ y, x: best.x, len: best.len });
    }
    return out;
  }, `data:image/png;base64,${buf.toString("base64")}`);

  if (!hits.length) return { clicked: false };
  const target = hits[hits.length - 1];
  for (let k = 0; k < 2; k++) {
    await page.mouse.move(target.x, target.y);
    await page.mouse.down();
    await sleep(120);
    await page.mouse.up();
    await sleep(900);
  }
  await sleep(16000);
  return { clicked: true, target };
}

async function main() {
  const result = { startedAt: new Date().toISOString() };
  let task = null;
  try {
    task = await taskSpace(`xjskp gdata ${Date.now().toString(36)}`);
  } catch {
    task = await taskSpace(`xjskp gdata ${Date.now().toString(36)} b`);
  }
  const pages = await task.pages();
  const page = pages[0] || (await task.newPage());

  try {
    await page.goto(GAME_URL, { timeout: 60000 });
    await sleep(6000);
    result.enter = await clickStartIfPresent(page);
    log("enter:", JSON.stringify(result.enter));

    const probe = await page.evaluate(() => {
      const frame = document.querySelector("iframe[src*='gameIframe']");
      const win = frame && frame.contentWindow;
      const D = win && win.mo && win.mo.D;
      if (!D) return { error: "no-mo-D" };
      const out = { mapKeys: [], flowerNames: [], attempts: [] };
      try {
        const m = D.__cfgName2DataEnvMap;
        out.mapType = typeof m;
        if (m && typeof m === "object") {
          const ks = Object.keys(m);
          out.mapCount = ks.length;
          out.mapKeys = ks.slice(0, 20);
          out.flowerNames = ks.filter((k) => /flower/i.test(k)).slice(0, 10);
        }
      } catch (e) {
        out.mapError = String(e && e.message).slice(0, 80);
      }
      const names = out.flowerNames.length ? out.flowerNames : ["c_flower", "c_Flower", "flower"];
      for (const n of names) {
        try {
          const r = D.get(n);
          if (!r || typeof r !== "object") {
            out.attempts.push({ n, type: typeof r });
            continue;
          }
          const ks = Object.keys(r);
          out.attempts.push({ n, count: ks.length, head: ks.slice(0, 4), tail: ks.slice(-4), has: ks.includes("23718") || ks.includes("23603") });
          if (ks.includes("23718") || ks.includes("23603")) {
            const sid = ks.includes("23718") ? "23718" : "23603";
            const row = r[sid];
            const flat = {};
            for (const k of Object.keys(row || {}).slice(0, 40)) {
              try {
                const v = row[k];
                const t = typeof v;
                if (t !== "object" && t !== "function") flat[k] = v;
              } catch {}
            }
            out.sample = { n, sid, flat };
          }
        } catch (e) {
          out.attempts.push({ n, error: String(e && e.message).slice(0, 60) });
        }
      }
      return out;
    });

    result.probe = probe;
    log("mapCount:", probe.mapCount, "flowerNames:", JSON.stringify(probe.flowerNames));
    log("mapKeys:", JSON.stringify(probe.mapKeys));
    log("attempts:", JSON.stringify(probe.attempts));
    log("sample:", JSON.stringify(probe.sample));
  } catch (error) {
    result.error = String(error?.message || error);
    log("error:", result.error);
  } finally {
    await fs.mkdir(path.dirname(OUT), { recursive: true });
    await fs.writeFile(OUT, JSON.stringify(result, null, 2), "utf8");
    try {
      await task.finish({ keep: [] });
    } catch {}
    log("written:", OUT);
  }
}

await main();
