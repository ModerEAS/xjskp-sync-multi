// 账号域 API：旧凭据迁移、账号导入、批量启停。
import { PROFILE_SETTINGS_PROTOCOL_VERSION } from "./profile-settings-protocol.mjs";
import { NOT_HANDLED, sendJson, sendProfileSettingsResult } from "./server-helpers.mjs";

export async function apiProfilesMigration(ctx, req, res, url) {
  const {
    profileSettingsService,
    legacyMigrator,
  } = ctx;

  if (req.method === "GET" && url.pathname === "/api/migration/legacy-credentials") {
    sendJson(res, 200, await legacyMigrator.inspect());
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/migration/legacy-credentials") {
    const migration = await legacyMigrator.migrate();
    if (!migration?.profile?.id) {
      sendJson(res, 200, migration);
      return;
    }
    const committed = await profileSettingsService.readCommitted(migration.profile.id);
    if (committed.statusCode !== 200) {
      sendProfileSettingsResult(res, committed);
      return;
    }
    sendJson(res, 200, {
      ...migration,
      settingsProtocolVersion: PROFILE_SETTINGS_PROTOCOL_VERSION,
      profile: committed.body.profile,
    });
    return;
  }

  return NOT_HANDLED;
}

export async function apiProfilesBulk(ctx, req, res, url) {
  const {
    profileStore,
    profileSettingsService,
    requestGuard,
  } = ctx;

  if (req.method === "POST" && url.pathname === "/api/profiles/import") {
    const body = await requestGuard.readJsonBody(req);
    if (body && Object.hasOwn(body, "settings")) {
      sendJson(res, 400, {
        error: "PROFILE_SETTINGS_IMPORT_NOT_SUPPORTED",
        message: "Profile settings cannot be imported through the credentials route",
      });
      return;
    }
    const profile = await profileStore.importProfile(body);
    const committed = await profileSettingsService.readCommitted(profile.id);
    if (committed.statusCode !== 200) {
      sendProfileSettingsResult(res, committed);
      return;
    }
    sendJson(res, 200, {
      settingsProtocolVersion: PROFILE_SETTINGS_PROTOCOL_VERSION,
      profile: committed.body.profile,
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/profiles/bulk/start") {
    const body = await requestGuard.readJsonBody(req);
    const result = await ctx.bulkStartProfiles(body?.profileIds);
    sendJson(res, result.error ? 409 : 200, result);
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/profiles/bulk/stop") {
    const body = await requestGuard.readJsonBody(req);
    sendJson(res, 200, await ctx.bulkStopProfiles(body?.profileIds));
    return;
  }

  return NOT_HANDLED;
}

