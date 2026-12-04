// 从浏览器现有会话读取 PC 端凭据（不扫码、不改动页面），写到 runtime/tmp/pc-credentials.json
const fs = await import("node:fs/promises");
const path = await import("node:path");

const OUT = "C:/Users/user/Apps/xjskp-sync-multi-next/runtime/tmp/pc-credentials.json";
const task = await taskSpace("xjskp 读取PC凭据");
const page = (await task.pages())[0] || (await task.newPage());
await page.goto("https://www.wanyiwan.top/game/xjskp", { timeout: 60000 });
await page.waitForTimeout(7000);

const data = await page.evaluate(() => ({
  pcToken: localStorage.getItem("x-game-token-pcweb") || "",
  pcUserId: localStorage.getItem("x-game-uid-pcweb") || "",
  ctoken: (document.cookie.match(/(?:^|;\s*)ctoken=([^;]+)/) || [])[1] || "",
  url: location.href,
}));

await fs.mkdir(path.dirname(OUT), { recursive: true });
await fs.writeFile(OUT, JSON.stringify(data, null, 2), "utf8");
console.log(JSON.stringify({
  ok: Boolean(data.pcToken && data.pcUserId && data.ctoken),
  pcUserId: data.pcUserId,
  ctokenLen: data.ctoken.length,
  pcTokenLen: data.pcToken.length,
  url: data.url,
}));
await task.finish({ keep: [] });
