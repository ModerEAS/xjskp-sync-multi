// 在 ego lite 中打开支付宝游戏中心登录页，把二维码镜像给控制台，登录成功后抓取 PC 端凭据。
// 该模块由控制台服务动态生成的 bootstrap 调用：runAlipayLogin(request.json 的绝对路径)。
// 所有状态通过 sessionDir 下的文件回传（state.json / qr.png / captured.json），
// 控制台侧只读这些文件，不需要与脚本做 IPC。
import { pickAlipayQrClip } from "./alipay-login-clip.mjs";

const GAME_URL = "https://www.wanyiwan.top/game/xjskp";
const LOGIN_URL = "https://www.wanyiwan.top/login/xjskp";
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const SHOT_INTERVAL_MS = 1400;
const POLL_INTERVAL_MS = 900;
const TOKEN_KEYS = ["x-game-token-pcweb", "x-game-uid-pcweb"];

export async function runAlipayLogin(requestPath) {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const { createHash } = await import("node:crypto");

  const request = JSON.parse(await fs.readFile(requestPath, "utf8"));
  const sessionDir = request.sessionDir;
  const timeoutMs = Number(request.timeoutMs) > 0 ? Number(request.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const force = request.force === true;
  const statePath = path.join(sessionDir, "state.json");
  const qrPath = path.join(sessionDir, "qr.png");
  const qrTmpPath = path.join(sessionDir, "qr.tmp.png");
  const capturedPath = path.join(sessionDir, "captured.json");
  const cancelPath = path.join(sessionDir, "cancel");
  const startedAt = Date.now();

  let state = { phase: "opening", message: "正在打开支付宝游戏中心…" };
  let finished = false;
  let lastFrameHash = null;

  const writeState = async (patch) => {
    state = {
      ...state,
      ...patch,
      sessionId: request.sessionId,
      updatedAt: new Date().toISOString(),
      elapsedMs: Date.now() - startedAt,
    };
    const tmp = `${statePath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(state, null, 2), "utf8");
    await fs.rename(tmp, statePath);
  };

  const fileExists = async (target) => {
    try {
      await fs.access(target);
      return true;
    } catch {
      return false;
    }
  };

  const finishTask = async (task) => {
    if (!task) return;
    try {
      await task.finish({ keep: [] });
    } catch {
      // 关闭窗口失败不影响结果回传
    }
  };

  let task = null;
  let page = null;

  const readLoginState = async () => page.evaluate((keys) => {
    const read = (key) => localStorage.getItem(key) || "";
    const ctoken = (document.cookie.match(/(?:^|;\s*)ctoken=([^;]+)/) || [])[1] || "";
    return {
      url: location.href,
      token: read(keys[0]),
      uid: read(keys[1]),
      ctoken,
    };
  }, TOKEN_KEYS);

  const collectCandidates = async () => page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const out = [];
    const describe = (el) => {
      const cls = typeof el.className === "string" ? el.className : "";
      const src = el.getAttribute?.("src") || "";
      const alt = el.getAttribute?.("alt") || "";
      const aria = el.getAttribute?.("aria-label") || "";
      return `${cls} ${src} ${alt} ${aria} ${el.id || ""}`.slice(0, 200);
    };
    const push = (el, tag) => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 60 || rect.height < 60) return;
      if (rect.bottom <= 0 || rect.right <= 0 || rect.top >= vh || rect.left >= vw) return;
      const style = window.getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) return;
      const detail = describe(el);
      out.push({
        tag,
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
        hint: /qr|扫码|二维码/i.test(detail),
        detail: detail.slice(0, 120),
      });
    };
    document.querySelectorAll("img,canvas,iframe,video").forEach((el) => push(el, el.tagName.toLowerCase()));
    const hintSelector = [
      '[class*="qr"]', '[class*="Qr"]', '[class*="QR"]', '[id*="qr"]',
      '[class*="login"]', '[class*="code"]',
    ].join(",");
    document.querySelectorAll(hintSelector).forEach((el) => {
      if (el.tagName === "IMG" || el.tagName === "CANVAS" || el.tagName === "IFRAME") return;
      const bg = window.getComputedStyle(el).backgroundImage;
      if (bg && bg !== "none") push(el, el.tagName.toLowerCase());
    });
    return { candidates: out, viewport: { width: vw, height: vh } };
  });

  // 登录页的二维码画在同源 canvas 上，直接取像素比截图更清晰，也不会被滚动/缩放影响
  const grabQrCanvas = async () => page.evaluate(() => {
    const items = Array.from(document.querySelectorAll("canvas"))
      .map((el) => ({ el, rect: el.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width >= 120 && rect.width <= 520
        && Math.abs(rect.width - rect.height) <= 16
        && rect.bottom > 0 && rect.top < window.innerHeight);
    if (!items.length) return null;
    const hinted = items.filter(({ el }) => el.closest('[class*="qr"],[class*="Qr"],[class*="QR"],[class*="code"]'));
    const ordered = (hinted.length ? hinted : items).sort((a, b) => b.rect.width - a.rect.width);
    for (const { el } of ordered) {
      try {
        const url = el.toDataURL("image/png");
        if (typeof url === "string" && url.startsWith("data:image/png;base64,") && url.length > 800) {
          return url;
        }
      } catch {
        // 被跨域图片污染的 canvas 会抛错，退回截图方案
      }
    }
    return null;
  });

  const capture = async () => {
    await writeState({ phase: "capturing", message: "已检测到登录，正在读取凭据…" });
    await page.waitForTimeout(1200);
    let snapshot = await readLoginState();
    for (let attempt = 0; attempt < 12 && (!snapshot.ctoken || !snapshot.token); attempt += 1) {
      await page.waitForTimeout(700);
      snapshot = await readLoginState();
    }
    if (!snapshot.token) {
      throw new Error("登录后没有读到 PC_TOKEN，请重试");
    }
    await fs.writeFile(capturedPath, JSON.stringify({
      pcToken: snapshot.token,
      pcUserId: snapshot.uid,
      ctoken: snapshot.ctoken,
      url: snapshot.url,
      capturedAt: new Date().toISOString(),
    }, null, 2), "utf8");
    await writeState({
      phase: "captured",
      message: "已读取账号凭据",
      hasPcUserId: Boolean(snapshot.uid),
      hasCtoken: Boolean(snapshot.ctoken),
    });
  };

  const shoot = async () => {
    try {
      const canvasFrame = await grabQrCanvas();
      let buffer = null;
      let source = "canvas";
      if (canvasFrame) {
        buffer = Buffer.from(canvasFrame.slice(canvasFrame.indexOf(",") + 1), "base64");
      } else {
        source = "screenshot";
        const { candidates, viewport } = await collectCandidates();
        const clip = pickAlipayQrClip(candidates, viewport);
        await page.screenshot({
          path: qrTmpPath,
          clip: { x: clip.x, y: clip.y, width: clip.width, height: clip.height },
        });
        buffer = await fs.readFile(qrTmpPath);
        await writeState({ clip, viewport });
      }
      if (!buffer || buffer.length < 200) return false;

      const hash = createHash("sha1").update(buffer).digest("hex");
      if (hash === lastFrameHash) {
        await writeState({ frameAt: new Date().toISOString() });
        return true;
      }
      lastFrameHash = hash;
      await fs.writeFile(qrTmpPath, buffer);
      await fs.rename(qrTmpPath, qrPath);
      await writeState({
        qrSource: source,
        frameAt: new Date().toISOString(),
        qrVersion: Date.now(),
      });
      return true;
    } catch (error) {
      await writeState({
        lastFrameError: String(error?.message || error).slice(0, 200),
      }).catch(() => {});
      return false;
    }
  };

  try {
    await writeState({ phase: "opening", message: "正在打开支付宝游戏中心…" });
    // 每个会话用独立空间名，避免上一次会话残留的空空间抢到同一个 label
    const spaceName = `xjskp 支付宝扫码登录 ${String(request.sessionId || Date.now()).slice(-8)}`;
    try {
      task = await taskSpace(spaceName);
    } catch {
      task = await taskSpace(`${spaceName} ${Date.now().toString(36)}`);
    }
    const managedPages = await task.pages();
    page = managedPages[0] || await task.newPage();

    await page.goto(GAME_URL, { timeout: 60000 });
    await page.waitForTimeout(2500);

    if (force) {
      await page.evaluate((keys) => {
        for (const key of keys) localStorage.removeItem(key);
        const expire = "expires=Thu, 01 Jan 1970 00:00:00 GMT";
        document.cookie = `ctoken=; path=/; ${expire}`;
        document.cookie = `ctoken=; path=/; domain=.wanyiwan.top; ${expire}`;
      }, TOKEN_KEYS);
      await writeState({ phase: "opening", message: "正在打开支付宝扫码登录页…" });
      await page.goto(LOGIN_URL, { timeout: 60000 }).catch(() => {});
      await page.waitForTimeout(2500);
    }

    const deadline = startedAt + timeoutMs;
    let lastShotAt = 0;

    while (Date.now() < deadline) {
      if (await fileExists(cancelPath)) {
        await writeState({ phase: "canceled", message: "已取消扫码登录" });
        await finishTask(task);
        return state;
      }

      const snapshot = await readLoginState();
      if (snapshot.token && snapshot.uid) {
        await capture();
        await finishTask(task);
        return state;
      }

      const now = Date.now();
      if (now - lastShotAt >= SHOT_INTERVAL_MS) {
        lastShotAt = now;
        await shoot();
      }

      if (state.phase !== "waiting-scan") {
        await writeState({
          phase: "waiting-scan",
          message: snapshot.url.includes("/login")
            ? "请用手机支付宝扫一扫下方二维码"
            : "等待登录页加载，二维码稍后出现",
          pageUrl: snapshot.url,
        });
      } else {
        await writeState({ pageUrl: snapshot.url });
      }

      await page.waitForTimeout(POLL_INTERVAL_MS);
    }

    await writeState({ phase: "expired", message: "等待扫码超时，请重新发起扫码登录" });
    await finishTask(task);
    return state;
  } catch (error) {
    await writeState({
      phase: "failed",
      message: String(error?.message || error).slice(0, 300) || "扫码登录失败",
    }).catch(() => {});
    await finishTask(task);
    return state;
  } finally {
    if (!finished) finished = true;
  }
}
