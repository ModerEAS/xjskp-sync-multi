// 在 ego lite 中打开游戏中心网页版，读取当前会话的 PC 端凭据。
// 只读 localStorage / cookie，不点击、不登录、不改动页面。
// 输出：runtime/tmp/ego-credentials.json
const fs = await import("node:fs/promises");
const path = await import("node:path");

const ROOT = "C:/Users/user/Apps/xjskp-sync-multi-next";
const OUT = path.posix.join(ROOT, "runtime/tmp/ego-credentials.json");

const task = await taskSpace("xjskp 刷新账号凭据");
let page = task.page("p1");
await page.goto("https://www.wanyiwan.top/game/xjskp", { timeout: 60000 });
await page.waitForTimeout(6000);

const read = () =>
  page.evaluate(() => ({
    pcToken: localStorage.getItem("x-game-token-pcweb") || "",
    pcUserId: localStorage.getItem("x-game-uid-pcweb") || "",
    ctoken: (document.cookie.match(/(?:^|;\s*)ctoken=([^;]+)/) || [])[1] || "",
    loggedIn: !!localStorage.getItem("x-game-token-pcweb"),
  }));

let data = await read();
if (!data.loggedIn) {
  // 未登录：交给用户扫码
  await task.handOff();
  console.log(JSON.stringify({ ok: false, needLogin: true, message: "浏览器未登录，请在窗口内用支付宝扫码登录后再重试" }));
} else {
  await fs.mkdir(path.posix.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(data, null, 2), "utf8");
  console.log(JSON.stringify({
    ok: true,
    savedTo: OUT,
    pcUserId: data.pcUserId,
    ctokenLen: data.ctoken.length,
    pcTokenLen: data.pcToken.length,
  }));
  await task.finish({ keep: [] });
}
