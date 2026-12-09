import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { fetchOfficialGameInfo } from "./official-game-info.mjs";
import { createProfileStore } from "./system/profile-store.mjs";
import {
  cfg,
  APP_ID,
  DEFAULT_APP_VERSION,
  GAME_ID,
  LATEST_PACKAGE_EXTRACT_DIR,
  STATIC_CONFIG_OUT_DIR,
  SYNC_EVIDENCE_PATH,
} from "./sync-static-config-constants.mjs";
import { sha256 } from "./sync-static-config-codec.mjs";
import { downloadAndExtractLatestGamePackage } from "./sync-static-config-package.mjs";
import {
  assertSyncCompatibility,
  auditBusinessConfigLoaders,
  buildGameInterfaceAudit,
  collectAutomationInterfaceReferences,
  compareAutomationInterfaceCompatibility,
  diffStaticConfigTableCounts,
  readJsonIfExists,
  summarizeStaticConfigTableFile,
} from "./sync-static-config-audit.mjs";
import { readLocalResourceConfigCandidates } from "./sync-static-config-resource.mjs";
import {
  baseUrlCandidates,
  buildOpenData,
  buildSystemInfo,
  downloadPackageResourceConfigFromModules,
  downloadStaticConfigResource,
  getReadOnlySessionEvidence,
} from "./sync-static-config-download.mjs";
import {
  getGameJsPath,
  readPackageAppVersionFromManifest,
} from "./sync-static-config-protocol.mjs";

export { downloadAndExtractLatestGamePackage, readAppVersionFromManifestPath } from "./sync-static-config-package.mjs";
export {
  assertSyncCompatibility,
  auditBusinessConfigLoaders,
  buildGameInterfaceAudit,
  collectAutomationInterfaceReferences,
  compareAutomationInterfaceCompatibility,
  diffStaticConfigTableCounts,
  summarizeStaticConfigTables,
} from "./sync-static-config-audit.mjs";
export {
  decodeCocosUuid,
  parseResourceVersionToken,
  resolvePackageResourceConfigModule,
  resolveStaticConfigResource,
} from "./sync-static-config-resource.mjs";
export {
  downloadPackageResourceConfigFromModules,
  downloadStaticConfigResource,
} from "./sync-static-config-download.mjs";

// 静态配置同步入口：只保留配置文件装配与主流程编排。
export function selectSyncProfile(profiles = [], requestedId = null) {
  const complete = profiles.filter((profile) => profile?.hasCredentials === true);
  if (requestedId) {
    const selected = complete.find((profile) => profile.id === requestedId);
    if (selected) return selected;
    throw new Error(`Sync profile ${requestedId} was not found or incomplete`);
  }
  if (complete.length === 1) return complete[0];
  if (complete.length === 0) {
    throw new Error("No complete profile is available for static config sync");
  }
  throw new Error("Multiple complete profiles are available; set XJSKP_SYNC_PROFILE_ID explicitly");
}

async function hydrateConfigFromProfileStore() {
  if (cfg.ctoken && cfg.pcUserId && cfg.pcToken && cfg.babiToken && cfg.openId) return;
  const profileStore = createProfileStore();
  const selected = selectSyncProfile(
    await profileStore.listProfiles(),
    process.env.XJSKP_SYNC_PROFILE_ID || null,
  );
  const credentials = await profileStore.loadProfileEnv(selected.id);
  cfg.ctoken = credentials.CTOKEN;
  cfg.pcUserId = credentials.PC_USER_ID;
  cfg.pcToken = credentials.PC_TOKEN;
  cfg.babiToken = credentials.BABI_TOKEN;
  cfg.openId = credentials.OPEN_ID;
}

function validateConfig() {
  for (const [key, value] of Object.entries(cfg)) {
    if (key === "gwHost") continue;
    if (!value) throw new Error(`Missing env ${key}`);
  }
}

