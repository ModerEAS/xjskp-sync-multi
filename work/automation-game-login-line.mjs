// 游戏登录握手（第 31 批）：从 work/inspect-garden-dryrun.mjs 的 mainInternal 整段搬出。
//
// 顺序与边界（原样）：PC 授权 → 包初始化 → YXT 渠道登录 → 游戏登录 → 网关登录 → 选择区服，
// 返回 openGameWsSession 建立会话所需的 gsInfo、gsLoginArg、serverIdx。
// 本模块不发业务请求、不碰 automationState；请求日志、错误文案、请求边界包装与返回值均逐字保留。
// 无模块级可变状态。
import { runAtAutomationRequestBoundary } from "./automation-errors.mjs";
import {
  cfg,
  postForm,
  postJson,
  webgw,
  gwRequest,
} from "./automation-http-client.mjs";
import {
  GAME_ID,
  APP_ID,
  PACKAGE_NAME,
  MDCL,
  MDGID,
  DEFAULT_SERVER_IDX,
  resolveGatewayServerIndex,
  createClientSession1,
  readPackUuid,
  readLoginQueryParam,
} from "./automation-session-ws.mjs";
import {
  getLoginPackageInfo,
  washResponse,
} from "./game-protocol-codec.mjs";

/**
 * 完成进入游戏前的整段登录握手。
 * @param {object} options 传给请求边界的运行时选项
 * @returns {Promise<object>} gsInfo、gsLoginArg、serverIdx
 */
