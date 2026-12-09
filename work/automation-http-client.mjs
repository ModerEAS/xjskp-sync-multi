// HTTP 侧**请求原语**：支付宝 webgw 与游戏网关 GW 的 POST 封装 + env 配置。
//
// 来源：从 work/inspect-garden-dryrun.mjs 逐字搬出（第三步第 2 批，为消除 cfg→session→config 环而提前搬），逻辑零改动。
// 与 ws 长连接（GameWs）无关：这里只有一次性 fetch 请求。

import { gameParam } from "./game-protocol-codec.mjs";

export const cfg = {
  ctoken: process.env.CTOKEN,
  pcUserId: process.env.PC_USER_ID,
  pcToken: process.env.PC_TOKEN,
  babiToken: process.env.BABI_TOKEN,
  openId: process.env.OPEN_ID,
  gwHost: process.env.GW_HOST || "https://hygnhmzfb.babigame.cn:443/gw",
};

export function validateConfig() {
  for (const [key, value] of Object.entries(cfg)) {
    if (["gwHost"].includes(key)) continue;
    if (!value) throw new Error(`Missing env ${key}`);
  }
}

export async function postJson(url, body, headers = {}) {
  const rsp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await rsp.text();
  if (!rsp.ok) throw new Error(`${rsp.status} ${url}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

export async function postForm(url, form, headers = {}) {
  const rsp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    body: new URLSearchParams(form),
  });
  const text = await rsp.text();
  if (!rsp.ok) throw new Error(`${rsp.status} ${url}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

export async function webgw(service, action, station, body) {
  return postJson(
    `https://webgwmobiler.alipay.com/gamecenterhome/${service}/${action}/${station}?ctoken=${encodeURIComponent(cfg.ctoken)}`,
    body,
    {
      "x-game-token-pcweb": cfg.pcToken,
      "x-game-uid-pcweb": cfg.pcUserId,
      "x-webgw-appId": "180020010001270314",
      "x-webgw-version": "2.0",
      origin: "https://www.wanyiwan.top",
      referer: "https://www.wanyiwan.top/game/xjskp",
    },
  );
}

export async function gwRequest(iface, arg, token = null) {
  const p = gameParam(iface, arg, token);
  const rsp = await fetch(cfg.gwHost, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(p),
  });
  const text = await rsp.text();
  if (!rsp.ok) throw new Error(`${rsp.status} GW: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}
