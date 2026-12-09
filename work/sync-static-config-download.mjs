import fs from "node:fs";
import path from "node:path";

import {
  APP_ID,
  GAME_ID,
  GAME_INFO_SERVICE,
  LATEST_PACKAGE_EXTRACT_DIR,
  MDCL,
  MDGID,
  PACKAGE_NAME,
  RESOURCE_CONFIG_DIR,
  SERVER_IDX,
  WEBGW_STATION,
  cfg,
} from "./sync-static-config-constants.mjs";
import { sha256 } from "./sync-static-config-codec.mjs";
import {
  GameWs,
  getLoginPackageInfo,
  gwRequest,
  postForm,
  postJson,
  washResponse,
  webgw,
} from "./sync-static-config-protocol.mjs";
import {
  resolvePackageResourceConfigModule,
  resolveStaticConfigResource,
} from "./sync-static-config-resource.mjs";

// IO 副作用层：下载资源、读取只读会话证据。
async function downloadFirstText(urls, fetchImpl = fetch, label = "static config") {
  const errors = [];
  for (const url of urls) {
    try {
      const rsp = await fetchImpl(url);
      const text = await rsp.text();
      if (!rsp.ok) {
        errors.push(`${rsp.status} ${url}`);
        continue;
      }
      return { url, text };
    } catch (err) {
      errors.push(`${url}: ${err.message}`);
    }
  }
  throw new Error(`Unable to download ${label}: ${errors.join("; ")}`);
}

export async function downloadStaticConfigResource({
  resource,
  baseUrls = [],
  outputPath,
  fetchImpl = fetch,
} = {}) {
  if (!resource?.nativePath || !/^[0-9a-f]+$/i.test(String(resource?.version || ""))) {
    throw new Error("Static config resource descriptor is invalid");
  }
  if (!outputPath) throw new Error("Static config output path is required");
  const urls = baseUrls.map((base) => new URL(resource.nativePath, base).href);
  if (!urls.length) throw new Error("No base URLs available for static config");
  const downloaded = await downloadFirstText(urls, fetchImpl, "static config");
  const buffer = Buffer.from(downloaded.text, "utf8");
  if (buffer.length === 0) throw new Error("Downloaded static config is empty");
  JSON.parse(downloaded.text);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, buffer);
  return {
    configPath: outputPath,
    bytes: buffer.length,
    sha256: sha256(buffer),
    downloadUrl: downloaded.url,
  };
}

export async function downloadPackageResourceConfigFromModules({
  modulesPath = path.join(LATEST_PACKAGE_EXTRACT_DIR, "tar", "modules.json"),
  baseUrls = [],
  outDir = RESOURCE_CONFIG_DIR,
  fetchImpl = fetch,
} = {}) {
  const modulesConfig = JSON.parse(fs.readFileSync(modulesPath, "utf8"));
  const descriptor = resolvePackageResourceConfigModule(modulesConfig, modulesPath);
  const urls = baseUrls.map((base) => new URL(descriptor.resourceConfigPath, base).href);
  if (!urls.length) throw new Error("No base URLs available for package resources config");
  const downloaded = await downloadFirstText(urls, fetchImpl, "package resources config");
  const bytes = Buffer.byteLength(downloaded.text, "utf8");
  const resourceConfigSha256 = sha256(Buffer.from(downloaded.text, "utf8"));
  const resourceConfigFile = path.join(outDir, `resources-config-${descriptor.resourceConfigVersionToken}.json`);
  const resourceConfig = JSON.parse(downloaded.text);
  const resource = resolveStaticConfigResource(resourceConfig, resourceConfigFile);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(resourceConfigFile, downloaded.text, "utf8");
  return {
    resourceConfigSource: "package-modules",
    modulesPath,
    resourceBundleIndexPath: descriptor.resourceBundleIndexPath,
    resourceConfigRelativePath: descriptor.resourceConfigPath,
    resourceConfigVersionToken: descriptor.resourceConfigVersionToken,
    resourceConfigUrl: downloaded.url,
    resourceConfigPath: resourceConfigFile,
    resourceConfigBytes: bytes,
    resourceConfigSha256,
    resource,
  };
}

