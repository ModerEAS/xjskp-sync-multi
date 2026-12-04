// 决定性测试：进入游戏后直接 netShare(5, {opType:1,id:1})，不带广告 token，观察服务端回包与订单变化。
const GAME_URL = "https://www.wanyiwan.top/game/xjskp";
const DIR = "C:/Users/user/Apps/xjskp-sync-multi-next/runtime/tmp";
const fs = await import("node:fs/promises");

const task = await taskSpace("xjskp 视频单抓包");
const pages = await task.pages();
const page = pages[0] || await task.newPage();
await page.goto(GAME_URL, { timeout: 60000 });
await page.waitForTimeout(15000);

const clickAt = async (x, y) => {
  await page.mouse.move(x, y);
  await page.waitForTimeout(120);
  await page.mouse.down();
  await page.waitForTimeout(120);
  await page.mouse.up();
};

const shot = `${DIR}/btn-scan.png`;
await page.screenshot({ path: shot });
const b64 = (await fs.readFile(shot)).toString("base64");
const start = await page.evaluate(async (payload) => {
  const frame = document.querySelector('iframe[src*="gameIframe"]');
  const fr = frame.getBoundingClientRect();
  const img = new Image();
  img.src = `data:image/png;base64,${payload}`;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, img.width, img.height);
  const x0 = Math.floor(fr.left), x1 = Math.ceil(fr.right), y0 = Math.floor(fr.top), y1 = Math.ceil(fr.bottom);
  const isOrange = (x, y) => {
    const i = (y * img.width + x) * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    return r > 200 && g > 125 && g < 215 && b < 135 && r - b > 90;
  };
  let best = null;
  for (let y = y0; y < y1; y += 1) {
    let run = 0, cur = 0;
    for (let x = x0; x < x1; x += 1) {
      if (isOrange(x, y)) {
        if (run === 0) cur = x;
        run += 1;
        if (!best || run > best.run + 20) best = { y, run, start: cur };
      } else run = 0;
    }
  }
  return best ? { cx: Math.round(best.start + best.run / 2), cy: best.y } : null;
}, b64);
if (start) await clickAt(start.cx, start.cy);
await page.waitForTimeout(50000);

for (const [dx, dy] of [[938, 125], [938, 240]]) {
  await clickAt(dx, dy);
  await page.waitForTimeout(1200);
}

const before = await page.evaluate(() => {
  const frame = document.querySelector('iframe[src*="gameIframe"]');
  const win = frame.contentWindow;
  const g = win.G && win.G.gMgr;
  const d = g && g.orderFlowerCtrl && g.orderFlowerCtrl.d ? g.orderFlowerCtrl.d : {};
  return {
    orderMap: JSON.parse(JSON.stringify(d.orderMap || {})),
    decorate: JSON.parse(JSON.stringify(d.orderDecorate || null)),
    gld: g && g.usrCtrl && g.usrCtrl.d ? (g.usrCtrl.d.bag?.["1"] ?? null) : null,
  };
});
console.log("BEFORE " + JSON.stringify(before).slice(0, 800));

const SHARE_ID = Number(process.env.SHARE_ID || 5);
const trigger = await page.evaluate((shareId) => {
  const frame = document.querySelector('iframe[src*="gameIframe"]');
  const win = frame.contentWindow;
  const G = win.G;
  const mgr = G && G.gMgr && G.gMgr.shareMgr;
  if (!mgr) return { ok: false, reason: "no-shareMgr" };
  win.__r = { done: false, rsp: null, err: null };
  const orig = mgr.netShare.bind(mgr);
  mgr.netShare = function (shareId, ext, cb, errCb) {
    win.__sent = { shareId, ext: JSON.parse(JSON.stringify(ext)) };
    return orig(shareId, ext, (rsp) => {
      win.__r = { done: true, ok: true, rsp: JSON.parse(JSON.stringify(rsp || null)) };
      if (typeof cb === "function") return cb(rsp);
    }, (err) => {
      win.__r = { done: true, ok: false, err: JSON.parse(JSON.stringify(err || null)) };
      if (typeof errCb === "function") return errCb(err);
    });
  };
  try {
    mgr.netShare(shareId, shareId === 5 ? { opType: 1, id: 1 } : { opType: 1 }, null, null);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: String(error) };
  }
}, SHARE_ID);
console.log("TRIGGER " + JSON.stringify(trigger));

let result = null;
for (let i = 0; i < 10; i += 1) {
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => {
    const frame = document.querySelector('iframe[src*="gameIframe"]');
    const win = frame.contentWindow;
    return { sent: win.__sent || null, r: win.__r || null };
  });
  console.log(`STEP ${i} ` + JSON.stringify(st).slice(0, 500));
  result = st;
  if (st.r && st.r.done) break;
}

await page.waitForTimeout(2000);
const after = await page.evaluate(() => {
  const frame = document.querySelector('iframe[src*="gameIframe"]');
  const win = frame.contentWindow;
  const g = win.G && win.G.gMgr;
  const d = g && g.orderFlowerCtrl && g.orderFlowerCtrl.d ? g.orderFlowerCtrl.d : {};
  return {
    orderMap: JSON.parse(JSON.stringify(d.orderMap || {})),
    decorate: JSON.parse(JSON.stringify(d.orderDecorate || null)),
    gld: g && g.usrCtrl && g.usrCtrl.d ? (g.usrCtrl.d.bag?.["1"] ?? null) : null,
    shareTot: g && g.shareMgr && g.shareMgr.d ? JSON.parse(JSON.stringify(g.shareMgr.d)) : null,
  };
});
await page.screenshot({ path: `${DIR}/probe-direct.png` });
await fs.writeFile(`${DIR}/direct-share.json`, JSON.stringify({ before, result, after }, null, 2), "utf8");
console.log("AFTER " + JSON.stringify(after).slice(0, 900));
await task.finish({ keep: [] });