async function main() {
  await hydrateConfigFromProfileStore();
  validateConfig();
  fs.mkdirSync("outputs", { recursive: true });
  const baselineGameJsPath = getGameJsPath();
  const baselineGameJsSource = fs.readFileSync(baselineGameJsPath, "utf8");
  const previousEvidence = readJsonIfExists(SYNC_EVIDENCE_PATH);
  const previousTableCounts = previousEvidence?.configPath
    ? summarizeStaticConfigTableFile(previousEvidence.configPath)
    : null;

  const gameInfo = await fetchOfficialGameInfo({
    credentials: {
      CTOKEN: cfg.ctoken,
      PC_USER_ID: cfg.pcUserId,
      PC_TOKEN: cfg.pcToken,
    },
  });
  fs.writeFileSync("work/latest-game-info.json", JSON.stringify(gameInfo), "utf8");
  const latestAppVersion = gameInfo?.data?.appVersion || DEFAULT_APP_VERSION;
  const packageUrl = gameInfo?.data?.pkgUrl?.pkgUrl || null;
  const latestPackage = packageUrl
    ? await downloadAndExtractLatestGamePackage({ appId: APP_ID, packageUrl })
    : null;

  const openData = buildOpenData();
  const systemInfo = buildSystemInfo();
  const session = await getReadOnlySessionEvidence(openData, systemInfo, latestAppVersion);

  const bases = baseUrlCandidates(session.packUserParams);
  const localResourceCandidates = readLocalResourceConfigCandidates();
  const packageResourceConfig = await downloadPackageResourceConfigFromModules({
    modulesPath: path.join(latestPackage?.extractDir || LATEST_PACKAGE_EXTRACT_DIR, "tar", "modules.json"),
    baseUrls: bases,
  });
  const packageResourceConfigFileName = path.basename(packageResourceConfig.resourceConfigPath).toLowerCase();
  const legacyLocalResource = localResourceCandidates.find((candidate) => (
    path.basename(candidate.sourcePath || "").toLowerCase() !== packageResourceConfigFileName
  )) || null;
  const legacyStaticConfigPath = legacyLocalResource
    ? path.join(STATIC_CONFIG_OUT_DIR, `g-data.${legacyLocalResource.version}.text`)
    : null;
  const legacyStaticConfigTableCounts = legacyStaticConfigPath && fs.existsSync(legacyStaticConfigPath)
    ? summarizeStaticConfigTableFile(legacyStaticConfigPath)
    : null;
  const resource = packageResourceConfig.resource;
  const outPath = path.join(STATIC_CONFIG_OUT_DIR, `g-data.${resource.version}.text`);
  const downloaded = await downloadStaticConfigResource({
    resource,
    baseUrls: bases,
    outputPath: outPath,
    fetchImpl: fetch,
  });
  const bytes = downloaded.bytes;
  const hash = downloaded.sha256;
  const staticConfigTableCounts = summarizeStaticConfigTableFile(outPath);
  const staticConfigTableCountDiff = diffStaticConfigTableCounts(previousTableCounts, staticConfigTableCounts);
  const legacyStaticConfigTableCountDiff = diffStaticConfigTableCounts(legacyStaticConfigTableCounts, staticConfigTableCounts);
  const localGameJsPath = latestPackage?.gameJsPath || getGameJsPath();
  const interfaceAudit = buildGameInterfaceAudit({ gameJsPath: localGameJsPath, staticConfigPath: outPath });
  const automationInterfaces = compareAutomationInterfaceCompatibility({
    interfaces: collectAutomationInterfaceReferences(),
    baselineGameJsSource,
    latestGameJsSource: fs.readFileSync(localGameJsPath, "utf8"),
  });
  const businessConfig = auditBusinessConfigLoaders(outPath);
  const compatibility = {
    compatible: automationInterfaces.compatible && businessConfig.compatible,
    automationInterfaces,
    businessConfig,
  };
  const resourceFreshnessNote = `Latest package resource config ${packageResourceConfig.resourceConfigVersionToken} resolves g-data.${resource.version}${
    previousEvidence?.resourceVersion === resource.version ? "; g-data version unchanged from previous evidence" : ""
  }`;

  const evidence = {
    generatedAt: new Date().toISOString(),
    gameId: GAME_ID,
    appId: APP_ID,
    latestAppVersion,
    packageUrl,
    packageAppVersion: latestPackage?.manifestAppVersion || readPackageAppVersionFromManifest(latestAppVersion),
    latestGamePackage: latestPackage,
    localGameJsPath,
    localGameJsSha256: interfaceAudit.gameJsSha256,
    resourceConfigSource: packageResourceConfig.resourceConfigSource,
    resourceBundleIndexPath: packageResourceConfig.resourceBundleIndexPath,
    resourceConfigRelativePath: packageResourceConfig.resourceConfigRelativePath,
    resourceConfigVersionToken: packageResourceConfig.resourceConfigVersionToken,
    resourceConfigUrl: packageResourceConfig.resourceConfigUrl,
    resourceConfigPath: packageResourceConfig.resourceConfigPath,
    resourceConfigBytes: packageResourceConfig.resourceConfigBytes,
    resourceConfigSha256: packageResourceConfig.resourceConfigSha256,
    previousLocalResourceConfigPath: localResourceCandidates[0]?.sourcePath || null,
    legacyLocalResourceConfigPath: legacyLocalResource?.sourcePath || null,
    legacyResourceVersion: legacyLocalResource?.version || null,
    legacyConfigPath: legacyStaticConfigPath,
    resourcePath: resource.resourcePath,
    resourceVersion: resource.version,
    resourceUuid: resource.uuid,
    nativePath: resource.nativePath,
    downloadUrl: downloaded.downloadUrl,
    configPath: outPath,
    bytes,
    sha256: hash,
    resourceFreshnessNote,
    staticConfigTableCounts,
    staticConfigTableCountDiff,
    legacyStaticConfigTableCounts,
    legacyStaticConfigTableCountDiff,
    readOnlySession: {
      packStatus: session.packStatus,
      packAppVersion: session.packAppVersion,
      packGameVersion: session.packGameVersion,
      packMdcver: session.packMdcver,
      packGameUrl: session.packGameUrl,
      loginAppVersion: session.loginAppVersion,
      loginAppVersionSource: session.loginAppVersionSource,
      loginManifestAppVersion: session.loginManifestAppVersion,
      loginPackageId: session.loginPackageId,
      gwAccId: session.gwAccId,
      lastGsIdx: session.lastGsIdx,
      gsInfo: session.gsInfo,
      gsLoginDsName: session.gsLoginDsName,
      lazySyncDsName: session.lazySyncDsName,
      lazySyncOtherVer: session.lazySyncOtherVer,
      tokenLengths: session.tokenLengths,
      calledInterfaces: [
        "queryPcGameInfo",
        "queryPcGameAuthInfo",
        "pack/init",
        "yxtGame login",
        "game/login",
        "gw.index.login",
        "gw.index.getGsInfoList",
        "gs.index.login",
        "gs.usr.lazySync",
      ],
    },
    interfaceAudit,
    compatibility,
  };
  fs.writeFileSync(SYNC_EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  assertSyncCompatibility(compatibility);
  console.log(JSON.stringify({
    syncedStaticConfig: true,
    latestAppVersion,
    packageAppVersion: evidence.packageAppVersion,
    packageSha256: latestPackage?.packageSha256 || null,
    gameJsSha256: evidence.localGameJsSha256,
    resourceConfigSource: evidence.resourceConfigSource,
    resourceConfigVersionToken: evidence.resourceConfigVersionToken,
    resourceVersion: resource.version,
    configPath: outPath,
    bytes,
    sha256: hash,
    automationInterfaceCount: automationInterfaces.referencedCount,
    unverifiedAutomationInterfaces: automationInterfaces.unverified,
    businessConfigLoaderCount: businessConfig.loaderCount,
    compatible: compatibility.compatible,
    evidencePath: SYNC_EVIDENCE_PATH,
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(JSON.stringify({ syncedStaticConfig: false, error: err.message }));
    process.exitCode = 1;
  });
}
