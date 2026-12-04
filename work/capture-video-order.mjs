// 视频单抓包：hook sdk.run 与 netShare，触发 UT.share(5)，自动关闭广告卡弹窗，直到广告回调。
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

// 点开始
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

// 关启动弹窗
for (const [dx, dy] of [[938, 125], [938, 240]]) {
  await clickAt(dx, dy);
  await page.waitForTimeout(1200);
}

// 安装 hook 并触发
const trigger = await page.evaluate(() => {
  const frame = document.querySelector('iframe[src*="gameIframe"]');
  const win = frame.contentWindow;
  const G = win.G;
  const g = G && G.gMgr;
  if (!g || !g.shareMgr) return { ok: false, reason: "no-shareMgr" };

  win.__log = [];
  const log = (kind, payload) => {
    try { win.__log.push({ at: Date.now(), kind, payload }); } catch { win.__log.push({ at: Date.now(), kind, payload: "unserializable" }); }
  };

  const sdk = G.sdk || (g.sdk);
  if (sdk && typeof sdk.run === "function" && !sdk.__hooked) {
    const origRun = sdk.run.bind(sdk);
    sdk.run = function (name, params, cb) {
      log("sdk.run", { name, params: params && JSON.parse(JSON.stringify(params)) });
      return origRun(name, params, function (err, rsp) {
        log("sdk.cb", { name, err, rsp });
        if (typeof cb === "function") return cb(err, rsp);
      });
    };
    sdk.__hooked = true;
  }

  const mgr = g.shareMgr;
  const origNet = mgr.netShare.bind(mgr);
  mgr.netShare = function (shareId, ext, cb, errCb) {
    log("netShare", { shareId, ext: ext && JSON.parse(JSON.stringify(ext)) });
    return origNet(shareId, ext, function (rsp) {
      log("netShare.ok", rsp);
      if (typeof cb === "function") return cb(rsp);
    }, function (err) {
      log("netShare.err", err);
      if (typeof errCb === "function") return errCb(err);
    });
  };

  win.__cb = { called: false };
  try {
    G.UT.share(5, { opType: 1, id: 1 }, (rsp) => {
      win.__cb = { called: true, ok: true, rsp: JSON.parse(JSON.stringify(rsp || null)) };
    }, null, (err) => {
      win.__cb = { called: true, ok: false, err: JSON.parse(JSON.stringify(err || null)) };
    });
    return { ok: true, sdkHooked: Boolean(sdk && sdk.__hooked), shareType: G.UT.checkShareType ? G.UT.checkShareType(5) : null };
  } catch (error) {
    return { ok: false, reason: String(error) };
  }
});
console.log("TRIGGER " + JSON.stringify(trigger));

for (let i = 0; i < 20; i += 1) {
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${DIR}/ad2-${String(i).padStart(2, "0")}.png` });
  const st = await page.evaluate(() => {
    const frame = document.querySelector('iframe[src*="gameIframe"]');
    const win = frame.contentWindow;
    const g = win.G && win.G.gMgr;
    const d = g && g.orderFlowerCtrl && g.orderFlowerCtrl.d ? g.orderFlowerCtrl.d : {};
    const activeDlgs = [];
    const scene = win.cc && win.cc.director && win.cc.director.getScene ? win.cc.director.getScene() : null;
    const walk = (n, depth) => {
      if (depth > 6 || !n) return;
      if (n.active && /Dlg|dlg/.test(n.name) && /Ad|Card|ad|card/.test(n.name)) activeDlgs.push(n.name);
      (n.children || []).forEach((c) => walk(c, depth + 1));
    };
    if (scene) walk(scene, 0);
    return { log: (win.__log || []).slice(-6), cb: win.__cb || null, adDlgs: activeDlgs };
  });
  console.log(`STEP ${i} ` + JSON.stringify(st).slice(0, 700));
  if (st.cb && st.cb.called) break;
  // 若出现广告卡弹窗，点右上角关闭
  if (st.adDlgs.length) {
    await clickAt(921, 304);
    console.log("CLOSE_ADCARD");
  }
}

const final = await page.evaluate(() => {
  const frame = document.querySelector('iframe[src*="gameIframe"]');
  const win = frame.contentWindow;
  return { log: win.__log || [], cb: win.__cb || null };
});
await fs.writeFile(`${DIR}/share-capture.json`, JSON.stringify(final, null, 2), "utf8");
console.log("FINAL " + JSON.stringify(final, null, 2).slice(0, 3000));
await task.finish({ keep: [] });