export function baseUrlCandidates(packUserParams = {}) {
  const candidates = [];
  const push = (value) => {
    if (!value) return;
    try {
      const url = new URL(value);
      candidates.push(`${url.origin}/`);
    } catch {
      if (/^https?:\/\//i.test(value)) candidates.push(value.endsWith("/") ? value : `${value}/`);
    }
  };
  push(packUserParams.gameUrl);
  candidates.push("https://hygncdn.babigame.cn/");
  candidates.push("https://hyhmcl.babigame.cn/");
  return [...new Set(candidates)];
}

export function buildOpenData() {
  return JSON.stringify({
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
}

export function buildSystemInfo() {
  return JSON.stringify({
    model: "Windows PC",
    brand: "",
    platform: "windows",
    system: "Windows 10",
    screenHeight: 1280,
    screenWidth: 2048,
    language: "zh-CN",
  });
}

export async function getReadOnlySessionEvidence(openData, systemInfo, latestAppVersion) {
  const auth = await webgw(GAME_INFO_SERVICE, "queryPcGameAuthInfo", WEBGW_STATION, { appId: APP_ID });
  const authCode = auth?.data?.authCode;
  if (!authCode) throw new Error(`No authCode: ${JSON.stringify(auth).slice(0, 300)}`);

  const pack = await postJson(`https://apizfbfast.babigame.cn/pack/init/packageName/${PACKAGE_NAME}`, {
    open_data: openData,
    system_info: systemInfo,
    version: "2.2.209",
    userParams: 1,
  });
  const packData = pack.data || pack;
  const up = typeof packData.userParams === "string" ? JSON.parse(packData.userParams) : packData.userParams || {};
  if (!up.appVersion && latestAppVersion) up.appVersion = latestAppVersion;
  const loginPackageInfo = getLoginPackageInfo(up);

  const yxt = await postForm("https://h5sdk.hnycgames.cn/Channel/login/yxtGame/wdhysj/yxtChannel/myxyx/yxtSubChannel/myxyx", {
    authCode,
    scene: "other",
  });
  if (yxt.errorCode !== 0) throw new Error(`YXT login failed: ${JSON.stringify(yxt).slice(0, 300)}`);
  const yd = yxt.data;

  const gameLogin = await postJson(`https://apizfbfast.babigame.cn/game/login/mdcl/c${MDCL}/mdgid/${MDGID}/env/prod`, {
    open_data: openData,
    system_info: systemInfo,
    yxtGame: yd.yxtGame,
    yxtChannel: yd.yxtChannel,
    yxtUserId: yd.yxtUserId,
    yxtLoginTime: yd.yxtLoginTime,
    yxtSign: yd.yxtSign,
    yxtChannelUserId: yd.yxtChannelUserId,
  });
  const content = gameLogin?.data?.content;
  if (!content) throw new Error(`No game login content: ${JSON.stringify(gameLogin).slice(0, 300)}`);

  const now = Date.now();
  const gwLoginRaw = await gwRequest("gw.index.login", {
    sdkId: 10000,
    chnId: MDCL,
    params: {
      token: cfg.babiToken,
      open_id: cfg.openId,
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
  });
  const gwLogin = washResponse(gwLoginRaw).value;
  const gwToken = gwLogin?.$other?.token;
  if (!gwToken) throw new Error(`No GW token: ${JSON.stringify(gwLoginRaw).slice(0, 500)}`);

  const gsListRaw = await gwRequest("gw.index.getGsInfoList", { aid: gwLogin.acc.id, idx: SERVER_IDX, chnId: MDCL }, gwToken);
  const gsSync = washResponse(gsListRaw).value;
  const gsInfo = (gsSync?.$gsTot?.gsInfoList || [])
    .map((item) => ({ ...item, idx: item.idx || SERVER_IDX }))
    .find((item) => item.idx === SERVER_IDX);
  if (!gsInfo) throw new Error(`No GS info for ${SERVER_IDX}: ${JSON.stringify(gsSync?.$gsTot || {}).slice(0, 1000)}`);

  const ws = new GameWs(`wss://${gsInfo.host}:${gsInfo.port_ssl}`);
  await ws.connect();
  try {
    const gsLoginArg = {
      aid: gwLogin.acc.id,
      gsIdx: SERVER_IDX,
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
    const gsLoginRaw = await ws.request("gs.index.login", gsLoginArg, null);
    const gsLoginRsp = washResponse(gsLoginRaw);
    if (gsLoginRsp.errMsg) throw new Error(`GS login err: ${JSON.stringify(gsLoginRsp.errMsg)}`);
    const gsToken = gsLoginRsp.value?.$other?.token || gsLoginArg.token;

    const lazyRaw = await ws.request("gs.usr.lazySync", {}, gsToken);
    const lazyRsp = washResponse(lazyRaw);
    if (lazyRsp.errMsg) throw new Error(`lazySync err: ${JSON.stringify(lazyRsp.errMsg)}`);

    return {
      packStatus: pack.status || packData.status || "ok",
      packAppVersion: up?.appVersion || null,
      packGameVersion: up?.gameVersion || null,
      packMdcver: up?.mdcver || null,
      packGameUrl: up?.gameUrl || null,
      loginAppVersion: loginPackageInfo.appVersion,
      loginAppVersionSource: loginPackageInfo.appVersionSource,
      loginManifestAppVersion: loginPackageInfo.manifestAppVersion,
      loginPackageId: loginPackageInfo.packageId,
      gwAccId: gwLogin?.acc?.id || null,
      lastGsIdx: gwLogin?.acc?.lastGsIdx || null,
      gsInfo: {
        idx: gsInfo.idx,
        host: gsInfo.host,
        port_ssl: gsInfo.port_ssl,
        status: gsInfo.status,
      },
      gsLoginDsName: gsLoginRsp.dsName,
      lazySyncDsName: lazyRsp.dsName,
      lazySyncOtherVer: lazyRsp.value?.$other?.ver || null,
      tokenLengths: {
        authCode: String(authCode).length,
        gwToken: String(gwToken).length,
        gsToken: String(gsToken).length,
      },
      packUserParams: up,
    };
  } finally {
    ws.close();
  }
}
