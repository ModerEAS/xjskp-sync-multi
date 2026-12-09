// 静态配置同步的常量与环境配置对象（不含任何流程逻辑）。
import path from "node:path";

export const GAME_ID = "xjskp";
export const APP_ID = "2021004163668677";
export const PACKAGE_NAME = "cn.hysj.zfb.minigame";
export const DEFAULT_APP_VERSION = "351.0.2";
export const DEFAULT_PACKAGE_ID = 520;
export const MDCL = 538;
export const MDGID = 163;
export const SERVER_IDX = 730;
export const CRYPTO_KEY = "smallaitt";
export const SPLIT = "$#|#$";
export const GAME_INFO_SERVICE = "com.alipay.gamecenterhome.common.facade.service.GameCenterPcGameFacade";
export const WEBGW_STATION = "uprodhatchstation66500008";
export const RESOURCE_CONFIG_DIR = "work";
export const STATIC_CONFIG_OUT_DIR = "work";
export const SYNC_EVIDENCE_PATH = "outputs/latest-static-config-sync.json";
export const LATEST_PACKAGE_PATH = path.join("work", `game-pkg-${APP_ID}-latest.bin`);
export const LATEST_PACKAGE_EXTRACT_DIR = path.join("work", "game-pkg-latest");
export const BASE64_KEYS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export const UUID_INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 17, 19, 20, 21, 22, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35];
export const HEX = "0123456789abcdef";
export const cfg = {
  ctoken: process.env.CTOKEN,
  pcUserId: process.env.PC_USER_ID,
  pcToken: process.env.PC_TOKEN,
  babiToken: process.env.BABI_TOKEN,
  openId: process.env.OPEN_ID,
  gwHost: process.env.GW_HOST || "https://hygnhmzfb.babigame.cn:443/gw",
};