export async function prepareAutomationGameLogin(options) {
  const auth = await runAtAutomationRequestBoundary(
    options,
    () => webgw(
      "com.alipay.gamecenterhome.common.facade.service.GameCenterPcGameFacade",
      "queryPcGameAuthInfo",
      "uprodhatchstation66500008",
      { appId: APP_ID },
    ),
  );
  const authCode = auth?.data?.authCode;
  if (!authCode) throw new Error(`No authCode: ${JSON.stringify(auth).slice(0, 300)}`);
  console.log(JSON.stringify({ step: "pcAuth", success: auth.success === true, authCodeLen: authCode.length }));

  const openData = JSON.stringify({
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
  const systemInfo = JSON.stringify({
    model: "Windows PC",
    brand: "",
    platform: "windows",
    system: "Windows 10",
    screenHeight: 1280,
    screenWidth: 2048,
    language: "zh-CN",
  });
  const pack = await runAtAutomationRequestBoundary(
    options,
    () => postJson(`https://apizfbfast.babigame.cn/pack/init/packageName/${PACKAGE_NAME}`, {
      open_data: openData,
      system_info: systemInfo,
      version: "2.2.209",
      userParams: 1,
    }),
  );
  const packData = pack.data || pack;
  const packUuid = readPackUuid(pack);
  const up = typeof packData.userParams === "string" ? JSON.parse(packData.userParams) : packData.userParams;
  const loginPackageInfo = getLoginPackageInfo(up);
  console.log(JSON.stringify({
    step: "packInit",
    status: pack.status || packData.status || "ok",
    appVersion: up?.appVersion,
    manifestAppVersion: loginPackageInfo.manifestAppVersion,
    loginAppVersion: loginPackageInfo.appVersion,
    loginAppVersionSource: loginPackageInfo.appVersionSource,
    packageId: up?.packageId,
    loginPackageId: loginPackageInfo.packageId,
  }));

  const yxt = await runAtAutomationRequestBoundary(
    options,
    () => postForm("https://h5sdk.hnycgames.cn/Channel/login/yxtGame/wdhysj/yxtChannel/myxyx/yxtSubChannel/myxyx", {
      authCode,
      scene: "other",
    }),
  );
  if (yxt.errorCode !== 0) throw new Error(`YXT login failed: ${JSON.stringify(yxt).slice(0, 300)}`);
  const yd = yxt.data;
  console.log(JSON.stringify({ step: "yxtLogin", ok: true, yxtUserIdLen: String(yd.yxtUserId || "").length }));

  const gameLogin = await runAtAutomationRequestBoundary(
    options,
    () => postJson(`https://apizfbfast.babigame.cn/game/login/mdcl/c${MDCL}/mdgid/${MDGID}/env/prod`, {
      open_data: openData,
      system_info: systemInfo,
      yxtGame: yd.yxtGame,
      yxtChannel: yd.yxtChannel,
      yxtUserId: yd.yxtUserId,
      yxtLoginTime: yd.yxtLoginTime,
      yxtSign: yd.yxtSign,
      yxtChannelUserId: yd.yxtChannelUserId,
      lang: "zh",
      session1: createClientSession1(),
      ...(packUuid ? { uuid: packUuid } : {}),
    }),
  );
  const content = gameLogin?.data?.content;
  if (!content) throw new Error(`No game login content: ${JSON.stringify(gameLogin).slice(0, 300)}`);
  // 本次登录下发的游戏 token / open_id 在响应顶层 url 的查询串里，
  // 网关登录必须使用这一对，静态凭据里的 BABI_TOKEN 会过期。
  const loginToken = readLoginQueryParam(gameLogin, "token");
  const loginOpenId = readLoginQueryParam(gameLogin, "open_id");
  console.log(JSON.stringify({
    step: "gameLogin",
    status: gameLogin.status,
    code: gameLogin.code,
    contentLen: content.length,
    hasLoginToken: !!loginToken,
    hasLoginOpenId: !!loginOpenId,
  }));

  const now = Date.now();
  const gwLoginRaw = await runAtAutomationRequestBoundary(
    options,
    () => gwRequest("gw.index.login", {
      sdkId: 10000,
      chnId: MDCL,
      params: {
        token: loginToken || cfg.babiToken,
        open_id: loginOpenId || cfg.openId,
        content,
        zoneCode: loginPackageInfo.zoneCode,
        appVersion: loginPackageInfo.appVersion,
        packageId: loginPackageInfo.packageId,
        $ms: now,
      },
      msBeforeLogin: now - 1000,
      msAfterLogin: now,
      osType: 0,
      deviceId: "pc-web",
      isSimulator: 0,
    }),
  );
  const gwLogin = washResponse(gwLoginRaw).value;
  const gwToken = gwLogin?.$other?.token;
  if (!gwToken) throw new Error(`No GW token: ${JSON.stringify(gwLoginRaw).slice(0, 500)}`);
  const serverIdx = resolveGatewayServerIndex(gwLogin);
  console.log(JSON.stringify({ step: "gwLogin", accId: gwLogin?.acc?.id, lastGsIdx: gwLogin?.acc?.lastGsIdx, serverIdx, gwTokenLen: gwToken.length }));

  const gsListRaw = await runAtAutomationRequestBoundary(
    options,
    () => gwRequest(
      "gw.index.getGsInfoList",
      { aid: gwLogin.acc.id, idx: serverIdx, chnId: MDCL },
      gwToken,
    ),
  );
  const gsSync = washResponse(gsListRaw).value;
  const gsInfo = (gsSync?.$gsTot?.gsInfoList || [])
    .map((item) => ({ ...item, idx: item.idx || serverIdx || DEFAULT_SERVER_IDX }))
    .find((item) => Number(item.idx) === Number(serverIdx));
  if (!gsInfo) throw new Error(`No GS info for ${serverIdx}: ${JSON.stringify(gsSync?.$gsTot || {}).slice(0, 1000)}`);
  console.log(JSON.stringify({ step: "gsInfo", idx: gsInfo.idx, host: gsInfo.host, port_ssl: gsInfo.port_ssl, status: gsInfo.status }));

  const gsLoginArg = {
    aid: gwLogin.acc.id,
    gsIdx: serverIdx,
    token: gwToken,
    osType: 0,
    isNative: false,
    deviceId: "pc-web",
    isSimulator: 0,
    deviceInfo: {
      osType: "Windows",
      deviceId: "pc-web",
      isEmulator: 0,
      osVersion: "Windows 10",
      brand: "",
      model: "Windows PC",
      networkType: "4g",
      sysLanguage: "zh-CN",
      screenWidthPx: 2048,
      screenHeightPx: 1280,
      deviceType: "PC",
      appVersion: loginPackageInfo.appVersion,
    },
  };
  return { gsInfo, gsLoginArg, serverIdx };
}
