// 从 PC 端三个凭据（ctoken / pcToken / pcUserId）现场换取网关登录所需的
// BABI_TOKEN 与 OPEN_ID。
//
// 背景：扫码登录只能从网页拿到 PC 端凭据；BABI token 与 open_id 由游戏登录接口
// 每次下发（在响应 url 的查询串里），并不驻留在页面上。因此这里复用运行器
// inspect-garden-dryrun.mjs 已经验证过的同一条链路：
//   queryPcGameAuthInfo -> pack/init -> yxt 登录 -> game/login
// 只取值、不落库，由调用方决定写到哪里。

const APP_ID = "2021004163668677";
const PACKAGE_NAME = "cn.hysj.zfb.minigame";
const GAME_ID = "xjskp";
const MDCL = 538;
const MDGID = 163;
const PACK_VERSION = "2.2.209";
const AUTH_SERVICE = "com.alipay.gamecenterhome.common.facade.service.GameCenterPcGameFacade";
const AUTH_ACTION = "queryPcGameAuthInfo";
const AUTH_STATION = "uprodhatchstation66500008";

const OPEN_DATA = JSON.stringify({
  query: {
    gameId: GAME_ID,
    chInfo: "pc_default",
    mBizScenario: "",
    mPageState: "",
    fullURL: "https://www.wanyiwan.top/game/xjskp",
    ref: "https://www.wanyiwan.top/game/xjskp",
  },
  scene: "other",
});

const SYSTEM_INFO = JSON.stringify({
  model: "Windows PC",
  brand: "",
  platform: "windows",
  system: "Windows 10",
  screenHeight: 1280,
  screenWidth: 2048,
  language: "zh-CN",
});

function createClientSession1() {
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  let suffix = "";
  for (let index = 0; index < 17; index += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `s1${suffix}${Date.now()}`;
}

function readQueryParam(payload, name) {
  const candidate = payload?.url || payload?.data?.url;
  if (!candidate) return "";
  try {
    return new URL(candidate).searchParams.get(name) || "";
  } catch {
    return "";
  }
}

async function postJson(url, body, headers = {}) {
  const rsp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await rsp.text();
  if (!rsp.ok) throw new Error(`${rsp.status} ${url}: ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`响应不是 JSON: ${url}: ${text.slice(0, 200)}`);
  }
}

async function postForm(url, form) {
  const rsp = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  });
  const text = await rsp.text();
  if (!rsp.ok) throw new Error(`${rsp.status} ${url}: ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`响应不是 JSON: ${url}: ${text.slice(0, 200)}`);
  }
}

export function hasPcCredentials(credentials = {}) {
  return Boolean(
    String(credentials.CTOKEN || "").trim()
    && String(credentials.PC_TOKEN || "").trim()
    && String(credentials.PC_USER_ID || "").trim(),
  );
}

/**
 * @returns {Promise<{babiToken: string, openId: string, steps: string[]}>}
 */
export async function deriveBabiCredentials(credentials = {}) {
  const ctoken = String(credentials.CTOKEN || "").trim();
  const pcToken = String(credentials.PC_TOKEN || "").trim();
  const pcUserId = String(credentials.PC_USER_ID || "").trim();
  if (!ctoken || !pcToken || !pcUserId) {
    const error = new Error("缺少 CTOKEN / PC_TOKEN / PC_USER_ID，无法换发 BABI 凭据");
    error.code = "PC_CREDENTIALS_INCOMPLETE";
    throw error;
  }

  const steps = [];
  const webgw = (service, action, station, body) => postJson(
    `https://webgwmobiler.alipay.com/gamecenterhome/${service}/${action}/${station}?ctoken=${encodeURIComponent(ctoken)}`,
    body,
    {
      "x-game-token-pcweb": pcToken,
      "x-game-uid-pcweb": pcUserId,
      "x-webgw-appId": "180020010001270314",
      "x-webgw-version": "2.0",
      origin: "https://www.wanyiwan.top",
      referer: "https://www.wanyiwan.top/game/xjskp",
    },
  );

  const auth = await webgw(AUTH_SERVICE, AUTH_ACTION, AUTH_STATION, { appId: APP_ID });
  const authCode = auth?.data?.authCode;
  if (!authCode) {
    const error = new Error(`支付宝未返回 authCode：${JSON.stringify(auth).slice(0, 200)}`);
    error.code = "PC_AUTH_FAILED";
    throw error;
  }
  steps.push("pcAuth");

  const pack = await postJson(
    `https://apizfbfast.babigame.cn/pack/init/packageName/${PACKAGE_NAME}`,
    { open_data: OPEN_DATA, system_info: SYSTEM_INFO, version: PACK_VERSION, userParams: 1 },
  );
  const packData = pack.data || pack;
  // uuid 是 init_uuid_check(902054) 的校验依据：pack/init 下发，必须在 game/login 原样带回，
  // 否则登录直接失败。这里必须是 readQueryParam(pack, "uuid")。
  const packUuid = readQueryParam(pack, "uuid");
  const userParams = typeof packData.userParams === "string"
    ? JSON.parse(packData.userParams)
    : packData.userParams;
  steps.push("packInit");

  const yxt = await postForm(
    "https://h5sdk.hnycgames.cn/Channel/login/yxtGame/wdhysj/yxtChannel/myxyx/yxtSubChannel/myxyx",
    { authCode, scene: "other" },
  );
  if (yxt.errorCode !== 0) {
    const error = new Error(`YXT 登录失败：${JSON.stringify(yxt).slice(0, 200)}`);
    error.code = "YXT_LOGIN_FAILED";
    throw error;
  }
  const yd = yxt.data;
  steps.push("yxtLogin");

  const gameLogin = await postJson(
    `https://apizfbfast.babigame.cn/game/login/mdcl/c${MDCL}/mdgid/${MDGID}/env/prod`,
    {
      open_data: OPEN_DATA,
      system_info: SYSTEM_INFO,
      yxtGame: yd.yxtGame,
      yxtChannel: yd.yxtChannel,
      yxtUserId: yd.yxtUserId,
      yxtLoginTime: yd.yxtLoginTime,
      yxtSign: yd.yxtSign,
      yxtChannelUserId: yd.yxtChannelUserId,
      lang: "zh",
      session1: createClientSession1(),
      ...(packUuid ? { uuid: packUuid } : {}),
    },
  );
  if (!gameLogin?.data?.content) {
    const error = new Error(`游戏登录未返回 content：${JSON.stringify(gameLogin).slice(0, 200)}`);
    error.code = "GAME_LOGIN_FAILED";
    throw error;
  }
  steps.push("gameLogin");

  const babiToken = readQueryParam(gameLogin, "token");
  const openId = readQueryParam(gameLogin, "open_id");
  if (!babiToken || !openId) {
    const error = new Error(`游戏登录未下发 token/open_id（tokenLen=${babiToken.length}, openIdLen=${openId.length}）`);
    error.code = "BABI_CREDENTIALS_MISSING";
    throw error;
  }
  steps.push("captured");

  return {
    babiToken,
    openId,
    steps,
    packageInfo: {
      appVersion: userParams?.appVersion || null,
      packageId: userParams?.packageId || null,
      zoneCode: userParams?.zoneCode || null,
    },
  };
}
